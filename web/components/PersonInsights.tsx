import Link from "next/link";
import { getKeywords, getSentimentBreakdown, getSummary } from "@/lib/data";
import { absoluteCut, gradeLabelOf, relativeBand } from "@/lib/grade";
import { compareSources, sourceLabel } from "@/lib/sources";
import type { Keyword, ScoreDetail, SentimentBreakdown, Summary } from "@/lib/types";

// 인물 상세의 세 섹션(왜 이 등급인가요 · AI 요약 · 함께 언급된 단어). 서버 컴포넌트, 클라이언트 JS 없음.
// 점수 상세는 페이지가 배지와 함께 쓰려고 이미 읽었으므로 props로 받고, 나머지 셋만 여기서 읽는다.

const MIN_SAMPLES = 10; // docs/methodology.md "10건 미만이면 데이터 부족"
const MIN_WORDS = 5;

const H2 = "text-lg font-bold";
const CARD = "rounded border border-line bg-card px-4 py-4";

// 감성 색: 긍정=빨강, 중립=회색, 부정=파랑(등급 색 "높을수록 빨강, 낮을수록 파랑"과 같은 방향). 색은 여기 한 곳에서만 정한다.
const TONES = [
  { key: "n_pos", label: "긍정", bar: "bg-red-500 dark:bg-red-400" },
  { key: "n_neu", label: "중립", bar: "bg-gray-300 dark:bg-neutral-600" },
  { key: "n_neg", label: "부정", bar: "bg-blue-600 dark:bg-blue-400" },
] as const;

function Swatch({ className }: { className: string }) {
  return <span aria-hidden="true" className={`mr-1 inline-block size-2.5 rounded-sm align-baseline ${className}`} />;
}

const signed = (x: number) => `${x > 0 ? "+" : x < 0 ? "−" : ""}${Math.abs(x).toFixed(2)}`;
const percent = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

/** 등급이 왜 그렇게 나왔는지를 코드로 만든 문장(LLM 아님). 점수가 없으면 null. */
function gradeSentence(score: ScoreDetail): string | null {
  if (score.score == null || score.grade == null) return null;
  const label = score.grade_label ?? gradeLabelOf(score.grade);
  if (label === null) return null;
  const points = `점수 ${score.score.toFixed(1)}점`;
  const g = score.grading;

  const cut = absoluteCut(score.grade);
  if (g?.mode === "absolute" && cut !== null) return `${points}은 ${cut}점 이상이라 ${label}입니다.`;

  const band = relativeBand(score.grade);
  if (g?.mode === "relative" && band !== null) {
    const rank = g.rank <= 1 ? "1위" : `${g.rank}위(상위 ${g.top_pct.toFixed(1)}%)`;
    return `${points}은 70점 미만인 ${g.pool}명 가운데 ${rank}로, ${label} 구간(${band})에 듭니다.`;
  }
  return `${points}으로 ${label}입니다.`;
}

type SourceRow = {
  source: string;
  counts: SentimentBreakdown | null;
  n: number;
  weight: number | null;
  net: number | null;
  prior: number | null; // v5: 그 출처의 전체 평균 순감성(비교값)
  empty: boolean; // v5: 본인 글이 없어 전체 평균으로 계산된 출처(n: 0, 28일 건수도 없음)
};

/** 출처별 행: 건수는 sentiment_daily 합계, 비중·순감성은 점수 components. 한쪽에만 있는 출처도 보여준다. */
function sourceRows(score: ScoreDetail | null, breakdown: SentimentBreakdown[]): SourceRow[] {
  const counts = new Map(breakdown.map((b) => [b.source, b]));
  const keys = new Set([...counts.keys(), ...Object.keys(score?.sources ?? {})]);
  return [...keys].sort(compareSources).map((source) => {
    const c = counts.get(source) ?? null;
    const s = score?.sources[source];
    return {
      source,
      counts: c,
      n: c ? c.n_pos + c.n_neu + c.n_neg : (s?.n ?? 0),
      weight: s?.weight ?? null,
      net: s?.net ?? null,
      prior: s?.prior ?? null,
      empty: c === null && s?.n === 0,
    };
  });
}

function SourceBreakdown({ rows, showWeights }: { rows: SourceRow[]; showWeights: boolean }) {
  return (
    <>
      <p className="text-xs text-muted" aria-hidden="true">
        {TONES.map((t) => (
          <span key={t.key} className="mr-3 inline-block">
            <Swatch className={t.bar} />
            {t.label}
          </span>
        ))}
      </p>
      <ul className="space-y-4">
        {rows.map((r) => {
          const parts = r.counts ? TONES.map((t) => ({ ...t, n: r.counts![t.key], pct: percent(r.counts![t.key], r.n) })) : [];
          return (
            <li key={r.source} className="space-y-1.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className="font-medium">
                  {sourceLabel(r.source)} <span className="text-sm font-normal text-muted">{r.n}건</span>
                </span>
                {showWeights && (r.weight !== null || r.net !== null) && (
                  <span className="text-xs text-muted">
                    {r.weight !== null && <>반영 비중 {Math.round(r.weight * 100)}%</>}
                    {r.weight !== null && r.net !== null && " · "}
                    {r.net !== null && <>순감성 {signed(r.net)}</>}
                    {r.net !== null && r.prior !== null && <> (전체 평균 {signed(r.prior)})</>}
                  </span>
                )}
              </div>
              {parts.length > 0 && (
                <>
                  <div
                    role="img"
                    aria-label={`${sourceLabel(r.source)} 비율: ${parts.map((p) => `${p.label} ${p.pct}%`).join(", ")}`}
                    className="flex h-3 gap-px overflow-hidden rounded-sm bg-line"
                  >
                    {parts
                      .filter((p) => p.n > 0)
                      .map((p) => (
                        <div key={p.key} className={p.bar} style={{ width: `${(p.n / r.n) * 100}%` }} />
                      ))}
                  </div>
                  <p className="text-xs text-muted">
                    {parts.map((p) => (
                      <span key={p.key} className="mr-3 inline-block">
                        <Swatch className={p.bar} />
                        {p.label} {p.n}건 ({p.pct}%)
                      </span>
                    ))}
                  </p>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function WhyGrade({ score, breakdown }: { score: ScoreDetail | null; breakdown: SentimentBreakdown[] }) {
  const all = sourceRows(score, breakdown);
  const rows = all.filter((r) => !r.empty);
  // 글이 없는 출처는 막대 없이 한 문장으로 접는다(목록이 짧아진다)
  const empties = all.filter((r) => r.empty);
  const shrinksToMean = score?.shrink_to === "population_mean"; // 점수 방식 v5. 과거 행에는 없다
  const sentence = score ? gradeSentence(score) : null;
  const judged = score?.n_samples ?? rows.reduce((sum, r) => sum + r.n, 0);

  return (
    <section aria-labelledby="why-heading" className="space-y-3">
      <h2 id="why-heading" className={H2}>
        왜 이 등급인가요
      </h2>
      <div className={`${CARD} space-y-4`}>
        {sentence && score ? (
          <p>
            {sentence}{" "}
            <span className="text-sm text-muted">
              {score.snapshot_date && `${score.snapshot_date} 기준, `}최근 28일 동안 판정된 글 {score.n_samples}건을 아래
              출처별 비중으로 합쳤습니다.
            </span>
          </p>
        ) : (
          <p>
            최근 28일 판정된 글이 {judged}건이라 등급을 내지 않았습니다({MIN_SAMPLES}건 이상 필요).
          </p>
        )}

        {rows.length > 0 && <SourceBreakdown rows={rows} showWeights={sentence !== null} />}

        {sentence !== null && empties.length > 0 && (
          <p className="text-sm text-muted">
            글이 없는 출처 {empties.length}곳은 전체 평균으로 계산했습니다(
            {empties
              .map((r) => `${sourceLabel(r.source)}${r.weight !== null ? ` 비중 ${Math.round(r.weight * 100)}%` : ""}`)
              .join(", ")}
            ).
          </p>
        )}

        <p className="text-xs text-muted">
          {sentence !== null &&
            rows.length > 0 &&
            (shrinksToMean
              ? "순감성은 −1(모두 부정)부터 +1(모두 긍정)까지입니다. 글이 적으면 그 출처의 전체 평균 쪽으로 당겨지고, 점수 50점은 그날 전체 평균에 해당합니다. "
              : "순감성은 −1(모두 부정)부터 +1(모두 긍정)까지이며, 글이 적으면 0 쪽으로 당겨집니다. ") +
              "건수는 오늘 기준 최근 28일 합계라 점수 기준일의 표본 수와 조금 다를 수 있습니다. "}
          <Link href="/methodology" className="text-accent hover:underline focus-visible:underline">
            산정 방법
          </Link>
        </p>
      </div>
    </section>
  );
}

function PointList({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h3 className="text-sm font-bold">{title}</h3>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

function AiSummary({ summary }: { summary: Summary | null }) {
  return (
    <section aria-labelledby="summary-heading" className="space-y-3">
      <h2 id="summary-heading" className={H2}>
        AI 요약
      </h2>
      {summary === null ? (
        <p className="text-sm text-muted">최근 글이 적어 아직 요약이 없습니다.</p>
      ) : (
        <div className={`${CARD} space-y-4`}>
          <p className="leading-relaxed">{summary.summary}</p>
          {(summary.positive.length > 0 || summary.negative.length > 0) && (
            <div className="grid gap-4 sm:grid-cols-2">
              <PointList title="긍정적인 반응" items={summary.positive} />
              <PointList title="부정적인 반응" items={summary.negative} />
            </div>
          )}
          <p role="note" className="border-t border-line pt-3 text-xs text-muted">
            AI가 최근 온라인 글 {summary.n_texts}건을 읽고 자동으로 쓴 요약입니다
            {summary.snapshot_date && `(${summary.snapshot_date} 기준)`}. 온라인 반응을 옮긴 것이며 사실과 다를 수
            있습니다.
          </p>
        </div>
      )}
    </section>
  );
}

/** n 내림차순 목록을 가운데에서 바깥으로 번갈아 놓는다(가장 큰 단어가 가운데쯤). 입력 순서만으로 정해지는 결정적 배치. */
function centerOut<T>(sorted: T[]): T[] {
  const out: T[] = [];
  sorted.forEach((item, i) => (i % 2 === 0 ? out.push(item) : out.unshift(item)));
  return out;
}

const ACCENT_TOP = 3;

function wordClass(ratio: number, rank: number): string {
  const weight =
    ratio > 0.75 ? "font-bold" : ratio > 0.5 ? "font-semibold opacity-90" : ratio > 0.3 ? "font-medium opacity-80" : "opacity-70";
  return `${weight} ${rank < ACCENT_TOP ? "text-accent" : "text-foreground"}`;
}

function WordCloud({ keywords, name }: { keywords: Keyword[]; name: string }) {
  const max = keywords[0]?.n ?? 0;
  const placed = centerOut(keywords.map((k, rank) => ({ ...k, rank, ratio: Math.sqrt(k.n / max) })));

  return (
    <section aria-labelledby="words-heading" className="space-y-3">
      <h2 id="words-heading" className={H2}>
        함께 언급된 단어
      </h2>
      {keywords.length < MIN_WORDS ? (
        <p className="text-sm text-muted">아직 단어가 충분히 모이지 않았습니다.</p>
      ) : (
        <>
          <ul
            aria-label={`${name} 이름과 함께 언급된 단어 ${keywords.length}개`}
            className={`${CARD} flex flex-wrap items-center justify-center gap-x-3 gap-y-1 leading-tight`}
          >
            {placed.map((k) => (
              <li
                key={k.word}
                title={`${k.word} (${k.n}건)`}
                className={`max-w-full break-all ${wordClass(k.ratio, k.rank)}`}
                style={{ fontSize: `${(0.8 + 1.4 * k.ratio).toFixed(3)}rem` }}
              >
                {k.word}
                <span className="sr-only"> ({k.n}건)</span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">
            최근 28일 동안 이 인물의 이름과 함께 뉴스 제목·댓글·커뮤니티 글에 자주 나온 단어입니다. 욕설·비하 표현은
            제외합니다.
          </p>
        </>
      )}
    </section>
  );
}

export async function PersonInsights({
  personId,
  name,
  score,
}: {
  personId: string;
  name: string;
  score: ScoreDetail | null;
}) {
  const [keywords, summary, breakdown] = await Promise.all([
    getKeywords(personId),
    getSummary(personId),
    getSentimentBreakdown(personId),
  ]);

  return (
    <div className="space-y-8">
      <WhyGrade score={score} breakdown={breakdown} />
      <AiSummary summary={summary} />
      <WordCloud keywords={keywords} name={name} />
    </div>
  );
}
