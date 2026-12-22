import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import type { Permission } from "@/lib/permissions";
import { auth } from "./auth";
import { AppError } from "./errors";
import type { SignedInUser } from "./services/stores";
import { runInStore, storeRunner, type StoreContext, type StoreRunner } from "./store-context";

/** The signed-in person, or null. Looked up once per request. */
export const getUser = cache(async (): Promise<SignedInUser | null> => {
  const session = await auth().api.getSession({ headers: await headers() });
  return session ? { id: session.user.id, name: session.user.name, email: session.user.email } : null;
});

export async function requireUser(): Promise<SignedInUser> {
  return (await getUser()) ?? redirect("/sign-in");
}

/** For server actions: errors reach the caller, which shows them on the form. */
export async function withStore<T>(
  slug: string,
  permission: Permission,
  fn: (ctx: StoreContext) => Promise<T>,
): Promise<T> {
  return runInStore((await requireUser()).id, slug, permission, fn);
}

/** For steps that need several transactions, such as approving a refund. */
export async function getStoreRunner(slug: string): Promise<StoreRunner> {
  return storeRunner((await requireUser()).id, slug);
}

/** For pages: a store, record or section the person can't see is a 404. */
export async function loadInStore<T>(
  slug: string,
  permission: Permission,
  fn: (ctx: StoreContext) => Promise<T>,
): Promise<T> {
  try {
    return await withStore(slug, permission, fn);
  } catch (error) {
    if (error instanceof AppError && (error.code === "not_found" || error.code === "forbidden")) notFound();
    throw error;
  }
}
