import { displayName, jourRelance, listConvocations, type Creneau } from "./convocations";
import { getDb, listCandidatesWithSubmissions, type ConvocationRow, type Rsvp } from "./db";
import { TAILLE_GROUPE } from "./entretiens";
import type { StatutRelance } from "./relance-email";
import { computeResult } from "./results";

/**
 * Session de rattrapage des entretiens : les convoqués absents ou sans réponse (listés
 * dans une feuille par le recruteur) sont placés sur le jour de relance (dernier jour de
 * JOURS_ENTRETIEN) dans la table `convocations`, **en attente de créneau** : le créneau
 * est attribué au moment où le candidat clique « Je confirme ma présence », dans l'ordre
 * des confirmations (lib/convocations.ts : attribuerCreneau). Ils gardent ainsi leurs
 * boutons de présence (/presence/<jeton>) et apparaissent dans /admin/entretiens.
 *
 * Utilisé par scripts/envoyer-relance.ts.
 */

export type ARelancer = { email: string; nomFeuille: string; statut: StatutRelance };

export type Affecte = {
  candidateId: string;
  nom: string;
  email: string;
  statut: StatutRelance;
  note: number;
  /** Réponse donnée à la première convocation (avant remise à zéro). */
  rsvpPrecedent: Rsvp | null;
  /** Déjà placé sur la session de rattrapage lors d'un passage précédent. */
  dejaPlace: boolean;
  /** Email de relance déjà parti lors d'un passage précédent. */
  dejaRelance: boolean;
  /** Créneau déjà attribué (a confirmé depuis la relance précédente). */
  creneau: Creneau | null;
  existant: ConvocationRow | null;
};

export type PlanRelance = {
  date: string;
  jour: string;
  /** Créneaux du jour, dans l'ordre d'attribution. */
  slots: Creneau[];
  affectes: Affecte[];
  /** Emails absents de la base : à contacter autrement. */
  inconnus: ARelancer[];
  /** Candidats de la feuille qui n'avaient pas de convocation : ajoutés au planning. */
  ajoutes: string[];
};

/** Prépare la liste sans rien écrire. */
export async function planifierRelance(liste: ARelancer[]): Promise<PlanRelance> {
  const { date, jour, slots } = jourRelance();
  const [rows, existants] = await Promise.all([listCandidatesWithSubmissions(), listConvocations()]);
  const byEmail = new Map<string, (typeof rows)[number]>();
  for (const r of rows) if (r.candidate.email) byEmail.set(r.candidate.email.trim().toLowerCase(), r);
  const convById = new Map(existants.map((e) => [e.candidate_id, e]));

  const inconnus: ARelancer[] = [];
  const ajoutes: string[] = [];
  const affectes: Affecte[] = [];
  const vus = new Set<string>();
  for (const l of liste) {
    const email = l.email.trim().toLowerCase();
    if (vus.has(email)) continue;
    vus.add(email);
    const row = byEmail.get(email);
    if (!row) { inconnus.push(l); continue; }
    const existant = convById.get(row.candidate.id) ?? null;
    if (!existant) ajoutes.push(displayName(row.candidate));
    const dejaPlace = existant?.date === date;
    affectes.push({
      candidateId: row.candidate.id,
      nom: displayName(row.candidate) || l.nomFeuille,
      email,
      statut: l.statut,
      note: existant?.note ?? (row.submission ? (computeResult(row.submission).total ?? 0) : 0),
      rsvpPrecedent: existant?.rsvp ?? null,
      dejaPlace,
      // Relance partie : le jour de rattrapage a été communiqué (maj_at posé par marquerRelanceEnvoyee).
      dejaRelance: Boolean(dejaPlace && existant?.maj_at),
      creneau: dejaPlace && existant && !existant.attente ? (slots.find((s) => s.numero === existant.groupe) ?? null) : null,
      existant,
    });
  }
  if (affectes.length > slots.length * TAILLE_GROUPE) {
    throw new Error(`${affectes.length} candidats à relancer pour ${slots.length * TAILLE_GROUPE} places le ${jour} : ajoutez des créneaux dans lib/entretiens.ts.`);
  }
  affectes.sort((a, b) => a.statut.localeCompare(b.statut) || b.note - a.note || a.nom.localeCompare(b.nom, "fr", { sensitivity: "base" }));
  return { date, jour, slots, affectes, inconnus, ajoutes };
}

/**
 * Écrit la liste en base : chaque candidat passe sur le jour de rattrapage, en attente de
 * créneau (groupe provisoire = premier créneau), réponse précédente remise à zéro.
 * Ceux qui y sont déjà (passage précédent) ne bougent pas.
 */
export async function enregistrerPlanRelance(plan: PlanRelance): Promise<void> {
  const db = await getDb();
  const now = new Date().toISOString();
  const s = plan.slots[0];
  const stmts: { sql: string; args: (string | number | null)[] }[] = [];
  for (const a of plan.affectes) {
    if (a.dejaPlace) continue;
    if (a.existant) {
      stmts.push({
        sql: `UPDATE convocations SET groupe = ?, date = ?, jour = ?, debut = ?, fin = ?, rang = 0, attente = 1,
                rsvp = NULL, rsvp_at = NULL, send_error = NULL
              WHERE candidate_id = ?`,
        args: [s.numero, s.date, s.jour, s.debut, s.fin, a.candidateId],
      });
    } else {
      stmts.push({
        sql: "INSERT INTO convocations (candidate_id, groupe, date, jour, debut, fin, rang, note, planned_at, attente) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 1)",
        args: [a.candidateId, s.numero, s.date, s.jour, s.debut, s.fin, a.note, now],
      });
    }
  }
  if (stmts.length) await db.batch(stmts, "write");
}

/** Note l'envoi de la relance (sent_at / maj_at) ; le créneau n'est communiqué qu'à la confirmation. */
export async function marquerRelanceEnvoyee(candidateId: string, email: string): Promise<void> {
  const db = await getDb();
  const at = new Date().toISOString();
  await db.execute({
    sql: "UPDATE convocations SET sent_at = ?, sent_to = ?, sent_groupe = NULL, maj_at = ?, send_error = NULL WHERE candidate_id = ?",
    args: [at, email, at, candidateId],
  });
}

export async function marquerRelanceEchec(candidateId: string, message: string): Promise<void> {
  const db = await getDb();
  await db.execute({ sql: "UPDATE convocations SET send_error = ? WHERE candidate_id = ?", args: [message.slice(0, 500), candidateId] });
}
