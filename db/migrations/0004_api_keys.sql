-- Keys that let another service, such as a support agent, work in one store.
-- Only a hash of the key is stored.
CREATE TABLE api_keys (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id           uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name               text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  key_hash           text NOT NULL UNIQUE,
  -- The last characters, so people can tell keys apart.
  key_hint           text NOT NULL,
  can_record_refunds boolean NOT NULL DEFAULT false,
  created_by         text NOT NULL,
  created_by_name    text NOT NULL,
  last_used_at       timestamptz,
  revoked_at         timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX api_keys_store_idx ON api_keys (store_id, created_at DESC);

ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_keys FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant ON api_keys TO app_tenant
  USING (store_id = (SELECT app.current_store()))
  WITH CHECK (store_id = (SELECT app.current_store()));

-- A third lookup that happens before a store is chosen, like the two in
-- 0003_isolation.sql: whoever holds a key can find that key, and nothing else.
CREATE FUNCTION app.current_api_key() RETURNS text LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('app.api_key_hash', true), '') $$;
GRANT EXECUTE ON FUNCTION app.current_api_key() TO app_tenant;
CREATE POLICY own_key ON api_keys FOR SELECT TO app_tenant
  USING ((SELECT app.current_store()) IS NULL
         AND key_hash = (SELECT app.current_api_key())
         AND revoked_at IS NULL);

GRANT SELECT, INSERT ON api_keys TO app_tenant;
-- A key can be used and revoked, but never moved, renamed or given more access.
GRANT UPDATE (last_used_at, revoked_at) ON api_keys TO app_tenant;
