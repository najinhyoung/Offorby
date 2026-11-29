// 발화 출처(source 값)의 표시 이름과 표시 순서. docs/methodology.md "1. 무엇을 보나"와 같아야 한다.
export const SOURCE_LABELS = {
  gnews: "뉴스 제목",
  ytnews: "뉴스 영상 댓글",
  youtube: "유튜브 댓글",
  dc: "디시인사이드",
  bobae: "보배드림",
  ruliweb: "루리웹",
} as const;

export type SourceKey = keyof typeof SOURCE_LABELS;

export const SOURCE_ORDER = Object.keys(SOURCE_LABELS) as SourceKey[];

/** 표시 이름. 모르는 source는 값 그대로 보여준다. */
export function sourceLabel(source: string): string {
  return (SOURCE_LABELS as Record<string, string>)[source] ?? source;
}

/** 표시 순서(모르는 source는 맨 뒤, 이름순). */
export function compareSources(a: string, b: string): number {
  const ia = SOURCE_ORDER.indexOf(a as SourceKey);
  const ib = SOURCE_ORDER.indexOf(b as SourceKey);
  if (ia !== -1 || ib !== -1) return (ia === -1 ? SOURCE_ORDER.length : ia) - (ib === -1 ? SOURCE_ORDER.length : ib);
  return a.localeCompare(b);
}
