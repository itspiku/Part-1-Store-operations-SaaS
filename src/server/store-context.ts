import { and, eq, isNull, sql } from "drizzle-orm";
import { can, type Permission, type Role } from "@/lib/permissions";
import { tenantDb, type Tx } from "./db/client";
import { apiKeys, members, stores } from "./db/schema";
import { AppError, notFound } from "./errors";
import { storeFromReaderToken } from "./reader-tokens";
import { hashToken } from "./tokens";

export type Actor = { type: "user" | "system" | "agent"; id: string | null; name: string };

export type StoreContext = {
  tx: Tx;
  store: typeof stores.$inferSelect;
  role: Role;
  actor: Actor & { id: string };
};

/** Runs work inside one store as one person. Services take this so they can open their own steps. */
export type StoreRunner = <T>(
  permission: Permission,
  fn: (ctx: StoreContext) => Promise<T>,
) => Promise<T>;

type Setting = "app.store_id" | "app.user_id" | "app.invite_token_hash" | "app.api_key_hash";

/**
 * Sets a value the row-level security policies read. The final `true` limits it
 * to this transaction: a pooled connection must never carry one store's setting
 * into another request.
 */
export async function setLocal(tx: Tx, name: Setting, value: string) {
  await tx.execute(sql`select set_config(${name}, ${value}, true)`);
}

/**
 * How a person reaches store data. Checks membership, checks permission, and
 * pins the transaction to the store before running `fn`.
 *
 * Someone who is not a member gets the same answer as for a store that does not
 * exist, so the response does not reveal which stores are real.
 */
export async function runInStore<T>(
  userId: string,
  slug: string,
  permission: Permission,
  fn: (ctx: StoreContext) => Promise<T>,
): Promise<T> {
  return tenantDb().transaction(async (tx) => {
    await setLocal(tx, "app.user_id", userId);
    const [found] = await tx
      .select({ store: stores, role: members.role, name: members.name })
      .from(members)
      .innerJoin(stores, eq(stores.id, members.storeId))
      .where(and(eq(stores.slug, slug), eq(members.userId, userId)));
    if (!found) throw notFound("Store");
    if (!can(found.role, permission)) {
      throw new AppError("forbidden", "Your role does not allow this.");
    }

    await setLocal(tx, "app.store_id", found.store.id);
    return fn({
      tx,
      store: found.store,
      role: found.role,
      actor: { type: "user", id: userId, name: found.name },
    });
  });
}

export const storeRunner =
  (userId: string, slug: string): StoreRunner =>
  (permission, fn) =>
    runInStore(userId, slug, permission, fn);

/**
 * How another service reaches store data. The key decides the store, so a store
 * id in the request can only narrow things down to "not found".
 */
export async function runWithApiKey<T>(
  key: string,
  needs: { storeId?: string; recordsRefunds?: boolean },
  fn: (ctx: StoreContext) => Promise<T>,
): Promise<T> {
  return tenantDb().transaction(async (tx) => {
    const keyHash = hashToken(key);
    await setLocal(tx, "app.api_key_hash", keyHash);
    const [found] = await tx.select().from(apiKeys).where(and(eq(apiKeys.keyHash, keyHash), isNull(apiKeys.revokedAt)));
    if (!found) throw new AppError("unauthorized", "This API key is not valid.");
    if (needs.storeId !== undefined && needs.storeId.toLowerCase() !== found.storeId) throw notFound("Store");
    if (needs.recordsRefunds && !found.canRecordRefunds) {
      throw new AppError("forbidden", "This API key can't record refunds.");
    }

    await setLocal(tx, "app.store_id", found.storeId);
    const [store] = await tx.select().from(stores).where(eq(stores.id, found.storeId));
    // Shown in settings. Every few minutes is precise enough, and saves a write per request.
    if (!found.lastUsedAt || Date.now() - found.lastUsedAt.getTime() > 5 * 60 * 1000) {
      await tx
        .update(apiKeys)
        .set({ lastUsedAt: new Date() })
        .where(and(eq(apiKeys.storeId, store.id), eq(apiKeys.id, found.id)));
    }
    // Support has the fewest permissions of any role.
    return fn({ tx, store, role: "support", actor: { type: "agent", id: found.id, name: found.name } });
  });
}

/** How the invoice reader (Part 4) reaches a store. Its signed token names the store, for a few minutes. */
export async function runAsInvoiceReader<T>(token: string, storeId: string, fn: (ctx: StoreContext) => Promise<T>): Promise<T> {
  const allowed = storeFromReaderToken(token);
  if (allowed !== storeId.toLowerCase()) throw notFound("Store");
  return tenantDb().transaction(async (tx) => {
    await setLocal(tx, "app.store_id", allowed);
    const [store] = await tx.select().from(stores).where(eq(stores.id, allowed));
    if (!store) throw notFound("Store");
    return fn({ tx, store, role: "support", actor: { type: "agent", id: "invoice-reader", name: "Invoice reader" } });
  });
}

/** Shared demo stores reset daily, but some changes would spoil them for other visitors. */
export function blockInDemo(ctx: StoreContext) {
  if (ctx.store.isDemo) {
    throw new AppError("demo", "This is turned off in the shared demo. Create your own store to try it.");
  }
}
