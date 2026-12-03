import { redirect } from "next/navigation";
import { LoginForm } from "@/components/LoginForm";
import { isAdmin } from "@/lib/auth";

export default async function LoginPage() {
  if (await isAdmin()) redirect("/admin");
  return (
    <div className="mx-auto mt-10 max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
      <h1 className="text-lg font-semibold text-zinc-900">Connexion correcteur</h1>
      <p className="mt-1 text-sm text-zinc-600">Saisissez le mot de passe de l&apos;espace correcteur.</p>
      <LoginForm />
    </div>
  );
}
