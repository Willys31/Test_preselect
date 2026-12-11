/**
 * Réponse négative aux candidats « Liste d'attente » et « Non retenu » : un email de
 * remerciement par personne (lib/remerciement-email.ts), depuis la boîte de l'entreprise.
 * Les destinataires sont lus directement dans la base (décision actuelle du test) ; un
 * candidat qui figure dans un planning d'entretien n'est jamais contacté.
 *
 *   npm run remercier -- --simuler
 *   npm run remercier -- --test moi@exemple.com
 *   npm run remercier -- --decision attente --limite 5
 *   npm run remercier
 *
 * Chaque envoi est noté en base (candidates.thanked_at) : relancer la commande n'écrit
 * qu'à ceux qui n'ont pas encore reçu l'email (--forcer pour renvoyer).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { closeDb, getDb, listCandidatesWithSubmissions, type Candidate } from "../lib/db";
import { titleCase } from "../lib/entretiens";
import { createMailer } from "../lib/mailer";
import { remerciementHtml, remerciementProvisoire, remerciementSujet, remerciementTexte } from "../lib/remerciement-email";
import { computeResult } from "../lib/results";
import { DECISION_LABEL, type DecisionCode } from "../lib/test-content";

type Args = { test?: string; decision?: DecisionCode; limite?: number; delai?: number; simuler?: boolean; forcer?: boolean; aide?: boolean };

function parseArgs(argv: string[]): Args {
  const a: Args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const k = argv[i];
    const next = () => argv[++i];
    if (k === "--test" || k === "-t") a.test = next();
    else if (k === "--decision" || k === "-d") a.decision = next() as DecisionCode;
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
  console.log(`Usage : npm run remercier -- [--test <email>] [--decision attente|non_retenu] [--limite N] [--delai ms] [--simuler] [--forcer]

  --test, -t       envoie un seul email d'exemple à cette adresse (rien aux candidats)
  --decision, -d   ne contacter qu'une catégorie : attente (liste d'attente) ou non_retenu
  --limite, -n     n'envoyer qu'aux N premiers
  --delai          pause entre deux envois, en ms (défaut 3000)
  --simuler        n'envoie rien : liste les destinataires et écrit convocations/apercu-remerciement.html
  --forcer         renvoie aussi à ceux qui ont déjà reçu l'email`);
}

const APERCU = path.resolve("convocations/apercu-remerciement.html");
const masque = (email: string) => email.replace(/^(.{2}).*(@.*)$/, "$1***$2");
const nomDe = (c: Candidate) => titleCase((c.name ?? c.invite_name ?? "").trim());

const RATE_LIMIT_RE = /too many|refrain from sending|rate ?limit|quota|421|450|451/i;
async function envoyerAvecReprise(fn: () => Promise<unknown>): Promise<void> {
  for (let attempt = 0; ; attempt += 1) {
    try { await fn(); return; }
    catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!RATE_LIMIT_RE.test(msg) || attempt >= 12) throw err;
      console.log(`\n⏸ Limite d'envoi atteinte (${msg.split("\n")[0].slice(0, 60)}). Pause de 10 min puis reprise… (${attempt + 1}/12)`);
      await new Promise((res) => setTimeout(res, 10 * 60 * 1000));
    }
  }
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (args.aide) { usage(); return; }
  if (args.decision && args.decision !== "attente" && args.decision !== "non_retenu") throw new Error("--decision attend « attente » ou « non_retenu ».");

  const db = await getDb();
  const [rows, conv] = await Promise.all([listCandidatesWithSubmissions(), db.execute("SELECT candidate_id FROM convocations")]);
  const convoques = new Set(conv.rows.map((r) => String(r.candidate_id)));

  type Cible = { candidate: Candidate; decision: DecisionCode; total: number | null };
  const cibles: Cible[] = [];
  const sansEmail: string[] = [];
  let protegees = 0;
  for (const { candidate, submission } of rows) {
    if (!submission) continue;
    const res = computeResult(submission);
    const code = res.decision?.code;
    if (code !== "attente" && code !== "non_retenu") continue;
    if (args.decision && code !== args.decision) continue;
    if (convoques.has(candidate.id)) { protegees += 1; continue; } // dans un planning d'entretien : jamais de réponse négative
    if (!candidate.email) { sansEmail.push(nomDe(candidate)); continue; }
    cibles.push({ candidate, decision: code, total: res.total });
  }
  cibles.sort((a, b) => a.decision.localeCompare(b.decision) || (b.total ?? 0) - (a.total ?? 0));

  const nb = { attente: cibles.filter((c) => c.decision === "attente").length, non: cibles.filter((c) => c.decision === "non_retenu").length };
  console.log(`${cibles.length} candidat(s) à remercier : ${nb.attente} liste d'attente, ${nb.non} non retenu(s)` +
    (protegees ? ` · ${protegees} écarté(s) car présent(s) dans un planning d'entretien` : "") +
    (sansEmail.length ? ` · ${sansEmail.length} sans email (${sansEmail.join(" ; ")})` : ""));

  if (args.simuler) {
    mkdirSync(path.dirname(APERCU), { recursive: true });
    writeFileSync(APERCU, remerciementHtml({ nom: "Candidat(e) Test" }), "utf8");
    console.log(`\nSujet : ${remerciementSujet()}\n\n${remerciementTexte({ nom: "Candidat(e) Test" })}\n\nAperçu HTML : ${APERCU}\n`);
    for (const c of cibles) console.log(`  - ${nomDe(c.candidate)} <${masque(c.candidate.email!)}> · ${DECISION_LABEL[c.decision]} · ${c.total ?? "?"}/10${c.candidate.thanked_at ? " · déjà envoyé" : ""}`);
    console.log("\nSimulation : rien n'a été envoyé.");
    return;
  }

  const mailer = createMailer();
  await mailer.transporter.verify();
  console.log(`Connexion SMTP OK · expéditeur : ${mailer.fromName} <${masque(mailer.from)}>`);
  const from = { name: mailer.fromName, address: mailer.from };

  if (args.test) {
    const r = { nom: "Candidat(e) Test" };
    await mailer.transporter.sendMail({ from, to: args.test, replyTo: mailer.from, subject: `[TEST] ${remerciementSujet()}`, text: remerciementTexte(r), html: remerciementHtml(r) });
    console.log(`Email de test envoyé à ${args.test}. Aucun candidat contacté.`);
    mailer.transporter.close();
    return;
  }
  if (remerciementProvisoire()) throw new Error("Le modèle contient encore « À COMPLÉTER » (lib/remerciement-email.ts).");

  let aEnvoyer = cibles.filter((c) => args.forcer || !c.candidate.thanked_at);
  const ignores = cibles.length - aEnvoyer.length;
  if (args.limite && Number.isFinite(args.limite)) aEnvoyer = aEnvoyer.slice(0, args.limite);
  const delai = args.delai ?? 3000;
  console.log(`${aEnvoyer.length} email(s) à envoyer` + (ignores ? ` (${ignores} déjà remercié(s), ignorés)` : "") + ` · pause ${delai} ms.\n`);

  const journal = ["email;nom;decision;resultat;detail;date"];
  let envoyes = 0;
  let echecs = 0;
  for (const [i, c] of aEnvoyer.entries()) {
    const email = c.candidate.email!;
    const r = { nom: nomDe(c.candidate) };
    try {
      await envoyerAvecReprise(() => mailer.transporter.sendMail({ from, to: email, replyTo: mailer.from, subject: remerciementSujet(), text: remerciementTexte(r), html: remerciementHtml(r) }));
      await db.execute({ sql: "UPDATE candidates SET thanked_at = ? WHERE id = ?", args: [new Date().toISOString(), c.candidate.id] });
      envoyes += 1;
      journal.push([email, r.nom, c.decision, "envoye", "", new Date().toISOString()].map((v) => `"${v.replace(/"/g, '""')}"`).join(";"));
      process.stdout.write(`\r${i + 1}/${aEnvoyer.length} envoyé(s) · dernier : ${masque(email)}      `);
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).split("\n")[0];
      echecs += 1;
      journal.push([email, r.nom, c.decision, "echec", msg, new Date().toISOString()].map((v) => `"${v.replace(/"/g, '""')}"`).join(";"));
      console.log(`\n✗ ${r.nom} <${masque(email)}> : ${msg}`);
    }
    if (i < aEnvoyer.length - 1) await new Promise((res) => setTimeout(res, delai));
  }
  const out = path.resolve(`envois-remerciements-${new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "h")}.csv`);
  writeFileSync(out, "\uFEFF" + journal.join("\r\n"), "utf8");
  console.log(`\n\nTerminé : ${envoyes} envoyé(s), ${echecs} échec(s), ${ignores} déjà remercié(s).\nJournal : ${out}`);
  mailer.transporter.close();
}

main()
  .catch((err) => { console.error(`\nErreur : ${err instanceof Error ? err.message : String(err)}`); process.exitCode = 1; })
  .finally(() => closeDb());
