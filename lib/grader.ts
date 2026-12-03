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
 * Notation automatique des 3 questions ouvertes (Q6, Q9, Q10) par un modèle DeepSeek,
 * en appliquant strictement la grille du document de référence.
 *
 * L'API DeepSeek est compatible OpenAI (chat/completions) : on l'appelle directement
 * avec fetch, sans SDK, et on force une sortie JSON validée par Zod.
 */

const DEFAULT_BASE_URL = "https://api.deepseek.com";
const DEFAULT_MODEL = "deepseek-chat";
const TIMEOUT_MS = 90_000;

const GradeSchema = z.object({
  score: z.union([z.literal(0), z.literal(0.5), z.literal(1)]),
  justification: z.string().trim().min(1).max(1000),
  alert: z.boolean(),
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
- Mets "alert" à true seulement si la réponse révèle une attitude non professionnelle, une attitude de pression / manipulation du client ou une promesse de remise non autorisée.
- Rédige les justifications en français, en une ou deux phrases, en citant le critère retenu.

Tu réponds UNIQUEMENT avec un objet JSON, sans texte autour, de la forme exacte :
{"q6":{"score":0|0.5|1,"justification":"...","alert":true|false},"q9":{...},"q10":{...}}`;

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
  return `Note les trois réponses suivantes et renvoie le JSON demandé.\n\n${parts.join("\n\n")}`;
}

export function hasApiKey(): boolean {
  return Boolean(process.env.DEEPSEEK_API_KEY);
}

/** Erreur renvoyée par l'API DeepSeek (statut HTTP + message). */
export class DeepSeekApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "DeepSeekApiError";
  }
}

type ChatCompletion = {
  choices?: { message?: { content?: string | null }; finish_reason?: string }[];
  error?: { message?: string };
};

/** Extrait l'objet JSON d'une réponse, même entourée de texte ou de ```json. */
function extractJson(text: string): string {
  const trimmed = text.trim();
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) return fence[1].trim();
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  return start >= 0 && end > start ? trimmed.slice(start, end + 1) : trimmed;
}

export async function gradeOpenAnswers(answers: Answers): Promise<OpenGrades> {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) throw new Error("Aucune clé API DeepSeek configurée (DEEPSEEK_API_KEY).");
  const baseUrl = (process.env.DEEPSEEK_BASE_URL ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  const model = process.env.DEEPSEEK_MODEL ?? DEFAULT_MODEL;

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      max_tokens: 1500,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: buildUserPrompt(answers) },
      ],
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  let data: ChatCompletion | null = null;
  try {
    data = (await response.json()) as ChatCompletion;
  } catch {
    data = null;
  }

  if (!response.ok) {
    throw new DeepSeekApiError(response.status, data?.error?.message ?? response.statusText);
  }

  const choice = data?.choices?.[0];
  const content = choice?.message?.content;
  if (!content) throw new Error("Réponse vide du modèle.");
  if (choice?.finish_reason === "length") {
    throw new Error("Réponse du modèle tronquée (limite de tokens atteinte).");
  }

  let json: unknown;
  try {
    json = JSON.parse(extractJson(content));
  } catch {
    throw new Error("Réponse du modèle impossible à interpréter (JSON invalide).");
  }
  const parsed = GradesSchema.safeParse(json);
  if (!parsed.success) {
    throw new Error("Réponse du modèle hors format attendu : " + parsed.error.issues.map((i) => i.path.join(".") + " " + i.message).join(" ; "));
  }
  return parsed.data as OpenGrades;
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
      args: ["Aucune clé API DeepSeek configurée (DEEPSEEK_API_KEY). Notez les questions ouvertes manuellement.", submissionId],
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
    if (err instanceof DeepSeekApiError) {
      if (err.status === 401) message = "Clé API DeepSeek invalide.";
      else if (err.status === 402) message = "Solde DeepSeek insuffisant : rechargez le compte puis relancez la notation.";
      else if (err.status === 429) message = "Limite de débit atteinte, relancez la notation dans quelques instants.";
      else message = `Erreur API DeepSeek (${err.status}) : ${err.message}`;
    } else if (err instanceof Error) {
      message = err.name === "TimeoutError" ? "Délai d'attente dépassé, relancez la notation." : err.message;
    }
    await db.execute({
      sql: "UPDATE submissions SET ai_status = 'error', ai_error = ? WHERE id = ?",
      args: [message, submissionId],
    });
  }
}

export type { OpenQuestionId };
