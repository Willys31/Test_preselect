import Link from "next/link";
import { isAdmin } from "@/lib/auth";
import { logout } from "@/lib/admin-actions";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const authed = await isAdmin();
  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-zinc-200 bg-white">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-4 py-3">
          <Link href="/admin" className="flex items-baseline gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Elite Experience</span>
            <span className="text-sm font-semibold text-zinc-900">Espace correcteur</span>
          </Link>
          {authed && (
            <nav className="flex items-center gap-4 text-sm">
              <Link href="/admin" className="text-zinc-600 hover:text-zinc-900">Candidats</Link>
              <Link href="/admin/entretiens" className="text-zinc-600 hover:text-zinc-900">Entretiens</Link>
              <form action={logout}>
                <button className="text-zinc-600 hover:text-zinc-900">Se déconnecter</button>
              </form>
            </nav>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}
