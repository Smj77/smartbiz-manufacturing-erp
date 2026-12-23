import { Prisma } from "@prisma/client";
import { Config, Kind } from "./config";
const D = Prisma.Decimal;
type Value = Prisma.Decimal.Value;
export function amounts(q: Value, r: Value, t: Value, d: Value = 0) {
  const gross = new D(q).toDecimalPlaces(3).mul(new D(r).toDecimalPlaces(4)).toDecimalPlaces(2);
  const discount = gross.mul(new D(d).toDecimalPlaces(3)).div(100).toDecimalPlaces(2);
  const taxable = gross.minus(discount);
  const tax = taxable.mul(new D(t).toDecimalPlaces(3)).div(100).toDecimalPlaces(2);
  return { gross, discount, taxable, tax, total: taxable.plus(tax) };
}
const small =
  "Zero One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen".split(
    " ",
  );
function words(n: bigint): string {
  if (n < 20n) return small[Number(n)];
  if (n < 100n)
    return (
      "  Twenty Thirty Forty Fifty Sixty Seventy Eighty Ninety".split(" ")[Number(n / 10n)] +
      (n % 10n ? " " + words(n % 10n) : "")
    );
  for (const [unit, name] of [
    [10000000n, "Crore"],
    [100000n, "Lakh"],
    [1000n, "Thousand"],
    [100n, "Hundred"],
  ] as const)
    if (n >= unit) return words(n / unit) + " " + name + (n % unit ? " " + words(n % unit) : "");
  throw Error("Invalid amount");
}
export function inWords(total: Prisma.Decimal, currency: string) {
  const [major, minor] = total.toFixed(2).split(".");
  return (
    (currency === "INR" ? "Rupees" : currency) +
    " " +
    words(BigInt(major)) +
    (Number(minor) ? " and " + (currency === "INR" ? words(BigInt(minor)) + " Paise" : minor + "/100") : "") +
    " Only"
  );
}
const join = (...v: (string | null | undefined)[]) => v.filter(Boolean).join(" · ");
const date = (d?: Date | null) => d?.toISOString().slice(0, 10).split("-").reverse().join("/");
export async function model(
  tx: Prisma.TransactionClient,
  companyId: string,
  kind: Kind,
  id: string,
  s: Config,
) {
  const company = await tx.company.findUniqueOrThrow({
    where: { id: companyId },
    include: { settings: true },
  });
  const lines = { include: { item: { include: { unit: true } } }, orderBy: { id: "asc" as const } };
  const where = { companyId, id };
  const po =
    kind === "PO"
      ? await tx.purchaseOrder.findFirst({ where, include: { supplier: true, supplierSite: true, lines } })
      : null;
  const so =
    kind === "SO" ? await tx.salesOrder.findFirst({ where, include: { customer: true, lines } }) : null;
  const order = po ?? so,
    party = po?.supplier ?? so?.customer,
    site = po?.supplierSite;
  if (
    !order ||
    !party ||
    party.companyId !== companyId ||
    (site && (site.companyId !== companyId || site.supplierId !== party.id))
  )
    return null;
  const currency = po?.currencyCode || company.currencyCode || "INR";
  const money = (n: Prisma.Decimal, places = 2) => {
    const [a, b] = n.toFixed(places).split(".");
    return BigInt(a).toLocaleString("en-IN") + "." + b;
  };
  let gross = new D(0),
    discount = new D(0),
    tax = new D(0),
    total = new D(0);
  const items = order.lines.map((l, i) => {
    if (l.item.companyId !== companyId || l.item.unit.companyId !== companyId) throw Error("Invalid item");
    const a = amounts(l.quantity, l.rate, l.taxPercent, "discountPercent" in l ? l.discountPercent : 0);
    // Preserve actual totals on orders saved under earlier rounding rules.
    gross = gross.plus(a.gross);
    discount = discount.plus(a.discount);
    tax = tax.plus(a.tax);
    total = total.plus(l.lineTotal);
    return {
      index: i + 1,
      code: l.item.itemCode,
      name: l.item.name,
      unit: l.item.unit.code,
      qty: l.quantity.toString(),
      price: money(l.rate, l.rate.decimalPlaces() > 2 ? 4 : 2),
      discount: money(a.discount),
      taxable: money(a.taxable),
      percent: l.taxPercent.toString(),
      tax: money(a.tax),
      total: money(l.lineTotal),
    };
  });
  const adjustment = total.minus(gross.minus(discount).plus(tax));
  return {
    kind,
    title: po ? "Purchase Order" : "Sales Order",
    number: po?.poNumber ?? so?.orderNumber,
    status: order.status,
    date: date(order.orderDate),
    watermark: ["DRAFT", "CANCELLED"].includes(order.status) ? order.status : "",
    company: company.legalName || company.name,
    address: company.address,
    contact: join(company.email, company.phone),
    registration: join(
      company.gstin && "GSTIN " + company.gstin,
      company.settings?.pan && "PAN " + company.settings.pan,
    ),
    partyLabel: po ? "Supplier" : "Customer",
    party: party.name,
    partyAddress: site
      ? join(site.siteName, site.address, site.city, site.state, site.postalCode)
      : party.address,
    partyContact: join(
      site?.contactPerson || party.contactPerson,
      site?.phone || party.phone,
      site?.email || party.email,
    ),
    gstin: site?.gstin || party.gstin,
    bill:
      po &&
      join(
        po.billToName,
        po.billToAddress,
        po.billToCity,
        po.billToState,
        po.billToPostalCode,
        po.billToCountry,
        po.billToGstin,
        po.billToEmail,
      ),
    ship:
      po &&
      join(
        po.shipToName,
        po.shipToAddress,
        po.shipToCity,
        po.shipToState,
        po.shipToPostalCode,
        po.shipToCountry,
        po.shipToContact,
        po.shipToPhone,
      ),
    reference: po?.vendorReference,
    buyer: po?.buyerName,
    expected: date(po?.expectedDate),
    shipping: po?.shippingMethod,
    payment: po?.paymentTerms || s.payment,
    delivery: po?.deliveryTerms || s.delivery,
    notes: order.notes,
    items,
    currency,
    gross: money(gross),
    discount: money(discount),
    taxable: money(gross.minus(discount)),
    tax: money(tax),
    adjustment: adjustment.isZero() ? null : money(adjustment),
    total: money(total),
    words: inWords(total, currency),
    s,
  };
}
export type Model = NonNullable<Awaited<ReturnType<typeof model>>>;
