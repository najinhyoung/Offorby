"""디시인사이드 갤러리 목록 페이지 파서와 이름 매칭 규칙. 수집 실행은 collect_board.py가 한다(2026-11-29 통합).

- parse_list: 목록 행에서 글번호·제목·댓글 수·작성시각만 파싱(광고·공지·설문 행 제외).
- name_in_title: 제목에 대상 이름이 있는지(2글자 이름 오탐 방지 규칙 포함). 모든 커뮤니티 사이트가 같이 쓴다.

직접 실행하면 디시만 수집한다: python pipeline/python/collect_dc.py [collect_board.py와 같은 옵션]
"""
import datetime as dt
import html
import re

import collect_common as cc


ROW_RE = re.compile(r'<tr class="ub-content us-post"[^>]*data-no="(\d+)"[^>]*>(.*?)</tr>', re.S)
SUBJECT_RE = re.compile(r'<td class="gall_subject">(.*?)</td>', re.S)
TITLE_TD_RE = re.compile(r'<td class="gall_tit ub-word">(.*?)</td>', re.S)
TITLE_A_RE = re.compile(r"<a\b[^>]*>(.*?)</a>", re.S)
REPLY_RE = re.compile(r'<span class="reply_num">\[(\d+)\]</span>')
DATE_RE = re.compile(r'<td class="gall_date" title="(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})"')
TAG_RE = re.compile(r"<[^>]+>")
SKIP_SUBJECTS = {"공지", "설문", "AD", "광고", "뉴스"}


def clean(s: str) -> str:
    return " ".join(html.unescape(TAG_RE.sub("", s)).split())


def parse_list(page_html: str) -> list[dict]:
    """목록 페이지 → [{no, subject, title, comments, posted_at(KST aware)}]. 공지·광고·설문 행은 제외."""
    posts = []
    for no, body in ROW_RE.findall(page_html):
        m_sub = SUBJECT_RE.search(body)
        subject = clean(m_sub[1]) if m_sub else ""
        if subject in SKIP_SUBJECTS or "icon_notice" in body:
            continue
        m_td = TITLE_TD_RE.search(body)
        m_date = DATE_RE.search(body)
        if not m_td or not m_date:
            continue
        m_a = TITLE_A_RE.search(m_td[1])
        title = clean(m_a[1]) if m_a else ""
        if not title:
            continue
        m_reply = REPLY_RE.search(m_td[1])
        posted_at = dt.datetime.strptime(m_date[1], "%Y-%m-%d %H:%M:%S").replace(tzinfo=cc.KST)
        posts.append({"no": int(no), "subject": subject, "title": title,
                      "comments": int(m_reply[1]) if m_reply else 0, "posted_at": posted_at})
    return posts


# 2글자 이름(김건·박정·황희…) 뒤에 바로 오는 음절이 이것들 중 하나면 이름이 끝난 것으로 본다(조사·호칭). 그 외 음절이면 다른 이름의 일부(김건희·박정희·황희찬)로 보고 제외.
NAME_TAIL_OK = set("이가은는도을를의와과에께한님씨랑만")


def name_in_title(name: str, title: str) -> bool:
    """제목에 이름이 있는지. 3글자 이상은 단순 포함, 2글자 이하는 뒤 음절이 조사/호칭/비한글일 때만 인정."""
    if not name:
        return False
    if len(name) >= 3:
        return name in title
    start = 0
    while (i := title.find(name, start)) != -1:
        nxt = title[i + len(name):i + len(name) + 1]
        if not nxt or not ("가" <= nxt <= "힣") or nxt in NAME_TAIL_OK:
            return True
        start = i + 1
    return False


if __name__ == "__main__":
    import collect_board

    collect_board.main(["--sites", "dc", *__import__("sys").argv[1:]])
