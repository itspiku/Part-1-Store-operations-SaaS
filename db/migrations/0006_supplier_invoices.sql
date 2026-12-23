-- Invoices from suppliers, read and approved in the invoice reader (Part 4).
-- They arrive finished, so the app can add and read them but never change them.
CREATE TABLE supplier_invoices (
  store_id        uuid NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  -- The reader's own id, so receiving the same invoice twice adds it once.
  id              uuid NOT NULL,
  type            text NOT NULL CHECK (type IN ('invoice', 'credit_note')),
  supplier_name   text NOT NULL,
  supplier_tax_id text,
  number          text NOT NULL,
  issued          date NOT NULL,
  due             date,
  currency        char(3) NOT NULL,
  -- Suppliers bill in any currency, and not all have two decimals, so this isn't in cents.
  total           numeric NOT NULL,
  -- Subtotal, tax, lines and the rest, as approved. Amounts are text.
  details         jsonb NOT NULL,
  approved_by     text NOT NULL,
  approved_at     timestamptz NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, id)
);
CREATE INDEX supplier_invoices_issued_idx ON supplier_invoices (store_id, issued DESC, id);

ALTER TABLE supplier_invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE supplier_invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON supplier_invoices TO app_tenant
  USING (store_id = (SELECT app.current_store()))
  WITH CHECK (store_id = (SELECT app.current_store()));
GRANT SELECT, INSERT ON supplier_invoices TO app_tenant;
