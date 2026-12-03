import { isAdmin } from "@/lib/auth";
import { getBaseUrl } from "@/lib/base-url";
import { findCandidateById, listCandidates, type Candidate } from "@/lib/db";
import { linksCsv } from "@/lib/links";

export const dynamic = "force-dynamic";

/**
 * CSV « email;lien;lot » pour l'outil de mailing.
 *   /admin/liens                 → tous les liens
 *   /admin/liens?lot=Vague%201   → un lot
 *   /admin/liens?ids=a,b,c       → une sélection (liens que l'on vient de générer)
 */
export async function GET(request: Request) {
  if (!(await isAdmin())) {
    return new Response("Non autorisé", { status: 401 });
  }
  const url = new URL(request.url);
  const lot = url.searchParams.get("lot");
  const ids = url.searchParams.get("ids");

  let candidates: Candidate[];
  if (ids) {
    const found = await Promise.all(ids.split(",").filter(Boolean).slice(0, 5000).map((id) => findCandidateById(id)));
    candidates = found.filter((c): c is Candidate => c !== null);
  } else {
    candidates = await listCandidates(lot ?? undefined);
  }
  // Ordre chronologique de création, plus naturel pour un import.
  candidates.sort((a, b) => a.created_at.localeCompare(b.created_at));

  const baseUrl = await getBaseUrl();
  const suffix = lot ? `-${lot.replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()}` : "";
  const date = new Date().toISOString().slice(0, 10);
  return new Response(linksCsv(candidates, baseUrl), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="liens${suffix}-${date}.csv"`,
    },
  });
}
