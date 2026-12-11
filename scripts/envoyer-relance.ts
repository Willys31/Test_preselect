/**
 * Session de rattrapage des entretiens : relance des convoqués absents ou sans réponse.
 *
 * À partir d'une feuille (CSV avec Nom, Email, Statut « Absent » / « Sans réponse »), le script
 * place chaque candidat sur le jour de relance (dernier jour de lib/entretiens.ts) dans la table
 * `convocations` de la plateforme, en attente de créneau, puis lui envoie l'email de
 * lib/relance-email.ts avec ses boutons « Je confirme ma présence » / « Je ne pourrai pas venir ».
 * Le créneau (groupes de 20) est attribué au clic « Je confirme », dans l'ordre des confirmations,
 * et confirmé au candidat par email. Les réponses arrivent dans /admin/entretiens.
 *
 *   npm run relance -- --fichier candidats-relance.csv --simuler
 *   npm run relance -- --fichier candidats-relance.csv --test moi@exemple.com
 *   npm run relance -- --fichier candidats-relance.csv --limite 5
 *   npm run relance -- --fichier candidats-relance.csv
 *
 * Chaque envoi est noté en base (et dans envois-relance-<date>.csv) : relancer la commande
 * n'écrit qu'à ceux qui n'ont pas encore reçu l'email (--forcer pour renvoyer).
 * Depuis Google Sheets : Fichier → Télécharger → CSV.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { liensPresence } from "../lib/convocations";
import { closeDb } from "../lib/db";
import { heure, parseCsv } from "../lib/entretiens";
import { createMailer } from "../lib/mailer";
import {
  enregistrerPlanRelance,
  marquerRelanceEchec,
  marquerRelanceEnvoyee,
  planifierRelance,
  type Affecte,
  type ARelancer,
  type PlanRelance,
} from "../lib/relance";
import { listeCreneaux, relanceHtml, relanceProvisoire, relanceSujet, relanceTexte, type RelanceInput, type StatutRelance } from "../lib/relance-email";
import { TAILLE_GROUPE } from "../lib/entretiens";

type Args = { fichier?: string; test?: string; statut?: StatutRelance; limite?: number; delai?: number; simuler?: boolean; forcer?: boolean; aide?: boolean };

function parseArgs(argv: string[]): Args {
  const a: Args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    const next = () => argv[++i];
    if (k === "--fichier" || k === "-f") a.fichier = next();
    else if (k === "--test" || k === "-t") a.test = next();
    else if (k === "--statut" || k === "-s") a.statut = next() as StatutRelance;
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
  console.log(`Usage : npm run relance -- --fichier <csv> [--test <email>] [--statut absent|sans_reponse] [--limite N] [--delai ms] [--simuler] [--forcer]

  --fichier, -f   CSV des candidats à relancer (colonnes Nom, Email, Statut)
  --test, -t      envoie un seul email d'exemple à cette adresse (rien aux candidats, rien en base)
  --statut, -s    ne relancer que les « absent » ou les « sans_reponse »
  --limite, -n    n'envoyer qu'aux N premiers (pour un premier lot)
  --delai         pause entre deux envois, en ms (défaut 3000)
  --simuler       n'envoie rien, n'écrit rien : affiche les groupes et écrit convocations/apercu-relance.html
  --forcer        renvoie aussi à ceux qui ont déjà reçu la relance`);
}

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const APERCU = path.resolve("convocations/apercu-relance.html");
const strip = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const masque = (email: string) => email.replace(/^(.{2}).*(@.*)$/, "$1***$2");

function findColumn(header: string[], patterns: RegExp[]): number {
  const cells = header.map(strip);
  for (const re of patterns) {
    const i = cells.findIndex((c) => re.test(c));
    if (i >= 0) return i;
  }
  return -1;
}

function parseStatut(raw: string): StatutRelance | null {
  const s = strip(raw);
  if (/absent/.test(s)) return "absent";
  if (/non convoqu|jamais convoqu|nouveau|retenu/.test(s)) return "non_convoque";
  if (/sans|aucune|pas de rep|no ?answer/.test(s)) return "sans_reponse";
  return null;
}

function lireFeuille(file: string): { liste: ARelancer[]; invalides: string[]; doublons: number; sansStatut: string[] } {
  const text = readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  const firstLine = text.split(/\r?\n/)[0] ?? "";
  const rows = parseCsv(firstLine.includes(";") ? text : text.replace(/,/g, ";"));
  if (rows.length < 2) throw new Error("Fichier vide ou sans ligne de données.");
  const header = rows[0];
  const iEmail = findColumn(header, [/e-?mail|courriel/]);
  const iNom = findColumn(header, [/^nom/, /nom/, /prenom/]);
  const iStatut = findColumn(header, [/statut|status|presence|reponse/]);
  if (iEmail < 0) throw new Error(`Colonne Email introuvable. Colonnes : ${header.join(" | ")}`);
  if (iNom < 0) throw new Error(`Colonne Nom introuvable. Colonnes : ${header.join(" | ")}`);

  const liste: ARelancer[] = [];
  const invalides: string[] = [];
  const sansStatut: string[] = [];
  const vus = new Set<string>();
  let doublons = 0;
  for (const r of rows.slice(1)) {
    const email = (r[iEmail] ?? "").trim().toLowerCase();
    const nom = (r[iNom] ?? "").trim().replace(/\s+/g, " ");
    const brut = iStatut >= 0 ? (r[iStatut] ?? "").trim() : "";
    if (!email && !nom) continue;
    if (!EMAIL_RE.test(email)) { invalides.push(`${nom || "(sans nom)"} <${email || "vide"}>`); continue; }
    if (vus.has(email)) { doublons += 1; continue; }
    vus.add(email);
    let statut = parseStatut(brut);
    if (!statut) { sansStatut.push(nom || email); statut = "sans_reponse"; }
    liste.push({ email, nomFeuille: nom, statut });
  }
  return { liste, invalides, doublons, sansStatut };
}

function afficherPlan(plan: PlanRelance): void {
  const ouverts = creneauxOuverts(plan);
  console.log(`\nSession de rattrapage : ${plan.jour}, créneaux ${listeCreneaux(ouverts.map((c) => c.debut))} (${TAILLE_GROUPE} places chacun, attribués dans l'ordre des confirmations).`);
  console.log(`\n${plan.affectes.length} candidat(s) à relancer :`);
  for (const a of plan.affectes) {
    const etat = a.creneau
      ? `a confirmé · créneau ${heure(a.creneau.debut)}`
      : a.dejaRelance
        ? "relance déjà envoyée"
        : a.dejaPlace
          ? "déjà placé, relance à envoyer"
          : a.existant
            ? `était groupe ${a.existant.groupe}`
            : "nouveau dans le planning";
    console.log(`  - ${a.nom} <${masque(a.email)}> · ${a.statut} · note ${a.note} · ${etat}`);
  }
  if (plan.ajoutes.length) console.log(`\nℹ ${plan.ajoutes.length} candidat(s) sans convocation précédente, ajouté(s) au planning : ${plan.ajoutes.join(" ; ")}`);
  if (plan.inconnus.length) console.log(`\n⚠ ${plan.inconnus.length} email(s) inconnu(s) de la plateforme, à contacter autrement : ${plan.inconnus.map((i) => `${i.nomFeuille} <${masque(i.email)}>`).join(" ; ")}`);
  const confirmes = plan.affectes.filter((a) => a.rsvpPrecedent === "oui" && !a.dejaPlace);
  if (confirmes.length) console.log(`\nℹ ${confirmes.length} de ces candidats avaient cliqué « Je confirme » pour la première session : ${confirmes.map((c) => c.nom).join(" ; ")}`);
}

/** Créneaux annoncés dans l'email : autant qu'il en faut pour tous les relancés. */
function creneauxOuverts(plan: PlanRelance): typeof plan.slots {
  return plan.slots.slice(0, Math.max(1, Math.ceil(plan.affectes.length / TAILLE_GROUPE)));
}

function input(plan: PlanRelance, a: Pick<Affecte, "nom" | "statut">, liens: { lienOui: string; lienNon: string }): RelanceInput {
  const ouverts = creneauxOuverts(plan);
  return { nom: a.nom, statut: a.statut, jour: plan.jour, creneaux: listeCreneaux(ouverts.map((c) => c.debut)), premier: heure(ouverts[0].debut), ...liens };
}

const RATE_LIMIT_RE = /too many|refrain from sending|rate ?limit|quota|421|450|451/i;
const RATE_LIMIT_PAUSE_MS = 10 * 60 * 1000;
const RATE_LIMIT_MAX_WAITS = 12;

async function envoyerAvecReprise(fn: () => Promise<unknown>): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try { await fn(); return; }
    catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!RATE_LIMIT_RE.test(msg) || attempt >= RATE_LIMIT_MAX_WAITS) throw err;
      console.log(`\n⏸ Limite d'envoi atteinte (${msg.split("\n")[0].slice(0, 60)}). Pause de 10 min puis reprise… (${attempt + 1}/${RATE_LIMIT_MAX_WAITS})`);
      await new Promise((res) => setTimeout(res, RATE_LIMIT_PAUSE_MS));
    }
  }
}

const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.aide || !args.fichier) { usage(); process.exitCode = args.aide ? 0 : 1; return; }
  if (args.statut && !["absent", "sans_reponse", "non_convoque"].includes(args.statut)) throw new Error("--statut attend « absent », « sans_reponse » ou « non_convoque ».");

  const baseUrl = (process.env.APP_URL ?? "").trim().replace(/\/+$/, "");
  const { liste, invalides, doublons, sansStatut } = lireFeuille(args.fichier);
  const nb = { absent: liste.filter((d) => d.statut === "absent").length, sans: liste.filter((d) => d.statut === "sans_reponse").length, nouveaux: liste.filter((d) => d.statut === "non_convoque").length };
  console.log(`${liste.length} candidat(s) dans ${args.fichier} : ${nb.absent} absent(s), ${nb.sans} sans réponse, ${nb.nouveaux} jamais convoqué(s)` + (doublons ? ` · ${doublons} doublon(s) ignoré(s)` : ""));
  if (invalides.length) console.log(`⚠ ${invalides.length} ligne(s) sans email valide, ignorée(s) : ${invalides.join(" ; ")}`);
  if (sansStatut.length) console.log(`ℹ ${sansStatut.length} ligne(s) sans statut, traitée(s) comme « sans réponse » : ${sansStatut.join(" ; ")}`);

  const plan = await planifierRelance(liste);
  afficherPlan(plan);

  // Jeton « exemple » : n'ouvre aucune convocation réelle.
  const exemple = (): RelanceInput =>
    input(plan, { nom: "Candidat(e) Test", statut: args.statut ?? "absent" }, liensPresence(baseUrl || "http://localhost:3000", "exemple"));

  if (args.simuler) {
    const ex = exemple();
    mkdirSync(path.dirname(APERCU), { recursive: true });
    writeFileSync(APERCU, relanceHtml(ex), "utf8");
    console.log(`\nSujet : ${relanceSujet(ex)}\n\n${relanceTexte(ex)}\n\nAperçu HTML : ${APERCU}`);
    console.log("\nSimulation : rien n'a été envoyé ni enregistré.");
    return;
  }

  if (!/^https:\/\//.test(baseUrl) || /localhost|127\.0\.0\.1/.test(baseUrl)) {
    throw new Error(`APP_URL doit être l'adresse publique de la plateforme (https://…) pour que les boutons fonctionnent : « ${baseUrl || "vide"} ».`);
  }
  const mailer = createMailer();
  await mailer.transporter.verify();
  console.log(`\nConnexion SMTP OK · expéditeur : ${mailer.fromName} <${masque(mailer.from)}>`);
  const from = { name: mailer.fromName, address: mailer.from };

  if (args.test) {
    const ex = exemple();
    await mailer.transporter.sendMail({ from, to: args.test, replyTo: mailer.from, subject: `[TEST] ${relanceSujet(ex)}`, text: relanceTexte(ex), html: relanceHtml(ex) });
    console.log(`Email de test envoyé à ${args.test} (variante « ${ex.statut} », boutons de démonstration). Aucun candidat contacté, rien enregistré.`);
    mailer.transporter.close();
    return;
  }

  if (relanceProvisoire()) throw new Error("Le modèle contient encore « À COMPLÉTER » : complétez lib/relance-email.ts avant l'envoi réel.");

  await enregistrerPlanRelance(plan);
  console.log("Candidats placés sur la session de rattrapage, en attente de créneau : visibles dans /admin/entretiens.");

  let cibles = plan.affectes.filter((a) => (args.forcer || !a.dejaRelance) && !a.creneau);
  const ignores = plan.affectes.length - cibles.length;
  if (args.statut) cibles = cibles.filter((a) => a.statut === args.statut);
  if (args.limite && Number.isFinite(args.limite)) cibles = cibles.slice(0, args.limite);
  const delai = args.delai ?? 3000;
  console.log(`${cibles.length} email(s) à envoyer` + (ignores ? ` (${ignores} déjà relancé(s), ignorés)` : "") + ` · pause ${delai} ms entre deux envois.\n`);

  const journal = ["email;nom;statut;resultat;detail;date"];
  let envoyes = 0;
  let echecs = 0;
  for (const [i, a] of cibles.entries()) {
    const r = input(plan, a, liensPresence(baseUrl, a.candidateId));
    try {
      await envoyerAvecReprise(() => mailer.transporter.sendMail({ from, to: a.email, replyTo: mailer.from, subject: relanceSujet(r), text: relanceTexte(r), html: relanceHtml(r) }));
      await marquerRelanceEnvoyee(a.candidateId, a.email);
      envoyes += 1;
      journal.push([a.email, a.nom, a.statut, "envoye", "", new Date().toISOString()].map(csvCell).join(";"));
      process.stdout.write(`\r${i + 1}/${cibles.length} envoyé(s) · dernier : ${masque(a.email)}      `);
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).split("\n")[0];
      await marquerRelanceEchec(a.candidateId, msg);
      echecs += 1;
      journal.push([a.email, a.nom, a.statut, "echec", msg, new Date().toISOString()].map(csvCell).join(";"));
      console.log(`\n✗ ${a.nom} <${masque(a.email)}> : ${msg}`);
    }
    if (i < cibles.length - 1) await new Promise((res) => setTimeout(res, delai));
  }
  const out = path.resolve(`envois-relance-${new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "h")}.csv`);
  writeFileSync(out, "\uFEFF" + journal.join("\r\n"), "utf8");
  console.log(`\n\nTerminé : ${envoyes} envoyé(s), ${echecs} échec(s), ${ignores} déjà relancé(s).\nJournal : ${out}`);
  mailer.transporter.close();
}

main()
  .catch((err) => {
    console.error(`\nErreur : ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
