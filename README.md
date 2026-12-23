# Storeops

A web app where several stores each manage their own orders, customers, refunds and staff. It is Part 1 of a five-part project; later parts add an AI support agent, an evaluation suite, an invoice reader and AWS hosting.

## Run it

You need Node 22 or newer. PostgreSQL comes with the packages, so Docker isn't needed.

```
npm install
npm run dev
```

Open http://localhost:3000 and enter the demo as an owner, manager or support person. The first start creates `.env.local`, a database in `.local/` and two demo stores. Demo stores are rebuilt at every start; stores you create are kept.

## What it does

| Area | Details |
|---|---|
| Stores | One account can work in several stores, with a different role in each |
| Roles | Owner, manager and support. Support can request refunds but not approve them |
| Overview | Sales by day for the last 30 days, and what needs doing |
| Orders and customers | Search, filters, status steps, notes, history, CSV download |
| Refunds | Full or partial, by item. Requested, then approved or rejected |
| Supplier invoices | Approved in the [invoice reader](https://github.com/itspiku/Part-4-Supplier-invoice-reader) (Part 4), then kept here |
| Staff | Invitations by link or email that work once and expire after 7 days |
| Billing | Free and Pro plans through Stripe's test mode |
| Activity | Who changed what, with the value before and after |
| [API](docs/API.md) | Keys that let another program read one store's orders and record refunds |

Refunds are simulated. Orders are entered by hand, so there is no real payment to send back.

## How stores are kept apart

```mermaid
flowchart LR
  B[Browser] --> A["Page or action<br/>/s/my-store/…"]
  A --> W["withStore<br/>signed in? member? allowed?"]
  W -->|"transaction with<br/>app.store_id set"| T[("PostgreSQL as app_tenant<br/>row-level security")]
  P["Another program<br/>with an API key"] --> K["runWithApiKey<br/>valid key? right store?"]
  K -->|"same transaction"| T
  L[Login] --> S[("PostgreSQL as app_system<br/>login and billing only")]
  H[Stripe webhook] --> S
```

1. **The app checks.** In the browser, all store data goes through `withStore` in [`src/server/session.ts`](src/server/session.ts), which verifies the session, membership and role each time. A lint rule stops pages from importing the database directly.
2. **The database checks again.** The app signs in as `app_tenant`, a role that can't bypass row-level security. Each transaction names one store, and policies in [`0003_isolation.sql`](db/migrations/0003_isolation.sql) hide everything else. With no store named, every table looks empty.
3. **Links can't cross.** Foreign keys include the store, because PostgreSQL checks them without applying row-level security.
4. **Passwords are out of reach.** `app_tenant` has no access to login tables.

### The proof

```
npm run test:isolation
```

- Reads the list of tables from PostgreSQL, then tries to read, change, add and delete another store's rows in each one. A new table is covered automatically and fails if it has no protection.
- Uses another store's record ids in every service that takes one, and checks nothing changed.
- Sends 300 parallel requests from two stores over 5 shared connections.
- **Tests the tests:** switches a protection off on purpose and checks that the suite notices.

Browser tests repeat this from outside, including replaying a real captured request against another store.

## Refunds

```mermaid
stateDiagram-v2
  [*] --> requested
  requested --> rejected: manager rejects
  requested --> processing: manager approves
  processing --> succeeded
  processing --> failed: provider declines
```

The amount is reserved on the order when a refund is requested, and released if it is rejected or fails. A database rule stops the total going above what was paid, even if the code is wrong. If the app stops mid-refund, the refund stays in "processing" and can be finished safely.

## Tests

| Command | Covers |
|---|---|
| `npm test` | Rules and database behaviour, on a real temporary PostgreSQL |
| `npm run build` then `npm run test:e2e` | The production build in a real browser |
| `npm run lint`, `npm run typecheck` | Code rules and types |

GitHub Actions runs all of them on every pull request.

## Code map

| Path | Contents |
|---|---|
| `db/migrations` | Tables, policies and grants, as plain SQL. The source of truth |
| `src/server/store-context.ts` | The one way into store data |
| `src/server/services` | Business rules, shared by the pages and the API |
| `src/app` | Pages, server actions and the API |
| `tests` | Unit, database and browser tests |

## Known limits

- Email addresses aren't verified.
- Without an email service ([setup](docs/DEPLOY.md#5-email-optional)), passwords can't be reset and invitation links are sent by hand. In development, reset emails are printed in the terminal.
- Everyone in the demo shares the same two stores until the daily reset.

More: [deploying](docs/DEPLOY.md), [store API](docs/API.md), [billing](docs/BILLING.md), [the original plan](docs/PLAN.md).
