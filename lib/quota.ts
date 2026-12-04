import { getSetting, listSubmissions, setSetting } from "./db";
import { computeResult } from "./results";

/**
 * Quota de recrutement : le test ne recrute qu'un nombre fixe de personnes (120).
 * Dès que ce nombre de candidats « retenus » est atteint, plus aucun nouveau test
 * ne peut être démarré (règle ultime, qui s'ajoute à la date limite).
 * Un candidat qui a déjà commencé peut terminer : la règle bloque les démarrages.
 *
 * Le compte est vivant : il reflète les décisions actuelles (notation IA puis
 * corrections manuelles). Un test en attente de notation ne compte pas encore.
 */

export const DEFAULT_QUOTA = 120;
const SETTING_KEY = "quota";
/** Valeur stockée quand le correcteur retire volontairement le quota. */
const NO_QUOTA = "aucun";

export type QuotaStatus = {
  /** Nombre de places, null si aucun quota. */
  quota: number | null;
  /** Nombre de candidats actuellement « retenus ». */
  retained: number;
  /** Vrai si le quota est atteint : les démarrages sont refusés. */
  reached: boolean;
};

export async function getQuota(): Promise<number | null> {
  const v = await getSetting(SETTING_KEY);
  if (v === null) return DEFAULT_QUOTA;
  if (v === NO_QUOTA) return null;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_QUOTA;
}

export async function saveQuota(quota: number | null): Promise<void> {
  await setSetting(SETTING_KEY, quota === null ? NO_QUOTA : String(quota));
}

export async function countRetained(): Promise<number> {
  const subs = await listSubmissions();
  let n = 0;
  for (const s of subs) if (computeResult(s).decision?.code === "retenu") n += 1;
  return n;
}

export function isQuotaReached(quota: number | null, retained: number): boolean {
  return quota !== null && retained >= quota;
}

export async function getQuotaStatus(): Promise<QuotaStatus> {
  const [quota, retained] = await Promise.all([getQuota(), countRetained()]);
  return { quota, retained, reached: isQuotaReached(quota, retained) };
}

/** Message affiché au candidat quand les places sont pourvues (sans dévoiler le chiffre). */
export const QUOTA_REACHED_MESSAGE =
  "La phase de présélection est close : le nombre de profils recherchés a été atteint. Il n'est plus possible de commencer le test.";
