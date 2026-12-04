import { saveQuotaSetting } from "@/lib/admin-actions";
import type { QuotaStatus } from "@/lib/quota";

/**
 * Réglage du nombre de personnes à recruter depuis l'espace correcteur.
 * Dès que ce nombre de candidats retenus est atteint, les démarrages sont bloqués.
 */
export function QuotaForm({ status }: { status: QuotaStatus }) {
  const { quota, retained, reached } = status;
  const remaining = quota === null ? null : Math.max(0, quota - retained);
  const pct = quota === null ? 0 : Math.min(100, Math.round((retained / quota) * 100));
  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold text-zinc-900">Places à pourvoir</h2>
          <p className="mt-0.5 text-sm text-zinc-600">
            {quota === null
              ? "Aucun quota : le test reste ouvert jusqu'à la date limite, quel que soit le nombre de retenus."
              : reached
                ? `Quota atteint : ${retained} candidat(s) retenu(s) sur ${quota} place(s). Les liens non ouverts affichent « Test clos » ; les tests déjà commencés restent valables.`
                : `${retained} candidat(s) retenu(s) sur ${quota} place(s) — ${remaining} restante(s). Au ${quota}e retenu, plus aucun test ne pourra être commencé.`}
          </p>
          {quota !== null && (
            <div className="mt-3 h-2 w-full max-w-md overflow-hidden rounded-full bg-zinc-100">
              <div
                className={`h-full rounded-full ${reached ? "bg-red-500" : pct >= 80 ? "bg-amber-500" : "bg-emerald-500"}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          )}
        </div>
        <form action={saveQuotaSetting} className="flex flex-wrap items-end gap-2">
          <label className="block text-xs font-medium text-zinc-600">
            Nombre de personnes à recruter
            <input
              type="number"
              name="quota"
              min={1}
              max={100000}
              step={1}
              required
              defaultValue={quota ?? ""}
              className="mt-1 block w-32 rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-900"
            />
          </label>
          <button
            name="action"
            value="save"
            className="rounded-lg bg-zinc-900 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-800"
          >
            Enregistrer
          </button>
          {quota !== null && (
            <button
              name="action"
              value="clear"
              formNoValidate
              className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-50"
            >
              Retirer le quota
            </button>
          )}
        </form>
      </div>
    </section>
  );
}
