export const money = (n, currency = "USD") =>
  new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    currencyDisplay: currency === "USD" ? "symbol" : "code",
    minimumFractionDigits: n % 100 ? 2 : 0,
  }).format(n / 100);
export const date = (s) =>
  new Date(s).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

export function invoiceStatus(invoice) {
  if (invoice.refundable) return "Refund due";
  if (!invoice.balance) return invoice.credits ? "Credited" : "Paid";
  if (invoice.days_late > 0) return "Overdue";
  return invoice.paid > invoice.refunded ? "Partial" : "Open";
}
