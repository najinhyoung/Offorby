// 22대 국회의원 선거구 경계(GeoJSON) → 화면용 SVG 경로 JSON(web/lib/map/geo.json).
//
// 원본: 오마이뉴스 OhmyNews/2024_22_elec_map (MIT License, Copyright (c) 2024 오마이뉴스)
//       https://github.com/OhmyNews/2024_22_elec_map — 통계청 SGIS 행정동 경계를 선거구로 묶은 것.
// 원본(15MB)은 저장소에 넣지 않는다. 이 스크립트가 내려받아(또는 --src 로 받은 파일을) 가공하고 결과만 커밋한다.
//
// 사용: node scripts/build-map.mjs [--src <2024_22_Elec.json 경로>] [--simplify 250]
// 하는 일:
//   1. mapshaper로 투영(EPSG:5179, 한국 중부원점 TM) → 경계를 공유한 채 단순화(선거구 사이에 틈이 생기지 않게)
//   2. 시·도 단위로 합친 외곽선 레이어를 같은 단순화 결과에서 만든다(선거구 경계와 정확히 겹친다)
//   3. 좌표를 폭 WIDTH의 SVG 좌표로 옮기고 소수 1자리로 줄여 path 문자열로 만든다
//   4. 선거구마다 의원 데이터와 맞출 키를 붙인다(lib/map/key.ts와 같은 규칙) — 키가 겹치면 실패
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import mapshaper from "mapshaper";

const SRC_URL = "https://raw.githubusercontent.com/OhmyNews/2024_22_elec_map/main/2024_22_Elec.json";
const WIDTH = 8000; // 정수 좌표(화면 폭 800의 10배). 소수점을 없애 파일을 줄인다
const EXPECTED = 254;
const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "lib", "map", "geo.json");

// 의원 데이터(v_current_members.district)의 시·도 표기에 맞춘다. 광주·전남은 데이터가 한 권역으로 준다.
const REGION_OF_SIDO = { 광주: "전남광주통합특별시", 전남: "전남광주통합특별시" };
// 화면에 보일 권역 이름(짧게)
const REGION_LABEL = { 전남광주통합특별시: "광주·전남" };

// lib/map/key.ts의 districtKey와 같은 규칙: 시·군·구 글자와 공백을 지운다. 세종은 앞의 '세종'도 지운다.
function districtKey(region, name) {
  const rest = region === "세종" ? name.replace(/^세종(특별자치시)?/, "") : name;
  return `${region}|${rest.replace(/[시군구\s]/g, "")}`;
}

function arg(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : fallback;
}

async function loadSource() {
  const src = arg("--src");
  if (src) return readFileSync(src, "utf8");
  console.log("내려받는 중:", SRC_URL);
  const res = await fetch(SRC_URL);
  if (!res.ok) throw new Error(`원본 내려받기 실패: HTTP ${res.status}`);
  return await res.text();
}

const round = (v) => Math.round(v);

function ringsOf(geometry) {
  if (!geometry) return [];
  return geometry.type === "Polygon" ? geometry.coordinates : geometry.coordinates.flat();
}

const source = JSON.parse(await loadSource());
if (source.features.length !== EXPECTED) throw new Error(`선거구 수가 ${EXPECTED}개가 아닙니다: ${source.features.length}`);
for (const f of source.features) {
  const p = f.properties;
  p.REGION = REGION_OF_SIDO[p.SIDO] ?? p.SIDO;
}

const simplify = arg("--simplify", "250"); // 250m보다 작은 굴곡을 없앤다(%가 붙으면 비율 방식)
const tmp = mkdtempSync(join(tmpdir(), "offorby-map-"));
const out = await mapshaper.applyCommands(
  `-i in.json name=districts -proj EPSG:5179 -simplify ${simplify.includes("%") ? simplify : `interval=${simplify}`} keep-shapes -filter-islands min-area=5km2 -clean ` +
    `-dissolve REGION + name=regions -o target=* format=geojson precision=1 ${tmp.replace(/\\/g, "/")}/`,
  { "in.json": JSON.stringify(source) },
);
const layer = (name) => {
  const key = Object.keys(out).find((k) => k.endsWith(`${name}.json`));
  if (!key) throw new Error(`mapshaper 출력에 ${name} 레이어가 없습니다: ${Object.keys(out)}`);
  return JSON.parse(out[key].toString());
};
const districts = layer("districts");
const regions = layer("regions");

// 전체 범위 → SVG 좌표(위가 북쪽이 되도록 y를 뒤집는다)
let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
for (const f of districts.features) {
  for (const ring of ringsOf(f.geometry)) {
    for (const [x, y] of ring) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
}
const scale = WIDTH / (maxX - minX);
const HEIGHT = Math.ceil((maxY - minY) * scale);
const tx = (x) => round((x - minX) * scale);
const ty = (y) => round((maxY - y) * scale);

function shape(geometry) {
  let d = "";
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  let best = null; // 가장 큰 고리의 가운데를 이름표 위치로 쓴다
  for (const ring of ringsOf(geometry)) {
    let rx0 = Infinity, ry0 = Infinity, rx1 = -Infinity, ry1 = -Infinity;
    let prev = null;
    let seg = "";
    // 상대 좌표(l dx dy …)로 쓴다. 음수의 '-'가 구분자 역할을 해 절대 좌표보다 절반쯤 짧다
    for (const [gx, gy] of ring) {
      const x = tx(gx), y = ty(gy);
      if (prev && prev[0] === x && prev[1] === y) continue;
      if (!prev) seg = `M${x} ${y}l`;
      else {
        const dx = x - prev[0], dy = y - prev[1];
        seg += `${seg.endsWith("l") || dx < 0 ? "" : " "}${dx}${dy < 0 ? "" : " "}${dy}`;
      }
      prev = [x, y];
      if (x < rx0) rx0 = x;
      if (x > rx1) rx1 = x;
      if (y < ry0) ry0 = y;
      if (y > ry1) ry1 = y;
    }
    d += `${seg}z`;
    const area = (rx1 - rx0) * (ry1 - ry0);
    if (!best || area > best.area) best = { area, cx: (rx0 + rx1) / 2, cy: (ry0 + ry1) / 2 };
    x0 = Math.min(x0, rx0); y0 = Math.min(y0, ry0); x1 = Math.max(x1, rx1); y1 = Math.max(y1, ry1);
  }
  return { d, box: [round(x0), round(y0), round(x1 - x0), round(y1 - y0)], c: [round(best.cx), round(best.cy)] };
}

const keys = new Set();
const districtOut = districts.features
  .map((f) => {
    const p = f.properties;
    const key = districtKey(p.REGION, p.SGG);
    if (keys.has(key)) throw new Error(`선거구 키가 겹칩니다: ${key}`);
    keys.add(key);
    return { code: String(p.SGG_Code), region: p.REGION, name: p.SGG, key, ...shape(f.geometry) };
  })
  .sort((a, b) => a.code.localeCompare(b.code));
if (districtOut.length !== EXPECTED) throw new Error(`가공 후 선거구 수가 다릅니다: ${districtOut.length}`);

const regionOut = regions.features
  .map((f) => {
    const region = f.properties.REGION;
    return {
      region,
      label: REGION_LABEL[region] ?? region,
      seats: districtOut.filter((d) => d.region === region).length,
      ...shape(f.geometry),
    };
  })
  .sort((a, b) => a.region.localeCompare(b.region, "ko"));

const result = {
  source: "오마이뉴스 2024_22_elec_map (MIT) · 통계청 SGIS 행정동 경계 기반",
  width: WIDTH,
  height: HEIGHT,
  regions: regionOut,
  districts: districtOut,
};
mkdirSync(dirname(OUT), { recursive: true });
const json = JSON.stringify(result);
writeFileSync(OUT, json);
console.log(`저장: ${OUT}`);
console.log(`  선거구 ${districtOut.length}개, 권역 ${regionOut.length}개, ${WIDTH}×${HEIGHT}, ${(json.length / 1024).toFixed(0)} KB (단순화 ${simplify})`);
