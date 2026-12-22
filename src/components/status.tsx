import { Badge, type Tone } from "./ui";

const orderTones: Record<string, [string, Tone]> = {
  pending: ["Awaiting payment", "warn"],
  paid: ["Paid, to ship", "info"],
  shipped: ["Shipped", "info"],
  delivered: ["Delivered", "good"],
  cancelled: ["Cancelled", "neutral"],
};
const refundTones: Record<string, [string, Tone]> = {
  requested: ["Needs approval", "warn"],
  processing: ["Processing", "info"],
  succeeded: ["Refunded", "good"],
  rejected: ["Rejected", "neutral"],
  failed: ["Failed", "bad"],
};

export const orderStatusLabel = (status: string) => orderTones[status]?.[0] ?? status;
export const refundStatusLabel = (status: string) => refundTones[status]?.[0] ?? status;

export const OrderStatus = ({ status }: { status: string }) => <Badge tone={orderTones[status]?.[1]}>{orderStatusLabel(status)}</Badge>;
export const RefundStatus = ({ status }: { status: string }) => <Badge tone={refundTones[status]?.[1]}>{refundStatusLabel(status)}</Badge>;
