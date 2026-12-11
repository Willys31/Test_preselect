"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { deviceMatches, setDeviceCookie } from "./auth";
import { getBaseUrl } from "./base-url";
import { findCandidateByToken, findSubmissionByCandidate, getDb } from "./db";
import { formatClosesAt, getClosesAt, isClosed } from "./deadline";
import { gradeSubmission } from "./grader";
import { normalizePhone } from "./phone";
import { enregistrerPresence, envoyerConfirmationCreneau, findConvocationByRsvpToken } from "./convocations";
import { getQuotaStatus, QUOTA_REACHED_MESSAGE } from "./quota";
import {
  detectMcqAlerts,
  GRACE_SECONDS,
  QUESTIONS,
  scoreMcq,
  TEST_DURATION_SECONDS,
  type Answers,
} from "./test-content";

const DEVICE_MISMATCH_MESSAGE =
  "Ce lien a déjà été ouvert sur un autre appareil ou navigateur. Si c'est bien le vôtre, contactez le recruteur pour le débloquer.";

export type StartResult =
  | { ok: true; startedAt: string; serverNow: string }
  | { ok: false; error: string; field?: "name" | "phone" };

const IdentitySchema = z.object({
  name: z.string().trim().min(2).max(80),
  phone: z.string().trim().min(6).max(30),
});

/**
 * Démarre le test : enregistre l'identité déclarée, vérifie l'unicité du numéro,
 * verrouille le lien sur cet appareil et lance le chronomètre.
 * Si le test a déjà démarré sur cet appareil, renvoie simplement l'heure de départ (reprise).
 */
export async function startTest(token: string, identity: { name: string; phone: string }): Promise<StartResult> {
  const candidate = await findCandidateByToken(token);
  if (!candidate) return { ok: false, error: "Lien invalide." };
  if (candidate.submitted_at) return { ok: false, error: "Ce test a déjà été effectué." };

  const now = new Date().toISOString();

  if (candidate.started_at) {
    if (!(await deviceMatches(token, candidate.device_id))) {
      return { ok: false, error: DEVICE_MISMATCH_MESSAGE };
    }
    return { ok: true, startedAt: candidate.started_at, serverNow: now };
  }

  const closesAt = await getClosesAt();
  if (isClosed(closesAt)) {
    return { ok: false, error: `Le test est clos depuis le ${formatClosesAt(closesAt!)}. Il n'est plus possible de le commencer.` };
  }
  // Règle ultime : plus aucun démarrage une fois le nombre de personnes à recruter atteint.
  if ((await getQuotaStatus()).reached) {
    return { ok: false, error: QUOTA_REACHED_MESSAGE };
  }

  const parsed = IdentitySchema.safeParse(identity);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return field === "phone"
      ? { ok: false, error: "Indiquez un numéro de téléphone valide.", field: "phone" }
      : { ok: false, error: "Indiquez votre nom et prénom.", field: "name" };
  }
  const phone = normalizePhone(parsed.data.phone);
  if (!phone) return { ok: false, error: "Numéro de téléphone invalide.", field: "phone" };

  const db = await getDb();
  const dup = await db.execute({
    sql: "SELECT id FROM candidates WHERE phone = ? AND id <> ?",
    args: [phone, candidate.id],
  });
  if (dup.rows[0]) {
    return {
      ok: false,
      error: "Ce numéro a déjà été utilisé pour passer le test. Une seule tentative est autorisée par candidat.",
      field: "phone",
    };
  }

  const deviceId = randomUUID();
  const res = await db.execute({
    sql: `UPDATE candidates SET name = ?, phone = ?, device_id = ?, started_at = ?
          WHERE id = ? AND started_at IS NULL`,
    args: [parsed.data.name.replace(/\s+/g, " "), phone, deviceId, now, candidate.id],
  });
  if (res.rowsAffected === 0) {
    // Démarrage concurrent depuis un autre appareil : celui-ci perd.
    return { ok: false, error: DEVICE_MISMATCH_MESSAGE };
  }
  await setDeviceCookie(token, deviceId);
  return { ok: true, startedAt: now, serverNow: now };
}

const questionIds = QUESTIONS.map((q) => q.id) as [string, ...string[]];

const SubmitSchema = z.object({
  // partialRecord : toutes les questions ne sont pas forcément répondues (envoi automatique).
  answers: z.partialRecord(z.enum(questionIds), z.string().max(2000)),
  tabSwitches: z.number().int().min(0).max(1000),
  auto: z.boolean(),
});

export type SubmitPayload = z.infer<typeof SubmitSchema>;

export type SubmitResult = { ok: true; already?: boolean } | { ok: false; error: string };

export async function submitTest(token: string, payload: SubmitPayload): Promise<SubmitResult> {
  const parsed = SubmitSchema.safeParse(payload);
  if (!parsed.success) {
    console.error("submitTest: payload invalide", parsed.error.issues);
    return { ok: false, error: "Données de réponse invalides." };
  }

  const candidate = await findCandidateByToken(token);
  if (!candidate) return { ok: false, error: "Lien invalide." };
  if (candidate.submitted_at || (await findSubmissionByCandidate(candidate.id))) {
    return { ok: true, already: true };
  }
  if (!candidate.started_at) return { ok: false, error: "Le test n'a pas été démarré." };
  if (!(await deviceMatches(token, candidate.device_id))) {
    return { ok: false, error: DEVICE_MISMATCH_MESSAGE };
  }

  const answers: Answers = {};
  for (const [k, v] of Object.entries(parsed.data.answers)) {
    if (typeof v === "string") answers[k as keyof Answers] = v.trim();
  }

  const now = new Date();
  const durationSec = Math.max(0, Math.round((now.getTime() - new Date(candidate.started_at).getTime()) / 1000));
  const late = durationSec > TEST_DURATION_SECONDS + GRACE_SECONDS;

  const { score } = scoreMcq(answers);
  const alerts = detectMcqAlerts(answers);
  const submissionId = randomUUID();

  const db = await getDb();
  await db.batch(
    [
      {
        sql: `INSERT INTO submissions
              (id, candidate_id, answers, mcq_score, alerts, ai_status, tab_switches, duration_sec, auto_submitted, late, created_at)
              VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)`,
        args: [
          submissionId,
          candidate.id,
          JSON.stringify(answers),
          score,
          JSON.stringify(alerts),
          parsed.data.tabSwitches,
          durationSec,
          parsed.data.auto ? 1 : 0,
          late ? 1 : 0,
          now.toISOString(),
        ],
      },
      {
        sql: "UPDATE candidates SET submitted_at = ? WHERE id = ?",
        args: [now.toISOString(), candidate.id],
      },
    ],
    "write",
  );

  // Notation IA des questions ouvertes après l'envoi de la réponse au candidat.
  after(() => gradeSubmission(submissionId));

  return { ok: true };
}

// ---------- Confirmation de présence à l'entretien ----------

/**
 * Réponse du candidat depuis la page ouverte par les boutons de l'email de convocation.
 * Le jeton signé identifie le candidat ; la réponse reste modifiable jusqu'au jour de l'entretien.
 */
export async function repondrePresence(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "");
  const reponse = String(formData.get("reponse") ?? "");
  if (reponse !== "oui" && reponse !== "non") return;
  const conv = await findConvocationByRsvpToken(token);
  if (!conv || conv.closes) return;
  const res = await enregistrerPresence(conv.candidate_id, reponse);
  if (res.creneauAttribue) {
    // Session de rattrapage : le créneau vient d'être attribué, on le confirme par email.
    const baseUrl = await getBaseUrl();
    after(() =>
      envoyerConfirmationCreneau(conv.candidate_id, baseUrl).catch((err) =>
        console.error("repondrePresence: email de confirmation non envoyé", err instanceof Error ? err.message : err),
      ),
    );
  }
  revalidatePath("/admin/entretiens");
  redirect(`/presence/${encodeURIComponent(token)}?merci=1`);
}
