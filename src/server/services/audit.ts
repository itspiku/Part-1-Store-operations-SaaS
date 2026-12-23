import { and, desc, eq, lt, type SQL } from "drizzle-orm";
import { auditLog } from "../db/schema";
import type { Actor, StoreContext } from "../store-context";

export type AuditEntry = {
  action: string;
  entity: { type: "order" | "customer" | "refund" | "member" | "invitation" | "store" | "subscription" | "api_key" | "supplier_invoice"; id: string; label: string };
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
};

/** Writes in the caller's transaction, so a change and its entry are saved together or not at all. */
export async function audit(ctx: StoreContext, entry: AuditEntry, actor: Actor = ctx.actor) {
  await ctx.tx.insert(auditLog).values({
    storeId: ctx.store.id,
    actorType: actor.type,
    actorId: actor.id,
    actorName: actor.name,
    action: entry.action,
    entityType: entry.entity.type,
    entityId: entry.entity.id,
    entityLabel: entry.entity.label,
    before: entry.before,
    after: entry.after,
  });
}

const PAGE_SIZE = 50;

export async function listAudit(
  ctx: StoreContext,
  filter: { entityType?: string; actorId?: string; entityId?: string; beforeId?: number },
) {
  const where: SQL[] = [eq(auditLog.storeId, ctx.store.id)];
  if (filter.entityType) where.push(eq(auditLog.entityType, filter.entityType));
  if (filter.entityId) where.push(eq(auditLog.entityId, filter.entityId));
  if (filter.actorId) where.push(eq(auditLog.actorId, filter.actorId));
  if (filter.beforeId) where.push(lt(auditLog.id, filter.beforeId));
  const rows = await ctx.tx
    .select()
    .from(auditLog)
    .where(and(...where))
    .orderBy(desc(auditLog.id))
    .limit(PAGE_SIZE + 1);
  const entries = rows.slice(0, PAGE_SIZE);
  return { entries, nextBeforeId: rows.length > PAGE_SIZE ? entries[entries.length - 1].id : null };
}
