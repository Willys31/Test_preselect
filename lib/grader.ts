import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { getDb } from "./db";
import {
  OPEN_QUESTIONS,
  TEST_TITLE,
  type Answers,
  type OpenGrades,
  type OpenQuestionId,
} from "./test-content";

/**
 * Notation automatique des 3 questions ouvertes (Q6, Q9, Q10) par Claude,
 * en appliquant strictement la grille du document de référence.
 */

const GradeSchema = z.object({
  score: z.union([z.literal(0), z.literal(0.5), z.literal(1)]),
  justification: z
    .string()
    .describe("Une à deux phrases en français expliquant le choix du score en citant le critère de la grille."),
  alert: z
    .boolean()
    .describe("Vrai si la réponse révèle une attitude non professionnelle, de la manipulation ou une promesse non autorisée."),
});

const GradesSchema = z.object({
  q6: GradeSchema,
  q9: GradeSchema,
  q10: GradeSchema,
});

const SYSTEM_PROMPT = `Tu es le correcteur du « ${TEST_TITLE} » (formation théorique Elite Experience, alternance pratique Groupe Zino, Abidjan).
Tu notes uniquement les trois questions ouvertes d'un candidat, en appliquant strictement la grille fournie : 1 point (bon potentiel), 0,5 point (acceptable) ou 0 point (insuffisant / alerte).

Règles :
- Les candidats sont jeunes, peu expérimentés, de niveau académique hétérogène : juge le fond (réflexe professionnel, posture client), pas l'orthographe ni la longueur.
- Une réponse vide, hors sujet ou incompréhensible vaut 0.
- Pour chaque question, reste au plus près du critère de la grille qui correspond le mieux à la réponse.
- Mets alert à true seulement si la réponse révèle une attitude non professionnelle, une attitude de pression / manipulation du client ou une promesse de remise non autorisée.
- Rédige les justifications en français, en une ou deux phrases, en citant le critère retenu.`;

function buildUserPrompt(answers: Answers): string {
  const parts: string[] = [];
  for (const q of OPEN_QUESTIONS) {
    const answer = (answers[q.id] ?? "").trim();
    parts.push(
      `### ${q.id.toUpperCase()} (${q.axis}) — ${q.text}
Grille :
- 1 point : ${q.rubric.full}
- 0,5 point : ${q.rubric.half}
- 0 point : ${q.rubric.zero}

Réponse du candidat :
<reponse>
${answer || "(aucune réponse)"}
</reponse>`,
    );
  }
  return `Note les trois réponses suivantes.\n\n${parts.join("\n\n")}`;
}

export function hasApiKey(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
}

export async function gradeOpenAnswers(answers: Answers): Promise<OpenGrades> {
  const client = new Anthropic();
  const response = await client.beta.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 4000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM_PROMPT,
    output_config: {
      effort: "medium",
      format: betaZodOutputFormat(GradesSchema),
    },
    messages: [{ role: "user", content: buildUserPrompt(answers) }],
  });

  if (response.stop_reason === "refusal") {
    throw new Error("La notation a été refusée par le modèle (stop_reason: refusal).");
  }
  const parsed = response.parsed_output;
  if (!parsed) {
    throw new Error("Réponse du modèle impossible à interpréter.");
  }
  return parsed as OpenGrades;
}

/**
 * Lance la notation IA pour une soumission et enregistre le résultat
 * (ou l'erreur) en base. Ne lève jamais : tout est consigné dans ai_status.
 */
export async function gradeSubmission(submissionId: string): Promise<void> {
  const db = await getDb();
  const res = await db.execute({ sql: "SELECT answers FROM submissions WHERE id = ?", args: [submissionId] });
  const row = res.rows[0];
  if (!row) return;

  if (!hasApiKey()) {
    await db.execute({
      sql: "UPDATE submissions SET ai_status = 'skipped', ai_error = ? WHERE id = ?",
      args: ["Aucune clé API Anthropic configurée (ANTHROPIC_API_KEY). Notez les questions ouvertes manuellement.", submissionId],
    });
    return;
  }

  await db.execute({
    sql: "UPDATE submissions SET ai_status = 'running', ai_error = NULL WHERE id = ?",
    args: [submissionId],
  });

  try {
    const answers = JSON.parse(String(row.answers)) as Answers;
    const grades = await gradeOpenAnswers(answers);
    await db.execute({
      sql: "UPDATE submissions SET ai_status = 'done', ai_grades = ?, ai_error = NULL WHERE id = ?",
      args: [JSON.stringify(grades), submissionId],
    });
  } catch (err) {
    let message = "Erreur inconnue";
    if (err instanceof Anthropic.AuthenticationError) {
      message = "Clé API Anthropic invalide.";
    } else if (err instanceof Anthropic.RateLimitError) {
      message = "Limite de débit atteinte, relancez la notation dans quelques instants.";
    } else if (err instanceof Anthropic.APIError) {
      message = `Erreur API (${err.status}) : ${err.message}`;
    } else if (err instanceof Error) {
      message = err.message;
    }
    await db.execute({
      sql: "UPDATE submissions SET ai_status = 'error', ai_error = ? WHERE id = ?",
      args: [message, submissionId],
    });
  }
}

export type { OpenQuestionId };
