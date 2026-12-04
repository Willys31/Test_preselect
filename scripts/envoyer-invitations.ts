/**
 * Envoie à chaque candidat du fichier CSV un email avec son lien unique.
 *
 *   npm run envoyer -- --fichier candidats.csv --simuler              # lit le fichier, n'envoie rien
 *   npm run envoyer -- --fichier candidats.csv --test moi@exemple.com # un seul email d'exemple, à vous
 *   npm run envoyer -- --fichier candidats.csv --lot "Vague 1"        # envoi réel
 *   npm run envoyer -- --fichier candidats.csv --lot "Vague 1" --limite 50
 *
 * Le fichier : CSV « ; » ou « , », avec une colonne email et, si possible, Nom / Prénoms.
 * Chaque destinataire reçoit son lien ; un email déjà envoyé (invited_at en base) est
 * ignoré lors d'une relance, sauf avec --forcer. Un journal CSV est écrit à la fin.
 *
 * Variables (.env.local) : SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM,
 * MAIL_FROM_NAME (défaut « Elite Experience »), APP_URL (URL publique des liens).
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import nodemailer from "nodemailer";
import { closeDb, markInvited, type Candidate } from "../lib/db";
import { formatClosesAt, getClosesAt } from "../lib/deadline";
import { INVITATION_SUBJECT, invitationHtml, invitationText } from "../lib/invitation-email";
import { ensureLinkFor, linkFor, type Recipient } from "../lib/links";

type Args = { fichier?: string; lot?: string; test?: string; limite?: number; delai?: number; simuler?: boolean; forcer?: boolean; aide?: boolean };

function parseArgs(argv: string[]): Args {
  const a: Args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    const next = () => argv[++i];
    if (k === "--fichier" || k === "-f") a.fichier = next();
    else if (k === "--lot" || k === "-l") a.lot = next();
    else if (k === "--test" || k === "-t") a.test = next();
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
  npm run envoyer -- --fichier <candidats.csv> [--lot "Vague 1"] [--simuler | --test <email>] [--limite N] [--delai ms] [--forcer]

  --simuler   Lit le fichier et affiche ce qui serait envoyé, sans créer de lien ni envoyer.
  --test      Envoie un seul email d'exemple à l'adresse donnée (lien factice), rien aux candidats.
  --limite    N'envoie qu'aux N premiers destinataires restants (pour un envoi progressif).
  --delai     Pause entre deux envois en millisecondes (défaut 1500).
  --forcer    Renvoie aussi aux candidats qui ont déjà reçu l'email.`);
}

// ---------- Lecture du CSV ----------

function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delim = [";", ",", "\t"].reduce((best, d) => (firstLine.split(d).length > firstLine.split(best).length ? d : best), ";");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i += 1;
      row.push(cell); cell = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;

function findColumn(header: string[], patterns: RegExp[]): number {
  for (const p of patterns) {
    const i = header.findIndex((h) => p.test(h));
    if (i >= 0) return i;
  }
  return -1;
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (_m, sep: string, c: string) => sep + c.toUpperCase());
}

/**
 * Lit le fichier : un destinataire par email. Si un email apparaît sur plusieurs lignes,
 * seule la ligne au score le plus élevé est retenue (à rang égal, la première).
 */
function readRecipients(file: string): { recipients: Recipient[]; invalid: string[]; duplicates: number } {
  const text = readFileSync(path.resolve(file), "utf8").replace(/^﻿/, "");
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error("Fichier vide ou sans ligne de données.");
  const header = rows[0].map((h) => h.trim());
  const iEmail = findColumn(header, [/^e-?mail$/i, /mail/i]);
  if (iEmail < 0) throw new Error(`Aucune colonne email trouvée. Colonnes : ${header.join(" | ")}`);
  const iFirst = findColumn(header, [/^pr[ée]noms?$/i, /pr[ée]nom/i, /first/i]);
  const iLast = findColumn(header, [/^noms?$/i, /^nom\b/i, /last/i]);
  const iFull = iFirst < 0 && iLast < 0 ? findColumn(header, [/nom/i, /name/i]) : -1;
  const iPhone = findColumn(header, [/t[ée]l[ée]phone/i, /phone/i, /whatsapp/i, /mobile/i]);
  const iScore = findColumn(header, [/^score$/i, /score/i]);

  const invalid: string[] = [];
  const best = new Map<string, { recipient: Recipient; score: number; order: number }>();
  let duplicates = 0;
  rows.slice(1).forEach((r, order) => {
    const email = (r[iEmail] ?? "").trim().toLowerCase();
    if (!EMAIL_RE.test(email)) { invalid.push(r[iEmail] ?? "(vide)"); return; }
    const first = iFirst >= 0 ? (r[iFirst] ?? "").trim() : "";
    const last = iLast >= 0 ? (r[iLast] ?? "").trim() : "";
    const full = iFull >= 0 ? (r[iFull] ?? "").trim() : "";
    const name = (first ? titleCase(first) : "") || full || last;
    const phone = iPhone >= 0 ? (r[iPhone] ?? "").trim() : "";
    const score = iScore >= 0 ? Number(String(r[iScore] ?? "").replace(",", ".")) : NaN;
    const entry = { recipient: { email, name: name || null, phone: phone || null }, score: Number.isNaN(score) ? -Infinity : score, order };
    const current = best.get(email);
    if (!current) { best.set(email, entry); return; }
    duplicates += 1;
    if (entry.score > current.score) best.set(email, entry);
  });
  const recipients = [...best.values()].sort((a, b) => a.order - b.order).map((e) => e.recipient);
  return { recipients, invalid, duplicates };
}

// ---------- Envoi ----------

const RATE_LIMIT_RE = /too many|refrain from sending|rate ?limit|quota|421|450|451/i;
const RATE_LIMIT_PAUSE_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_WAITS = 12;

/**
 * Les hébergeurs (OVH : ~200 emails par heure et par boîte) coupent la connexion
 * quand la limite est atteinte. On attend alors 10 minutes et on réessaie le même
 * destinataire, jusqu'à 2 heures, au lieu de compter un échec.
 */
async function sendWithRateLimitRetry(fn: () => Promise<unknown>): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try {
      await fn();
      return;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!RATE_LIMIT_RE.test(msg) || attempt >= RATE_LIMIT_MAX_WAITS) throw err;
      const short = msg.split(String.fromCharCode(10))[0].slice(0, 60);
      console.log("");
      console.log(`⏸ Limite d'envoi atteinte (${short}). Pause de 10 min puis reprise… (${attempt + 1}/${RATE_LIMIT_MAX_WAITS})`);
      await new Promise((res) => setTimeout(res, RATE_LIMIT_PAUSE_MS));
    }
  }
}

function csvCell(v: string | null | undefined): string {
  return `"${(v ?? "").replace(/"/g, '""')}"`;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.aide || !args.fichier) { usage(); process.exitCode = args.aide ? 0 : 1; return; }

  const baseUrl = (process.env.APP_URL ?? "").replace(/\/+$/, "");
  if (!baseUrl || /localhost|127\.0\.0\.1/.test(baseUrl)) {
    console.warn(`⚠️  APP_URL vaut « ${baseUrl || "(vide)"} » : les liens envoyés pointeront là. Mettez l'URL publique dans .env.local.`);
    if (!args.simuler && !args.test) { console.error("Envoi annulé : APP_URL doit être l'URL publique (https://...)."); process.exitCode = 1; return; }
  }

  const { recipients, invalid, duplicates } = readRecipients(args.fichier);
  console.log(`${recipients.length} destinataire(s) dans ${args.fichier}` + (duplicates ? ` (${duplicates} ligne(s) en double ignorée(s) : un seul lien par email, ligne au meilleur score conservée)` : "") + (invalid.length ? ` · ${invalid.length} email(s) invalide(s) : ${invalid.slice(0, 5).join(", ")}${invalid.length > 5 ? "…" : ""}` : ""));

  const fromName = process.env.MAIL_FROM_NAME ?? "Elite Experience";
  const from = process.env.MAIL_FROM ?? process.env.SMTP_USER ?? "";
  const closesAt = await getClosesAt();
  const closesAtLabel = closesAt ? formatClosesAt(closesAt) : null;
  if (!closesAtLabel) console.warn("⚠️  Aucune date limite fixée dans l'espace correcteur : l'email n'en mentionnera pas.");

  if (args.simuler) {
    console.log(`\nSimulation — expéditeur : ${fromName} <${from || "(MAIL_FROM manquant)"}> · date limite : ${closesAtLabel ?? "aucune"}`);
    for (const r of recipients.slice(0, 5)) console.log(`  → ${r.name ?? "(sans nom)"} <${r.email}>`);
    if (recipients.length > 5) console.log(`  … et ${recipients.length - 5} autre(s).`);
    console.log("\nAperçu du texte :\n" + "-".repeat(60));
    console.log(invitationText({ name: recipients[0]?.name ?? null, link: `${baseUrl || "https://exemple"}/t/EXEMPLE`, closesAtLabel, fromName }));
    await closeDb();
    return;
  }

  const missing = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS"].filter((k) => !process.env[k]);
  if (missing.length || !from) {
    console.error(`Variables manquantes dans .env.local : ${[...missing, ...(from ? [] : ["MAIL_FROM"])].join(", ")}`);
    process.exitCode = 1; await closeDb(); return;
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

  const send = (to: string, name: string | null, link: string) =>
    transporter.sendMail({
      from: { name: fromName, address: from },
      to,
      replyTo: from,
      subject: INVITATION_SUBJECT,
      text: invitationText({ name, link, closesAtLabel, fromName }),
      html: invitationHtml({ name, link, closesAtLabel, fromName }),
    });

  if (args.test) {
    await send(args.test, "Candidat(e) Test", `${baseUrl}/t/EXEMPLE-lien-factice`);
    console.log(`Email d'exemple envoyé à ${args.test} (lien factice, aucun candidat contacté).`);
    await closeDb();
    return;
  }

  const delay = args.delai ?? 1500;
  const batch = args.lot ?? null;
  const log: string[] = [["email", "nom", "lien", "statut", "detail"].map(csvCell).join(";")];
  let sent = 0, skipped = 0, failed = 0;
  const limit = args.limite && args.limite > 0 ? args.limite : Infinity;

  for (const r of recipients) {
    if (sent + failed >= limit) break;
    let candidate: Candidate;
    try {
      candidate = (await ensureLinkFor(r, batch)).candidate;
    } catch (err) {
      failed += 1;
      log.push([r.email, r.name, "", "echec", `lien : ${err instanceof Error ? err.message : String(err)}`].map(csvCell).join(";"));
      continue;
    }
    const link = linkFor(baseUrl, candidate.token);
    if (candidate.invited_at && !args.forcer) {
      skipped += 1;
      log.push([r.email, r.name, link, "deja_envoye", candidate.invited_at].map(csvCell).join(";"));
      continue;
    }
    try {
      await sendWithRateLimitRetry(() => send(r.email, r.name, link));
      await markInvited(candidate.id, new Date().toISOString());
      sent += 1;
      log.push([r.email, r.name, link, "envoye", ""].map(csvCell).join(";"));
      process.stdout.write(`\r${sent} envoyé(s) · ${skipped} déjà envoyé(s) · ${failed} échec(s)   `);
    } catch (err) {
      failed += 1;
      const msg = err instanceof Error ? err.message : String(err);
      log.push([r.email, r.name, link, "echec", msg].map(csvCell).join(";"));
      console.error(`\n✖ ${r.email} : ${msg}`);
    }
    await new Promise((res) => setTimeout(res, delay));
  }

  const stamp = new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "h");
  const out = path.resolve(`envois-${stamp}.csv`);
  writeFileSync(out, "﻿" + log.join("\r\n"), "utf8");
  console.log(`\n\nTerminé : ${sent} envoyé(s), ${skipped} déjà envoyé(s) (ignorés), ${failed} échec(s).`);
  console.log(`Journal : ${out}` + (failed ? " — relancez la même commande pour réessayer les échecs : les emails déjà envoyés sont ignorés." : ""));
  transporter.close();
  await closeDb();
}

main().catch(async (err) => {
  console.error(err instanceof Error ? err.message : err);
  await closeDb();
  process.exitCode = 1;
});
