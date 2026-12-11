import Link from "next/link";
import { CopyLinkButton } from "@/components/CopyLinkButton";
import { DeadlineForm } from "@/components/DeadlineForm";
import { QuotaForm } from "@/components/QuotaForm";
import { ImportLinksForm } from "@/components/ImportLinksForm";
import { requireAdmin } from "@/lib/auth";
import { getBaseUrl } from "@/lib/base-url";
import { listBatches, listCandidatesWithSubmissions } from "@/lib/db";
import { getClosesAt } from "@/lib/deadline";
import { hasApiKey } from "@/lib/grader";
import { formatPhone } from "@/lib/phone";
import { getQuota, isQuotaReached } from "@/lib/quota";
import { computeResult } from "@/lib/results";
import { DECISION_LABEL, formatScore, type Alert, type DecisionCode } from "@/lib/test-content";

export const dynamic = "force-dynamic";

const DECISION_STYLE: Record<DecisionCode, string> = {
  retenu: "bg-emerald-100 text-emerald-800",
  attente: "bg-amber-100 text-amber-800",
  non_retenu: "bg-red-100 text-red-800",
};

const FILTERS = ["tous", "rendus", "retenus", "attente", "non_retenus", "en_cours", "invites"] as const;
type Filter = (typeof FILTERS)[number];
const SORTS = ["note", "recents"] as const;
type Sort = (typeof SORTS)[number];
const PAGE_SIZE = 50;

/** Poids des alertes pour le tri : une éliminatoire pèse plus que dix fortes, une forte plus que dix infos. */
function alertWeight(alerts: { level: string }[]): number {
  return alerts.reduce((n, a) => n + (a.level === "eliminatoire" ? 100 : a.level === "forte" ? 10 : 1), 0);
}

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ lot?: string; filtre?: string; tri?: string; page?: string }>;
}) {
  await requireAdmin();
  const { lot, filtre, tri, page: pageParam } = await searchParams;
  const filter: Filter = FILTERS.includes(filtre as Filter) ? (filtre as Filter) : "tous";
  const sort: Sort = SORTS.includes(tri as Sort) ? (tri as Sort) : "note";

  const [allRows, batches, baseUrl, closesAt, quota] = await Promise.all([
    listCandidatesWithSubmissions(),
    listBatches(),
    getBaseUrl(),
    getClosesAt(),
    getQuota(),
  ]);
  const aiReady = hasApiKey();

  const withResult = allRows.map((r) => ({ ...r, result: r.submission ? computeResult(r.submission) : null }));
  // Quota global (tous lots) : nombre de retenus comparé au nombre de places.
  const retainedTotal = withResult.filter((r) => r.result?.decision?.code === "retenu").length;
  const quotaStatus = { quota, retained: retainedTotal, reached: isQuotaReached(quota, retainedTotal) };
  const filtered = withResult
    .filter((r) => !lot || r.candidate.batch === lot)
    .filter((r) => {
      if (filter === "rendus") return Boolean(r.submission);
      if (filter === "retenus") return r.result?.decision?.code === "retenu";
      if (filter === "attente") return r.result?.decision?.code === "attente";
      if (filter === "non_retenus") return r.result?.decision?.code === "non_retenu";
      if (filter === "en_cours") return !r.submission && Boolean(r.candidate.started_at);
      if (filter === "invites") return !r.candidate.started_at;
      return true;
    });

  // Tri « note » : tests rendus d'abord, meilleure note puis moins d'alertes ; les autres ensuite, plus récents en tête.
  const sorted = [...filtered].sort((a, b) => {
    if (sort === "note") {
      const sa = a.result?.total ?? a.result?.mcqScore ?? -1;
      const sb = b.result?.total ?? b.result?.mcqScore ?? -1;
      if (Boolean(a.submission) !== Boolean(b.submission)) return a.submission ? -1 : 1;
      if (sb !== sa) return sb - sa;
      const wa = alertWeight(a.result?.alerts ?? []);
      const wb = alertWeight(b.result?.alerts ?? []);
      if (wa !== wb) return wa - wb;
      return (a.submission?.tab_switches ?? 0) - (b.submission?.tab_switches ?? 0);
    }
    const da = a.submission?.created_at ?? a.candidate.started_at ?? a.candidate.created_at;
    const db = b.submission?.created_at ?? b.candidate.started_at ?? b.candidate.created_at;
    return db.localeCompare(da);
  });

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const page = Math.min(totalPages, Math.max(1, Number(pageParam) || 1));
  const rows = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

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
    // Tout changement de filtre, de lot ou de tri ramène à la première page.
    const merged = { lot, filtre: filter === "tous" ? undefined : filter, tri: sort === "note" ? undefined : sort, page: undefined, ...patch };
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

      <div className="grid gap-6 lg:grid-cols-2">
        <DeadlineForm closesAt={closesAt} />
        <QuotaForm status={quotaStatus} />
      </div>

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
            <Link
              href="/admin/entretiens"
              className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-800"
            >
              Convocations aux entretiens →
            </Link>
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
              ["retenus", `Retenus (${counts.retenu})`],
              ["attente", `Liste d'attente (${counts.attente})`],
              ["non_retenus", `Non retenus (${counts.non_retenu})`],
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
          <span className="ml-auto text-zinc-500">Tri :</span>
          {(
            [
              ["note", "Meilleure note, moins d'alertes"],
              ["recents", "Plus récents"],
            ] as const
          ).map(([key, label]) => (
            <Link
              key={key}
              href={qs({ tri: key === "note" ? undefined : key })}
              className={`rounded-full px-2.5 py-1 ${sort === key ? "bg-emerald-700 text-white" : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200"}`}
            >
              {label}
            </Link>
          ))}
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
                {rows.map(({ candidate, submission, result }) => {
                  const link = `${baseUrl}/t/${candidate.token}`;
                  return (
                    <tr key={candidate.id} className="align-top hover:bg-zinc-50/60">
                      <td className="px-4 py-3">
                        <Link href={`/admin/candidats/${candidate.id}`} className="text-zinc-900 hover:underline">
                          {candidate.email ?? <span className="italic text-zinc-400">lien anonyme</span>}
                        </Link>
                        {candidate.invite_name && <div className="text-xs text-zinc-500">{candidate.invite_name}</div>}
                        {candidate.invite_phone && <div className="text-xs text-zinc-400">{candidate.invite_phone}</div>}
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
                          <>
                            <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${DECISION_STYLE[result.decision.code]}`}>
                              {DECISION_LABEL[result.decision.code]}
                            </span>
                            {candidate.thanked_at && (
                              <div className="mt-1 text-[11px] text-zinc-500" title={new Date(candidate.thanked_at).toLocaleString("fr-FR")}>
                                ✉️ réponse envoyée
                              </div>
                            )}
                          </>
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

        {totalPages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 px-5 py-3 text-xs text-zinc-600">
            <span>
              {sorted.length} candidat(s) · page {page} / {totalPages} · {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, sorted.length)}
            </span>
            <div className="flex flex-wrap items-center gap-1">
              <PageLink href={qs({ page: String(page - 1) })} disabled={page <= 1}>← Précédent</PageLink>
              {Array.from({ length: totalPages }, (_, i) => i + 1)
                .filter((n) => n === 1 || n === totalPages || Math.abs(n - page) <= 2)
                .reduce<(number | "…")[]>((acc, n) => {
                  const prev = acc[acc.length - 1];
                  if (typeof prev === "number" && n - prev > 1) acc.push("…");
                  acc.push(n);
                  return acc;
                }, [])
                .map((n, i) =>
                  n === "…" ? (
                    <span key={`e${i}`} className="px-1">…</span>
                  ) : (
                    <Link
                      key={n}
                      href={qs({ page: n === 1 ? undefined : String(n) })}
                      className={`rounded-md px-2.5 py-1 ${n === page ? "bg-zinc-900 text-white" : "bg-zinc-100 hover:bg-zinc-200"}`}
                    >
                      {n}
                    </Link>
                  ),
                )}
              <PageLink href={qs({ page: String(page + 1) })} disabled={page >= totalPages}>Suivant →</PageLink>
            </div>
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

function PageLink({ href, disabled, children }: { href: string; disabled: boolean; children: React.ReactNode }) {
  if (disabled) return <span className="rounded-md px-2.5 py-1 text-zinc-300">{children}</span>;
  return (
    <Link href={href} className="rounded-md px-2.5 py-1 bg-zinc-100 hover:bg-zinc-200">
      {children}
    </Link>
  );
}
