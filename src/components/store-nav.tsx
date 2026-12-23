"use client";

import { CreditCard, History, House, Package, ReceiptText, RotateCcw, Settings, UserCog, Users } from "lucide-react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { can, type Permission, type Role } from "@/lib/permissions";

const links: { path: string; label: string; icon: typeof House; needs: Permission }[] = [
  { path: "", label: "Overview", icon: House, needs: "order:read" },
  { path: "/orders", label: "Orders", icon: Package, needs: "order:read" },
  { path: "/refunds", label: "Refunds", icon: RotateCcw, needs: "refund:read" },
  { path: "/supplier-invoices", label: "Supplier invoices", icon: ReceiptText, needs: "invoice:read" },
  { path: "/customers", label: "Customers", icon: Users, needs: "customer:read" },
  { path: "/staff", label: "Staff", icon: UserCog, needs: "staff:manage" },
  { path: "/activity", label: "Activity", icon: History, needs: "audit:read" },
  { path: "/billing", label: "Billing", icon: CreditCard, needs: "billing:manage" },
  { path: "/settings", label: "Settings", icon: Settings, needs: "store:manage" },
];

function Pending() {
  const { pending } = useLinkStatus();
  return <span aria-hidden="true" className={cn("ml-auto size-1.5 rounded-full bg-current opacity-0 transition-opacity delay-100", pending && "opacity-100")} />;
}

const itemClass = "flex min-h-10 items-center gap-3 rounded-md px-3 text-sm whitespace-nowrap";

export function StoreNav({ slug, role, refundsWaiting }: { slug: string; role: Role; refundsWaiting: number }) {
  const pathname = usePathname();
  const base = `/s/${slug}`;
  const nav = useRef<HTMLElement>(null);
  // On phones the menu scrolls sideways; keep the current section in sight.
  useEffect(() => {
    const current = nav.current?.querySelector<HTMLElement>("[aria-current=page]");
    if (nav.current && current) nav.current.scrollLeft = current.offsetLeft - 48;
  }, [pathname]);
  return (
    <nav ref={nav} aria-label="Store" className="relative flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:overflow-visible">
      {links.filter((link) => can(role, link.needs)).map(({ path, label, icon: Icon }) => {
        const href = base + path;
        const active = path ? pathname === href || pathname.startsWith(`${href}/`) : pathname === base;
        return (
          <Link key={path} href={href} aria-current={active ? "page" : undefined}
            className={cn(itemClass, active ? "bg-rail-active text-rail-ink" : "text-rail-muted hover:text-rail-ink")}>
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            {label}
            {path === "/refunds" && refundsWaiting > 0 && (
              <span className="rounded bg-warn-soft px-1.5 text-xs font-medium text-warn tabular-nums">
                {refundsWaiting}<span className="sr-only"> waiting for approval</span>
              </span>
            )}
            <Pending />
          </Link>
        );
      })}
    </nav>
  );
}

export function StoreSwitcher({ current, stores }: { current: string; stores: { slug: string; name: string }[] }) {
  return (
    <div className="px-3">
      <label className="sr-only" htmlFor="store-switcher">Store</label>
      <select id="store-switcher" value={current}
        onChange={(event) => window.location.assign(event.target.value === "+" ? "/stores" : `/s/${event.target.value}`)}
        className="min-h-10 w-full min-w-0 rounded-md border border-rail-active bg-rail px-2 text-sm font-medium text-rail-ink">
        {stores.map((store) => <option key={store.slug} value={store.slug}>{store.name}</option>)}
        <option value="+">All stores…</option>
      </select>
    </div>
  );
}
