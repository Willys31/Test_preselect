/**
 * Génère des liens uniques de test et les exporte en CSV pour un outil de mailing.
 *
 *   npm run liens -- --fichier emails.csv            # un lien par email du fichier
 *   npm run liens -- --nombre 500                    # 500 liens anonymes
 *   npm run liens -- --fichier emails.csv --lot "Vague 1" --sortie liens-vague1.csv
 *
 * Le fichier d'entrée peut être un CSV exporté de l'outil de mailing, une liste
 * d'emails (un par ligne) ou une colonne collée dans un fichier texte : seul le
 * premier email de chaque ligne est retenu. Un email déjà connu garde son lien.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { generateLinks, linksCsv, parseEmails } from "../lib/links";

type Args = { fichier?: string; nombre?: number; lot?: string; sortie?: string; aide?: boolean };

function parseArgs(argv: string[]): Args {
  const args: Args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === "--fichier" || a === "-f") args.fichier = next();
    else if (a === "--nombre" || a === "-n") args.nombre = Number(next());
    else if (a === "--lot" || a === "-l") args.lot = next();
    else if (a === "--sortie" || a === "-o") args.sortie = next();
    else if (a === "--aide" || a === "-h" || a === "--help") args.aide = true;
    else {
      console.error(`Option inconnue : ${a}`);
      args.aide = true;
    }
  }
  return args;
}

function usage(): void {
  console.log(`Usage :
  npm run liens -- --fichier <emails.csv> [--lot "Vague 1"] [--sortie liens.csv]
  npm run liens -- --nombre <N> [--lot "Vague 1"] [--sortie liens.csv]

Options :
  --fichier, -f   Fichier contenant les emails (CSV ou un email par ligne)
  --nombre,  -n   Nombre de liens anonymes à générer (sans email)
  --lot,     -l   Nom du lot, pour retrouver ces liens dans l'espace correcteur
  --sortie,  -o   Fichier CSV de sortie (défaut : liens-<date>.csv)

Le CSV produit contient les colonnes email;lien;lot, à importer dans l'outil de
mailing comme attribut personnalisé, puis à insérer dans le modèle d'email.`);
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.aide || (!args.fichier && !args.nombre)) {
    usage();
    process.exit(args.aide ? 0 : 1);
  }
  if (args.nombre !== undefined && (!Number.isInteger(args.nombre) || args.nombre <= 0 || args.nombre > 5000)) {
    console.error("--nombre doit être un entier entre 1 et 5000.");
    process.exit(1);
  }

  const baseUrl = (process.env.APP_URL ?? "http://localhost:3000").replace(/\/+$/, "");
  if (!process.env.APP_URL) {
    console.warn("APP_URL n'est pas défini : les liens pointeront vers http://localhost:3000.");
  }

  let emails: string[] = [];
  if (args.fichier) {
    const text = readFileSync(path.resolve(args.fichier), "utf8");
    const parsed = parseEmails(text);
    emails = parsed.emails;
    if (parsed.ignored.length > 0) {
      console.warn(`${parsed.ignored.length} ligne(s) sans email ignorée(s) (ex. « ${parsed.ignored[0]} »).`);
    }
    if (emails.length === 0) {
      console.error("Aucun email trouvé dans le fichier.");
      process.exit(1);
    }
    console.log(`${emails.length} email(s) lu(s) dans ${args.fichier}.`);
  }

  const result = await generateLinks({ emails, count: args.nombre, batch: args.lot ?? null });
  const all = [...result.existing, ...result.created];

  const stamp = new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "h");
  const out = path.resolve(args.sortie ?? `liens-${stamp}.csv`);
  writeFileSync(out, linksCsv(all, baseUrl), "utf8");

  console.log(`${result.created.length} lien(s) créé(s)` + (result.existing.length ? `, ${result.existing.length} email(s) avaient déjà un lien (lien existant réutilisé).` : "."));
  console.log(`CSV écrit : ${out}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
