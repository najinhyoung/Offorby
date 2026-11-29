"""수집기의 순수 함수 테스트(네트워크·BigQuery 없음)."""
import collect_common as cc
import collect_dc
import collect_youtube


def test_name_in_title_three_chars_is_substring():
    assert collect_dc.name_in_title("이재명", "이재명이 또")
    assert not collect_dc.name_in_title("이재명", "이재 명")


def test_name_in_title_two_chars_needs_boundary():
    # 다른 이름의 일부면 제외
    assert not collect_dc.name_in_title("박정", "박정희 시절")
    assert not collect_dc.name_in_title("김건", "김건희 특검")
    assert not collect_dc.name_in_title("황희", "황희찬 골")
    # 조사·호칭·비한글·문장 끝이면 인정
    assert collect_dc.name_in_title("박정", "박정 의원 발언")
    assert collect_dc.name_in_title("박정", "박정이 말했다")
    assert collect_dc.name_in_title("박정", "오늘의 박정")
    # 앞의 오탐 뒤에 진짜 언급이 있으면 인정
    assert collect_dc.name_in_title("박정", "박정희 얘기하다 박정, 등장")


def test_name_in_title_empty_name():
    assert not collect_dc.name_in_title("", "아무 제목")


def test_sentiment_id_differs_per_person():
    a = {"person_id": "A1", "name": "박지원", "role": "국회의원"}
    b = {"person_id": "B2", "name": "박지원", "role": "국회의원"}
    ra = cc.make_sentiment_rows(a, "dc", ["박지원 발언 논란"])
    rb = cc.make_sentiment_rows(b, "dc", ["박지원 발언 논란"])
    assert ra[0]["id"] != rb[0]["id"]
    assert ra[0]["text"] == rb[0]["text"]


def test_make_sentiment_rows_dedupes_and_normalizes():
    t = {"person_id": "A1", "name": "홍길동", "role": "국회의원"}
    rows = cc.make_sentiment_rows(t, "gnews", ["같은  제목", "같은 제목", "", None, "다른 제목"])
    assert [r["text"] for r in rows] == ["같은 제목", "다른 제목"]
    assert all(r["person_id"] == "A1" and r["source"] == "gnews" for r in rows)


def _targets(n_members: int) -> list[dict]:
    rows = [{"person_id": "PRESIDENT", "name": "대통령", "role": "대통령", "sample_rank": 1}]
    rows += [{"person_id": f"M{i}", "name": f"의원{i}", "role": "국회의원", "sample_rank": i + 2} for i in range(n_members)]
    return rows


def test_rotate_targets_covers_everyone_in_one_cycle():
    targets = _targets(300)
    seen: set[str] = set()
    for day in ("2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"):
        picked, cycle, _ = collect_youtube.rotate_targets(targets, 80, day)
        assert cycle == 4
        assert picked[0]["person_id"] == "PRESIDENT"  # 대통령은 매일
        assert len(picked) <= 81
        seen.update(t["person_id"] for t in picked)
    assert len(seen) == 301


def test_rotate_targets_no_rotation_when_small():
    targets = _targets(20)
    picked, cycle, idx = collect_youtube.rotate_targets(targets, 80, "2026-11-29")
    assert (len(picked), cycle, idx) == (21, 1, 0)
    picked, cycle, _ = collect_youtube.rotate_targets(targets, 0, "2026-11-29")
    assert (len(picked), cycle) == (21, 1)
