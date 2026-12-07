import nodemailer, { type Transporter } from "nodemailer";

/**
 * Envoi d'emails depuis la boîte de l'entreprise (SMTP), partagé entre l'espace
 * correcteur (convocations) et les scripts en ligne de commande.
 *
 * Variables : SMTP_HOST, SMTP_PORT (587, ou 465 en SSL), SMTP_USER, SMTP_PASS,
 * MAIL_FROM (défaut SMTP_USER), MAIL_FROM_NAME (défaut « Elite Experience »).
 */

export type Mailer = {
  transporter: Transporter;
  from: string;
  fromName: string;
};

/** Variables d'environnement manquantes pour envoyer des emails (vide si tout est là). */
export function mailConfigMissing(): string[] {
  const missing = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS"].filter((k) => !process.env[k]);
  if (!(process.env.MAIL_FROM ?? process.env.SMTP_USER)) missing.push("MAIL_FROM");
  return missing;
}

export function mailSender(): { from: string; fromName: string } {
  return {
    from: process.env.MAIL_FROM ?? process.env.SMTP_USER ?? "",
    fromName: process.env.MAIL_FROM_NAME ?? "Elite Experience",
  };
}

export function createMailer(): Mailer {
  const missing = mailConfigMissing();
  if (missing.length) {
    throw new Error(`Configuration email incomplète : ${missing.join(", ")} manquant(s) dans les variables d'environnement.`);
  }
  const port = Number(process.env.SMTP_PORT ?? 587);
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 20_000,
    greetingTimeout: 20_000,
    socketTimeout: 30_000,
  });
  return { transporter, ...mailSender() };
}
