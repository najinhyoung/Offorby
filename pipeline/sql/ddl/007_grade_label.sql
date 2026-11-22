-- 글자 등급(S~F) 컬럼 추가 + 기존 행 채우기 + 최신 점수 뷰에 컬럼 추가. 계약: docs/stage3_spec.md "v2 변경"
-- 실행: python pipeline/python/apply_sql.py pipeline/sql/ddl/007_grade_label.sql --approve  (사용자 승인 필요)
-- 주의: score.py(v2)가 grade_label을 출력하므로 이 DDL을 먼저 적용한 뒤 코드를 배포해야 적재가 실패하지 않는다.

-- 1) 컬럼 추가(이미 있으면 건너뜀). 값: S, AAA, AA, A, B+, B, C+, C, D, F. 표본 부족이면 NULL.
ALTER TABLE `${project}.${dataset}.scores`
  ADD COLUMN IF NOT EXISTS grade_label STRING;

-- 2) 기존 행 채우기: grade(1~10)가 있는 행만. 점수·숫자 등급은 건드리지 않는다. 다시 실행해도 결과 동일(멱등).
UPDATE `${project}.${dataset}.scores`
SET grade_label = CASE grade
  WHEN 1 THEN 'S'  WHEN 2 THEN 'AAA' WHEN 3 THEN 'AA' WHEN 4 THEN 'A' WHEN 5 THEN 'B+'
  WHEN 6 THEN 'B'  WHEN 7 THEN 'C+'  WHEN 8 THEN 'C'  WHEN 9 THEN 'D' WHEN 10 THEN 'F' END
WHERE grade IS NOT NULL AND grade_label IS NULL;

-- 3) 화면이 읽는 뷰에 grade_label 추가.
CREATE OR REPLACE VIEW `${project}.${dataset}.v_latest_scores` AS
SELECT person_id, snapshot_date, score, grade, grade_label, n_samples, n_eff, components, method_version
FROM `${project}.${dataset}.scores`
QUALIFY ROW_NUMBER() OVER (PARTITION BY person_id ORDER BY snapshot_date DESC) = 1;
