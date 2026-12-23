import { and, desc, eq, isNull } from "drizzle-orm";
import { apiKeys } from "../db/schema";
import { AppError, notFound } from "../errors";
import { blockInDemo, type StoreContext } from "../store-context";
import { hashToken, newToken } from "../tokens";
import { audit } from "./audit";
import { lockStore } from "./stores";

const MAX_KEYS = 10;

export async function listApiKeys(ctx: StoreContext) {
  return ctx.tx
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      hint: apiKeys.keyHint,
      canRecordRefunds: apiKeys.canRecordRefunds,
      createdByName: apiKeys.createdByName,
      createdAt: apiKeys.createdAt,
      lastUsedAt: apiKeys.lastUsedAt,
    })
    .from(apiKeys)
    .where(and(eq(apiKeys.storeId, ctx.store.id), isNull(apiKeys.revokedAt)))
    .orderBy(desc(apiKeys.createdAt));
}

/** Returns the key. It is shown once; only its hash is stored. */
export async function createApiKey(ctx: StoreContext, input: { name: string; canRecordRefunds: boolean }) {
  blockInDemo(ctx);
  await lockStore(ctx);
  if ((await listApiKeys(ctx)).length >= MAX_KEYS) {
    throw new AppError("limit", `A store can have ${MAX_KEYS} keys. Revoke one you no longer use.`);
  }
  const key = `storeops_${newToken()}`;
  const [created] = await ctx.tx
    .insert(apiKeys)
    .values({
      storeId: ctx.store.id,
      ...input,
      keyHash: hashToken(key),
      keyHint: key.slice(-4),
      createdBy: ctx.actor.id,
      createdByName: ctx.actor.name,
    })
    .returning({ id: apiKeys.id });
  await audit(ctx, {
    action: "api_key.created",
    entity: { type: "api_key", id: created.id, label: input.name },
    after: { canRecordRefunds: input.canRecordRefunds },
  });
  return { id: created.id, key };
}

export async function revokeApiKey(ctx: StoreContext, id: string) {
  const [revoked] = await ctx.tx
    .update(apiKeys)
    .set({ revokedAt: new Date() })
    .where(and(eq(apiKeys.storeId, ctx.store.id), eq(apiKeys.id, id), isNull(apiKeys.revokedAt)))
    .returning({ name: apiKeys.name });
  if (!revoked) throw notFound("API key");
  await audit(ctx, { action: "api_key.revoked", entity: { type: "api_key", id, label: revoked.name } });
}
