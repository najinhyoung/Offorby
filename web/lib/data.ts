import "server-only";
import { BigQuery } from "@google-cloud/bigquery";
import type { Member, President, Score } from "./types";
import { gradeLabelOf } from "./grade";
import { sampleMembers, samplePresident, sampleScores } from "./sample";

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

async function queryScores(where = "", params: Record<string, unknown> = {}): Promise<Score[]> {
  try {
    const rows = await query<ScoreRow>(`${SCORES_SELECT} ${where}`, params);
    return rows.map(normalizeScore);
  } catch (e) {
    console.warn("v_latest_scores 조회 실패(뷰 미생성 또는 권한). 점수 없이 렌더합니다.", e);
    return [];
  }
}

/** person_id → 최신 점수(전원). 실패 시 빈 Map. */
export async function getLatestScores(): Promise<Map<string, Score>> {
  const rows: Score[] = usingSampleData ? sampleScores : await queryScores();
  return new Map(rows.map((s) => [s.person_id, s]));
}

/** 한 사람의 최신 점수. 없거나 조회에 실패하면 null. */
export async function getScore(personId: string): Promise<Score | null> {
  if (usingSampleData) return sampleScores.find((s) => s.person_id === personId) ?? null;
  const rows = await queryScores("WHERE person_id = @id", { id: personId });
  return rows[0] ?? null;
}
