import { Prisma } from "@prisma/client";
import { z } from "zod";
import { numbering } from "../documents/config";
export class Problem extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export function check(condition: unknown, message: string, status = 400): asserts condition {
  if (!condition) throw new Problem(message, status);
}
const D = Prisma.Decimal;
const text = z.string().trim().max(2500).default("");
const short = z.string().trim().max(120).default("");
const id = z.string().uuid().or(z.literal("")).default("");
const money = z
  .string()
  .regex(/^\d{1,14}(\.\d{1,2})?$|^$/, "Enter a positive amount or zero with up to two decimals.")
  .default("");
const date = z.string().date().or(z.literal("")).default("");
export const proposal = z
  .object({
    name: short,
    type: short,
    department: short,
    priority: short,
    manager: id,
    sponsor: id,
    customer: id,
    location: short,
    billing: short,
    date,
    start: date,
    end: date,
    overview: text,
    problem: text,
    justification: text,
    benefits: text,
    technical: text,
    commercial: text,
    operational: text,
    assumptions: text,
    constraints: text,
    dependencies: text,
    objectives: text,
    scope: text,
    exclusions: text,
    deliverables: text,
    acceptance: text,
    funding: short,
    lines: z
      .array(
        z.object({
          category: short,
          description: short,
          quantity: z.string().regex(/^\d{1,9}(\.\d{1,3})?$|^$/),
          unit: short,
          rate: money,
        }),
      )
      .max(200)
      .default([]),
    revenue: money,
    operating: money,
    savings: money,
    discount: money,
    financialNotes: text,
    flows: z
      .array(z.string().regex(/^-?\d{1,14}(\.\d{1,2})?$|^$/))
      .max(60)
      .default([]),
    phases: text,
    milestones: text,
    resources: text,
    risks: text,
    impact: text,
    mitigation: text,
  })
  .strict();
export type Data = z.infer<typeof proposal>;
const list = z
  .array(z.string().trim().min(1).max(80))
  .min(1)
  .max(100)
  .refine((a) => new Set(a).size === a.length, "Remove duplicates.");
export const configuration = z.object({
 budgetControl:z.enum(["None","Warn","Block","Approval"]).default("Warn"),
 warningPercent:z.number().min(1).max(100).default(90),
  types: list,
  departments: list,
  priorities: list,
  categories: list,
  proposal: numbering,
  project: numbering,
  discount: money,
  footer: short,
  header: short,
  rules: z
    .array(
      z.object({
        type: short,
        department: short,
        min: money,
        max: money,
        separate: z.boolean(),
        roles: z.array(z.string().uuid()).min(1).max(12),
      }),
    )
    .max(60),
});
export type Config = z.infer<typeof configuration>;
export const defaults: Config = configuration.parse({
  types: [
    "CAPEX",
    "Customer Project",
    "Internal Project",
    "Research and Development",
    "Maintenance",
    "Infrastructure",
    "Cost Reduction",
    "General",
  ],
  departments: ["Operations", "Finance", "Engineering", "Sales", "Production"],
  priorities: ["Normal", "High", "Urgent", "Low"],
  categories: [
    "Raw Materials",
    "Equipment",
    "Machinery",
    "Direct Labour",
    "Subcontracting",
    "Services",
    "Transportation",
    "Installation",
    "Travel",
    "Utilities",
    "Overheads",
    "Contingency",
    "Other Expenses",
  ],
  proposal: { prefix: "PPR", padding: 5 },
  project: { prefix: "PRJ", padding: 5 },
  rules: [],
  footer: "Confidential",
});
export function analyze(d: Data) {
  const items = d.lines.map((l) => ({ ...l, amount: new D(l.quantity || 0).mul(l.rate || 0).toFixed(2) }));
  const cost = items.reduce((v, l) => v.plus(l.amount), new D(0));
  check(cost.lt("1e18"), "Investment exceeds the supported amount.");
  const net =
    d.revenue || d.operating || d.savings
      ? new D(d.revenue || 0).add(d.savings || 0).minus(d.operating || 0)
      : null;
  const flows = d.flows.map((f) => new D(f || 0));
  const npv = (r: Prisma.Decimal) =>
    flows.reduce((s, f, i) => s.add(f.div(r.plus(1).pow(i + 1))), cost.neg());
  let irr = "N/A",
    payback = "N/A";
  if (cost.gt(0) && flows.length && d.flows.every(Boolean)) {
    let cumulative = cost.neg();
    for (const [i, f] of flows.entries()) {
      if (cumulative.add(f).gte(0)) {
        payback = new D(i).add(cumulative.neg().div(f)).toFixed(2);
        break;
      }
      cumulative = cumulative.add(f);
    }
    if (flows.some((f) => f.lt(0))) irr = "Non-conventional flows - review required";
    else if (flows.some((f) => f.gt(0))) {
      let lo = new D("-0.999999"),
        hi = new D(1);
      while (npv(hi).gt(0) && hi.lt("1e15")) hi = hi.mul(2);
      if (npv(lo).gte(0) && npv(hi).lte(0)) {
        for (let i = 0; i < 95; i++) {
          const mid = lo.add(hi).div(2);
          if (npv(mid).gt(0)) lo = mid;
          else hi = mid;
        }
        irr = hi.mul(100).toFixed(2) + "%";
      }
    }
  } else if (!flows.length && net?.gt(0) && cost.gt(0)) payback = cost.div(net).toFixed(2);
  return {
    items,
    total: cost.toFixed(2),
    net: net?.toFixed(2) ?? "N/A",
    roi: net && cost.gt(0) ? net.div(cost).mul(100).toFixed(2) + "%" : "N/A",
    payback,
    irr,
    npv:
      flows.length && d.flows.every(Boolean) && d.discount !== ""
        ? npv(new D(d.discount).div(100)).toFixed(2)
        : "N/A",
    duration: d.start && d.end ? (Date.parse(d.end) - Date.parse(d.start)) / 86400000 + 1 : null,
  };
}
export function routeFor(d: Data, c: Config) {
  for (const key of [
    "name",
    "type",
    "date",
    "department",
    "manager",
    "sponsor",
    "priority",
    "overview",
    "justification",
    "scope",
    "objectives",
    "deliverables",
    "technical",
    "commercial",
    "start",
    "end",
  ] as const)
    check(d[key], "Required before submission: " + key);
  check(d.end >= d.start, "End date must follow the start date.");
  check(
    c.types.includes(d.type) && c.departments.includes(d.department) && c.priorities.includes(d.priority),
    "Update project classifications.",
  );
  check(
    d.lines.length &&
      d.lines.every((l) => c.categories.includes(l.category) && Number(l.quantity) > 0 && l.rate !== ""),
    "Enter a valid budget line. Use zero rate for a zero-cost project.",
  );
  check(
    !d.flows.length || (d.flows.every(Boolean) && !!d.discount),
    "Enter each annual cash flow and discount rate.",
  );
  const total = new D(analyze(d).total);
  const rule = c.rules.find(
    (r) =>
      (!r.type || r.type === d.type) &&
      (!r.department || r.department === d.department) &&
      total.gte(r.min || 0) &&
      (!r.max || total.lte(r.max)),
  );
  check(rule, "No matching approval route. Ask a project administrator to configure one.");
  return rule;
}
