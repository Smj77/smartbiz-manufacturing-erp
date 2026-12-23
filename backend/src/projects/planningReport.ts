import { Response } from "express";
import { Project, PlanningVersion } from "@prisma/client";
import { escapeExpression as esc } from "handlebars";
import { pdf } from "../documents/render";
import { workbook } from "./reports";
import { Budget, Schedule, iso, baseline } from "./schedule";
import { check } from "./business";
export async function planningReport(
  res: Response,
  p: Project,
  s: Schedule & { versions: PlanningVersion[] },
  report: string,
  format: string,
) {
  const approved = (kind: string) => s.versions.find((v) => v.kind === kind && v.status === "Approved");
  const base = approved("Schedule")?.snapshot as unknown as ReturnType<typeof baseline> | undefined;
  const budget = approved("Budget")?.snapshot as unknown as Budget | undefined;
  let rows: (string | number)[][] = [];
  if (report === "Budget") {
    check(budget, "Approve a budget before exporting it.");
    rows = [
      ["Month", "WBS", "Category", "Description", "Item / resource", "Unit", "Qty", "Rate", p.currency],
      ...budget.lines.map((l) => [
        l.period,
        l.task,
        l.category,
        l.description,
        l.item,
        l.unit,
        +l.quantity,
        +l.rate,
        +l.amount,
      ]),
      ["Approved v" + approved("Budget")?.number, "", "", "", "", "", "", "", +budget.total],
    ];
  } else if (report === "Milestones") {
    rows = [
      ["Code", "Milestone", "Linked task", "Target", "Actual", "Status", "Criteria", "Evidence"],
      ...s.milestones.map((m) => [
        m.code,
        m.name,
        s.tasks.find((t) => t.id === m.taskId)?.code ?? "",
        m.target,
        m.actual ?? "",
        m.status,
        m.criteria,
        m.evidence ?? "",
      ]),
    ];
  } else {
    rows = [
      [
        "WBS",
        "Work",
        "Predecessors",
        "Start",
        "Finish",
        "Baseline finish",
        "Actual start",
        "Actual end",
        "Status",
        "%",
      ],
      ...s.tasks.map((t) => [
        t.code,
        t.name,
        t.predecessors.map((id) => s.tasks.find((v) => v.id === id)?.code).join(", "),
        t.start,
        t.end,
        base?.tasks.find((b) => b.id === t.id)?.end ?? "",
        t.actualStart ?? "",
        t.actualEnd ?? "",
        t.status,
        t.progress,
      ]),
    ];
  }
  const heading = p.code + " · " + p.name + " · " + report;
  if (format === "xlsx")
    return res
      .attachment(report + ".xlsx")
      .type("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
      .send(
        await workbook({
          [report]: rows,
          Project: [
            ["Project", "Name", "Start", "End", "Progress %"],
            [p.code, p.name, iso(p.plannedStart), iso(p.plannedEnd), s.completion],
          ],
        }),
      );
  const len = p.plannedEnd.getTime() - p.plannedStart.getTime() + 86400000;
  const table = rows.map((r, i) => {
    const t = s.tasks[i - 1];
    const cells = report === "Gantt" ? r.slice(0, 5) : r;
    const chart =
      report !== "Gantt"
        ? ""
        : i === 0
          ? "<td style='width:44%'>" + iso(p.plannedStart) + " — " + iso(p.plannedEnd) + "</td>"
          : '<td><div style="background:#00857e;height:10px;margin-left:' +
            (100 * (Date.parse(t.start) - p.plannedStart.getTime())) / len +
            "%;width:" +
            (100 * (Date.parse(t.end) - Date.parse(t.start) + 86400000)) / len +
            '%"></div></td>';
    return "<tr>" + cells.map((c) => "<td>" + esc(String(c)) + "</td>").join("") + chart + "</tr>";
  });
  const source =
    "<style>@page{size:A4 landscape;margin:14mm 12mm 18mm}body{font:10pt Arial;color:#123451;print-color-adjust:exact}table{width:100%;border-collapse:collapse;table-layout:fixed}tr{break-inside:avoid}td{padding:6px;border:1px solid #d2deeb;overflow-wrap:anywhere}thead{background:#063458;color:white;display:table-header-group}</style><h1>" +
    esc(heading) +
    "</h1><p>Project progress " +
    s.completion +
    "% · " +
    iso(new Date()) +
    "</p><table><thead>" +
    table.shift() +
    "</thead><tbody>" +
    table.join("") +
    "</tbody></table>";
  res
    .set("Content-Disposition", format === "print" ? "inline" : "attachment; filename=" + report + ".pdf")
    .type("application/pdf")
    .send(await pdf(source, { s: { footer: p.code + " · " + report } }));
}
