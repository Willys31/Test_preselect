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
      email TEXT,
      batch TEXT,
      name TEXT,
      phone TEXT UNIQUE,
      device_id TEXT,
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
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT
    );
    CREATE TABLE IF NOT EXISTS convocations (
      candidate_id TEXT PRIMARY KEY REFERENCES candidates(id) ON DELETE CASCADE,
      groupe INTEGER NOT NULL,
      date TEXT NOT NULL,
      jour TEXT NOT NULL,
      debut TEXT NOT NULL,
      fin TEXT NOT NULL,
      rang INTEGER NOT NULL,
      note REAL NOT NULL,
      planned_at TEXT NOT NULL,
      sent_at TEXT,
      sent_to TEXT,
      send_error TEXT,
      rsvp TEXT,
      rsvp_at TEXT,
      sent_groupe INTEGER,
      maj_at TEXT,
      attente INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_candidates_created ON candidates(created_at);
    CREATE INDEX IF NOT EXISTS idx_candidates_email ON candidates(email);
  `);
  await migrate(client);
  return client;
}

/** Ajoute les colonnes apparues après la création initiale des tables. */
async function migrate(client: Client): Promise<void> {
  const info = await client.execute("PRAGMA table_info(candidates)");
  const cols = new Set(info.rows.map((r) => String((r as Row).name)));
  if (!cols.has("invite_name")) await client.execute("ALTER TABLE candidates ADD COLUMN invite_name TEXT");
  if (!cols.has("invited_at")) await client.execute("ALTER TABLE candidates ADD COLUMN invited_at TEXT");
  if (!cols.has("thanked_at")) await client.execute("ALTER TABLE candidates ADD COLUMN thanked_at TEXT");
  if (!cols.has("invite_phone")) await client.execute("ALTER TABLE candidates ADD COLUMN invite_phone TEXT");
  const conv = await client.execute("PRAGMA table_info(convocations)");
  const convCols = new Set(conv.rows.map((r) => String((r as Row).name)));
  if (!convCols.has("rsvp")) await client.execute("ALTER TABLE convocations ADD COLUMN rsvp TEXT");
  if (!convCols.has("rsvp_at")) await client.execute("ALTER TABLE convocations ADD COLUMN rsvp_at TEXT");
  if (!convCols.has("sent_groupe")) {
    await client.execute("ALTER TABLE convocations ADD COLUMN sent_groupe INTEGER");
    // Convocations déjà parties : le créneau communiqué est celui du planning actuel.
    await client.execute("UPDATE convocations SET sent_groupe = groupe WHERE sent_at IS NOT NULL AND sent_groupe IS NULL");
  }
  if (!convCols.has("maj_at")) await client.execute("ALTER TABLE convocations ADD COLUMN maj_at TEXT");
  if (!convCols.has("attente")) await client.execute("ALTER TABLE convocations ADD COLUMN attente INTEGER NOT NULL DEFAULT 0");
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

/** Ferme la connexion (scripts en ligne de commande, surtout avec Turso). */
export async function closeDb(): Promise<void> {
  const pending = globalThis.__preselectDb;
  globalThis.__preselectDb = undefined;
  if (!pending) return;
  const client = await pending.catch(() => null);
  client?.close();
}

export type Candidate = {
  id: string;
  token: string;
  /** Email auquel le lien a été envoyé (null pour un lien anonyme). */
  email: string | null;
  /** Nom du destinataire tel qu'il figure dans le fichier d'invitation (null si inconnu). */
  invite_name: string | null;
  /** Téléphone du destinataire tel qu'il figure dans le fichier d'invitation. */
  invite_phone: string | null;
  /** Date d'envoi de l'email d'invitation (null tant qu'il n'a pas été envoyé). */
  invited_at: string | null;
  /** Date d'envoi de la réponse négative (liste d'attente / non retenu), null sinon. */
  thanked_at: string | null;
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

/** Place d'un candidat dans le planning des entretiens, et suivi de l'envoi de sa convocation. */
export type ConvocationRow = {
  candidate_id: string;
  /** Numéro du groupe (1 = meilleures notes). */
  groupe: number;
  /** « 2026-12-08 » */
  date: string;
  /** « mardi 8 décembre 2026 » */
  jour: string;
  /** « 08:30 » */
  debut: string;
  /** « 10:00 » */
  fin: string;
  /** Position dans le groupe (1 à 20). */
  rang: number;
  /** Note /10 au moment de la planification. */
  note: number;
  planned_at: string;
  /** Date d'envoi de la convocation (null tant qu'elle n'est pas partie). */
  sent_at: string | null;
  /** Adresse à laquelle la convocation a été envoyée. */
  sent_to: string | null;
  /** Dernière erreur d'envoi (null si aucun échec ou après un envoi réussi). */
  send_error: string | null;
  /** Réponse du candidat depuis l'email : « oui » (présent), « non » (absent), null sans réponse. */
  rsvp: Rsvp | null;
  rsvp_at: string | null;
  /** Groupe (créneau) indiqué dans le dernier email reçu ; différent de `groupe` après une réorganisation. */
  sent_groupe: number | null;
  /** Date du dernier email « nouveau créneau » (null si le candidat n'a reçu que sa convocation initiale). */
  maj_at: string | null;
  /**
   * Session de rattrapage : vrai tant que le candidat n'a pas de créneau attribué. Les créneaux
   * sont donnés dans l'ordre des confirmations ; `groupe` est alors provisoire (premier créneau du jour).
   */
  attente: boolean;
};

export type Rsvp = "oui" | "non";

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

export type Row = Record<string, InValue>;

function str(v: InValue): string {
  return v === null || v === undefined ? "" : String(v);
}
function strOrNull(v: InValue): string | null {
  return v === null || v === undefined || v === "" ? null : String(v);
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
    email: strOrNull(r.email),
    invite_name: strOrNull(r.invite_name),
    invite_phone: strOrNull(r.invite_phone),
    invited_at: strOrNull(r.invited_at),
    thanked_at: strOrNull(r.thanked_at),
    batch: strOrNull(r.batch),
    name: strOrNull(r.name),
    phone: strOrNull(r.phone),
    device_id: strOrNull(r.device_id),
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

export function rowToConvocation(r: Row): ConvocationRow {
  return {
    candidate_id: str(r.candidate_id),
    groupe: Number(r.groupe ?? 0),
    date: str(r.date),
    jour: str(r.jour),
    debut: str(r.debut),
    fin: str(r.fin),
    rang: Number(r.rang ?? 0),
    note: Number(r.note ?? 0),
    planned_at: str(r.planned_at),
    sent_at: strOrNull(r.sent_at),
    sent_to: strOrNull(r.sent_to),
    send_error: strOrNull(r.send_error),
    rsvp: r.rsvp === "oui" || r.rsvp === "non" ? r.rsvp : null,
    rsvp_at: strOrNull(r.rsvp_at),
    sent_groupe: r.sent_groupe === null || r.sent_groupe === undefined ? null : Number(r.sent_groupe),
    maj_at: strOrNull(r.maj_at),
    attente: Number(r.attente ?? 0) === 1,
  };
}

export async function markInvited(id: string, at: string): Promise<void> {
  const db = await getDb();
  await db.execute({ sql: "UPDATE candidates SET invited_at = ? WHERE id = ?", args: [at, id] });
}

/** Réglages globaux (ex. date limite du test), stockés en clé/valeur. */
export async function getSetting(key: string): Promise<string | null> {
  const db = await getDb();
  const res = await db.execute({ sql: "SELECT value FROM settings WHERE key = ?", args: [key] });
  return res.rows[0] ? strOrNull((res.rows[0] as Row).value) : null;
}

export async function setSetting(key: string, value: string | null): Promise<void> {
  const db = await getDb();
  if (value === null) {
    await db.execute({ sql: "DELETE FROM settings WHERE key = ?", args: [key] });
    return;
  }
  await db.execute({
    sql: "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    args: [key, value],
  });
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

export async function listCandidates(batch?: string): Promise<Candidate[]> {
  const db = await getDb();
  const res = batch
    ? await db.execute({ sql: "SELECT * FROM candidates WHERE batch = ? ORDER BY created_at DESC", args: [batch] })
    : await db.execute("SELECT * FROM candidates ORDER BY created_at DESC");
  return res.rows.map((r) => rowToCandidate(r as Row));
}

export async function listBatches(): Promise<{ batch: string; count: number }[]> {
  const db = await getDb();
  const res = await db.execute(
    "SELECT batch, COUNT(*) AS n FROM candidates WHERE batch IS NOT NULL GROUP BY batch ORDER BY MAX(created_at) DESC",
  );
  return res.rows.map((r) => ({ batch: str((r as Row).batch), count: Number((r as Row).n ?? 0) }));
}

/** Toutes les copies rendues (sans les candidats), pour les comptages globaux. */
export async function listSubmissions(): Promise<Submission[]> {
  const db = await getDb();
  const res = await db.execute("SELECT * FROM submissions");
  return res.rows.map((r) => rowToSubmission(r as Row));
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
