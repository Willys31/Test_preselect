/**
 * Planning des entretiens : à partir de l'export des résultats (/admin/export),
 * les candidats « Retenu en priorité » sont classés par note décroissante puis
 * répartis en groupes, un créneau horaire par groupe.
 *
 * Utilisé par scripts/planning-entretiens.ts (et par l'envoi des convocations).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { formatPhone, normalizePhone } from "./phone";

/** Nombre de candidats par groupe d'entretien. */
export const TAILLE_GROUPE = 20;

/** Jours d'entretien, dans l'ordre de remplissage. */
export const JOURS_ENTRETIEN = [
  { date: "2026-12-08", label: "mardi 8 décembre 2026" },
  { date: "2026-12-09", label: "mercredi 9 décembre 2026" },
  // Session de rattrapage pour les absents et les sans-réponse (npm run relance).
  { date: "2026-12-14", label: "lundi 14 décembre 2026" },
];

/** Créneaux de 1h30 d'une journée, pause de 13h00 à 14h00. */
export const CRENEAUX_JOUR: [debut: string, fin: string][] = [
  ["08:30", "10:00"],
  ["10:00", "11:30"],
  ["11:30", "13:00"],
  ["14:00", "15:30"],
  ["15:30", "17:00"],
];

const DECISION_RETENUE = "Retenu en priorité";

export type Convoque = {
  nom: string;
  email: string;
  /** Numéro affichable, ex. « +225 07 49 56 36 85 ». */
  telephone: string;
  note: number;
  /** Réponse du candidat depuis l'email (« Présent », « Absent », vide sans réponse) : plateforme uniquement. */
  presence?: string;
};

export type Groupe = {
  numero: number;
  date: string;
  jour: string;
  debut: string;
  fin: string;
  candidats: Convoque[];
};

// ---------- Lecture de l'export ----------

/** CSV « ; » avec champs entre guillemets, éventuellement sur plusieurs lignes. */
export function parseCsv(text: string): string[][] {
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
    else if (ch === ";") { row.push(cell); cell = ""; }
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

/** « KONÉ aya-marie » → « Koné Aya-Marie ». */
export function titleCase(s: string): string {
  return s
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/(^|[\s'’.-])(\p{L})/gu, (_m, sep: string, c: string) => sep + c.toUpperCase());
}

const IVORIAN_RE = /^\+225\d{10}$/;

/** Numéro déclaré au démarrage du test, ou celui du fichier d'invitation s'il est mal saisi. */
export function pickPhone(declared: string, invited: string): { phone: string; fallback: boolean } {
  const d = normalizePhone(declared);
  if (d && IVORIAN_RE.test(d)) return { phone: formatPhone(d), fallback: false };
  const f = normalizePhone(invited.replace(/^'/, ""));
  if (f && IVORIAN_RE.test(f)) return { phone: formatPhone(f), fallback: true };
  return { phone: declared || invited, fallback: false };
}

export type LectureRetenus = {
  retenus: Convoque[];
  /** Candidats dont le numéro du fichier d'invitation a remplacé un numéro déclaré invalide. */
  numerosCorriges: string[];
  /** Emails présents plusieurs fois parmi les retenus. */
  doublons: string[];
};

export function lireRetenus(fichier: string): LectureRetenus {
  const text = readFileSync(path.resolve(fichier), "utf8").replace(/^﻿/, "");
  const [header, ...rows] = parseCsv(text);
  if (!header || rows.length === 0) throw new Error("Fichier vide ou sans ligne de données.");
  const col = (name: string) => {
    const i = header.findIndex((h) => h.trim() === name);
    if (i < 0) throw new Error(`Colonne « ${name} » absente : ce fichier n'est pas l'export des résultats de /admin.`);
    return i;
  };
  const iEmail = col("Email d'envoi");
  const iNomFichier = col("Nom (fichier)");
  const iTelFichier = col("Téléphone (fichier)");
  const iNom = col("Nom déclaré");
  const iTel = col("Téléphone déclaré");
  const iTotal = col("Total /10");
  const iDecision = col("Décision");

  const retenus: Convoque[] = [];
  const numerosCorriges: string[] = [];
  const vus = new Set<string>();
  const doublons: string[] = [];
  for (const r of rows) {
    if ((r[iDecision] ?? "").trim() !== DECISION_RETENUE) continue;
    const email = (r[iEmail] ?? "").trim().toLowerCase();
    if (vus.has(email)) doublons.push(email);
    vus.add(email);
    const nom = titleCase((r[iNom] ?? "").trim() || (r[iNomFichier] ?? "").trim());
    const { phone, fallback } = pickPhone((r[iTel] ?? "").trim(), (r[iTelFichier] ?? "").trim());
    if (fallback) numerosCorriges.push(`${nom} : ${(r[iTel] ?? "").trim()} → ${phone}`);
    const note = Number((r[iTotal] ?? "").trim().replace(",", "."));
    retenus.push({ nom, email, telephone: phone, note });
  }
  return { retenus, numerosCorriges, doublons };
}

// ---------- Répartition ----------

/** Note décroissante, puis ordre alphabétique du nom. */
export function trierParNote(candidats: Convoque[]): Convoque[] {
  return [...candidats].sort((a, b) => b.note - a.note || a.nom.localeCompare(b.nom, "fr", { sensitivity: "base" }));
}

export function repartir(candidats: Convoque[], taille = TAILLE_GROUPE): Groupe[] {
  const creneaux = JOURS_ENTRETIEN.flatMap((j) =>
    CRENEAUX_JOUR.map(([debut, fin]) => ({ date: j.date, jour: j.label, debut, fin })),
  );
  const tries = trierParNote(candidats);
  const nbGroupes = Math.ceil(tries.length / taille);
  if (nbGroupes > creneaux.length) {
    throw new Error(`${nbGroupes} groupes pour seulement ${creneaux.length} créneaux : ajoutez un jour ou des créneaux.`);
  }
  return Array.from({ length: nbGroupes }, (_, g) => ({
    numero: g + 1,
    ...creneaux[g],
    candidats: tries.slice(g * taille, (g + 1) * taille),
  }));
}

// ---------- Mise en forme ----------

/** « 08:30 » → « 8h30 ». */
export function heure(hhmm: string): string {
  const [h, m] = hhmm.split(":");
  return `${Number(h)}h${m}`;
}

export function formatNote(n: number): string {
  return n.toLocaleString("fr-FR");
}

function cell(v: string | number): string {
  return `"${String(v).replace(/"/g, '""')}"`;
}

/** CSV « ; » avec BOM, pour Excel : une ligne par candidat, colonne « Présent » à cocher. */
export function planningCsv(groupes: Groupe[]): string {
  const header = ["Groupe", "Jour", "Horaire", "N°", "Nom", "Téléphone", "Email", "Note /10", "Confirmation", "Présent"];
  const lines = [header.map(cell).join(";")];
  for (const g of groupes) {
    g.candidats.forEach((c, i) => {
      lines.push(
        [
          `Groupe ${g.numero}`,
          g.jour,
          `${heure(g.debut)} – ${heure(g.fin)}`,
          i + 1,
          c.nom,
          c.telephone,
          c.email,
          formatNote(c.note),
          c.presence ?? "",
          "",
        ]
          .map(cell)
          .join(";"),
      );
    });
  }
  return "﻿" + lines.join("\r\n") + "\r\n";
}
