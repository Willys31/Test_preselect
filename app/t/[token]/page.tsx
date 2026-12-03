import type { Metadata } from "next";
import { TestRunner } from "@/components/TestRunner";
import { findCandidateByToken } from "@/lib/db";
import { TEST_SUBTITLE, TEST_TITLE } from "@/lib/test-content";

export const metadata: Metadata = {
  title: TEST_TITLE,
  robots: { index: false, follow: false },
};

export default async function CandidatePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const candidate = await findCandidateByToken(token);

  if (!candidate) {
    return (
      <Shell>
        <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
          <h1 className="text-xl font-semibold text-red-800">Lien invalide</h1>
          <p className="mt-2 text-red-700">
            Ce lien ne correspond à aucun candidat. Vérifiez le lien reçu ou contactez le recruteur.
          </p>
        </div>
      </Shell>
    );
  }

  if (candidate.submitted_at) {
    return (
      <Shell>
        <div className="rounded-2xl border border-zinc-200 bg-white p-6 text-center shadow-sm">
          <h1 className="text-xl font-semibold text-zinc-900">Test déjà effectué</h1>
          <p className="mt-2 text-zinc-600">
            Bonjour {candidate.name}, vos réponses ont déjà été enregistrées. Une seule tentative est
            autorisée par candidat. L&apos;équipe de recrutement vous recontactera.
          </p>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <TestRunner
        token={token}
        candidateName={candidate.name}
        initialStartedAt={candidate.started_at}
        serverNow={new Date().toISOString()}
      />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 py-6 sm:py-10">
      <header className="mb-6 text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Elite Experience × Groupe Zino</p>
        <h1 className="mt-1 text-lg font-bold text-zinc-900 sm:text-2xl">{TEST_TITLE}</h1>
        <p className="mt-1 text-xs text-zinc-500 sm:text-sm">{TEST_SUBTITLE}</p>
      </header>
      {children}
    </main>
  );
}
