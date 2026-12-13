import Link from "next/link";
import { KoreaMapSection } from "@/components/KoreaMapSection";
import { MemberExplorer } from "@/components/MemberExplorer";
import { UnverifiedMark } from "@/components/PersonHeader";
import { ReputationBadge } from "@/components/ReputationBadge";
import { ScoreTrend } from "@/components/ScoreTrend";
import { getLatestScores, getMembers, getPresident, getScoreHistory, usingSampleData } from "@/lib/data";
import { PRESIDENT_ID, type MemberListItem, type ScoreListItem } from "@/lib/types";

export const revalidate = 86400; // 파이프라인이 /api/revalidate로 매일 갱신, 이건 안전망

export default async function Home() {
  const [president, members, scores, presidentHistory] = await Promise.all([
    getPresident(),
    getMembers(),
    getLatestScores(),
    getScoreHistory(PRESIDENT_ID),
  ]);

  // 클라이언트 컴포넌트로 직렬화되는 값은 목록이 실제로 쓰는 필드만 남긴다(연락처 등 제외). Map도 넘길 수 없어 객체로 바꾼다.
  const listItems: MemberListItem[] = members.map(({ member_code, name, party, district, election_type }) => ({
    member_code,
    name,
    party,
    district,
    election_type,
  }));
  const memberScores: Record<string, ScoreListItem> = {};
  for (const { member_code } of members) {
    const s = scores.get(member_code);
    if (s) memberScores[member_code] = { score: s.score, grade: s.grade, grade_label: s.grade_label, n_samples: s.n_samples };
  }

  return (
    <div className="space-y-10">
      <h1 className="sr-only">대한민국 대통령·국회의원 목록</h1>
      {usingSampleData && (
        <p role="note" className="rounded border border-dashed border-line bg-card px-3 py-2 text-sm text-muted">
          개발용 예시 데이터입니다. 실제 인물이 아닙니다.
        </p>
      )}

      <section aria-labelledby="president-heading">
        <h2 id="president-heading" className="mb-3 text-xl font-bold">
          대통령
        </h2>
        {president === null ? (
          <p className="rounded border border-dashed border-line px-3 py-6 text-center text-sm text-muted">
            대통령 자동 수집은 준비 중입니다.
          </p>
        ) : (
          <div className="space-y-3 rounded border border-line bg-card px-4 py-4 [--trend-surface:var(--card)]">
            <div className="flex items-start justify-between gap-3">
              <span className="min-w-0">
                {president.name === null ? (
                  <span className="text-lg font-medium text-muted">공석</span>
                ) : (
                  <span className="text-lg font-medium">
                    <Link href="/president" className="hover:underline focus-visible:underline">
                      {president.name}
                    </Link>
                    {!president.verified && <UnverifiedMark />}
                  </span>
                )}
                {president.start_date && <span className="block text-xs text-muted">{president.start_date} 취임</span>}
              </span>
              {president.name !== null && <ReputationBadge score={scores.get(PRESIDENT_ID)} />}
            </div>
            {president.name !== null && <ScoreTrend points={presidentHistory} size="compact" title="최근 30일" />}
          </div>
        )}
      </section>

      <KoreaMapSection members={listItems} scores={memberScores} />

      <MemberExplorer members={listItems} scores={memberScores} />
    </div>
  );
}
