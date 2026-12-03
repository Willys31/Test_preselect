import { createClient, type Client, type InValue } from "@libsql/client";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Alert, Answers, OpenGrades, OpenQuestionId, OpenScore } from "./test-content";

declare global {
  // Singleton partagé entre les rechargements à chaud du serveur de dev.
  var __preselectDb: Promise<Client> | undefined;
}

async function connect(): Promise<Client> {
  const url = process.env.DATABASE_URL ?? "file:data/preselect.db";
  if (url.startsWith("file:")) {
    const file = url.slice("file:".length);
    mkdirSync(path.dirname(path.resolve(process.cwd(), file)), { recursive: true });
  }
  const client = createClient({ url, authToken: process.env.DATABASE_AUTH_TOKEN });
  await client.executeMultiple(`
    CREATE TABLE IF NOT EXISTS candidates (
      id TEXT PRIMARY KEY,
      token TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      phone TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      started_at TEXT,
      submitted_at TEXT
    );
    CREATE TABLE IF NOT EXISTS submissions (
      id TEXT PRIMARY KEY,
      candidate_id TEXT NOT NULL UNIQUE REFERENCES candidates(id) ON DELETE CASCADE,
      answers TEXT NOT NULL,
      mcq_score REAL NOT NULL,
      alerts TEXT NOT NULL,
      ai_status TEXT NOT NULL DEFAULT 'pending',
      ai_error TEXT,
      ai_grades TEXT,
      manual_grades TEXT,
      tab_switches INTEGER NOT NULL DEFAULT 0,
      duration_sec INTEGER NOT NULL,
      auto_submitted INTEGER NOT NULL DEFAULT 0,
      late INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_candidates_created ON candidates(created_at);
  `);
  return client;
}

export function getDb(): Promise<Client> {
  if (!globalThis.__preselectDb) {
    globalThis.__preselectDb = connect().catch((err) => {
      globalThis.__preselectDb = undefined;
      throw err;
    });
  }
  return globalThis.__preselectDb;
}

export type Candidate = {
  id: string;
  token: string;
  name: string;
  phone: string;
  created_at: string;
  started_at: string | null;
  submitted_at: string | null;
};

export type AiStatus = "pending" | "running" | "done" | "error" | "skipped";

export type Submission = {
  id: string;
  candidate_id: string;
  answers: Answers;
  mcq_score: number;
  alerts: Alert[];
  ai_status: AiStatus;
  ai_error: string | null;
  ai_grades: OpenGrades | null;
  manual_grades: Partial<Record<OpenQuestionId, { score: OpenScore; note?: string }>> | null;
  tab_switches: number;
  duration_sec: number;
  auto_submitted: boolean;
  late: boolean;
  created_at: string;
};

type Row = Record<string, InValue>;

function str(v: InValue): string {
  return v === null || v === undefined ? "" : String(v);
}
function strOrNull(v: InValue): string | null {
  return v === null || v === undefined ? null : String(v);
}
function json<T>(v: InValue, fallback: T): T {
  if (v === null || v === undefined || v === "") return fallback;
  try {
    return JSON.parse(String(v)) as T;
  } catch {
    return fallback;
  }
}

export function rowToCandidate(r: Row): Candidate {
  return {
    id: str(r.id),
    token: str(r.token),
    name: str(r.name),
    phone: str(r.phone),
    created_at: str(r.created_at),
    started_at: strOrNull(r.started_at),
    submitted_at: strOrNull(r.submitted_at),
  };
}

export function rowToSubmission(r: Row): Submission {
  return {
    id: str(r.id),
    candidate_id: str(r.candidate_id),
    answers: json<Answers>(r.answers, {}),
    mcq_score: Number(r.mcq_score ?? 0),
    alerts: json<Alert[]>(r.alerts, []),
    ai_status: str(r.ai_status) as AiStatus,
    ai_error: strOrNull(r.ai_error),
    ai_grades: json<OpenGrades | null>(r.ai_grades, null),
    manual_grades: json<Submission["manual_grades"]>(r.manual_grades, null),
    tab_switches: Number(r.tab_switches ?? 0),
    duration_sec: Number(r.duration_sec ?? 0),
    auto_submitted: Number(r.auto_submitted ?? 0) === 1,
    late: Number(r.late ?? 0) === 1,
    created_at: str(r.created_at),
  };
}

export async function findCandidateByToken(token: string): Promise<Candidate | null> {
  const db = await getDb();
  const res = await db.execute({ sql: "SELECT * FROM candidates WHERE token = ?", args: [token] });
  return res.rows[0] ? rowToCandidate(res.rows[0] as Row) : null;
}

export async function findCandidateById(id: string): Promise<Candidate | null> {
  const db = await getDb();
  const res = await db.execute({ sql: "SELECT * FROM candidates WHERE id = ?", args: [id] });
  return res.rows[0] ? rowToCandidate(res.rows[0] as Row) : null;
}

export async function findSubmissionByCandidate(candidateId: string): Promise<Submission | null> {
  const db = await getDb();
  const res = await db.execute({
    sql: "SELECT * FROM submissions WHERE candidate_id = ?",
    args: [candidateId],
  });
  return res.rows[0] ? rowToSubmission(res.rows[0] as Row) : null;
}

export async function listCandidatesWithSubmissions(): Promise<
  { candidate: Candidate; submission: Submission | null }[]
> {
  const db = await getDb();
  const res = await db.execute(
    `SELECT c.*, s.id AS s_id, s.answers, s.mcq_score, s.alerts, s.ai_status, s.ai_error, s.ai_grades,
            s.manual_grades, s.tab_switches, s.duration_sec, s.auto_submitted, s.late, s.created_at AS s_created_at
     FROM candidates c LEFT JOIN submissions s ON s.candidate_id = c.id
     ORDER BY c.created_at DESC`,
  );
  return res.rows.map((raw) => {
    const r = raw as Row;
    const candidate = rowToCandidate(r);
    const submission = r.s_id
      ? rowToSubmission({ ...r, id: r.s_id, candidate_id: candidate.id, created_at: r.s_created_at })
      : null;
    return { candidate, submission };
  });
}
