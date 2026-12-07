import Link from "next/link";
import { EnvoyerGroupeForm, PlanifierForm, TestConvocationForm } from "@/components/ConvocationForms";
import { requireAdmin } from "@/lib/auth";
import { getPlanning } from "@/lib/convocations";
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
  const totalSansEmail = vue.groupes.reduce((n, g) => n + g.sansEmail, 0);
  const aPlanifier = vue.plannedAt === null || vue.nonPlanifies > 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/admin" className="text-sm text-zinc-500 hover:underline">← Retour aux candidats</Link>
          <h1 className="mt-1 text-2xl font-bold text-zinc-900">Convocations aux entretiens</h1>
          <p className="text-sm text-zinc-600">
            Les candidats « Retenu en priorité » sont répartis par note décroissante en groupes de {TAILLE_GROUPE}, un créneau de 1h30 par
            groupe, sur {JOURS_ENTRETIEN.map((j) => j.label).join(" et ")} ({vue.capacite} places).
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

      {vue.groupes.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-base font-semibold text-zinc-900">3. Groupes et envoi des convocations</h2>
          {vue.groupes.map((g) => (
            <section key={g.numero} className="rounded-2xl border border-zinc-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-zinc-100 px-5 py-4">
                <div>
                  <h3 className="text-base font-semibold text-zinc-900">
                    Groupe {g.numero} <span className="font-normal text-zinc-500">·</span> {g.jour}{" "}
                    <span className="font-normal text-zinc-500">·</span> {heure(g.debut)} – {heure(g.fin)}
                  </h3>
                  <p className="text-xs text-zinc-500">
                    {g.membres.length} candidat(s) · <span className="text-emerald-700">{g.envoyes} convoqué(s)</span> ·{" "}
                    {g.aEnvoyer} à convoquer
                    {g.echecs ? <span className="text-red-700"> · {g.echecs} échec(s)</span> : null}
                    {g.sansEmail ? <span className="text-amber-700"> · {g.sansEmail} sans email</span> : null}
                  </p>
                </div>
                <EnvoyerGroupeForm groupe={g.numero} aEnvoyer={g.aEnvoyer} envoyes={g.envoyes} desactive={missing.length > 0} />
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-zinc-50 text-xs uppercase tracking-wide text-zinc-500">
                    <tr>
                      <th className="px-4 py-2 text-center">N°</th>
                      <th className="px-4 py-2">Candidat</th>
                      <th className="px-4 py-2">Téléphone</th>
                      <th className="px-4 py-2">Email</th>
                      <th className="px-4 py-2 text-center">Note /10</th>
                      <th className="px-4 py-2">Convocation</th>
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
                          {m.sent_at ? (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800">
                              ✉️ envoyée le {dateHeure(m.sent_at)}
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
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ))}
        </div>
      )}

      {vue.groupes.length === 0 && !aPlanifier && (
        <p className="text-sm text-zinc-500">Le planning est vide : aucun candidat retenu n&apos;a pu être placé.</p>
      )}
    </div>
  );
}
