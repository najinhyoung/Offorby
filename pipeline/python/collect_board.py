"""커뮤니티 게시판(디시인사이드·보배드림·루리웹)의 목록을 훑어 인물별 글 수·댓글 수를 집계하고,
매칭된 글의 본문 앞부분을 감성 입력으로 넘긴다. 계약: docs/stage4_spec.md "2단계"

- 검색은 쓰지 않는다(세 곳 모두 robots.txt가 검색을 막음). board_sites.SITES의 게시판 목록 페이지를 최근 글부터 읽고
  창(--since-hours) 밖 글만 있는 페이지에서 멈춘다. 같은 호스트 요청 간 1초 이상.
- 창 안 글의 제목에 대상 name이 있으면 매칭(2글자 이름은 name_in_title 규칙). 직함 단독 매칭 없음.
- 매칭된 글 중 인물당 --bodies-per-person(기본 10)건, 사이트당 --max-bodies(기본 400)건까지 글 보기 페이지를 읽어
  본문 앞 BODY_CHARS(500)자를 얻는다. 감성 입력 text = "제목 / 본문 앞부분"(본문을 못 읽은 글은 제목만).
- 본문·제목은 pipeline/tmp/ 감성 입력에만 둔다(CLAUDE.md 규칙 7). pipeline/out/ 에는 집계만:
  mentions_{site}_YYYYMMDD.jsonl → mentions_daily ({site}/posts, {site}/comments; detail에 게시판별 건수·읽은 본문 수)

사용: python pipeline/python/collect_board.py [--sites dc,bobae,ruliweb] [--dry-run] [--limit N] [--since-hours 24]
        [--pages N] [--bodies-per-person 10] [--max-bodies 400] [--targets-file x.jsonl]
"""
import argparse
import datetime as dt
import sys

import collect_common as cc
from board_sites import SITES, Site, extract_body
from collect_dc import name_in_title

BODY_CHARS = 500


def scan_board(site: Site, board: str, pages: int, start: dt.datetime, now: dt.datetime) -> tuple[list[dict], int]:
    """창 안 글 목록과 읽은 페이지 수. 최신순 목록이므로 한 페이지에 창 안 글이 하나도 없으면 멈춘다."""
    kept, read, seen = [], 0, set()
    for page in range(1, pages + 1):
        html_text = cc.polite_get(site.list_url(board, page), min_interval=1.0, headers=site.headers,
                                  host_key=site.host).decode("utf-8", "ignore")
        posts = site.parse_list(html_text, board, now)
        read += 1
        if not posts:
            break
        in_window = [p for p in posts if p["posted_at"] >= start and p["no"] not in seen]
        seen.update(p["no"] for p in in_window)
        kept.extend(in_window)
        if not in_window:
            break
    return kept, read


def match_posts(posts: list[dict], targets: list[dict]) -> dict[str, list[dict]]:
    """person_id → 제목에 이름이 들어간 글 목록."""
    hits: dict[str, list[dict]] = {t["person_id"]: [] for t in targets}
    for p in posts:
        if p.get("match") is False:  # 사이트 정의가 "이 글은 대상 분류가 아님"이라고 표시한 글
            continue
        for t in targets:
            if name_in_title(t["name"], p["title"]):
                hits[t["person_id"]].append(p)
    return hits


def pick_for_body(hits: dict[str, list[dict]], per_person: int, max_total: int) -> list[dict]:
    """본문을 읽을 글을 고른다: 인물마다 댓글 많은 순(같으면 최신) per_person건, 전체 max_total건까지.
    한 글이 여러 사람에게 걸려도 한 번만 읽는다. 한 사람이 예산을 다 쓰지 않도록 인물을 돌아가며 한 건씩 뽑는다."""
    queues = [sorted(v, key=lambda p: (-p["comments"], -p["posted_at"].timestamp()))[:per_person] for v in hits.values() if v]
    picked: dict[str, dict] = {}
    for rank in range(per_person):
        for q in queues:
            if rank < len(q) and len(picked) < max_total:
                picked.setdefault(q[rank]["url"], q[rank])
    return list(picked.values())


def fetch_bodies(site: Site, posts: list[dict]) -> tuple[int, int]:
    """posts에 body(앞 BODY_CHARS자)를 채운다. (성공, 실패) 건수. 글 하나 실패는 건너뛴다(삭제·비공개 등)."""
    ok = fail = 0
    for p in posts:
        try:
            html_text = cc.polite_get(p["url"], min_interval=1.0, headers=site.headers, host_key=site.host).decode("utf-8", "ignore")
            p["body"] = extract_body(html_text, site)[:BODY_CHARS]
            ok += 1
        except Exception as e:  # noqa: BLE001
            fail += 1
            print(f"    본문 실패 {p['url']}: {type(e).__name__}: {e}", file=sys.stderr)
    return ok, fail


def sentiment_text(post: dict) -> str:
    body = (post.get("body") or "").strip()
    # 본문이 제목을 그대로 되풀이하면 제목만 쓴다
    return f"{post['title']} / {body}" if body and body != post["title"] else post["title"]


def collect_site(site: Site, targets: list[dict], args, snapshot_date: str, start: dt.datetime, now: dt.datetime):
    """(mention_rows, sentiment_rows, 읽은 게시판 수, 실패 게시판 수)."""
    pages = args.pages or site.default_pages
    per_board: dict[str, list[dict]] = {}
    n_ok = n_fail = 0
    for board in site.boards:
        try:
            posts, read = scan_board(site, board, pages, start, now)
        except Exception as e:  # noqa: BLE001 - 게시판 하나 실패해도 계속
            n_fail += 1
            print(f"  실패 {site.key}/{board}: {type(e).__name__}: {e}", file=sys.stderr)
            continue
        n_ok += 1
        per_board[board] = posts
        print(f"  {site.key}/{board}: {read}페이지 읽음, 창 안 글 {len(posts)}건")
    if not per_board:
        return [], [], n_ok, n_fail

    hits_by_board = {b: match_posts(posts, targets) for b, posts in per_board.items()}
    hits: dict[str, list[dict]] = {t["person_id"]: [p for b in per_board for p in hits_by_board[b][t["person_id"]]] for t in targets}
    to_fetch = pick_for_body(hits, args.bodies_per_person, args.max_bodies)
    b_ok, b_fail = fetch_bodies(site, to_fetch)
    print(f"  {site.key}: 매칭 글 {len({p['url'] for v in hits.values() for p in v})}건 중 본문 {b_ok}건 읽음(실패 {b_fail})")

    mention_rows, sentiment_rows = [], []
    for t in targets:
        mine = hits[t["person_id"]]
        detail = {"window_hours": args.since_hours, "pages": pages, "bodies": sum(1 for p in mine if p.get("body")),
                  "boards": {b: {"posts": len(v), "comments": sum(p["comments"] for p in v)}
                             for b in per_board if (v := hits_by_board[b][t["person_id"]])}}
        mention_rows.append(cc.mention_row(snapshot_date, t["person_id"], site.key, f"{site.key}/posts", len(mine), detail))
        mention_rows.append(cc.mention_row(snapshot_date, t["person_id"], site.key, f"{site.key}/comments",
                                           sum(p["comments"] for p in mine), detail))
        sentiment_rows.extend(cc.make_sentiment_rows(t, site.key, [sentiment_text(p) for p in mine]))
        if mine:
            print(f"    {t['name']} ({t['role']}): 글 {len(mine)}건(본문 {detail['bodies']})")
    return mention_rows, sentiment_rows, n_ok, n_fail


def main(argv: list[str] | None = None) -> None:
    parser = cc.add_common_args(argparse.ArgumentParser(description=__doc__.split("\n")[0]))
    parser.add_argument("--sites", default=",".join(SITES), help=f"수집할 사이트(쉼표 구분). 기본 {','.join(SITES)}")
    parser.add_argument("--pages", type=int, default=0, help="게시판당 읽을 최대 페이지 수(0 = 사이트별 기본값)")
    parser.add_argument("--bodies-per-person", type=int, default=10, help="인물당 본문을 읽을 글 수(기본 10)")
    parser.add_argument("--max-bodies", type=int, default=400, help="사이트당 본문을 읽을 글 수 상한(기본 400)")
    args = parser.parse_args(argv)

    unknown = [s for s in args.sites.split(",") if s not in SITES]
    if unknown:
        sys.exit(f"board_sites.SITES에 없는 사이트: {', '.join(unknown)}")
    sites = [SITES[s] for s in args.sites.split(",")]
    limit = cc.resolve_limit(args)
    snapshot_date = cc.kst_today()
    now = cc.kst_now()
    start = cc.window_start(args.since_hours)
    targets = cc.load_targets(limit, args.targets_file)
    print(f"{snapshot_date}: 대상 {len(targets)}명 (limit {limit}), 창 {cc.to_utc_iso(start)} 이후, 사이트 {', '.join(s.key for s in sites)}")

    n_ok = n_fail = 0
    notes = []
    for site in sites:
        mention_rows, sentiment_rows, ok, fail = collect_site(site, targets, args, snapshot_date, start, now)
        n_ok += ok
        n_fail += fail
        matched = sum(1 for r in mention_rows if r["metric"].endswith("/posts") and r["value"] > 0)
        notes.append(f"{site.key} 매칭 인물 {matched}, 감성 입력 {len(sentiment_rows)}건")
        if args.dry_run:
            continue
        tag = cc.snapshot_tag(snapshot_date)
        if mention_rows:
            print(f"저장: {cc.write_jsonl(cc.OUT_DIR / f'mentions_{site.key}_{tag}.jsonl', mention_rows)} ({len(mention_rows)}행)")
        if sentiment_rows:
            print(f"감성 입력 추가: {cc.append_sentiment_input(sentiment_rows, snapshot_date)} (+{len(sentiment_rows)}건)")
    if args.dry_run:
        notes.append("드라이런: 파일 미저장")
    cc.finish(n_ok, n_fail, notes)


if __name__ == "__main__":
    main()
