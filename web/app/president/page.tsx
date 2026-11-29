import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { PersonHeader, UnverifiedMark } from "@/components/PersonHeader";
import { PersonInsights } from "@/components/PersonInsights";
import { getPresident, getScoreDetail } from "@/lib/data";
import { PRESIDENT_ID } from "@/lib/types";

export const revalidate = 86400; // 파이프라인이 /api/revalidate로 매일 갱신, 이건 안전망

// generateMetadata와 페이지가 같은 요청에서 한 번만 조회하도록 묶는다
const loadPresident = cache(getPresident);

export async function generateMetadata(): Promise<Metadata> {
  const p = await loadPresident();
  if (!p?.name) return { title: "찾을 수 없는 페이지 | Offorby" };
  return {
    title: `${p.name} 대통령 | Offorby`,
    description: `${p.name} 대통령의 평판등급(준비 중)과 최근 온라인 반응 요약.`,
  };
}

export default async function PresidentPage() {
  const [president, score] = await Promise.all([loadPresident(), getScoreDetail(PRESIDENT_ID)]);
  // 수집 전이거나 공석(권한대행 체제 등)이면 보여줄 인물이 없다
  if (!president?.name) notFound();

  return (
    <article className="space-y-6">
      <PersonHeader
        name={president.name}
        nameSuffix={!president.verified && <UnverifiedMark />}
        subtitle={president.start_date ? `대통령 · ${president.start_date} 취임` : "대통령"}
        score={score}
      />
      <PersonInsights personId={PRESIDENT_ID} name={president.name} score={score} />
      <p className="text-center text-xs text-muted">한줄평은 준비 중입니다.</p>
    </article>
  );
}
