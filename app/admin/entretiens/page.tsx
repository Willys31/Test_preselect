import Link from "next/link";
import { EnvoyerGroupeForm, PlanifierForm, ReorganiserForm, TestConvocationForm } from "@/components/ConvocationForms";
import { requireAdmin } from "@/lib/auth";
import { getPlanning, simulerReorganisation, type ReorganisationResult } from "@/lib/convocations";
import { JOURS_ENTRETIEN, TAILLE_GROUPE, formatNote, heure } from "@/lib/entretiens";
import { mailConfigMissing, mailSender } from "@/lib/mailer";

export const dynamic = "force-dynamic";
/** L'envoi d'un groupe (20 emails espacés) peut prendre une à deux minutes. */
export const maxDuration = 300;

function dateHeure(iso: string): string {
  return new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short", timeZone: "Africa/Abidjan" });
}

export default async function EntretiensPage() {
  await requireAdmin();
  const vue = await getPlanning();
  const missing = mailConfigMissing();
  const sender = mailSender();
  const totalPlanifies = vue.groupes.reduce((n, g) => n + g.membres.length, 0);
  const totalEnvoyes = vue.groupes.reduce((n, g) => n + g.envoyes, 0);
  const totalAEnvoyer = vue.groupes.reduce((n, g) => n + g.aEnvoyer, 0);
  const totalAPrevenir = vue.groupes.reduce((n, g) => n + g.aPrevenir, 0);
  // Aperçu de la réorganisation (sans rien modifier), utile dès qu'il y a des convoqués.
  let simulation: ReorganisationResult | null = null;
  if (totalEnvoyes > 0) {
    try {
      simulation = await simulerReorganisation();
    } catch {
      simulation = null;
    }
  }
  const totalSansEmail = vue.groupes.reduce((n, g) => n + g.sansEmail, 0);
  const presents = vue.groupes.reduce((n, g) => n + g.presents, 0);
  const absents = vue.groupes.reduce((n, g) => n + g.absents, 0);
  const sansReponse = vue.groupes.reduce((n, g) => n + g.sansReponse, 0);
  const pct = (n: number) => (totalEnvoyes ? Math.round((n / totalEnvoyes) * 100) : 0);
  const aPlanifier = vue.plannedAt === null || vue.nonPlanifies > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/admin" className="text-sm text-zinc-500 hover:underline">← Retour aux candidats</Link>
          <h1 className="mt-1 text-2xl font-bold text-zinc-900">Convocations aux entretiens</h1>
          <p className="text-sm text-zinc-600">
            Les candidats « Retenu en priorité » sont répartis par note décroissante en groupes de {TAILLE_GROUPE}, un créneau de 1h30 par
            groupe, sur {new Intl.ListFormat("fr", { type: "conjunction" }).format(JOURS_ENTRETIEN.map((j) => j.label))} ({vue.capacite} places).
          </p>
        </div>
        {vue.groupes.length > 0 && (
          <a
            href="/admin/entretiens/export"
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
          >
            CSV du planning (jurys)
          </a>
        )}
      </div>

      {missing.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          ⚠️ Envoi d&apos;emails impossible : variable(s) manquante(s) {missing.map((m) => <code key={m} className="rounded bg-amber-100 px-1">{m}</code>)}.
          Ajoutez-les dans les variables d&apos;environnement (Vercel ou <code className="rounded bg-amber-100 px-1">.env.local</code>) puis redéployez.
          Le planning reste utilisable.
        </div>
      )}

      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-zinc-900">1. Planning</h2>
            <p className="mt-0.5 text-sm text-zinc-600">
              {vue.plannedAt === null
                ? `${vue.retenus} candidat(s) retenu(s) aujourd'hui. Aucun planning pour le moment.`
                : `Planning du ${dateHeure(vue.plannedAt)} : ${totalPlanifies} candidat(s) en ${vue.groupes.length} groupe(s) · ${totalEnvoyes} convoqué(s) · ${totalAEnvoyer} à convoquer` +
                  (totalAPrevenir ? ` · ${totalAPrevenir} à prévenir d'un nouveau créneau` : "") +
                  (totalSansEmail ? ` · ${totalSansEmail} sans email` : "") +
                  "."}
            </p>
            {vue.nonPlanifies > 0 && (
              <p className="mt-1 text-sm font-medium text-amber-700">
                {vue.nonPlanifies} nouveau(x) retenu(s) ne figurent pas encore dans le planning : mettez-le à jour.
              </p>
            )}
            <p className="mt-2 text-xs text-zinc-500">
              La mise à jour recalcule les places non encore envoyées ; un candidat déjà convoqué garde toujours son groupe et son horaire.
              Les retenus sans adresse email sont placés dans le planning mais devront être contactés autrement.
            </p>
          </div>
          <PlanifierForm dejaPlanifie={vue.plannedAt !== null} />
        </div>
      </section>

      {totalEnvoyes > 0 && (
        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-zinc-900">Réponses des candidats</h2>
          <p className="mt-0.5 text-sm text-zinc-600">
            Depuis les boutons « Je confirme ma présence » / « Je ne pourrai pas venir » de l&apos;email, sur {totalEnvoyes} convoqué(s).
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Stat label="Présents confirmés" value={presents} pct={pct(presents)} className="border-emerald-200 bg-emerald-50 text-emerald-900" />
            <Stat label="Absents" value={absents} pct={pct(absents)} className="border-red-200 bg-red-50 text-red-900" />
            <Stat label="Sans réponse" value={sansReponse} pct={pct(sansReponse)} className="border-zinc-200 bg-zinc-50 text-zinc-800" />
          </div>
          <div className="mt-4 flex h-3 w-full overflow-hidden rounded-full bg-zinc-100" title={`${presents} présents · ${absents} absents · ${sansReponse} sans réponse`}>
            <div className="h-full bg-emerald-500" style={{ width: `${pct(presents)}%` }} />
            <div className="h-full bg-red-400" style={{ width: `${pct(absents)}%` }} />
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-zinc-500">
                <tr>
                  <th className="py-1 pr-4 font-medium">Groupe</th>
                  <th className="py-1 pr-4 font-medium">Créneau</th>
                  <th className="py-1 pr-4 text-center font-medium">Convoqués</th>
                  <th className="py-1 pr-4 text-center font-medium text-emerald-700">Présents</th>
                  <th className="py-1 pr-4 text-center font-medium text-red-700">Absents</th>
                  <th className="py-1 pr-4 text-center font-medium">Sans réponse</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {vue.groupes.map((g) => (
                  <tr key={g.numero}>
                    <td className="py-1.5 pr-4 font-medium text-zinc-900">Groupe {g.numero}</td>
                    <td className="py-1.5 pr-4 text-zinc-600">{g.jour} · {heure(g.debut)} – {heure(g.fin)}</td>
                    <td className="py-1.5 pr-4 text-center">{g.envoyes}</td>
                    <td className="py-1.5 pr-4 text-center font-semibold text-emerald-700">{g.presents}</td>
                    <td className="py-1.5 pr-4 text-center font-semibold text-red-700">{g.absents}</td>
                    <td className="py-1.5 pr-4 text-center text-zinc-600">{g.sansReponse}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-5 flex flex-wrap items-start justify-between gap-4 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3">
            <div className="min-w-0 flex-1 text-sm text-zinc-700">
              <p className="font-semibold text-zinc-900">Réorganiser les groupes selon les réponses</p>
              <p className="mt-0.5">
                Les candidats qui ont confirmé passent dans les premiers groupes (groupe 1, 2…), puis ceux sans réponse, puis ceux qui ont
                annoncé leur absence en dernier. Dans chaque catégorie, l&apos;ordre reste celui des notes.
              </p>
              {simulation && (
                <p className="mt-1 text-xs text-zinc-600">
                  Aujourd&apos;hui : {simulation.confirmes} confirmé(s), {simulation.sansReponse} sans réponse, {simulation.absents} absent(s) →{" "}
                  {simulation.aPrevenir ? (
                    <span className="font-medium text-amber-700">
                      {simulation.aPrevenir} convoqué(s) changeraient de créneau et devront recevoir l&apos;email « nouveau créneau »
                    </span>
                  ) : (
                    <span>aucun convoqué ne changerait de créneau</span>
                  )}
                  {simulation.absentsDeplaces ? ` · ${simulation.absentsDeplaces} absent(s) déplacé(s) sans nouvel email` : ""}.
                </p>
              )}
              {totalAPrevenir > 0 && (
                <p className="mt-1 text-xs font-medium text-amber-700">
                  {totalAPrevenir} candidat(s) attendent encore l&apos;email de leur nouveau créneau : utilisez le bouton d&apos;envoi de leur groupe
                  ci-dessous.
                </p>
              )}
            </div>
            <ReorganiserForm aPrevenir={simulation?.aPrevenir ?? 0} />
          </div>
        </section>
      )}

      {vue.groupes.length > 0 && (
        <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <h2 className="text-base font-semibold text-zinc-900">2. Vérifier l&apos;email</h2>
          <p className="mt-0.5 text-sm text-zinc-600">
            Expéditeur : {sender.fromName} &lt;{sender.from || "MAIL_FROM manquant"}&gt;. Envoyez-vous un exemple avant de convoquer un groupe ;
            le texte se règle dans <code className="rounded bg-zinc-100 px-1">lib/convocation-email.ts</code>.
          </p>
          <div className="mt-3">
            <TestConvocationForm groupes={vue.groupes.map((g) => g.numero)} />
          </div>
        </section>
      )}

      {vue.rattrapage.enAttente.length > 0 && (
        <details open className="group rounded-2xl border border-sky-200 bg-white shadow-sm">
          <summary className="cursor-pointer list-none border-b border-sky-100 bg-sky-50/60 px-5 py-4 [&::-webkit-details-marker]:hidden">
            <h2 className="flex items-center gap-3 text-base font-semibold text-zinc-900">
              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs text-sky-700 transition-transform group-open:rotate-180" aria-hidden>▼</span>
              Session de rattrapage · {vue.rattrapage.jour}
            </h2>
            <p className="mt-0.5 text-sm text-zinc-600">
              Candidats relancés (absents ou sans réponse à la première convocation). Leur créneau est attribué au moment où ils
              cliquent « Je confirme ma présence », dans l&apos;ordre des confirmations ({TAILLE_GROUPE} par créneau) : ils rejoignent alors
              les groupes du {vue.rattrapage.jour} ci-dessous et reçoivent un email avec leur horaire.
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              {vue.rattrapage.enAttente.filter((m) => m.rsvp !== "non").length} en attente de réponse ·{" "}
              <span className="text-red-700">{vue.rattrapage.enAttente.filter((m) => m.rsvp === "non").length} ne viendront pas</span> ·{" "}
              <span className="text-emerald-700">
                {vue.groupes.filter((g) => g.date === vue.rattrapage.date).reduce((n, g) => n + g.presents, 0)} confirmé(s) avec créneau
              </span>{" "}
              · {vue.rattrapage.places} places
            </p>
          </summary>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-4 py-2">Candidat</th>
                  <th className="px-4 py-2">Téléphone</th>
                  <th className="px-4 py-2">Email</th>
                  <th className="px-4 py-2 text-center">Note /10</th>
                  <th className="px-4 py-2">Relance</th>
                  <th className="px-4 py-2">Réponse</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {vue.rattrapage.enAttente.map((m) => (
                  <tr key={m.candidate_id} className="align-top hover:bg-zinc-50/60">
                    <td className="px-4 py-2">
                      <Link href={`/admin/candidats/${m.candidate_id}`} className="font-medium text-zinc-900 hover:underline">
                        {m.nom}
                      </Link>
                    </td>
                    <td className="px-4 py-2 text-zinc-700">{m.telephone || "—"}</td>
                    <td className="px-4 py-2 text-zinc-700">{m.email ?? <span className="italic text-amber-700">aucune adresse</span>}</td>
                    <td className="px-4 py-2 text-center font-semibold">{formatNote(m.note)}</td>
                    <td className="px-4 py-2 text-xs">
                      {m.maj_at ? (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800">✉️ envoyée le {dateHeure(m.maj_at)}</span>
                      ) : m.send_error ? (
                        <span title={m.send_error} className="cursor-help rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-800">✖ échec — survolez pour le détail</span>
                      ) : (
                        <span className="rounded-full bg-zinc-100 px-2 py-0.5 font-medium text-zinc-700">à envoyer (npm run relance)</span>
                      )}
                    </td>
                    <td className="px-4 py-2 text-xs">
                      {m.rsvp === "non" ? (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-800" title={m.rsvp_at ? `Répondu le ${dateHeure(m.rsvp_at)}` : undefined}>✖ ne viendra pas</span>
                      ) : m.rsvp === "oui" ? (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">✔ confirmé(e), créneaux complets</span>
                      ) : m.maj_at ? (
                        <span className="text-zinc-400">sans réponse</span>
                      ) : (
                        <span className="text-zinc-300">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}

      {vue.groupes.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-base font-semibold text-zinc-900">3. Groupes et envoi des emails</h2>
          <p className="text-xs text-zinc-500">Cliquez sur un groupe pour afficher ou masquer ses candidats.</p>
          {vue.groupes.map((g) => (
            <details key={g.numero} className="group relative rounded-2xl border border-zinc-200 bg-white shadow-sm open:shadow-md">
              <summary className="flex cursor-pointer list-none items-start gap-3 px-5 py-4 sm:pr-80 [&::-webkit-details-marker]:hidden">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-100 text-xs text-zinc-600 transition-transform group-open:rotate-180" aria-hidden>
                    ▼
                  </span>
                  <div>
                  <h3 className="text-base font-semibold text-zinc-900">
                    Groupe {g.numero} <span className="font-normal text-zinc-500">·</span> {g.jour}{" "}
                    <span className="font-normal text-zinc-500">·</span> {heure(g.debut)} – {heure(g.fin)}
                  </h3>
                  <p className="text-xs text-zinc-500">
                    {g.membres.length} candidat(s) · <span className="text-emerald-700">{g.envoyes} convoqué(s)</span> ·{" "}
                    {g.aEnvoyer} à convoquer
                    {g.aPrevenir ? <span className="text-amber-700"> · {g.aPrevenir} à prévenir du nouveau créneau</span> : null}
                    {g.echecs ? <span className="text-red-700"> · {g.echecs} échec(s)</span> : null}
                    {g.sansEmail ? <span className="text-amber-700"> · {g.sansEmail} sans email</span> : null}
                    {g.envoyes > 0 && (
                      <>
                        {" "}· <span className="text-emerald-700">{g.presents} présent(s)</span> · <span className="text-red-700">{g.absents} absent(s)</span> ·{" "}
                        {g.sansReponse} sans réponse
                      </>
                    )}
                  </p>
                  </div>
                </div>
                {/* Le formulaire d'envoi reste cliquable sans ouvrir ou fermer le groupe. */}
              </summary>
              {/* Sur petit écran, le bouton d'envoi passe sous l'en-tête (visible groupe ouvert). */}
              <div className="px-5 pb-3 sm:absolute sm:right-5 sm:top-4 sm:max-w-72 sm:p-0">
                <EnvoyerGroupeForm groupe={g.numero} aEnvoyer={g.aEnvoyer} aPrevenir={g.aPrevenir} envoyes={g.envoyes} desactive={missing.length > 0} />
              </div>
              <div className="overflow-x-auto border-t border-zinc-100">
                <table className="w-full text-left text-sm">
                  <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500">
                    <tr>
                      <th className="px-4 py-2 text-center">N°</th>
                      <th className="px-4 py-2">Candidat</th>
                      <th className="px-4 py-2">Téléphone</th>
                      <th className="px-4 py-2">Email</th>
                      <th className="px-4 py-2 text-center">Note /10</th>
                      <th className="px-4 py-2">Convocation</th>
                      <th className="px-4 py-2">Présence</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {g.membres.map((m) => (
                      <tr key={m.candidate_id} className="align-top hover:bg-zinc-50/60">
                        <td className="px-4 py-2 text-center text-zinc-500">{m.rang}</td>
                        <td className="px-4 py-2">
                          <Link href={`/admin/candidats/${m.candidate_id}`} className="font-medium text-zinc-900 hover:underline">
                            {m.nom}
                          </Link>
                          {!m.toujoursRetenu && (
                            <div className="text-xs text-amber-700">n&apos;est plus « retenu » aujourd&apos;hui</div>
                          )}
                        </td>
                        <td className="px-4 py-2 text-zinc-700">{m.telephone || "—"}</td>
                        <td className="px-4 py-2 text-zinc-700">
                          {m.email ?? <span className="italic text-amber-700">aucune adresse</span>}
                        </td>
                        <td className="px-4 py-2 text-center font-semibold">{formatNote(m.note)}</td>
                        <td className="px-4 py-2 text-xs">
                          {m.ancienGroupe !== null && m.aPrevenir ? (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800" title={m.send_error ?? undefined}>
                              ↻ nouveau créneau à envoyer (était groupe {m.ancienGroupe}){m.send_error ? " · dernier essai en échec" : ""}
                            </span>
                          ) : m.ancienGroupe !== null ? (
                            <span className="rounded-full bg-zinc-100 px-2 py-0.5 font-medium text-zinc-600">
                              déplacé(e) depuis le groupe {m.ancienGroupe}{m.rsvp === "non" ? " · absent(e), non prévenu(e)" : " · sans email"}
                            </span>
                          ) : m.sent_at ? (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800">
                              {m.maj_at ? `✉️ nouveau créneau envoyé le ${dateHeure(m.maj_at)}` : `✉️ envoyée le ${dateHeure(m.sent_at)}`}
                            </span>
                          ) : m.send_error ? (
                            <span title={m.send_error} className="cursor-help rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-800">
                              ✖ échec — survolez pour le détail
                            </span>
                          ) : m.email ? (
                            <span className="rounded-full bg-zinc-100 px-2 py-0.5 font-medium text-zinc-700">à envoyer</span>
                          ) : (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">à contacter autrement</span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-xs">
                          {m.rsvp === "oui" ? (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800" title={m.rsvp_at ? `Répondu le ${dateHeure(m.rsvp_at)}` : undefined}>
                              ✔ présent(e)
                            </span>
                          ) : m.rsvp === "non" ? (
                            <span className="rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-800" title={m.rsvp_at ? `Répondu le ${dateHeure(m.rsvp_at)}` : undefined}>
                              ✖ absent(e)
                            </span>
                          ) : m.sent_at ? (
                            <span className="text-zinc-400">sans réponse</span>
                          ) : (
                            <span className="text-zinc-300">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          ))}
        </div>
      )}

      {vue.groupes.length === 0 && !aPlanifier && (
        <p className="text-sm text-zinc-500">Le planning est vide : aucun candidat retenu n&apos;a pu être placé.</p>
      )}
    </div>
  );
}

function Stat({ label, value, pct, className }: { label: string; value: number; pct: number; className: string }) {
  return (
    <div className={`rounded-xl border px-4 py-3 ${className}`}>
      <div className="text-xs font-medium uppercase tracking-wide opacity-80">{label}</div>
      <div className="mt-1 flex items-baseline gap-2">
        <span className="text-2xl font-bold">{value}</span>
        <span className="text-xs opacity-70">{pct} %</span>
      </div>
    </div>
  );
}
