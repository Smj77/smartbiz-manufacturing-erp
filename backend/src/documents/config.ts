import { Prisma } from "@prisma/client";
import { z } from "zod";
export const kinds = z.enum(["PO", "SO"]);
export type Kind = z.infer<typeof kinds>;
export const numbering = z
  .object({
    prefix: z
      .string()
      .trim()
      .regex(/^[A-Z0-9-]{1,10}$/),
    padding: z.number().int().min(3).max(10),
  })
  .strict();
export const branding = z
  .object({
    layout: z.enum(["Standard", "Compact"]),
    orientation: z.enum(["portrait", "landscape"]),
    color: z.string().regex(/^#[0-9a-f]{6}$/i),
    logo: z
      .string()
      .max(90000)
      .refine((s) => {
        if (!s) return true;
        if (!/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(s)) return false;
        const b = Buffer.from(s.split(",")[1], "base64");
        return (
          b.length > 32 &&
          b.subarray(0, 8).toString("hex") === "89504e470d0a1a0a" &&
          b.readUInt32BE(16) <= 1200 &&
          b.readUInt32BE(20) <= 1200
        );
      }, "Use a PNG up to 64 KB and 1200 pixels per side."),
    header: z.string().max(120),
    footer: z.string().max(100),
    payment: z.string().max(250),
    delivery: z.string().max(250),
    terms: z.string().max(3000),
    signature: z.string().max(100),
  })
  .strict();
export const config = z.object({ ...branding.shape, ...numbering.shape }).strict();
export type Config = z.infer<typeof config>;
export async function settings(tx: Prisma.TransactionClient, c: string, k: Kind) {
  const [row] = await tx.$queryRaw<
    { version: number; config: Config }[]
  >`SELECT version,config FROM document_templates WHERE company_id=${c}::uuid AND kind=${k}`;
  return row
    ? { version: row.version, config: config.parse(row.config) }
    : {
        version: 0,
        config: config.parse({
          layout: "Standard",
          orientation: "portrait",
          color: "#0c4775",
          logo: "",
          header: "",
          footer: "",
          payment: "",
          delivery: "",
          terms: "",
          signature: "Authorized signatory",
          prefix: k,
          padding: 5,
        }),
      };
}
export async function allocate(tx: Prisma.TransactionClient, c: string, k: Kind, date: string) {
  const { config: s } = await settings(tx, c, k);
  return allocateNumber(tx, c, k, date, s);
}
export async function allocateNumber(
  tx: Prisma.TransactionClient,
  c: string,
  k: string,
  date: string,
  s: { prefix: string; padding: number },
) {
  const start =
    (await tx.companySettings.findUnique({ where: { companyId: c } }))?.financialYearStartMonth ?? 4;
  const year = Number(date.slice(0, 4)) - (Number(date.slice(5, 7)) < start ? 1 : 0);
  const fy = String(year).slice(-2) + "-" + String(year + 1).slice(-2);
  for (;;) {
    const [r] = await tx.$queryRaw<{ last_value: bigint }[]>`
   INSERT INTO document_sequences(company_id,kind,fiscal_year,last_value) VALUES(${c}::uuid,${k},${year},1)
   ON CONFLICT(company_id,kind,fiscal_year) DO UPDATE SET last_value=document_sequences.last_value+1 RETURNING last_value`;
    const n = s.prefix + "/" + fy + "/" + String(r.last_value).padStart(s.padding, "0");
    const used =
      k === "PO"
        ? await tx.purchaseOrder.count({ where: { companyId: c, poNumber: n } })
        : k === "PPR"
          ? await tx.proposal.count({ where: { companyId: c, number: n } })
          : k === "PRJ"
            ? await tx.project.count({ where: { companyId: c, code: n } })
            : await tx.salesOrder.count({ where: { companyId: c, orderNumber: n } });
    if (!used) return n;
  }
}
