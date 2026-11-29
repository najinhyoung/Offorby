"use client";

import dynamic from "next/dynamic";
import type { MemberListItem, ScoreListItem } from "@/lib/types";

// 지도 자리(비율 8000:8643, md 이상에서 높이 560px 이하). KoreaMap.tsx의 MAP_BOX와 같은 클래스여야 한다.
const MAP_BOX = "relative mx-auto aspect-[8000/8643] w-full max-w-[518px]";

/** 지도 데이터(geo.json ≈ 200KB)를 받는 동안 자리를 잡아 두는 뼈대. 아래 목록이 밀리지 않게 높이를 예약한다. */
function MapSkeleton() {
  return (
    <div aria-busy="true">
      <div className="mb-3 h-9" />
      <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_17rem]">
        <div className={`${MAP_BOX} animate-pulse rounded border border-line bg-card motion-reduce:animate-none`} />
        <div className="min-h-40 rounded border border-line bg-card" />
      </div>
      <div className="mt-3 min-h-64 md:min-h-48" />
      <p className="sr-only">지도를 불러오는 중입니다.</p>
    </div>
  );
}

// ssr: false — 지도 경로 데이터가 홈 초기 HTML·JS에 섞이지 않게 브라우저에서 따로 받는다.
const KoreaMap = dynamic(() => import("./KoreaMap").then((m) => m.KoreaMap), {
  ssr: false,
  loading: () => <MapSkeleton />,
});

export function KoreaMapSection({
  members,
  scores,
}: {
  members: MemberListItem[];
  scores: Record<string, ScoreListItem>;
}) {
  return (
    <section aria-labelledby="map-heading">
      <h2 id="map-heading" className="mb-3 text-xl font-bold">
        지도로 보기
      </h2>
      <KoreaMap members={members} scores={scores} />
    </section>
  );
}
