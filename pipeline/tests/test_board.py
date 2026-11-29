"""커뮤니티 수집기(collect_board·board_sites)의 순수 함수 테스트(네트워크 없음)."""
import datetime as dt

import board_sites as bs
import collect_board as cb
import collect_common as cc

NOW = dt.datetime(2026, 11, 29, 4, 0, tzinfo=cc.KST)


def test_approx_time_formats():
    assert bs.approx_time("03:10", NOW) == NOW.replace(hour=3, minute=10)
    # 지금보다 늦은 시각이면 어제 글
    assert bs.approx_time("23:50", NOW) == dt.datetime(2026, 11, 28, 23, 50, tzinfo=cc.KST)
    # 날짜만 있으면 그날 23:59
    assert bs.approx_time("11/28", NOW) == dt.datetime(2026, 11, 28, 23, 59, 59, tzinfo=cc.KST)
    assert bs.approx_time("2026.11.27", NOW) == dt.datetime(2026, 11, 27, 23, 59, 59, tzinfo=cc.KST)
    assert bs.approx_time("26.11.27", NOW) == dt.datetime(2026, 11, 27, 23, 59, 59, tzinfo=cc.KST)
    # 연초에 본 12월 날짜는 작년
    jan = dt.datetime(2027, 1, 2, 4, 0, tzinfo=cc.KST)
    assert bs.approx_time("12/31", jan).year == 2026
    assert bs.approx_time("공지", NOW) is None
    assert bs.approx_time("13/45", NOW) is None


def test_extract_body_cuts_at_markers_and_strips_tags():
    site = bs.SITES["bobae"]
    page = ('<html><div class="bodyCont" id="x"><p>첫 문장.</p><script>var a=1;</script><br>둘째 &amp; 셋째</div>'
            ' 0 2 본 게시물을 뉴스 및 기타 매체에서 인용하실 때는<div class="cmt">댓글</div>')
    assert bs.extract_body(page, site) == "첫 문장. 둘째 & 셋째"
    assert bs.extract_body("<html>본문 없음</html>", site) == ""


def test_ruliweb_list_marks_non_political_rows():
    row = ('<tr class="table_body blocktarget"><td class="divsn text_over"><a href="#">{cate}</a></td>'
           '<td class="subject"><a class="subject_link deco" href="https://bbs.ruliweb.com/community/board/300148/read/{no}?">'
           ' {title} </a><span class="num_reply">(<span>17</span>)</span></td><td class="time"> 03:00 </td></tr>')
    page = row.format(cate="정치", no=1, title="홍길동 발언 (17)") + row.format(cate="유머", no=2, title="홍길동 닮은 고양이")
    posts = bs.ruli_parse_list(page, "300148", NOW)
    assert [(p["title"], p["match"], p["comments"]) for p in posts] == [("홍길동 발언", True, 17), ("홍길동 닮은 고양이", False, 17)]
    assert posts[0]["url"] == "https://bbs.ruliweb.com/community/board/300148/read/1"
    hits = cb.match_posts(posts, [{"person_id": "A", "name": "홍길동"}])
    assert [p["title"] for p in hits["A"]] == ["홍길동 발언"]


def _post(url: str, comments: int, minutes_ago: int = 0) -> dict:
    return {"url": url, "title": url, "comments": comments, "posted_at": NOW - dt.timedelta(minutes=minutes_ago)}


def test_pick_for_body_round_robin_and_caps():
    shared = _post("shared", 50)
    hits = {"A": [_post(f"a{i}", i) for i in range(20)] + [shared], "B": [shared, _post("b1", 1)], "C": []}
    picked = cb.pick_for_body(hits, per_person=3, max_total=100)
    urls = [p["url"] for p in picked]
    assert urls.count("shared") == 1            # 두 사람에게 걸린 글은 한 번만
    assert set(urls) == {"shared", "a19", "a18", "b1"}
    # 전체 상한이 작으면 인물을 돌아가며 한 건씩 뽑다가 멈춘다
    assert {p["url"] for p in cb.pick_for_body(hits, per_person=3, max_total=2)} == {"shared", "a19"}


def test_sentiment_text_joins_title_and_body():
    assert cb.sentiment_text({"title": "제목", "body": "본문"}) == "제목 / 본문"
    assert cb.sentiment_text({"title": "제목", "body": ""}) == "제목"
    assert cb.sentiment_text({"title": "제목"}) == "제목"
    assert cb.sentiment_text({"title": "제목", "body": "제목"}) == "제목"
