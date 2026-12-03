/**
 * Normalise un numéro de téléphone / WhatsApp pour garantir l'unicité
 * (une seule tentative par numéro). Par défaut, indicatif Côte d'Ivoire (+225).
 */
export function normalizePhone(raw: string): string | null {
  let s = raw.trim().replace(/[\s().-]/g, "");
  if (!s) return null;
  if (s.startsWith("00")) s = "+" + s.slice(2);
  const hasPlus = s.startsWith("+");
  const digits = s.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15) return null;
  if (hasPlus) return "+" + digits;
  // Numéro local ivoirien à 10 chiffres (ex. 07 00 00 00 00) → +225...
  if (digits.length === 10 && digits.startsWith("0")) return "+225" + digits;
  // Ancien format à 8 chiffres
  if (digits.length === 8) return "+225" + digits;
  return "+" + digits;
}

export function formatPhone(normalized: string): string {
  if (normalized.startsWith("+225") && normalized.length === 14) {
    const d = normalized.slice(4);
    return `+225 ${d.slice(0, 2)} ${d.slice(2, 4)} ${d.slice(4, 6)} ${d.slice(6, 8)} ${d.slice(8, 10)}`;
  }
  return normalized;
}

/** Lien WhatsApp "cliquer pour discuter" avec message pré-rempli. */
export function whatsappLink(normalizedPhone: string, message: string): string {
  return `https://wa.me/${normalizedPhone.replace(/\D/g, "")}?text=${encodeURIComponent(message)}`;
}
