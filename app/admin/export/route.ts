import { isAdmin } from "@/lib/auth";
import { listCandidatesWithSubmissions } from "@/lib/db";
import { computeResult } from "@/lib/results";
import { DECISION_LABEL, MCQ_QUESTIONS, OPEN_IDS } from "@/lib/test-content";

export const dynamic = "force-dynamic";

function cell(v: string | number | null | undefined): string {
  if (v === null || v === undefined) return "";
  const s = typeof v === "number" ? v.toLocaleString("fr-FR") : String(v);
  return `"${s.replace(/"/g, '""')}"`;
}

export async function GET(request: Request) {
  if (!(await isAdmin())) {
    return new Response("Non autorisé", { status: 401 });
  }
  const lot = new URL(request.url).searchParams.get("lot");
  const rows = (await listCandidatesWithSubmissions()).filter((r) => !lot || r.candidate.batch === lot);

  const header = [
    "Email d'envoi",
    "Nom (fichier)",
    "Téléphone (fichier)",
    "Email envoyé le",
    "Lot",
    "Nom déclaré",
    "Téléphone déclaré",
    "Statut",
    "Date de rendu",
    "Durée (s)",
    "Sorties d'onglet",
    "Envoi automatique",
    "Hors délai",
    ...MCQ_QUESTIONS.map((q) => `${q.id.toUpperCase()} (réponse)`),
    "Score QCM /7",
    ...OPEN_IDS.flatMap((id) => [`${id.toUpperCase()} (réponse)`, `${id.toUpperCase()} (note)`]),
    "Score ouvertes /3",
    "Total /10",
    "Décision",
    "Alertes",
    "Lien",
  ];

  const base = process.env.APP_URL?.replace(/\/+$/, "") ?? "";
  const lines = [header.map(cell).join(";")];
  for (const { candidate, submission } of rows) {
    const result = submission ? computeResult(submission) : null;
    const status = submission ? "Rendu" : candidate.started_at ? "En cours" : "Non ouvert";
    lines.push(
      [
        candidate.email,
        candidate.invite_name,
        candidate.invite_phone,
        candidate.invited_at ? new Date(candidate.invited_at).toLocaleString("fr-FR") : "",
        candidate.batch,
        candidate.name,
        candidate.phone,
        status,
        submission ? new Date(submission.created_at).toLocaleString("fr-FR") : "",
        submission?.duration_sec ?? "",
        submission?.tab_switches ?? "",
        submission ? (submission.auto_submitted ? "oui" : "non") : "",
        submission ? (submission.late ? "oui" : "non") : "",
        ...MCQ_QUESTIONS.map((q) => submission?.answers[q.id] ?? ""),
        result ? result.mcqScore : "",
        ...OPEN_IDS.flatMap((id) => [
          submission?.answers[id] ?? "",
          result?.openGrades[id] ? result.openGrades[id]!.score : "",
        ]),
        result?.openScore ?? "",
        result?.total ?? "",
        result?.decision ? DECISION_LABEL[result.decision.code] : "",
        result ? result.alerts.map((a) => a.message).join(" / ") : "",
        `${base}/t/${candidate.token}`,
      ]
        .map(cell)
        .join(";"),
    );
  }

  // BOM pour qu'Excel ouvre correctement les accents.
  const body = "﻿" + lines.join("\r\n");
  const date = new Date().toISOString().slice(0, 10);
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="preselection-${date}.csv"`,
    },
  });
}
