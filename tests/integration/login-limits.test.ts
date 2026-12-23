import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { auth } from "@/server/auth";
import { createTestDatabase, type TestDatabase } from "./helpers";

// On AWS, CloudFront sets x-client-ip and each proxy adds its own address to x-forwarded-for.
let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase();
  vi.stubEnv("NODE_ENV", "production"); // Limits are off elsewhere.
  vi.stubEnv("CLIENT_IP_HEADER", "x-client-ip");
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await db.close();
});

async function failedSignIn(visitor: string) {
  const response = await auth().handler(
    new Request("http://localhost:3000/api/auth/sign-in/email", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: "http://localhost:3000",
        "x-client-ip": visitor,
        "x-forwarded-for": `${visitor}, 130.176.0.1`,
      },
      body: JSON.stringify({ email: "nobody@example.test", password: "wrong-password" }),
    }),
  );
  return response.status;
}

it("limits each visitor separately behind several proxies", async () => {
  const first = [];
  for (let i = 0; i < 11; i++) first.push(await failedSignIn("203.0.113.10"));
  expect(first.slice(0, 10)).toEqual(Array(10).fill(401));
  expect(first[10]).toBe(429);
  // Someone else must not be locked out by the first visitor.
  expect(await failedSignIn("198.51.100.20")).toBe(401);
});
