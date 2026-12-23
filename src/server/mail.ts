import { createTransport, type Transporter } from "nodemailer";
import type { Role } from "@/lib/permissions";
import { env } from "./env";

let transport: Transporter | undefined;

/** In development without a mail server, messages are printed in the terminal instead. */
const printsMail = () => !env().SMTP_URL && process.env.NODE_ENV === "development";

/** Whether a "forgot password" request can reach anyone. */
export const canSendMail = () => Boolean(env().SMTP_URL) || printsMail();

async function sendMail(message: { to: string; subject: string; text: string }) {
  if (printsMail()) {
    console.log(`\nEmail to ${message.to}\nSubject: ${message.subject}\n\n${message.text}\n`);
    return;
  }
  // The library's default is to wait two minutes for a server that doesn't answer.
  transport ??= createTransport({ url: env().SMTP_URL, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000 });
  await transport.sendMail({ from: env().MAIL_FROM, ...message });
}

export async function sendPasswordReset(to: string, token: string) {
  await sendMail({
    to,
    subject: "Reset your Storeops password",
    text: [
      "Someone asked to reset the password for this email address. To choose a new one, open:",
      `${env().APP_URL}/reset-password?token=${encodeURIComponent(token)}`,
      "The link works once, for 1 hour. If this wasn't you, ignore this email and nothing changes.",
    ].join("\n\n"),
  });
}

/** Never throws: the invitation exists already, and its link can be sent by hand. */
export async function sendInvitation(input: { to: string; link: string; storeName: string; invitedByName: string; role: Role }) {
  if (!env().SMTP_URL) return "off" as const;
  try {
    await sendMail({
      to: input.to,
      subject: `Join ${input.storeName} on Storeops`,
      text: [
        `${input.invitedByName} invited you to work in ${input.storeName} as ${input.role}. To accept, open:`,
        input.link,
        "The link works once, for 7 days. If you weren't expecting this, you can ignore it.",
      ].join("\n\n"),
    });
    return "sent" as const;
  } catch (error) {
    console.error("Invitation email failed", error);
    return "failed" as const;
  }
}
