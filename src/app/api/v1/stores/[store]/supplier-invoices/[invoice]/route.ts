import { apiRoute, pathId } from "@/server/api";
import { receiveSupplierInvoice, supplierInvoiceBody } from "@/server/services/supplier-invoices";

export async function PUT(request: Request, { params }: RouteContext<"/api/v1/stores/[store]/supplier-invoices/[invoice]">) {
  const { store, invoice } = await params;
  return apiRoute(request, { storeId: store, invoiceReader: true, body: supplierInvoiceBody }, (ctx, body) =>
    receiveSupplierInvoice(ctx, pathId(invoice, "Supplier invoice"), body));
}
