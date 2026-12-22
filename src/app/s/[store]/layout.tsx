import type { Metadata } from "next";
import Link from "next/link";
import { SignOutButton } from "@/components/auth-form";
import { StoreNav, StoreSwitcher } from "@/components/store-nav";
import { Logo } from "@/components/ui";
import { getOverview } from "@/server/services/orders";
import { listMyStores } from "@/server/services/stores";
import { loadInStore, requireUser } from "@/server/session";

export async function generateMetadata({ params }: LayoutProps<"/s/[store]">): Promise<Metadata> {
  const { store: slug } = await params;
  const name = await loadInStore(slug, "order:read", async (ctx) => ctx.store.name);
  return { title: { default: name, template: `%s · ${name}` } };
}

export default async function StoreLayout({ children, params }: LayoutProps<"/s/[store]">) {
  const { store: slug } = await params;
  const user = await requireUser();
  const { store, role, overview } = await loadInStore(slug, "order:read", async (ctx) => ({
    store: ctx.store,
    role: ctx.role,
    overview: await getOverview(ctx),
  }));
  const stores = await listMyStores(user.id);
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_minmax(0,1fr)]">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-10 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <div className="flex flex-col gap-3 bg-rail text-rail-ink md:sticky md:top-0 md:h-dvh md:gap-5">
        <div className="flex items-center justify-between px-6 pt-4 md:pt-6">
          <Link href="/stores"><Logo /></Link>
          <SignOutButton className="text-sm text-rail-muted hover:text-rail-ink md:hidden" />
        </div>
        <StoreSwitcher current={slug} stores={stores} />
        <StoreNav slug={slug} role={role} refundsWaiting={overview.refundsWaiting} />
        <div className="mt-auto hidden border-t border-rail-active px-6 py-4 text-sm md:block">
          <p className="truncate font-medium">{user.name}</p>
          <p className="text-rail-muted capitalize">{role}</p>
          <div className="mt-2 flex gap-4 text-rail-muted">
            <Link href="/account" className="hover:text-rail-ink">Account</Link>
            <SignOutButton className="hover:text-rail-ink" />
          </div>
        </div>
      </div>
      <div className="min-w-0">
        {store.isDemo && (
          <p className="border-b border-line bg-info-soft px-5 py-2 text-sm text-info md:px-8">
            Shared demo with made-up data. It resets every day, and other visitors can see what you type.
          </p>
        )}
        <main id="main" className="mx-auto max-w-6xl px-5 py-8 md:px-8">{children}</main>
      </div>
    </div>
  );
}
