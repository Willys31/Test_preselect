import type { Submission } from "./db";
import {
  decide,
  OPEN_IDS,
  sumOpenGrades,
  type Alert,
  type DecisionCode,
  type OpenQuestionId,
  type OpenScore,
} from "./test-content";

export type FinalOpenGrade = {
  score: OpenScore;
  source: "manuel" | "ia";
  justification: string;
};

export type Result = {
  mcqScore: number;
  openGrades: Partial<Record<OpenQuestionId, FinalOpenGrade>>;
  openScore: number | null;
  total: number | null;
  alerts: Alert[];
  decision: { code: DecisionCode; reason: string } | null;
  /** Vrai si toutes les questions ouvertes ont une note (IA ou manuelle). */
  complete: boolean;
};

/**
 * Combine la correction des QCM, la notation IA et les éventuelles corrections
 * manuelles du correcteur (qui priment) pour produire la note finale et la décision.
 */
export function computeResult(sub: Submission): Result {
  const openGrades: Partial<Record<OpenQuestionId, FinalOpenGrade>> = {};
  const alerts: Alert[] = [...sub.alerts];

  for (const id of OPEN_IDS) {
    const manual = sub.manual_grades?.[id];
    const ai = sub.ai_grades?.[id];
    if (manual) {
      openGrades[id] = { score: manual.score, source: "manuel", justification: manual.note ?? "" };
    } else if (ai) {
      openGrades[id] = { score: ai.score, source: "ia", justification: ai.justification };
      if (ai.alert) {
        alerts.push({
          level: "info",
          questionId: id,
          message: `${id.toUpperCase()} : attitude signalée par la notation IA.`,
        });
      }
    }
  }

  const openScore = sumOpenGrades(openGrades);
  const total = openScore === null ? null : sub.mcq_score + openScore;
  const eliminated = alerts.some((a) => a.level === "eliminatoire");
  // Une alerte éliminatoire tranche tout de suite, sans attendre la notation des ouvertes.
  const decision = total !== null || eliminated ? decide(total ?? sub.mcq_score, alerts) : null;
  return {
    mcqScore: sub.mcq_score,
    openGrades,
    openScore,
    total,
    alerts,
    decision,
    complete: total !== null,
  };
}
