/**
 * Boundary for a future IRD / CBMS connection. Nothing in this system talks to IRD today.
 * To go live: obtain official credentials and the current IRD specification, implement TaxGateway, and export it in place of ManualTaxGateway.
 */
export interface TaxInvoicePayload { invoiceNo: string; dateAD: string; dateBS: string; fiscalYear: string; sellerPan: string; buyerPan?: string; buyerName: string; taxable: number; nonTaxable: number; vat: number; total: number }
export interface TaxGateway {
  status(): { provider: string; connected: boolean; message: string };
  submitInvoice(p: TaxInvoicePayload): Promise<{ accepted: boolean; reference?: string; message: string }>;
}
class ManualTaxGateway implements TaxGateway {
  status() { return { provider: 'manual', connected: false, message: 'Not connected to IRD or CBMS. Tax records are kept here and filed manually.' }; }
  async submitInvoice() { return { accepted: false, message: 'No tax gateway is configured. File this invoice manually.' }; }
}
export const taxGateway: TaxGateway = new ManualTaxGateway();
