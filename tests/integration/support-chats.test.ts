// Opening the support agent (Part 2) from the store app, already signed in.
import { afterAll, beforeAll, expect, test } from "vitest";
import { chatsAddress } from "@/server/services/support-chats";
import { createTeam, createTestDatabase, type Team, type TestDatabase } from "./helpers";

let db: TestDatabase;
let alpha: Team;
let beta: Team;

beforeAll(async () => {
  process.env.SUPPORT_AGENT_URL = "https://agent.example.test/";
  process.env.SUPPORT_AGENT_SECRET = "agent-secret-agent-secret-agent-secret";
  db = await createTestDatabase();
  [alpha, beta] = [await createTeam(db, "Alpha"), await createTeam(db, "Beta")];
});
afterAll(() => db?.close());

test("the link to the chats carries who, which store and which role, for one minute", async () => {
  for (const role of ["owner", "manager", "support"] as const) {
    const address = await alpha[role].run("refund:read", async (ctx) => chatsAddress(ctx));
    const [, body] = /^https:\/\/agent\.example\.test\/#entry=[^.]+\.([^.]+)\.[^./]+$/.exec(address)!;
    const claims = JSON.parse(Buffer.from(body, "base64url").toString());
    expect(claims).toMatchObject({ iss: "store-app", aud: "support-agent-entry", store_id: alpha.storeId, store_name: "Alpha", role, sub: alpha[role].user.id });
    expect(claims.exp - claims.iat).toBe(60);
  }
});

test("the shared demo can't open the chats", async () => {
  await db.admin.query("update stores set is_demo = true where id = $1", [beta.storeId]);
  await expect(beta.owner.run("refund:read", async (ctx) => chatsAddress(ctx))).rejects.toMatchObject({ code: "not_found" });
});
