"use client";

// 자체 제작 선거구 지도. React + SVG + CSS만 쓴다(지도 SDK·d3 없음).
// 이 파일은 geo.json(≈200KB)을 끌고 오므로 KoreaMapSection.tsx에서 next/dynamic으로만 불러온다.
import Link from "next/link";
import { memo, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import geoJson from "@/lib/map/geo.json";
import { GRADE_LABELS, NEUTRAL_FILL, gradeFill, gradeLabelOf, type Fill } from "@/lib/grade";
import { districtKey } from "@/lib/map/key";
import { partyColor } from "@/lib/party";
import type { MemberListItem, ScoreListItem } from "@/lib/types";
import { ReputationBadge } from "./ReputationBadge";

type Shape = { d: string; box: number[]; c: number[] };
type GeoRegion = Shape & { region: string; label: string; seats: number };
type GeoDistrict = Shape & { code: string; region: string; name: string; key: string };

const geo = geoJson as { width: number; height: number; regions: GeoRegion[]; districts: GeoDistrict[] };
const W = geo.width;
const H = geo.height;

// 지도 자리. KoreaMapSection.tsx의 뼈대(MAP_BOX)와 같은 클래스여야 레이아웃이 밀리지 않는다.
const MAP_BOX = "relative mx-auto aspect-[8000/8643] w-full max-w-[518px]";

type Mode = "grade" | "party";
type View = { k: number; x: number; y: number };
type Hot = { kind: "region" | "district"; id: string };

const HOME: View = { k: 1, x: 0, y: 0 };
const MAX_K = 40;
const PAD = 1.16; // 확대했을 때 권역 둘레에 두는 여백(양쪽 8%)
const SMALL_PX = 36; // 선택한 선거구가 화면에서 이보다 작으면 그 주변으로 한 번 더 확대한다
const DETAIL_PX = 56;
const LABEL_PX = 11;

function viewAt(k: number, cx: number, cy: number): View {
  return { k, x: W / 2 - k * cx, y: H / 2 - k * cy };
}

function fit([x, y, w, h]: number[]): View {
  const k = Math.min(MAX_K, W / (w * PAD), H / (h * PAD));
  return viewAt(k, x + w / 2, y + h / 2);
}

/** path 문자열(build-map.mjs가 만든 "M x y l dx dy … z" 꼴)의 고리별 경계 상자 [x0, y0, x1, y1]. */
function ringBoxes(d: string): number[][] {
  const out: number[][] = [];
  for (const seg of d.split("z")) {
    const n = seg.match(/-?\d+/g);
    if (!n || n.length < 2) continue;
    let x = Number(n[0]);
    let y = Number(n[1]);
    let x0 = x, y0 = y, x1 = x, y1 = y;
    for (let i = 2; i + 1 < n.length; i += 2) {
      x += Number(n[i]);
      y += Number(n[i + 1]);
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    out.push([x0, y0, x1, y1]);
  }
  return out;
}

/**
 * 확대할 때 맞출 상자. 권역의 box는 먼 섬(백령도·울릉도 등)까지 포함해 본토가 너무 작게 보이므로,
 * 가장 큰 고리에서 시작해 가까이(ISLAND_GAP 이내) 붙은 고리만 합친다. 먼 섬은 확대 화면 밖에 남는다.
 */
const ISLAND_GAP = 150;
function focusBox(region: GeoRegion): number[] {
  const area = (b: number[]) => (b[2] - b[0]) * (b[3] - b[1]);
  const rings = ringBoxes(region.d).sort((p, q) => area(q) - area(p));
  if (rings.length === 0) return region.box;
  const b = [...rings[0]];
  let rest = rings.slice(1);
  for (let grew = true; grew; ) {
    grew = false;
    rest = rest.filter((q) => {
      const gap = Math.max(0, q[0] - b[2], b[0] - q[2], q[1] - b[3], b[1] - q[3]);
      if (gap > ISLAND_GAP) return true;
      b[0] = Math.min(b[0], q[0]);
      b[1] = Math.min(b[1], q[1]);
      b[2] = Math.max(b[2], q[2]);
      b[3] = Math.max(b[3], q[3]);
      grew = true;
      return false;
    });
  }
  return [b[0], b[1], b[2] - b[0], b[3] - b[1]];
}

const REGIONS = new Map(geo.regions.map((r) => [r.region, r]));
const REGION_VIEW = new Map(geo.regions.map((r) => [r.region, fit(focusBox(r))]));
const DISTRICTS_OF = new Map<string, GeoDistrict[]>();
for (const d of geo.districts) {
  const list = DISTRICTS_OF.get(d.region);
  if (list) list.push(d);
  else DISTRICTS_OF.set(d.region, [d]);
}
// 권역 이름표 위치: 기본은 c(가장 큰 고리의 가운데). 가운데가 권역 밖이거나 다른 권역 이름과 겹치는 곳만 옮긴다.
const REGION_LABEL_AT: Record<string, number[]> = { 경기: [3500, 2200], 충북: [4050, 2650] };

type DistrictInfo = {
  geo: GeoDistrict;
  member: MemberListItem | null;
  score: ScoreListItem | undefined;
  gradeLabel: string | null;
  fullName: string;
  aria: string;
};

type RegionStat = {
  meanGrade: number | null;
  parties: [string, number][]; // 의석 많은 순
  vacant: number;
};

function countParties(infos: DistrictInfo[]): { parties: [string, number][]; vacant: number } {
  const counts = new Map<string, number>();
  let vacant = 0;
  for (const { member } of infos) {
    if (member) counts.set(member.party, (counts.get(member.party) ?? 0) + 1);
    else vacant += 1;
  }
  const parties = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko"));
  return { parties, vacant };
}

function partyFill(party: string): Fill {
  const c = partyColor(party);
  return { light: c, dark: c };
}

function fillStyle(fill: Fill): CSSProperties {
  return { "--l": fill.light, "--d": fill.dark } as CSSProperties;
}

function districtFill(info: DistrictInfo, mode: Mode): Fill {
  if (!info.member) return NEUTRAL_FILL;
  return mode === "party" ? partyFill(info.member.party) : gradeFill(info.gradeLabel ? info.score?.grade : null);
}

type LabelCandidate = { id: string; text: string; at: number[]; box: number[]; priority: number };
type PlacedLabel = { id: string; text: string; x: number; y: number };

/** 화면(px) 기준으로 이름표가 자기 상자 안에 들어가고 먼저 놓인 이름표와 겹치지 않는 것만 고른다. */
function placeLabels(candidates: LabelCandidate[], pxPerUnit: number, fontPx: number): PlacedLabel[] {
  const placed: { x0: number; y0: number; x1: number; y1: number }[] = [];
  const out: PlacedLabel[] = [];
  for (const c of [...candidates].sort((a, b) => b.priority - a.priority)) {
    const w = c.text.length * fontPx + 4;
    const h = fontPx + 3;
    if (c.box[2] * pxPerUnit < w || c.box[3] * pxPerUnit < h) continue;
    const cx = c.at[0] * pxPerUnit;
    const cy = c.at[1] * pxPerUnit;
    const r = { x0: cx - w / 2, y0: cy - h / 2, x1: cx + w / 2, y1: cy + h / 2 };
    if (placed.some((p) => r.x0 < p.x1 && r.x1 > p.x0 && r.y0 < p.y1 && r.y1 > p.y0)) continue;
    placed.push(r);
    out.push({ id: c.id, text: c.text, x: c.at[0], y: c.at[1] });
  }
  return out;
}

function activate(e: KeyboardEvent, run: () => void) {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    run();
  }
}

const STYLES = `
.kmap-fill{fill:var(--l)}
.kmap-swatch{background:var(--l)}
@media (prefers-color-scheme: dark){.kmap-fill{fill:var(--d)}.kmap-swatch{background:var(--d)}}
.kmap-zoom{transform-origin:0 0;transition:transform .6s ease-in-out}
.kmap-shape{stroke:var(--foreground);stroke-opacity:.35;stroke-width:.75px;cursor:pointer;outline:none;transition:opacity .3s ease-in-out}
.kmap-dim{opacity:.3}
.kmap-fade{animation:kmap-in .35s ease-out both}
.kmap-label{fill:var(--foreground);stroke:var(--background);paint-order:stroke;stroke-linejoin:round;font-weight:500;pointer-events:none;user-select:none}
.kmap-label-late{animation:kmap-in .3s ease-out .4s both}
@keyframes kmap-in{from{opacity:0}to{opacity:1}}
@media (prefers-reduced-motion: reduce){.kmap-zoom,.kmap-shape{transition:none}.kmap-fade,.kmap-label-late{animation:none}}
`;

const RegionLayer = memo(function RegionLayer({
  fills,
  active,
  onPick,
  onHot,
  register,
}: {
  fills: Fill[];
  active: string | null;
  onPick: (region: string) => void;
  onHot: (hot: Hot | null) => void;
  register: (region: string, el: SVGPathElement | null) => void;
}) {
  return (
    <g>
      {geo.regions.map((r, i) => (
        <path
          key={r.region}
          ref={(el) => register(r.region, el)}
          d={r.d}
          vectorEffect="non-scaling-stroke"
          className={`kmap-shape kmap-fill${active && active !== r.region ? " kmap-dim" : ""}`}
          style={fillStyle(fills[i])}
          role="button"
          tabIndex={active ? -1 : 0}
          aria-label={`${r.label}, 지역구 ${r.seats}석`}
          onClick={() => onPick(r.region)}
          onKeyDown={(e) => activate(e, () => onPick(r.region))}
          onPointerEnter={(e) => e.pointerType === "mouse" && onHot({ kind: "region", id: r.region })}
          onPointerLeave={() => onHot(null)}
          onFocus={() => onHot({ kind: "region", id: r.region })}
          onBlur={() => onHot(null)}
        />
      ))}
    </g>
  );
});

type DistrictItem = { key: string; d: string; fill: Fill; aria: string };

const DistrictLayer = memo(function DistrictLayer({
  items,
  selected,
  onPick,
  onHot,
}: {
  items: DistrictItem[];
  selected: string | null;
  onPick: (key: string) => void;
  onHot: (hot: Hot | null) => void;
}) {
  return (
    <g className="kmap-fade">
      {items.map((it) => (
        <path
          key={it.key}
          d={it.d}
          vectorEffect="non-scaling-stroke"
          className="kmap-shape kmap-fill"
          style={fillStyle(it.fill)}
          role="button"
          tabIndex={0}
          aria-label={it.aria}
          aria-pressed={selected === it.key}
          onClick={() => onPick(it.key)}
          onKeyDown={(e) => activate(e, () => onPick(it.key))}
          onPointerEnter={(e) => e.pointerType === "mouse" && onHot({ kind: "district", id: it.key })}
          onPointerLeave={() => onHot(null)}
          onFocus={() => onHot({ kind: "district", id: it.key })}
          onBlur={() => onHot(null)}
        />
      ))}
    </g>
  );
});

/** 테두리 강조(선택·hover·focus). 바탕색 굵은 선 위에 글자색 선을 겹쳐 어떤 채움색 위에서도 보이게 한다. */
function Outline({ d, width }: { d: string; width: number }) {
  return (
    <g fill="none" pointerEvents="none" strokeLinejoin="round">
      <path d={d} vectorEffect="non-scaling-stroke" stroke="var(--background)" strokeWidth={width + 2.5} />
      <path d={d} vectorEffect="non-scaling-stroke" stroke="var(--foreground)" strokeWidth={width} />
    </g>
  );
}

function Swatch({ fill, label }: { fill: Fill; label: string }) {
  return (
    <li className="inline-flex items-center gap-1">
      <span aria-hidden className="kmap-swatch inline-block h-3 w-3 rounded-sm border border-line" style={fillStyle(fill)} />
      {label}
    </li>
  );
}

function PartyList({ parties, vacant }: { parties: [string, number][]; vacant: number }) {
  return (
    <ul className="space-y-1 text-sm">
      {parties.map(([party, n]) => (
        <li key={party} className="flex items-center justify-between gap-2">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <span aria-hidden className="kmap-swatch inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={fillStyle(partyFill(party))} />
            <span className="truncate">{party}</span>
          </span>
          <span className="shrink-0 text-muted">{n}석</span>
        </li>
      ))}
      {vacant > 0 && (
        <li className="flex items-center justify-between gap-2 text-muted">
          <span>공석</span>
          <span>{vacant}석</span>
        </li>
      )}
    </ul>
  );
}

const NO_SCORES: Record<string, ScoreListItem> = {};

export function KoreaMap({
  members,
  scores = NO_SCORES,
}: {
  members: MemberListItem[];
  scores?: Record<string, ScoreListItem>;
}) {
  const [mode, setMode] = useState<Mode>("grade");
  const [active, setActive] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [hot, setHot] = useState<Hot | null>(null);
  const [unit, setUnit] = useState(W / 343); // 화면 1px이 지도 좌표로 몇 단위인지(지도 폭을 재서 갱신)

  const rootRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const regionEls = useRef(new Map<string, SVGPathElement>());
  const focusRegionAfter = useRef<string | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      const w = entry.contentRect.width;
      if (w > 0) setUnit(W / w);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // 조인: 선거구 키 → 의원·점수. 의원·점수가 바뀔 때만 다시 만든다.
  const { infos, proportional } = useMemo(() => {
    const byKey = new Map<string, MemberListItem>();
    let proportional = 0;
    for (const m of members) {
      const key = m.election_type === "비례대표" ? null : districtKey(m.district);
      if (key === null) proportional += 1;
      else byKey.set(key, m);
    }
    const infos = new Map<string, DistrictInfo>();
    for (const g of geo.districts) {
      const member = byKey.get(g.key) ?? null;
      const score = member ? scores[member.member_code] : undefined;
      const gradeLabel =
        score && score.grade != null && score.score != null ? (score.grade_label ?? gradeLabelOf(score.grade)) : null;
      const fullName = member ? member.district : `${REGIONS.get(g.region)?.label ?? g.region} ${g.name}`;
      const aria = member
        ? `${fullName}, ${member.name}, ${member.party}, ${gradeLabel ?? "데이터 부족"}`
        : `${fullName}, 현재 의원 없음(공석)`;
      infos.set(g.key, { geo: g, member, score, gradeLabel, fullName, aria });
    }
    return { infos, proportional };
  }, [members, scores]);

  const { stats, national } = useMemo(() => {
    const stats = new Map<string, RegionStat>();
    for (const r of geo.regions) {
      const list = (DISTRICTS_OF.get(r.region) ?? []).map((d) => infos.get(d.key)).filter((v): v is DistrictInfo => !!v);
      const grades = list.flatMap((i) => (i.gradeLabel && i.score?.grade != null ? [i.score.grade] : []));
      stats.set(r.region, {
        meanGrade: grades.length ? grades.reduce((a, b) => a + b, 0) / grades.length : null,
        ...countParties(list),
      });
    }
    return { stats, national: countParties([...infos.values()]) };
  }, [infos]);

  const regionFills = useMemo(
    () =>
      geo.regions.map((r) => {
        const s = stats.get(r.region);
        if (!s) return NEUTRAL_FILL;
        if (mode === "grade") return gradeFill(s.meanGrade);
        return s.parties.length ? partyFill(s.parties[0][0]) : NEUTRAL_FILL;
      }),
    [stats, mode],
  );

  const districtItems = useMemo<DistrictItem[]>(
    () =>
      active
        ? (DISTRICTS_OF.get(active) ?? []).flatMap((d) => {
            const info = infos.get(d.key);
            return info ? [{ key: d.key, d: d.d, fill: districtFill(info, mode), aria: info.aria }] : [];
          })
        : [],
    [active, infos, mode],
  );

  const activeRegion = active ? (REGIONS.get(active) ?? null) : null;
  const sel = selected ? (infos.get(selected) ?? null) : null;

  // 보기(확대 배율·위치): 전국 → 권역 → (선택한 선거구가 너무 작으면) 그 주변.
  const regionView = (active && REGION_VIEW.get(active)) || HOME;
  let view = regionView;
  if (active && sel) {
    const [bx, by, bw, bh] = sel.geo.box;
    const side = Math.min(bw, bh);
    if ((side * regionView.k) / unit < SMALL_PX) {
      view = viewAt(Math.min(MAX_K, Math.max(regionView.k, (DETAIL_PX * unit) / side)), bx + bw / 2, by + bh / 2);
    }
  }
  const detail = view !== regionView;
  const viewK = view.k;

  const labels = useMemo(() => {
    const pxPerUnit = viewK / unit;
    if (!active) {
      return placeLabels(
        geo.regions.map((r) => ({
          id: r.region,
          text: r.label,
          at: REGION_LABEL_AT[r.region] ?? r.c,
          box: r.box,
          priority: r.seats,
        })),
        pxPerUnit,
        LABEL_PX,
      );
    }
    return placeLabels(
      (DISTRICTS_OF.get(active) ?? []).map((d) => ({
        id: d.key,
        text: d.name,
        at: d.c,
        box: d.box,
        priority: d.box[2] * d.box[3],
      })),
      pxPerUnit,
      LABEL_PX,
    );
  }, [active, viewK, unit]);

  const pickRegion = useCallback((region: string) => {
    setActive(region);
    setSelected(null);
  }, []);
  const pickDistrict = useCallback((key: string) => setSelected(key), []);
  const register = useCallback((region: string, el: SVGPathElement | null) => {
    if (el) regionEls.current.set(region, el);
    else regionEls.current.delete(region);
  }, []);

  function goHome() {
    // 키보드로 쓰던 중이면 초점을 방금 보던 권역으로 돌려준다(선거구 path가 사라지며 초점을 잃지 않게).
    if (active && rootRef.current?.contains(document.activeElement)) focusRegionAfter.current = active;
    setActive(null);
    setSelected(null);
    setHot(null);
  }
  /** 한 단계 뒤로: 선거구 주변 확대 → 권역, 권역 → 전국. */
  function stepBack() {
    if (detail) setSelected(null);
    else if (active) goHome();
  }

  useEffect(() => {
    if (active === null && focusRegionAfter.current) {
      regionEls.current.get(focusRegionAfter.current)?.focus({ preventScroll: true });
      focusRegionAfter.current = null;
    }
  }, [active]);

  const hotRegion = hot?.kind === "region" ? REGIONS.get(hot.id) : undefined;
  const hotDistrict = hot?.kind === "district" ? infos.get(hot.id) : undefined;
  const hotText = hotRegion
    ? `${hotRegion.label} · 지역구 ${hotRegion.seats}석`
    : hotDistrict
      ? hotDistrict.member
        ? `${hotDistrict.geo.name} · ${hotDistrict.member.name} · ${hotDistrict.member.party} · ${hotDistrict.gradeLabel ?? "데이터 부족"}`
        : `${hotDistrict.geo.name} · 공석`
      : null;

  const labelSize = (LABEL_PX * unit) / viewK;
  const scope = active ? stats.get(active) : national;
  const seg = "px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent";
  const chip =
    "rounded-full border px-3 py-1.5 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
  const chipOn = "border-foreground bg-foreground text-background";
  const chipOff = "border-line bg-background hover:bg-card";

  return (
    <div ref={rootRef} onKeyDown={(e) => e.key === "Escape" && active && stepBack()}>
      <style>{STYLES}</style>

      <div className="mb-3 flex min-h-9 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {active ? (
            <>
              <button type="button" onClick={goHome} className={`${chip} ${chipOff} shrink-0`}>
                <span aria-hidden>← </span>전국
              </button>
              <span className="truncate text-sm font-medium">{activeRegion?.label}</span>
            </>
          ) : (
            <span className="text-sm text-muted">권역을 눌러 확대해 보세요.</span>
          )}
        </div>
        <div role="group" aria-label="색 기준" className="flex shrink-0 overflow-hidden rounded border border-line">
          {(
            [
              ["grade", "등급"],
              ["party", "정당"],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={mode === value}
              onClick={() => setMode(value)}
              className={`${seg} ${mode === value ? "bg-foreground font-medium text-background" : "bg-background hover:bg-card"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_17rem]">
        <div ref={boxRef} className={`${MAP_BOX} overflow-hidden rounded border border-line bg-card`}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            role="group"
            aria-label="대한민국 국회의원 선거구 지도. 권역을 선택하면 확대되고, 선거구를 선택하면 의원 정보가 나옵니다. 같은 정보는 아래 국회의원 목록에도 있습니다."
            className="block h-full w-full touch-manipulation"
          >
            {/* 빈 바다: 누르면 한 단계 뒤로 */}
            <rect width={W} height={H} fill="transparent" onClick={stepBack} />
            <g className="kmap-zoom" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
              <RegionLayer fills={regionFills} active={active} onPick={pickRegion} onHot={setHot} register={register} />
              {active && (
                <DistrictLayer key={`districts-${active}`} items={districtItems} selected={selected} onPick={pickDistrict} onHot={setHot} />
              )}
              {activeRegion && (
                <path
                  d={activeRegion.d}
                  fill="none"
                  pointerEvents="none"
                  vectorEffect="non-scaling-stroke"
                  stroke="var(--foreground)"
                  strokeWidth={1.5}
                  strokeLinejoin="round"
                />
              )}
              {hotRegion && hotRegion.region !== active && <Outline d={hotRegion.d} width={2} />}
              {hotDistrict && hotDistrict.geo.key !== selected && <Outline d={hotDistrict.geo.d} width={2} />}
              {sel && sel.geo.region === active && <Outline d={sel.geo.d} width={3} />}
              <g aria-hidden key={`labels-${active ?? "전국"}`} className={active ? "kmap-label-late" : undefined}>
                {labels.map((l) => (
                  <text
                    key={l.id}
                    x={l.x}
                    y={l.y}
                    textAnchor="middle"
                    dominantBaseline="central"
                    className="kmap-label"
                    fontSize={labelSize}
                    strokeWidth={labelSize * 0.3}
                  >
                    {l.text}
                  </text>
                ))}
              </g>
            </g>
          </svg>
          {hotText && (
            <p
              aria-hidden
              className="pointer-events-none absolute left-2 top-2 max-w-[calc(100%-1rem)] truncate rounded border border-line bg-background px-2 py-1 text-xs shadow-sm"
            >
              {hotText}
            </p>
          )}
        </div>

        <div aria-live="polite" className="min-h-40 rounded border border-line bg-card px-4 py-4">
          {sel ? (
            <div className="space-y-3">
              <div>
                <p className="text-xs text-muted">선거구</p>
                <p className="font-bold">{sel.fullName}</p>
              </div>
              {sel.member ? (
                <>
                  <div>
                    <p className="text-lg font-medium">{sel.member.name}</p>
                    <p className="inline-flex items-center gap-1.5 text-sm">
                      <span
                        aria-hidden
                        className="kmap-swatch inline-block h-2.5 w-2.5 rounded-full"
                        style={fillStyle(partyFill(sel.member.party))}
                      />
                      {sel.member.party}
                    </p>
                  </div>
                  <div className="flex">
                    <ReputationBadge score={sel.score} />
                  </div>
                  <Link
                    href={`/members/${sel.member.member_code}`}
                    className="inline-block rounded border border-line bg-background px-3 py-2 text-sm font-medium text-accent hover:underline focus-visible:underline"
                  >
                    자세히 보기<span className="sr-only"> ({sel.member.name})</span>
                  </Link>
                </>
              ) : (
                <p className="text-sm text-muted">현재 의원 없음(공석)</p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <p className="font-bold">{activeRegion ? activeRegion.label : "전국"}</p>
                <p className="text-sm text-muted">
                  지역구 {activeRegion ? activeRegion.seats : geo.districts.length}석 ·{" "}
                  {activeRegion ? "선거구를 누르면 의원 정보가 나옵니다." : "권역을 누르면 선거구가 나옵니다."}
                </p>
              </div>
              {scope && <PartyList parties={scope.parties} vacant={scope.vacant} />}
            </div>
          )}
        </div>
      </div>

      <div className="mt-3 space-y-3">
        <div role="group" aria-label="권역 바로 가기" className="flex flex-wrap gap-1.5">
          <button type="button" aria-pressed={!active} onClick={goHome} className={`${chip} ${active ? chipOff : chipOn}`}>
            전국
          </button>
          {geo.regions.map((r) => (
            <button
              key={r.region}
              type="button"
              aria-pressed={active === r.region}
              onClick={() => pickRegion(r.region)}
              className={`${chip} ${active === r.region ? chipOn : chipOff}`}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="text-xs text-muted">
          {mode === "grade" ? (
            <>
              <ul aria-label="범례: 평판등급(준비 중)" className="flex flex-wrap gap-x-3 gap-y-1">
                {GRADE_LABELS.map((label, i) => (
                  <Swatch key={label} fill={gradeFill(i + 1)} label={label} />
                ))}
                <Swatch fill={NEUTRAL_FILL} label="데이터 부족·공석" />
              </ul>
              <p className="mt-1">평판등급(준비 중) 기준. 전국 보기의 권역 색은 그 권역 지역구 의원 등급의 평균입니다.</p>
            </>
          ) : (
            <>
              <ul aria-label="범례: 정당" className="flex flex-wrap gap-x-3 gap-y-1">
                {national.parties.map(([party]) => (
                  <Swatch key={party} fill={partyFill(party)} label={party} />
                ))}
                {national.vacant > 0 && <Swatch fill={NEUTRAL_FILL} label="공석" />}
              </ul>
              <p className="mt-1">전국 보기의 권역 색은 그 권역에서 지역구 의석이 가장 많은 정당입니다.</p>
            </>
          )}
        </div>

        <p className="text-sm text-muted">
          비례대표 의원 {proportional}명은 지역구가 없어 지도에 나오지 않습니다. 아래 목록에서 &apos;비례대표&apos;를 선택해 보세요.
        </p>
        <p className="text-xs text-muted">
          선거구 경계: 오마이뉴스 2024_22_elec_map(MIT), 통계청 SGIS 행정동 경계 기반. 일부 섬은 생략.
        </p>
      </div>
    </div>
  );
}
