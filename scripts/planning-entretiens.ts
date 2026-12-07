/**
 * Génère le planning des entretiens à partir de l'export des résultats (/admin/export) :
 * les candidats « Retenu en priorité », par note décroissante, en groupes de 20,
 * un créneau de 1h30 par groupe (jours et créneaux dans lib/entretiens.ts).
 *
 *   npm run planning -- --fichier convocations/preselection-2026-12-07.csv
 *   npm run planning -- --fichier export.csv --sortie convocations/planning.csv
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { formatNote, heure, lireRetenus, planningCsv, repartir } from "../lib/entretiens";

type Args = { fichier?: string; sortie?: string; aide?: boolean };

function parseArgs(argv: string[]): Args {
  const a: Args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    if (k === "--fichier" || k === "-f") a.fichier = argv[++i];
    else if (k === "--sortie" || k === "-o") a.sortie = argv[++i];
    else if (k === "--aide" || k === "-h" || k === "--help") a.aide = true;
    else { console.error(`Option inconnue : ${k}`); a.aide = true; }
  }
  return a;
}

function main(): void {
  const args = parseArgs(process.argv.slice(2));
  if (args.aide || !args.fichier) {
    console.log("Usage : npm run planning -- --fichier <export-resultats.csv> [--sortie convocations/planning-entretiens.csv]");
    process.exit(args.aide ? 0 : 1);
  }

  const { retenus, numerosCorriges, doublons } = lireRetenus(args.fichier);
  if (retenus.length === 0) throw new Error("Aucun candidat « Retenu en priorité » dans ce fichier.");
  const groupes = repartir(retenus);

  console.log(`${retenus.length} candidats retenus → ${groupes.length} groupes\n`);
  for (const g of groupes) {
    const notes = g.candidats.map((c) => c.note);
    console.log(
      `Groupe ${g.numero}  ${g.jour}  ${heure(g.debut)} – ${heure(g.fin)}  ` +
        `${g.candidats.length} candidats (notes ${formatNote(Math.max(...notes))} à ${formatNote(Math.min(...notes))})`,
    );
  }
  if (numerosCorriges.length) {
    console.log(`\nNuméro déclaré invalide, remplacé par celui du fichier d'invitation :`);
    for (const n of numerosCorriges) console.log(`  ${n}`);
  }
  if (doublons.length) console.warn(`\n⚠️ Emails en double parmi les retenus : ${doublons.join(", ")}`);

  const sortie = path.resolve(args.sortie ?? "convocations/planning-entretiens.csv");
  mkdirSync(path.dirname(sortie), { recursive: true });
  writeFileSync(sortie, planningCsv(groupes), "utf8");
  console.log(`\nPlanning écrit : ${sortie}`);
}

try {
  main();
} catch (err) {
  console.error("Erreur :", err instanceof Error ? err.message : err);
  process.exit(1);
}
