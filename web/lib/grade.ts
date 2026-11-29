// 평판등급(준비 중) 글자 등급. scores.grade(1~10, 정렬용) → 표시 라벨. docs/stage3_spec.md "v2 변경"·"v3 변경"과 같아야 한다.
// 클라이언트 컴포넌트에서도 쓰므로 server-only 모듈(data.ts)에 두지 않는다.
export const GRADE_LABELS = ["S", "AAA", "AA", "A", "B+", "B", "C+", "C", "D", "F"] as const;
export type GradeLabel = (typeof GRADE_LABELS)[number];

/** grade 1→S … 10→F. 범위를 벗어나거나 null이면 null. */
export function gradeLabelOf(grade: number | null | undefined): GradeLabel | null {
  if (grade == null || !Number.isInteger(grade)) return null;
  return GRADE_LABELS[grade - 1] ?? null;
}

/** 면을 칠하는 색(지도 SVG fill·범례). 라이트/다크 각각의 hex. */
export type Fill = { light: string; dark: string };

// 등급 1(S)~10(F)의 채움색. 배지(components/ReputationBadge.tsx GRADE_TONES)와 같은 계열·순서:
// 1=진한 빨강 … 5=연한 빨강, 6=연한 파랑 … 10=진한 파랑. 다크는 배지처럼 양 끝이 밝다.
// 배지의 가장 연한 단계(red-50/blue-50)는 지도 바탕과 구분되지 않아 한 단계씩 진하게 잡았다.
export const GRADE_FILL_LIGHT = [
  "#b91c1c", "#ef4444", "#f87171", "#fca5a5", "#fecaca",
  "#bfdbfe", "#93c5fd", "#60a5fa", "#3b82f6", "#1d4ed8",
] as const;
export const GRADE_FILL_DARK = [
  "#f87171", "#dc2626", "#b91c1c", "#991b1b", "#7f1d1d",
  "#1e3a8a", "#1e40af", "#1d4ed8", "#2563eb", "#60a5fa",
] as const;
/** 데이터 부족·공석: 중립 회색. */
export const NEUTRAL_FILL: Fill = { light: "#e5e7eb", dark: "#3f3f46" };

function mixHex(a: string, b: string, t: number): string {
  const ch = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2].map((i) => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t).toString(16).padStart(2, "0")).join("")}`;
}

/** 등급(1~10)의 채움색. 소수(권역 평균 등급)는 이웃한 두 단계 사이를 섞는다. null이면 중립 회색. */
export function gradeFill(grade: number | null | undefined): Fill {
  if (grade == null || Number.isNaN(grade)) return NEUTRAL_FILL;
  const g = Math.min(10, Math.max(1, grade));
  const lo = Math.floor(g);
  const hi = Math.min(10, lo + 1);
  const t = g - lo;
  return {
    light: mixHex(GRADE_FILL_LIGHT[lo - 1], GRADE_FILL_LIGHT[hi - 1], t),
    dark: mixHex(GRADE_FILL_DARK[lo - 1], GRADE_FILL_DARK[hi - 1], t),
  };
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

/** 절대 등급(1~3)의 점수 하한. 그 밖은 null. */
export function absoluteCut(grade: number): number | null {
  return ([90, 80, 70] as const)[grade - 1] ?? null;
}

/** 상대 등급(4~10)의 순위 구간 문구("상위 35~65%"). 그 밖은 null. 위 GRADE_CRITERIA와 같은 경계. */
const RELATIVE_BANDS = ["상위 5% 이내", "상위 5~15%", "상위 15~35%", "상위 35~65%", "상위 65~85%", "상위 85~95%", "하위 5%"] as const;

export function relativeBand(grade: number): string | null {
  return RELATIVE_BANDS[grade - 4] ?? null;
}
