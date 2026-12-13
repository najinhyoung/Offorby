import "server-only";
import { BigQuery } from "@google-cloud/bigquery";
import type {
  Grading,
  Keyword,
  Member,
  President,
  Score,
  ScoreDetail,
  ScorePoint,
  SentimentBreakdown,
  Summary,
} from "./types";
import { gradeLabelOf } from "./grade";
import {
  sampleBreakdown,
  sampleKeywords,
  sampleMembers,
  samplePresident,
  sampleScoreDetail,
  sampleScoreHistory,
  sampleScores,
  sampleSummary,
} from "./sample";

// GCP_PROJECT / GCP_SA_KEY(서비스계정 JSON 문자열)가 없으면 로컬 개발용 가짜 데이터를 쓴다.
const project = process.env.GCP_PROJECT;
const dataset = process.env.BQ_DATASET ?? "offorby";

export const usingSampleData = !project;

const table = (name: string) => `\`${project}.${dataset}.${name}\``;
const MEMBERS_SELECT = `SELECT * EXCEPT (valid_from) FROM ${table("v_current_members")}`;
const SCORES_SELECT = `SELECT person_id, snapshot_date, score, grade, grade_label, n_samples, n_eff FROM ${table("v_latest_scores")}`;

let client: BigQuery | null = null;
function bq(): BigQuery {
  if (!client) {
    const key = process.env.GCP_SA_KEY;
    client = new BigQuery({ projectId: project, ...(key ? { credentials: JSON.parse(key) } : {}) });
  }
  return client;
}

async function query<T>(sql: string, params: Record<string, unknown> = {}): Promise<T[]> {
  const [rows] = await bq().query({ query: sql, params, location: "asia-northeast3" });
  return rows as T[];
}

/** BigQuery DATE는 {value: "YYYY-MM-DD"} 객체로 온다 → 문자열(없으면 null). */
type BqDate = { value: string } | string | null | undefined;
function dateString(d: BqDate): string | null {
  if (d == null) return null;
  return typeof d === "object" ? d.value : d;
}

/** 조회 결과(또는 샘플) 1행을 화면용 Member로 정규화: party NULL → "무소속", district 앞뒤 공백 제거. */
type MemberRow = Omit<Member, "party" | "district"> & { party: string | null; district: string | null };
function normalizeMember(r: MemberRow): Member {
  return { ...r, party: r.party?.trim() || "무소속", district: (r.district ?? "").trim() };
}

// 아래 세 함수는 BigQuery 오류 시 throw한다(app/error.tsx가 받는다).
export async function getMembers(): Promise<Member[]> {
  const rows: MemberRow[] = usingSampleData ? sampleMembers : await query<MemberRow>(`${MEMBERS_SELECT} ORDER BY name`);
  return rows.map(normalizeMember);
}

export async function getMember(code: string): Promise<Member | null> {
  const row: MemberRow | undefined = usingSampleData
    ? sampleMembers.find((m) => m.member_code === code)
    : (await query<MemberRow>(`${MEMBERS_SELECT} WHERE member_code = @code`, { code }))[0];
  return row ? normalizeMember(row) : null;
}

export async function getPresident(): Promise<President | null> {
  if (usingSampleData) return samplePresident;
  const rows = await query<Omit<President, "start_date"> & { start_date: BqDate }>(
    `SELECT name, start_date, verified FROM ${table("v_current_president")} LIMIT 1`,
  );
  const r = rows[0];
  if (!r) return null;
  return { name: r.name, start_date: dateString(r.start_date), verified: Boolean(r.verified) };
}

// 평판등급(준비 중). 뷰가 없거나 조회에 실패하면 점수 없이 렌더한다(화면은 "데이터 부족"으로 표시).
type ScoreRow = Omit<Score, "snapshot_date"> & { snapshot_date: BqDate };

function normalizeScore(r: ScoreRow): Score {
  const grade = r.grade == null ? null : Number(r.grade);
  return {
    person_id: r.person_id,
    snapshot_date: dateString(r.snapshot_date) ?? "",
    score: r.score == null ? null : Number(r.score),
    grade,
    // backfill 전 행은 grade_label이 NULL — grade 숫자로 채운다
    grade_label: r.grade_label ?? gradeLabelOf(grade),
    n_samples: Number(r.n_samples),
    n_eff: r.n_eff == null ? null : Number(r.n_eff),
  };
}

/** 부가 정보(점수·인사이트) 조회: 실패해도 페이지를 깨뜨리지 않도록 경고만 남기고 빈 배열을 돌려준다. */
async function queryOrEmpty<T>(what: string, sql: string, params: Record<string, unknown> = {}): Promise<T[]> {
  try {
    return await query<T>(sql, params);
  } catch (e) {
    console.warn(`${what} 조회 실패(테이블·뷰 미생성 또는 권한). 이 정보 없이 렌더합니다.`, e);
    return [];
  }
}

/** person_id → 최신 점수(전원). 실패 시 빈 Map. 목록용이라 components는 읽지 않는다. */
export async function getLatestScores(): Promise<Map<string, Score>> {
  const rows: Score[] = usingSampleData
    ? sampleScores
    : (await queryOrEmpty<ScoreRow>("v_latest_scores", SCORES_SELECT)).map(normalizeScore);
  return new Map(rows.map((s) => [s.person_id, s]));
}

/** BigQuery JSON 컬럼은 설정에 따라 문자열로도 객체로도 온다 → 객체(아니면 null). */
function jsonObject(v: unknown): Record<string, unknown> | null {
  let parsed = v;
  if (typeof v === "string") {
    try {
      parsed = JSON.parse(v);
    } catch {
      return null;
    }
  }
  return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
}

function finite(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function stringList(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((s): s is string => typeof s === "string").map((s) => s.trim()).filter(Boolean);
}

/** scores.components → 출처별 값과 등급 근거. 모양이 다르면(과거 행 등) 있는 것만 꺼낸다. */
function parseComponents(raw: unknown): Pick<ScoreDetail, "sources" | "grading" | "baseline_net" | "shrink_to"> {
  const c = jsonObject(raw);
  const sources: ScoreDetail["sources"] = {};
  for (const [source, v] of Object.entries(jsonObject(c?.sources) ?? {})) {
    const s = jsonObject(v);
    const net = finite(s?.net);
    const n = finite(s?.n);
    if (net === null || n === null) continue;
    sources[source] = { net, n, weight: finite(s?.weight), prior: finite(s?.prior) };
  }

  const g = jsonObject(c?.grading);
  let grading: Grading | null = null;
  if (g?.mode === "absolute") {
    grading = { mode: "absolute" };
  } else if (g?.mode === "relative") {
    const pool = finite(g.pool);
    const rank = finite(g.rank);
    const top_pct = finite(g.top_pct);
    if (pool !== null && rank !== null && top_pct !== null) grading = { mode: "relative", pool, rank, top_pct };
  }
  return {
    sources,
    grading,
    baseline_net: finite(c?.baseline_net),
    shrink_to: typeof c?.shrink_to === "string" ? c.shrink_to : null,
  };
}

/**
 * 최근 days일의 점수 추이(날짜 오름차순). 계산 방식이 바뀐 적이 있어 그 인물의 가장 최근 행과 같은
 * method_version인 행만 쓴다. 없거나 조회에 실패하면 빈 배열.
 */
export async function getScoreHistory(personId: string, days = 30): Promise<ScorePoint[]> {
  const span = Math.min(365, Math.max(1, Math.trunc(days) || 30));
  if (usingSampleData) return sampleScoreHistory(personId, span);
  const rows = await queryOrEmpty<{
    snapshot_date: BqDate;
    score: unknown;
    grade: unknown;
    grade_label: string | null;
    n_samples: unknown;
  }>(
    "scores(추이)",
    `SELECT snapshot_date, score, grade, grade_label, n_samples
     FROM ${table("scores")}
     WHERE person_id = @id
       AND snapshot_date >= DATE_SUB(CURRENT_DATE('Asia/Seoul'), INTERVAL @back DAY)
       AND method_version = (
         SELECT method_version FROM ${table("scores")} WHERE person_id = @id ORDER BY snapshot_date DESC LIMIT 1
       )
     ORDER BY snapshot_date`,
    { id: personId, back: span - 1 },
  );
  const points: ScorePoint[] = [];
  for (const r of rows) {
    const date = dateString(r.snapshot_date);
    if (!date) continue;
    const grade = finite(r.grade);
    points.push({
      date,
      score: finite(r.score),
      grade,
      grade_label: r.grade_label ?? gradeLabelOf(grade),
      n_samples: finite(r.n_samples) ?? 0,
    });
  }
  return points;
}

/** 한 사람의 최신 점수 + 산정 근거(상세 페이지용). 없거나 조회에 실패하면 null. */
export async function getScoreDetail(personId: string): Promise<ScoreDetail | null> {
  if (usingSampleData) return sampleScoreDetail(personId);
  const rows = await queryOrEmpty<ScoreRow & { components: unknown }>(
    "v_latest_scores(상세)",
    `SELECT person_id, snapshot_date, score, grade, grade_label, n_samples, n_eff, components
     FROM ${table("v_latest_scores")} WHERE person_id = @id LIMIT 1`,
    { id: personId },
  );
  const r = rows[0];
  return r ? { ...normalizeScore(r), ...parseComponents(r.components) } : null;
}

/** 최근 28일 함께 언급된 단어(n 내림차순, 최대 60개). 없거나 실패하면 빈 배열. */
export async function getKeywords(personId: string): Promise<Keyword[]> {
  if (usingSampleData) return sampleKeywords(personId);
  const rows = await queryOrEmpty<{ word: string | null; n: unknown }>(
    "v_keywords_28d",
    `SELECT word, n FROM ${table("v_keywords_28d")} WHERE person_id = @id ORDER BY n DESC, word`,
    { id: personId },
  );
  return rows
    .map((r) => ({ word: (r.word ?? "").trim(), n: finite(r.n) ?? 0 }))
    .filter((k) => k.word && k.n > 0)
    .sort((a, b) => b.n - a.n);
}

/** 최신 AI 요약 1건. 없거나 실패하면 null. */
export async function getSummary(personId: string): Promise<Summary | null> {
  if (usingSampleData) return sampleSummary(personId);
  const rows = await queryOrEmpty<{ snapshot_date: BqDate; summary: string | null; points: unknown; n_texts: unknown }>(
    "v_latest_summaries",
    `SELECT snapshot_date, summary, points, n_texts FROM ${table("v_latest_summaries")} WHERE person_id = @id LIMIT 1`,
    { id: personId },
  );
  const r = rows[0];
  const summary = r?.summary?.trim();
  if (!r || !summary) return null;
  const points = jsonObject(r.points);
  return {
    snapshot_date: dateString(r.snapshot_date) ?? "",
    summary,
    positive: stringList(points?.positive),
    negative: stringList(points?.negative),
    n_texts: finite(r.n_texts) ?? 0,
  };
}

/** 최근 28일 출처별 긍정·중립·부정 건수(판정된 글이 있는 출처만). 없거나 실패하면 빈 배열. */
export async function getSentimentBreakdown(personId: string): Promise<SentimentBreakdown[]> {
  if (usingSampleData) return sampleBreakdown(personId);
  const rows = await queryOrEmpty<{ source: string; n_pos: unknown; n_neu: unknown; n_neg: unknown }>(
    "sentiment_daily",
    `SELECT source, SUM(IFNULL(n_pos, 0)) AS n_pos, SUM(IFNULL(n_neu, 0)) AS n_neu, SUM(IFNULL(n_neg, 0)) AS n_neg
     FROM ${table("sentiment_daily")}
     WHERE person_id = @id AND snapshot_date >= DATE_SUB(CURRENT_DATE('Asia/Seoul'), INTERVAL 27 DAY)
     GROUP BY source`,
    { id: personId },
  );
  return rows
    .map((r) => ({ source: r.source, n_pos: finite(r.n_pos) ?? 0, n_neu: finite(r.n_neu) ?? 0, n_neg: finite(r.n_neg) ?? 0 }))
    .filter((r) => r.n_pos + r.n_neu + r.n_neg > 0);
}
