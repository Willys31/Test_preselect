"use server";

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { z } from "zod";
import { deviceMatches, setDeviceCookie } from "./auth";
import { findCandidateByToken, findSubmissionByCandidate, getDb } from "./db";
import { gradeSubmission } from "./grader";
import { normalizePhone } from "./phone";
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

  const parsed = IdentitySchema.safeParse(identity);
  if (!parsed.success) {
    const field = parsed.error.issues[0]?.path[0];
    return field === "phone"
      ? { ok: false, error: "Indiquez un numéro de téléphone valide.", field: "phone" }
      : { ok: false, error: "Indiquez votre nom et prénom.", field: "name" };
  }
  const phone = normalizePhone(parsed.data.phone);
  if (!phone) return { ok: false, error: "Numéro de téléphone invalide.", field: "phone" };

  const sql = await getDb();
  const dup = await sql`SELECT id FROM candidates WHERE phone = ${phone} AND id <> ${candidate.id}`;
  if (dup[0]) {
    return {
      ok: false,
      error: "Ce numéro a déjà été utilisé pour passer le test. Une seule tentative est autorisée par candidat.",
      field: "phone",
    };
  }

  const deviceId = randomUUID();
  const name = parsed.data.name.replace(/\s+/g, " ");
  const res = await sql`
    UPDATE candidates SET name = ${name}, phone = ${phone}, device_id = ${deviceId}, started_at = ${now}
    WHERE id = ${candidate.id} AND started_at IS NULL`;
  if (res.count === 0) {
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

  const sql = await getDb();
  const nowIso = now.toISOString();
  await sql.begin(async (tx) => {
    await tx`
      INSERT INTO submissions
        (id, candidate_id, answers, mcq_score, alerts, ai_status, tab_switches, duration_sec, auto_submitted, late, created_at)
      VALUES
        (${submissionId}, ${candidate.id}, ${tx.json(answers)}, ${score}, ${tx.json(alerts)}, 'pending',
         ${parsed.data.tabSwitches}, ${durationSec}, ${parsed.data.auto}, ${late}, ${nowIso})`;
    await tx`UPDATE candidates SET submitted_at = ${nowIso} WHERE id = ${candidate.id}`;
  });

  // Notation IA des questions ouvertes après l'envoi de la réponse au candidat.
  after(() => gradeSubmission(submissionId));

  return { ok: true };
}
