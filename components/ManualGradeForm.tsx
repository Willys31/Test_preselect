"use client";

import { useActionState } from "react";
import { saveManualGrades, type FormState } from "@/lib/admin-actions";
import { OPEN_QUESTIONS, type OpenQuestionId, type OpenScore } from "@/lib/test-content";

type Props = {
  candidateId: string;
  current: Partial<Record<OpenQuestionId, { score: OpenScore; note?: string }>>;
};

export function ManualGradeForm({ candidateId, current }: Props) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveManualGrades, null);
  return (
    <form action={action} className="space-y-4">
      <input type="hidden" name="candidateId" value={candidateId} />
      {OPEN_QUESTIONS.map((q) => (
        <div key={q.id} className="grid gap-2 sm:grid-cols-[6rem_1fr]">
          <label className="text-sm font-medium text-zinc-800">
            {q.id.toUpperCase()}
            <select
              name={`score_${q.id}`}
              defaultValue={current[q.id] ? String(current[q.id]!.score) : ""}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-2 py-1.5 text-sm"
            >
              <option value="">IA</option>
              <option value="1">1</option>
              <option value="0.5">0,5</option>
              <option value="0">0</option>
            </select>
          </label>
          <label className="text-sm text-zinc-600">
            Remarque (facultatif)
            <input
              name={`note_${q.id}`}
              defaultValue={current[q.id]?.note ?? ""}
              className="mt-1 w-full rounded-lg border border-zinc-300 px-2 py-1.5 text-sm"
            />
          </label>
        </div>
      ))}
      <div className="flex items-center gap-3">
        <button
          disabled={pending}
          className="rounded-xl bg-zinc-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
        >
          {pending ? "Enregistrement…" : "Enregistrer les notes manuelles"}
        </button>
        {state?.message && (
          <span className={`text-sm ${state.ok ? "text-emerald-700" : "text-red-600"}`}>{state.message}</span>
        )}
      </div>
      <p className="text-xs text-zinc-500">
        Laissez « IA » pour conserver la note proposée par la notation automatique. Une note manuelle prime toujours
        sur la note IA.
      </p>
    </form>
  );
}
