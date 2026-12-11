import type { Metadata } from "next";
import { repondrePresence } from "@/lib/candidate-actions";
import { findConvocationByRsvpToken, jourRelance } from "@/lib/convocations";
import { heure } from "@/lib/entretiens";

export const metadata: Metadata = {
  title: "Confirmation de présence — Elite Experience",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/**
 * Page ouverte par les boutons « Je confirme ma présence » / « Je ne pourrai pas venir »
 * de l'email de convocation. La réponse est enregistrée au clic sur le bouton de la page
 * (et non à l'ouverture du lien, que certaines messageries visitent automatiquement).
 */
export default async function PresencePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ r?: string; merci?: string }>;
}) {
  const [{ token }, { r, merci }] = await Promise.all([params, searchParams]);
  const conv = await findConvocationByRsvpToken(decodeURIComponent(token));
  const choix = r === "oui" || r === "non" ? r : null;

  if (!conv) {
    return (
      <Shell>
        <Card title="Lien invalide">
          Ce lien de confirmation n&apos;est pas reconnu. Ouvrez-le depuis l&apos;email de convocation que vous avez reçu, ou
          contactez le recruteur en répondant à cet email.
        </Card>
      </Shell>
    );
  }

  const reponse = conv.rsvp;
  // Session de rattrapage : le créneau n'est attribué qu'à la confirmation, dans l'ordre des réponses.
  const relance = jourRelance();
  const rattrapage = conv.date === relance.date;
  const enAttente = rattrapage && conv.attente;

  return (
    <Shell>
      <div className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <p className="text-sm text-zinc-600">{conv.nom ? `Bonjour ${conv.nom},` : "Bonjour,"}</p>
        <h2 className="mt-2 text-xl font-semibold text-zinc-900">Votre entretien</h2>
        <ul className="mt-3 space-y-1 text-zinc-800">
          {enAttente ? (
            <>
              <li>
                📅 <strong>{conv.jour}</strong>
              </li>
              <li>⏱️ Dès que vous confirmez votre présence, votre horaire s&apos;affiche ici et vous est confirmé par email.</li>
            </>
          ) : (
            <>
              <li>
                📅 <strong>{conv.jour}</strong>, de <strong>{heure(conv.debut)}</strong> à <strong>{heure(conv.fin)}</strong>
              </li>
              <li>👥 Groupe {conv.groupe}</li>
            </>
          )}
          <li>📍 Rue J 4, Cocody 2 Plateaux Vallon, non loin de SNEDAI Groupe</li>
        </ul>

        {merci === "1" && reponse && (
          <div className={`mt-5 rounded-xl border px-4 py-3 text-sm ${reponse === "oui" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
            {reponse === "oui" && rattrapage && !conv.attente
              ? `Merci, votre présence est confirmée : votre créneau est le ${conv.jour} de ${heure(conv.debut)} à ${heure(conv.fin)}. Un email de confirmation vous est envoyé. Pensez à votre CV imprimé et à arriver 15 minutes avant l'heure.`
              : reponse === "oui" && rattrapage
                ? "Merci, votre présence est enregistrée. Tous les créneaux sont déjà complets : nous revenons vers vous très vite pour vous proposer un horaire."
                : reponse === "oui"
                  ? "Merci, votre présence est confirmée. Pensez à votre CV imprimé et à arriver 15 minutes avant l'heure."
                  : "Merci de nous avoir prévenus : votre absence est enregistrée. Si votre situation change, vous pouvez modifier votre réponse ci-dessous."}
          </div>
        )}

        {conv.closes ? (
          <p className="mt-5 text-sm text-zinc-600">La date de l&apos;entretien est passée : il n&apos;est plus possible de répondre ici.</p>
        ) : (
          <form action={repondrePresence} className="mt-6">
            <input type="hidden" name="token" value={token} />
            <p className="text-sm font-medium text-zinc-900">
              {reponse
                ? `Votre réponse actuelle : ${reponse === "oui" ? "présent(e)" : "absent(e)"}. Vous pouvez la modifier :`
                : choix
                  ? "Cliquez sur le bouton pour enregistrer votre réponse :"
                  : "Serez-vous présent(e) ?"}
            </p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <button
                name="reponse"
                value="oui"
                className={`rounded-xl px-5 py-3 text-sm font-semibold ${
                  (choix ?? reponse) === "non"
                    ? "border border-emerald-600 bg-white text-emerald-700 hover:bg-emerald-50"
                    : "bg-emerald-700 text-white hover:bg-emerald-800"
                }`}
              >
                ✔ Je confirme ma présence
              </button>
              <button
                name="reponse"
                value="non"
                className={`rounded-xl px-5 py-3 text-sm font-semibold ${
                  (choix ?? reponse) === "non"
                    ? "bg-red-700 text-white hover:bg-red-800"
                    : "border border-red-600 bg-white text-red-700 hover:bg-red-50"
                }`}
              >
                ✖ Je ne pourrai pas venir
              </button>
            </div>
          </form>
        )}
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 py-6 sm:py-10">
      <header className="mb-6 text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Elite Experience</p>
        <h1 className="mt-1 text-lg font-bold text-zinc-900 sm:text-2xl">Convocation à l&apos;entretien</h1>
        <p className="mt-1 text-xs text-zinc-500 sm:text-sm">Formation en alternance — Conseiller de vente</p>
      </header>
      {children}
    </main>
  );
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-6 text-center shadow-sm">
      <h2 className="text-xl font-semibold text-zinc-900">{title}</h2>
      <p className="mt-2 text-zinc-600">{children}</p>
    </div>
  );
}
