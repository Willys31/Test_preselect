"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { checkPassword, clearAdminCookie, requireAdmin, setAdminCookie } from "./auth";
import { findCandidateById, findSubmissionByCandidate, getDb, type Candidate } from "./db";
import { localInputToIso, saveClosesAt } from "./deadline";
import { gradeSubmission } from "./grader";
import { generateLinks, parseEmails } from "./links";
import { saveQuota } from "./quota";
import { OPEN_IDS, type OpenQuestionId, type OpenScore } from "./test-content";

export type FormState = {
  ok: boolean;
  message?: string;
  created?: Candidate[];
  existing?: Candidate[];
  batch?: string | null;
} | null;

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

/**
 * Génère des liens uniques depuis l'espace correcteur : soit un lien par email
 * collé, soit un nombre de liens anonymes.
 */
export async function createLinks(_prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const mode = String(formData.get("mode") ?? "emails");
  const batch = String(formData.get("batch") ?? "").trim() || null;

  if (mode === "count") {
    const count = Number(formData.get("count") ?? 0);
    if (!Number.isInteger(count) || count < 1 || count > 5000) {
      return { ok: false, message: "Indiquez un nombre de liens entre 1 et 5000." };
    }
    const res = await generateLinks({ count, batch });
    revalidatePath("/admin");
    return { ok: true, message: `${res.created.length} lien(s) anonyme(s) généré(s).`, created: res.created, batch };
  }

  const { emails, ignored } = parseEmails(String(formData.get("emails") ?? ""));
  if (emails.length === 0) {
    return { ok: false, message: "Aucun email valide trouvé. Collez un email par ligne (ou une colonne de votre outil de mailing)." };
  }
  const res = await generateLinks({ emails, batch });
  revalidatePath("/admin");
  const parts = [`${res.created.length} lien(s) créé(s)`];
  if (res.existing.length) parts.push(`${res.existing.length} email(s) avaient déjà un lien (réutilisé)`);
  if (ignored.length) parts.push(`${ignored.length} ligne(s) sans email ignorée(s)`);
  return { ok: true, message: parts.join(" · ") + ".", created: res.created, existing: res.existing, batch };
}

/** Enregistre (ou efface) la date limite du test, saisie en heure d'Abidjan. */
export async function saveDeadline(formData: FormData): Promise<void> {
  await requireAdmin();
  const action = String(formData.get("action") ?? "save");
  if (action === "clear") {
    await saveClosesAt(null);
  } else {
    const iso = localInputToIso(String(formData.get("closesAt") ?? ""));
    if (iso) await saveClosesAt(iso);
  }
  revalidatePath("/admin");
}

/** Enregistre (ou retire) le nombre de personnes à recruter ; atteint, il bloque les nouveaux démarrages. */
export async function saveQuotaSetting(formData: FormData): Promise<void> {
  await requireAdmin();
  const action = String(formData.get("action") ?? "save");
  if (action === "clear") {
    await saveQuota(null);
  } else {
    const n = Number(String(formData.get("quota") ?? "").trim());
    if (Number.isInteger(n) && n >= 1 && n <= 100000) await saveQuota(n);
  }
  revalidatePath("/admin");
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

/**
 * Déverrouille le lien (autre appareil) et, s'il y a lieu, efface la soumission :
 * le candidat pourra repasser le test depuis n'importe quel appareil.
 */
export async function resetCandidate(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  const db = await getDb();
  await db.batch(
    [
      { sql: "DELETE FROM submissions WHERE candidate_id = ?", args: [id] },
      { sql: "UPDATE candidates SET started_at = NULL, submitted_at = NULL, device_id = NULL WHERE id = ?", args: [id] },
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
