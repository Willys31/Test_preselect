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
            <span className="text-xs font-semibold uppercase tracking-wide text-emerald-700">Elite Experience × Groupe Zino</span>
            <span className="text-sm font-semibold text-zinc-900">Espace correcteur</span>
          </Link>
          {authed && (
            <form action={logout}>
              <button className="text-sm text-zinc-600 hover:text-zinc-900">Se déconnecter</button>
            </form>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>
    </div>
  );
}
