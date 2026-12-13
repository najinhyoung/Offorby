"use client";

import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";
import { gradeFill, gradeLabelOf } from "@/lib/grade";
import type { ScorePoint } from "@/lib/types";

// 최근 30일 점수 추이(단일 계열 선 그래프). 선은 중립색, 등급은 점의 색이 맡는다.
// 점이 30개 이하라 전체를 클라이언트 컴포넌트로 둔다(툴팁·키보드 이동). 차트 라이브러리 없이 SVG 직접.

type Size = "compact" | "full";

// r = 점 반지름(채움 지름 full 8px·compact 6px + 배경색 2px 테두리). right = 마지막 점 옆 직접 라벨 자리.
const SIZES = {
  full: { height: 200, r: 5, top: 14, bottom: 24, left: 30, right: 76, ssrWidth: 343, maxTicks: 4 },
  compact: { height: 110, r: 4, top: 10, bottom: 20, left: 28, right: 72, ssrWidth: 300, maxTicks: 3 },
} as const;

const SINGLE_HEIGHT = { full: 80, compact: 64 } as const; // 점이 하나뿐일 때(축 없이 점과 라벨만)
const MIN_Y_SPAN = 20; // y축 최소 폭(점): 작은 변동이 과장되지 않게
const MIN_X_DAYS = 7; // x축 최소 폭(일): 며칠치뿐일 때 두 점이 그래프 양 끝으로 벌어지지 않게
const TICK_GAP = 34; // x축 날짜 라벨 사이 최소 간격(px)

const dayNumber = (date: string) => {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};
const monthDay = (date: string) => {
  const [, m, d] = date.split("-");
  return `${Number(m)}/${Number(d)}`;
};
const labelOf = (p: ScorePoint) => p.grade_label ?? gradeLabelOf(p.grade);

/** "B+ · 53.4" (점수 없는 날은 "데이터 부족"). 마지막 점 옆 라벨. */
function shortValue(p: ScorePoint): string {
  if (p.score == null) return "데이터 부족";
  const label = labelOf(p);
  return label ? `${label} · ${p.score.toFixed(1)}` : p.score.toFixed(1);
}

/** 툴팁·스크린리더용: "B+ · 53.4점 · 표본 61건". */
function fullValue(p: ScorePoint): string {
  const head = p.score == null ? "데이터 부족" : `${labelOf(p) ?? "등급 없음"} · ${p.score.toFixed(1)}점`;
  return `${head} · 표본 ${p.n_samples}건`;
}

/** y축 범위와 눈금(정수, 3~4개). 데이터 범위에 여백을 두되 최소 폭 20점, 0~100을 벗어나지 않는다. */
function yAxis(scores: number[]): { lo: number; hi: number; ticks: number[] } {
  let lo = 40;
  let hi = 60;
  if (scores.length > 0) {
    const min = Math.min(...scores);
    const max = Math.max(...scores);
    const pad = Math.max(2, (max - min) * 0.1);
    lo = min - pad;
    hi = max + pad;
    if (hi - lo < MIN_Y_SPAN) {
      const mid = (lo + hi) / 2;
      lo = mid - MIN_Y_SPAN / 2;
      hi = mid + MIN_Y_SPAN / 2;
    }
    if (lo < 0) {
      hi -= lo;
      lo = 0;
    }
    if (hi > 100) {
      lo -= hi - 100;
      hi = 100;
    }
    lo = Math.max(0, lo);
  }
  for (const step of [10, 20, 25, 50]) {
    const a = Math.floor(lo / step) * step;
    const b = Math.ceil(hi / step) * step;
    const count = (b - a) / step;
    if (count <= 3) return { lo: a, hi: b, ticks: Array.from({ length: count + 1 }, (_, i) => a + i * step) };
  }
  return { lo: 0, hi: 100, ticks: [0, 50, 100] };
}

/** x축에 날짜를 적을 점의 인덱스: 첫날·마지막 날 + 중간 1~2개(서로 겹치지 않을 때만). */
function xTickIndexes(xs: number[], maxTicks: number): number[] {
  const n = xs.length;
  if (n <= 2) return n === 2 ? [0, 1] : [];
  const kept = [0];
  for (let k = 1; k < maxTicks - 1; k++) {
    const i = Math.round((k * (n - 1)) / (maxTicks - 1));
    if (i <= kept[kept.length - 1] || i >= n - 1) continue;
    if (xs[i] - xs[kept[kept.length - 1]] >= TICK_GAP && xs[n - 1] - xs[i] >= TICK_GAP) kept.push(i);
  }
  kept.push(n - 1);
  return kept;
}

const fillVars = (grade: number | null) => {
  const fill = gradeFill(grade);
  return { "--l": fill.light, "--d": fill.dark } as CSSProperties;
};

function Chart({ points, size }: { points: ScorePoint[]; size: Size }) {
  const S = SIZES[size];
  const n = points.length;
  const single = n === 1;
  const height = single ? SINGLE_HEIGHT[size] : S.height;

  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  // viewBox를 실제 픽셀 폭으로 맞춰 글자·점 크기가 화면 폭과 무관하게 유지되게 한다(측정 전에는 모바일 폭 가정).
  const [width, setWidth] = useState<number>(S.ssrWidth);
  const [active, setActive] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width);
      if (w > 0) setWidth(w);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const plotLeft = S.left;
  const plotRight = Math.max(plotLeft + 60, width - S.right);
  const plotTop = S.top;
  const plotBottom = height - S.bottom;
  const x0 = plotLeft + S.r + 4; // 첫 점이 y축 숫자에 붙지 않게
  const x1 = plotRight - 2;

  const days = points.map((p) => dayNumber(p.date));
  const lastDay = days[n - 1];
  const firstDay = Math.min(days[0], lastDay - (MIN_X_DAYS - 1));
  const xs = days.map((d) => (single ? (plotLeft + plotRight) / 2 : x0 + ((d - firstDay) / (lastDay - firstDay)) * (x1 - x0)));

  const axis = yAxis(points.flatMap((p) => (p.score == null ? [] : [p.score])));
  const yOf = (score: number) =>
    single ? height / 2 - 6 : plotBottom - ((score - axis.lo) / (axis.hi - axis.lo)) * (plotBottom - plotTop);
  // 점수 없는 날은 x축 위(빈 회색 점)
  const ys = points.map((p) => (p.score == null ? (single ? height / 2 - 6 : plotBottom) : yOf(p.score)));

  // 점수 없는 날에서 선을 끊는다
  let path = "";
  let pen = false;
  points.forEach((p, i) => {
    if (p.score == null) {
      pen = false;
      return;
    }
    path += `${pen ? "L" : "M"}${xs[i].toFixed(1)} ${ys[i].toFixed(1)}`;
    pen = true;
  });

  const ticks = xTickIndexes(xs, S.maxTicks);
  const last = points[n - 1];
  const cur = active !== null && active < n ? active : null;

  const nearest = (e: PointerEvent<SVGSVGElement>) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const px = ((e.clientX - rect.left) * width) / rect.width;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(xs[i] - px) < Math.abs(xs[best] - px)) best = i;
    setActive(best);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const move = (to: (a: number) => number) => {
      e.preventDefault();
      setActive((a) => (a === null ? n - 1 : Math.min(n - 1, Math.max(0, to(a)))));
    };
    if (e.key === "ArrowLeft") move((a) => a - 1);
    else if (e.key === "ArrowRight") move((a) => a + 1);
    else if (e.key === "Home") move(() => 0);
    else if (e.key === "End") move(() => n - 1);
    else if (e.key === "Escape") setActive(null);
  };

  const axisText = "fill-muted text-[11px] tabular-nums";

  return (
    <div
      ref={wrapRef}
      role="group"
      tabIndex={0}
      aria-label={`점수 추이 그래프, ${points[0].date}부터 ${last.date}까지 ${n}일치. 왼쪽·오른쪽 화살표 키로 날짜를 옮깁니다.`}
      onKeyDown={onKeyDown}
      onFocus={() => setActive((a) => a ?? n - 1)}
      onBlur={() => setActive(null)}
      className="relative rounded outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <svg
        ref={svgRef}
        aria-hidden="true"
        width="100%"
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="xMidYMid meet"
        className="block touch-pan-y select-none"
        onPointerDown={nearest}
        onPointerMove={nearest}
        onPointerLeave={(e) => {
          if (e.pointerType === "mouse") setActive(null);
        }}
      >
        {!single && (
          <>
            {axis.ticks.map((t) => {
              const y = yOf(t);
              return (
                <g key={t}>
                  <line x1={plotLeft} x2={plotRight} y1={y} y2={y} stroke="var(--line)" strokeWidth={1} />
                  <text x={plotLeft - 6} y={y} textAnchor="end" dominantBaseline="central" className={axisText}>
                    {t}
                  </text>
                </g>
              );
            })}
            {ticks.map((i) => (
              <text key={i} x={xs[i]} y={height - 6} textAnchor="middle" className={axisText}>
                {monthDay(points[i].date)}
              </text>
            ))}
          </>
        )}

        {cur !== null && !single && (
          <line x1={xs[cur]} x2={xs[cur]} y1={plotTop} y2={plotBottom} stroke="var(--foreground)" strokeOpacity={0.35} strokeWidth={1} />
        )}

        {path && (
          <path
            d={path}
            fill="none"
            stroke="var(--foreground)"
            strokeOpacity={0.45}
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {points.map((p, i) => {
          const r = S.r + 1 + (i === cur ? 1.5 : 0); // 채움 반지름 + 테두리 절반
          return p.score == null ? (
            <circle key={i} cx={xs[i]} cy={ys[i]} r={r - 1} fill="var(--trend-surface, var(--background))" stroke="var(--muted)" strokeWidth={1.5} />
          ) : (
            <circle
              key={i}
              cx={xs[i]}
              cy={ys[i]}
              r={r}
              className="grade-fill"
              style={fillVars(p.grade)}
              stroke="var(--trend-surface, var(--background))"
              strokeWidth={2}
            />
          );
        })}

        <text
          x={xs[n - 1] + S.r + 8}
          y={Math.min(Math.max(ys[n - 1], 8), height - 8)}
          dominantBaseline="central"
          className="fill-foreground text-xs font-semibold tabular-nums"
        >
          {shortValue(last)}
        </text>
        {single && (
          <text x={xs[0]} y={height - 6} textAnchor="middle" className={axisText}>
            {monthDay(last.date)}
          </text>
        )}
      </svg>

      {cur !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 whitespace-nowrap rounded border border-line bg-background px-2 py-1 text-xs tabular-nums shadow-sm"
          style={xs[cur] < width / 2 ? { left: xs[cur] + 10 } : { right: width - xs[cur] + 10 }}
        >
          {size === "full" ? (
            <>
              <span className="block font-medium">{points[cur].date}</span>
              <span className="block text-muted">{fullValue(points[cur])}</span>
            </>
          ) : (
            <>
              <span className="font-medium">{monthDay(points[cur].date)}</span>{" "}
              <span className="text-muted">{fullValue(points[cur])}</span>
            </>
          )}
        </div>
      )}
      <p className="sr-only" aria-live="polite">
        {cur !== null ? `${points[cur].date} ${fullValue(points[cur])}` : ""}
      </p>
    </div>
  );
}

/**
 * 점수 추이. points는 날짜 오름차순(lib/data.ts getScoreHistory).
 * 0개: 안내 문구만 / 1개: 점 하나와 라벨 / 2개 이상: 선 + 날짜별 점(그날 등급 색).
 */
export function ScoreTrend({ points, size = "full", title }: { points: ScorePoint[]; size?: Size; title?: string }) {
  const n = points.length;
  const elapsed = n > 0 ? dayNumber(points[n - 1].date) - dayNumber(points[0].date) + 1 : 0;

  return (
    <div className="space-y-1.5">
      {title && <p className="text-xs font-medium text-muted">{title}</p>}
      {n === 0 ? (
        <p className="text-sm text-muted">아직 추이를 그릴 데이터가 없습니다.</p>
      ) : (
        <>
          <Chart points={points} size={size} />
          <p className="text-xs text-muted">
            {elapsed < MIN_X_DAYS && <>새 산정 방식으로 쌓이는 중입니다({elapsed}일째). </>}
            점의 색은 그날의 등급입니다. 50점은 그날 전체 평균입니다.
          </p>
          <table className="sr-only">
            <caption>날짜별 점수·등급·표본 수</caption>
            <thead>
              <tr>
                <th scope="col">날짜</th>
                <th scope="col">점수</th>
                <th scope="col">등급</th>
                <th scope="col">표본</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p, i) => (
                <tr key={i}>
                  <th scope="row">{p.date}</th>
                  <td>{p.score == null ? "데이터 부족" : p.score.toFixed(1)}</td>
                  <td>{labelOf(p) ?? "없음"}</td>
                  <td>{p.n_samples}건</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
