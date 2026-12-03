import { saveDeadline } from "@/lib/admin-actions";
import { formatClosesAt, isClosed, isoToLocalInput } from "@/lib/deadline";

/**
 * Réglage de la date limite du test depuis l'espace correcteur.
 * Composant serveur : le formulaire appelle directement l'action.
 */
export function DeadlineForm({ closesAt }: { closesAt: string | null }) {
  const closed = isClosed(closesAt);
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-zinc-900">Date limite du test</h2>
          <p className="mt-0.5 text-sm text-zinc-600">
            {closesAt
              ? closed
                ? `Test clos depuis le ${formatClosesAt(closesAt)}. Les liens affichent « Test clos » ; les tests déjà commencés restent valables.`
                : `Les candidats peuvent commencer le test jusqu'au ${formatClosesAt(closesAt)} (heure d'Abidjan). Un test commencé avant cette heure peut être terminé.`
              : "Aucune date limite : les liens restent ouverts tant que vous n'en fixez pas une."}
          </p>
        </div>
        <form action={saveDeadline} className="flex flex-wrap items-end gap-2">
          <label className="block text-xs font-medium text-zinc-600">
            Jusqu&apos;au (heure d&apos;Abidjan)
            <input
              type="datetime-local"
              name="closesAt"
              required
              defaultValue={isoToLocalInput(closesAt)}
              className="mt-1 block rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-900"
            />
          </label>
          <button
            name="action"
            value="save"
            className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-800"
          >
            Enregistrer
          </button>
          {closesAt && (
            <button
              name="action"
              value="clear"
              formNoValidate
              className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-50"
            >
              Retirer la limite
            </button>
          )}
        </form>
      </div>
    </section>
  );
}
