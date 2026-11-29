"""워드클라우드 단어 추출(keywords)·AI 요약(summarize)의 순수 함수 테스트(API 호출 없음)."""
import json
from types import SimpleNamespace

import pytest

import summarize

keywords = pytest.importorskip("keywords")


def _row(pid: str, name: str, source: str, text: str) -> dict:
    return {"id": f"{source}:{pid}:{hash(text)}", "person_id": pid, "person_name": name, "role": "국회의원", "source": source, "text": text}


@pytest.fixture(scope="module")
def kiwi():
    kiwipiepy = pytest.importorskip("kiwipiepy")
    k = kiwipiepy.Kiwi()
    k.add_user_word("홍길동", "NNP")
    return k


def test_keywords_drop_own_name_stopwords_and_blocked(kiwi):
    rows = [
        _row("A", "홍길동", "dc", "홍길동 의원 부동산 정책 발표 https://example.com/x"),
        _row("A", "홍길동", "dc", "홍길동 부동산 정책 진짜 병신 같다"),
        _row("A", "홍길동", "dc", "부동산 부동산 부동산"),
    ]
    counts = keywords.count_keywords(rows, kiwi)[("A", "dc")]
    assert counts["부동산"] == 3          # 한 글에서 여러 번 나와도 글 수로 센다
    assert counts["정책"] == 2
    assert "홍길동" not in counts and "길동" not in counts
    assert "의원" not in counts and "병신" not in counts
    assert not any("example" in w for w in counts)


def test_top_rows_needs_two_texts_and_is_sorted(kiwi):
    rows = [_row("A", "홍길동", "gnews", t) for t in ("예산 심사 논란", "예산 심사", "예산 통과", "청문회")]
    out = keywords.top_rows(keywords.count_keywords(rows, kiwi), "2026-11-29")
    assert [(r["word"], r["n"]) for r in out] == [("예산", 3), ("심사", 2)]
    assert all(set(r) == {"snapshot_date", "person_id", "source", "word", "n"} for r in out)


def test_blocked_is_substring_match():
    assert keywords.blocked("개새끼들") and keywords.blocked("틀딱") and not keywords.blocked("예산")


def test_pick_texts_caps_and_mixes_sources():
    rows = [_row("A", "홍길동", "gnews", f"뉴스 {i}") for i in range(100)] + [_row("A", "홍길동", "dc", f"글 {i}") for i in range(5)]
    picked = summarize.pick_texts(rows, "2026-11-29")
    assert len(picked) == summarize.MAX_TEXTS
    assert sum(r["source"] == "dc" for r in picked) == 5      # 적은 출처도 빠지지 않는다
    assert [r["id"] for r in picked] == [r["id"] for r in summarize.pick_texts(
        [_row("A", "홍길동", "gnews", f"뉴스 {i}") for i in range(100)] + [_row("A", "홍길동", "dc", f"글 {i}") for i in range(5)], "2026-11-29")]


def test_user_message_truncates_and_lists_counts():
    rows = [_row("A", "홍길동", "dc", "가" * 1000)]
    msg = summarize.user_message(rows[0], rows, {"dc": {"n_pos": 1, "n_neu": 2, "n_neg": 3}})
    assert "대상 인물: 홍길동 (국회의원)" in msg and "1/2/3" in msg
    assert "가" * summarize.TEXT_CHARS in msg and "가" * (summarize.TEXT_CHARS + 1) not in msg


def _result(payload, kind: str = "succeeded", stop_reason: str = "end_turn"):
    text = payload if isinstance(payload, str) else json.dumps(payload, ensure_ascii=False)
    msg = SimpleNamespace(stop_reason=stop_reason, content=[SimpleNamespace(type="text", text=text)])
    return SimpleNamespace(result=SimpleNamespace(type=kind, message=msg))


def test_parse_summary_states():
    ok = {"enough": True, "summary": " 요약  문장입니다. ", "positive": ["가", "나", "다", "라"], "negative": []}
    data, status = summarize.parse_summary(_result(ok))
    assert status == "ok" and data == {"summary": "요약 문장입니다.", "positive": ["가", "나", "다"], "negative": []}
    assert summarize.parse_summary(_result({**ok, "enough": False})) == (None, "not_enough")
    assert summarize.parse_summary(_result("not json")) == (None, "parse_fail")
    assert summarize.parse_summary(_result({**ok, "summary": ""})) == (None, "parse_fail")
    assert summarize.parse_summary(_result(ok, kind="errored")) == (None, "errored")
    assert summarize.parse_summary(_result(ok, stop_reason="refusal")) == (None, "refusal")


def test_estimate_grows_with_jobs():
    jobs = [{"message": "가" * 2000}] * 10
    assert summarize.estimate_krw(jobs, 1500) > summarize.estimate_krw(jobs[:2], 1500) > 0
