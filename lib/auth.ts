import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

const COOKIE_NAME = "preselect_admin";
const SESSION_HOURS = 12;
/** Durée de vie du cookie qui lie un lien candidat à l'appareil qui l'a ouvert. */
const DEVICE_COOKIE_DAYS = 30;

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) {
    throw new Error("SESSION_SECRET manquant ou trop court dans .env.local");
  }
  return s;
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Valeur signée « payload.signature » ; renvoie le payload si la signature est valide. */
function signValue(payload: string): string {
  return `${payload}.${sign(payload)}`;
}
function readSigned(value: string | undefined): string | null {
  if (!value) return null;
  const idx = value.lastIndexOf(".");
  if (idx <= 0) return null;
  const payload = value.slice(0, idx);
  const sig = value.slice(idx + 1);
  return safeEqual(sig, sign(payload)) ? payload : null;
}

// ---------- Session correcteur ----------

export function makeSessionToken(): string {
  return signValue(String(Date.now() + SESSION_HOURS * 3600 * 1000));
}

export function verifySessionToken(token: string | undefined): boolean {
  const payload = readSigned(token);
  return payload !== null && Number(payload) > Date.now();
}

export function checkPassword(input: string): boolean {
  const expected = process.env.ADMIN_PASSWORD ?? "";
  return expected !== "" && safeEqual(input, expected);
}

export async function isAdmin(): Promise<boolean> {
  const store = await cookies();
  return verifySessionToken(store.get(COOKIE_NAME)?.value);
}

/** À appeler en tête de chaque page / action admin. */
export async function requireAdmin(): Promise<void> {
  if (!(await isAdmin())) redirect("/admin/login");
}

export async function setAdminCookie(): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, makeSessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_HOURS * 3600,
  });
}

export async function clearAdminCookie(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

// ---------- Lien de confirmation de présence (boutons de l'email de convocation) ----------

/** Jeton personnel « id.signature » placé dans les liens de l'email ; aucune connexion requise. */
export function makeRsvpToken(candidateId: string): string {
  return `${candidateId}.${sign(`rsvp:${candidateId}`)}`;
}

/** Identifiant du candidat si le jeton est authentique, sinon null. */
export function readRsvpToken(token: string): string | null {
  const idx = token.lastIndexOf(".");
  if (idx <= 0) return null;
  const id = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  return safeEqual(sig, sign(`rsvp:${id}`)) ? id : null;
}

// ---------- Verrouillage d'un lien candidat sur un appareil ----------

function deviceCookieName(token: string): string {
  return `preselect_dev_${token.replace(/[^A-Za-z0-9_-]/g, "")}`;
}

/** Enregistre sur l'appareil l'identifiant qui lui a été attribué pour ce lien. */
export async function setDeviceCookie(token: string, deviceId: string): Promise<void> {
  const store = await cookies();
  store.set(deviceCookieName(token), signValue(deviceId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: `/t/${token}`,
    maxAge: DEVICE_COOKIE_DAYS * 24 * 3600,
  });
}

/** Identifiant d'appareil présenté par le navigateur pour ce lien (null si absent ou falsifié). */
export async function readDeviceCookie(token: string): Promise<string | null> {
  const store = await cookies();
  return readSigned(store.get(deviceCookieName(token))?.value);
}

/** Vrai si cet appareil est celui qui a ouvert le lien. */
export async function deviceMatches(token: string, deviceId: string | null): Promise<boolean> {
  if (!deviceId) return true; // lien pas encore ouvert
  const presented = await readDeviceCookie(token);
  return presented !== null && safeEqual(presented, deviceId);
}
