import { expect, test } from "vitest";
import type { Mail } from "../ports";
import { smtpMailer } from "./smtp-mailer";

// Owner, 2026-12-04: auth email on the m6 site goes out over SMTP.
test("a mail is sent from MAIL_FROM to its recipient with its subject and text", async () => {
  const sent: (Mail & { from: string })[] = [];
  const mailer = smtpMailer(
    "smtps://u:p@smtp.example.test:465",
    "Interval <no-reply@example.test>",
    () => (message) => {
      sent.push(message);
      return Promise.resolve();
    },
  );
  await mailer.send({
    to: "ada@example.test",
    subject: "Reset your password",
    text: "Open https://interval.example.test/reset/abc",
  });
  expect(sent).toEqual([
    {
      from: "Interval <no-reply@example.test>",
      to: "ada@example.test",
      subject: "Reset your password",
      text: "Open https://interval.example.test/reset/abc",
    },
  ]);
});

test.each([
  ["smtp://u:p@smtp.example.test:587", true],
  ["smtps://u:p@smtp.example.test:465", false],
])("%s requires STARTTLS: %s, and every wait is short", (url, requireTLS) => {
  let seen: Record<string, unknown> = {};
  smtpMailer(url, "no-reply@example.test", (options) => {
    seen = { ...options };
    return () => Promise.resolve();
  });
  expect(seen).toMatchObject({ url, requireTLS });
  for (const wait of ["connectionTimeout", "greetingTimeout", "socketTimeout"])
    expect(seen[wait]).toBeLessThanOrEqual(20_000);
});

test("a failed send rejects instead of being swallowed", async () => {
  const mailer = smtpMailer("smtp://127.0.0.1:1", "no-reply@example.test");
  await expect(
    mailer.send({ to: "ada@example.test", subject: "s", text: "t" }),
  ).rejects.toThrow();
});
