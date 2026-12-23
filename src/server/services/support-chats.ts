import { env } from "../env";
import { notFound } from "../errors";
import { entryToken } from "../reader-tokens";
import type { StoreContext } from "../store-context";

/** Chats hold real customers' messages, so they stay out of the shared demo. */
export const chatsAreOn = (ctx: StoreContext) => Boolean(env().SUPPORT_AGENT_URL) && !ctx.store.isDemo;

/** The support agent's (Part 2) address with this person signed in. After "#", so it reaches no server log. */
export function chatsAddress(ctx: StoreContext): string {
  const { SUPPORT_AGENT_URL: url, SUPPORT_AGENT_SECRET: secret } = env();
  if (!chatsAreOn(ctx) || !url || !secret) throw notFound("Support chats");
  const person = { store_id: ctx.store.id, store_name: ctx.store.name, sub: ctx.actor.id, name: ctx.actor.name, role: ctx.role };
  return `${url.replace(/\/$/, "")}/#entry=${entryToken("support-agent-entry", person, secret)}`;
}
