import { readFileSync } from "node:fs";
import path from "node:path";
import postgres, { type Sql } from "postgres";
import type { Alert, Answers, OpenGrades, OpenQuestionId, OpenScore } from "./test-content";

/**
 * Accès à la base PostgreSQL (Supabase en production, PostgreSQL local en développement)
 * via postgres.js. `DATABASE_URL` est la chaîne de connexion fournie par Supabase
 * (de préférence celle du « Transaction pooler », port 6543, adaptée aux hébergeurs serverless).
 */

declare global {
  // Singleton partagé entre les rechargements à chaud du serveur de dev.
  var __preselectSql: Promise<Sql> | undefined;
}

function isLocal(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  } catch {
    return false;
  }
}

async function connect(): Promise<Sql> {
  const url = process.env.DATABASE_URL;
  if (!url || !/^postgres(ql)?:\/\//.test(url)) {
    throw new Error(
      "DATABASE_URL doit être une chaîne de connexion PostgreSQL (postgresql://...), par exemple celle de votre projet Supabase.",
    );
  }
  const sql = postgres(url, {
    // Le pooler Supabase en mode transaction ne supporte pas les requêtes préparées nommées.
    prepare: false,
    ssl: isLocal(url) ? false : "require",
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
    idle_timeout: 20,
    connect_timeout: 15,
  });
  const schema = readFileSync(path.join(process.cwd(), "supabase", "schema.sql"), "utf8");
  await sql.unsafe(schema);
  return sql;
}

export function getDb(): Promise<Sql> {
  if (!globalThis.__preselectSql) {
    globalThis.__preselectSql = connect().catch((err) => {
      globalThis.__preselectSql = undefined;
      throw err;
    });
  }
  return globalThis.__preselectSql;
}

/** Ferme le pool (scripts en ligne de commande). */
export async function closeDb(): Promise<void> {
  const pending = globalThis.__preselectSql;
  globalThis.__preselectSql = undefined;
  if (pending) {
    const sql = await pending.catch(() => null);
    await sql?.end({ timeout: 5 });
  }
}

export type Candidate = {
  id: string;
  token: string;
  /** Email auquel le lien a été envoyé (null pour un lien anonyme). */
  email: string | null;
  /** Lot de génération (ex. « Vague 1 »). */
  batch: string | null;
  /** Nom déclaré par le candidat au démarrage du test. */
  name: string | null;
  /** Numéro déclaré par le candidat au démarrage (normalisé, unique). */
  phone: string | null;
  /** Identifiant de l'appareil qui a ouvert le lien (verrouillage). */
  device_id: string | null;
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

export type Row = Record<string, unknown>;

function str(v: unknown): string {
  return v === null || v === undefined ? "" : String(v);
}
function strOrNull(v: unknown): string | null {
  return v === null || v === undefined || v === "" ? null : String(v);
}
/** Dates : postgres.js renvoie des objets Date pour TIMESTAMPTZ ; l'application manipule des ISO strings. */
function iso(v: unknown): string {
  return v instanceof Date ? v.toISOString() : str(v);
}
function isoOrNull(v: unknown): string | null {
  if (v === null || v === undefined || v === "") return null;
  return v instanceof Date ? v.toISOString() : String(v);
}
/** JSONB : déjà désérialisé par le pilote, mais on accepte aussi une chaîne. */
function json<T>(v: unknown, fallback: T): T {
  if (v === null || v === undefined || v === "") return fallback;
  if (typeof v === "object") return v as T;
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
    email: strOrNull(r.email),
    batch: strOrNull(r.batch),
    name: strOrNull(r.name),
    phone: strOrNull(r.phone),
    device_id: strOrNull(r.device_id),
    created_at: iso(r.created_at),
    started_at: isoOrNull(r.started_at),
    submitted_at: isoOrNull(r.submitted_at),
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
    auto_submitted: Boolean(r.auto_submitted),
    late: Boolean(r.late),
    created_at: iso(r.created_at),
  };
}

export async function findCandidateByToken(token: string): Promise<Candidate | null> {
  const sql = await getDb();
  const rows = await sql<Row[]>`SELECT * FROM candidates WHERE token = ${token}`;
  return rows[0] ? rowToCandidate(rows[0]) : null;
}

export async function findCandidateById(id: string): Promise<Candidate | null> {
  const sql = await getDb();
  const rows = await sql<Row[]>`SELECT * FROM candidates WHERE id = ${id}`;
  return rows[0] ? rowToCandidate(rows[0]) : null;
}

export async function findSubmissionByCandidate(candidateId: string): Promise<Submission | null> {
  const sql = await getDb();
  const rows = await sql<Row[]>`SELECT * FROM submissions WHERE candidate_id = ${candidateId}`;
  return rows[0] ? rowToSubmission(rows[0]) : null;
}

export async function listCandidates(batch?: string): Promise<Candidate[]> {
  const sql = await getDb();
  const rows = batch
    ? await sql<Row[]>`SELECT * FROM candidates WHERE batch = ${batch} ORDER BY created_at DESC`
    : await sql<Row[]>`SELECT * FROM candidates ORDER BY created_at DESC`;
  return rows.map(rowToCandidate);
}

export async function listBatches(): Promise<{ batch: string; count: number }[]> {
  const sql = await getDb();
  const rows = await sql<Row[]>`
    SELECT batch, COUNT(*) AS n FROM candidates
    WHERE batch IS NOT NULL GROUP BY batch ORDER BY MAX(created_at) DESC`;
  return rows.map((r) => ({ batch: str(r.batch), count: Number(r.n ?? 0) }));
}

export async function listCandidatesWithSubmissions(): Promise<
  { candidate: Candidate; submission: Submission | null }[]
> {
  const sql = await getDb();
  const rows = await sql<Row[]>`
    SELECT c.*, s.id AS s_id, s.answers, s.mcq_score, s.alerts, s.ai_status, s.ai_error, s.ai_grades,
           s.manual_grades, s.tab_switches, s.duration_sec, s.auto_submitted, s.late, s.created_at AS s_created_at
    FROM candidates c LEFT JOIN submissions s ON s.candidate_id = c.id
    ORDER BY c.created_at DESC`;
  return rows.map((r) => {
    const candidate = rowToCandidate(r);
    const submission = r.s_id
      ? rowToSubmission({ ...r, id: r.s_id, candidate_id: candidate.id, created_at: r.s_created_at })
      : null;
    return { candidate, submission };
  });
}
