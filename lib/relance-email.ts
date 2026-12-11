import { blocPresenceHtml, blocPresenceTexte, PRESENCE_MARQUE, texteEnHtml } from "./convocation-email";
import { heure } from "./entretiens";

/**
 * Emails de la session de rattrapage des entretiens (npm run relance, lib/relance.ts) :
 *
 * 1. La relance, envoyée aux convoqués absents ou sans réponse : une nouvelle journée leur est
 *    proposée, au même lieu. Aucun créneau n'est fixé dans cet email : les créneaux se
 *    remplissent dans l'ordre des confirmations (les 20 premiers à confirmer à 8h30, etc.).
 * 2. La confirmation du créneau, envoyée automatiquement au clic sur « Je confirme ma présence ».
 *
 * Champs de la relance : {nom} {situation} {jour} {premier} {creneaux} {presence}.
 * Champs de la confirmation : {nom} {groupe} {jour} {heure} {fin} {horaire} {lienPage}.
 * Mise en forme : ligne vide entre paragraphes, « - » pour une puce, **gras**.
 * Tant qu'un texte contient « À COMPLÉTER », l'envoi réel est refusé.
 */

export const RELANCE_SUJET = "Entretien Elite Experience : nouvelle date le {jour}";

export const RELANCE_TEXTE = `Bonjour {nom},

{situation}

Votre candidature nous intéresse toujours : nous vous proposons **une nouvelle date d'entretien**, dernière étape du recrutement pour la formation en alternance au métier de Conseiller de vente.

Nouvelle session :
- **{jour}**
- Lieu : Rue J 4, Cocody 2 Plateaux Vallon, non loin de SNEDAI Groupe
- Plan : https://www.google.com/maps?q=5.355537414550781,-3.994457244873047&z=17&hl=fr

**Dès que vous confirmez votre présence, vous saurez à quelle heure vous devez passer, et votre horaire vous sera confirmé par email.**

{presence}

À prévoir le jour J :
- Apportez votre **CV imprimé**.
- Merci d'arriver 15 minutes avant le début de votre créneau.
- Prévoyez d'être disponible pendant toute la durée du créneau.

Cette session est la dernière proposée : sans réponse de votre part, nous ne pourrons pas vous garantir de place.

**Pour accéder au lieu d'entretien, suivez le plan Google Maps ci-dessus.**

Nous espérons vous rencontrer lundi.

Cordialement,
L'équipe Elite Experience`;

/** Phrase d'introduction selon le statut noté dans la feuille. */
export const SITUATIONS: Record<"absent" | "sans_reponse" | "non_convoque", string> = {
  absent:
    "Vous étiez convoqué(e) à un entretien les 8 et 9 décembre derniers et vous n'avez pas pu être présent(e).",
  sans_reponse:
    "Nous vous avions convoqué(e) à un entretien les 8 et 9 décembre derniers, mais nous n'avons pas reçu de réponse de votre part.",
  non_convoque:
    "Félicitations : vous faites partie des candidats retenus à l'issue du test de présélection de la formation en alternance au métier de Conseiller de vente.",
};

const PRESENCE_INTRO = "Serez-vous présent(e) à cette nouvelle date ? Cliquez sur l'un des deux boutons :";

export const CRENEAU_CONFIRME_SUJET = "Votre entretien est confirmé : {jour} à {heure} — Elite Experience";

export const CRENEAU_CONFIRME_TEXTE = `Bonjour {nom},

Merci, votre présence est bien enregistrée. Voici votre créneau d'entretien :

- **{jour}, de {heure} à {fin}**
- Groupe {groupe}
- Lieu : Rue J 4, Cocody 2 Plateaux Vallon, non loin de SNEDAI Groupe
- Plan : https://www.google.com/maps?q=5.355537414550781,-3.994457244873047&z=17&hl=fr

À prévoir :
- Apportez votre **CV imprimé**.
- Merci d'arriver 15 minutes avant le début de votre créneau.
- Prévoyez d'être disponible pendant toute la durée du créneau.

Pour accéder au lieu d'entretien, suivez le plan Google Maps ci-dessus.

En cas d'empêchement, prévenez-nous au plus vite depuis votre page personnelle : {lienPage}

À lundi,
L'équipe Elite Experience`;

export type StatutRelance = keyof typeof SITUATIONS;

export type RelanceInput = {
  nom: string;
  statut: StatutRelance;
  /** « lundi 14 décembre 2026 » */
  jour: string;
  /** Créneaux ouverts, ex. « 8h30, 10h00 et 11h30 ». */
  creneaux: string;
  /** Premier créneau, ex. « 8h30 ». */
  premier: string;
  lienOui: string;
  lienNon: string;
};

export type ConfirmationInput = {
  nom: string;
  groupe: number;
  jour: string;
  debut: string;
  fin: string;
  lienPage: string;
};

/** « 8h30, 10h00 et 11h30 » à partir des créneaux « 08:30 ». */
export function listeCreneaux(debuts: string[]): string {
  return new Intl.ListFormat("fr", { type: "conjunction" }).format(debuts.map(heure));
}

const nettoyer = (s: string) => s.replace(/\n\n\n+/g, "\n\n");
const sansGras = (s: string) => s.replace(/\*\*(.+?)\*\*/g, "$1");

function remplirRelance(modele: string, r: RelanceInput, presence: string): string {
  const v: Record<string, string> = {
    nom: r.nom || "",
    situation: SITUATIONS[r.statut],
    jour: r.jour,
    creneaux: r.creneaux,
    premier: r.premier,
    presence,
  };
  return nettoyer(modele.replace(/\{(\w+)\}/g, (m, k: string) => v[k] ?? m)).replace("Bonjour ,", "Bonjour,");
}

function remplirConfirmation(modele: string, c: ConfirmationInput): string {
  const v: Record<string, string> = {
    nom: c.nom || "",
    groupe: String(c.groupe),
    jour: c.jour,
    heure: heure(c.debut),
    fin: heure(c.fin),
    horaire: `${heure(c.debut)} – ${heure(c.fin)}`,
    lienPage: c.lienPage,
  };
  return nettoyer(modele.replace(/\{(\w+)\}/g, (m, k: string) => v[k] ?? m)).replace("Bonjour ,", "Bonjour,");
}

/** Vrai tant qu'un modèle contient une partie à compléter. */
export function relanceProvisoire(): boolean {
  return /À COMPLÉTER/i.test([RELANCE_SUJET, RELANCE_TEXTE, CRENEAU_CONFIRME_SUJET, CRENEAU_CONFIRME_TEXTE, ...Object.values(SITUATIONS)].join("\n"));
}

function page(titre: string, corps: string): string {
  return `<!doctype html>
<html lang="fr"><body style="margin:0;padding:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f4f5;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:28px;">
<tr><td style="font-size:12px;letter-spacing:1px;color:#047857;font-weight:bold;">ELITE EXPERIENCE</td></tr>
<tr><td style="padding-top:8px;font-size:20px;font-weight:bold;">${titre}</td></tr>
<tr><td style="padding-top:20px;font-size:15px;line-height:1.5;">
${corps}
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}

export function relanceSujet(r: RelanceInput): string {
  return sansGras(remplirRelance(RELANCE_SUJET, r, ""));
}

export function relanceTexte(r: RelanceInput): string {
  return sansGras(remplirRelance(RELANCE_TEXTE, r, blocPresenceTexte(PRESENCE_INTRO, r.lienOui, r.lienNon)));
}

export function relanceHtml(r: RelanceInput): string {
  const corps = texteEnHtml(remplirRelance(RELANCE_TEXTE, r, PRESENCE_MARQUE)).replace(
    `<p style="margin:0 0 12px;">${PRESENCE_MARQUE}</p>`,
    blocPresenceHtml(PRESENCE_INTRO, r.lienOui, r.lienNon),
  );
  return page("Nouvelle date d'entretien", corps);
}

export function creneauConfirmeSujet(c: ConfirmationInput): string {
  return sansGras(remplirConfirmation(CRENEAU_CONFIRME_SUJET, c));
}

export function creneauConfirmeTexte(c: ConfirmationInput): string {
  return sansGras(remplirConfirmation(CRENEAU_CONFIRME_TEXTE, c));
}

export function creneauConfirmeHtml(c: ConfirmationInput): string {
  return page("Votre créneau d'entretien", texteEnHtml(remplirConfirmation(CRENEAU_CONFIRME_TEXTE, c)));
}
