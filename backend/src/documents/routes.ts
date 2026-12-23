import { Router, Request, Response } from "express";
import { PrismaClient, Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { z } from "zod";
import { branding, numbering, settings, kinds } from "./config";
import { html, pdf } from "./render";
import { model } from "./data";

const changes = z
  .object({
    version: z.number().int().nonnegative(),
    branding: branding.optional(),
    numbering: numbering.optional(),
  })
  .strict();
const action = z.enum(["preview", "generate", "download", "print"]);
const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");
type Archive = { id: string; html: string; pdf: Buffer; checksum: string };
class Conflict extends Error {}
export function documents(db: PrismaClient) {
  const routes = Router();
  function handle(fn: (req: Request, res: Response) => Promise<unknown>) {
    return (req: Request, res: Response) => {
      res.set("Cache-Control", "private, no-store");
      if (req.method !== "GET" && !req.is("application/json")) {
        res.status(415).json({ error: "JSON required." });
        return;
      }
      fn(req, res).catch((e) => {
        if (e instanceof z.ZodError)
          return res.status(400).json({ error: e.issues[0].path.join(".") + " " + e.issues[0].message });
        if (e instanceof Conflict)
          return res.status(409).json({ error: "Data changed. Reload and try again." });
        console.error("Document service:", e.code || e.name);
        res.status(503).json({ error: "Document unavailable. Check the renderer and database, then retry." });
      });
    };
  }
  const denied = (res: Response) => res.status(403).json({ error: "Document permission required." });
  routes
    .route("/settings/:kind")
    .get(
      handle(async (req, res) => {
        const { companyId: c, permissions: p } = req.smartbizAuth!;
        const template = p.has("DocumentTemplates:manage"),
          sequence = p.has("DocumentSequences:manage");
        if (!p.has("Settings:view") || !(template || sequence)) return denied(res);
        const k = kinds.parse(req.params.kind);
        if(!req.smartbizAuth!.enabledModules.includes(k==="PO"?"procurement":"sales"))return denied(res);
        const company = await db.company.findUniqueOrThrow({
          where: { id: c },
          select: {
            name: true,
            legalName: true,
            address: true,
            settings: { select: { financialYearStartMonth: true } },
          },
        });
        res.json({ ...(await settings(db, c, k)), company, template, sequence });
      }),
    )
    .put(
      handle(async (req, res) => {
        const { companyId: c, userId, permissions: p } = req.smartbizAuth!;
        const k = kinds.parse(req.params.kind);
        if(!req.smartbizAuth!.enabledModules.includes(k==="PO"?"procurement":"sales"))return denied(res);
        const input = changes.parse(req.body);
        if (
          !p.has("Settings:view") ||
          (!input.branding && !input.numbering) ||
          (input.branding && !p.has("DocumentTemplates:manage")) ||
          (input.numbering && !p.has("DocumentSequences:manage"))
        )
          return denied(res);
        await db.$transaction(async (tx) => {
          const old = await settings(tx, c, k);
          if (old.version !== input.version) throw new Conflict();
          const value = JSON.stringify({ ...old.config, ...input.branding, ...input.numbering });
          const count =
            await tx.$executeRaw`INSERT INTO document_templates(company_id,kind,config) VALUES(${c}::uuid,${k},${value}::jsonb)
    ON CONFLICT(company_id,kind) DO UPDATE SET config=EXCLUDED.config,version=document_templates.version+1
    WHERE document_templates.version=${input.version}::integer`;
          if (!count) throw new Conflict();
          await tx.auditLog.create({
            data: {
              companyId: c,
              actorUserId: userId,
              entityType: "DocumentTemplate",
              action: "documents.settings",
              details: {
                kind: k,
                version: old.version + 1,
                prefix: input.numbering?.prefix,
                padding: input.numbering?.padding,
              },
            },
          });
        });
        res.json({ version: input.version + 1 });
      }),
    );
  routes.post(
    "/:kind/:id/:action",
    handle(async (req, res) => {
      const { companyId: c, userId, permissions: p } = req.smartbizAuth!;
      const k = kinds.parse(req.params.kind),
        id = z.string().uuid().parse(req.params.id),
        a = action.parse(req.params.action);
      if (
        !p.has((k === "PO" ? "Purchase" : "Sales") + ":view") ||
        !p.has("Documents:view") ||
        (a !== "preview" && !p.has("Documents:" + a))
      )
        return denied(res);
      const sample = a === "preview" && req.body?.branding !== undefined;
      if (sample && !p.has("DocumentTemplates:manage")) return denied(res);
      const { m, version } = await db.$transaction(
        async (tx) => {
          const { config, version } = await settings(tx, c, k);
          return {
            m: await model(
              tx,
              c,
              k,
              id,
              sample ? { ...config, ...branding.parse(req.body.branding) } : config,
            ),
            version,
          };
        },
        { isolationLevel: "RepeatableRead" },
      );
      if (!m) return res.status(404).json({ error: "Order not found." });
      const draft = m.status === "DRAFT",
        cancelled = m.status === "CANCELLED";
      const snapshot = JSON.stringify(m);
      const find = async (tx: Prisma.TransactionClient) => {
        const [row] = await tx.$queryRaw<Archive[]>`SELECT id,html,pdf,checksum FROM generated_documents
    WHERE company_id=${c}::uuid AND kind=${k} AND source_id=${id}::uuid AND
    (CASE WHEN ${draft} THEN status='DRAFT' AND snapshot=${snapshot}::jsonb
      WHEN ${cancelled} THEN status='CANCELLED' ELSE status NOT IN ('DRAFT','CANCELLED') END)
    ORDER BY generated_at DESC LIMIT 1`;
        return row;
      };
      const log = (tx: Prisma.TransactionClient, archive?: string) =>
        tx.auditLog.create({
          data: {
            companyId: c,
            actorUserId: userId,
            entityType: "OrderDocument",
            entityId: id,
            action: "documents." + a,
            details: { kind: k, archive, status: m.status },
          },
        });
      let saved = sample ? undefined : await find(db);
      if (a === "preview") {
        await log(db, saved?.id);
        return res.json({
          html: saved?.html ?? html(sample ? { ...m, watermark: "PREVIEW" } : m),
          generated: !!saved,
          status: m.status,
          number: m.number,
        });
      }
      if (!saved && a === "generate") {
        const source = html(m),
          bytes = await pdf(source, m);
        saved = await db.$transaction(async (tx) => {
          if (k === "PO")
            await tx.$queryRaw`SELECT id FROM purchase_orders WHERE company_id=${c}::uuid AND id=${id}::uuid FOR UPDATE`;
          else
            await tx.$queryRaw`SELECT id FROM sales_orders WHERE company_id=${c}::uuid AND id=${id}::uuid FOR UPDATE`;
          const current = await settings(tx, c, k);
          if (
            current.version !== version ||
            JSON.stringify(await model(tx, c, k, id, current.config)) !== snapshot
          )
            throw new Conflict();
          const previous = await find(tx);
          if (previous) {
            await log(tx, previous.id);
            return previous;
          }
          const [created] = await tx.$queryRaw<Archive[]>`INSERT INTO generated_documents
     (company_id,kind,source_id,number,status,template_version,snapshot,html,pdf,checksum,generated_by)
     VALUES(${c}::uuid,${k},${id}::uuid,${m.number},${m.status},${version},${snapshot}::jsonb,${source},${bytes},${digest(bytes)},${userId}::uuid)
     RETURNING id,html,pdf,checksum`;
          await log(tx, created.id);
          return created;
        });
      } else if (saved) await log(db, saved.id);
      if (!saved) return res.status(409).json({ error: "Generate the saved order PDF first." });
      if (a === "generate") return res.json({ generated: true, id: saved.id });
      const bytes = Buffer.from(saved.pdf);
      if (digest(bytes) !== saved.checksum) throw Error("Invalid PDF checksum");
      res.set(
        "Content-Disposition",
        (a === "print" ? "inline" : "attachment") + '; filename="' + k + "-" + id + '.pdf"',
      );
      res.type("application/pdf").send(bytes);
    }),
  );
  return routes;
}
