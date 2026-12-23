-- How much of a refund is for shipping, so shipping can't be refunded twice.
ALTER TABLE refunds
  ADD COLUMN shipping_cents integer NOT NULL DEFAULT 0,
  ADD CHECK (shipping_cents BETWEEN 0 AND amount_cents);
