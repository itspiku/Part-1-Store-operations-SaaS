-- Store isolation.
--
-- The app connects as app_tenant for all store work and sets app.store_id for
-- the length of one transaction. With nothing set, no rows match.
--
-- There are two narrow lookups that happen before a store is chosen. Both only
-- work while app.store_id is unset:
--   app.user_id           lets a person list their own memberships
--   app.invite_token_hash lets an invited person find their invitation
CREATE SCHEMA app;

CREATE FUNCTION app.current_store() RETURNS uuid LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.store_id', true), '')::uuid $$;
CREATE FUNCTION app.current_user_id() RETURNS text LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.user_id', true), '') $$;
CREATE FUNCTION app.current_invite() RETURNS text LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.invite_token_hash', true), '') $$;

GRANT USAGE ON SCHEMA app, public TO app_tenant, app_system;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO app_tenant, app_system;

-- ENABLE turns policies on; FORCE applies them to the table owner too.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['stores','members','invitations','customers','orders','order_items',
                           'refunds','refund_items','audit_log','subscriptions','stripe_events']
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
  END LOOP;

  FOREACH t IN ARRAY ARRAY['members','invitations','customers','orders','order_items',
                           'refunds','refund_items','audit_log']
  LOOP
    EXECUTE format(
      'CREATE POLICY tenant ON %I TO app_tenant
         USING (store_id = (SELECT app.current_store()))
         WITH CHECK (store_id = (SELECT app.current_store()))', t);
    -- The daily demo reset runs as app_system and can only reach demo stores:
    -- its view of the stores table is itself limited to is_demo rows.
    EXECUTE format(
      'CREATE POLICY demo_reset ON %I TO app_system
         USING (store_id IN (SELECT id FROM stores))
         WITH CHECK (store_id IN (SELECT id FROM stores))', t);
  END LOOP;
END $$;

CREATE POLICY tenant ON stores TO app_tenant
  USING (id = (SELECT app.current_store()))
  WITH CHECK (id = (SELECT app.current_store()));
-- Restrictive: applies on top of the policy above. Marking a store as demo would
-- put it within reach of the daily reset, which deletes it.
CREATE POLICY not_demo ON stores AS RESTRICTIVE FOR INSERT TO app_tenant
  WITH CHECK (NOT is_demo);
CREATE POLICY demo_reset ON stores TO app_system
  USING (is_demo) WITH CHECK (is_demo);

CREATE POLICY own_memberships ON members FOR SELECT TO app_tenant
  USING ((SELECT app.current_store()) IS NULL AND user_id = (SELECT app.current_user_id()));
CREATE POLICY own_stores ON stores FOR SELECT TO app_tenant
  USING ((SELECT app.current_store()) IS NULL AND id IN (SELECT store_id FROM members));
CREATE POLICY own_invitation ON invitations FOR SELECT TO app_tenant
  USING ((SELECT app.current_store()) IS NULL AND token_hash = (SELECT app.current_invite()));

-- Stores can read their subscription. Only the Stripe webhook path writes it.
CREATE POLICY tenant ON subscriptions FOR SELECT TO app_tenant
  USING (store_id = (SELECT app.current_store()));
CREATE POLICY billing ON subscriptions TO app_system USING (true) WITH CHECK (true);
CREATE POLICY billing ON stripe_events TO app_system USING (true) WITH CHECK (true);
-- Lets billing changes appear in the store's audit log.
CREATE POLICY system_insert ON audit_log FOR INSERT TO app_system WITH CHECK (true);

-- Grants. RLS decides which rows; these decide which operations and columns.
GRANT SELECT, INSERT ON stores TO app_tenant;
GRANT UPDATE (name, support_email, refund_window_days, next_order_number) ON stores TO app_tenant;
GRANT SELECT, INSERT, UPDATE, DELETE ON members TO app_tenant;
GRANT SELECT, INSERT, UPDATE ON invitations, customers, orders, refunds TO app_tenant;
GRANT SELECT, INSERT ON order_items, refund_items TO app_tenant;
-- Append-only: the app can add and read entries, never change or remove them.
GRANT SELECT, INSERT ON audit_log TO app_tenant;
GRANT SELECT ON subscriptions TO app_tenant;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  stores, members, invitations, customers, orders, order_items, refunds, refund_items,
  audit_log, subscriptions, stripe_events TO app_system;
