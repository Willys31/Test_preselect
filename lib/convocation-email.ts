import { heure } from "./entretiens";

/**
 * Email de convocation à l'entretien, envoyé par scripts/envoyer-convocations.ts.
 *
 * Le sujet et le texte sont des modèles : les champs entre accolades sont remplacés
 * pour chaque candidat.
 *   {nom}      nom déclaré du candidat
 *   {groupe}   numéro de son groupe (1 à 6)
 *   {jour}     ex. « mardi 8 décembre 2026 »
 *   {heure}    début du créneau, ex. « 8h30 »
 *   {fin}      fin du créneau, ex. « 10h00 »
 *   {horaire}  créneau complet, ex. « 8h30 – 10h00 »
 *   {presence} bloc « confirmez votre présence » avec les deux liens (vide si l'envoi
 *              ne fournit pas de liens, par exemple depuis les scripts)
 *   {ancien}   créneau précédent, uniquement dans l'email « nouveau créneau » (envoyé après
 *              une réorganisation des groupes selon les réponses)
 *
 * Mise en forme : une ligne vide sépare deux paragraphes, une ligne qui commence par
 * « - » devient une puce, et le texte entre **…** apparaît en gras dans l'email.
 *
 * Tant que le texte contient « À COMPLÉTER », l'envoi réel est refusé (simulation et
 * email de test restent possibles).
 */
export const CONVOCATION_SUJET = "Félicitations ! Votre entretien le {jour} à {heure} — Elite Experience";

export const CONVOCATION_TEXTE = `Bonjour {nom},

Félicitations ! Vous avez réussi le test de présélection de la formation en alternance au métier de Conseiller de vente.

Vous êtes convoqué(e) à la dernière étape du recrutement : **l'entretien**.

Votre convocation :
- Groupe {groupe}
- **{jour}, de {heure} à {fin}**
- Lieu : Rue J 4, Cocody 2 Plateaux Vallon, non loin de SNEDAI Groupe
- Plan : https://www.google.com/maps?q=5.355537414550781,-3.994457244873047&z=17&hl=fr

À prévoir :
- Apportez votre **CV imprimé**.
- Merci d'arriver 15 minutes avant le début de votre créneau.
- Prévoyez d'être disponible pendant toute la durée du créneau.

{presence}

En cas d'empêchement, prévenez-nous au plus vite en répondant à cet email.

Nous avons hâte de vous rencontrer.

Cordialement,
L'équipe Elite Experience`;

/**
 * Email « nouveau créneau », envoyé depuis la plateforme à un candidat déjà convoqué dont le
 * groupe a changé après « Réorganiser selon les réponses ». Mêmes champs, plus {ancien}.
 */
export const NOUVEAU_CRENEAU_SUJET = "Votre entretien : nouveau créneau le {jour} à {heure} — Elite Experience";

export const NOUVEAU_CRENEAU_TEXTE = `Bonjour {nom},

Afin d'organiser au mieux les entretiens, nous avons réparti les candidats selon les confirmations reçues. **Votre créneau d'entretien a changé.**

Votre nouvelle convocation :
- Groupe {groupe}
- **{jour}, de {heure} à {fin}**
- Lieu : Rue J 4, Cocody 2 Plateaux Vallon, non loin de SNEDAI Groupe
- Plan : https://www.google.com/maps?q=5.355537414550781,-3.994457244873047&z=17&hl=fr

Elle remplace votre convocation précédente ({ancien}) : merci de ne tenir compte que de ce nouvel horaire.

À prévoir :
- Apportez votre **CV imprimé**.
- Merci d'arriver 15 minutes avant le début de votre créneau.
- Prévoyez d'être disponible pendant toute la durée du créneau.

{presence}

En cas d'empêchement, prévenez-nous au plus vite en répondant à cet email.

Nous avons hâte de vous rencontrer.

Cordialement,
L'équipe Elite Experience`;

export type ConvocationInput = {
  nom: string;
  groupe: number;
  jour: string;
  /** « 08:30 » */
  debut: string;
  /** « 10:00 » */
  fin: string;
  /** Lien « Je confirme ma présence » (facultatif). */
  lienOui?: string;
  /** Lien « Je ne pourrai pas venir » (facultatif). */
  lienNon?: string;
  /**
   * Créneau précédent, ex. « groupe 3, mardi 8 décembre 2026, de 10h00 à 11h30 ».
   * S'il est renseigné, l'email est la version « nouveau créneau ».
   */
  ancien?: string;
  /** Vrai si le candidat avait déjà confirmé sa présence (nuance la demande de confirmation). */
  confirme?: boolean;
};

const CHAMPS = ["nom", "groupe", "jour", "heure", "fin", "horaire", "presence", "ancien"] as const;

/** Phrase d'introduction des deux liens de présence, selon la situation du candidat. */
function presenceIntro(c: ConvocationInput): string {
  if (c.ancien && c.confirme) {
    return "Vous aviez confirmé votre présence : nous vous comptons présent(e) sur ce nouveau créneau. Si cet horaire ne vous convient pas, cliquez sur « Je ne pourrai pas venir » :";
  }
  if (c.ancien) return "Merci de nous dire si vous serez présent(e) sur ce nouveau créneau, en cliquant sur l'un des deux liens :";
  return "Merci de nous dire si vous serez présent(e), en cliquant sur l'un des deux liens :";
}

/** Texte du bloc présence dans la version texte de l'email. */
const PRESENCE_TEXTE = `{intro}
- Je confirme ma présence : {lienOui}
- Je ne pourrai pas venir : {lienNon}`;

function estNouveauCreneau(c: ConvocationInput): boolean {
  return Boolean(c.ancien);
}

function sujetModele(c: ConvocationInput): string {
  return estNouveauCreneau(c) ? NOUVEAU_CRENEAU_SUJET : CONVOCATION_SUJET;
}

function texteModele(c: ConvocationInput): string {
  return estNouveauCreneau(c) ? NOUVEAU_CRENEAU_TEXTE : CONVOCATION_TEXTE;
}

/** Marque remplacée par les boutons dans la version HTML. */
export const PRESENCE_MARQUE = "@@PRESENCE@@";

function valeurs(c: ConvocationInput, presence: string): Record<(typeof CHAMPS)[number], string> {
  return {
    nom: c.nom,
    groupe: String(c.groupe),
    jour: c.jour,
    heure: heure(c.debut),
    fin: heure(c.fin),
    horaire: `${heure(c.debut)} – ${heure(c.fin)}`,
    presence,
    ancien: c.ancien ?? "",
  };
}

function remplir(modele: string, c: ConvocationInput, presence = ""): string {
  const v: Record<string, string> = valeurs(c, presence);
  return modele
    .replace(/\{(\w+)\}/g, (m, k: string) => v[k] ?? m)
    // Sans bloc présence, on évite une double ligne vide à sa place.
    .replace(/\n\n\n+/g, "\n\n");
}

/** Bloc présence (version texte) : phrase d'introduction puis les deux liens. */
export function blocPresenceTexte(intro: string, lienOui: string, lienNon: string): string {
  return PRESENCE_TEXTE.replace("{intro}", intro).replace("{lienOui}", lienOui).replace("{lienNon}", lienNon);
}

/** Bloc présence (version HTML) : les deux boutons, partagé avec l'email de relance. */
export function blocPresenceHtml(intro: string, lienOui: string, lienNon: string): string {
  const btn = (href: string, label: string, bg: string) =>
    `<a href="${esc(href)}" style="display:inline-block;margin:0 8px 8px 0;padding:12px 18px;border-radius:8px;background:${bg};color:#ffffff;font-weight:bold;text-decoration:none;">${label}</a>`;
  return `<table role="presentation" cellspacing="0" cellpadding="0" style="margin:4px 0 12px;"><tr><td style="font-size:15px;line-height:1.5;">
<p style="margin:0 0 10px;"><strong>Serez-vous présent(e) ?</strong> ${esc(intro)}</p>
${btn(lienOui, "✔ Je confirme ma présence", "#047857")}${btn(lienNon, "✖ Je ne pourrai pas venir", "#b91c1c")}
</td></tr></table>`;
}

function presenceTexte(c: ConvocationInput): string {
  if (!c.lienOui || !c.lienNon) return "";
  return blocPresenceTexte(presenceIntro(c), c.lienOui, c.lienNon);
}

function presenceHtml(c: ConvocationInput): string {
  if (!c.lienOui || !c.lienNon) return "";
  return blocPresenceHtml(presenceIntro(c), c.lienOui, c.lienNon);
}

const TOUS_MODELES = `${CONVOCATION_SUJET}\n${CONVOCATION_TEXTE}\n${NOUVEAU_CRENEAU_SUJET}\n${NOUVEAU_CRENEAU_TEXTE}`;

/** Champs {…} des modèles qui ne correspondent à aucune donnée (faute de frappe). */
export function champsInconnus(): string[] {
  const all = TOUS_MODELES.match(/\{(\w+)\}/g) ?? [];
  return [...new Set(all)].filter((m) => !(CHAMPS as readonly string[]).includes(m.slice(1, -1)));
}

/** Vrai tant qu'un modèle contient encore une partie à compléter. */
export function modeleProvisoire(): boolean {
  return /À COMPLÉTER/i.test(TOUS_MODELES);
}

/** Sujet de l'email : convocation, ou « nouveau créneau » si `ancien` est renseigné. */
export function convocationSujet(c: ConvocationInput): string {
  return remplir(sujetModele(c), c).replace(/\*\*(.+?)\*\*/g, "$1");
}

export function convocationTexte(c: ConvocationInput): string {
  return remplir(texteModele(c), c, presenceTexte(c)).replace(/\*\*(.+?)\*\*/g, "$1");
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Gras (**…**) et liens cliquables (https://…). */
function inline(s: string): string {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}" style="color:#047857;word-break:break-all;">${url}</a>`);
}

/** Paragraphes, sauts de ligne et puces du texte en HTML. */
export function texteEnHtml(texte: string): string {
  const BULLET = /^\s*-\s+/;
  return texte
    .trim()
    .split(/\n\s*\n/)
    .map((bloc) => {
      const out: string[] = [];
      let para: string[] = [];
      let puces: string[] = [];
      const flushPara = () => {
        if (para.length) out.push(`<p style="margin:0 0 12px;">${para.map(inline).join("<br>")}</p>`);
        para = [];
      };
      const flushPuces = () => {
        if (puces.length) {
          out.push(`<ul style="margin:0 0 12px;padding-left:20px;">${puces.map((l) => `<li>${inline(l)}</li>`).join("")}</ul>`);
        }
        puces = [];
      };
      for (const ligne of bloc.split("\n")) {
        if (BULLET.test(ligne)) { flushPara(); puces.push(ligne.replace(BULLET, "")); }
        else { flushPuces(); para.push(ligne); }
      }
      flushPara();
      flushPuces();
      return out.join("\n");
    })
    .join("\n");
}

export function convocationHtml(c: ConvocationInput): string {
  return `<!doctype html>
<html lang="fr"><body style="margin:0;padding:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f4f5;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:28px;">
<tr><td style="font-size:12px;letter-spacing:1px;color:#047857;font-weight:bold;">ELITE EXPERIENCE</td></tr>
<tr><td style="padding-top:8px;font-size:20px;font-weight:bold;">${estNouveauCreneau(c) ? "Nouveau créneau d'entretien" : "Convocation à l'entretien"}</td></tr>
<tr><td style="padding-top:20px;font-size:15px;line-height:1.5;">
${texteEnHtml(remplir(texteModele(c), c, c.lienOui && c.lienNon ? PRESENCE_MARQUE : "")).replace(`<p style="margin:0 0 12px;">${PRESENCE_MARQUE}</p>`, presenceHtml(c))}
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}
