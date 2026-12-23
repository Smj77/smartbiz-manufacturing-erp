import { Prisma } from "@prisma/client";
import { z } from "zod";
import { check } from "./business";
export type Tx = Prisma.TransactionClient;
export type Scope = { companyId: string; projectId: string };
export const iso = (date: Date) => date.toISOString().slice(0, 10);
export const today = () => iso(new Date());
const id = z.string().uuid(),
  optional = id.or(z.literal("")).default(""),
  date = z.string().date(),
  text = z.string().trim().max(1500).default(""),
  name = z.string().trim().min(1).max(160);
const amount = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, "Use a positive number with at most two decimals or zero.");
export const task = z.object({
  id: optional,
  name,
  parentId: optional,
  assignee: optional,
  start: date,
  end: date,
  weight: z.coerce.number().min(0.001).max(999999).multipleOf(0.001).default(1),
  predecessors: z.array(id).max(200).default([]),
  kind: z.enum(["Phase", "Task", "Work package", "Deliverable"]).default("Task"),
  description: text,
  department: text,
  priority: text,
  hours: amount.default("0"),
  estimate: amount.optional(),
});
export const progress = z.object({
  id,
  status: z.enum(["Not Started", "In Progress", "On Hold", "Blocked", "Completed", "Cancelled"]),
  progress: z.coerce.number().min(0).max(100),
  actualStart: date.or(z.literal("")).default(""),
  actualEnd: date.or(z.literal("")).default(""),
  comment: text,
});
export const milestone = z.object({
  id: optional,
  name,
  taskId: optional,
  owner: id,
  target: date,
  description: text,
  criteria: name,
  deliverables: text,
  approval: z.boolean().default(true),
});
export const signoff = z.object({ id, evidence: text, actual: date.optional() });
export const reason = name.max(500);
export const budget = z.object({
  kind: z.enum(["Budget", "Transfer"]),
  lines: z
    .array(
      z.object({
        taskId: optional,
        category: name,
        description: text,
        item: text,
        unit: text,
        period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
        quantity: z.string().regex(/^\d{1,9}(\.\d{1,3})?$/),
        rate: amount,
      }),
    )
    .min(1)
    .max(300),
});
export type Details = {
  kind: string;
  description: string;
  department: string;
  priority: string;
  hours: string;
  estimate?: string;
  actualStart?: string;
  actualEnd?: string;
  comment?: string;
};
export async function schedule(tx: Tx, where: Scope, finance: boolean) {
  const [rows, links, targets] = await Promise.all([
    tx.projectTask.findMany({ where, orderBy: [{ createdAt: "asc" }, { code: "asc" }] }),
    tx.taskLink.findMany({ where, orderBy: { predecessor: "asc" } }),
    tx.projectMilestone.findMany({ where, orderBy: [{ target: "asc" }, { code: "asc" }] }),
  ]);
  const tasks = rows.map((r) => {
    const details = { ...(r.details as Details) };
    if (!finance) delete details.estimate;
    return {
      ...details,
      id: r.id,
      code: r.code,
      name: r.name,
      parentId: r.parentId || "",
      assignee: r.assignee || "",
      weight: Number(r.weight),
      progress: Number(r.progress),
      status: r.status,
      start: iso(r.start),
      end: iso(r.end),
      predecessors: links.filter((l) => l.successor === r.id).map((l) => l.predecessor),
      depth: 0,
      parent: false,
      overdue: false,
    };
  });
  type T = (typeof tasks)[number];
  const map = new Map(tasks.map((t) => [t.id, t]));
  const children = new Map<string, T[]>();
  for (const t of tasks) {
    const group = children.get(t.parentId) ?? [];
    group.push(t);
    children.set(t.parentId, group);
  }
  const ordered: T[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  function validate(t: T) {
    if (visited.has(t.id)) return;
    check(!visiting.has(t.id), "Circular task dependency.");
    visiting.add(t.id);
    for (const id of t.predecessors) {
      const pred = map.get(id);
      check(pred, "Unknown predecessor.");
      validate(pred);
      check(!children.has(id) && !children.has(t.id), "Finish-to-start links must connect leaf tasks.");
      check(pred.end < t.start, "A successor must start after its predecessor finishes.");
      if (t.actualStart && t.status !== "Cancelled")
        check(
          pred.status === "Completed" && pred.actualEnd && pred.actualEnd < t.actualStart,
          "Complete all predecessors before the actual start.",
        );
    }
    visiting.delete(t.id);
    visited.add(t.id);
  }
  function walk(parent: string, depth: number) {
    check(depth <= 24, "WBS exceeds 24 levels.");
    const group = children.get(parent) ?? [];
    let weight = 0,
      value = 0;
    for (const t of group) {
      validate(t);
      ordered.push(t);
      t.depth = depth;
      const list = children.get(t.id);
      if (list) {
        check(
          list.every((s) => s.start >= t.start && s.end <= t.end),
          "Child dates must fit inside parent dates.",
        );
        t.parent = true;
        t.progress = walk(t.id, depth + 1);
        const live = list.filter((s) => s.status !== "Cancelled");
        t.status = !live.length
          ? "Cancelled"
          : live.every((s) => s.status === "Completed")
            ? "Completed"
            : live.every((s) => s.status === "Not Started")
              ? "Not Started"
              : "In Progress";
        t.actualStart = live
          .map((s) => s.actualStart)
          .filter(Boolean)
          .sort()[0];
        t.actualEnd =
          t.status === "Completed"
            ? live
                .map((s) => s.actualEnd)
                .sort()
                .pop()
            : "";
      }
      if (t.status !== "Cancelled") {
        weight += t.weight;
        value += t.weight * t.progress;
      }
      t.overdue = t.end < today() && !["Completed", "Cancelled"].includes(t.status);
    }
    return weight ? Math.round((100 * value) / weight) / 100 : 0;
  }
  const completion = walk("", 0);
  check(ordered.length === rows.length, "Circular WBS hierarchy.");
  const milestones = targets.map((m) => ({
    ...(m.details as {
      description: string;
      criteria: string;
      deliverables: string;
      approval: boolean;
      actual?: string;
      evidence?: string;
      submittedBy?: string;
      signedBy?: string;
    }),
    id: m.id,
    code: m.code,
    name: m.name,
    target: iso(m.target),
    status: m.status,
    owner: m.owner,
    taskId: m.taskId || "",
  }));
  return { tasks: ordered, milestones, completion };
}
export type Schedule = Awaited<ReturnType<typeof schedule>>;
export function baseline(s: Schedule) {
  return {
    tasks: s.tasks.map(
      ({
        id,
        code,
        name,
        start,
        end,
        predecessors,
        parentId,
        assignee,
        kind,
        weight,
        hours,
        department,
        priority,
        description,
      }) => ({
        id,
        code,
        name,
        start,
        end,
        predecessors,
        parentId,
        assignee,
        kind,
        weight,
        hours,
        department,
        priority,
        description,
      }),
    ),
    milestones: s.milestones.map(
      ({ id, code, name, target, owner, taskId, criteria, approval, description, deliverables }) => ({
        id,
        code,
        name,
        target,
        owner,
        taskId,
        criteria,
        approval,
        description,
        deliverables,
      }),
    ),
  };
}
export function budgetSnapshot(
  input: unknown,
  scope: Schedule,
  categories: string[],
  start: string,
  end: string,
) {
  const { kind, lines } = budget.parse(input);
  const D = Prisma.Decimal;
  let total = new D(0);
  const amounts = lines.map((l) => {
    const task = scope.tasks.find((t) => t.id === l.taskId);
    check(!l.taskId || (task && task.status !== "Cancelled"), "Select a valid WBS task.");
    check(categories.includes(l.category), "Select a configured category.");
    check(
      l.period >= start.slice(0, 7) && l.period <= end.slice(0, 7),
      "Budget periods must fall within the project.",
    );
    check(new D(l.quantity).gt(0), "Quantity must be positive.");
    const amount = new D(l.quantity).mul(l.rate).toDecimalPlaces(2);
    total = total.plus(amount);
    return { ...l, task: task?.code ?? "", amount: amount.toFixed(2) };
  });
  check(total.lt("1e18"), "Budget exceeds supported precision.");
  return { kind, lines: amounts, total: total.toFixed(2) };
}
export type Budget = ReturnType<typeof budgetSnapshot>;
