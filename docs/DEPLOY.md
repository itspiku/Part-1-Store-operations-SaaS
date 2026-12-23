# Put it online

Uses the free plans of Neon (database) and Vercel (app).

## 1. Database

1. Create a Neon project with PostgreSQL 17. Pick a region, and use the same one for Vercel later.
2. Copy two connection addresses for the owner: the **direct** one, and the **pooled** one with `-pooler` in its host name.
3. In this folder, create `.env.production.local`. Git ignores it. Make each password with `openssl rand -hex 24`.

   ```
   ADMIN_DATABASE_URL=the direct address, unchanged
   DATABASE_URL_TENANT=postgres://app_tenant:PASSWORD_1@POOLED-HOST/DATABASE?sslmode=require
   DATABASE_URL_SYSTEM=postgres://app_system:PASSWORD_2@POOLED-HOST/DATABASE?sslmode=require
   BETTER_AUTH_SECRET=another random value
   APP_URL=https://YOUR-PROJECT.vercel.app
   DEMO_PASSWORD=another random value
   CRON_SECRET=another random value
   ```

4. Run `npm run db:deploy`. It creates the two limited logins, applies migrations, adds the demo stores, and stops with an error if the store login could get around isolation on that server.

Run it again whenever `db/migrations` gains a file, before deploying the code that needs it.

## 2. App

1. In Vercel, import the GitHub repository.
2. Add every variable from the file **except `ADMIN_DATABASE_URL`**. The app must never have the owner's login.
3. Set the function region to match the database, then deploy.
4. If the address differs from `APP_URL`, correct `APP_URL` and deploy again. Sign-in checks it.

The daily demo reset in `vercel.json` starts on its own and uses `CRON_SECRET`.

## 3. Check the live site

- `/api/health` returns `{"ok":true}`.
- Each demo button opens Northwind Coffee.
- As the demo manager, `/s/harbor-books` is "Page not found".
- Sign up, create a store, add an order, and refund it.

## 4. Block merging when tests fail

In GitHub, open Settings, Rules, and add a rule for `main` that requires the `checks`, `tests` and `browser` checks to pass.

## 5. Email (optional)

Turns on "Forgot your password?" and sends invitations by email. Any service that offers SMTP works. In Vercel, add both variables and deploy again:

```
SMTP_URL=smtps://USER:PASSWORD@HOST:465
MAIL_FROM=Storeops <hello@your-domain>
```

Write special characters in the user name or password as `%` codes, such as `%40` for `@`. Then ask for a reset link for your own account to check that it arrives.

## Good to know

- Neon's free database sleeps when idle, so the first visit after a quiet spell is slower.
- Check Vercel's terms before using its free plan for paying clients.
- Login rate limits rely on the visitor's address in `x-forwarded-for`. Vercel sets it. Behind other proxies, set `CLIENT_IP_HEADER` to a header that the outermost proxy overwrites. On AWS, [Part 5](https://github.com/itspiku/Part-5-Production-cloud-setup) does this.
