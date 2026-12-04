import Link from "next/link";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { DeadlineForm } from "@/components/DeadlineForm";
import { ImportLinksForm } from "@/components/ImportLinksForm";
import { requireAdmin } from "@/lib/auth";
import { getBaseUrl } from "@/lib/base-url";
import { listBatches, listCandidatesWithSubmissions } from "@/lib/db";
import { getClosesAt } from "@/lib/deadline";
import { hasApiKey } from "@/lib/grader";
import { formatPhone } from "@/lib/phone";
import { computeResult } from "@/lib/results";
import { DECISION_LABEL, formatScore, type Alert, type DecisionCode } from "@/lib/test-content";

export const dynamic = "force-dynamic";

const DECISION_STYLE: Record<DecisionCode, string> = {
  retenu: "bg-emerald-100 text-emerald-800",
  attente: "bg-amber-100 text-amber-800",
  non_retenu: "bg-red-100 text-red-800",
};

type Filter = "tous" | "rendus" | "en_cours" | "invites";

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ lot?: string; filtre?: string }>;
}) {
  await requireAdmin();
  const { lot, filtre } = await searchParams;
  const filter: Filter = (["tous", "rendus", "en_cours", "invites"] as const).includes(filtre as Filter)
    ? (filtre as Filter)
    : "tous";

  const [allRows, batches, baseUrl, closesAt] = await Promise.all([
    listCandidatesWithSubmissions(),
    listBatches(),
    getBaseUrl(),
    getClosesAt(),
  ]);
  const aiReady = hasApiKey();

  const rows = allRows
    .filter((r) => !lot || r.candidate.batch === lot)
    .filter((r) => {
      if (filter === "rendus") return Boolean(r.submission);
      if (filter === "en_cours") return !r.submission && Boolean(r.candidate.started_at);
      if (filter === "invites") return !r.candidate.started_at;
      return true;
    });

  const scoped = allRows.filter((r) => !lot || r.candidate.batch === lot);
  const submitted = scoped.filter((r) => r.submission);
  const inProgress = scoped.filter((r) => !r.submission && r.candidate.started_at);
  const counts = { retenu: 0, attente: 0, non_retenu: 0 };
  for (const r of submitted) {
    const res = computeResult(r.submission!);
    if (res.decision) counts[res.decision.code] += 1;
  }

  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const merged = { lot, filtre: filter === "tous" ? undefined : filter, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
    const s = p.toString();
    return s ? `/admin?${s}` : "/admin";
  };

  return (
    <div className="space-y-6">
      {!aiReady && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          ⚠️ Aucune clé API DeepSeek configurée : les questions ouvertes ne seront pas notées automatiquement.
          Ajoutez <code className="rounded bg-amber-100 px-1">DEEPSEEK_API_KEY</code> dans <code className="rounded bg-amber-100 px-1">.env.local</code> puis
          relancez le serveur, ou notez-les manuellement depuis la fiche de chaque candidat.
        </div>
      )}

      <DeadlineForm closesAt={closesAt} />

      <ImportLinksForm baseUrl={baseUrl} />

      <section className="rounded-2xl border border-zinc-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-900">Candidats{lot ? ` — lot « ${lot} »` : ""}</h2>
            <p className="text-xs text-zinc-500">
              {scoped.length} lien(s) · {inProgress.length} en cours · {submitted.length} test(s) rendu(s) ·{" "}
              <span className="text-emerald-700">{counts.retenu} retenu(s)</span> ·{" "}
              <span className="text-amber-700">{counts.attente} en attente</span> ·{" "}
              <span className="text-red-700">{counts.non_retenu} non retenu(s)</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={lot ? `/admin/liens?lot=${encodeURIComponent(lot)}` : "/admin/liens"}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
            >
              CSV des liens
            </a>
            <a
              href={lot ? `/admin/export?lot=${encodeURIComponent(lot)}` : "/admin/export"}
              className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
            >
              CSV des résultats
            </a>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-zinc-100 px-5 py-3 text-xs">
          <span className="text-zinc-500">Afficher :</span>
          {(
            [
              ["tous", "Tous"],
              ["rendus", "Rendus"],
              ["en_cours", "En cours"],
              ["invites", "Non ouverts"],
            ] as const
          ).map(([key, label]) => (
            <Link
              key={key}
              href={qs({ filtre: key === "tous" ? undefined : key })}
              className={`rounded-full px-2.5 py-1 ${filter === key ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"}`}
            >
              {label}
            </Link>
          ))}
          {batches.length > 0 && (
            <>
              <span className="ml-3 text-zinc-500">Lot :</span>
              <Link
                href={qs({ lot: undefined })}
                className={`rounded-full px-2.5 py-1 ${!lot ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"}`}
              >
                Tous
              </Link>
              {batches.map((b) => (
                <Link
                  key={b.batch}
                  href={qs({ lot: b.batch })}
                  className={`rounded-full px-2.5 py-1 ${lot === b.batch ? "bg-zinc-900 text-white" : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"}`}
                >
                  {b.batch} ({b.count})
                </Link>
              ))}
            </>
          )}
        </div>

        {rows.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-zinc-500">
            {allRows.length === 0
              ? "Aucun lien pour le moment. Générez-en ci-dessus ou avec le script « npm run liens »."
              : "Aucun candidat ne correspond à ce filtre."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-4 py-2">Email d&apos;envoi</th>
                  <th className="px-4 py-2">Candidat déclaré</th>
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
                        <Link href={`/admin/candidats/${candidate.id}`} className="text-zinc-900 hover:underline">
                          {candidate.email ?? <span className="italic text-zinc-400">lien anonyme</span>}
                        </Link>
                        {candidate.invite_name && <div className="text-xs text-zinc-500">{candidate.invite_name}</div>}
                        {candidate.batch && <div className="text-xs text-zinc-400">{candidate.batch}</div>}
                      </td>
                      <td className="px-4 py-3">
                        {candidate.name ? (
                          <>
                            <Link href={`/admin/candidats/${candidate.id}`} className="font-medium text-zinc-900 hover:underline">
                              {candidate.name}
                            </Link>
                            <div className="text-xs text-zinc-500">{candidate.phone ? formatPhone(candidate.phone) : ""}</div>
                          </>
                        ) : (
                          <span className="text-xs text-zinc-400">—</span>
                        )}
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
                          <div>
                            <span className="rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800">En cours</span>
                            <div className="mt-1 text-xs text-zinc-500">🔒 verrouillé sur son appareil</div>
                          </div>
                        ) : (
                          <div>
                            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-700">Non ouvert</span>
                            {candidate.invited_at && (
                              <div className="mt-1 text-xs text-zinc-500">
                                ✉️ envoyé le {new Date(candidate.invited_at).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}
                              </div>
                            )}
                          </div>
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
                        <AlertBadges alerts={result?.alerts ?? []} tabSwitches={submission?.tab_switches ?? 0} />
                      </td>
                      <td className="px-4 py-3">
                        {!submission ? (
                          <CopyLinkButton text={link} label="Copier" />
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

/**
 * Résumé des alertes sur une seule ligne : une pastille par type, le détail
 * complet apparaît au survol (et reste lisible dans la fiche du candidat).
 */
function AlertBadges({ alerts, tabSwitches }: { alerts: Alert[]; tabSwitches: number }) {
  const elim = alerts.filter((a) => a.level === "eliminatoire");
  const forte = alerts.filter((a) => a.level === "forte");
  const info = alerts.filter((a) => a.level === "info");
  const badges: { key: string; icon: string; label: string; title: string; className: string }[] = [];
  if (elim.length) {
    badges.push({
      key: "elim",
      icon: "⛔",
      label: elim.map((a) => a.questionId.toUpperCase()).join(" "),
      title: elim.map((a) => a.message).join("\n"),
      className: "bg-red-100 text-red-800",
    });
  }
  if (forte.length) {
    badges.push({
      key: "forte",
      icon: "⚠️",
      label: forte.map((a) => a.questionId.toUpperCase()).join(" "),
      title: forte.map((a) => a.message).join("\n"),
      className: "bg-amber-100 text-amber-800",
    });
  }
  if (info.length) {
    badges.push({
      key: "info",
      icon: "ℹ️",
      label: `IA ×${info.length}`,
      title: info.map((a) => a.message).join("\n"),
      className: "bg-zinc-100 text-zinc-700",
    });
  }
  if (tabSwitches > 0) {
    badges.push({
      key: "tabs",
      icon: "🪟",
      label: String(tabSwitches),
      title: `${tabSwitches} sortie(s) d'onglet pendant le test`,
      className: "bg-zinc-100 text-zinc-700",
    });
  }
  if (badges.length === 0) return <span className="text-zinc-400">—</span>;
  return (
    <div className="flex flex-nowrap items-center gap-1 whitespace-nowrap">
      {badges.map((b) => (
        <span key={b.key} title={b.title} className={`inline-flex cursor-help items-center gap-1 rounded-full px-2 py-0.5 font-medium ${b.className}`}>
          <span aria-hidden>{b.icon}</span>
          {b.label}
        </span>
      ))}
    </div>
  );
}
