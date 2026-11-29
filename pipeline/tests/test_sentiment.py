"""감성 배치의 순수 함수 테스트(API 호출 없음)."""
import json
import re
from types import SimpleNamespace

import collect_common as cc
import sentiment


def _rows(person: str, source: str, n: int) -> list[dict]:
    return [{"id": f"{source}:{person}:{i}", "person_id": person, "person_name": person, "role": "국회의원",
             "source": source, "text": f"글 {i} " + "가" * 20} for i in range(n)]


def test_sample_rows_caps_each_group_and_is_deterministic():
    rows = _rows("A", "dc", 120) + _rows("A", "gnews", 10) + _rows("B", "dc", 60)
    s1 = sentiment.sample_rows(list(rows), 50, "2026-11-29")
    s2 = sentiment.sample_rows(list(rows), 50, "2026-11-29")
    assert [r["id"] for r in s1] == [r["id"] for r in s2]
    assert len(s1) == 50 + 10 + 50


def test_shrink_keeps_at_least_one_per_group():
    rows = _rows("A", "dc", 40) + _rows("B", "dc", 1)
    out = sentiment.shrink(rows, 0.1)
    assert sum(r["person_id"] == "A" for r in out) == 4
    assert sum(r["person_id"] == "B" for r in out) == 1


def test_estimate_cost_grows_with_rows_and_cache_is_cheaper():
    small = sentiment.estimate_cost(_rows("A", "dc", 10), 1000)
    big = sentiment.estimate_cost(_rows("A", "dc", 100), 1000)
    assert big["krw"] > small["krw"] > 0
    assert big["krw"] < big["krw_no_cache"]
    assert big["n"] == 100


def test_custom_id_is_valid_and_unique_per_person():
    a = cc.make_sentiment_rows({"person_id": "A1", "name": "박지원", "role": "국회의원"}, "ytnews", ["같은 글"])[0]
    b = cc.make_sentiment_rows({"person_id": "B2", "name": "박지원", "role": "국회의원"}, "ytnews", ["같은 글"])[0]
    ca, cb = sentiment.custom_id(a["id"]), sentiment.custom_id(b["id"])
    assert re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", ca)
    assert ca != cb


def test_load_input_keeps_same_text_for_two_people(tmp_path):
    rows = (cc.make_sentiment_rows({"person_id": "A1", "name": "박지원", "role": "국회의원"}, "dc", ["박지원 논란"])
            + cc.make_sentiment_rows({"person_id": "B2", "name": "박지원", "role": "국회의원"}, "dc", ["박지원 논란"]))
    path = tmp_path / "in.jsonl"
    path.write_text("\n".join(json.dumps(r, ensure_ascii=False) for r in rows + rows), encoding="utf-8")
    loaded = sentiment.load_input(path)
    assert sorted(r["person_id"] for r in loaded) == ["A1", "B2"]


def _result(text: str, kind: str = "succeeded", stop_reason: str = "end_turn"):
    msg = SimpleNamespace(stop_reason=stop_reason, content=[SimpleNamespace(type="text", text=text)])
    return SimpleNamespace(result=SimpleNamespace(type=kind, message=msg))


def test_parse_result_ok_and_failures():
    ok = _result('{"about_person": true, "label": "neg", "intensity": 2}')
    assert sentiment.parse_result(ok) == ({"about_person": True, "label": "neg", "intensity": 2}, "ok")
    assert sentiment.parse_result(_result("", kind="errored")) == (None, "errored")
    assert sentiment.parse_result(_result("", stop_reason="refusal")) == (None, "refusal")
    assert sentiment.parse_result(_result("not json")) == (None, "parse_fail")
    assert sentiment.parse_result(_result('{"about_person": true, "label": "bad", "intensity": 2}')) == (None, "parse_fail")
    assert sentiment.parse_result(_result('{"about_person": "yes", "label": "pos", "intensity": 1}')) == (None, "parse_fail")
