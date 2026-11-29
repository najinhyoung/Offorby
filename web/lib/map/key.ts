import { regionOf } from "@/lib/region";

/**
 * 의원 데이터의 district("서울 강남구갑", "세종특별자치시갑", "전남광주통합특별시 광산구갑")를
 * 지도 데이터(lib/map/geo.json)의 districts[].key("서울|강남갑", "세종|갑")와 같은 꼴로 만든다. 비례대표면 null.
 *
 * 규칙은 scripts/build-map.mjs의 districtKey와 같아야 한다(한쪽을 바꾸면 다른 쪽도 바꾸고 geo.json을 다시 만든다):
 *   `${시도}|${선거구명에서 '시'·'군'·'구' 글자와 공백을 지운 것}`, 세종은 이름 앞의 "세종(특별자치시)"도 지운다.
 */
export function districtKey(district: string): string | null {
  const region = regionOf(district);
  if (region === "비례대표") return null;
  const rest = region === "세종" ? district.replace(/^세종(특별자치시)?/, "") : district.slice(region.length);
  return `${region}|${rest.replace(/[시군구\s]/g, "")}`;
}
