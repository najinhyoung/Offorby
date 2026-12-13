import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { PersonHeader } from "@/components/PersonHeader";
import { PersonInsights } from "@/components/PersonInsights";
import { ScoreTrend } from "@/components/ScoreTrend";
import { getMember, getScoreDetail, getScoreHistory } from "@/lib/data";

export const revalidate = 86400;

// 빌드 시엔 만들지 않고 첫 방문 때 생성 후 캐시(ISR)
export async function generateStaticParams() {
  return [];
}

type Props = { params: Promise<{ code: string }> };

// generateMetadata와 페이지가 같은 요청에서 한 번만 조회하도록 묶는다
const loadMember = cache(getMember);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { code } = await params;
  const m = await loadMember(code);
  if (!m) return { title: "찾을 수 없는 페이지 | Offorby" };
  return {
    title: `${m.name} (${m.party}·${m.district}) | Offorby`,
    description: `${m.name} 국회의원(${m.party}, ${m.district})의 기본 정보와 평판등급(준비 중).`,
  };
}

export default async function MemberPage({ params }: Props) {
  const { code } = await params;
  const [m, score, history] = await Promise.all([loadMember(code), getScoreDetail(code), getScoreHistory(code)]);
  if (!m) notFound();

  const rows: [string, string | null][] = [
    ["정당", m.party],
    ["선거구", m.district],
    ["선출 구분", m.election_type],
    ["당선 횟수", m.reelection],
    ["소속 위원회", m.committees],
    ["전화", m.tel],
    ["이메일", m.email],
  ];

  return (
    <article className="space-y-6">
      <PersonHeader
        name={m.name}
        nameSuffix={m.name_hanja && <span className="ml-2 text-base font-normal text-muted">{m.name_hanja}</span>}
        subtitle={`${m.party} · ${m.district}`}
        score={score}
      />
      <dl className="divide-y divide-line rounded border border-line">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="grid grid-cols-[7rem_1fr] gap-3 px-3 py-2 text-sm">
              <dt className="text-muted">{k}</dt>
              <dd className="break-words">{v}</dd>
            </div>
          ))}
      </dl>
      {m.homepage && (
        <a href={m.homepage} target="_blank" rel="noopener noreferrer" className="text-sm text-accent hover:underline">
          홈페이지 <span aria-hidden="true">↗</span>
          <span className="sr-only"> (새 탭에서 열림)</span>
        </a>
      )}
      <section aria-labelledby="trend-heading" className="space-y-3">
        <h2 id="trend-heading" className="text-lg font-bold">
          최근 30일 추이
        </h2>
        <ScoreTrend points={history} />
      </section>
      <PersonInsights personId={code} name={m.name} score={score} />
      <p className="text-center text-xs text-muted">한줄평은 준비 중입니다.</p>
    </article>
  );
}
