"use client";

import { useActionState } from "react";
import {
  envoyerConvocationTest,
  envoyerConvocations,
  planifierEntretiens,
  reorganiserEntretiens,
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

/** Bouton « Réorganiser selon les réponses » : confirmés d'abord, puis sans réponse, puis absents. */
export function ReorganiserForm({ aPrevenir }: { aPrevenir: number }) {
  const [state, action, pending] = useActionState<ConvocationState, FormData>(reorganiserEntretiens, null);
  return (
    <form action={action} className="space-y-2">
      <button
        disabled={pending}
        onClick={(e) => {
          const msg =
            "Réorganiser les groupes selon les réponses ?\n\nLes candidats qui ont confirmé passent dans les premiers groupes, puis ceux sans réponse, puis les absents." +
            (aPrevenir ? `\n\n${aPrevenir} candidat(s) déjà convoqué(s) changeront de créneau : il faudra leur envoyer le nouveau créneau depuis leur groupe.` : "");
          if (!window.confirm(msg)) e.preventDefault();
        }}
        className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-semibold text-white hover:bg-zinc-800 disabled:opacity-60"
      >
        {pending ? "Réorganisation en cours…" : "Réorganiser selon les réponses"}
      </button>
      <Feedback state={state} />
    </form>
  );
}

/** Bouton d'envoi des emails d'un groupe (convocations et nouveaux créneaux), avec suivi pendant l'envoi. */
export function EnvoyerGroupeForm({
  groupe,
  aEnvoyer,
  aPrevenir = 0,
  envoyes,
  desactive = false,
}: {
  groupe: number;
  /** Convocations à envoyer (jamais reçues). */
  aEnvoyer: number;
  /** Emails « nouveau créneau » à envoyer (convoqués déplacés). */
  aPrevenir?: number;
  envoyes: number;
  /** Vrai si l'envoi est impossible (configuration email manquante). */
  desactive?: boolean;
}) {
  const [state, action, pending] = useActionState<ConvocationState, FormData>(envoyerConvocations, null);
  const total = aEnvoyer + aPrevenir;
  const rienAEnvoyer = total === 0;
  const detail = [
    ...(aEnvoyer ? [`${aEnvoyer} convocation(s)`] : []),
    ...(aPrevenir ? [`${aPrevenir} nouveau(x) créneau(x)`] : []),
  ].join(" et ");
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
            if (!window.confirm(`Envoyer ${detail} aux candidats du groupe ${groupe} ?`)) e.preventDefault();
          }}
          className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending
            ? "Envoi en cours… ne fermez pas la page"
            : rienAEnvoyer
              ? "Tout est envoyé ✓"
              : aEnvoyer && !aPrevenir
                ? `Envoyer ${aEnvoyer} convocation(s)`
                : !aEnvoyer && aPrevenir
                  ? `Envoyer ${aPrevenir} nouveau(x) créneau(x)`
                  : `Envoyer ${total} emails (${detail})`}
        </button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

/** Envoi d'un exemple d'email (convocation ou nouveau créneau) à une adresse de contrôle. */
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
        <label className="block text-xs font-medium text-zinc-600">
          Email
          <select name="type" className="mt-1 block rounded-lg border border-zinc-300 px-3 py-2 text-sm text-zinc-900">
            <option value="convocation">Convocation</option>
            <option value="nouveau-creneau">Nouveau créneau (après réorganisation)</option>
          </select>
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
