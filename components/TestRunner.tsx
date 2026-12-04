"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { startTest, submitTest, type SubmitPayload } from "@/lib/candidate-actions";
import {
  MAX_TAB_SWITCHES,
  QUESTIONS,
  TEST_DURATION_SECONDS,
  type Answers,
  type QuestionId,
} from "@/lib/test-content";

type Phase = "intro" | "starting" | "running" | "submitting" | "done" | "error";

type Props = {
  token: string;
  candidateName: string | null;
  initialStartedAt: string | null;
  serverNow: string;
  /** Date limite formatée (heure d'Abidjan), null si aucune. */
  closesAtLabel?: string | null;
  /** Vrai si le nombre de places est limité : le test peut être clos avant la date limite. */
  limitedPlaces?: boolean;
};

const PART_OF: Record<string, string> = {
  q1: "Partie 1 — Logique et bon sens",
  q2: "Partie 1 — Logique et bon sens",
  q3: "Partie 1 — Logique et bon sens",
  q4: "Partie 2 — Savoir-être",
  q5: "Partie 2 — Savoir-être",
  q6: "Partie 2 — Savoir-être",
  q7: "Partie 3 — Vente BtoC",
  q8: "Partie 3 — Vente BtoC",
  q9: "Partie 3 — Vente BtoC",
  q10: "Partie 3 — Vente BtoC",
};

function storageKey(token: string) {
  return `preselect:${token}`;
}

function loadSaved(token: string): { answers: Answers; index: number; tabSwitches: number } | null {
  try {
    const raw = window.localStorage.getItem(storageKey(token));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { answers?: Answers; index?: number; tabSwitches?: number };
    return {
      answers: parsed.answers ?? {},
      index: Math.min(Math.max(parsed.index ?? 0, 0), QUESTIONS.length - 1),
      tabSwitches: parsed.tabSwitches ?? 0,
    };
  } catch {
    return null;
  }
}

function formatTime(sec: number) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function TestRunner({ token, candidateName, initialStartedAt, serverNow, closesAtLabel = null, limitedPlaces = false }: Props) {
  const [phase, setPhase] = useState<Phase>(initialStartedAt ? "running" : "intro");
  const [startedAt, setStartedAt] = useState<string | null>(initialStartedAt);
  const [name, setName] = useState(candidateName ?? "");
  const [phone, setPhone] = useState("");
  const [identityError, setIdentityError] = useState<{ field?: "name" | "phone"; message: string } | null>(null);
  const [answers, setAnswers] = useState<Answers>({});
  const [index, setIndex] = useState(0);
  const [tabSwitches, setTabSwitches] = useState(0);
  const [remaining, setRemaining] = useState(TEST_DURATION_SECONDS);
  const [warning, setWarning] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autoSubmitted, setAutoSubmitted] = useState(false);

  // Décalage horloge serveur / navigateur, pour ancrer le chronomètre sur le serveur.
  const clockOffset = useRef(0);
  const clockSynced = useRef(false);
  const submittingRef = useRef(false);
  const lastSwitchRef = useRef(0);
  const answersRef = useRef<Answers>({});
  const tabSwitchesRef = useRef(0);
  const indexRef = useRef(0);

  const deadline = useMemo(
    () => (startedAt ? new Date(startedAt).getTime() + TEST_DURATION_SECONDS * 1000 : null),
    [startedAt],
  );

  const persist = useCallback(
    (next: { answers?: Answers; index?: number; tabSwitches?: number }) => {
      try {
        window.localStorage.setItem(
          storageKey(token),
          JSON.stringify({
            answers: next.answers ?? answersRef.current,
            index: next.index ?? indexRef.current,
            tabSwitches: next.tabSwitches ?? tabSwitchesRef.current,
          }),
        );
      } catch {
        // stockage indisponible : on continue sans sauvegarde locale
      }
    },
    [token],
  );

  const doSubmit = useCallback(
    async (auto: boolean) => {
      if (submittingRef.current) return;
      submittingRef.current = true;
      setAutoSubmitted(auto);
      setPhase("submitting");
      const payload: SubmitPayload = {
        answers: answersRef.current as Record<string, string>,
        tabSwitches: tabSwitchesRef.current,
        auto,
      };
      const res = await submitTest(token, payload);
      if (res.ok) {
        try {
          window.localStorage.removeItem(storageKey(token));
        } catch {
          // ignore
        }
        setPhase("done");
      } else {
        submittingRef.current = false;
        setError(res.error);
        setPhase("error");
      }
    },
    [token],
  );

  // Restauration après rechargement de page (le test avait déjà démarré) :
  // synchronisation depuis le stockage local du navigateur, uniquement au montage.
  useEffect(() => {
    if (!initialStartedAt) return;
    const saved = loadSaved(token);
    if (!saved) return;
    answersRef.current = saved.answers;
    tabSwitchesRef.current = saved.tabSwitches;
    indexRef.current = saved.index;
    /* eslint-disable react-hooks/set-state-in-effect -- lecture initiale de localStorage */
    setAnswers(saved.answers);
    setIndex(saved.index);
    setTabSwitches(saved.tabSwitches);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [initialStartedAt, token]);

  // Chronomètre : envoi automatique à 0.
  useEffect(() => {
    if (phase !== "running" || !deadline) return;
    if (!clockSynced.current) {
      clockOffset.current = new Date(serverNow).getTime() - Date.now();
      clockSynced.current = true;
    }
    const tick = () => {
      const now = Date.now() + clockOffset.current;
      const left = Math.max(0, Math.ceil((deadline - now) / 1000));
      setRemaining(left);
      if (left <= 0) void doSubmit(true);
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [phase, deadline, doSubmit, serverNow]);

  // Anti-triche : retour arrière bloqué, fermeture signalée, sortie d'onglet comptée.
  useEffect(() => {
    if (phase !== "running") return;

    window.history.pushState(window.history.state, "", window.location.href);
    const onPop = () => {
      window.history.pushState(window.history.state, "", window.location.href);
      setWarning("Le retour arrière est désactivé pendant le test.");
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    const registerSwitch = () => {
      const now = Date.now();
      if (now - lastSwitchRef.current < 1500) return;
      lastSwitchRef.current = now;
      const count = tabSwitchesRef.current + 1;
      tabSwitchesRef.current = count;
      setTabSwitches(count);
      persist({ tabSwitches: count });
      if (count >= MAX_TAB_SWITCHES) {
        void doSubmit(true);
      } else {
        setWarning(
          `Vous avez quitté l'onglet du test (${count}/${MAX_TAB_SWITCHES}). Au prochain changement d'onglet ou de fenêtre, vos réponses seront envoyées automatiquement.`,
        );
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") registerSwitch();
    };
    const onBlur = () => registerSwitch();

    window.addEventListener("popstate", onPop);
    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", onBlur);
    };
  }, [phase, persist, doSubmit]);

  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setIdentityError(null);
    setPhase("starting");
    const res = await startTest(token, { name, phone });
    if (!res.ok) {
      if (res.field) {
        setIdentityError({ field: res.field, message: res.error });
        setPhase("intro");
      } else {
        setError(res.error);
        setPhase("error");
      }
      return;
    }
    clockOffset.current = new Date(res.serverNow).getTime() - Date.now();
    clockSynced.current = true;
    setStartedAt(res.startedAt);
    setPhase("running");
  };

  const setAnswer = (id: QuestionId, value: string) => {
    const next = { ...answersRef.current, [id]: value };
    answersRef.current = next;
    setAnswers(next);
    persist({ answers: next });
  };

  const goNext = () => {
    if (index >= QUESTIONS.length - 1) {
      void doSubmit(false);
      return;
    }
    const next = index + 1;
    indexRef.current = next;
    setIndex(next);
    persist({ index: next });
    window.scrollTo({ top: 0 });
  };

  if (phase === "intro" || phase === "starting") {
    const inputClass =
      "mt-1 w-full rounded-xl border px-4 py-3 text-base text-zinc-900 outline-none ring-emerald-500 focus:ring-2";
    return (
      <Card>
        <h2 className="text-lg font-semibold text-zinc-900">Bienvenue,</h2>
        <p className="mt-2 text-zinc-700">
          Merci de lire attentivement les consignes ci-dessous, puis d&apos;indiquer votre identité avant de commencer.
        </p>
        <ul className="mt-4 space-y-2 text-sm text-zinc-700">
          <li className="flex gap-2"><span>⏱️</span><span>Durée : <strong>10 minutes</strong>. Le chronomètre démarre dès que vous cliquez sur « Commencer » et vos réponses sont envoyées automatiquement à la fin du temps.</span></li>
          <li className="flex gap-2"><span>📝</span><span>10 questions simples : 7 questions à choix unique et 3 questions courtes (1 à 2 phrases). Aucune connaissance produit et aucun calcul ne sont demandés.</span></li>
          <li className="flex gap-2"><span>➡️</span><span>Les questions s&apos;enchaînent une par une. <strong>Il n&apos;est pas possible de revenir en arrière</strong> : répondez avant de passer à la suivante.</span></li>
          <li className="flex gap-2"><span>🚫</span><span><strong>Restez sur cet onglet.</strong> Si vous quittez la page ou changez d&apos;onglet, un avertissement s&apos;affiche ; au deuxième changement, le test est envoyé automatiquement.</span></li>
          {closesAtLabel && (
            <li className="flex gap-2"><span>📅</span><span>Le test est ouvert <strong>jusqu&apos;au {closesAtLabel}</strong> (heure d&apos;Abidjan). Passé ce délai, il ne sera plus possible de le commencer.</span></li>
          )}
          {limitedPlaces && (
            <li className="flex gap-2"><span>🎯</span><span><strong>Le nombre de places est limité.</strong> Le test peut être clos avant la date limite dès que les profils recherchés sont réunis : ne tardez pas.</span></li>
          )}
          <li className="flex gap-2"><span>📱</span><span>Ce lien est personnel : dès que vous commencez, il est <strong>réservé à cet appareil</strong> et ne peut plus être ouvert ailleurs. Une seule tentative est autorisée par numéro de téléphone.</span></li>
        </ul>

        <form onSubmit={handleStart} className="mt-6 space-y-4">
          <label className="block text-sm font-medium text-zinc-800">
            Nom et prénom
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              autoComplete="name"
              placeholder="Ex. Aminata Koné"
              className={`${inputClass} ${identityError?.field === "name" ? "border-red-400" : "border-zinc-300"}`}
            />
          </label>
          <label className="block text-sm font-medium text-zinc-800">
            Numéro de téléphone / WhatsApp
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              required
              inputMode="tel"
              autoComplete="tel"
              placeholder="Ex. 07 00 00 00 00"
              className={`${inputClass} ${identityError?.field === "phone" ? "border-red-400" : "border-zinc-300"}`}
            />
          </label>
          {identityError && (
            <p role="alert" className="text-sm text-red-600">{identityError.message}</p>
          )}
          <button
            type="submit"
            disabled={phase === "starting"}
            className="w-full rounded-xl bg-emerald-600 px-4 py-3 text-base font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:opacity-60"
          >
            {phase === "starting" ? "Démarrage…" : "Commencer le test"}
          </button>
        </form>
      </Card>
    );
  }

  if (phase === "done") {
    return (
      <Card>
        <div className="text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-3xl">✓</div>
          <h2 className="mt-4 text-xl font-semibold text-zinc-900">Merci {name || candidateName || ""} !</h2>
          <p className="mt-2 text-zinc-700">
            Vos réponses ont bien été enregistrées
            {autoSubmitted ? " (envoi automatique)" : ""}. L&apos;équipe de recrutement d&apos;Elite Experience étudiera votre test et vous recontactera par téléphone ou WhatsApp.
          </p>
          <p className="mt-4 text-sm text-zinc-500">Vous pouvez fermer cette page.</p>
        </div>
      </Card>
    );
  }

  if (phase === "error") {
    return (
      <Card>
        <h2 className="text-lg font-semibold text-red-700">Une erreur est survenue</h2>
        <p className="mt-2 text-zinc-700">{error}</p>
        {startedAt && (
          <button
            onClick={() => void doSubmit(autoSubmitted)}
            className="mt-4 rounded-xl bg-zinc-900 px-4 py-2 font-medium text-white"
          >
            Réessayer l&apos;envoi
          </button>
        )}
      </Card>
    );
  }

  const question = QUESTIONS[index];
  const current = answers[question.id] ?? "";
  const canContinue = question.kind === "mcq" ? current !== "" : current.trim().length > 0;
  const isLast = index === QUESTIONS.length - 1;
  const urgent = remaining <= 60;

  return (
    <div className="flex flex-col gap-4">
      <div className="sticky top-0 z-10 -mx-4 bg-zinc-50/95 px-4 py-2 backdrop-blur">
        <div className="flex items-center justify-between rounded-xl border border-zinc-200 bg-white px-4 py-2 shadow-sm">
          <span className="text-sm text-zinc-600">
            Question <strong className="text-zinc-900">{index + 1}</strong> / {QUESTIONS.length}
          </span>
          <span
            className={`font-mono text-lg font-bold tabular-nums ${urgent ? "text-red-600" : "text-zinc-900"}`}
            aria-live="polite"
          >
            ⏱ {formatTime(remaining)}
          </span>
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
          <div
            className="h-full bg-emerald-500 transition-all"
            style={{ width: `${((index + 1) / QUESTIONS.length) * 100}%` }}
          />
        </div>
      </div>

      {warning && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900"
        >
          <span>⚠️ {warning}</span>
          <button onClick={() => setWarning(null)} className="font-semibold">OK</button>
        </div>
      )}

      <Card>
        <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">{PART_OF[question.id]}</p>
        <h2 className="mt-2 text-base font-semibold leading-relaxed text-zinc-900 sm:text-lg">
          {question.text}
        </h2>

        {question.kind === "mcq" ? (
          <div className="mt-4 space-y-2">
            {question.options.map((opt) => {
              const selected = current === opt.key;
              return (
                <label
                  key={opt.key}
                  className={`flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition ${
                    selected
                      ? "border-emerald-500 bg-emerald-50"
                      : "border-zinc-200 bg-white hover:border-zinc-300"
                  }`}
                >
                  <input
                    type="radio"
                    name={question.id}
                    value={opt.key}
                    checked={selected}
                    onChange={() => setAnswer(question.id, opt.key)}
                    className="mt-1 h-4 w-4 accent-emerald-600"
                  />
                  <span className="text-sm text-zinc-800 sm:text-base">
                    <strong className="mr-1">{opt.key})</strong>
                    {opt.text}
                  </span>
                </label>
              );
            })}
          </div>
        ) : (
          <div className="mt-4">
            <textarea
              value={current}
              onChange={(e) => setAnswer(question.id, e.target.value)}
              rows={4}
              maxLength={600}
              placeholder="Votre réponse (1 à 2 phrases maximum)"
              className="w-full rounded-xl border border-zinc-300 px-4 py-3 text-base text-zinc-900 outline-none ring-emerald-500 focus:ring-2"
            />
            <p className="mt-1 text-right text-xs text-zinc-400">{current.length}/600</p>
          </div>
        )}

        <div className="mt-6 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={goNext}
            className="text-sm text-zinc-500 underline-offset-2 hover:underline"
          >
            Passer cette question
          </button>
          <button
            type="button"
            onClick={goNext}
            disabled={!canContinue || phase === "submitting"}
            className="rounded-xl bg-emerald-600 px-5 py-3 font-semibold text-white shadow-sm transition hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {phase === "submitting" ? "Envoi…" : isLast ? "Terminer et envoyer" : "Question suivante →"}
          </button>
        </div>
      </Card>

      {tabSwitches > 0 && (
        <p className="text-center text-xs text-zinc-500">
          Sorties d&apos;onglet détectées : {tabSwitches}/{MAX_TAB_SWITCHES}
        </p>
      )}
    </div>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm sm:p-7">{children}</div>;
}
