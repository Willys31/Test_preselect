import { TEST_DURATION_SECONDS, TEST_TITLE } from "./test-content";

/**
 * Contenu de l'email d'invitation envoyé à chaque candidat avec son lien unique.
 * Modifiable librement : seul le lien et la date limite sont injectés.
 */

export type InvitationInput = {
  /** Nom du destinataire tel qu'il figure dans le fichier (peut être vide). */
  name: string | null;
  link: string;
  /** Date limite formatée, ex. « dimanche 6 décembre 2026 à 23h59 », ou null. */
  closesAtLabel: string | null;
  fromName: string;
};

export const INVITATION_SUBJECT = `Votre test de présélection — Elite Experience (${TEST_DURATION_SECONDS / 60} minutes)`;

function greeting(name: string | null): string {
  return name ? `Bonjour ${name},` : "Bonjour,";
}

export function invitationText(i: InvitationInput): string {
  const deadline = i.closesAtLabel
    ? `Le test est ouvert jusqu'au ${i.closesAtLabel} (heure d'Abidjan). Passé ce délai, il ne sera plus possible de le commencer.`
    : "Merci de passer le test dans les meilleurs délais.";
  return `${greeting(i.name)}

Félicitations : votre candidature au parcours Conseiller de vente a été retenue pour l'étape suivante.
Pour poursuivre, nous vous invitons à passer un court test en ligne : « ${TEST_TITLE} ».

Votre lien personnel :
${i.link}

${deadline}

Comment ça se passe :
- 10 questions simples, ${TEST_DURATION_SECONDS / 60} minutes chrono, depuis votre téléphone ou un ordinateur.
- Avant de commencer, vous indiquez votre nom et votre numéro de téléphone.
- Une seule tentative par personne, et le test se fait en une seule fois : prévoyez un moment calme et une bonne connexion.
- Ce lien est personnel : dès que vous commencez, il ne fonctionne plus que sur l'appareil utilisé. Ne le transférez à personne.
- Restez sur la page du test pendant les ${TEST_DURATION_SECONDS / 60} minutes : si vous quittez l'onglet deux fois, le test est envoyé automatiquement.

Aucune connaissance produit n'est demandée. Répondez simplement et honnêtement.

Nous vous recontacterons par téléphone ou WhatsApp après l'étude de votre test.

Bonne chance,
${i.fromName}`;
}

export function invitationHtml(i: InvitationInput): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const minutes = TEST_DURATION_SECONDS / 60;
  const deadline = i.closesAtLabel
    ? `Le test est ouvert <strong>jusqu'au ${esc(i.closesAtLabel)}</strong> (heure d'Abidjan). Passé ce délai, il ne sera plus possible de le commencer.`
    : "Merci de passer le test dans les meilleurs délais.";
  return `<!doctype html>
<html lang="fr"><body style="margin:0;padding:0;background:#f4f4f5;font-family:Arial,Helvetica,sans-serif;color:#18181b;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f4f5;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:12px;padding:28px;">
<tr><td style="font-size:12px;letter-spacing:1px;color:#047857;font-weight:bold;">ELITE EXPERIENCE</td></tr>
<tr><td style="padding-top:8px;font-size:20px;font-weight:bold;">${esc(TEST_TITLE)}</td></tr>
<tr><td style="padding-top:20px;font-size:15px;line-height:1.5;">
<p style="margin:0 0 12px;">${esc(greeting(i.name))}</p>
<p style="margin:0 0 12px;">Félicitations : votre candidature au parcours Conseiller de vente a été retenue pour l'étape suivante. Pour poursuivre, nous vous invitons à passer un court test en ligne de <strong>${minutes} minutes</strong>.</p>
<p style="margin:20px 0;text-align:center;">
<a href="${esc(i.link)}" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:bold;padding:14px 26px;border-radius:10px;font-size:16px;">Commencer mon test</a>
</p>
<p style="margin:0 0 12px;font-size:13px;color:#52525b;">Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br><a href="${esc(i.link)}" style="color:#047857;word-break:break-all;">${esc(i.link)}</a></p>
<p style="margin:0 0 12px;">${deadline}</p>
<p style="margin:16px 0 6px;font-weight:bold;">Comment ça se passe</p>
<ul style="margin:0 0 12px;padding-left:20px;">
<li>10 questions simples, ${minutes} minutes chrono, depuis votre téléphone ou un ordinateur.</li>
<li>Avant de commencer, vous indiquez votre nom et votre numéro de téléphone.</li>
<li>Une seule tentative par personne, en une seule fois : prévoyez un moment calme et une bonne connexion.</li>
<li>Ce lien est personnel : dès que vous commencez, il ne fonctionne plus que sur l'appareil utilisé. Ne le transférez à personne.</li>
<li>Restez sur la page pendant le test : si vous quittez l'onglet deux fois, le test est envoyé automatiquement.</li>
</ul>
<p style="margin:0 0 12px;">Aucune connaissance produit n'est demandée. Répondez simplement et honnêtement.</p>
<p style="margin:0 0 12px;">Nous vous recontacterons par téléphone ou WhatsApp après l'étude de votre test.</p>
<p style="margin:16px 0 0;">Bonne chance,<br>${esc(i.fromName)}</p>
</td></tr>
</table>
</td></tr></table>
</body></html>`;
}
