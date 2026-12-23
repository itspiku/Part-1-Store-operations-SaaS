# Part 1: Store operations SaaS build plan

Status: built on 2026-12-23, except going live. This is the original plan; the README describes the result.

Changed while building:

- **Staff and invitations are the app's own tables**, not Better Auth's organization plugin. That puts them under row-level security and the audit log. Better Auth handles login only.
- **Components are written by hand** instead of using shadcn/ui, which kept the dependencies few.
- **There is a small API after all**, with keys that work in one store only. Parts 2 and 4 need a way to connect. See [API.md](API.md).
- **The overview has a sales chart**, and orders and customers can be downloaded as CSV.
- **Refunds have no separate "approved" step.** Approving moves straight to "processing".

## Goal

A web app where several stores each manage their own orders, customers, refunds and staff.

Part 1 is done when:

1. It is live on a public URL with a demo login.
2. Automated tests prove one store cannot see or change another store's data, and a failing test blocks merging.

The product should do a few workflows completely, not many partially. The two that matter most are **store isolation** and **refunds**: isolation is the claim we have to prove, and Part 2's AI agent will act on refunds.

## Scope

| Area | In Part 1 |
|---|---|
| Stores | Create a store, switch between stores, store settings |
| Orders | Search, filter, paginate, create, view, change status, timeline |
| Customers | Search, profile, order history, notes |
| Refunds | Full or partial, by line item, request, approve or reject, process |
| Staff | Invite by link, change role, remove |
| Billing | Free and Pro plans through Stripe in test mode |
| Audit log | Every change, filterable by person, action and record |
| Demo | One-click login per role, two stores, reset daily |

Not in Part 1: a public storefront, inventory, shipping labels, analytics, real customer payments, a public API.

**Refunds do not move money.** Orders are seeded or entered by hand, so there is no real payment to return. A simulated payment provider sits behind an interface, and the UI says so. Stripe is used only for a store's subscription to this app.

## Stack

| Need | Choice | Reason |
|---|---|---|
| App | Next.js 16.5 App Router, TypeScript | Required stack, current release |
| Database | PostgreSQL, `pg` driver | Works on any host, so Part 5 can move it to AWS |
| Queries | Drizzle | Typed, close to SQL, easy to run inside a tenant transaction |
| Auth | Better Auth with its organization plugin | Provides members, roles and invitations. The Auth.js team recommends it for new projects |
| UI | Tailwind, shadcn/ui | Accessible components that we own |
| Validation | Zod | One schema for forms and server |
| Tests | Vitest, Playwright | Database and service tests, plus real browser tests |
| Local database | `embedded-postgres` | Real PostgreSQL without Docker, which is not installed here |
| Hosting | Vercel and Neon free plans | No cost until Part 5 |

Row-level security (RLS) policies are hand-written SQL migrations. Drizzle's `withRLS` belongs to its v1 line, while the npm release is 0.45.

## Store isolation

Four independent layers, so one mistake does not leak data.

1. **URL:** the store is in the path, `/s/[store]/orders`. It is not a hidden "active store" in the session, which goes wrong when two tabs show different stores.
2. **Server code:** every page and action goes through one function, `withStore(slug, permission, fn)`. It checks login, membership and permission, then opens a transaction. A lint rule stops other code importing the database client.
3. **RLS:** each tenant table has a policy comparing `store_id` with a transaction setting. A missing setting returns no rows.
4. **Keys:** foreign keys include the store, such as `(store_id, customer_id)`. PostgreSQL's foreign key checks bypass RLS, so a plain `customer_id` could point at another store's customer.

Known ways this fails silently, and our answer:

| Trap | Answer |
|---|---|
| Table owners, superusers and `BYPASSRLS` roles skip policies | The app connects as a separate, limited role. Tables also use `FORCE ROW LEVEL SECURITY` |
| A pooled connection keeps the last store's setting | `set_config(name, value, true)` inside a transaction only, as Neon advises |
| Someone adds a table and forgets its policy | A test reads the PostgreSQL catalog and fails |

### Database roles

| Role | Can access |
|---|---|
| `migrator` | Owns the tables. Used only for migrations |
| `app_tenant` | Store data, always under RLS. No access to passwords or sessions |
| `app_system` | Auth and billing tables only. Used for login and Stripe webhooks |

### Tests that prove it

- **Catalog:** every tenant table has RLS enabled and forced, with a policy; `app_tenant` is not an owner and has no bypass.
- **Every table:** as store A, try to read, insert, update and delete store B's rows. This list comes from the catalog, so new tables are included automatically.
- **No context:** a query without a store returns nothing.
- **Pooling:** many parallel requests from both stores on a small pool never mix.
- **Browser:** a store A user opening store B's URLs and record IDs gets a 404. Server actions are called directly with store B's IDs too.
- **Test the tests:** remove one policy in a scratch database and confirm the suite fails.

## Roles

| Permission | Owner | Manager | Support |
|---|---|---|---|
| View orders and customers | Yes | Yes | Yes |
| Edit orders and customers | Yes | Yes | Notes only |
| Request a refund | Yes | Yes | Yes |
| Approve or reject a refund | Yes | Yes | No |
| View the audit log | Yes | Yes | No |
| Invite and remove support staff | Yes | Yes | No |
| Manage managers, billing, store settings | Yes | No | No |

A store always keeps at least one owner. Code checks permissions such as `refund:approve`, never role names.

## Refunds

`requested -> approved -> processing -> succeeded`, or `rejected` / `failed`.

- Money is stored as whole minor units (cents) with a currency, never decimals.
- Creating or approving a refund locks the order row, so two people cannot refund the same money twice.
- Open and completed refunds together can never exceed the amount paid.
- An idempotency key makes a double click or retry harmless.
- Each step records who did it and why.

## Audit log

- Written in the same transaction as the change, so neither exists without the other.
- `app_tenant` may insert and read entries but not update or delete them.
- Stores the actor, action, record, before and after values, and time.
- Actor type is `user`, `system` or `agent`. Part 2 needs `agent`.

## Billing

| Plan | Limits |
|---|---|
| Free | 2 staff, 100 orders a month |
| Pro | 15 staff, unlimited orders |

- Stripe Checkout to upgrade, Stripe's customer portal to manage or cancel.
- The webhook checks the signature on the raw body, saves the event ID to ignore repeats, then fetches the current subscription from Stripe. Stripe does not guarantee event order.
- `active` and `trialing` get Pro. `past_due` keeps Pro with a warning. `unpaid` and `canceled` return to Free.
- Dropping to Free never hides or deletes data. It only blocks adding more.

## Public demo

- Buttons to enter as owner, manager or support. The owner has two stores, to show switching.
- Realistic made-up data: about 300 orders and 120 customers per store.
- Demo accounts cannot change credentials, send invitations or remove staff.
- A daily job resets the data. Vercel's free plan allows cron jobs once a day.

## Build order

Each step ends with passing tests.

1. **Foundation:** app, local database, migrations, roles, CI.
2. **Isolation:** tenant tables, RLS, `withStore`, the full isolation test suite. This comes before any screens.
3. **Accounts:** sign up, login, stores, invitations, permissions.
4. **Orders and customers:** lists, details, editing, audit entries.
5. **Refunds:** state machine, approval queue, concurrency tests.
6. **Billing:** Checkout, portal, webhook, limits.
7. **Demo and polish:** seed data, audit screen, empty and error states, mobile, accessibility.
8. **Launch:** deploy, test the live site, README with architecture diagram and screenshots.

## Preparing for later parts

- **Part 2, AI agent:** business rules live in service functions, not in pages, so an API can call them. The agent can request a refund but a person approves it.
- **Part 4, invoices:** a new tenant table gets isolation tests automatically.
- **Part 5, AWS:** standard PostgreSQL and a standalone Next.js build, with no Vercel-only features beyond the cron trigger.

## Risks and open checks

| Item | Status |
|---|---|
| Stripe does not list Nepal as supported | Matters only if the account would be registered there. Stripe's docs describe an anonymous sandbox from its CLI with no registration. Not yet tried |
| Vercel's free plan and commercial use | The plan page fetched does not state a rule. Check the terms before using this for paying clients |
| Neon free plan | 1 GB storage, 100 compute hours a month, sleeps after 5 idle minutes, so the first visit may be slow |
| Next.js ships frequent security releases | Pin versions and turn on automated update pull requests |
| Newest tool versions may not work together | Confirm in step 1, and step back a version where needed |

## Sources

- [PostgreSQL: row security policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
- [PostgreSQL: `set_config`](https://www.postgresql.org/docs/current/functions-admin.html)
- [Neon: connection pooling](https://neon.com/docs/connect/connection-pooling)
- [Neon: plans](https://neon.com/docs/introduction/plans)
- [Drizzle: RLS](https://orm.drizzle.team/docs/rls)
- [Next.js: data security](https://nextjs.org/docs/app/guides/data-security)
- [Next.js: releases](https://nextjs.org/blog)
- [Better Auth: organization plugin](https://better-auth.com/docs/plugins/organization)
- [Better Auth: Auth.js announcement](https://better-auth.com/blog/authjs-joins-better-auth)
- [Stripe: webhooks](https://docs.stripe.com/webhooks)
- [Stripe: subscription webhooks](https://docs.stripe.com/billing/subscriptions/webhooks)
- [Stripe: sandboxes](https://docs.stripe.com/sandboxes)
- [Stripe: supported countries](https://stripe.com/global)
- [Vercel: cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing)
- [Shopify: refunding orders](https://help.shopify.com/en/manual/fulfillment/managing-orders/refunding-orders)
