import { randomBytes, randomUUID } from "node:crypto";
import { getDb, rowToCandidate, type Candidate, type Row } from "./db";

/**
 * Génération de liens uniques (sans nom ni téléphone), partagée par le script
 * en ligne de commande et par l'espace correcteur.
 */

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

export function newToken(): string {
  return randomBytes(12).toString("base64url");
}

/** Extrait un email par ligne d'un texte collé ou d'un fichier (CSV, liste, colonne). */
export function parseEmails(text: string): { emails: string[]; ignored: string[] } {
  const emails: string[] = [];
  const ignored: string[] = [];
  const seen = new Set<string>();
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(EMAIL_RE);
    if (!match) {
      ignored.push(line);
      continue;
    }
    const email = match[0].toLowerCase();
    if (seen.has(email)) continue;
    seen.add(email);
    emails.push(email);
  }
  return { emails, ignored };
}

export type GenerateResult = {
  created: Candidate[];
  /** Emails qui avaient déjà un lien : on renvoie le lien existant plutôt qu'un doublon. */
  existing: Candidate[];
};

export async function generateLinks(options: {
  emails?: string[];
  count?: number;
  batch?: string | null;
}): Promise<GenerateResult> {
  const db = await getDb();
  const batch = options.batch?.trim() || null;
  const now = new Date().toISOString();
  const created: Candidate[] = [];
  const existing: Candidate[] = [];

  if (options.emails && options.emails.length > 0) {
    for (const email of options.emails) {
      const found = await db.execute({ sql: "SELECT * FROM candidates WHERE email = ?", args: [email] });
      if (found.rows[0]) {
        existing.push(rowToCandidate(found.rows[0] as Parameters<typeof rowToCandidate>[0]));
        continue;
      }
      const candidate = blank(email, batch, now);
      await insert(candidate);
      created.push(candidate);
    }
  }

  const count = Math.max(0, Math.min(options.count ?? 0, 5000));
  for (let i = 0; i < count; i += 1) {
    const candidate = blank(null, batch, now);
    await insert(candidate);
    created.push(candidate);
  }

  return { created, existing };

  async function insert(c: Candidate) {
    await db.execute({
      sql: "INSERT INTO candidates (id, token, email, batch, created_at) VALUES (?, ?, ?, ?, ?)",
      args: [c.id, c.token, c.email, c.batch, c.created_at],
    });
  }
}

/** Un destinataire du fichier d'invitation : email, nom et téléphone affichés dans l'espace correcteur. */
export type Recipient = { email: string; name: string | null; phone: string | null };

/**
 * Trouve ou crée le lien d'un destinataire : un seul lien par email. Si le lien existe
 * déjà (relance), il est réutilisé et les informations manquantes du fichier sont complétées.
 */
export async function ensureLinkFor(recipient: Recipient, batch: string | null): Promise<{ candidate: Candidate; created: boolean }> {
  const db = await getDb();
  const email = recipient.email.trim().toLowerCase();
  const name = recipient.name?.replace(/\s+/g, " ").trim() || null;
  const phone = recipient.phone?.trim() || null;
  const found = await db.execute({ sql: "SELECT * FROM candidates WHERE email = ? ORDER BY created_at", args: [email] });
  const match = found.rows[0] ? rowToCandidate(found.rows[0] as Row) : null;
  if (match) {
    const newName = match.invite_name ?? name;
    const newPhone = match.invite_phone ?? phone;
    if (newName !== match.invite_name || newPhone !== match.invite_phone) {
      await db.execute({ sql: "UPDATE candidates SET invite_name = ?, invite_phone = ? WHERE id = ?", args: [newName, newPhone, match.id] });
      match.invite_name = newName;
      match.invite_phone = newPhone;
    }
    return { candidate: match, created: false };
  }
  const candidate = { ...blank(email, batch, new Date().toISOString()), invite_name: name, invite_phone: phone };
  await db.execute({
    sql: "INSERT INTO candidates (id, token, email, invite_name, invite_phone, batch, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    args: [candidate.id, candidate.token, candidate.email, candidate.invite_name, candidate.invite_phone, candidate.batch, candidate.created_at],
  });
  return { candidate, created: true };
}

function blank(email: string | null, batch: string | null, createdAt: string): Candidate {
  return {
    id: randomUUID(),
    token: newToken(),
    email,
    invite_name: null,
    invite_phone: null,
    invited_at: null,
    thanked_at: null,
    batch,
    name: null,
    phone: null,
    device_id: null,
    created_at: createdAt,
    started_at: null,
    submitted_at: null,
  };
}

export function linkFor(baseUrl: string, token: string): string {
  return `${baseUrl.replace(/\/+$/, "")}/t/${token}`;
}

function csvCell(v: string | null | undefined): string {
  return `"${(v ?? "").replace(/"/g, '""')}"`;
}

/** CSV « email;lien;lot » prêt à importer dans un outil de mailing. */
export function linksCsv(candidates: Candidate[], baseUrl: string): string {
  const lines = [["email", "lien", "lot"].map(csvCell).join(";")];
  for (const c of candidates) {
    lines.push([c.email, linkFor(baseUrl, c.token), c.batch].map(csvCell).join(";"));
  }
  return "﻿" + lines.join("\r\n");
}
