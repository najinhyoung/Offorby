/** 점수 테이블에서 대통령을 가리키는 person_id. 국회의원은 member_code를 그대로 쓴다. */
export const PRESIDENT_ID = "PRESIDENT";

export type Member = {
  member_code: string;
  name: string;
  name_hanja: string | null;
  party: string; // DB에서 NULL이면 lib/data.ts가 "무소속"으로 채운다
  district: string; // 앞뒤 공백 제거됨(lib/data.ts)
  election_type: string; // 지역구 | 비례대표
  reelection: string | null;
  units: string | null;
  committees: string | null;
  tel: string | null;
  email: string | null;
  homepage: string | null;
};

/** 홈 목록(클라이언트 컴포넌트)에 넘기는 최소 필드. 연락처 등은 상세 페이지에서만 읽는다. */
export type MemberListItem = Pick<Member, "member_code" | "name" | "party" | "district" | "election_type">;

// v_latest_scores 1행. person_id = members.member_code | PRESIDENT_ID. 표본 < 10이면 score·grade·grade_label은 null(데이터 부족).
export type Score = {
  person_id: string;
  snapshot_date: string; // YYYY-MM-DD
  score: number | null; // 0~100
  grade: number | null; // 1(S)~10(F). 정렬용 숫자
  grade_label: string | null; // S, AAA, AA, A, B+, B, C+, C, D, F (lib/grade.ts)
  n_samples: number;
  n_eff: number | null;
};

/** 목록 정렬·배지에 필요한 점수 필드만. */
export type ScoreListItem = Pick<Score, "score" | "grade" | "grade_label" | "n_samples">;

/** scores 1행(추이 그래프용). 날짜 오름차순으로 쓴다. 표본 부족인 날은 score·grade·grade_label이 null. */
export type ScorePoint = {
  date: string; // YYYY-MM-DD
  score: number | null;
  grade: number | null;
  grade_label: string | null;
  n_samples: number;
};

/**
 * components.sources[source]. weight는 그 인물에게 실제 적용된 가중치(0~1), 과거 행에는 없을 수 있다.
 * v5부터: prior = 그 출처의 전체 평균 순감성. 본인 글이 없는 출처도 n: 0(net = prior)으로 들어온다.
 */
export type SourceScore = { net: number; n: number; weight: number | null; prior?: number | null };

/** components.grading. 절대(S·AAA·AA) 또는 상대(70점 미만 pool명 중 rank위, 자기보다 높은 사람 비율 top_pct%). */
export type Grading = { mode: "absolute" } | { mode: "relative"; pool: number; rank: number; top_pct: number };

/** 상세 페이지용 점수: Score + components에서 꺼낸 출처별 값과 등급 근거. 목록에는 쓰지 않는다. */
export type ScoreDetail = Score & {
  sources: Record<string, SourceScore>;
  grading: Grading | null; // v3 이전 행·데이터 부족이면 null
  baseline_net?: number | null; // v5: 그날 전체 평균 순감성(= 50점). 과거 행에는 없다
  shrink_to?: string | null; // v5: "population_mean"(글이 적으면 전체 평균 쪽으로 당김). 과거 행에는 없다
};

/** v_keywords_28d 1행(화면에 쓰는 필드만). */
export type Keyword = { word: string; n: number };

/** v_latest_summaries 1행. AI가 새로 쓴 요약(원문 인용 아님). */
export type Summary = {
  snapshot_date: string; // YYYY-MM-DD
  summary: string;
  positive: string[];
  negative: string[];
  n_texts: number;
};

/** sentiment_daily 최근 28일을 source별로 합친 건수. */
export type SentimentBreakdown = { source: string; n_pos: number; n_neu: number; n_neg: number };

export type President = {
  name: string | null; // 공석(권한대행 체제 등)이면 null
  start_date: string | null; // 취임일 YYYY-MM-DD
  verified: boolean; // 대통령실 누리집에서 이름 확인됨
};
