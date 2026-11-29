"""그날 수집한 글(뉴스 제목·댓글·커뮤니티 글)에서 인물×출처별 단어 빈도를 뽑아 일일 스냅샷(jsonl)으로 저장한다.
워드클라우드용. 계약: docs/stage4_spec.md "3단계". LLM 호출 없음(CLAUDE.md 규칙 3).

- 입력: pipeline/tmp/sentiment_input_YYYYMMDD.jsonl (수집기가 쓴 원문. 감성 평가가 지우기 전에 실행해야 한다)
- 형태소 분석기 kiwipiepy로 일반명사(NNG)·고유명사(NNP)만 고른다. 한 글에서 같은 단어는 한 번만 센다(도배 방지).
- 뺀다: 인물 본인 이름, 한 글자 단어, 숫자, 흔해서 뜻이 없는 말(STOPWORDS), 욕설·비하어(BLOCKLIST, 부분 일치).
- 인물×출처별로 2개 이상의 글에 나온 단어만, 많이 나온 순 상위 TOP_N개.
- 출력: pipeline/out/keywords_YYYYMMDD.jsonl → keywords_daily (snapshot_date, person_id, source, word, n).
  원문 문장은 어디에도 쓰지 않는다(규칙 7). 저장되는 것은 단어와 건수뿐.

사용: python pipeline/python/keywords.py [--date YYYY-MM-DD] [--dry-run] [--show N]
"""
import argparse
import json
import re
import sys
from collections import Counter, defaultdict

import collect_common as cc

TOP_N = 50
MIN_TEXTS = 2

# 어느 인물에게나 붙어 나와 워드클라우드에서 뜻이 없는 말
STOPWORDS = set("""
대통령 의원 국회의원 국회 대표 위원 위원장 장관 후보 정치 정치인 정당 여당 야당 여야 정부 대통령실 의원실
뉴스 속보 단독 종합 기자 기사 영상 사진 인터뷰 방송 유튜브 채널 댓글 구독 링크 출처 캡처 관련 내용 얘기 이야기
오늘 어제 내일 지금 요즘 이번 최근 올해 작년 내년 오전 오후 당시 현재 시간 하루 이후 이전 동안 사이
사람 인간 우리 자기 본인 누구 이거 그거 저거 여기 저기 거기 무엇 뭔가 때문 정도 경우 이유 생각 문제 상황 부분 사실 진짜 그냥 완전 자체 수준
말씀 발언 입장 주장 언급 질문 답변 소리 얘기 이름 처음 마지막 다음 하나 모두 전부 일부 이상 이하 가운데 가지 번째 모습
한국 대한민국 국민 나라 국가 서울 이날 소속 동시 이후 가능 필요 진행 예정 계획 결과 대상 과정 방식 의미 정말 역시 결국 계속
""".split())

# 욕설·비하어·혐오 표현(부분 일치로 거른다). 화면에 그대로 나가면 안 되는 말. 필요하면 추가한다.
BLOCKLIST = (
    "씨발", "시발", "ㅅㅂ", "병신", "ㅂㅅ", "새끼", "색히", "개새", "좆", "존나", "졸라", "지랄", "염병", "미친", "또라이", "똘추", "머저리",
    "쓰레기", "버러지", "벌레", "틀딱", "한남", "한녀", "김치녀", "된장녀", "맘충", "급식충", "충", "홍어", "전라디언", "개쌍도", "짱깨", "쪽바리",
    "빨갱이", "좌빨", "좌좀", "수꼴", "토착왜구", "왜구", "대깨", "개딸", "개돼지", "2찍", "1찍", "찢", "쥴리", "문재앙", "윤두창", "굥", "쩝쩝",
    "내란견", "젓가락", "딸배", "창녀", "걸레", "애미", "애비", "느금", "뒤져", "죽어", "자살", "살인마", "강간", "성폭",
)
WORD_RE = re.compile(r"^[가-힣A-Za-z][가-힣A-Za-z0-9]+$")


def blocked(word: str) -> bool:
    return any(b in word for b in BLOCKLIST)


def name_parts(name: str) -> set[str]:
    """인물 본인 이름과, 형태소 분석기가 이름을 쪼갰을 때 나올 수 있는 조각(성 뺀 이름)."""
    return {name, name[1:]} if len(name) >= 3 else {name}


def nouns(kiwi, text: str) -> set[str]:
    """글 하나에서 쓸 만한 명사 집합."""
    out = set()
    for tok in kiwi.tokenize(text, normalize_coda=True):
        if tok.tag not in ("NNG", "NNP"):
            continue
        w = tok.form.strip()
        if len(w) < 2 or not WORD_RE.match(w) or w in STOPWORDS or blocked(w):
            continue
        out.add(w)
    return out


def count_keywords(rows: list[dict], kiwi) -> dict[tuple[str, str], Counter]:
    """(person_id, source) → 단어별 '그 단어가 나온 글 수'."""
    counts: dict[tuple[str, str], Counter] = defaultdict(Counter)
    for r in rows:
        own = name_parts(r.get("person_name") or "")
        words = nouns(kiwi, cc_url_free(r["text"])) - own
        counts[(r["person_id"], r["source"])].update(words)
    return counts


URL_RE = re.compile(r"https?://\S+")


def cc_url_free(text: str) -> str:
    return URL_RE.sub(" ", text)


def top_rows(counts: dict[tuple[str, str], Counter], snapshot_date: str) -> list[dict]:
    rows = []
    for (person_id, source), c in sorted(counts.items()):
        kept = [(w, n) for w, n in c.items() if n >= MIN_TEXTS]
        kept.sort(key=lambda x: (-x[1], x[0]))
        rows.extend({"snapshot_date": snapshot_date, "person_id": person_id, "source": source, "word": w, "n": n}
                    for w, n in kept[:TOP_N])
    return rows


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--date", default=None, help="처리 날짜 YYYY-MM-DD (기본 KST 오늘)")
    parser.add_argument("--dry-run", action="store_true", help="파일을 쓰지 않고 요약만 출력")
    parser.add_argument("--show", type=int, default=0, metavar="N", help="글이 많은 인물 N명의 상위 단어를 출력(확인용)")
    args = parser.parse_args()
    snapshot_date = args.date or cc.kst_today()
    path = cc.sentiment_input_path(snapshot_date)
    if not path.exists():
        print(f"입력 없음: {path} — 건너뜀")
        return
    rows = [json.loads(l) for l in path.read_text(encoding="utf-8").splitlines() if l.strip()]
    rows = [r for r in rows if r.get("text")]

    try:
        from kiwipiepy import Kiwi
    except ImportError:
        sys.exit("kiwipiepy가 필요합니다: pip install -r pipeline/requirements.txt")
    kiwi = Kiwi()
    # 그날 글에 나온 인물 이름을 사전에 넣어, 이름이 '장동'+'혁'처럼 쪼개져 조각이 단어로 세어지는 것을 막는다
    for name in sorted({r.get("person_name") or "" for r in rows}):
        if len(name) >= 2:
            kiwi.add_user_word(name, "NNP")
    counts = count_keywords(rows, kiwi)
    out = top_rows(counts, snapshot_date)
    people = {r["person_id"] for r in out}
    print(f"{snapshot_date}: 글 {len(rows)}건 → 인물 {len(people)}명, 단어 행 {len(out)}개 (인물×출처별 상위 {TOP_N}, {MIN_TEXTS}건 이상)")

    if args.show:
        names = {r["person_id"]: r.get("person_name", r["person_id"]) for r in rows}
        merged: dict[str, Counter] = defaultdict(Counter)
        for r in out:
            merged[r["person_id"]][r["word"]] += r["n"]
        n_texts = Counter(r["person_id"] for r in rows)
        for pid, _ in n_texts.most_common(args.show):
            print(f"  {names[pid]} (글 {n_texts[pid]}건): " + ", ".join(f"{w} {n}" for w, n in merged[pid].most_common(15)))

    if args.dry_run:
        print("드라이런: 파일 미저장")
        return
    if out:
        print(f"저장: {cc.write_jsonl(cc.OUT_DIR / f'keywords_{cc.snapshot_tag(snapshot_date)}.jsonl', out)} ({len(out)}행)")


if __name__ == "__main__":
    main()
