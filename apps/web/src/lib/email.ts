import nodemailer from "nodemailer";

function smtpPort(): number {
  const value =
    process.env.SMTP_PORT ?? process.env.MAILPIT_SMTP_PORT ?? "1025";
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SMTP_PORT must be a valid TCP port");
  }
  return port;
}

const smtpUser = process.env.SMTP_USER;
const smtpPassword = process.env.SMTP_PASSWORD;

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST ?? "127.0.0.1",
  port: smtpPort(),
  secure: process.env.SMTP_SECURE === "true",
  ...(smtpUser && smtpPassword
    ? { auth: { user: smtpUser, pass: smtpPassword } }
    : {}),
});

export async function sendAuthOtpEmail(input: {
  email: string;
  otp: string;
  type: "sign-in" | "email-verification" | "forget-password" | "change-email";
}): Promise<void> {
  const subject =
    input.type === "sign-in"
      ? "Votre code de connexion WebProbe"
      : "Votre code de vérification WebProbe";

  await transporter.sendMail({
    from: process.env.SMTP_FROM ?? "no-reply@agency-monitor.local",
    to: input.email,
    subject,
    text: `Votre code est : ${input.otp}\n\nCe code expire dans 5 minutes.\n`,
  });
}

export async function sendOrganizationInvitationEmail(input: {
  email: string;
  organizationName: string;
  roleLabel: string;
  acceptUrl: string;
  expiresAt: Date;
}): Promise<void> {
  const expires = new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Europe/Paris",
  }).format(input.expiresAt);

  await transporter.sendMail({
    from: process.env.SMTP_FROM ?? "no-reply@agency-monitor.local",
    to: input.email,
    subject: `Invitation à rejoindre ${input.organizationName} sur WebProbe`,
    text:
      `Vous êtes invité à rejoindre l’organisation « ${input.organizationName} » sur WebProbe.\n\n` +
      `Rôle proposé : ${input.roleLabel}.\n\n` +
      `Pour accepter, ouvrez ce lien puis connectez-vous avec cette adresse e-mail :\n` +
      `${input.acceptUrl}\n\n` +
      `Ce lien expire le ${expires} et ne peut servir qu’une fois.\n` +
      "Si vous n’attendiez pas cette invitation, ignorez ce message.\n",
  });
}

export async function sendAccountDeletionOtpEmail(input: {
  email: string;
  otp: string;
}): Promise<void> {
  await transporter.sendMail({
    from: process.env.SMTP_FROM ?? "no-reply@agency-monitor.local",
    to: input.email,
    subject: "Code pour supprimer votre compte WebProbe",
    text:
      "Vous avez demandé la suppression définitive de votre compte WebProbe.\n\n" +
      `Votre code est : ${input.otp}\n\n` +
      "Ce code expire dans 5 minutes et ne sert qu’à confirmer cette suppression.\n" +
      "Si vous n’êtes pas à l’origine de cette demande, ignorez ce message.\n",
  });
}
