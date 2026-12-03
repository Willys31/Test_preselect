import Link from "next/link";
import { TEST_SUBTITLE, TEST_TITLE } from "@/lib/test-content";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center px-4 py-16 text-center">
      <p className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Elite Experience × Groupe Zino</p>
      <h1 className="mt-2 text-2xl font-bold text-zinc-900">{TEST_TITLE}</h1>
      <p className="mt-2 text-sm text-zinc-500">{TEST_SUBTITLE}</p>
      <div className="mt-8 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
        <p className="text-zinc-700">
          L&apos;accès au test se fait uniquement par le <strong>lien personnel</strong> envoyé à chaque candidat
          (par WhatsApp ou SMS). Si vous n&apos;avez pas reçu de lien, contactez le recruteur.
        </p>
      </div>
      <Link href="/admin" className="mt-8 text-sm text-zinc-500 underline-offset-2 hover:underline">
        Espace correcteur
      </Link>
    </main>
  );
}
