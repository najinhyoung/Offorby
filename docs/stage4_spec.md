# 4단계 인터페이스 명세 — 편향 완화 · 인물 인사이트 · 지도 (2026-11-29 확정)

메인 세션이 사용자와 확정한 계약. 충돌 시 이 문서 > `docs/PLAN.md`. 앞 단계 계약은 `docs/stage2_spec.md`, `docs/stage3_spec.md`.

## 결정 (사용자 확인, 2026-11-29)
- 뉴스 제목 비중 40% → **20%**. 나머지는 사람들이 직접 쓴 글(댓글·커뮤니티).
- 커뮤니티 글은 제목뿐 아니라 **본문 앞부분**도 감성 판정에 넣는다. 원문은 판정 후 폐기(규칙 7).
- AI 요약을 위해 CLAUDE.md 규칙 3을 "감성 평가와 인물 요약에만"으로 고친다(3단계 작업 때).
- 워드클라우드는 뉴스 제목 + 댓글·글의 **단어 빈도**(원문 미저장).
- 지도는 실제 경계 기반 자체 제작 SVG, 선거구 단위. 비례대표는 별도 목록.

## 2단계. 커뮤니티 본문 (score v4, prompt v2)

### 수집 (`pipeline/python/collect_board.py` + `board_sites.py`)
- 사이트(= `source` 값): `dc`(정치 관련 갤러리 4곳), `bobae`(보배드림 정치 게시판), `ruliweb`(루리웹 정치유머 게시판 중 분류 '정치'·'사회').
- 검색 URL은 쓰지 않는다. 게시판 목록을 최신부터 읽고 창(기본 24시간) 밖 글만 있는 페이지에서 멈춘다. 호스트당 1초 이상 간격.
- 보배드림·루리웹 목록은 지난 글의 시각을 날짜로만 보여준다 → 날짜만 있는 글은 그날 23:59로 본다(창이 최대 하루 넓어짐).
- 제목에 인물 이름이 있으면 매칭(`collect_dc.name_in_title`). 매칭 글 중 인물당 10건(댓글 많은 순), 사이트당 400건까지 글 보기 페이지를 읽어 본문 앞 500자를 얻는다.
- 감성 입력 text = `제목 / 본문 앞부분`(본문 없으면 제목만). `pipeline/tmp/`에만 둔다.
- 출력 `pipeline/out/mentions_{site}_YYYYMMDD.jsonl` → `mentions_daily`: metric `{site}/posts`, `{site}/comments`,
  detail `{window_hours, pages, bodies, boards:{게시판:{posts,comments}}}`. (dc의 detail 키가 `galleries` → `boards`로 바뀜)
- `collect_dc.py`는 목록 파서·이름 매칭 모듈로 남고, 직접 실행하면 `collect_board.py --sites dc`와 같다.
- 제외(2026-11-29 robots.txt·응답 실측): 뽐뿌(403), 클리앙(`Disallow: /*?*`로 첫 페이지만 가능), 에펨코리아·엠엘비파크(`Disallow: /`), 더쿠(AI 이용 제한 신호).

### 감성 (`pipeline/claude/sentiment.py`)
- `prompt_v2.md`, `PROMPT_VERSION = "v2"`: 출처 설명에 뉴스 영상 댓글·커뮤니티 글(제목 / 본문) 추가, "커뮤니티 글 읽는 법"(제목·본문 합쳐 판단, 펌 글은 덧붙인 말로, 잘린 본문은 추측 금지) 추가, 예시 2건 추가.
- `SOURCE_LABEL`에 `bobae`, `ruliweb` 추가. 표본 상한·예산 로직은 그대로.

### 점수 (`pipeline/python/score.py`, `METHOD_VERSION = "v4"`)
```
SOURCE_GROUPS = 뉴스 제목 0.20 (gnews) · 뉴스 영상 댓글 0.25 (ytnews) · 유튜브 댓글 0.25 (youtube) · 커뮤니티 0.30 (dc, bobae, ruliweb)
```
- 묶음 몫을 그 묶음에서 글이 있는 소스 수로 똑같이 나눈다(`source_weights(present)`). 글이 없는 묶음은 빠지고 나머지를 재정규화(기존과 같음).
- `components.sources[s].weight`에는 그 인물에게 실제 적용된 가중치가 들어간다.
- 테이블·뷰 변경 없음. 과거 날짜 행은 다시 계산하지 않는다.
- 2026-11-29 비교(v3 → v4, 같은 감성 데이터): 등급 유지 199명, 한 단계 상승 38명, 한 단계 하락 36명, 두 단계 하락 1명. 점수 평균 −1.4.

## 3단계. 워드클라우드 · AI 요약
(작업 시작 때 채운다: `keywords_daily`, `summaries`, `keywords.py`, `summarize.py`, 화면 `PersonInsights`)

## 4단계. 지도
(작업 시작 때 채운다: 경계 데이터 출처, `web/scripts/build-map.mjs`, `KoreaMap`)
