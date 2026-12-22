-- Store data. Every table here carries store_id, and every link between two
-- tables includes store_id as well: PostgreSQL checks foreign keys without
-- applying row-level security, so a plain customer_id could point at another
-- store's customer.
--
-- Money is always whole minor units (cents).

CREATE TYPE member_role   AS ENUM ('owner', 'manager', 'support');
CREATE TYPE order_status  AS ENUM ('pending', 'paid', 'shipped', 'delivered', 'cancelled');
CREATE TYPE refund_status AS ENUM ('requested', 'processing', 'succeeded', 'rejected', 'failed');
CREATE TYPE actor_type    AS ENUM ('user', 'system', 'agent');

CREATE TABLE stores (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug               text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) BETWEEN 3 AND 48),
  name               text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  currency           char(3) NOT NULL DEFAULT 'USD' CHECK (currency ~ '^[A-Z]{3}$'),
  support_email      text,
  refund_window_days integer NOT NULL DEFAULT 30 CHECK (refund_window_days BETWEEN 0 AND 365),
  next_order_number  integer NOT NULL DEFAULT 1001,
  is_demo            boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now()
);

-- name and email are copied from the login account so that serving a store
-- never needs access to the auth schema.
CREATE TABLE members (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id   uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  user_id    text NOT NULL REFERENCES auth."user"(id) ON DELETE CASCADE,
  role       member_role NOT NULL,
  name       text NOT NULL,
  email      text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, user_id)
);
CREATE INDEX members_user_id_idx ON members (user_id);

-- Only a hash of the invitation token is stored.
CREATE TABLE invitations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id        uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  email           text NOT NULL CHECK (email = lower(email)),
  role            member_role NOT NULL CHECK (role <> 'owner'),
  token_hash      text NOT NULL UNIQUE,
  invited_by      text NOT NULL,
  invited_by_name text NOT NULL,
  expires_at      timestamptz NOT NULL,
  accepted_at     timestamptz,
  revoked_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX invitations_one_open_per_email
  ON invitations (store_id, email) WHERE accepted_at IS NULL AND revoked_at IS NULL;

CREATE TABLE customers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id   uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name       text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  email      text NOT NULL CHECK (email = lower(email)),
  phone      text,
  notes      text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, id),
  UNIQUE (store_id, email)
);

CREATE TABLE orders (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id               uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  number                 integer NOT NULL,
  customer_id            uuid NOT NULL,
  status                 order_status NOT NULL DEFAULT 'pending',
  currency               char(3) NOT NULL,
  subtotal_cents         integer NOT NULL CHECK (subtotal_cents >= 0),
  tax_cents              integer NOT NULL CHECK (tax_cents >= 0),
  shipping_cents         integer NOT NULL CHECK (shipping_cents >= 0),
  total_cents            integer NOT NULL,
  paid_cents             integer NOT NULL DEFAULT 0 CHECK (paid_cents >= 0),
  -- Refunds that are requested, processing or done. Reserving the money at
  -- request time is what stops two people refunding it twice; the CHECK below
  -- holds even if application code is wrong.
  refund_committed_cents integer NOT NULL DEFAULT 0,
  refunded_cents         integer NOT NULL DEFAULT 0,
  placed_at              timestamptz NOT NULL DEFAULT now(),
  paid_at                timestamptz,
  shipped_at             timestamptz,
  delivered_at           timestamptz,
  cancelled_at           timestamptz,
  UNIQUE (store_id, id),
  UNIQUE (store_id, number),
  FOREIGN KEY (store_id, customer_id) REFERENCES customers (store_id, id),
  CHECK (total_cents = subtotal_cents + tax_cents + shipping_cents),
  CHECK (refund_committed_cents BETWEEN 0 AND paid_cents),
  CHECK (refunded_cents BETWEEN 0 AND refund_committed_cents)
);
CREATE INDEX orders_store_placed_idx   ON orders (store_id, placed_at DESC);
CREATE INDEX orders_store_customer_idx ON orders (store_id, customer_id);

CREATE TABLE order_items (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id   uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  order_id   uuid NOT NULL,
  position   integer NOT NULL,
  name       text NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  sku        text,
  quantity   integer NOT NULL CHECK (quantity BETWEEN 1 AND 10000),
  unit_cents integer NOT NULL CHECK (unit_cents >= 0),
  UNIQUE (store_id, id),
  UNIQUE (store_id, order_id, id),
  FOREIGN KEY (store_id, order_id) REFERENCES orders (store_id, id) ON DELETE CASCADE
);

CREATE TABLE refunds (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id          uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  order_id          uuid NOT NULL,
  amount_cents      integer NOT NULL CHECK (amount_cents > 0),
  status            refund_status NOT NULL DEFAULT 'requested',
  reason            text NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  idempotency_key   text NOT NULL,
  requested_by      text NOT NULL,
  requested_by_name text NOT NULL,
  requested_by_type actor_type NOT NULL DEFAULT 'user',
  decided_by        text,
  decided_by_name   text,
  decided_at        timestamptz,
  decision_note     text,
  provider_ref      text,
  failure_reason    text,
  completed_at      timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, id),
  UNIQUE (store_id, order_id, id),
  UNIQUE (store_id, idempotency_key),
  FOREIGN KEY (store_id, order_id) REFERENCES orders (store_id, id) ON DELETE CASCADE
);
CREATE INDEX refunds_store_status_idx ON refunds (store_id, status, created_at DESC);

-- order_id is repeated here so a refund can only list items from its own order.
CREATE TABLE refund_items (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  store_id      uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  refund_id     uuid NOT NULL,
  order_id      uuid NOT NULL,
  order_item_id uuid NOT NULL,
  quantity      integer NOT NULL CHECK (quantity > 0),
  UNIQUE (store_id, refund_id, order_item_id),
  FOREIGN KEY (store_id, order_id, refund_id)     REFERENCES refunds (store_id, order_id, id) ON DELETE CASCADE,
  FOREIGN KEY (store_id, order_id, order_item_id) REFERENCES order_items (store_id, order_id, id) ON DELETE CASCADE
);
CREATE INDEX refund_items_order_idx ON refund_items (store_id, order_id);

CREATE TABLE audit_log (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  store_id     uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  actor_type   actor_type NOT NULL,
  actor_id     text,
  actor_name   text NOT NULL,
  action       text NOT NULL,
  entity_type  text NOT NULL,
  entity_id    text NOT NULL,
  entity_label text NOT NULL,
  before       jsonb,
  after        jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_store_idx  ON audit_log (store_id, id DESC);
CREATE INDEX audit_log_entity_idx ON audit_log (store_id, entity_type, entity_id, id DESC);

-- No row means the Free plan.
CREATE TABLE subscriptions (
  store_id               uuid PRIMARY KEY REFERENCES stores(id) ON DELETE CASCADE,
  stripe_customer_id     text NOT NULL UNIQUE,
  stripe_subscription_id text UNIQUE,
  status                 text NOT NULL DEFAULT 'none',
  cancel_at_period_end   boolean NOT NULL DEFAULT false,
  current_period_end     timestamptz,
  updated_at             timestamptz NOT NULL DEFAULT now()
);

-- Webhook deliveries already handled. Belongs to no store.
CREATE TABLE stripe_events (
  id          text PRIMARY KEY,
  type        text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now()
);
