import { texteEnHtml } from "./convocation-email";

/**
 * Email de réponse négative envoyé aux candidats « Liste d'attente » et « Non retenu »
 * après la présélection (npm run remercier, scripts/envoyer-remerciements.ts).
 *
 * Champs : {nom}. Mise en forme : ligne vide entre paragraphes, « - » pour une puce, **gras**.
 * Tant que le texte contient « À COMPLÉTER », l'envoi réel est refusé.
 */

export const REMERCIEMENT_SUJET = "Réponse à votre candidature — Elite Experience Group";

export const SITE_URL = "https://eliteexperience.netlify.app/";

export const REMERCIEMENT_TEXTE = `Bonjour {nom},

Merci d'avoir pris le temps de candidater et de passer notre test de présélection pour la formation en alternance au métier de Conseiller de vente.

Après examen de l'ensemble des candidatures, nous sommes au regret de vous informer que votre profil n'a pas été retenu pour cette session. Votre potentiel est réel et cette décision tient avant tout au nombre limité de places : ne vous découragez pas, de nouvelles opportunités se présenteront bientôt.

Pour mettre toutes les chances de votre côté lors des prochaines sélections :
- **Inscrivez-vous à nos formations** pour renforcer vos compétences.
- **Abonnez-vous à nos réseaux sociaux** pour être informé(e) en priorité des nouvelles offres.
- Retrouvez toutes nos actualités sur ${SITE_URL}

Nous vous remercions sincèrement pour l'intérêt porté à Elite Experience Group et vous souhaitons pleine réussite dans vos projets.

Cordialement,
L'équipe Elite Experience`;

export type RemerciementInput = { nom: string };

function remplir(modele: string, r: RemerciementInput): string {
  return modele.replace(/\{nom\}/g, r.nom || "").replace("Bonjour ,", "Bonjour,");
}

export function remerciementProvisoire(): boolean {
  return /À COMPLÉTER/i.test(`${REMERCIEMENT_SUJET}\n${REMERCIEMENT_TEXTE}`);
}

export function remerciementSujet(): string {
  return REMERCIEMENT_SUJET;
}

export function remerciementTexte(r: RemerciementInput): string {
  return remplir(REMERCIEMENT_TEXTE, r).replace(/\*\*(.+?)\*\*/g, "$1");
}

export function remerciementHtml(r: RemerciementInput): string {
  return `<!doctype html>
<html lang="fr"><body style="margin:0;padding:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f4f5;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:28px;">
<tr><td style="font-size:12px;letter-spacing:1px;color:#047857;font-weight:bold;">ELITE EXPERIENCE</td></tr>
<tr><td style="padding-top:8px;font-size:20px;font-weight:bold;">Réponse à votre candidature</td></tr>
<tr><td style="padding-top:20px;font-size:15px;line-height:1.5;">
${texteEnHtml(remplir(REMERCIEMENT_TEXTE, r))}
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}
