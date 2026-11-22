// 평판등급(준비 중) 글자 등급. scores.grade(1~10, 정렬용) → 표시 라벨. docs/stage3_spec.md "v2 변경"·"v3 변경"과 같아야 한다.
// 클라이언트 컴포넌트에서도 쓰므로 server-only 모듈(data.ts)에 두지 않는다.
export const GRADE_LABELS = ["S", "AAA", "AA", "A", "B+", "B", "C+", "C", "D", "F"] as const;
export type GradeLabel = (typeof GRADE_LABELS)[number];

/** grade 1→S … 10→F. 범위를 벗어나거나 null이면 null. */
export function gradeLabelOf(grade: number | null | undefined): GradeLabel | null {
  if (grade == null || !Number.isInteger(grade)) return null;
  return GRADE_LABELS[grade - 1] ?? null;
}

/** 등급 기준 문구(docs/methodology.md v3 "4. 등급" 표와 같아야 한다). 1~3은 점수 절대 기준, 4~10은 70점 미만 중 순위 비율. */
const GRADE_CRITERIA = [
  "90점 이상",
  "80~89점",
  "70~79점",
  "70점 미만 중 상위 5%",
  "그다음 10% (상위 5~15%)",
  "그다음 20% (상위 15~35%)",
  "가운데 30% (상위 35~65%)",
  "그다음 20% (상위 65~85%)",
  "그다음 10% (상위 85~95%)",
  "하위 5%",
] as const;

export function gradeCriterion(grade: number): string {
  return GRADE_CRITERIA[grade - 1] ?? "";
}
