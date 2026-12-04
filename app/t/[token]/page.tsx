import type { Metadata } from "next";
import { TestRunner } from "@/components/TestRunner";
import { deviceMatches } from "@/lib/auth";
import { findCandidateByToken } from "@/lib/db";
import { formatClosesAt, getClosesAt, isClosed } from "@/lib/deadline";
import { getQuotaStatus } from "@/lib/quota";
import { TEST_SUBTITLE, TEST_TITLE } from "@/lib/test-content";

export const metadata: Metadata = {
  title: TEST_TITLE,
  robots: { index: false, follow: false },
};

export default async function CandidatePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [candidate, closesAt, quota] = await Promise.all([findCandidateByToken(token), getClosesAt(), getQuotaStatus()]);

  if (!candidate) {
    return (
      <Shell>
        <Notice tone="error" title="Lien invalide">
          Ce lien ne correspond à aucun candidat. Vérifiez le lien reçu ou contactez le recruteur.
        </Notice>
      </Shell>
    );
  }

  if (candidate.submitted_at) {
    return (
      <Shell>
        <Notice tone="neutral" title="Test déjà effectué">
          {candidate.name ? `Bonjour ${candidate.name}, vos` : "Les"} réponses liées à ce lien ont déjà été
          enregistrées. Une seule tentative est autorisée par candidat. L&apos;équipe de recrutement vous recontactera.
        </Notice>
      </Shell>
    );
  }

  if (!candidate.started_at && isClosed(closesAt)) {
    return (
      <Shell>
        <Notice tone="neutral" title="Test clos">
          La période de passage du test s&apos;est terminée le {formatClosesAt(closesAt!)} (heure d&apos;Abidjan).
          Il n&apos;est plus possible de le commencer. Pour toute question, contactez le recruteur.
        </Notice>
      </Shell>
    );
  }

  if (!candidate.started_at && quota.reached) {
    return (
      <Shell>
        <Notice tone="neutral" title="Test clos">
          La phase de présélection est close : le nombre de profils recherchés a été atteint. Il n&apos;est plus
          possible de commencer le test. Pour toute question, contactez le recruteur.
        </Notice>
      </Shell>
    );
  }

  if (candidate.started_at && !(await deviceMatches(token, candidate.device_id))) {
    return (
      <Shell>
        <Notice tone="error" title="Lien déjà utilisé sur un autre appareil">
          Ce lien personnel a été ouvert sur un autre téléphone ou navigateur et y est verrouillé. Si c&apos;est bien
          vous qui l&apos;avez ouvert, reprenez le test depuis cet appareil ou contactez le recruteur pour le
          débloquer.
        </Notice>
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
        closesAtLabel={closesAt ? formatClosesAt(closesAt) : null}
        limitedPlaces={quota.quota !== null}
      />
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 py-6 sm:py-10">
      <header className="mb-6 text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Elite Experience</p>
        <h1 className="mt-1 text-lg font-bold text-zinc-900 sm:text-2xl">{TEST_TITLE}</h1>
        <p className="mt-1 text-xs text-zinc-500 sm:text-sm">{TEST_SUBTITLE}</p>
      </header>
      {children}
    </main>
  );
}

function Notice({ tone, title, children }: { tone: "error" | "neutral"; title: string; children: React.ReactNode }) {
  const styles =
    tone === "error"
      ? "border-red-200 bg-red-50 text-red-800 [&_p]:text-red-700"
      : "border-zinc-200 bg-white text-zinc-900 shadow-sm [&_p]:text-zinc-600";
  return (
    <div className={`rounded-2xl border p-6 text-center ${styles}`}>
      <h2 className="text-xl font-semibold">{title}</h2>
      <p className="mt-2">{children}</p>
    </div>
  );
}
