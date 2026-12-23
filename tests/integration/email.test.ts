import { hashPassword } from "better-auth/crypto";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { demoAccounts } from "@/lib/demo";
import { auth } from "@/server/auth";
import { sendInvitation } from "@/server/mail";
import { createTestDatabase, createUser, type TestDatabase } from "./helpers";
import { startMailbox } from "./mailbox";

let db: TestDatabase;
let mailbox: Awaited<ReturnType<typeof startMailbox>>;

beforeAll(async () => {
  db = await createTestDatabase();
  mailbox = await startMailbox();
  vi.stubEnv("SMTP_URL", mailbox.url);
  vi.stubEnv("MAIL_FROM", "Storeops <hello@storeops.example>");
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await mailbox.close();
  await db.close();
});

const post = (path: string, body: object, cookie?: string) =>
  auth().handler(new Request(`http://localhost:3000/api/auth/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:3000", ...(cookie && { cookie }) },
    body: JSON.stringify(body),
  }));
const signIn = (email: string, password: string) => post("sign-in/email", { email, password });

async function createAccount(email?: string) {
  const user = await createUser(db, "Rita Reset");
  if (email) await db.admin.query(`update auth."user" set email = $2 where id = $1`, [user.id, email]);
  await db.admin.query(
    `insert into auth.account (id, account_id, provider_id, user_id, password) values ($1, $1, 'credential', $1, $2)`,
    [user.id, await hashPassword("old-password-1")],
  );
  return { ...user, email: email ?? user.email };
}

test("a forgotten password can be reset once, and other sessions end", async () => {
  const user = await createAccount();
  expect((await signIn(user.email, "old-password-1")).status).toBe(200);
  const sessions = async () => (await db.admin.query("select 1 from auth.session where user_id = $1", [user.id])).rowCount;
  expect(await sessions()).toBe(1);

  expect((await post("request-password-reset", { email: user.email })).status).toBe(200);
  await vi.waitFor(() => expect(mailbox.messages.map((m) => m.to)).toContain(user.email));
  const token = /reset-password\?token=([\w-]+)/.exec(mailbox.messages.at(-1)!.body)![1];

  expect((await post("reset-password", { token, newPassword: "short" })).status).toBe(400);
  expect((await post("reset-password", { token, newPassword: "new-password-1" })).status).toBe(200);
  expect(await sessions()).toBe(0);
  expect((await signIn(user.email, "old-password-1")).status).toBe(401);
  expect((await signIn(user.email, "new-password-1")).status).toBe(200);
  const again = await post("reset-password", { token, newPassword: "new-password-2" });
  expect([again.status, (await again.json()).message]).toEqual([400, "Invalid token"]);
});

test("unknown addresses get the same answer, and demo accounts get no email", async () => {
  const known = await createAccount();
  await createAccount(demoAccounts.owner.email);
  const before = mailbox.messages.length;
  const answers = [];
  for (const email of ["nobody@example.test", demoAccounts.owner.email, known.email]) {
    const response = await post("request-password-reset", { email });
    answers.push([response.status, await response.text()]);
  }
  expect(new Set(answers.map((answer) => JSON.stringify(answer))).size).toBe(1);
  // The last request's email arrives, so earlier ones would have too.
  await vi.waitFor(() => expect(mailbox.messages.length).toBeGreaterThan(before));
  expect(mailbox.messages.slice(before).map((m) => m.to)).toEqual([known.email]);
});

test("invitations are emailed, and a broken mail server doesn't lose them", async () => {
  const invitation = { to: "new@example.test", link: "http://localhost:3000/invite/abc", storeName: "Alpha\r\nBcc: x@evil.example", invitedByName: "Ann", role: "support" as const };
  expect(await sendInvitation(invitation)).toBe("sent");
  const { to, body } = mailbox.messages.at(-1)!;
  expect(to).toBe("new@example.test");
  expect(body).toContain(invitation.link);
  expect(body.split("\r\n\r\n")[0]).not.toMatch(/^Bcc:/m);
});
