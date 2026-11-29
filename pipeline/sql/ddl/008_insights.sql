-- 4단계-3(워드클라우드 · AI 요약) 테이블과 화면용 뷰. 계약: docs/stage4_spec.md "3단계"
-- 실행: python pipeline/python/apply_sql.py pipeline/sql/ddl/008_insights.sql --approve  (사용자 승인 필요)
-- 두 테이블 모두 원문을 담지 않는다(CLAUDE.md 규칙 7): 단어별 건수와, AI가 새로 쓴 요약문만 저장한다.

-- keywords_daily: 인물 × 출처 × 날짜별 단어 빈도. keywords.py가 그날 수집한 글(뉴스 제목·댓글·커뮤니티 글)에서
--   명사만 뽑아 센 뒤 out/keywords_YYYYMMDD.jsonl로 내고, load_snapshot.py --append(키 snapshot_date)로 적재(멱등).
--   인물 본인 이름·불용어·욕설/비하어는 넣지 않는다. 인물×출처별 상위 50개, 2회 이상 나온 단어만.
CREATE TABLE IF NOT EXISTS `${project}.${dataset}.keywords_daily` (
  snapshot_date  DATE NOT NULL,     -- 수집일(KST)
  person_id      STRING NOT NULL,   -- members.member_code | 'PRESIDENT'
  source         STRING NOT NULL,   -- gnews | ytnews | youtube | dc | bobae | ruliweb
  word           STRING NOT NULL,   -- 명사 1개(원문 문장 아님)
  n              INT64 NOT NULL     -- 그날 그 출처의 글 중 이 단어가 나온 글 수
)
PARTITION BY snapshot_date
CLUSTER BY person_id;

-- summaries: 인물별 AI 요약 이력. summarize.py가 그날 새 글이 충분한 인물만 만들어 out/summaries_YYYYMMDD.jsonl로 내고
--   load_snapshot.py --append(키 snapshot_date)로 적재. 요약문은 AI가 새로 쓴 문장이며 원문 인용을 담지 않는다.
CREATE TABLE IF NOT EXISTS `${project}.${dataset}.summaries` (
  snapshot_date   DATE NOT NULL,    -- 생성일(KST)
  person_id       STRING NOT NULL,
  summary         STRING NOT NULL,  -- 최근 온라인 여론 요약 2~3문장
  points          JSON,             -- {"positive": ["긍정 반응 요지", ...], "negative": ["부정 반응 요지", ...]}
  n_texts         INT64 NOT NULL,   -- 요약에 쓴 글 수
  model           STRING NOT NULL,
  prompt_version  STRING NOT NULL,
  batch_id        STRING
)
PARTITION BY snapshot_date
CLUSTER BY person_id;

-- v_latest_summaries: 인물별 가장 최근 요약 1행. 화면(web/lib/data.ts)이 읽는다.
CREATE OR REPLACE VIEW `${project}.${dataset}.v_latest_summaries` AS
SELECT person_id, snapshot_date, summary, points, n_texts, model, prompt_version
FROM `${project}.${dataset}.summaries`
QUALIFY ROW_NUMBER() OVER (PARTITION BY person_id ORDER BY snapshot_date DESC) = 1;

-- v_keywords_28d: 인물별 최근 28일 단어 합계 상위 60개(출처 합산). 워드클라우드가 읽는다.
CREATE OR REPLACE VIEW `${project}.${dataset}.v_keywords_28d` AS
SELECT person_id, word, n, n_sources, last_date
FROM (
  SELECT person_id, word, SUM(n) AS n, COUNT(DISTINCT source) AS n_sources, MAX(snapshot_date) AS last_date
  FROM `${project}.${dataset}.keywords_daily`
  WHERE snapshot_date >= DATE_SUB(CURRENT_DATE('Asia/Seoul'), INTERVAL 27 DAY)
  GROUP BY person_id, word
)
QUALIFY ROW_NUMBER() OVER (PARTITION BY person_id ORDER BY n DESC, word) <= 60;
