"use client";

import { useActionState } from "react";
import {
  envoyerConvocationTest,
  envoyerConvocations,
  planifierEntretiens,
  type ConvocationState,
} from "@/lib/admin-actions";

/** Message de résultat d'une action (succès en vert, problème en rouge, avec détails). */
function Feedback({ state }: { state: ConvocationState }) {
  if (!state) return null;
  return (
    <div className={`text-sm ${state.ok ? "text-emerald-700" : "text-red-700"}`}>
      <p>{state.message}</p>
      {state.details && state.details.length > 0 && (
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-zinc-600">
          {state.details.map((d, i) => (
            <li key={i}>{d}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Bouton « Générer / Mettre à jour le planning ». */
export function PlanifierForm({ dejaPlanifie }: { dejaPlanifie: boolean }) {
  const [state, action, pending] = useActionState<ConvocationState, FormData>(planifierEntretiens, null);
  return (
    <form action={action} className="space-y-2">
      <button
        disabled={pending}
        className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-800 disabled:opacity-60"
      >
        {pending ? "Calcul en cours…" : dejaPlanifie ? "Mettre à jour le planning" : "Générer le planning"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

/** Bouton d'envoi des convocations d'un groupe, avec suivi pendant l'envoi. */
export function EnvoyerGroupeForm({
  groupe,
  aEnvoyer,
  envoyes,
  desactive = false,
}: {
  groupe: number;
  aEnvoyer: number;
  envoyes: number;
  /** Vrai si l'envoi est impossible (configuration email manquante). */
  desactive?: boolean;
}) {
  const [state, action, pending] = useActionState<ConvocationState, FormData>(envoyerConvocations, null);
  const rienAEnvoyer = aEnvoyer === 0;
  if (desactive) {
    return (
      <button disabled className="cursor-not-allowed rounded-lg bg-zinc-300 px-4 py-2 text-sm font-semibold text-white">
        Envoi impossible : configuration email manquante
      </button>
    );
  }
  return (
    <form action={action} className="flex flex-col items-end gap-2">
      <input type="hidden" name="groupe" value={groupe} />
      <div className="flex flex-wrap items-center gap-2">
        {envoyes > 0 && rienAEnvoyer && (
          <button
            name="forcer"
            value="1"
            disabled={pending}
            onClick={(e) => {
              if (!window.confirm(`Renvoyer la convocation aux ${envoyes} candidat(s) du groupe ${groupe} qui l'ont déjà reçue ?`)) e.preventDefault();
            }}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-700 hover:bg-zinc-50 disabled:opacity-60"
          >
            Renvoyer à tous
          </button>
        )}
        <button
          disabled={pending || rienAEnvoyer}
          onClick={(e) => {
            if (!window.confirm(`Envoyer ${aEnvoyer} convocation(s) aux candidats du groupe ${groupe} ?`)) e.preventDefault();
          }}
          className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? "Envoi en cours… ne fermez pas la page" : rienAEnvoyer ? "Convocations envoyées ✓" : `Envoyer ${aEnvoyer} convocation(s)`}
        </button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

/** Envoi d'un exemple de convocation à une adresse de contrôle. */
export function TestConvocationForm({ groupes }: { groupes: number[] }) {
  const [state, action, pending] = useActionState<ConvocationState, FormData>(envoyerConvocationTest, null);
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block text-xs font-medium text-zinc-600">
          Votre adresse
          <input
            type="email"
            name="email"
            required
            placeholder="vous@exemple.com"
            className="mt-1 block w-64 rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-900"
          />
        </label>
        {groupes.length > 0 && (
          <label className="block text-xs font-medium text-zinc-600">
            Exemple du groupe
            <select name="groupe" className="mt-1 block rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-900">
              {groupes.map((g) => (
                <option key={g} value={g}>
                  Groupe {g}
                </option>
              ))}
            </select>
          </label>
        )}
        <button
          disabled={pending}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-60"
        >
          {pending ? "Envoi…" : "M'envoyer un exemple"}
        </button>
      </div>
      <Feedback state={state} />
    </form>
  );
}
