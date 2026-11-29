"""YouTube Data API v3로 인물별 영상 수·조회수·댓글 수를 집계해 일일 스냅샷(jsonl)으로 저장한다. 계약: docs/stage2_spec.md

호출(인물 1명 ≈ 107 unit):
  search.list(q=query_name, type=video, publishedAfter=창 시작, regionCode=KR, relevanceLanguage=ko, order=date, maxResults=50) 100 unit
  → videos.list(part=statistics, 최대 50 id) 1 unit
  → commentThreads.list(videoId, maxResults=100, order=relevance, textFormat=plainText) 1 unit × 댓글 많은 상위 3개 영상
    (언론사 채널 NEWS_CHANNELS 영상 상위 3개 → source ytnews, 그 밖의 채널 상위 3개 → source youtube; 서로 겹치지 않음)
일 쿼터 예산 YOUTUBE_DAILY_UNITS(기본 9000)를 넘기기 전에 남은 인물을 건너뛴다.
순환(YOUTUBE_ROTATE, 기본 80): 대통령은 매일, 의원은 sample_rank 순으로 80명씩 묶어 날짜에 따라 번갈아 수집한다
(299명 → 4묶음 → 4일 주기). 순환 대상의 수집 창은 주기만큼 늘려(--since-hours × 주기) 빠진 날을 덮는다. 0이면 순환 없음.

- 출력: pipeline/out/mentions_youtube_YYYYMMDD.jsonl → mentions_daily (youtube/videos·views·comments = 전체 영상, ytnews/videos·comments = 언론사 영상;
  detail에 video_ids = 공개 식별자). 한 파일에 source 두 종류가 들어가며 load_snapshot.py --keys snapshot_date,source 가 둘 다 처리한다.
- 댓글 텍스트는 감성 입력(pipeline/tmp/)에만 넣고 어디에도 저장하지 않는다(CLAUDE.md 규칙 7)
- YOUTUBE_API_KEY 없으면 경고 후 종료 코드 0

사용: python pipeline/python/collect_youtube.py [--dry-run] [--limit N] [--since-hours 24] [--targets-file x.jsonl]
                                              [--units 9000] [--comment-videos 3] [--rotate 80]
"""
import argparse
import datetime as dt
import json
import os
import sys
import urllib.error
import urllib.parse

import collect_common as cc

SOURCE = "youtube"
NEWS_SOURCE = "ytnews"  # 언론사 유튜브 채널 뉴스 영상의 댓글(포털 뉴스 댓글은 robots.txt 금지라 이것으로 대체)
# 언론사 채널 ID(2026-11-22 각 채널 페이지에서 확인). 검색 결과 영상의 channelId가 여기 있으면 ytnews로 분류한다.
NEWS_CHANNELS = {
    "UCcQTRi69dsVYHN3exePtZ1A": "KBS News",
    "UCF4Wxdo3inmxP-Y59wXDsFw": "MBCNEWS",
    "UCkinYTS9IHqOEwR1Sze2JTw": "SBS 뉴스",
    "UCsU-I-vHLiaMfV_ceaYz5rQ": "JTBC News",
    "UChlgI3UHCOnwUGzWzbJ3H5w": "YTN",
    "UCTHCOPwqNfZ0uiKOvFyhGwg": "연합뉴스TV",
    "UCfq4V1DAuaojnr2ryvWNysw": "채널A News",
    "UCG9aFJTZ-lMCHAiO1KJsirg": "MBN News",
    "UCWlV3Lz_55UaX4JsMj-z__Q": "뉴스TVCHOSUN",
}
API = "https://www.googleapis.com/youtube/v3/"
COST = {"search": 100, "videos": 1, "commentThreads": 1}


class QuotaExceeded(Exception):
    pass


class YouTube:
    def __init__(self, key: str, budget: int):
        self.key, self.budget, self.used = key, budget, 0

    def call(self, method: str, **params) -> dict:
        cost = COST[method]
        if self.used + cost > self.budget:
            raise QuotaExceeded(f"쿼터 예산 {self.budget} unit 초과 직전(사용 {self.used}, 필요 {cost})")
        self.used += cost
        q = urllib.parse.urlencode({**params, "key": self.key})
        # API 호출은 외부 사이트 크롤링이 아니므로 간격 0.2초만 둔다
        return cc.polite_get_json(f"{API}{method}?{q}", min_interval=0.2, host_key="youtube-api")

    def reserve(self, units: int) -> bool:
        return self.used + units <= self.budget


# API가 "오늘 쿼터 끝"이라고 답한 경우. 이때는 남은 인물을 더 불러 봐야 전부 실패하므로 즉시 멈춘다.
QUOTA_REASONS = {"quotaExceeded", "dailyLimitExceeded", "rateLimitExceeded", "userRateLimitExceeded"}


def api_error_reason(e: urllib.error.HTTPError) -> str:
    """오류 본문의 reason. 본문은 한 번만 읽을 수 있어서 예외 객체에 넣어 두고 다시 쓴다."""
    cached = getattr(e, "_offorby_reason", None)
    if cached is not None:
        return cached
    try:
        body = json.loads(e.read().decode("utf-8"))
        reason = body["error"]["errors"][0].get("reason", "")
    except Exception:  # noqa: BLE001
        reason = ""
    e._offorby_reason = reason
    return reason


def top_comments(yt: YouTube, ranked: list[tuple[int, str]], n_videos: int) -> list[str]:
    """댓글 많은 순 (댓글수, video_id) 목록에서 상위 n_videos개 영상의 최상위 댓글 텍스트(댓글 비활성 403은 건너뜀)."""
    texts: list[str] = []
    for n, vid in ranked[:n_videos]:
        if n <= 0:
            break
        try:
            res = yt.call("commentThreads", part="snippet", videoId=vid, maxResults=100, order="relevance",
                          textFormat="plainText")
        except urllib.error.HTTPError as e:
            if e.code == 403 and api_error_reason(e) in ("commentsDisabled", "forbidden"):
                continue
            raise
        for th in res.get("items", []):
            texts.append(th.get("snippet", {}).get("topLevelComment", {}).get("snippet", {}).get("textDisplay", ""))
    return texts


def collect_person(yt: YouTube, target: dict, start_iso: str, n_comment_videos: int) -> dict:
    """한 인물의 검색 결과를 언론사 채널(NEWS_CHANNELS)과 그 밖으로 나눠 집계한다.
    반환 {"all": 전체 집계, "video_ids": [...], "news": 언론사 영상 집계, "news_video_ids": [...],
          "texts": 언론사 외 채널 댓글(source youtube), "news_texts": 언론사 채널 댓글(source ytnews)}"""
    found = yt.call("search", part="snippet", q=target["query_name"], type="video", publishedAfter=start_iso,
                    regionCode="KR", relevanceLanguage="ko", maxResults=50, order="date")
    channel_of: dict[str, str] = {}
    for it in found.get("items", []):
        vid = it.get("id", {}).get("videoId")
        if vid:
            channel_of[vid] = it.get("snippet", {}).get("channelId", "")
    video_ids = list(channel_of)
    stats: dict[str, dict] = {}
    if video_ids:
        res = yt.call("videos", part="statistics", id=",".join(video_ids[:50]))
        for v in res.get("items", []):
            stats[v["id"]] = v.get("statistics", {})

    def n_comments(vid: str) -> int:
        return int(stats.get(vid, {}).get("commentCount", 0) or 0)

    news_ids = [v for v in video_ids if channel_of[v] in NEWS_CHANNELS]
    other_ids = [v for v in video_ids if channel_of[v] not in NEWS_CHANNELS]
    views = sum(int(st.get("viewCount", 0) or 0) for st in stats.values())
    # 댓글 많은 영상 상위 N개씩: 언론사 채널 → ytnews, 그 밖 → youtube (서로 겹치지 않음)
    texts = top_comments(yt, sorted(((n_comments(v), v) for v in other_ids), reverse=True), n_comment_videos)
    news_texts = top_comments(yt, sorted(((n_comments(v), v) for v in news_ids), reverse=True), n_comment_videos)
    return {
        "all": {"videos": len(video_ids), "views": views, "comments": sum(n_comments(v) for v in video_ids)},
        "video_ids": video_ids,
        "news": {"videos": len(news_ids), "comments": sum(n_comments(v) for v in news_ids)},
        "news_video_ids": news_ids,
        "texts": texts,
        "news_texts": news_texts,
    }


def rotate_targets(targets: list[dict], per_day: int, snapshot_date: str) -> tuple[list[dict], int, int]:
    """대통령은 매일, 의원은 sample_rank 순 per_day명 묶음을 날짜(KST 일수 % 묶음 수)로 골라 반환.
    반환 (선택된 대상, 주기 일수, 이번 묶음 번호). per_day 0이거나 의원이 한 묶음에 다 들어가면 주기 1(순환 없음)."""
    presidents = [t for t in targets if t["role"] == "대통령"]
    members = sorted((t for t in targets if t["role"] != "대통령"), key=lambda t: int(t["sample_rank"]))
    if per_day <= 0 or len(members) <= per_day:
        return presidents + members, 1, 0
    n_slices = -(-len(members) // per_day)  # ceil
    idx = dt.date.fromisoformat(snapshot_date).toordinal() % n_slices
    return presidents + members[idx * per_day:(idx + 1) * per_day], n_slices, idx


def main() -> None:
    parser = cc.add_common_args(argparse.ArgumentParser(description=__doc__.split("\n")[0]))
    parser.add_argument("--units", type=int, default=int(os.environ.get("YOUTUBE_DAILY_UNITS") or 9000),
                        help="이번 실행 쿼터 예산(unit). 기본 환경변수 YOUTUBE_DAILY_UNITS(9000)")
    parser.add_argument("--comment-videos", type=int, default=3, help="인물당 댓글을 읽을 영상 수(기본 3)")
    parser.add_argument("--rotate", type=int, default=int(os.environ.get("YOUTUBE_ROTATE") or 80),
                        help="하루에 수집할 의원 수(대통령은 매일). 0 = 순환 없이 전원. 기본 환경변수 YOUTUBE_ROTATE(80)")
    args = parser.parse_args()

    key = os.environ.get("YOUTUBE_API_KEY", "")
    if not key:
        print("경고: YOUTUBE_API_KEY 미설정 — YouTube 수집을 건너뜁니다.", file=sys.stderr)
        return

    limit = cc.resolve_limit(args)
    snapshot_date = cc.kst_today()
    all_targets = cc.load_targets(limit, args.targets_file)
    targets, cycle_days, slice_idx = rotate_targets(all_targets, args.rotate, snapshot_date)
    # 매일 수집하는 대통령은 기본 창, 순환 대상은 주기만큼 넓힌 창(빠진 날을 덮는다)
    start_daily = cc.to_utc_iso(cc.window_start(args.since_hours))
    start_rotated = cc.to_utc_iso(cc.window_start(args.since_hours * cycle_days))
    yt = YouTube(key, args.units)
    per_person = COST["search"] + COST["videos"] + COST["commentThreads"] * args.comment_videos * 2  # 일반 + 언론사 채널
    rot = f"순환 {slice_idx + 1}/{cycle_days}묶음(의원 {args.rotate}명/일, 창 {args.since_hours * cycle_days:g}h)" if cycle_days > 1 else "순환 없음"
    print(f"{snapshot_date}: 대상 {len(targets)}/{len(all_targets)}명 (limit {limit}, {rot}), 창 {start_daily} 이후, 예산 {args.units} unit (≈{per_person}/명)")

    mention_rows, sentiment_rows, skipped = [], [], []
    n_ok = n_fail = 0
    quota_hit = False
    for t in targets:
        if quota_hit or not yt.reserve(per_person):
            skipped.append(t["name"])
            continue
        try:
            daily = t["role"] == "대통령" or cycle_days == 1
            res = collect_person(yt, t, start_daily if daily else start_rotated, args.comment_videos)
        except QuotaExceeded as e:
            print(f"  중단: {e}", file=sys.stderr)
            skipped.append(t["name"])
            continue
        except Exception as e:  # noqa: BLE001 - 한 인물 실패는 건너뛰고 계속
            reason = api_error_reason(e) if isinstance(e, urllib.error.HTTPError) else ""
            if reason in QUOTA_REASONS:
                quota_hit = True
                skipped.append(t["name"])
                print(f"  중단: YouTube API 쿼터 소진({reason}) — 남은 인물은 건너뜁니다.", file=sys.stderr)
                continue
            n_fail += 1
            msg = f"{type(e).__name__}: {e}" + (f" ({reason})" if reason else "")
            print(f"  실패 {t['name']}({t['person_id']}): {msg}", file=sys.stderr)
            continue
        n_ok += 1
        window_hours = args.since_hours if daily else args.since_hours * cycle_days
        agg, news = res["all"], res["news"]
        detail = {"window_hours": window_hours, "video_ids": res["video_ids"]}
        for metric in ("videos", "views", "comments"):
            mention_rows.append(cc.mention_row(snapshot_date, t["person_id"], SOURCE, f"youtube/{metric}", agg[metric], detail))
        news_detail = {"window_hours": window_hours, "video_ids": res["news_video_ids"]}
        for metric in ("videos", "comments"):
            mention_rows.append(cc.mention_row(snapshot_date, t["person_id"], NEWS_SOURCE, f"ytnews/{metric}", news[metric], news_detail))
        sentiment_rows.extend(cc.make_sentiment_rows(t, SOURCE, res["texts"]))
        sentiment_rows.extend(cc.make_sentiment_rows(t, NEWS_SOURCE, res["news_texts"]))
        print(f"  {t['name']} ({t['role']}): 영상 {agg['videos']}(언론사 {news['videos']}), 조회 {agg['views']:,}, 댓글 {agg['comments']:,}, "
              f"감성 입력 일반 {len(res['texts'])} + 뉴스 영상 {len(res['news_texts'])}건")

    notes = [f"쿼터 사용 {yt.used}/{yt.budget} unit"]
    if skipped:
        notes.append(f"쿼터 때문에 건너뜀 {len(skipped)}명: {', '.join(skipped[:10])}{' …' if len(skipped) > 10 else ''}")
    if args.dry_run:
        print(f"드라이런: mentions {len(mention_rows)}행, 감성 입력 {len(sentiment_rows)}건 (파일 미저장)")
    else:
        tag = cc.snapshot_tag(snapshot_date)
        if mention_rows:
            print(f"저장: {cc.write_jsonl(cc.OUT_DIR / f'mentions_youtube_{tag}.jsonl', mention_rows)} ({len(mention_rows)}행)")
        if sentiment_rows:
            print(f"감성 입력 추가: {cc.append_sentiment_input(sentiment_rows, snapshot_date)} (+{len(sentiment_rows)}건)")
    cc.finish(n_ok, n_fail, notes)


if __name__ == "__main__":
    main()
