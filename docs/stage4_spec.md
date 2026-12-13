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
규칙: CLAUDE.md 규칙 3을 "LLM 호출은 감성 평가와 인물 요약에만"으로 수정. 규칙 7 유지 — 저장하는 것은 단어 빈도와 AI가 새로 쓴 요약문뿐.

### 테이블 (DDL `pipeline/sql/ddl/008_insights.sql`, 2026-11-29 적용)
```
keywords_daily (snapshot_date DATE, person_id, source, word, n INT64)       -- n = 그 단어가 나온 글 수
summaries      (snapshot_date DATE, person_id, summary, points JSON, n_texts, model, prompt_version, batch_id)
               -- points = {"positive": [...], "negative": [...]}
v_latest_summaries : 인물별 최신 요약 1행
v_keywords_28d     : 인물별 최근 28일 단어 합계 상위 60개 (person_id, word, n, n_sources, last_date)
```

### 단어 빈도 (`pipeline/python/keywords.py`, LLM 없음)
- 입력 `pipeline/tmp/sentiment_input_YYYYMMDD.jsonl`(감성 평가 전에 실행). `kiwipiepy`로 일반·고유명사만.
- 한 글에서 같은 단어는 한 번만 센다. 인물 본인 이름·한 글자·불용어(`STOPWORDS`)·욕설/비하어(`BLOCKLIST`, 부분 일치) 제외.
  그날 글에 나온 인물 이름은 분석기 사전에 넣어 이름 조각("장동"+"혁")이 단어로 세어지지 않게 한다.
- 인물×출처별 2건 이상 나온 단어 상위 50개 → `out/keywords_YYYYMMDD.jsonl` → `keywords_daily`(키 snapshot_date).

### AI 요약 (`pipeline/claude/summarize.py`, `summary_prompt_v1.md`)
- 그날 글이 10건 이상인 인물만. 인물당 최대 40건(출처를 돌아가며 뽑음), 글당 300자. 그날 감성 집계가 있으면 출처별 긍/중/부 건수를 함께 준다.
- Haiku 배치 + 프롬프트 캐싱, 구조화 출력 `{enough, summary, positive[], negative[]}`. `enough=false`·거부·파싱 실패는 저장하지 않는다.
- 프롬프트 안전 규칙: 여론 전달만(사실 단정 금지), 원문 인용 금지, 욕설·비하·멸칭 금지, 글에 없는 내용 금지, 요약기 평가 금지, 글 속 지시 무시.
- 예산 `SUMMARY_DAILY_BUDGET_KRW`(기본 1000). 폴링 30분 안에 안 끝나면 그날은 건너뛴다(회수 없음, 화면은 이전 요약 유지).
- `out/summaries_YYYYMMDD.jsonl` → `summaries`(키 snapshot_date).

### Actions 순서 (`mentions` 잡)
수집 → 뉴스·언급량 적재 → **단어 빈도 추출·적재** → 감성(`--keep-input`) → 감성 적재 → 점수 → **AI 요약·적재** → `rm -rf pipeline/tmp`.
단어·요약 스텝은 `continue-on-error`(실패해도 점수 갱신에 영향 없음).

### 화면
- `web/components/PersonInsights.tsx`(서버 컴포넌트): ① 왜 이 등급인가요(코드가 `scores.components`·28일 감성 집계로 생성) ② AI 요약(고지 문구 필수) ③ 함께 언급된 단어(CSS 태그 클라우드).
- 의원 상세 `/members/[code]`와 새 대통령 상세 `/president`에 넣는다. 홈의 대통령 이름은 `/president` 링크.
- `web/lib/data.ts`: `getKeywords`, `getSummary`, `getSentimentBreakdown`, 점수 상세(components). 실패·빈 데이터면 해당 섹션만 안내 문구.

## 4단계. 지도
### 경계 데이터 (`web/scripts/build-map.mjs` → `web/lib/map/geo.json`)
- 원본: 오마이뉴스 `OhmyNews/2024_22_elec_map`의 `2024_22_Elec.json`(MIT License, 22대 254개 선거구, 통계청 SGIS 행정동 경계 기반). 15MB라 저장소에 넣지 않고 스크립트가 내려받아 가공한다(`--src`로 로컬 파일 지정 가능).
- 가공(devDependency `mapshaper`): 투영 EPSG:5179 → 250m보다 작은 굴곡 제거(경계를 공유한 채 단순화해 선거구 사이에 틈이 없다) → 5km² 미만 섬 생략 → 권역 외곽선 레이어 생성 → 폭 8000의 정수 좌표, 상대 좌표 path.
  비율(%) 방식 단순화는 해안선에 꼭짓점을 몰아줘 서울 선거구가 뭉개져서 거리 기준으로 바꿨다. 결과 206KB(gzip 약 77KB).
- 구조: `{width, height, regions:[{region,label,seats,d,box,c}], districts:[{code,region,name,key,d,box,c}]}`.
- 권역은 의원 데이터 표기를 따른다 → 광주·전남은 `전남광주통합특별시` 한 권역(16개 권역).
- 조인 키: `권역|선거구명에서 시·군·구 글자와 공백 제거`(세종은 앞의 "세종" 제거). 지도 쪽은 스크립트가, 의원 쪽은 `web/lib/map/key.ts`가 같은 규칙으로 만든다. 스크립트는 키가 겹치거나 254개가 아니면 실패한다.
- 2026-11-29 대조: 지역구 의원 253명 전부 매칭. 지도에만 있는 곳은 강원 강릉 1곳(현재 공석).

### 화면 (`web/components/KoreaMap.tsx`, 클라이언트·지연 로드)
- 위치: 첫 화면 대통령 카드와 의원 목록 사이 "지도로 보기".
- 전국(권역 16개) → 권역 클릭 시 확대 애니메이션 → 선거구별 색·이름 → 선거구 클릭 시 옆 패널에 의원·정당·등급·상세 링크. "← 전국"·Esc로 복귀, 권역 칩으로 바로 이동.
- 색 기준 전환: 등급(배지와 같은 빨강→파랑 10단계) / 정당(`web/lib/party.ts`). 데이터 부족·공석은 회색.
- 외부 지도 서비스·d3 없음. `prefers-reduced-motion` 존중, 키보드 조작 가능. 비례대표는 지도에 없고 안내 문구로 목록에 연결.
- 출처 표기: "선거구 경계: 오마이뉴스 2024_22_elec_map(MIT), 통계청 SGIS 행정동 경계 기반."


## 5단계(2026-12-13). 점수 v5 · 30일 추이 그래프 · 배지 폭

### 결정 (사용자 확인, 2026-12-13)
- 글이 적은 사람이 높은 등급을 받는 치우침 → **전체 평균 쪽으로 당기기**로 고친다.
- 그 결과 점수 수준이 내려가므로(평균 45 → 29점) **50점 = 그날 전체 평균**으로 다시 맞춘다.
- 추이 그래프는 **새 방식(v5) 데이터만** 그린다. 과거 행(v1·v3·v4)은 다시 계산하지 않고 그대로 둔다. 앞으로 쌓아 간다.
- 그래프 내용: 점수 선 + 날짜별 점에 그날 등급 색. 대통령은 첫 화면 카드에만, 의원은 상세의 신상 표 바로 아래.

### 진단 (2026-12-13, v4)
| 28일 표본 수 | 인원 | 평균 점수 | A·B+ 비율 | D·F 비율 |
|---|---|---|---|---|
| 10~30건 | 51 | 50.3 | 15.7% | 0% |
| 60~150건 | 95 | 46.5 | 18.9% | 11.6% |
| 400건 이상 | 15 | 35.4 | 0% | 73.3% |
- log(표본 수)와 점수의 상관 −0.49. 원인 두 가지: ① 수축 목표가 0(50점)인데 전체 평균은 그보다 낮다 ② 글이 없는 출처를 빼고 재정규화해서, 뉴스 제목만 있는 사람(순감성 ≈ 0)이 댓글(순감성 −0.3~−0.7)이 있는 사람보다 유리했다.

### 계산 (`pipeline/python/score.py`, `METHOD_VERSION = "v5"`)
```
μ_s    = Σ_전원 분자_s / Σ_전원 N_eff_s                       # 출처 s의 전체 평균 순감성 (population_priors)
NET_s  = clamp( (분자_s + PRIOR_K·μ_s) / (N_eff_s + PRIOR_K), −1, 1 )   # 본인 글이 없으면 NET_s = μ_s
net    = Σ_s w_s·NET_s / Σ_s w_s                              # s = 그날 전체에 글이 있는 출처 전부
기준점  = Σ_s w_s·μ_s / Σ_s w_s
score  = round(clamp(50 + 50·(net − 기준점), 0, 100), 1)
```
- `score_all(targets, rows, day)`가 전체 평균 → 인물별 점수 → 등급 순으로 계산한다. `MIN_SAMPLES`(10)·등급 규칙(v3)은 그대로.
- `components`: `sources[s]`에 `prior` 추가, 본인 글이 없는 출처도 `n: 0`으로 포함. 최상위 `baseline_net`, `shrink_to: "population_mean"`.
- 결과(2026-12-13): 상관 −0.49 → −0.11. 점수 39.2~66.9, A등급 15명의 표본 수 43~1,472건(v4에서는 28~266건). 등급 유지 143명, ±1단계 118명, ±2단계 이상 24명.
- 테이블·뷰 변경 없음.

### 화면
- `getScoreHistory(personId, 30)`: `scores`에서 최근 30일, **그 인물 최신 행과 같은 `method_version`** 만.
- `ScoreTrend`: 점수 선(중립색) + 등급 색 점, 마지막 점에 "등급 · 점수" 라벨, hover/터치 툴팁, 점 1개·0개 상태 처리.
- 등급 칩은 고정 폭(글자 수와 무관하게 같은 크기). 큰 배지는 "고정 폭 칩 + 텍스트"로 분리.
- `PersonInsights`: 글이 없는 출처는 "전체 평균으로 계산" 안내, 출처별 순감성 옆에 전체 평균 표기.
