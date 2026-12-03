import { getSetting, setSetting } from "./db";

/**
 * Date limite du test : au-delà, aucun nouveau test ne peut être démarré.
 * Un candidat qui a démarré avant la limite peut terminer ses 10 minutes.
 *
 * Les heures sont exprimées en heure d'Abidjan (GMT, sans heure d'été), qui
 * coïncide avec UTC : une saisie « 06/12 12:00 » est stockée « 2026-12-06T12:00:00.000Z ».
 */

export const TIME_ZONE = "Africa/Abidjan";
const SETTING_KEY = "closes_at";

export async function getClosesAt(): Promise<string | null> {
  const v = await getSetting(SETTING_KEY);
  return v && !Number.isNaN(Date.parse(v)) ? v : null;
}

export async function saveClosesAt(iso: string | null): Promise<void> {
  await setSetting(SETTING_KEY, iso);
}

export function isClosed(closesAt: string | null, now: Date = new Date()): boolean {
  return closesAt !== null && now.getTime() >= new Date(closesAt).getTime();
}

/** Valeur d'un champ datetime-local (« 2026-12-06T12:00 », heure d'Abidjan) → ISO UTC. */
export function localInputToIso(value: string): string | null {
  const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:00.000Z`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** ISO UTC → valeur d'un champ datetime-local en heure d'Abidjan. */
export function isoToLocalInput(iso: string | null): string {
  return iso ? new Date(iso).toISOString().slice(0, 16) : "";
}

/** « dimanche 6 décembre 2026 à 12h00 » */
export function formatClosesAt(iso: string): string {
  const d = new Date(iso);
  const date = d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TIME_ZONE });
  const time = d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit", timeZone: TIME_ZONE }).replace(":", "h");
  return `${date} à ${time}`;
}
