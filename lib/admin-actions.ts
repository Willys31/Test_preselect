"use server";

import { randomBytes, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { checkPassword, clearAdminCookie, requireAdmin, setAdminCookie } from "./auth";
import { findCandidateById, findSubmissionByCandidate, getDb, type Candidate } from "./db";
import { gradeSubmission } from "./grader";
import { normalizePhone } from "./phone";
import { OPEN_IDS, type OpenQuestionId, type OpenScore } from "./test-content";

export type FormState = { ok: boolean; message?: string; created?: Candidate[] } | null;

export async function login(_prev: FormState, formData: FormData): Promise<FormState> {
  const password = String(formData.get("password") ?? "");
  if (!checkPassword(password)) {
    return { ok: false, message: "Mot de passe incorrect." };
  }
  await setAdminCookie();
  redirect("/admin");
}

export async function logout(): Promise<void> {
  await clearAdminCookie();
  redirect("/admin/login");
}

function newToken(): string {
  return randomBytes(12).toString("base64url");
}

async function insertCandidate(name: string, phoneRaw: string): Promise<{ candidate?: Candidate; error?: string }> {
  const cleanName = name.trim().replace(/\s+/g, " ");
  if (cleanName.length < 2) return { error: `Nom invalide : « ${name} »` };
  const phone = normalizePhone(phoneRaw);
  if (!phone) return { error: `Numéro invalide : « ${phoneRaw} »` };

  const db = await getDb();
  const existing = await db.execute({ sql: "SELECT name FROM candidates WHERE phone = ?", args: [phone] });
  if (existing.rows[0]) {
    return { error: `Le numéro ${phone} est déjà enregistré (${String(existing.rows[0].name)}). Une seule tentative par numéro.` };
  }
  const candidate: Candidate = {
    id: randomUUID(),
    token: newToken(),
    name: cleanName,
    phone,
    created_at: new Date().toISOString(),
    started_at: null,
    submitted_at: null,
  };
  await db.execute({
    sql: "INSERT INTO candidates (id, token, name, phone, created_at) VALUES (?, ?, ?, ?, ?)",
    args: [candidate.id, candidate.token, candidate.name, candidate.phone, candidate.created_at],
  });
  return { candidate };
}

export async function createCandidate(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const res = await insertCandidate(String(formData.get("name") ?? ""), String(formData.get("phone") ?? ""));
  if (res.error) return { ok: false, message: res.error };
  revalidatePath("/admin");
  return { ok: true, message: "Candidat ajouté.", created: res.candidate ? [res.candidate] : [] };
}

/** Import en masse : une ligne par candidat, « Nom ; Téléphone » (séparateur ; , ou tabulation). */
export async function importCandidates(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const raw = String(formData.get("lines") ?? "");
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { ok: false, message: "Aucune ligne à importer." };

  const created: Candidate[] = [];
  const errors: string[] = [];
  for (const line of lines) {
    const parts = line.split(/[;,\t]/).map((p) => p.trim());
    if (parts.length < 2) {
      errors.push(`Ligne ignorée (format attendu « Nom ; Téléphone ») : ${line}`);
      continue;
    }
    const phone = parts[parts.length - 1];
    const name = parts.slice(0, -1).join(" ");
    const res = await insertCandidate(name, phone);
    if (res.candidate) created.push(res.candidate);
    else if (res.error) errors.push(res.error);
  }
  revalidatePath("/admin");
  const summary = `${created.length} candidat(s) ajouté(s)` + (errors.length ? `, ${errors.length} erreur(s) : ${errors.join(" | ")}` : ".");
  return { ok: created.length > 0, message: summary, created };
}

export async function deleteCandidate(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const db = await getDb();
  await db.batch(
    [
      { sql: "DELETE FROM submissions WHERE candidate_id = ?", args: [id] },
      { sql: "DELETE FROM candidates WHERE id = ?", args: [id] },
    ],
    "write",
  );
  revalidatePath("/admin");
  redirect("/admin");
}

/** Autorise une nouvelle tentative : efface la soumission et remet le chrono à zéro. */
export async function resetCandidate(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const db = await getDb();
  await db.batch(
    [
      { sql: "DELETE FROM submissions WHERE candidate_id = ?", args: [id] },
      { sql: "UPDATE candidates SET started_at = NULL, submitted_at = NULL WHERE id = ?", args: [id] },
    ],
    "write",
  );
  revalidatePath("/admin");
  revalidatePath(`/admin/candidats/${id}`);
}

export async function regradeWithAi(formData: FormData): Promise<void> {
  await requireAdmin();
  const candidateId = String(formData.get("candidateId") ?? "");
  const sub = await findSubmissionByCandidate(candidateId);
  if (sub) await gradeSubmission(sub.id);
  revalidatePath("/admin");
  revalidatePath(`/admin/candidats/${candidateId}`);
}

const ScoreSchema = z.enum(["", "0", "0.5", "1"]);

export async function saveManualGrades(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const candidateId = String(formData.get("candidateId") ?? "");
  const candidate = await findCandidateById(candidateId);
  const sub = candidate ? await findSubmissionByCandidate(candidate.id) : null;
  if (!sub) return { ok: false, message: "Soumission introuvable." };

  const manual: Partial<Record<OpenQuestionId, { score: OpenScore; note?: string }>> = {};
  for (const id of OPEN_IDS) {
    const parsed = ScoreSchema.safeParse(String(formData.get(`score_${id}`) ?? ""));
    if (!parsed.success) return { ok: false, message: `Note invalide pour ${id.toUpperCase()}.` };
    if (parsed.data === "") continue;
    const note = String(formData.get(`note_${id}`) ?? "").trim();
    manual[id] = { score: Number(parsed.data) as OpenScore, note: note || undefined };
  }

  const db = await getDb();
  await db.execute({
    sql: "UPDATE submissions SET manual_grades = ? WHERE id = ?",
    args: [Object.keys(manual).length ? JSON.stringify(manual) : null, sub.id],
  });
  revalidatePath("/admin");
  revalidatePath(`/admin/candidats/${candidateId}`);
  return { ok: true, message: "Notes enregistrées." };
}
