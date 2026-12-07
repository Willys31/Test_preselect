/**
 * Envoie à chaque candidat « Retenu en priorité » sa convocation à l'entretien
 * (groupe, jour, horaire), depuis la boîte de l'entreprise, via SMTP.
 * Même fonctionnement que l'envoi des invitations au test (npm run envoyer).
 *
 *   npm run convoquer -- --fichier convocations/preselection-2026-12-07.csv --simuler
 *   npm run convoquer -- --fichier convocations/preselection-2026-12-07.csv --test moi@exemple.com
 *   npm run convoquer -- --fichier convocations/preselection-2026-12-07.csv --limite 5
 *   npm run convoquer -- --fichier convocations/preselection-2026-12-07.csv
 *
 * Le fichier est l'export des résultats (/admin/export). Les groupes et créneaux viennent
 * de lib/entretiens.ts (comme npm run planning), le texte de lib/convocation-email.ts.
 * Chaque envoi est noté aussitôt dans convocations/journal-convocations.csv : relancer la
 * commande n'envoie qu'aux candidats qui n'ont pas encore reçu leur convocation.
 *
 * Variables (.env.local) : SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM, MAIL_FROM_NAME.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";
import {
  champsInconnus,
  convocationHtml,
  convocationSujet,
  convocationTexte,
  modeleProvisoire,
  type ConvocationInput,
} from "../lib/convocation-email";
import { heure, lireRetenus, parseCsv, repartir, type Convoque } from "../lib/entretiens";

type Args = {
  fichier?: string;
  test?: string;
  groupe?: number;
  limite?: number;
  delai?: number;
  simuler?: boolean;
  forcer?: boolean;
  aide?: boolean;
};

function parseArgs(argv: string[]): Args {
  const a: Args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    const next = () => argv[++i];
    if (k === "--fichier" || k === "-f") a.fichier = next();
    else if (k === "--test" || k === "-t") a.test = next();
    else if (k === "--groupe" || k === "-g") a.groupe = Number(next());
    else if (k === "--limite" || k === "-n") a.limite = Number(next());
    else if (k === "--delai") a.delai = Number(next());
    else if (k === "--simuler") a.simuler = true;
    else if (k === "--forcer") a.forcer = true;
    else if (k === "--aide" || k === "-h" || k === "--help") a.aide = true;
    else { console.error(`Option inconnue : ${k}`); a.aide = true; }
  }
  return a;
}

function usage(): void {
  console.log(`Usage :
  npm run convoquer -- --fichier <export-resultats.csv> [--simuler | --test <email>] [--groupe N] [--limite N] [--delai ms] [--forcer]

  --simuler   Affiche qui serait convoqué et écrit un aperçu (convocations/apercu-convocation.html), sans rien envoyer.
  --test      Envoie un seul email d'exemple à l'adresse donnée, aucun candidat contacté.
  --groupe    N'envoie qu'aux candidats du groupe N (1 à 6).
  --limite    N'envoie qu'aux N premiers destinataires restants (envoi progressif).
  --delai     Pause entre deux envois en millisecondes (défaut 1500).
  --forcer    Renvoie aussi aux candidats qui ont déjà reçu leur convocation.`);
}

// ---------- Journal ----------

const JOURNAL = path.resolve("convocations/journal-convocations.csv");
const JOURNAL_COLONNES = ["date", "email", "nom", "groupe", "jour", "horaire", "statut", "detail"];

function csvCell(v: string | number | null | undefined): string {
  return `"${String(v ?? "").replace(/"/g, '""')}"`;
}

/** Emails ayant déjà reçu leur convocation, d'après le journal. */
function dejaEnvoyes(): Set<string> {
  if (!existsSync(JOURNAL)) return new Set();
  const [header, ...rows] = parseCsv(readFileSync(JOURNAL, "utf8").replace(/^﻿/, ""));
  const iEmail = header.indexOf("email");
  const iStatut = header.indexOf("statut");
  return new Set(rows.filter((r) => r[iStatut] === "envoye").map((r) => r[iEmail].toLowerCase()));
}

function journaliser(values: (string | number)[]): void {
  if (!existsSync(JOURNAL)) {
    mkdirSync(path.dirname(JOURNAL), { recursive: true });
    writeFileSync(JOURNAL, "﻿" + JOURNAL_COLONNES.map(csvCell).join(";") + "\r\n", "utf8");
  }
  appendFileSync(JOURNAL, values.map(csvCell).join(";") + "\r\n", "utf8");
}

// ---------- Envoi ----------

const RATE_LIMIT_RE = /too many|refrain from sending|rate ?limit|quota|421|450|451/i;
const RATE_LIMIT_PAUSE_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_WAITS = 12;

/** Limite d'envoi de l'hébergeur atteinte : pause de 10 min puis on réessaie (jusqu'à 2 h). */
async function sendWithRateLimitRetry(fn: () => Promise<unknown>): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await fn();
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!RATE_LIMIT_RE.test(msg) || attempt >= RATE_LIMIT_MAX_WAITS) throw err;
      console.log(`\n⏸ Limite d'envoi atteinte (${msg.split("\n")[0].slice(0, 60)}). Pause de 10 min puis reprise… (${attempt + 1}/${RATE_LIMIT_MAX_WAITS})`);
      await new Promise((res) => setTimeout(res, RATE_LIMIT_PAUSE_MS));
    }
  }
}

type Destinataire = Convoque & ConvocationInput;

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.aide || !args.fichier) { usage(); process.exitCode = args.aide ? 0 : 1; return; }

  const { retenus, numerosCorriges, doublons } = lireRetenus(args.fichier);
  const groupes = repartir(retenus);
  if (doublons.length) console.warn(`⚠️  Emails en double parmi les retenus : ${doublons.join(", ")}`);
  if (numerosCorriges.length) console.log(`(${numerosCorriges.length} numéro(s) déclaré(s) invalide(s) remplacé(s) par celui du fichier d'invitation)`);

  const tous: Destinataire[] = groupes.flatMap((g) =>
    g.candidats.map((c) => ({ ...c, groupe: g.numero, jour: g.jour, debut: g.debut, fin: g.fin })),
  );
  if (args.groupe && !groupes.some((g) => g.numero === args.groupe)) {
    console.error(`Groupe ${args.groupe} inexistant (1 à ${groupes.length}).`);
    process.exitCode = 1; return;
  }
  const cibles = args.groupe ? tous.filter((d) => d.groupe === args.groupe) : tous;
  const envoyes = args.forcer ? new Set<string>() : dejaEnvoyes();
  const restants = cibles.filter((d) => !envoyes.has(d.email));

  console.log(`${retenus.length} candidats retenus en ${groupes.length} groupes` + (args.groupe ? ` · groupe ${args.groupe} : ${cibles.length}` : ""));
  console.log(`${cibles.length - restants.length} ont déjà reçu leur convocation · ${restants.length} à convoquer`);

  const inconnus = champsInconnus();
  if (inconnus.length) console.warn(`⚠️  Champs inconnus dans le modèle (faute de frappe ?) : ${inconnus.join(", ")}`);
  if (modeleProvisoire()) console.warn("⚠️  Le texte de la convocation contient encore « À COMPLÉTER » (lib/convocation-email.ts).");

  const fromName = process.env.MAIL_FROM_NAME ?? "Elite Experience";
  const from = process.env.MAIL_FROM ?? process.env.SMTP_USER ?? "";

  if (args.simuler) {
    for (const g of groupes) {
      if (args.groupe && g.numero !== args.groupe) continue;
      const n = restants.filter((d) => d.groupe === g.numero).length;
      console.log(`  Groupe ${g.numero} · ${g.jour} · ${heure(g.debut)} – ${heure(g.fin)} : ${n} à convoquer`);
    }
    const exemple = restants[0] ?? cibles[0];
    if (exemple) {
      const apercu = path.resolve("convocations/apercu-convocation.html");
      mkdirSync(path.dirname(apercu), { recursive: true });
      writeFileSync(apercu, convocationHtml(exemple), "utf8");
      console.log(`\nSimulation — expéditeur : ${fromName} <${from || "(MAIL_FROM manquant)"}>`);
      console.log(`Aperçu pour ${exemple.nom} <${exemple.email}> :\n` + "-".repeat(60));
      console.log(`Objet : ${convocationSujet(exemple)}\n`);
      console.log(convocationTexte(exemple));
      console.log("-".repeat(60) + `\nAperçu HTML : ${apercu}`);
    }
    return;
  }

  if (!args.test && (modeleProvisoire() || inconnus.length)) {
    console.error("Envoi annulé : le texte de la convocation n'est pas finalisé (voir les avertissements ci-dessus).");
    process.exitCode = 1; return;
  }

  const missing = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS"].filter((k) => !process.env[k]);
  if (missing.length || !from) {
    console.error(`Variables manquantes dans .env.local : ${[...missing, ...(from ? [] : ["MAIL_FROM"])].join(", ")}`);
    process.exitCode = 1; return;
  }
  const port = Number(process.env.SMTP_PORT ?? 587);
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  await transporter.verify();
  console.log(`Connexion SMTP OK (${process.env.SMTP_HOST}:${port}) · expéditeur : ${fromName} <${from}>`);

  const send = (to: string, c: ConvocationInput) =>
    transporter.sendMail({
      from: { name: fromName, address: from },
      to,
      replyTo: from,
      subject: convocationSujet(c),
      text: convocationTexte(c),
      html: convocationHtml(c),
    });

  if (args.test) {
    const g = groupes.find((x) => x.numero === (args.groupe ?? 1)) ?? groupes[0];
    await send(args.test, { nom: "Candidat(e) Test", groupe: g.numero, jour: g.jour, debut: g.debut, fin: g.fin });
    console.log(`Email d'exemple (groupe ${g.numero}) envoyé à ${args.test}, aucun candidat contacté.`);
    transporter.close();
    return;
  }

  const delay = args.delai ?? 1500;
  const limit = args.limite && args.limite > 0 ? args.limite : Infinity;
  let sent = 0, failed = 0;

  for (const d of restants) {
    if (sent + failed >= limit) break;
    const horaire = `${heure(d.debut)} – ${heure(d.fin)}`;
    try {
      await sendWithRateLimitRetry(() => send(d.email, d));
      sent += 1;
      journaliser([new Date().toISOString(), d.email, d.nom, d.groupe, d.jour, horaire, "envoye", ""]);
      process.stdout.write(`\r${sent} envoyé(s) · ${failed} échec(s)   `);
    } catch (err) {
      failed += 1;
      const msg = err instanceof Error ? err.message : String(err);
      journaliser([new Date().toISOString(), d.email, d.nom, d.groupe, d.jour, horaire, "echec", msg]);
      console.error(`\n✖ ${d.email} : ${msg}`);
    }
    await new Promise((res) => setTimeout(res, delay));
  }

  const reste = restants.length - sent;
  console.log(`\n\nTerminé : ${sent} envoyé(s), ${failed} échec(s), ${reste} restant(s) à convoquer.`);
  console.log(`Journal : ${JOURNAL}` + (reste ? " — relancez la même commande pour continuer : les convocations déjà envoyées sont ignorées." : ""));
  transporter.close();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
