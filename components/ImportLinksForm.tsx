"use client";

import { useActionState, useState } from "react";
import { createLinks, type FormState } from "@/lib/admin-actions";
import { CopyLinkButton } from "./CopyLinkButton";

export function ImportLinksForm({ baseUrl }: { baseUrl: string }) {
  const [mode, setMode] = useState<"emails" | "count">("emails");
  const [state, action, pending] = useActionState<FormState, FormData>(createLinks, null);
  const inputClass =
    "w-full rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none ring-emerald-500 focus:ring-2";

  const produced = state?.ok ? [...(state.existing ?? []), ...(state.created ?? [])] : [];
  const csvHref = state?.ok
    ? `/admin/liens?${new URLSearchParams(state.batch ? { lot: state.batch } : { ids: produced.map((c) => c.id).join(",") })}`
    : null;

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-zinc-900">Générer des liens uniques</h2>
          <p className="text-xs text-zinc-500">
            Un lien par candidat, à envoyer depuis votre outil de mailing. Le candidat saisit lui-même son nom et son
            numéro au démarrage.
          </p>
        </div>
        <div className="flex rounded-lg border border-zinc-200 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setMode("emails")}
            className={`rounded-md px-2.5 py-1 ${mode === "emails" ? "bg-zinc-900 text-white" : "text-zinc-600"}`}
          >
            Depuis une liste d&apos;emails
          </button>
          <button
            type="button"
            onClick={() => setMode("count")}
            className={`rounded-md px-2.5 py-1 ${mode === "count" ? "bg-zinc-900 text-white" : "text-zinc-600"}`}
          >
            Liens anonymes
          </button>
        </div>
      </div>

      <form action={action} className="mt-4 space-y-3">
        <input type="hidden" name="mode" value={mode} />
        {mode === "emails" ? (
          <textarea
            name="emails"
            required
            rows={6}
            placeholder={"Collez la colonne des emails (un par ligne) :\naminata@example.com\nkoffi@example.com"}
            className={`${inputClass} font-mono`}
          />
        ) : (
          <label className="block text-sm text-zinc-700">
            Nombre de liens à générer
            <input name="count" type="number" min={1} max={5000} defaultValue={500} required className={`${inputClass} mt-1 max-w-xs`} />
          </label>
        )}
        <div className="flex flex-wrap items-end gap-3">
          <label className="block text-sm text-zinc-700">
            Nom du lot (facultatif)
            <input name="batch" placeholder="Ex. Vague 1 — décembre" className={`${inputClass} mt-1 w-64`} />
          </label>
          <button
            disabled={pending}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {pending ? "Génération…" : "Générer les liens"}
          </button>
        </div>
      </form>

      {state?.message && (
        <p className={`mt-3 text-sm ${state.ok ? "text-emerald-700" : "text-red-600"}`}>{state.message}</p>
      )}

      {state?.ok && produced.length > 0 && csvHref && (
        <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-emerald-900">
              <strong>{produced.length} lien(s)</strong> prêts. Téléchargez le CSV (colonnes <code>email;lien;lot</code>),
              importez-le dans votre outil de mailing comme attribut personnalisé et insérez la variable « lien » dans
              votre modèle d&apos;email.
            </p>
            <a
              href={csvHref}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              Télécharger le CSV
            </a>
          </div>
          <details className="mt-3 text-xs text-emerald-900">
            <summary className="cursor-pointer">Aperçu des liens</summary>
            <ul className="mt-2 max-h-56 divide-y divide-emerald-100 overflow-y-auto rounded-lg bg-white">
              {produced.slice(0, 200).map((c) => {
                const link = `${baseUrl}/t/${c.token}`;
                return (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
                    <span>
                      <span className="text-zinc-800">{c.email ?? "(anonyme)"}</span>
                      <span className="ml-2 font-mono text-zinc-500">{link}</span>
                    </span>
                    <CopyLinkButton text={link} label="Copier" />
                  </li>
                );
              })}
              {produced.length > 200 && (
                <li className="px-3 py-1.5 text-zinc-500">… et {produced.length - 200} autres dans le CSV.</li>
              )}
            </ul>
          </details>
        </div>
      )}
    </section>
  );
}
