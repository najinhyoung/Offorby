import { gradeLabelOf } from "./grade";
import {
  PRESIDENT_ID,
  type Grading,
  type Keyword,
  type Member,
  type President,
  type Score,
  type ScoreDetail,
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
// 출처별 [긍정, 중립, 부정, 순감성, 가중치] — 건수 합은 위 n_samples, 가중 순감성은 위 점수와 맞춰 두었다.
type SampleInsight = {
  sources: Record<string, [number, number, number, number, number]>;
  grading: Grading | null;
  summary: Omit<Summary, "snapshot_date"> | null;
  keywords: [string, number][];
};

const sampleInsights: Record<string, SampleInsight> = {
  // 상대 등급(A) + 여섯 출처 모두 + 요약 양쪽 + 단어 많음
  [PRESIDENT_ID]: {
    sources: {
      gnews: [28, 22, 10, 0.3, 0.2],
      ytnews: [24, 14, 12, 0.25, 0.25],
      youtube: [26, 14, 12, 0.28, 0.25],
      dc: [13, 9, 8, 0.2, 0.1],
      bobae: [6, 4, 2, 0.3, 0.1],
      ruliweb: [4, 2, 2, 0.255, 0.1],
    },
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
  // 상대 등급(B+) + 출처 셋(가중치 재정규화) + 요약 없음 + 단어 조금
  SAMPLE003: {
    sources: { gnews: [20, 18, 12, 0.1, 0.2667], youtube: [12, 14, 14, -0.02, 0.3333], dc: [11, 10, 9, 0.05, 0.4] },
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
  for (const [source, [pos, neu, neg, net, weight]] of Object.entries(insight?.sources ?? {})) {
    sources[source] = { net, n: pos + neu + neg, weight };
  }
  return { ...score, sources, grading: insight?.grading ?? null };
}

export function sampleBreakdown(personId: string): SentimentBreakdown[] {
  return Object.entries(sampleInsights[personId]?.sources ?? {}).map(([source, [n_pos, n_neu, n_neg]]) => ({
    source,
    n_pos,
    n_neu,
    n_neg,
  }));
}

export function sampleSummary(personId: string): Summary | null {
  const s = sampleInsights[personId]?.summary;
  return s ? { ...s, snapshot_date: "2026-11-09" } : null;
}

export function sampleKeywords(personId: string): Keyword[] {
  return (sampleInsights[personId]?.keywords ?? []).map(([word, n]) => ({ word, n }));
}
