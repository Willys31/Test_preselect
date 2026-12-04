import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { ManualGradeForm } from "@/components/ManualGradeForm";
import { deleteCandidate, regradeWithAi, resetCandidate } from "@/lib/admin-actions";
import { requireAdmin } from "@/lib/auth";
import { getBaseUrl } from "@/lib/base-url";
import { findCandidateById, findSubmissionByCandidate } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { computeResult } from "@/lib/results";
import {
  DECISION_LABEL,
  formatScore,
  QUESTIONS,
  TEST_DURATION_SECONDS,
  type DecisionCode,
} from "@/lib/test-content";

export const dynamic = "force-dynamic";

const DECISION_STYLE: Record<DecisionCode, string> = {
  retenu: "border-emerald-300 bg-emerald-50 text-emerald-900",
  attente: "border-amber-300 bg-amber-50 text-amber-900",
  non_retenu: "border-red-300 bg-red-50 text-red-900",
};

const AI_STATUS_LABEL: Record<string, string> = {
  pending: "Notation IA en attente",
  running: "Notation IA en cours…",
  done: "Notation IA terminée",
  error: "Erreur de notation IA",
  skipped: "Notation IA non effectuée",
};

export default async function CandidateDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const candidate = await findCandidateById(id);
  if (!candidate) notFound();
  const [submission, baseUrl] = await Promise.all([findSubmissionByCandidate(candidate.id), getBaseUrl()]);
  const link = `${baseUrl}/t/${candidate.token}`;
  const result = submission ? computeResult(submission) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/admin" className="text-sm text-zinc-500 hover:underline">← Retour à la liste</Link>
          <h1 className="mt-1 text-2xl font-bold text-zinc-900">
            {candidate.name ?? candidate.invite_name ?? candidate.email ?? "Lien anonyme"}
          </h1>
          <p className="text-sm text-zinc-600">
            {candidate.phone ? formatPhone(candidate.phone) : "Numéro non encore déclaré"}
            {candidate.email && <span> · envoyé à {candidate.email}</span>}
            {candidate.invite_name && <span> · fichier : {candidate.invite_name}{candidate.invite_phone ? ` (${candidate.invite_phone})` : ""}</span>}
            {candidate.invited_at && <span> · email d&apos;invitation du {new Date(candidate.invited_at).toLocaleDateString("fr-FR")}</span>}
            {candidate.batch && <span> · lot « {candidate.batch} »</span>}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
            <span className="font-mono">{link}</span>
            <CopyLinkButton text={link} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {candidate.started_at && (
            <form action={resetCandidate}>
              <input type="hidden" name="id" value={candidate.id} />
              <button className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm text-amber-900 hover:bg-amber-100">
                {submission ? "Autoriser une nouvelle tentative" : "Déverrouiller le lien"}
              </button>
            </form>
          )}
          <form action={deleteCandidate}>
            <input type="hidden" name="id" value={candidate.id} />
            <button className="rounded-lg border border-red-300 bg-red-50 px-3 py-1.5 text-sm text-red-800 hover:bg-red-100">
              Supprimer le candidat
            </button>
          </form>
        </div>
      </div>

      {!submission || !result ? (
        <div className="rounded-2xl border border-zinc-200 bg-white p-6 text-sm text-zinc-600 shadow-sm">
          {candidate.started_at
            ? `Test démarré le ${new Date(candidate.started_at).toLocaleString("fr-FR")} — lien verrouillé sur l'appareil du candidat, en attente de la soumission. Si le candidat a changé d'appareil, utilisez « Déverrouiller le lien ».`
            : "Le candidat n'a pas encore ouvert son lien."}
        </div>
      ) : (
        <>
          <section className={`rounded-2xl border p-5 shadow-sm ${result.decision ? DECISION_STYLE[result.decision.code] : "border-zinc-200 bg-white"}`}>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide opacity-70">Décision</p>
                <p className="text-2xl font-bold">
                  {result.decision ? DECISION_LABEL[result.decision.code] : "En attente de la notation des questions ouvertes"}
                </p>
                {result.decision && <p className="mt-1 text-sm opacity-80">{result.decision.reason}</p>}
              </div>
              <div className="grid grid-cols-3 gap-4 text-center">
                <Stat label="QCM" value={`${formatScore(result.mcqScore)} / 7`} />
                <Stat label="Ouvertes" value={`${formatScore(result.openScore)} / 3`} />
                <Stat label="Total" value={`${formatScore(result.total)} / 10`} strong />
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-xs opacity-80">
              <span>Rendu le {new Date(submission.created_at).toLocaleString("fr-FR")}</span>
              <span>Durée : {Math.floor(submission.duration_sec / 60)} min {submission.duration_sec % 60} s / {TEST_DURATION_SECONDS / 60} min</span>
              <span>Sorties d&apos;onglet : {submission.tab_switches}</span>
              {submission.auto_submitted && <span>Envoi automatique (temps écoulé ou changement d&apos;onglet)</span>}
              {submission.late && <span className="font-semibold">Rendu hors délai</span>}
            </div>
            {result.alerts.length > 0 && (
              <ul className="mt-3 space-y-1 text-sm">
                {result.alerts.map((a, i) => (
                  <li key={i}>
                    {a.level === "eliminatoire" ? "⛔ Alerte éliminatoire — " : a.level === "forte" ? "⚠️ Alerte forte — " : "ℹ️ "}
                    {a.message}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <h2 className="text-base font-semibold text-zinc-900">Copie du candidat</h2>
            <ol className="mt-4 space-y-4">
              {QUESTIONS.map((q) => {
                const answer = submission.answers[q.id] ?? "";
                if (q.kind === "mcq") {
                  const ok = answer.toUpperCase() === q.correct;
                  const chosen = q.options.find((o) => o.key === answer.toUpperCase());
                  return (
                    <li key={q.id} className="rounded-xl border border-zinc-100 p-4">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm font-medium text-zinc-900">
                          <span className="mr-2 text-xs font-semibold uppercase text-zinc-400">Q{q.number} · {q.axis}</span>
                          {q.text}
                        </p>
                        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${ok ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>
                          {ok ? "1 pt" : "0 pt"}
                        </span>
                      </div>
                      <p className="mt-2 text-sm">
                        <span className="text-zinc-500">Réponse : </span>
                        {chosen ? (
                          <span className={ok ? "text-emerald-800" : "text-red-800"}>
                            {chosen.key}) {chosen.text}
                          </span>
                        ) : (
                          <span className="italic text-zinc-400">aucune réponse</span>
                        )}
                      </p>
                      {!ok && (
                        <p className="mt-1 text-xs text-zinc-500">
                          Bonne réponse : {q.correct}) {q.options.find((o) => o.key === q.correct)?.text}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-zinc-400">{q.competence}</p>
                    </li>
                  );
                }
                const grade = result.openGrades[q.id];
                const ai = submission.ai_grades?.[q.id];
                return (
                  <li key={q.id} className="rounded-xl border border-zinc-100 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <p className="text-sm font-medium text-zinc-900">
                        <span className="mr-2 text-xs font-semibold uppercase text-zinc-400">Q{q.number} · {q.axis} · ouverte</span>
                        {q.text}
                      </p>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${grade ? (grade.score === 1 ? "bg-emerald-100 text-emerald-800" : grade.score === 0.5 ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800") : "bg-zinc-100 text-zinc-600"}`}>
                        {grade ? `${formatScore(grade.score)} pt (${grade.source})` : "à noter"}
                      </span>
                    </div>
                    <blockquote className="mt-2 rounded-lg bg-zinc-50 px-3 py-2 text-sm text-zinc-800">
                      {answer ? answer : <span className="italic text-zinc-400">aucune réponse</span>}
                    </blockquote>
                    {ai && (
                      <p className="mt-2 text-xs text-zinc-600">
                        <span className="font-semibold">Avis IA ({formatScore(ai.score)} pt) :</span> {ai.justification}
                        {ai.alert && <span className="ml-1 text-amber-700">· attitude signalée</span>}
                      </p>
                    )}
                    <details className="mt-2 text-xs text-zinc-500">
                      <summary className="cursor-pointer">Grille de notation</summary>
                      <ul className="mt-1 space-y-0.5 pl-4">
                        <li><strong>1 pt :</strong> {q.rubric.full}</li>
                        <li><strong>0,5 pt :</strong> {q.rubric.half}</li>
                        <li><strong>0 pt :</strong> {q.rubric.zero}</li>
                      </ul>
                    </details>
                  </li>
                );
              })}
            </ol>
          </section>

          <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-zinc-900">Notation des questions ouvertes</h2>
                <p className={`mt-0.5 text-sm ${submission.ai_status === "error" || submission.ai_status === "skipped" ? "text-amber-700" : "text-zinc-600"}`}>
                  {AI_STATUS_LABEL[submission.ai_status] ?? submission.ai_status}
                  {submission.ai_error ? ` — ${submission.ai_error}` : ""}
                </p>
              </div>
              <form action={regradeWithAi}>
                <input type="hidden" name="candidateId" value={candidate.id} />
                <button className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm text-zinc-700 hover:bg-zinc-50">
                  {submission.ai_status === "done" ? "Relancer la notation IA" : "Lancer la notation IA"}
                </button>
              </form>
            </div>
            <div className="mt-4">
              <ManualGradeForm
                key={JSON.stringify(submission.manual_grades)}
                candidateId={candidate.id}
                current={submission.manual_grades ?? {}}
              />
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div>
      <p className="text-xs uppercase tracking-wide opacity-70">{label}</p>
      <p className={strong ? "text-2xl font-bold" : "text-lg font-semibold"}>{value}</p>
    </div>
  );
}
