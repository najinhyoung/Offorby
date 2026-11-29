"""인물별 "AI 요약" 배치 — 그날 수집한 글 표본을 Claude Haiku가 읽고 최근 여론을 2~3문장으로 요약한다.
계약: docs/stage4_spec.md "3단계". CLAUDE.md 규칙 3이 허용하는 두 번째 LLM 호출(감성 평가, 인물 요약).

사용: python pipeline/claude/summarize.py [--date YYYY-MM-DD] [--dry-run] [--review N] [--limit N]
입력: pipeline/tmp/sentiment_input_YYYYMMDD.jsonl (수집기가 쓴 원문; 감성 평가를 --keep-input으로 돌린 뒤 실행)
      pipeline/out/sentiment_YYYYMMDD.jsonl      (있으면 출처별 긍·중·부 건수를 함께 준다)
출력: pipeline/out/summaries_YYYYMMDD.jsonl → summaries (snapshot_date, person_id, summary, points, n_texts, model, prompt_version, batch_id)

원문은 요청 본문으로만 쓰고 저장하지 않는다(규칙 7). 저장되는 것은 AI가 새로 쓴 요약문뿐이다.
그날 글이 MIN_TEXTS건 미만인 인물은 만들지 않는다(화면은 가장 최근 요약을 계속 보여준다).
배치가 폴링 시간 안에 끝나지 않으면 그날 요약은 건너뛴다(다음 날 다시 만든다. 감성과 달리 누적 집계가 아니라 회수하지 않는다).

환경변수:
  ANTHROPIC_API_KEY            없으면 경고 후 종료 0 (--dry-run은 키 없이 동작)
  SUMMARY_DAILY_BUDGET_KRW     일 비용 상한 ₩ (기본 1000) — 넘으면 글이 많은 인물부터 남기고 줄인다
  SUMMARY_POLL_MINUTES         배치 완료 폴링 최대 분 (기본 30)
"""
from __future__ import annotations

import argparse
import json
import os
import pathlib
import random
import sys
from collections import defaultdict

import sentiment as st  # 같은 폴더: 모델·단가·배치 폴링·custom_id 재사용

PROMPT_FILE = pathlib.Path(__file__).with_name("summary_prompt_v1.md")
PROMPT_VERSION = "v1"
MODEL = st.MODEL
MIN_TEXTS = 10          # 그날 글이 이보다 적으면 요약하지 않는다
MAX_TEXTS = 40          # 인물당 요약에 넣는 글 수
TEXT_CHARS = 300        # 글 하나를 이 길이에서 자른다
MAX_TOKENS = 600
EST_OUTPUT_TOKENS = 250

OUTPUT_SCHEMA = {
    "type": "object",
    "properties": {
        "enough": {"type": "boolean"},
        "summary": {"type": "string"},
        "positive": {"type": "array", "items": {"type": "string"}},
        "negative": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["enough", "summary", "positive", "negative"],
    "additionalProperties": False,
}


def pick_texts(rows: list[dict], date: str) -> list[dict]:
    """한 인물의 글에서 최대 MAX_TEXTS건. 출처가 한쪽으로 쏠리지 않게 출처를 돌아가며 한 건씩 뽑는다(시드 = 날짜)."""
    rng = random.Random(f"{date}:{rows[0]['person_id']}")
    by_source: dict[str, list[dict]] = defaultdict(list)
    for r in rows:
        by_source[r["source"]].append(r)
    for g in by_source.values():
        rng.shuffle(g)
    out: list[dict] = []
    queues = [by_source[s] for s in sorted(by_source)]
    i = 0
    while len(out) < MAX_TEXTS and any(queues):
        q = queues[i % len(queues)]
        if q:
            out.append(q.pop())
        i += 1
    return out


def user_message(person: dict, texts: list[dict], counts: dict[str, dict]) -> str:
    lines = [f"대상 인물: {person['person_name']} ({person['role']})"]
    if counts:
        lines.append("출처별 판정 건수(긍정/중립/부정):")
        for src in sorted(counts):
            c = counts[src]
            lines.append(f"- {st.SOURCE_LABEL.get(src, src)}: {c['n_pos']}/{c['n_neu']}/{c['n_neg']}")
    lines.append(f"글 {len(texts)}건:")
    for n, r in enumerate(texts, 1):
        text = " ".join(r["text"].split())[:TEXT_CHARS]
        lines.append(f"{n}. [{st.SOURCE_LABEL.get(r['source'], r['source'])}] {text}")
    return "\n".join(lines)


def build_requests(jobs: list[dict], system_prompt: str) -> list[dict]:
    system = [{"type": "text", "text": system_prompt, "cache_control": {"type": "ephemeral"}}]
    return [{
        "custom_id": st.custom_id(f"sum:{j['person_id']}"),
        "params": {
            "model": MODEL,
            "max_tokens": MAX_TOKENS,
            "thinking": {"type": "disabled"},
            "output_config": {"effort": "low", "format": {"type": "json_schema", "schema": OUTPUT_SCHEMA}},
            "system": system,
            "messages": [{"role": "user", "content": j["message"]}],
        },
    } for j in jobs]


def estimate_krw(jobs: list[dict], system_tokens: int) -> float:
    n = len(jobs)
    user_tokens = sum(st.est_tokens(j["message"]) for j in jobs)
    usd = (system_tokens * st.USD_PER_MTOK_CACHE_WRITE + system_tokens * max(0, n - 1) * st.USD_PER_MTOK_CACHE_READ
           + user_tokens * st.USD_PER_MTOK_INPUT + n * EST_OUTPUT_TOKENS * st.USD_PER_MTOK_OUTPUT) / 1e6
    return usd * st.KRW_PER_USD


def clean_points(items) -> list[str]:
    return [" ".join(str(x).split()) for x in (items or []) if str(x).strip()][:3]


def parse_summary(result) -> tuple[dict | None, str]:
    """(요약 dict 또는 None, 상태) — 상태 ∈ ok | not_enough | errored | refusal | parse_fail."""
    if result.result.type != "succeeded":
        return None, "errored"
    msg = result.result.message
    if msg.stop_reason == "refusal":
        return None, "refusal"
    text = next((b.text for b in msg.content if b.type == "text"), "")
    try:
        data = json.loads(text)
        summary = " ".join(str(data["summary"]).split())
        if not isinstance(data["enough"], bool) or not summary:
            raise ValueError("schema")
        if not data["enough"]:
            return None, "not_enough"
        return {"summary": summary, "positive": clean_points(data.get("positive")), "negative": clean_points(data.get("negative"))}, "ok"
    except (ValueError, KeyError, TypeError, json.JSONDecodeError):
        return None, "parse_fail"


def load_counts(date: str) -> dict[str, dict[str, dict]]:
    """person_id → source → {n_pos, n_neu, n_neg} (그날 감성 결과가 있으면)."""
    path = st.OUT_DIR / f"sentiment_{st.compact(date)}.jsonl"
    out: dict[str, dict[str, dict]] = defaultdict(dict)
    if path.exists():
        for line in path.read_text(encoding="utf-8").splitlines():
            if line.strip():
                r = json.loads(line)
                out[r["person_id"]][r["source"]] = {k: r.get(k) or 0 for k in ("n_pos", "n_neu", "n_neg")}
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--date", default=st.kst_today(), help="처리 날짜 YYYY-MM-DD (기본 KST 오늘)")
    parser.add_argument("--dry-run", action="store_true", help="API 호출 없이 대상 인물 수·추정 비용만 출력")
    parser.add_argument("--review", type=int, default=0, metavar="N", help="결과 N건을 stdout에 출력(검수용)")
    parser.add_argument("--limit", type=int, default=0, metavar="N", help="글이 많은 순 N명만(0 = 전원, 테스트용)")
    parser.add_argument("--poll-minutes", type=int, default=st.env_int("SUMMARY_POLL_MINUTES", 30))
    args = parser.parse_args()
    try:
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError):
        pass

    date = args.date
    budget_krw = float(os.environ.get("SUMMARY_DAILY_BUDGET_KRW", "").strip() or 1000)
    system_prompt = PROMPT_FILE.read_text(encoding="utf-8").strip()
    system_tokens = st.est_tokens(system_prompt)
    print(f"모델 {MODEL} · 요약 프롬프트 {PROMPT_VERSION}(≈{system_tokens} 토큰) · 날짜 {date}")

    input_path = st.TMP_DIR / f"sentiment_input_{st.compact(date)}.jsonl"
    if not input_path.exists():
        print(f"입력 없음: {input_path} — 요약 건너뜀")
        return
    by_person: dict[str, list[dict]] = defaultdict(list)
    for r in st.load_input(input_path):
        by_person[r["person_id"]].append(r)
    counts = load_counts(date)
    people = sorted((rows for rows in by_person.values() if len(rows) >= MIN_TEXTS), key=lambda rows: (-len(rows), rows[0]["person_id"]))
    if args.limit:
        people = people[:args.limit]
    jobs = []
    for rows in people:
        texts = pick_texts(rows, date)
        jobs.append({"person_id": rows[0]["person_id"], "person_name": rows[0]["person_name"], "n_texts": len(texts),
                     "message": user_message(rows[0], texts, counts.get(rows[0]["person_id"], {}))})
    est = estimate_krw(jobs, system_tokens)
    while jobs and est > budget_krw:  # 글이 적은 인물부터 뺀다(jobs는 글 많은 순)
        jobs = jobs[: max(1, int(len(jobs) * budget_krw / est * 0.95))]
        new_est = estimate_krw(jobs, system_tokens)
        print(f"  추정 ₩{est:,.1f} > 예산 ₩{budget_krw:,.0f} → {len(jobs)}명으로 축소(₩{new_est:,.1f})")
        if new_est >= est:
            break
        est = new_est
    print(f"글 있는 인물 {len(by_person)}명 중 {MIN_TEXTS}건 이상 {len(people)}명 → 요약 요청 {len(jobs)}건, 추정 약 ₩{est:,.1f}")

    if args.dry_run:
        print("dry-run: API 호출 없음")
        return
    if not jobs:
        print("요약할 인물 없음 — 종료")
        return
    if not os.environ.get("ANTHROPIC_API_KEY"):
        print("경고: ANTHROPIC_API_KEY 없음 — 요약 건너뜀")
        return
    import anthropic

    client = anthropic.Anthropic()
    try:
        batch = client.messages.batches.create(requests=build_requests(jobs, system_prompt))
    except anthropic.APIStatusError as e:
        sys.exit(f"배치 생성 실패({e.status_code}): {e.message}")
    except anthropic.APIConnectionError as e:
        sys.exit(f"배치 생성 실패(네트워크): {e}")
    print(f"배치 생성: {batch.id} ({len(jobs)}건) — 최대 {args.poll_minutes}분 폴링")
    if st.poll_batch(client, batch.id, args.poll_minutes) is None:
        print(f"{args.poll_minutes}분 안에 끝나지 않음 — 오늘 요약은 건너뜁니다(화면은 이전 요약 유지)")
        return

    by_cid = {st.custom_id(f"sum:{j['person_id']}"): j for j in jobs}
    status_counts: dict[str, int] = defaultdict(int)
    usage = {"input_tokens": 0, "output_tokens": 0, "cache_read_input_tokens": 0, "cache_creation_input_tokens": 0}
    out_rows, reviewed = [], []
    for result in client.messages.batches.results(batch.id):
        job = by_cid.get(result.custom_id)
        if job is None:
            status_counts["unknown_id"] += 1
            continue
        data, status = parse_summary(result)
        status_counts[status] += 1
        if result.result.type == "succeeded":
            u = result.result.message.usage
            for k in usage:
                usage[k] += getattr(u, k, 0) or 0
        if data is None:
            continue
        out_rows.append({"snapshot_date": date, "person_id": job["person_id"], "summary": data["summary"],
                         "points": {"positive": data["positive"], "negative": data["negative"]},
                         "n_texts": job["n_texts"], "model": MODEL, "prompt_version": PROMPT_VERSION, "batch_id": batch.id})
        reviewed.append((job["person_name"], job["n_texts"], data))
    out_rows.sort(key=lambda r: r["person_id"])
    print(f"결과: 요약 {status_counts['ok']} / 내용 부족 {status_counts['not_enough']} / 오류 {status_counts['errored']} / "
          f"거부 {status_counts['refusal']} / 파싱 실패 {status_counts['parse_fail']}")
    print(f"  실제 토큰: 입력 {usage['input_tokens']:,} · 캐시읽기 {usage['cache_read_input_tokens']:,} · "
          f"캐시쓰기 {usage['cache_creation_input_tokens']:,} · 출력 {usage['output_tokens']:,} → 약 ₩{st.actual_cost_krw(usage):,.1f}")
    if out_rows:
        path = st.OUT_DIR / f"summaries_{st.compact(date)}.jsonl"
        st.write_jsonl(path, out_rows)
        print(f"저장: {path} ({len(out_rows)}행)")
    for name, n, d in reviewed[:args.review]:
        print(f"\n[{name} · 글 {n}건] {d['summary']}\n  + {d['positive']}\n  - {d['negative']}")


if __name__ == "__main__":
    main()
