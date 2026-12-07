import { isAdmin } from "@/lib/auth";
import { getPlanning, versGroupes } from "@/lib/convocations";
import { planningCsv } from "@/lib/entretiens";

export const dynamic = "force-dynamic";

/** Planning des entretiens pour les jurys (CSV « ; » avec BOM, colonne « Présent » à cocher). */
export async function GET() {
  if (!(await isAdmin())) {
    return new Response("Non autorisé", { status: 401 });
  }
  const vue = await getPlanning();
  const date = new Date().toISOString().slice(0, 10);
  return new Response(planningCsv(versGroupes(vue)), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="planning-entretiens-${date}.csv"`,
    },
  });
}
