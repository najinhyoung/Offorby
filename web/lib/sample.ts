import { gradeLabelOf } from "./grade";
import {
  PRESIDENT_ID,
  type Grading,
  type Keyword,
  type Member,
  type President,
  type Score,
  type ScoreDetail,
  type ScorePoint,
  type SentimentBreakdown,
  type Summary,
} from "./types";

// 로컬 개발용 가짜 데이터. 실존 인물·정당이 아님.
const districts = [
  "서울 종로구", "서울 강남구갑", "부산 해운대구갑", "대구 수성구을", "인천 연수구갑",
  "광주 북구갑", "대전 유성구을", "울산 남구갑", "세종특별자치시갑", "경기 수원시갑",
  "경기 성남시분당구을", "강원 춘천시철원군화천군양구군갑", "충북 청주시상당구", "충남 천안시갑",
  "전북 전주시갑", "전남 목포시", "경북 포항시북구", "경남 창원시성산구", "제주 제주시갑",
];
const parties = ["가나당", "다라당", "마바당", "무소속"];

export const sampleMembers: Member[] = Array.from({ length: 30 }, (_, i) => {
  const proportional = i >= districts.length;
  return {
    member_code: `SAMPLE${String(i + 1).padStart(3, "0")}`,
    name: `예시의원${String(i + 1).padStart(2, "0")}`,
    name_hanja: null,
    party: parties[i % parties.length],
    district: proportional ? "비례대표" : districts[i],
    election_type: proportional ? "비례대표" : "지역구",
    reelection: ["초선", "재선", "3선"][i % 3],
    units: "제22대",
    committees: ["법제사법위원회", "기획재정위원회", "교육위원회"][i % 3],
    tel: null,
    email: null,
    homepage: null,
  };
});

export const samplePresident: President = { name: "예시대통령", start_date: "2025-06-04", verified: false };

// 평판등급(준비 중) 폴백. 등급 구간·데이터 부족 케이스가 한 화면에 보이도록 섞어 둔다.
const sampleScoreRows: [string, number | null, number | null, number, number | null][] = [
  [PRESIDENT_ID, 63.4, 4, 212, 148.2],
  ["SAMPLE001", 91.2, 1, 48, 31.5],
  ["SAMPLE002", 74.8, 3, 35, 22.1],
  ["SAMPLE003", 52.0, 5, 120, 80.6],
  ["SAMPLE004", 44.5, 6, 27, 18.3],
  ["SAMPLE005", 23.7, 8, 64, 40.9],
  ["SAMPLE006", 8.1, 10, 19, 12.4],
  ["SAMPLE007", null, null, 6, 4.2], // 표본 부족
  ["SAMPLE008", 50.0, 5, 10, 7.0],
  ["SAMPLE009", 84.3, 2, 41, 27.8],
  ["SAMPLE010", 36.9, 7, 58, 39.0],
  ["SAMPLE011", 15.2, 9, 33, 21.7],
];
export const sampleScores: Score[] = sampleScoreRows.map(([person_id, score, grade, n_samples, n_eff]) => ({
  person_id,
  snapshot_date: "2026-11-09",
  score,
  grade,
  grade_label: gradeLabelOf(grade),
  n_samples,
  n_eff,
}));

// 인물 인사이트 폴백(대통령 + 의원 3명). 여기 없는 인물은 출처별 값·요약·단어가 비어 "빈 상태" 문구가 보인다.
// 출처별 [긍정, 중립, 부정, 순감성, 가중치, (v5) 전체 평균 순감성] — 건수 합은 위 n_samples.
// v5 모양(prior, 글 없는 출처 n: 0, baseline_net, shrink_to)은 대통령·SAMPLE003에만 넣어 과거 행 모양과 둘 다 보이게 한다.
type SampleInsight = {
  sources: Record<string, [number, number, number, number, number, number?]>;
  baseline_net?: number;
  grading: Grading | null;
  summary: Omit<Summary, "snapshot_date"> | null;
  keywords: [string, number][];
};

const sampleInsights: Record<string, SampleInsight> = {
  // 상대 등급(A) + 여섯 출처 모두 + 요약 양쪽 + 단어 많음
  [PRESIDENT_ID]: {
    sources: {
      gnews: [28, 22, 10, 0.3, 0.2, 0.05],
      ytnews: [24, 14, 12, 0.25, 0.25, -0.12],
      youtube: [26, 14, 12, 0.28, 0.25, -0.08],
      dc: [13, 9, 8, 0.2, 0.1, -0.36],
      bobae: [6, 4, 2, 0.3, 0.1, -0.2],
      ruliweb: [4, 2, 2, 0.255, 0.1, -0.15],
    },
    baseline_net: -0.11,
    grading: { mode: "relative", pool: 8, rank: 1, top_pct: 0 },
    summary: {
      summary:
        "예시 요약입니다. 최근 온라인에서는 예시 정책 발표를 두고 기대와 우려가 함께 나왔습니다. 추진 속도를 반기는 글이 많았고, 세부 계획이 부족하다는 지적도 이어졌습니다.",
      positive: ["예시 정책의 추진 속도가 빠르다는 반응", "현장 방문이 잦아 소통이 늘었다는 반응"],
      negative: ["세부 재원 계획이 보이지 않는다는 지적", "발표와 실제 시행 사이 간격이 길다는 불만"],
      n_texts: 180,
    },
    keywords: [
      ["정책", 84], ["발표", 71], ["국회", 63], ["예산", 55], ["회의", 49], ["경제", 44], ["방문", 40], ["회담", 36],
      ["지지율", 33], ["개혁", 30], ["일자리", 27], ["물가", 25], ["외교", 23], ["현장", 21], ["지역", 19], ["협의", 17],
      ["간담회", 15], ["청년", 14], ["주거", 12], ["교육", 11], ["안전", 9], ["복지", 8], ["교통", 6], ["환경", 5],
      ["농업", 4], ["문화", 3],
    ],
  },
  // 절대 등급(S) + 출처 둘 + 요약은 긍정만
  SAMPLE001: {
    sources: { ytnews: [22, 5, 1, 0.83, 0.5], youtube: [15, 4, 1, 0.818, 0.5] },
    grading: { mode: "absolute" },
    summary: {
      summary: "예시 요약입니다. 최근 온라인에서는 예시 법안 발의를 두고 호의적인 글이 대부분이었습니다.",
      positive: ["예시 법안의 취지에 공감한다는 반응", "상임위 질의가 구체적이었다는 반응"],
      negative: [],
      n_texts: 42,
    },
    keywords: [
      ["법안", 21], ["발의", 18], ["상임위", 14], ["질의", 12], ["지역구", 9], ["토론회", 7], ["예산", 6], ["간담회", 5],
      ["공청회", 4], ["주민", 3], ["현안", 2],
    ],
  },
  // 상대 등급(B+) + 글 있는 출처 셋 + 글 없는 출처 셋(v5: 전체 평균으로 계산) + 요약 없음 + 단어 조금
  SAMPLE003: {
    sources: {
      gnews: [20, 18, 12, 0.1, 0.2, 0.05],
      ytnews: [0, 0, 0, -0.12, 0.25, -0.12],
      youtube: [12, 14, 14, -0.02, 0.25, -0.08],
      dc: [11, 10, 9, 0.05, 0.1, -0.36],
      bobae: [0, 0, 0, -0.2, 0.1, -0.2],
      ruliweb: [0, 0, 0, -0.15, 0.1, -0.15],
    },
    baseline_net: -0.11,
    grading: { mode: "relative", pool: 8, rank: 2, top_pct: 12.5 },
    summary: null,
    keywords: [["국정감사", 16], ["질의", 13], ["기자회견", 10], ["성명", 8], ["지역", 6], ["토론", 4], ["방송", 3], ["인터뷰", 2]],
  },
  // 데이터 부족(점수 없음) + 단어 5개 미만
  SAMPLE007: {
    sources: { gnews: [1, 2, 1, 0, 0.4], dc: [0, 1, 1, -0.045, 0.6] },
    grading: null,
    summary: null,
    keywords: [["행사", 3], ["지역", 2]],
  },
};

export function sampleScoreDetail(personId: string): ScoreDetail | null {
  const score = sampleScores.find((s) => s.person_id === personId);
  if (!score) return null;
  const insight = sampleInsights[personId];
  const sources: ScoreDetail["sources"] = {};
  for (const [source, [pos, neu, neg, net, weight, prior]] of Object.entries(insight?.sources ?? {})) {
    sources[source] = { net, n: pos + neu + neg, weight, prior: prior ?? null };
  }
  const v5 = insight?.baseline_net !== undefined;
  return {
    ...score,
    sources,
    grading: insight?.grading ?? null,
    baseline_net: insight?.baseline_net ?? null,
    shrink_to: v5 ? "population_mean" : null,
  };
}

// 추이 그래프 폴백. 마지막 점은 위 sampleScores와 같다. 여기 없는 인물은 빈 배열("아직 데이터 없음" 문구).
// [일수, 흔들림 폭, 표본 부족으로 점수가 없는 날(끝에서 몇 번째)]
const sampleHistories: Record<string, [number, number, number[]]> = {
  [PRESIDENT_ID]: [30, 4, []],
  SAMPLE003: [30, 6, [11, 12]], // 중간에 선이 끊기는 경우
  SAMPLE001: [2, 1.5, []], // 점 2개뿐
  SAMPLE002: [1, 0, []], // 점 1개뿐
};

/** 샘플용 등급 어림(실제 상대 등급은 그날 순위로 정해진다). */
function roughGrade(score: number): number {
  const cuts = [90, 80, 70, 60, 52, 46, 38, 28, 15];
  const i = cuts.findIndex((c) => score >= c);
  return i === -1 ? 10 : i + 1;
}

export function sampleScoreHistory(personId: string, days = 30): ScorePoint[] {
  const latest = sampleScores.find((s) => s.person_id === personId);
  const spec = sampleHistories[personId];
  if (!latest || !spec || latest.score == null) return [];
  const [length, swing, gaps] = spec;
  const end = Date.parse(`${latest.snapshot_date}T00:00:00Z`);
  const points: ScorePoint[] = [];
  for (let back = Math.min(length, days) - 1; back >= 0; back--) {
    const date = new Date(end - back * 86_400_000).toISOString().slice(0, 10);
    if (back === 0) {
      points.push({ date, score: latest.score, grade: latest.grade, grade_label: latest.grade_label, n_samples: latest.n_samples });
    } else if (gaps.includes(back)) {
      points.push({ date, score: null, grade: null, grade_label: null, n_samples: 4 + (back % 5) });
    } else {
      // 난수 없이 날짜만으로 정해지는 흔들림(빌드마다 같은 값)
      const wobble = swing * (Math.sin(back * 0.9) + 0.5 * Math.sin(back * 0.37 + 1));
      const score = Math.round(Math.min(100, Math.max(0, latest.score + wobble - back * 0.08 * swing)) * 10) / 10;
      const grade = roughGrade(score);
      points.push({
        date,
        score,
        grade,
        grade_label: gradeLabelOf(grade),
        n_samples: Math.max(10, latest.n_samples - back * 2 + (back % 3) * 5),
      });
    }
  }
  return points;
}

export function sampleBreakdown(personId: string): SentimentBreakdown[] {
  // 실제 조회(getSentimentBreakdown)처럼 판정된 글이 있는 출처만 돌려준다
  return Object.entries(sampleInsights[personId]?.sources ?? {})
    .map(([source, [n_pos, n_neu, n_neg]]) => ({ source, n_pos, n_neu, n_neg }))
    .filter((r) => r.n_pos + r.n_neu + r.n_neg > 0);
}

export function sampleSummary(personId: string): Summary | null {
  const s = sampleInsights[personId]?.summary;
  return s ? { ...s, snapshot_date: "2026-11-09" } : null;
}

export function sampleKeywords(personId: string): Keyword[] {
  return (sampleInsights[personId]?.keywords ?? []).map(([word, n]) => ({ word, n }));
}
