"""점수·등급 계산 테스트(BigQuery 조회 없음). 계약: docs/stage3_spec.md"""
import datetime as dt

import pytest

score = pytest.importorskip("score")  # google-cloud-bigquery가 없으면 건너뜀

DAY = dt.date(2026, 11, 29)


def _row(source: str, pos: int, neu: int, neg: int, age: int = 0, intensity: float | None = 2.0) -> dict:
    return {"snapshot_date": DAY - dt.timedelta(days=age), "source": source,
            "n_pos": pos, "n_neu": neu, "n_neg": neg, "intensity_avg": intensity}


def test_no_data_and_too_few_samples_have_no_score():
    assert score.score_person([], DAY)["score"] is None
    res = score.score_person([_row("gnews", 5, 0, 4)], DAY)
    assert res["score"] is None and res["n_samples"] == 9


def test_balanced_sentiment_is_fifty():
    res = score.score_person([_row("gnews", 10, 5, 10)], DAY)
    assert res["score"] == 50.0
    assert res["grade"] is None  # 등급은 assign_grades가 채운다


def test_shrinkage_pulls_small_samples_toward_fifty():
    small = score.score_person([_row("gnews", 10, 0, 0)], DAY)["score"]
    large = score.score_person([_row("gnews", 200, 0, 0)], DAY)["score"]
    assert 50 < small < large <= 100
    # 표본 20건이면 원래 비율의 절반: net = 20/(20+20) = 0.5 → 75점
    assert score.score_person([_row("gnews", 20, 0, 0)], DAY)["score"] == 75.0


def test_recent_days_weigh_more():
    recent_bad = score.score_person([_row("dc", 0, 0, 20, age=0), _row("dc", 20, 0, 0, age=27)], DAY)["score"]
    old_bad = score.score_person([_row("dc", 0, 0, 20, age=27), _row("dc", 20, 0, 0, age=0)], DAY)["score"]
    assert recent_bad < 50 < old_bad


def test_source_weights_are_renormalized_over_present_sources():
    only_news = score.score_person([_row("gnews", 20, 0, 0)], DAY)["score"]
    assert only_news == 75.0  # 다른 소스가 없으면 뉴스만으로 100%
    mixed = score.score_person([_row("gnews", 20, 0, 0), _row("dc", 0, 0, 20)], DAY)
    w = score.SOURCE_WEIGHT
    expected = round(50 + 50 * (w["gnews"] * 0.5 - w["dc"] * 0.5) / (w["gnews"] + w["dc"]), 1)
    assert mixed["score"] == expected


def _out(scores: list[float | None]) -> list[dict]:
    return [{"score": s, "grade": None, "grade_label": None, "components": {}} for s in scores]


def test_absolute_grades_at_cutoffs():
    rows = _out([95.0, 90.0, 89.9, 80.0, 79.9, 70.0])
    score.assign_grades(rows)
    assert [r["grade_label"] for r in rows] == ["S", "S", "AAA", "AAA", "AA", "AA"]
    assert all(r["components"]["grading"] == {"mode": "absolute"} for r in rows)


def test_relative_grades_follow_band_shares():
    rows = _out([69.0 - i * 0.1 for i in range(100)])  # 전부 다른 점수 100명
    score.assign_grades(rows)
    counts: dict[str, int] = {}
    for r in rows:
        counts[r["grade_label"]] = counts.get(r["grade_label"], 0) + 1
    assert counts == {"A": 5, "B+": 10, "B": 20, "C+": 30, "C": 20, "D": 10, "F": 5}
    assert rows[0]["components"]["grading"] == {"mode": "relative", "pool": 100, "rank": 1, "top_pct": 0.0}


def test_ties_share_a_grade_and_missing_scores_stay_empty():
    rows = _out([60.0, 60.0, None, 40.0])
    score.assign_grades(rows)
    assert rows[0]["grade"] == rows[1]["grade"]
    assert rows[2]["grade"] is None and "grading" not in rows[2]["components"]
    assert rows[3]["grade"] > rows[0]["grade"]


def test_absolute_scores_are_not_in_relative_pool():
    rows = _out([95.0, 60.0])
    score.assign_grades(rows)
    assert rows[1]["components"]["grading"]["pool"] == 1
    assert rows[1]["grade_label"] == "A"


def test_community_share_is_split_among_present_sites():
    w = score.source_weights({"gnews", "dc", "bobae"})
    assert w["gnews"] == 0.20
    assert w["dc"] == w["bobae"] == 0.15
    assert score.source_weights({"dc"}) == {"dc": 0.30}
    assert score.source_weights({"unknown"}) == {"unknown": 0.0}


def test_group_shares_sum_to_one():
    assert abs(sum(share for share, _ in score.SOURCE_GROUPS.values()) - 1.0) < 1e-9


# ---------- v5: 전체 평균 쪽으로 수축, 50점 = 전체 평균 ----------
def _targets(*ids: str) -> list[dict]:
    return [{"person_id": i, "name": i, "role": "국회의원"} for i in ids]


def _prow(pid: str, source: str, pos: int, neu: int, neg: int) -> dict:
    return {"person_id": pid, **_row(source, pos, neu, neg)}


def test_population_prior_is_pooled_ratio():
    accs = [score.accumulate([_row("youtube", 0, 0, 30)], DAY), score.accumulate([_row("youtube", 10, 0, 0)], DAY)]
    assert score.population_priors(accs) == {"youtube": pytest.approx((10 - 30) / 40)}


def test_few_samples_no_longer_beat_the_average():
    # 대부분은 댓글이 부정적(-0.5), 한 명은 글이 10건뿐이고 전부 중립
    rows = [_prow(f"M{i}", "youtube", 50, 0, 150) for i in range(10)] + [_prow("QUIET", "youtube", 0, 10, 0)]
    out = {r["person_id"]: r for r in score.score_all(_targets(*[f"M{i}" for i in range(10)], "QUIET"), rows, DAY)}
    typical, quiet = out["M0"]["score"], out["QUIET"]["score"]
    assert 49 <= typical <= 51                    # 전체 평균인 사람이 50점
    assert typical < quiet < typical + 10        # 중립 10건만으로는 평균에서 조금만 올라간다(v4였다면 50 대 25로 크게 벌어짐)
    assert out["QUIET"]["components"]["shrink_to"] == "population_mean"


def test_missing_source_is_filled_with_population_mean():
    rows = ([_prow(f"M{i}", "gnews", 5, 40, 5) for i in range(5)] + [_prow(f"M{i}", "youtube", 20, 0, 80) for i in range(5)]
            + [_prow("NEWSONLY", "gnews", 5, 40, 5)])
    out = {r["person_id"]: r for r in score.score_all(_targets(*[f"M{i}" for i in range(5)], "NEWSONLY"), rows, DAY)}
    src = out["NEWSONLY"]["components"]["sources"]
    assert src["youtube"]["n"] == 0 and src["youtube"]["net"] == src["youtube"]["prior"] < 0
    # 뉴스만 있는 사람이 댓글까지 있는 평균적인 사람보다 유리해지지 않는다
    assert abs(out["NEWSONLY"]["score"] - out["M0"]["score"]) < 3


def test_score_all_emits_everyone_and_grades():
    rows = [_prow("A", "gnews", 30, 0, 0), _prow("B", "gnews", 0, 0, 30)]
    out = score.score_all(_targets("A", "B", "NODATA"), rows, DAY)
    assert [r["person_id"] for r in out] == ["A", "B", "NODATA"]
    assert out[0]["score"] > 50 > out[1]["score"] and out[2]["score"] is None
    assert out[0]["grade"] < out[1]["grade"] and all(r["method_version"] == score.METHOD_VERSION for r in out)
