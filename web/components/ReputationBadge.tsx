import Link from "next/link";
import { gradeLabelOf } from "@/lib/grade";
import type { ScoreListItem } from "@/lib/types";

// 등급 색: 높을수록 빨강, 낮을수록 파랑(10단계). 색은 여기 한 곳에서만 정한다.
// 라이트는 등급이 중앙(B+/B)에서 멀어질수록 배경이 진해지고, 다크는 멀어질수록 배경이 밝아진다.
// 양 끝(S, F)은 채운 배경. 글자/배경 대비는 라이트·다크 모두 4.5:1 이상.
const GRADE_TONES = [
  /* S   */ "border-red-700 bg-red-700 text-white dark:border-red-400 dark:bg-red-400 dark:text-red-950",
  /* AAA */ "border-red-400 bg-red-300 text-red-950 dark:border-red-600 dark:bg-red-700 dark:text-white",
  /* AA  */ "border-red-300 bg-red-200 text-red-900 dark:border-red-700 dark:bg-red-800 dark:text-red-50",
  /* A   */ "border-red-300 bg-red-100 text-red-800 dark:border-red-800 dark:bg-red-900 dark:text-red-100",
  /* B+  */ "border-red-200 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-200",
  /* B   */ "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200",
  /* C+  */ "border-blue-300 bg-blue-100 text-blue-800 dark:border-blue-800 dark:bg-blue-900 dark:text-blue-100",
  /* C   */ "border-blue-300 bg-blue-200 text-blue-900 dark:border-blue-700 dark:bg-blue-800 dark:text-blue-50",
  /* D   */ "border-blue-400 bg-blue-300 text-blue-950 dark:border-blue-600 dark:bg-blue-700 dark:text-white",
  /* F   */ "border-blue-700 bg-blue-700 text-white dark:border-blue-400 dark:bg-blue-400 dark:text-blue-950",
] as const;

/** grade 숫자(1=S … 10=F)에 해당하는 배지 색 클래스. 범위를 벗어나면 가까운 끝 단계. */
export function gradeTone(grade: number): string {
  return GRADE_TONES[Math.min(10, Math.max(1, Math.round(grade))) - 1];
}

const PILL = "inline-flex shrink-0 items-center rounded border px-2 py-0.5 text-xs";

/** 색 배지 하나(글자 등급만). /methodology 등급 표에서도 쓴다. */
export function GradeChip({ grade, children }: { grade: number; children: React.ReactNode }) {
  return <span className={`${PILL} font-bold ${gradeTone(grade)}`}>{children}</span>;
}

const LABEL = "평판등급(준비 중)";

/** 배지가 읽는 필드. 목록은 snapshot_date 없이 넘긴다(툴팁의 기준일만 생략된다). */
export type BadgeScore = ScoreListItem & { snapshot_date?: string };

/** 등급·점수·라벨이 모두 있을 때만 값을 돌려준다(표본 부족이면 null). */
function graded(score: BadgeScore | null | undefined): { grade: number; label: string; points: number } | null {
  if (!score || score.grade == null || score.score == null) return null;
  const label = score.grade_label ?? gradeLabelOf(score.grade);
  return label === null ? null : { grade: score.grade, label, points: score.score };
}

/** 최신 점수가 있으면 "B+ · 점수 xx.x · 표본 n건", 없으면 "데이터 부족 (표본 n건)". compact는 목록 카드용(글자 등급만). */
export function ReputationBadge({ score, compact = false }: { score: BadgeScore | null | undefined; compact?: boolean }) {
  const g = graded(score);

  const valueText = g
    ? `${g.label} · 점수 ${g.points.toFixed(1)} · 표본 ${score?.n_samples ?? 0}건`
    : score
      ? `데이터 부족 (표본 ${score.n_samples}건)`
      : "데이터 부족";

  const pill = (
    <span
      className={`${PILL} ${g ? `font-bold ${gradeTone(g.grade)}` : "border-dashed border-line text-muted"}`}
      title={`${LABEL}: ${valueText}${score?.snapshot_date ? ` (${score.snapshot_date} 기준)` : ""}`}
      aria-label={`${LABEL} ${valueText}`}
    >
      {compact && g ? g.label : valueText}
    </span>
  );

  if (compact) return pill;

  return (
    <div className="flex shrink-0 flex-col items-end gap-1 text-right">
      <span className="text-xs text-muted">{LABEL}</span>
      {pill}
      <Link
        href="/methodology"
        className="text-xs text-accent hover:underline focus-visible:underline"
        aria-label="평판등급 산정 방법 보기"
      >
        산정 방법
      </Link>
    </div>
  );
}
