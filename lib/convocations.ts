import {
  convocationHtml,
  convocationSujet,
  convocationTexte,
  modeleProvisoire,
  type ConvocationInput,
} from "./convocation-email";
import { makeRsvpToken, readRsvpToken } from "./auth";
import {
  getDb,
  getSetting,
  listCandidatesWithSubmissions,
  rowToConvocation,
  setSetting,
  type Candidate,
  type ConvocationRow,
  type Row,
  type Rsvp,
  type Submission,
} from "./db";
import { CRENEAUX_JOUR, JOURS_ENTRETIEN, TAILLE_GROUPE, heure, pickPhone, titleCase, type Groupe } from "./entretiens";
import { createMailer } from "./mailer";
import { creneauConfirmeHtml, creneauConfirmeSujet, creneauConfirmeTexte } from "./relance-email";
import { computeResult } from "./results";

/**
 * Convocations aux entretiens depuis l'espace correcteur.
 *
 * 1. « Générer le planning » : les candidats actuellement « retenus » sont classés par
 *    note décroissante et répartis en groupes de TAILLE_GROUPE, un créneau par groupe
 *    (jours et créneaux dans lib/entretiens.ts). Le planning est enregistré en base.
 *    Un candidat déjà convoqué garde sa place quoi qu'il arrive : seules les places
 *    non encore envoyées sont recalculées.
 * 2. « Envoyer les convocations » (par groupe) : un email par candidat, noté aussitôt
 *    en base ; relancer n'écrit qu'à ceux qui n'ont pas encore reçu la leur.
 * 3. « Réorganiser selon les réponses » : une fois les réponses reçues, les candidats qui
 *    ont confirmé passent dans les premiers groupes, puis ceux sans réponse, puis ceux qui
 *    ont annoncé leur absence. Un convoqué dont le créneau change est marqué « à prévenir » :
 *    le bouton d'envoi de son groupe lui adresse l'email « nouveau créneau » (les absents
 *    déplacés ne sont pas recontactés).
 */

const PLANNED_AT_KEY = "planning_entretiens_at";
/** Pause entre deux emails (ménage la limite d'envoi de l'hébergeur). */
const DELAY_MS = 400;

export type Creneau = { numero: number; date: string; jour: string; debut: string; fin: string };

/** Tous les créneaux disponibles, dans l'ordre de remplissage (groupe 1 = premier créneau). */
export function creneaux(): Creneau[] {
  return JOURS_ENTRETIEN.flatMap((j) => CRENEAUX_JOUR.map(([debut, fin]) => ({ date: j.date, jour: j.label, debut, fin }))).map(
    (c, i) => ({ numero: i + 1, ...c }),
  );
}

export function capacite(): number {
  return creneaux().length * TAILLE_GROUPE;
}

/** « mardi 8 décembre 2026, de 10h00 à 11h30 » pour le créneau du groupe donné. */
export function creneauLabel(numero: number): string {
  const c = creneaux()[numero - 1];
  return c ? `${c.jour}, de ${heure(c.debut)} à ${heure(c.fin)}` : `groupe ${numero}`;
}

// ---------- Candidats retenus (état actuel) ----------

export type Retenu = { candidate: Candidate; note: number; nom: string; telephone: string };

export function displayName(c: Candidate): string {
  const raw = (c.name ?? c.invite_name ?? "").trim();
  return raw ? titleCase(raw) : (c.email ?? "Candidat");
}

function displayPhone(c: Candidate): string {
  return pickPhone(c.phone ?? "", c.invite_phone ?? "").phone;
}

type CandidateRow = { candidate: Candidate; submission: Submission | null };

/** Candidats dont la décision actuelle est « Retenu en priorité », avec leur note. */
export async function listRetenus(rows?: CandidateRow[]): Promise<Retenu[]> {
  rows ??= await listCandidatesWithSubmissions();
  const out: Retenu[] = [];
  for (const { candidate, submission } of rows) {
    if (!submission) continue;
    const r = computeResult(submission);
    if (r.decision?.code !== "retenu" || r.total === null) continue;
    out.push({ candidate, note: r.total, nom: displayName(candidate), telephone: displayPhone(candidate) });
  }
  return out;
}

// ---------- Planning enregistré ----------

export async function listConvocations(): Promise<ConvocationRow[]> {
  const db = await getDb();
  const res = await db.execute("SELECT * FROM convocations ORDER BY groupe, rang");
  return res.rows.map((r) => rowToConvocation(r as Row));
}

export async function getPlannedAt(): Promise<string | null> {
  return getSetting(PLANNED_AT_KEY);
}

export type PlanificationResult = {
  groupes: number;
  places: number;
  conserves: number;
  /** Retenus sans adresse email : planifiés, mais la convocation ne pourra pas partir. */
  sansEmail: string[];
  /** Déjà convoqués dont la décision n'est plus « retenu » : gardés dans leur groupe. */
  plusRetenus: string[];
};

/**
 * (Re)calcule le planning : garde les candidats déjà convoqués à leur place, retire les
 * places non envoyées, puis remplit les sièges libres avec les retenus actuels par note.
 */
export async function planifier(): Promise<PlanificationResult> {
  const db = await getDb();
  const [rows, existants] = await Promise.all([listCandidatesWithSubmissions(), listConvocations()]);
  const retenus = await listRetenus(rows);
  const retenuById = new Map(retenus.map((r) => [r.candidate.id, r]));
  const candidatById = new Map(rows.map((r) => [r.candidate.id, r.candidate]));
  const slots = creneaux();

  // Un candidat supprimé disparaît du planning ; un candidat déjà convoqué garde sa place,
  // de même que les candidats de la session de rattrapage (gérés par npm run relance).
  const rattrapage = jourRelance().date;
  const fixes = existants.filter((e) => (e.sent_at !== null || e.date === rattrapage) && candidatById.has(e.candidate_id));
  const fixesIds = new Set(fixes.map((f) => f.candidate_id));

  const sieges = new Map<number, number>();
  for (const f of fixes) sieges.set(f.groupe, (sieges.get(f.groupe) ?? 0) + 1);

  // Note décroissante, puis ordre alphabétique : les meilleures notes forment le groupe 1.
  const aPlacer = retenus
    .filter((r) => !fixesIds.has(r.candidate.id))
    .map((r) => ({ id: r.candidate.id, nom: r.nom, note: r.note }))
    .sort((a, b) => b.note - a.note || a.nom.localeCompare(b.nom, "fr", { sensitivity: "base" }));

  const nouveaux: { id: string; groupe: number; note: number }[] = [];
  let g = 1;
  for (const c of aPlacer) {
    while (g <= slots.length && (sieges.get(g) ?? 0) >= TAILLE_GROUPE) g += 1;
    if (g > slots.length) {
      throw new Error(
        `${retenus.length} retenus pour ${capacite()} places (${slots.length} créneaux de ${TAILLE_GROUPE}) : ajoutez un jour ou des créneaux dans lib/entretiens.ts.`,
      );
    }
    nouveaux.push({ id: c.id, groupe: g, note: c.note });
    sieges.set(g, (sieges.get(g) ?? 0) + 1);
  }

  // Rang dans chaque groupe : note décroissante puis nom, convoqués et nouveaux confondus.
  const membres = [
    ...fixes.map((f) => ({
      id: f.candidate_id,
      groupe: f.groupe,
      note: retenuById.get(f.candidate_id)?.note ?? f.note,
      nom: displayName(candidatById.get(f.candidate_id)!),
    })),
    ...nouveaux.map((n) => ({ ...n, nom: retenuById.get(n.id)?.nom ?? "" })),
  ];
  const rang = new Map<string, number>();
  for (const slot of slots) {
    membres
      .filter((m) => m.groupe === slot.numero)
      .sort((a, b) => b.note - a.note || a.nom.localeCompare(b.nom, "fr", { sensitivity: "base" }))
      .forEach((m, i) => rang.set(m.id, i + 1));
  }

  const now = new Date().toISOString();
  const stmts: { sql: string; args: (string | number | null)[] }[] = [
    { sql: "DELETE FROM convocations WHERE sent_at IS NULL AND date <> ?", args: [rattrapage] },
  ];
  for (const f of fixes) stmts.push({ sql: "UPDATE convocations SET rang = ? WHERE candidate_id = ?", args: [rang.get(f.candidate_id) ?? f.rang, f.candidate_id] });
  for (const n of nouveaux) {
    const slot = slots[n.groupe - 1];
    stmts.push({
      sql: "INSERT INTO convocations (candidate_id, groupe, date, jour, debut, fin, rang, note, planned_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      args: [n.id, n.groupe, slot.date, slot.jour, slot.debut, slot.fin, rang.get(n.id) ?? 0, n.note, now],
    });
  }
  // Lignes orphelines (candidat supprimé) : on nettoie.
  stmts.push({ sql: "DELETE FROM convocations WHERE candidate_id NOT IN (SELECT id FROM candidates)", args: [] });
  await db.batch(stmts, "write");
  await setSetting(PLANNED_AT_KEY, now);

  const nbGroupes = Math.max(0, ...fixes.map((f) => f.groupe), ...nouveaux.map((n) => n.groupe));
  return {
    groupes: nbGroupes,
    places: fixes.length + nouveaux.length,
    conserves: fixes.length,
    sansEmail: retenus.filter((r) => !r.candidate.email).map((r) => r.nom),
    plusRetenus: fixes.filter((f) => !retenuById.has(f.candidate_id)).map((f) => displayName(candidatById.get(f.candidate_id)!)),
  };
}

// ---------- Réorganisation selon les réponses ----------

export type ReorganisationResult = {
  groupes: number;
  places: number;
  /** Candidats ayant confirmé leur présence : placés en premier. */
  confirmes: number;
  /** Convoqués sans réponse (et retenus pas encore convoqués) : placés ensuite. */
  sansReponse: number;
  /** Candidats ayant annoncé leur absence : placés en dernier. */
  absents: number;
  /** Déjà convoqués dont le créneau change et qui recevront l'email « nouveau créneau ». */
  aPrevenir: number;
  /** Absents qui changent de groupe lors de cette réorganisation : déplacés sans être recontactés. */
  absentsDeplaces: number;
  /** Autres convoqués : créneau communiqué inchangé (ou absent qui ne bouge pas). */
  inchanges: number;
};

type PlaceAReorganiser = {
  id: string;
  nom: string;
  note: number;
  rsvp: Rsvp | null;
  existant: ConvocationRow | null;
};

type Affectation = { id: string; groupe: number; rang: number; note: number; existant: ConvocationRow | null };

/** Convoqués actuels (toutes réponses) + retenus pas encore planifiés, avec leur note du jour. */
async function chargerPlaces(): Promise<PlaceAReorganiser[]> {
  const [rows, existants] = await Promise.all([listCandidatesWithSubmissions(), listConvocations()]);
  const retenus = await listRetenus(rows);
  const retenuById = new Map(retenus.map((r) => [r.candidate.id, r]));
  const candidatById = new Map(rows.map((r) => [r.candidate.id, r.candidate]));
  const places: PlaceAReorganiser[] = [];
  const rattrapage = jourRelance().date;
  for (const e of existants) {
    const cand = candidatById.get(e.candidate_id);
    if (!cand) continue; // candidat supprimé
    if (e.date === rattrapage) continue; // session de rattrapage : créneaux attribués à la confirmation
    places.push({ id: e.candidate_id, nom: displayName(cand), note: retenuById.get(e.candidate_id)?.note ?? e.note, rsvp: e.rsvp, existant: e });
  }
  const dejaPlaces = new Set(existants.map((e) => e.candidate_id));
  for (const r of retenus) {
    if (!dejaPlaces.has(r.candidate.id)) places.push({ id: r.candidate.id, nom: r.nom, note: r.note, rsvp: null, existant: null });
  }
  return places;
}

/** Ordre de passage : confirmés, puis sans réponse, puis absents ; à situation égale, note décroissante puis nom. */
function priorite(rsvp: Rsvp | null): number {
  return rsvp === "oui" ? 0 : rsvp === "non" ? 2 : 1;
}

function calculerReorganisation(places: PlaceAReorganiser[]): { affectations: Affectation[]; resultat: ReorganisationResult } {
  const rattrapage = jourRelance().date;
  const slots = creneaux().filter((c) => c.date !== rattrapage);
  if (places.length > slots.length * TAILLE_GROUPE) {
    throw new Error(
      `${places.length} candidats pour ${slots.length * TAILLE_GROUPE} places (${slots.length} créneaux de ${TAILLE_GROUPE}) : ajoutez un jour ou des créneaux dans lib/entretiens.ts.`,
    );
  }
  const ordre = [...places].sort(
    (a, b) => priorite(a.rsvp) - priorite(b.rsvp) || b.note - a.note || a.nom.localeCompare(b.nom, "fr", { sensitivity: "base" }),
  );
  const affectations: Affectation[] = ordre.map((p, i) => ({
    id: p.id,
    groupe: Math.floor(i / TAILLE_GROUPE) + 1,
    rang: (i % TAILLE_GROUPE) + 1,
    note: p.note,
    existant: p.existant,
  }));

  const resultat: ReorganisationResult = {
    groupes: affectations.length ? affectations[affectations.length - 1].groupe : 0,
    places: affectations.length,
    confirmes: places.filter((p) => p.rsvp === "oui").length,
    sansReponse: places.filter((p) => p.rsvp === null).length,
    absents: places.filter((p) => p.rsvp === "non").length,
    aPrevenir: 0,
    absentsDeplaces: 0,
    inchanges: 0,
  };
  for (const a of affectations) {
    const e = a.existant;
    if (!e?.sent_at) continue; // jamais convoqué : il recevra une convocation normale
    // Le créneau communiqué est celui du dernier email ; à défaut (ancienne ligne), le groupe courant.
    const communique = e.sent_groupe ?? e.groupe;
    if (e.rsvp === "non") {
      // Un absent n'est pas recontacté : on signale seulement s'il bouge cette fois-ci.
      if (e.groupe !== a.groupe) resultat.absentsDeplaces += 1;
      else resultat.inchanges += 1;
    } else if (communique !== a.groupe) resultat.aPrevenir += 1;
    else resultat.inchanges += 1;
  }
  return { affectations, resultat };
}

/** Ce que donnerait « Réorganiser selon les réponses » maintenant, sans rien modifier. */
export async function simulerReorganisation(): Promise<ReorganisationResult> {
  return calculerReorganisation(await chargerPlaces()).resultat;
}

/**
 * Réorganise les groupes selon les réponses : confirmés d'abord (groupe 1, 2, …), puis sans
 * réponse, puis absents. Les réponses et les dates d'envoi sont conservées ; un convoqué dont le
 * créneau change devient « à prévenir » (voir Membre.aPrevenir) jusqu'à l'envoi du nouveau créneau.
 */
export async function reorganiserSelonReponses(): Promise<ReorganisationResult> {
  const db = await getDb();
  const { affectations, resultat } = calculerReorganisation(await chargerPlaces());
  const slots = creneaux();
  const now = new Date().toISOString();
  const stmts: { sql: string; args: (string | number | null)[] }[] = [];
  for (const a of affectations) {
    const slot = slots[a.groupe - 1];
    if (a.existant) {
      stmts.push({
        sql: "UPDATE convocations SET groupe = ?, date = ?, jour = ?, debut = ?, fin = ?, rang = ?, note = ? WHERE candidate_id = ?",
        args: [a.groupe, slot.date, slot.jour, slot.debut, slot.fin, a.rang, a.note, a.id],
      });
    } else {
      stmts.push({
        sql: "INSERT INTO convocations (candidate_id, groupe, date, jour, debut, fin, rang, note, planned_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        args: [a.id, a.groupe, slot.date, slot.jour, slot.debut, slot.fin, a.rang, a.note, now],
      });
    }
  }
  stmts.push({ sql: "DELETE FROM convocations WHERE candidate_id NOT IN (SELECT id FROM candidates)", args: [] });
  if (stmts.length) await db.batch(stmts, "write");
  await setSetting(PLANNED_AT_KEY, now);
  return resultat;
}

// ---------- Vue pour la page ----------

export type Membre = ConvocationRow & {
  nom: string;
  email: string | null;
  telephone: string;
  /** Vrai si la décision actuelle est toujours « retenu ». */
  toujoursRetenu: boolean;
  /** Groupe indiqué dans le dernier email reçu, s'il diffère du groupe actuel (déplacé par une réorganisation). */
  ancienGroupe: number | null;
  /** Déplacé, avec une adresse, et pas « absent » : l'email « nouveau créneau » doit lui être envoyé. */
  aPrevenir: boolean;
};

export type GroupeVue = Creneau & {
  membres: Membre[];
  envoyes: number;
  /** Convocations qui peuvent partir : pas encore envoyées, avec une adresse. */
  aEnvoyer: number;
  /** Emails « nouveau créneau » qui peuvent partir (convoqués déplacés, hors absents). */
  aPrevenir: number;
  sansEmail: number;
  echecs: number;
  /** Réponses des candidats depuis l'email. */
  presents: number;
  absents: number;
  /** Convoqués qui n'ont pas encore répondu. */
  sansReponse: number;
};

export type PlanningVue = {
  plannedAt: string | null;
  groupes: GroupeVue[];
  retenus: number;
  /** Retenus actuels absents du planning : il faut le mettre à jour. */
  nonPlanifies: number;
  capacite: number;
  /** Session de rattrapage (npm run relance) : candidats relancés sans créneau attribué. */
  rattrapage: { date: string; jour: string; enAttente: Membre[]; places: number };
};

export async function getPlanning(): Promise<PlanningVue> {
  const [rows, convocations, plannedAt] = await Promise.all([listCandidatesWithSubmissions(), listConvocations(), getPlannedAt()]);
  const byId = new Map(rows.map((r) => [r.candidate.id, r]));
  const retenusIds = new Set<string>();
  for (const r of rows) {
    if (r.submission && computeResult(r.submission).decision?.code === "retenu") retenusIds.add(r.candidate.id);
  }

  const relance = jourRelance();
  const versMembre = (c: ConvocationRow): Membre => {
    const cand = byId.get(c.candidate_id)!.candidate;
    const ancienGroupe = c.sent_at && c.sent_groupe !== null && c.sent_groupe !== c.groupe ? c.sent_groupe : null;
    return {
      ...c,
      nom: displayName(cand),
      email: cand.email,
      telephone: displayPhone(cand),
      toujoursRetenu: retenusIds.has(cand.id),
      ancienGroupe,
      aPrevenir: ancienGroupe !== null && c.rsvp !== "non" && Boolean(cand.email),
    };
  };
  const enAttente = convocations
    .filter((c) => c.attente && byId.has(c.candidate_id))
    .map(versMembre)
    .sort((a, b) => a.nom.localeCompare(b.nom, "fr", { sensitivity: "base" }));

  const groupes: GroupeVue[] = [];
  for (const slot of creneaux()) {
    const membres: Membre[] = convocations
      .filter((c) => c.groupe === slot.numero && !c.attente && byId.has(c.candidate_id))
      .map(versMembre)
      .sort((a, b) => a.rang - b.rang);
    if (membres.length === 0) continue;
    groupes.push({
      ...slot,
      membres,
      envoyes: membres.filter((m) => m.sent_at).length,
      aEnvoyer: membres.filter((m) => !m.sent_at && m.email).length,
      aPrevenir: membres.filter((m) => m.aPrevenir).length,
      sansEmail: membres.filter((m) => !m.email).length,
      echecs: membres.filter((m) => !m.sent_at && m.send_error).length,
      presents: membres.filter((m) => m.rsvp === "oui").length,
      absents: membres.filter((m) => m.rsvp === "non").length,
      sansReponse: membres.filter((m) => m.sent_at && m.rsvp === null).length,
    });
  }
  const planifies = new Set(convocations.map((c) => c.candidate_id));
  return {
    plannedAt,
    groupes,
    retenus: retenusIds.size,
    nonPlanifies: [...retenusIds].filter((id) => !planifies.has(id)).length,
    capacite: capacite(),
    rattrapage: { date: relance.date, jour: relance.jour, enAttente, places: relance.slots.length * TAILLE_GROUPE },
  };
}

/** Planning au format des scripts (lib/entretiens.ts), pour le CSV des jurys. */
export function versGroupes(vue: PlanningVue): Groupe[] {
  return vue.groupes.map((g) => ({
    numero: g.numero,
    date: g.date,
    jour: g.jour,
    debut: g.debut,
    fin: g.fin,
    candidats: g.membres.map((m) => ({ nom: m.nom, email: m.email ?? "", telephone: m.telephone, note: m.note, presence: PRESENCE_LABEL[m.rsvp ?? "aucune"] })),
  }));
}

// ---------- Confirmation de présence (boutons de l'email) ----------

export const PRESENCE_LABEL: Record<Rsvp | "aucune", string> = { oui: "Présent", non: "Absent", aucune: "" };

/** Liens personnels « je confirme » / « je ne pourrai pas venir » pour un candidat. */
export function liensPresence(baseUrl: string, candidateId: string): { lienOui: string; lienNon: string } {
  const base = `${baseUrl.replace(/\/+$/, "")}/presence/${makeRsvpToken(candidateId)}`;
  return { lienOui: `${base}?r=oui`, lienNon: `${base}?r=non` };
}

/** Les réponses sont closes après le jour de l'entretien (heure d'Abidjan = UTC). */
export function reponsesCloses(date: string, now: Date = new Date()): boolean {
  return now.getTime() > new Date(`${date}T23:59:59.000Z`).getTime();
}

export type ConvocationCandidat = ConvocationRow & { nom: string; closes: boolean };

/** Convocation désignée par un jeton de l'email, ou null si le jeton est faux ou sans convocation. */
export async function findConvocationByRsvpToken(token: string): Promise<ConvocationCandidat | null> {
  const candidateId = readRsvpToken(token);
  if (!candidateId) return null;
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT v.*, c.name, c.invite_name, c.email FROM convocations v JOIN candidates c ON c.id = v.candidate_id WHERE v.candidate_id = ?`,
    args: [candidateId],
  });
  const r = res.rows[0] as Row | undefined;
  if (!r) return null;
  const row = rowToConvocation(r);
  const raw = String(r.name ?? r.invite_name ?? "").trim();
  return { ...row, nom: raw ? titleCase(raw) : "", closes: reponsesCloses(row.date) };
}

export type ReponseResult = {
  ok: boolean;
  /** Session de rattrapage : créneau attribué par cette confirmation (null si tous les créneaux sont pleins). */
  creneauAttribue?: Creneau | null;
};

/**
 * Enregistre la réponse du candidat (modifiable jusqu'au jour de l'entretien).
 * Sur la session de rattrapage, « oui » attribue le premier créneau qui a encore une place
 * (les créneaux se remplissent dans l'ordre des confirmations) ; « non » libère la place.
 */
export async function enregistrerPresence(candidateId: string, rsvp: Rsvp): Promise<ReponseResult> {
  const db = await getDb();
  const now = new Date().toISOString();
  const cur = await db.execute({ sql: "SELECT * FROM convocations WHERE candidate_id = ?", args: [candidateId] });
  const row = cur.rows[0] ? rowToConvocation(cur.rows[0] as Row) : null;
  if (!row) return { ok: false };

  if (row.date === jourRelance().date) {
    if (rsvp === "non") {
      const slot0 = jourRelance().slots[0];
      await db.execute({
        sql: "UPDATE convocations SET rsvp = 'non', rsvp_at = ?, attente = 1, groupe = ?, debut = ?, fin = ?, rang = 0 WHERE candidate_id = ?",
        args: [now, slot0.numero, slot0.debut, slot0.fin, candidateId],
      });
      return { ok: true };
    }
    if (!row.attente && row.rsvp === "oui") {
      await db.execute({ sql: "UPDATE convocations SET rsvp_at = ? WHERE candidate_id = ?", args: [now, candidateId] });
      return { ok: true, creneauAttribue: jourRelance().slots.find((c) => c.numero === row.groupe) ?? null };
    }
    const slot = await attribuerCreneau(candidateId, now);
    return { ok: true, creneauAttribue: slot };
  }

  const res = await db.execute({
    sql: "UPDATE convocations SET rsvp = ?, rsvp_at = ? WHERE candidate_id = ?",
    args: [rsvp, now, candidateId],
  });
  return { ok: res.rowsAffected > 0 };
}

// ---------- Session de rattrapage (absents et sans réponse relancés) ----------

/** Jour de la session de rattrapage : le dernier jour d'entretien configuré, avec ses créneaux. */
export function jourRelance(): { date: string; jour: string; slots: Creneau[] } {
  const tous = creneaux();
  const date = tous[tous.length - 1].date;
  const slots = tous.filter((c) => c.date === date);
  return { date, jour: slots[0].jour, slots };
}

/** Créneaux annoncés aux relancés : autant qu'il en faut pour les candidats placés sur ce jour (même règle que le script). */
export async function creneauxOuvertsRelance(): Promise<Creneau[]> {
  const { date, slots } = jourRelance();
  const db = await getDb();
  const res = await db.execute({ sql: "SELECT COUNT(*) AS n FROM convocations WHERE date = ?", args: [date] });
  const n = Number((res.rows[0] as Row | undefined)?.n ?? 0);
  return slots.slice(0, Math.max(1, Math.ceil(n / TAILLE_GROUPE)));
}

/**
 * Donne au candidat le premier créneau du jour de rattrapage qui a encore une place, en comptant
 * les candidats déjà confirmés. Le créneau devient « communiqué » (sent_groupe) : l'email de
 * confirmation le lui indique. Renvoie null si tout est complet (le candidat reste en attente, confirmé).
 */
export async function attribuerCreneau(candidateId: string, at = new Date().toISOString()): Promise<Creneau | null> {
  const db = await getDb();
  const { date, slots } = jourRelance();
  const occ = await db.execute({
    sql: "SELECT groupe, COUNT(*) AS n FROM convocations WHERE date = ? AND rsvp = 'oui' AND attente = 0 AND candidate_id <> ? GROUP BY groupe",
    args: [date, candidateId],
  });
  const pris = new Map(occ.rows.map((r) => [Number(r.groupe), Number(r.n)]));
  const slot = slots.find((s) => (pris.get(s.numero) ?? 0) < TAILLE_GROUPE) ?? null;
  if (!slot) {
    await db.execute({ sql: "UPDATE convocations SET rsvp = 'oui', rsvp_at = ? WHERE candidate_id = ?", args: [at, candidateId] });
    return null;
  }
  await db.execute({
    sql: `UPDATE convocations SET rsvp = 'oui', rsvp_at = ?, attente = 0, groupe = ?, debut = ?, fin = ?, rang = ?, sent_groupe = ?
          WHERE candidate_id = ?`,
    args: [at, slot.numero, slot.debut, slot.fin, (pris.get(slot.numero) ?? 0) + 1, slot.numero, candidateId],
  });
  return slot;
}

/** Email « votre créneau est confirmé » envoyé après le clic (session de rattrapage). */
export async function envoyerConfirmationCreneau(candidateId: string, baseUrl: string): Promise<void> {
  const db = await getDb();
  const res = await db.execute({
    sql: "SELECT v.*, c.name, c.invite_name, c.email FROM convocations v JOIN candidates c ON c.id = v.candidate_id WHERE v.candidate_id = ?",
    args: [candidateId],
  });
  const r = res.rows[0] as Row | undefined;
  if (!r || !r.email) return;
  const row = rowToConvocation(r);
  if (row.attente || row.rsvp !== "oui") return;
  const raw = String(r.name ?? r.invite_name ?? "").trim();
  const input = {
    nom: raw ? titleCase(raw) : "",
    groupe: row.groupe,
    jour: row.jour,
    debut: row.debut,
    fin: row.fin,
    lienPage: `${baseUrl.replace(/\/+$/, "")}/presence/${makeRsvpToken(candidateId)}`,
  };
  const mailer = createMailer();
  try {
    await mailer.transporter.sendMail({
      from: { name: mailer.fromName, address: mailer.from },
      to: String(r.email),
      replyTo: mailer.from,
      subject: creneauConfirmeSujet(input),
      text: creneauConfirmeTexte(input),
      html: creneauConfirmeHtml(input),
    });
  } finally {
    mailer.transporter.close();
  }
}

// ---------- Envoi ----------

export type EnvoiResult = {
  /** Emails partis (convocations + nouveaux créneaux). */
  envoyes: number;
  /** Dont emails « nouveau créneau ». */
  misesAJour: number;
  echecs: number;
  ignores: number;
  erreurs: string[];
};

function sleep(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, ms));
}

/**
 * Envoie la convocation aux membres du groupe qui ne l'ont pas encore reçue, et l'email
 * « nouveau créneau » aux convoqués déplacés par une réorganisation (hors absents).
 * Chaque résultat est écrit en base immédiatement : si l'opération est interrompue,
 * un nouveau clic reprend là où elle s'est arrêtée.
 */
export async function envoyerGroupe(numero: number, options: { forcer?: boolean; baseUrl: string }): Promise<EnvoiResult> {
  if (modeleProvisoire()) throw new Error("Le texte de la convocation contient encore « À COMPLÉTER » (lib/convocation-email.ts).");
  const vue = await getPlanning();
  const groupe = vue.groupes.find((g) => g.numero === numero);
  if (!groupe) throw new Error(`Groupe ${numero} introuvable dans le planning.`);

  const cibles = groupe.membres.filter((m) => m.email && (options.forcer || !m.sent_at || m.aPrevenir));
  const ignores = groupe.membres.length - cibles.length;
  const result: EnvoiResult = { envoyes: 0, misesAJour: 0, echecs: 0, ignores, erreurs: [] };
  if (cibles.length === 0) return result;

  const mailer = createMailer();
  const db = await getDb();
  try {
    await mailer.transporter.verify();
    for (const [i, m] of cibles.entries()) {
      // Déjà convoqué sur un autre créneau : version « nouveau créneau » de l'email.
      const nouveauCreneau = m.ancienGroupe !== null;
      const input: ConvocationInput = {
        nom: m.nom,
        groupe: m.groupe,
        jour: m.jour,
        debut: m.debut,
        fin: m.fin,
        ...liensPresence(options.baseUrl, m.candidate_id),
        ...(nouveauCreneau ? { ancien: `groupe ${m.ancienGroupe}, ${creneauLabel(m.ancienGroupe!)}`, confirme: m.rsvp === "oui" } : {}),
      };
      try {
        await mailer.transporter.sendMail({
          from: { name: mailer.fromName, address: mailer.from },
          to: m.email!,
          replyTo: mailer.from,
          subject: convocationSujet(input),
          text: convocationTexte(input),
          html: convocationHtml(input),
        });
        const at = new Date().toISOString();
        await db.execute(
          nouveauCreneau
            ? {
                sql: "UPDATE convocations SET sent_at = ?, sent_to = ?, sent_groupe = ?, maj_at = ?, send_error = NULL WHERE candidate_id = ?",
                args: [at, m.email!, m.groupe, at, m.candidate_id],
              }
            : {
                sql: "UPDATE convocations SET sent_at = ?, sent_to = ?, sent_groupe = ?, send_error = NULL WHERE candidate_id = ?",
                args: [at, m.email!, m.groupe, m.candidate_id],
              },
        );
        result.envoyes += 1;
        if (nouveauCreneau) result.misesAJour += 1;
      } catch (err) {
        const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
        await db.execute({ sql: "UPDATE convocations SET send_error = ? WHERE candidate_id = ?", args: [msg, m.candidate_id] });
        result.echecs += 1;
        result.erreurs.push(`${m.nom} <${m.email}> : ${msg}`);
      }
      if (i < cibles.length - 1) await sleep(DELAY_MS);
    }
  } finally {
    mailer.transporter.close();
  }
  return result;
}

export type TypeExemple = "convocation" | "nouveau-creneau";

/**
 * Envoie un exemple d'email (groupe donné ou premier groupe) à une adresse de contrôle :
 * la convocation, ou l'email « nouveau créneau » envoyé après une réorganisation.
 */
export async function envoyerExemple(to: string, baseUrl: string, numero?: number, type: TypeExemple = "convocation"): Promise<{ groupe: number }> {
  const vue = await getPlanning();
  const groupe = vue.groupes.find((g) => g.numero === numero) ?? vue.groupes[0] ?? { ...creneaux()[0] };
  // Liens de démonstration : le jeton « exemple » n'ouvre aucune convocation réelle.
  const ancienNumero = groupe.numero === 1 ? Math.min(2, creneaux().length) : groupe.numero - 1;
  const input: ConvocationInput = {
    nom: "Candidat(e) Test",
    groupe: groupe.numero,
    jour: groupe.jour,
    debut: groupe.debut,
    fin: groupe.fin,
    ...liensPresence(baseUrl, "exemple"),
    ...(type === "nouveau-creneau" ? { ancien: `groupe ${ancienNumero}, ${creneauLabel(ancienNumero)}`, confirme: false } : {}),
  };
  const mailer = createMailer();
  try {
    await mailer.transporter.sendMail({
      from: { name: mailer.fromName, address: mailer.from },
      to,
      replyTo: mailer.from,
      subject: `[TEST] ${convocationSujet(input)}`,
      text: convocationTexte(input),
      html: convocationHtml(input),
    });
  } finally {
    mailer.transporter.close();
  }
  return { groupe: groupe.numero };
}
