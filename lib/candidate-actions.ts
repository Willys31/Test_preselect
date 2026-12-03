"use server";

import { randomUUID } from "node:crypto";
import { after } from "next/server";
import { z } from "zod";
import { findCandidateByToken, findSubmissionByCandidate, getDb } from "./db";
import { gradeSubmission } from "./grader";
import {
  detectMcqAlerts,
  GRACE_SECONDS,
  QUESTIONS,
  scoreMcq,
  TEST_DURATION_SECONDS,
  type Answers,
} from "./test-content";

export type StartResult =
  | { ok: true; startedAt: string; serverNow: string }
  | { ok: false; error: string };

export async function startTest(token: string): Promise<StartResult> {
  const candidate = await findCandidateByToken(token);
  if (!candidate) return { ok: false, error: "Lien invalide." };
  if (candidate.submitted_at) return { ok: false, error: "Ce test a déjà été effectué." };

  const now = new Date().toISOString();
  if (!candidate.started_at) {
    const db = await getDb();
    await db.execute({
      sql: "UPDATE candidates SET started_at = ? WHERE id = ? AND started_at IS NULL",
      args: [now, candidate.id],
    });
    const fresh = await findCandidateByToken(token);
    return { ok: true, startedAt: fresh?.started_at ?? now, serverNow: now };
  }
  return { ok: true, startedAt: candidate.started_at, serverNow: now };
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
