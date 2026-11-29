"""collect_board.py가 읽는 커뮤니티 사이트 정의(목록 URL, 목록 파서, 본문 위치).

선정 기준(2026-11-29 robots.txt 실측, `User-agent: *`):
- 디시인사이드 gall.dcinside.com: `Allow: /`. 갤러리 목록·글 보기 허용(차단 갤러리 목록은 dc_galleries.py 참고).
- 보배드림 www.bobaedream.co.kr: `Allow: /`. 정치 게시판(code=politic) 목록·글 보기.
- 루리웹 bbs.ruliweb.com: 검색(`/search`, `search_key=`)·`cate=`·`view=`·`orderby=` 등 파라미터는 Disallow.
  → 파라미터 없는 게시판 목록(`?page=N`만)과 `/read/{id}` 글 보기만 쓴다. 분류(cate) 필터 URL은 쓰지 않고
    목록의 분류 칸이 '정치'·'사회'인 글만 코드에서 고른다.
제외(같은 날 확인):
- 뽐뿌: robots는 `/zboard/` 허용이지만 수집기 UA에 403 → 제외.
- 클리앙: `Disallow: /*?*` 라 게시판 첫 페이지(약 30건)만 읽을 수 있어 표본이 되지 않음 + 봇 차단 경고 → 제외.
- 에펨코리아·엠엘비파크: `Disallow: /`. 더쿠: AI 이용 제한 신호(Content-Signal). 네이버 뉴스 댓글: `Disallow: /`.

목록의 날짜 표기가 사이트마다 다르다. 디시는 초 단위 시각이 있고, 보배드림·루리웹은 오늘 글은 'HH:MM',
그 전 글은 날짜만 보여준다 → 날짜만 있는 글은 그날 23:59로 본다(창 시작일의 글은 전부 포함 = 창이 최대 하루 넓어짐).
"""
import datetime as dt
import html
import re
from dataclasses import dataclass, field
from typing import Callable

import collect_common as cc
import collect_dc
from dc_galleries import GALLERIES

HEADERS = {"User-Agent": f"Mozilla/5.0 {cc.UA}", "Accept-Language": "ko-KR,ko;q=0.9"}
TAG_RE = re.compile(r"<[^>]+>")
SCRIPT_RE = re.compile(r"<(script|style)\b.*?</\1>", re.S | re.I)
URL_RE = re.compile(r"https?://\S+")
WORD_CHARS_RE = re.compile(r"[0-9A-Za-z가-힣]")


def meaningful(text: str) -> str:
    """본문에서 링크 주소를 지우고, 남은 글자가 2자 미만이면(링크만 있는 글, "..", "0" 등) 빈 문자열을 돌려준다.
    링크만 붙인 퍼온 글은 글쓴이의 말이 없으므로 제목만으로 판정하게 한다."""
    text = " ".join(URL_RE.sub(" ", text).split())
    return text if len(WORD_CHARS_RE.findall(text)) >= 2 else ""


def clean(s: str) -> str:
    return " ".join(html.unescape(TAG_RE.sub(" ", s)).split())


@dataclass
class Site:
    key: str                      # source 값(mentions_daily.source, sentiment_daily.source)
    host: str
    boards: list[str]
    list_url: Callable[[str, int], str]
    parse_list: Callable[[str, str, dt.datetime], list[dict]]  # (html, board, now KST) → [{no,title,comments,posted_at,url}]
    body_start: str               # 본문이 시작되는 HTML 조각(정규식)
    body_end_html: list[str]      # 이 HTML 조각 앞에서 본문을 끊는다
    body_end_text: list[str] = field(default_factory=list)  # 태그를 지운 뒤에도 남는 꼬리말(사이트 안내문) 앞에서 끊는다
    body_tail_re: str = ""        # 본문 끝에 붙어 나오는 숫자(추천·반대 수 등)를 지우는 정규식
    default_pages: int = 20
    headers: dict = field(default_factory=lambda: dict(HEADERS))


def extract_body(page_html: str, site: Site) -> str:
    """글 보기 페이지에서 본문 텍스트(태그 제거, 공백 정리). 못 찾으면 빈 문자열."""
    m = re.search(site.body_start, page_html)
    if not m:
        return ""
    chunk = page_html[m.end():m.end() + 30000]
    cut = min((i for i in (chunk.find(e) for e in site.body_end_html) if i != -1), default=len(chunk))
    text = clean(SCRIPT_RE.sub(" ", chunk[:cut]))
    for marker in site.body_end_text:
        i = text.find(marker)
        if i != -1:
            text = text[:i].strip()
    if site.body_tail_re:
        text = re.sub(site.body_tail_re, "", text).strip()
    return meaningful(text)


def approx_time(text: str, now: dt.datetime) -> dt.datetime | None:
    """목록의 시각 표기 → KST aware datetime. 'HH:MM'은 오늘(미래 시각이면 어제), 'MM/DD'·'YYYY.MM.DD'·'YY.MM.DD'는 그날 23:59."""
    text = text.strip()
    if m := re.fullmatch(r"(\d{1,2}):(\d{2})", text):
        d = now.replace(hour=int(m[1]), minute=int(m[2]), second=0, microsecond=0)
        return d - dt.timedelta(days=1) if d > now + dt.timedelta(minutes=5) else d
    try:
        if m := re.fullmatch(r"(\d{1,2})/(\d{1,2})", text):
            d = now.replace(month=int(m[1]), day=int(m[2]), hour=23, minute=59, second=59, microsecond=0)
            return d.replace(year=d.year - 1) if d.date() > now.date() else d
        if m := re.fullmatch(r"(\d{2}|\d{4})\.(\d{1,2})\.(\d{1,2})", text):
            year = int(m[1]) + (2000 if len(m[1]) == 2 else 0)
            return dt.datetime(year, int(m[2]), int(m[3]), 23, 59, 59, tzinfo=cc.KST)
    except ValueError:
        return None
    return None


# ---------- 디시인사이드 ----------
DC_KIND = dict(GALLERIES)
DC_VIEW = {"major": "https://gall.dcinside.com/board/view/?id={gall}&no={no}",
           "minor": "https://gall.dcinside.com/mgallery/board/view/?id={gall}&no={no}"}


def dc_list_url(board: str, page: int) -> str:
    from dc_galleries import LIST_URL
    return LIST_URL[DC_KIND[board]].format(gall=board, page=page)


def dc_parse_list(page_html: str, board: str, now: dt.datetime) -> list[dict]:
    posts = collect_dc.parse_list(page_html)
    for p in posts:
        p["url"] = DC_VIEW[DC_KIND[board]].format(gall=board, no=p["no"])
        p["no"] = f"{board}:{p['no']}"
    return posts


# ---------- 보배드림 ----------
BOBAE_ROW_RE = re.compile(r"<tr itemscope[^>]*>(.*?)</tr>", re.S)
BOBAE_LINK_RE = re.compile(r'<a class="bsubject"[^>]*href="/view\?code=(\w+)&(?:amp;)?No=(\d+)[^"]*"[^>]*title="([^"]*)"')
BOBAE_REPLY_RE = re.compile(r'class="totreply"[^>]*>\s*\(?(\d+)')
BOBAE_DATE_RE = re.compile(r'<td class="date"[^>]*>\s*([^<]+?)\s*</td>')


def bobae_parse_list(page_html: str, board: str, now: dt.datetime) -> list[dict]:
    posts = []
    for row in BOBAE_ROW_RE.findall(page_html):
        m_link, m_date = BOBAE_LINK_RE.search(row), BOBAE_DATE_RE.search(row)
        if not m_link or not m_date or m_link[1] != board:
            continue
        posted_at = approx_time(m_date[1], now)
        title = clean(m_link[3])
        if posted_at is None or not title:
            continue
        m_reply = BOBAE_REPLY_RE.search(row)
        posts.append({"no": f"{board}:{m_link[2]}", "title": title, "comments": int(m_reply[1]) if m_reply else 0,
                      "posted_at": posted_at, "url": f"https://www.bobaedream.co.kr/view?code={board}&No={m_link[2]}"})
    return posts


# ---------- 루리웹 ----------
RULI_ROW_RE = re.compile(r'<tr class="table_body blocktarget[^"]*">(.*?)</tr>', re.S)
RULI_CATE_RE = re.compile(r'class="divsn text_over">\s*<a[^>]*>([^<]*)</a>')
RULI_LINK_RE = re.compile(r'<a class="subject_link[^"]*" href="https://bbs\.ruliweb\.com/community/board/(\d+)/read/(\d+)[^"]*">(.*?)</a>', re.S)
RULI_REPLY_RE = re.compile(r'class="num_reply"[^>]*>.*?(\d+)', re.S)
RULI_TIME_RE = re.compile(r'<td class="time">\s*([^<]+?)\s*</td>')
RULI_CATEGORIES = {"정치", "사회"}


def ruli_parse_list(page_html: str, board: str, now: dt.datetime) -> list[dict]:
    posts = []
    for row in RULI_ROW_RE.findall(page_html):
        m_cate, m_link, m_time = RULI_CATE_RE.search(row), RULI_LINK_RE.search(row), RULI_TIME_RE.search(row)
        if not m_link or not m_time or m_link[1] != board:
            continue
        posted_at = approx_time(m_time[1], now)
        title = re.sub(r"\s*\(\d+\)$", "", clean(m_link[3]))  # 제목 끝에 붙는 댓글 수 "(17)" 제거
        if posted_at is None or not title:
            continue
        m_reply = RULI_REPLY_RE.search(row)
        posts.append({"no": f"{board}:{m_link[2]}", "title": title, "comments": int(m_reply[1]) if m_reply else 0,
                      "posted_at": posted_at,
                      # 창 판단(이 페이지에 창 안 글이 있는가)은 전체 글로 해야 하므로 지우지 않고 표시만 한다.
                      # collect_board.match_posts가 match=False인 글(유머·잡담 등)은 이름 매칭에서 뺀다.
                      "match": (clean(m_cate[1]) if m_cate else "") in RULI_CATEGORIES,
                      "url": f"https://bbs.ruliweb.com/community/board/{board}/read/{m_link[2]}"})
    return posts


SITES: dict[str, Site] = {
    "dc": Site(
        key="dc", host="gall.dcinside.com", boards=[g for g, _ in GALLERIES],
        list_url=dc_list_url, parse_list=dc_parse_list,
        body_start=r'<div class="write_div"[^>]*>', body_end_html=['class="btn_recommend_box', 'id="recommend_box', "<script"],
        default_pages=20),
    "bobae": Site(
        key="bobae", host="www.bobaedream.co.kr", boards=["politic"],
        list_url=lambda board, page: f"https://www.bobaedream.co.kr/list?code={board}&page={page}",
        parse_list=bobae_parse_list,
        body_start=r'<div class="bodyCont"[^>]*>', body_end_html=['class="recommendArea', 'class="cmt', "<!-- //본문"],
        body_end_text=["본 게시물을 뉴스 및 기타 매체에서"], body_tail_re=r"(?:^|\s+)\d+(?:\s+\d+)?$", default_pages=10),
    "ruliweb": Site(
        key="ruliweb", host="bbs.ruliweb.com", boards=["300148"],  # 정치유머 게시판
        list_url=lambda board, page: f"https://bbs.ruliweb.com/community/board/{board}?page={page}",
        parse_list=ruli_parse_list,
        body_start=r'<div class="view_content autolink"[^>]*>', body_end_html=["</article>", 'class="row relative"', 'class="like_wrapper'],
        default_pages=80),  # 하루 1,100건 이상 올라와 40페이지로는 24시간을 못 덮는다(2026-11-29 실측)
}
