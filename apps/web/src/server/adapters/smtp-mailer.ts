import { createTransport } from "nodemailer";
import type SMTPTransport from "nodemailer/lib/smtp-transport";
import type { Mail, Mailer } from "../ports";

type Send = (message: Mail & { from: string }) => Promise<void>;

// Short limits: a slow or silent server must not hold a request for minutes (nodemailer
// waits up to 2 min to connect and 10 min on a quiet socket by default).
const TIMEOUTS = {
  connectionTimeout: 10_000,
  greetingTimeout: 10_000,
  socketTimeout: 20_000,
};

function connect(options: SMTPTransport.Options): Send {
  const transporter = createTransport(options);
  return async (message) => {
    await transporter.sendMail(message);
  };
}

// Owner, 2026-12-04: auth email (password resets) on the m6 site goes out over any SMTP
// server, as there is no SES without AWS. smtps:// is TLS from the start; on smtp:// the
// server must upgrade with STARTTLS (requireTLS), so the password never crosses in the
// clear. A failed send rejects; the caller decides what the user sees.
export function smtpMailer(
  url: string,
  from: string,
  open: (options: SMTPTransport.Options) => Send = connect,
): Mailer {
  const send = open({
    url,
    requireTLS: new URL(url).protocol === "smtp:",
    ...TIMEOUTS,
  });
  return { send: (mail) => send({ ...mail, from }) };
}
