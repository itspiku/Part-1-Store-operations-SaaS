"use server";

// Every action names its permission and runs through withStore, which checks
// the session, membership and role again. A page hiding a button is not a check.
import { redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/lib/form-state";
import { email, json, money, nothing, optionalText, refreshStore, runAction, text } from "@/server/action";
import { AppError } from "@/server/errors";
import { sendInvitation } from "@/server/mail";
import { createApiKey, revokeApiKey } from "@/server/services/api-keys";
import { openPortal, startCheckout } from "@/server/services/billing";
import { createCustomer, updateCustomer, updateCustomerNotes } from "@/server/services/customers";
import { changeOrderStatus, createOrder } from "@/server/services/orders";
import { approveRefund, rejectRefund, requestRefund, resumeRefund } from "@/server/services/refunds";
import { changeRole, inviteStaff, removeMember, revokeInvitation } from "@/server/services/staff";
import { updateStore } from "@/server/services/stores";
import { env } from "@/server/env";
import { getStoreRunner, requireUser, withStore } from "@/server/session";

const recordId = (value: string) => {
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success) throw new AppError("not_found", "Record not found.");
  return parsed.data;
};

// ---- orders ----

const customerFields = { name: text("Name", 120), email, phone: optionalText(40) };
const cents = z.number().int().min(0).max(99_999_999);

export async function createOrderAction(slug: string, _: FormState, formData: FormData): Promise<FormState> {
  const base = {
    items: json(
      z.array(z.object({
        name: z.string().trim().min(1, "Every item needs a name.").max(160),
        sku: z.string().trim().max(60).transform((value) => value || null),
        quantity: z.number("Enter a whole quantity.").int("Enter a whole quantity.").min(1, "Quantities start at 1.").max(10_000),
        unitCents: cents.nullable().refine((value) => value !== null, "Every item needs a price like 12.50.").transform((value) => value ?? 0),
      })).min(1, "Add at least one item.").max(50, "An order can have up to 50 items."),
    ),
    tax: money,
    shipping: money,
    markPaid: z.literal("on").optional(),
  };
  const schema = z.discriminatedUnion("customerMode", [
    z.object({ customerMode: z.literal("existing"), customerId: z.uuid("Choose a customer."), ...base }),
    z.object({ customerMode: z.literal("new"), ...customerFields, ...base }),
  ]);
  return runAction(formData, schema, async (input) => {
    const order = await withStore(slug, "order:write", (ctx) =>
      createOrder(ctx, {
        customer: input.customerMode === "existing"
          ? { id: input.customerId }
          : { name: input.name, email: input.email, phone: input.phone },
        items: input.items,
        taxCents: input.tax,
        shippingCents: input.shipping,
        markPaid: input.markPaid === "on",
      }));
    refreshStore(slug);
    redirect(`/s/${slug}/orders/${order.id}`);
  });
}

export async function changeOrderStatusAction(slug: string, id: string, _: FormState, formData: FormData): Promise<FormState> {
  return runAction(formData, z.object({ status: z.enum(["paid", "shipped", "delivered", "cancelled"]) }), async ({ status }) => {
    await withStore(slug, "order:write", (ctx) => changeOrderStatus(ctx, recordId(id), status));
    refreshStore(slug);
  });
}

// ---- customers ----

export async function createCustomerAction(slug: string, _: FormState, formData: FormData): Promise<FormState> {
  return runAction(formData, z.object(customerFields), async (input) => {
    const { id } = await withStore(slug, "customer:write", (ctx) => createCustomer(ctx, input));
    refreshStore(slug);
    redirect(`/s/${slug}/customers/${id}`);
  });
}

export async function updateCustomerAction(slug: string, id: string, _: FormState, formData: FormData): Promise<FormState> {
  return runAction(formData, z.object(customerFields), async (input) => {
    await withStore(slug, "customer:write", (ctx) => updateCustomer(ctx, recordId(id), input));
    refreshStore(slug);
    return { ok: "Customer saved." };
  });
}

export async function updateNotesAction(slug: string, id: string, _: FormState, formData: FormData): Promise<FormState> {
  const schema = z.object({ notes: z.string().trim().max(5000, "Keep notes under 5,000 characters.") });
  return runAction(formData, schema, async ({ notes }) => {
    await withStore(slug, "customer:note", (ctx) => updateCustomerNotes(ctx, recordId(id), notes));
    refreshStore(slug);
    return { ok: "Notes saved." };
  });
}

// ---- refunds ----

export async function requestRefundAction(slug: string, orderId: string, _: FormState, formData: FormData): Promise<FormState> {
  const schema = z.object({
    amount: money,
    reason: text("A reason", 1000),
    idempotencyKey: z.uuid(),
    items: json(z.array(z.object({ orderItemId: z.uuid(), quantity: z.number().int().min(1).max(10_000) })).max(50)),
  });
  return runAction(formData, schema, async ({ amount, ...input }) => {
    await withStore(slug, "refund:request", (ctx) => requestRefund(ctx, { ...input, orderId: recordId(orderId), amountCents: amount }));
    refreshStore(slug);
  });
}

const optionalNote = z.object({ note: optionalText(1000) });

export async function approveRefundAction(slug: string, id: string, _: FormState, formData: FormData): Promise<FormState> {
  return runAction(formData, optionalNote, async ({ note }) => {
    const status = await approveRefund(await getStoreRunner(slug), recordId(id), note);
    refreshStore(slug);
    if (status === "failed") return { error: "The payment provider declined this refund. The money is available to refund again." };
  });
}

export async function resumeRefundAction(slug: string, id: string, _: FormState, formData: FormData): Promise<FormState> {
  return runAction(formData, nothing, async () => {
    await resumeRefund(await getStoreRunner(slug), recordId(id));
    refreshStore(slug);
  });
}

export async function rejectRefundAction(slug: string, id: string, _: FormState, formData: FormData): Promise<FormState> {
  return runAction(formData, z.object({ note: text("A reason", 1000) }), async ({ note }) => {
    await withStore(slug, "refund:decide", (ctx) => rejectRefund(ctx, recordId(id), note));
    refreshStore(slug);
  });
}

// ---- staff ----

export async function inviteStaffAction(slug: string, _: FormState, formData: FormData): Promise<FormState & { link?: string }> {
  let link: string | undefined;
  const state = await runAction(formData, z.object({ email, role: z.enum(["manager", "support"]) }), async (input) => {
    const invitation = await withStore(slug, "staff:manage", async (ctx) => ({
      token: (await inviteStaff(ctx, input)).token,
      storeName: ctx.store.name,
      invitedByName: ctx.actor.name,
    }));
    link = `${env().APP_URL}/invite/${invitation.token}`;
    // After the invitation is saved, so a slow mail server holds no locks.
    const email = await sendInvitation({ to: input.email, role: input.role, link, ...invitation });
    refreshStore(slug);
    if (email === "sent") return { ok: `Invitation emailed to ${input.email}.` };
    if (email === "failed") return { error: "The invitation is ready, but the email couldn't be sent. Send the link below yourself." };
  });
  return { ...state, link };
}

export async function revokeInvitationAction(slug: string, id: string, _: FormState, formData: FormData): Promise<FormState> {
  return runAction(formData, nothing, async () => {
    await withStore(slug, "staff:manage", (ctx) => revokeInvitation(ctx, recordId(id)));
    refreshStore(slug);
  });
}

export async function changeRoleAction(slug: string, id: string, _: FormState, formData: FormData): Promise<FormState> {
  return runAction(formData, z.object({ role: z.enum(["owner", "manager", "support"]) }), async ({ role }) => {
    await withStore(slug, "staff:manage", (ctx) => changeRole(ctx, recordId(id), role));
    refreshStore(slug);
    return { ok: "Role saved." };
  });
}

export async function removeMemberAction(slug: string, id: string, _: FormState, formData: FormData): Promise<FormState> {
  return runAction(formData, nothing, async () => {
    await withStore(slug, "staff:manage", (ctx) => removeMember(ctx, recordId(id)));
    refreshStore(slug);
  });
}

// ---- API keys ----

export async function createApiKeyAction(slug: string, _: FormState, formData: FormData): Promise<FormState & { key?: string }> {
  let key: string | undefined;
  const schema = z.object({ name: text("A name", 60), canRecordRefunds: z.literal("on").optional().transform((value) => value === "on") });
  const state = await runAction(formData, schema, async (input) => {
    ({ key } = await withStore(slug, "api:manage", (ctx) => createApiKey(ctx, input)));
    refreshStore(slug);
  });
  return { ...state, key };
}

export async function revokeApiKeyAction(slug: string, id: string, _: FormState, formData: FormData): Promise<FormState> {
  return runAction(formData, nothing, async () => {
    await withStore(slug, "api:manage", (ctx) => revokeApiKey(ctx, recordId(id)));
    refreshStore(slug);
  });
}

// ---- store and billing ----

export async function updateStoreAction(slug: string, _: FormState, formData: FormData): Promise<FormState> {
  const schema = z.object({
    name: text("Store name", 80),
    supportEmail: z.union([z.literal("").transform(() => null), email]),
    refundWindowDays: z.coerce.number("Enter a number of days.").int("Enter whole days.").min(0, "Use 0 to 365 days.").max(365, "Use 0 to 365 days."),
  });
  return runAction(formData, schema, async (input) => {
    await withStore(slug, "store:manage", (ctx) => updateStore(ctx, input));
    refreshStore(slug);
    return { ok: "Settings saved." };
  });
}

export async function startCheckoutAction(slug: string, _: FormState, formData: FormData): Promise<FormState> {
  return runAction(formData, nothing, async () => {
    const user = await requireUser();
    redirect(await startCheckout(await getStoreRunner(slug), user.email));
  });
}

export async function openPortalAction(slug: string, _: FormState, formData: FormData): Promise<FormState> {
  return runAction(formData, nothing, async () => redirect(await openPortal(await getStoreRunner(slug))));
}
