import { randomBytes, randomUUID } from "node:crypto";
import { asc, eq } from "drizzle-orm";
import { isDemoEmail } from "@/lib/demo";
import { tenantDb } from "../db/client";
import { members, stores, subscriptions } from "../db/schema";
import { AppError, isUniqueViolation } from "../errors";
import { blockInDemo, setLocal, type StoreContext } from "../store-context";
import { audit } from "./audit";

export type SignedInUser = { id: string; name: string; email: string };

export async function listMyStores(userId: string) {
  return tenantDb().transaction(async (tx) => {
    // No store is chosen here, so the policies show only this person's memberships.
    await setLocal(tx, "app.user_id", userId);
    return tx
      .select({ slug: stores.slug, name: stores.name, role: members.role })
      .from(members)
      .innerJoin(stores, eq(stores.id, members.storeId))
      .where(eq(members.userId, userId))
      .orderBy(asc(stores.name));
  });
}

export function slugify(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 40)
    .replace(/^-+|-+$/g, "");
  return slug.length >= 3 ? slug : `store-${randomBytes(3).toString("hex")}`;
}

export async function createStore(user: SignedInUser, input: { name: string; currency: string }) {
  if (isDemoEmail(user.email)) {
    throw new AppError("demo", "Demo accounts can't create stores. Sign up to make your own.");
  }
  const base = slugify(input.name);
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = attempt === 0 ? base : `${base}-${randomBytes(2).toString("hex")}`;
    try {
      return await tenantDb().transaction(async (tx) => {
        const id = randomUUID();
        await setLocal(tx, "app.store_id", id);
        await tx.insert(stores).values({ id, slug, name: input.name, currency: input.currency, supportEmail: user.email });
        await tx.insert(members).values({ storeId: id, userId: user.id, role: "owner", name: user.name, email: user.email });
        const [store] = await tx.select().from(stores).where(eq(stores.id, id));
        const ctx: StoreContext = {
          tx,
          store,
          role: "owner",
          actor: { type: "user", id: user.id, name: user.name },
        };
        await audit(ctx, {
          action: "store.created",
          entity: { type: "store", id, label: store.name },
          after: { name: store.name, currency: store.currency },
        });
        return { slug };
      });
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
  }
  throw new AppError("conflict", "That store name is taken. Try a different one.");
}

export async function updateStore(
  ctx: StoreContext,
  input: { name: string; supportEmail: string | null; refundWindowDays: number },
) {
  blockInDemo(ctx);
  const { name, supportEmail, refundWindowDays } = ctx.store;
  await ctx.tx.update(stores).set(input).where(eq(stores.id, ctx.store.id));
  await audit(ctx, {
    action: "store.updated",
    entity: { type: "store", id: ctx.store.id, label: input.name },
    before: { name, supportEmail, refundWindowDays },
    after: input,
  });
}

/** Locks the store row. Used where a limit or rule spans several rows, such as "at least one owner". */
export async function lockStore(ctx: StoreContext) {
  const [store] = await ctx.tx.select().from(stores).where(eq(stores.id, ctx.store.id)).for("update");
  return store;
}

export async function getSubscription(ctx: StoreContext) {
  const [row] = await ctx.tx.select().from(subscriptions).where(eq(subscriptions.storeId, ctx.store.id));
  return row ?? null;
}
