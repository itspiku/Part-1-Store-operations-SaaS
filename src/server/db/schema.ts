// Typed view of the tables for queries. The SQL files in db/migrations are the
// source of truth: constraints, policies and grants are defined only there.
import {
  bigint,
  boolean,
  char,
  date,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgSchema,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import type { SupplierInvoiceDetails } from "../services/supplier-invoices";

const at = (name: string) => timestamp(name, { withTimezone: true });

// ---- auth schema (app_system only) ----

export const auth = pgSchema("auth");

export const user = auth.table("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const session = auth.table("session", {
  id: text("id").primaryKey(),
  userId: text("user_id").notNull(),
  token: text("token").notNull(),
  expiresAt: at("expires_at").notNull(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const account = auth.table("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id").notNull(),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: at("access_token_expires_at"),
  refreshTokenExpiresAt: at("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const verification = auth.table("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: at("expires_at").notNull(),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const rateLimit = auth.table("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

// ---- store data (row-level security applies) ----

export const memberRole = pgEnum("member_role", ["owner", "manager", "support"]);
export const orderStatus = pgEnum("order_status", [
  "pending",
  "paid",
  "shipped",
  "delivered",
  "cancelled",
]);
export const refundStatus = pgEnum("refund_status", [
  "requested",
  "processing",
  "succeeded",
  "rejected",
  "failed",
]);
export const actorType = pgEnum("actor_type", ["user", "system", "agent"]);

const id = () => uuid("id").primaryKey().defaultRandom();
const storeId = () => uuid("store_id").notNull();

export const stores = pgTable("stores", {
  id: id(),
  slug: text("slug").notNull(),
  name: text("name").notNull(),
  currency: char("currency", { length: 3 }).notNull().default("USD"),
  supportEmail: text("support_email"),
  refundWindowDays: integer("refund_window_days").notNull().default(30),
  nextOrderNumber: integer("next_order_number").notNull().default(1001),
  isDemo: boolean("is_demo").notNull().default(false),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const members = pgTable("members", {
  id: id(),
  storeId: storeId(),
  userId: text("user_id").notNull(),
  role: memberRole("role").notNull(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const invitations = pgTable("invitations", {
  id: id(),
  storeId: storeId(),
  email: text("email").notNull(),
  role: memberRole("role").notNull(),
  tokenHash: text("token_hash").notNull(),
  invitedBy: text("invited_by").notNull(),
  invitedByName: text("invited_by_name").notNull(),
  expiresAt: at("expires_at").notNull(),
  acceptedAt: at("accepted_at"),
  revokedAt: at("revoked_at"),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const customers = pgTable("customers", {
  id: id(),
  storeId: storeId(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone"),
  notes: text("notes").notNull().default(""),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const orders = pgTable("orders", {
  id: id(),
  storeId: storeId(),
  number: integer("number").notNull(),
  customerId: uuid("customer_id").notNull(),
  status: orderStatus("status").notNull().default("pending"),
  currency: char("currency", { length: 3 }).notNull(),
  subtotalCents: integer("subtotal_cents").notNull(),
  taxCents: integer("tax_cents").notNull(),
  shippingCents: integer("shipping_cents").notNull(),
  totalCents: integer("total_cents").notNull(),
  paidCents: integer("paid_cents").notNull().default(0),
  refundCommittedCents: integer("refund_committed_cents").notNull().default(0),
  refundedCents: integer("refunded_cents").notNull().default(0),
  placedAt: at("placed_at").notNull().defaultNow(),
  paidAt: at("paid_at"),
  shippedAt: at("shipped_at"),
  deliveredAt: at("delivered_at"),
  cancelledAt: at("cancelled_at"),
});

export const orderItems = pgTable("order_items", {
  id: id(),
  storeId: storeId(),
  orderId: uuid("order_id").notNull(),
  position: integer("position").notNull(),
  name: text("name").notNull(),
  sku: text("sku"),
  quantity: integer("quantity").notNull(),
  unitCents: integer("unit_cents").notNull(),
});

export const refunds = pgTable("refunds", {
  id: id(),
  storeId: storeId(),
  orderId: uuid("order_id").notNull(),
  amountCents: integer("amount_cents").notNull(),
  shippingCents: integer("shipping_cents").notNull().default(0),
  status: refundStatus("status").notNull().default("requested"),
  reason: text("reason").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  requestedBy: text("requested_by").notNull(),
  requestedByName: text("requested_by_name").notNull(),
  requestedByType: actorType("requested_by_type").notNull().default("user"),
  decidedBy: text("decided_by"),
  decidedByName: text("decided_by_name"),
  decidedAt: at("decided_at"),
  decisionNote: text("decision_note"),
  providerRef: text("provider_ref"),
  failureReason: text("failure_reason"),
  completedAt: at("completed_at"),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const refundItems = pgTable("refund_items", {
  id: id(),
  storeId: storeId(),
  refundId: uuid("refund_id").notNull(),
  orderId: uuid("order_id").notNull(),
  orderItemId: uuid("order_item_id").notNull(),
  quantity: integer("quantity").notNull(),
});

export const apiKeys = pgTable("api_keys", {
  id: id(),
  storeId: storeId(),
  name: text("name").notNull(),
  keyHash: text("key_hash").notNull(),
  keyHint: text("key_hint").notNull(),
  canRecordRefunds: boolean("can_record_refunds").notNull().default(false),
  createdBy: text("created_by").notNull(),
  createdByName: text("created_by_name").notNull(),
  lastUsedAt: at("last_used_at"),
  revokedAt: at("revoked_at"),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const supplierInvoices = pgTable("supplier_invoices", {
  storeId: storeId(),
  id: uuid("id").notNull(),
  type: text("type", { enum: ["invoice", "credit_note"] }).notNull(),
  supplierName: text("supplier_name").notNull(),
  supplierTaxId: text("supplier_tax_id"),
  number: text("number").notNull(),
  issued: date("issued").notNull(),
  due: date("due"),
  currency: char("currency", { length: 3 }).notNull(),
  total: numeric("total").notNull(),
  details: jsonb("details").$type<SupplierInvoiceDetails>().notNull(),
  approvedBy: text("approved_by").notNull(),
  approvedAt: at("approved_at").notNull(),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const auditLog = pgTable("audit_log", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  storeId: storeId(),
  actorType: actorType("actor_type").notNull(),
  actorId: text("actor_id"),
  actorName: text("actor_name").notNull(),
  action: text("action").notNull(),
  entityType: text("entity_type").notNull(),
  entityId: text("entity_id").notNull(),
  entityLabel: text("entity_label").notNull(),
  before: jsonb("before").$type<Record<string, unknown>>(),
  after: jsonb("after").$type<Record<string, unknown>>(),
  createdAt: at("created_at").notNull().defaultNow(),
});

export const subscriptions = pgTable("subscriptions", {
  storeId: uuid("store_id").primaryKey(),
  stripeCustomerId: text("stripe_customer_id").notNull(),
  stripeSubscriptionId: text("stripe_subscription_id"),
  status: text("status").notNull().default("none"),
  cancelAtPeriodEnd: boolean("cancel_at_period_end").notNull().default(false),
  currentPeriodEnd: at("current_period_end"),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const stripeEvents = pgTable("stripe_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  receivedAt: at("received_at").notNull().defaultNow(),
});
