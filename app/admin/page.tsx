import Link from "next/link";
import { AddCandidateForm } from "@/components/AddCandidateForm";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { requireAdmin } from "@/lib/auth";
import { getBaseUrl } from "@/lib/base-url";
import { listCandidatesWithSubmissions } from "@/lib/db";
import { hasApiKey } from "@/lib/grader";
import { formatPhone, whatsappLink } from "@/lib/phone";
import { computeResult } from "@/lib/results";
import { DECISION_LABEL, formatScore, type DecisionCode } from "@/lib/test-content";

export const dynamic = "force-dynamic";

const DECISION_STYLE: Record<DecisionCode, string> = {
  retenu: "bg-emerald-100 text-emerald-800",
  attente: "bg-amber-100 text-amber-800",
  non_retenu: "bg-red-100 text-red-800",
};

export default async function AdminPage() {
  await requireAdmin();
  const [rows, baseUrl] = await Promise.all([listCandidatesWithSubmissions(), getBaseUrl()]);
  const aiReady = hasApiKey();

  const submitted = rows.filter((r) => r.submission);
  const counts = { retenu: 0, attente: 0, non_retenu: 0 };
  for (const r of submitted) {
    const res = computeResult(r.submission!);
    if (res.decision) counts[res.decision.code] += 1;
  }

  return (
    <div className="space-y-6">
      {!aiReady && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          ⚠️ Aucune clé API Anthropic configurée : les questions ouvertes ne seront pas notées automatiquement.
          Ajoutez <code className="rounded bg-amber-100 px-1">ANTHROPIC_API_KEY</code> dans <code className="rounded bg-amber-100 px-1">.env.local</code> puis
          relancez le serveur, ou notez-les manuellement depuis la fiche de chaque candidat.
        </div>
      )}

      <AddCandidateForm baseUrl={baseUrl} />

      <section className="rounded-2xl border border-zinc-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-900">Candidats</h2>
            <p className="text-xs text-zinc-500">
              {rows.length} candidat(s) · {submitted.length} test(s) rendu(s) ·{" "}
              <span className="text-emerald-700">{counts.retenu} retenu(s)</span> ·{" "}
              <span className="text-amber-700">{counts.attente} en attente</span> ·{" "}
              <span className="text-red-700">{counts.non_retenu} non retenu(s)</span>
            </p>
          </div>
          <a
            href="/admin/export"
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            Exporter en CSV
          </a>
        </div>

        {rows.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-zinc-500">
            Aucun candidat pour le moment. Ajoutez-en ci-dessus pour générer les liens personnels.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-4 py-2">Candidat</th>
                  <th className="px-4 py-2">Statut</th>
                  <th className="px-4 py-2 text-center">QCM /7</th>
                  <th className="px-4 py-2 text-center">Ouvertes /3</th>
                  <th className="px-4 py-2 text-center">Total /10</th>
                  <th className="px-4 py-2">Décision</th>
                  <th className="px-4 py-2">Alertes</th>
                  <th className="px-4 py-2">Lien</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {rows.map(({ candidate, submission }) => {
                  const link = `${baseUrl}/t/${candidate.token}`;
                  const result = submission ? computeResult(submission) : null;
                  return (
                    <tr key={candidate.id} className="align-top hover:bg-zinc-50/60">
                      <td className="px-4 py-3">
                        <Link href={`/admin/candidats/${candidate.id}`} className="font-medium text-zinc-900 hover:underline">
                          {candidate.name}
                        </Link>
                        <div className="text-xs text-zinc-500">{formatPhone(candidate.phone)}</div>
                      </td>
                      <td className="px-4 py-3">
                        {submission ? (
                          <div>
                            <span className="rounded-full bg-zinc-900 px-2 py-0.5 text-xs font-medium text-white">Rendu</span>
                            <div className="mt-1 text-xs text-zinc-500">
                              {new Date(submission.created_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                              {submission.auto_submitted && " · envoi auto"}
                              {submission.late && " · hors délai"}
                            </div>
                          </div>
                        ) : candidate.started_at ? (
                          <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">En cours</span>
                        ) : (
                          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700">Invité</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center font-medium">{result ? formatScore(result.mcqScore) : "—"}</td>
                      <td className="px-4 py-3 text-center">
                        {result ? (
                          result.complete ? (
                            formatScore(result.openScore)
                          ) : submission?.ai_status === "running" || submission?.ai_status === "pending" ? (
                            <span className="text-xs text-blue-700">Notation IA…</span>
                          ) : (
                            <span className="text-xs text-amber-700">À noter</span>
                          )
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-4 py-3 text-center text-base font-bold">{result?.total !== null && result ? formatScore(result.total) : "—"}</td>
                      <td className="px-4 py-3">
                        {result?.decision ? (
                          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${DECISION_STYLE[result.decision.code]}`}>
                            {DECISION_LABEL[result.decision.code]}
                          </span>
                        ) : (
                          <span className="text-xs text-zinc-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs">
                        {result && result.alerts.length > 0 ? (
                          <ul className="space-y-0.5">
                            {result.alerts.map((a, i) => (
                              <li key={i} className={a.level === "eliminatoire" ? "text-red-700" : a.level === "forte" ? "text-amber-700" : "text-zinc-600"}>
                                {a.level === "eliminatoire" ? "⛔" : a.level === "forte" ? "⚠️" : "ℹ️"} {a.message}
                              </li>
                            ))}
                          </ul>
                        ) : null}
                        {submission && submission.tab_switches > 0 && (
                          <div className="text-zinc-600">🪟 {submission.tab_switches} sortie(s) d&apos;onglet</div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {!submission ? (
                          <div className="flex flex-wrap gap-1.5">
                            <CopyLinkButton text={link} label="Copier" />
                            <a
                              href={whatsappLink(
                                candidate.phone,
                                `Bonjour ${candidate.name}, voici votre lien personnel pour le test de présélection (Vente BtoC — Elite Experience / Groupe Zino) : ${link}\nDurée : 10 minutes, une seule tentative. Restez sur la page jusqu'à la fin.`,
                              )}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                            >
                              WhatsApp
                            </a>
                          </div>
                        ) : (
                          <Link href={`/admin/candidats/${candidate.id}`} className="text-xs text-emerald-700 hover:underline">
                            Voir la copie →
                          </Link>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
