"use client";

import { useActionState } from "react";
import { login, type FormState } from "@/lib/admin-actions";

export function LoginForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(login, null);
  return (
    <form action={action} className="mt-4 space-y-3">
      <input
        type="password"
        name="password"
        required
        autoFocus
        placeholder="Mot de passe"
        className="w-full rounded-xl border border-zinc-300 px-4 py-2.5 text-zinc-900 outline-none ring-emerald-500 focus:ring-2"
      />
      {state && !state.ok && <p className="text-sm text-red-600">{state.message}</p>}
      <button
        disabled={pending}
        className="w-full rounded-xl bg-zinc-900 px-4 py-2.5 font-semibold text-white disabled:opacity-60"
      >
        {pending ? "Connexion…" : "Se connecter"}
      </button>
    </form>
  );
}
