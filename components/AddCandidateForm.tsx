"use client";

import { useActionState, useState } from "react";
import { createCandidate, importCandidates, type FormState } from "@/lib/admin-actions";
import { whatsappLink } from "@/lib/phone";
import { CopyLinkButton } from "./CopyLinkButton";

function inviteMessage(name: string, link: string) {
  return `Bonjour ${name}, voici votre lien personnel pour le test de présélection (Formation en alternance Vente BtoC — Elite Experience / Groupe Zino) : ${link}\nDurée : 10 minutes, une seule tentative. Restez bien sur la page jusqu'à la fin. Bonne chance !`;
}

export function AddCandidateForm({ baseUrl }: { baseUrl: string }) {
  const [mode, setMode] = useState<"single" | "bulk">("single");
  const [single, singleAction, singlePending] = useActionState<FormState, FormData>(createCandidate, null);
  const [bulk, bulkAction, bulkPending] = useActionState<FormState, FormData>(importCandidates, null);
  const state = mode === "single" ? single : bulk;

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-zinc-900">Ajouter des candidats</h2>
        <div className="flex rounded-lg border border-zinc-200 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setMode("single")}
            className={`rounded-md px-2.5 py-1 ${mode === "single" ? "bg-zinc-900 text-white" : "text-zinc-600"}`}
          >
            Un par un
          </button>
          <button
            type="button"
            onClick={() => setMode("bulk")}
            className={`rounded-md px-2.5 py-1 ${mode === "bulk" ? "bg-zinc-900 text-white" : "text-zinc-600"}`}
          >
            Import en masse
          </button>
        </div>
      </div>

      {mode === "single" ? (
        <form action={singleAction} className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
          <input
            name="name"
            required
            placeholder="Nom et prénom"
            className="rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none ring-emerald-500 focus:ring-2"
          />
          <input
            name="phone"
            required
            placeholder="Téléphone / WhatsApp (ex. 07 00 00 00 00)"
            className="rounded-xl border border-zinc-300 px-3 py-2 text-sm outline-none ring-emerald-500 focus:ring-2"
          />
          <button
            disabled={singlePending}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {singlePending ? "Ajout…" : "Générer le lien"}
          </button>
        </form>
      ) : (
        <form action={bulkAction} className="mt-4 space-y-3">
          <textarea
            name="lines"
            required
            rows={5}
            placeholder={"Une ligne par candidat : Nom ; Téléphone\nAminata Koné ; 07 00 00 00 00\nKoffi Yao ; +225 05 00 00 00 00"}
            className="w-full rounded-xl border border-zinc-300 px-3 py-2 font-mono text-sm outline-none ring-emerald-500 focus:ring-2"
          />
          <button
            disabled={bulkPending}
            className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
          >
            {bulkPending ? "Import…" : "Importer et générer les liens"}
          </button>
        </form>
      )}

      {state?.message && (
        <p className={`mt-3 text-sm ${state.ok ? "text-emerald-700" : "text-red-600"}`}>{state.message}</p>
      )}

      {state?.created && state.created.length > 0 && (
        <ul className="mt-3 divide-y divide-zinc-100 rounded-xl border border-zinc-200">
          {state.created.map((c) => {
            const link = `${baseUrl}/t/${c.token}`;
            return (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                <div>
                  <span className="font-medium text-zinc-900">{c.name}</span>
                  <span className="ml-2 text-zinc-500">{c.phone}</span>
                  <div className="font-mono text-xs text-zinc-500">{link}</div>
                </div>
                <div className="flex gap-2">
                  <CopyLinkButton text={link} />
                  <a
                    href={whatsappLink(c.phone, inviteMessage(c.name, link))}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                  >
                    Envoyer via WhatsApp
                  </a>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
