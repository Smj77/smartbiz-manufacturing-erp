import Handlebars from "handlebars";
import Excel from "exceljs";
import { ProjectDecision } from "@prisma/client";
import { analyze, Data } from "./business";

export type Snapshot = {
  data: Data;
  analysis: ReturnType<typeof analyze>;
  number: string;
  revision: number;
  date: string;
  company: string;
  address: string;
  currency: string;
  logo: string;
  header: string;
  footer: string;
  names: Record<string, string>;
  requester: string;
  stages: { id: string; name: string }[];
  separate: boolean;
  configVersion: number;
  files: string[];
};
const titles = {
  approval: "New Project Proposal & Investment Approval",
  feasibility: "Project Feasibility",
  investment: "Investment Analysis",
  charter: "Project Charter",
  history: "Approval History",
};
export type Report = keyof typeof titles;
const template = Handlebars.compile(`<!doctype html><html><head><meta charset="utf-8"><style>
@page{size:A4;margin:14mm 13mm 18mm}*{box-sizing:border-box}
body{font:10pt/1.45 Arial,sans-serif;color:#152e48;margin:0;overflow-wrap:anywhere;print-color-adjust:exact}
@media screen{html{background:#e9eff5;padding:12px}body{margin:auto;background:white;max-width:210mm;min-height:297mm;padding:10mm}}
header{border-top:5px solid #00827e;display:flex;justify-content:space-between;padding-top:4mm;gap:12px}img{max-width:25mm;max-height:17mm;object-fit:contain}
h1{font-size:16pt;background:#042f56;color:white;padding:9px 13px}h2{font-size:10pt;letter-spacing:1px;text-transform:uppercase;color:#006f70;border-bottom:1px solid #c2dadd;break-after:avoid;margin-top:6mm}
p{margin:4px 0;white-space:pre-wrap}b{color:#103e68}table{border-collapse:collapse;width:100%;table-layout:fixed;font-size:9pt}
th{background:#e5eff7;text-align:left}td,th{padding:5px;border-bottom:1px solid #dce7ef;vertical-align:top}tr,.sign{break-inside:avoid}
.sign{display:flex;justify-content:space-between;margin-top:16mm;border-top:1px solid #a6baca;padding-top:2mm}
.mark{position:fixed;top:40%;left:0;width:100%;text-align:center;transform:rotate(-32deg);color:#a8282822;font-size:54pt;font-weight:bold}
</style></head><body>
{{#unless approved}}<div class="mark">{{status}}</div>{{/unless}}
<header>{{#if logo}}<img src="{{logo}}">{{/if}}<div><b>{{company}}</b><br>{{address}}<br>{{header}}</div><div>{{number}} · Rev {{revision}}<br>{{status}} · {{date}}</div></header>
<h1>{{title}}</h1><strong style="font-size:14pt">{{data.name}}</strong>
<p>{{data.type}} · {{data.department}} · {{data.priority}} · {{data.date}}</p>
<p>Requested by {{requester}} · Manager {{manager}} · Sponsor {{sponsor}}</p>
{{#if customer}}<p>Customer: {{customer}}</p>{{/if}}
{{#each sections}}<h2>{{title}}</h2>{{#each rows}}{{#if value}}<p><b>{{label}}</b>  {{value}}</p>{{/if}}{{/each}}{{/each}}
{{#if financial}}<h2>Estimated investment · {{currency}}</h2>
<table><thead><tr><th>Category</th><th>Description</th><th>Quantity</th><th>Unit cost</th><th>Amount</th></tr></thead><tbody>{{#each analysis.items}}<tr><td>{{category}}</td><td>{{description}}</td><td>{{quantity}} {{unit}}</td><td>{{rate}}</td><td>{{amount}}</td></tr>{{/each}}</tbody></table>
<p><b>Proposed investment {{currency}} {{analysis.total}}</b> · Funding {{data.funding}}</p>
<h2>Estimated benefits</h2><p>Annual revenue {{data.revenue}} · Operating cost {{data.operating}} · Savings {{data.savings}}</p>
<p>Net benefit {{analysis.net}} · Annual ROI {{analysis.roi}} · Payback (years) {{analysis.payback}}</p>
<p>Discount rate (%) {{data.discount}} · NPV {{analysis.npv}} · IRR {{analysis.irr}}</p>
{{#each data.flows}}<p>Annual cash flow (period {{period @index}}) {{this}}</p>{{/each}}
<p>{{data.financialNotes}}</p>{{/if}}
<h2>Management decisions</h2><p>{{route}}</p>
<table><thead><tr><th>Stage</th><th>Decision</th><th>User</th><th>Date (UTC)</th><th>Comment</th></tr></thead>
<tbody>{{#each history}}<tr><td>{{stage}}</td><td>{{action}}</td><td>{{name}}</td><td>{{time}}</td><td>{{comment}}</td></tr>{{/each}}</tbody></table>
<div class="sign"><span>Prepared by</span><span>Reviewed by</span><span>Authorized signature</span></div></body></html>`);
Handlebars.registerHelper("period", (i: number) => i + 1);
export function render(s: Snapshot, status: string, history: ProjectDecision[], kind: Report = "approval") {
  const d = s.data;
  const sections: { title: string; rows: { label: string; value: string }[] }[] = [];
  function add(title: string, values: Record<string, string>) {
    sections.push({ title, rows: Object.entries(values).map(([label, value]) => ({ label, value })) });
  }
  if (kind !== "history") {
    add("Executive summary", {
      Overview: d.overview,
      Problem: d.problem,
      Justification: d.justification,
      Benefits: d.benefits,
    });
    if (kind !== "investment") {
      add("Scope", {
        Objectives: d.objectives,
        Scope: d.scope,
        Exclusions: d.exclusions,
        Deliverables: d.deliverables,
        Acceptance: d.acceptance,
      });
      add("Feasibility", {
        Technical: d.technical,
        Operational: d.operational,
        Commercial: d.commercial,
        Resources: d.resources,
        Assumptions: d.assumptions,
        Dependencies: d.dependencies,
        Constraints: d.constraints,
      });
      add("Schedule and risks", {
        Dates: d.start + " to " + d.end + " (" + (s.analysis.duration ?? "-") + " days)",
        Location: d.location,
        Phases: d.phases,
        Milestones: d.milestones,
        Risks: d.risks,
        Impact: d.impact,
        Mitigation: d.mitigation,
        Attachments: s.files.join(", "),
      });
    }
  }
  return template({
    ...s,
    title: titles[kind],
    manager: s.names[d.manager],
    sponsor: s.names[d.sponsor],
    customer: s.names[d.customer],
    financial: ["approval", "investment"].includes(kind),
    status,
    approved: status === "Approved",
    sections,
    route: s.stages.map((r) => r.name).join(" → "),
    history: history.map((h) => ({ ...h, time: new Date(h.createdAt).toISOString().slice(0, 16) })),
  });
}
export async function workbook(tables: Record<string, (string | number)[][]>) {
  const book = new Excel.Workbook();
  for (const [name, rows] of Object.entries(tables)) {
    const sheet = book.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    sheet.addRows(rows);
    sheet.columns.forEach((c) => {
      c.width = 25;
      c.alignment = { wrapText: true, vertical: "top" };
    });
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF06385C" } };
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}
export function investment(s: Snapshot) {
  const a = s.analysis;
  return workbook({
    Investment: [
      ["Proposal", s.number, "Revision", s.revision, s.currency],
      ["Category", "Description", "Qty", "Unit", "Rate", "Amount"],
      ...a.items.map((l) => [l.category, l.description, +l.quantity, l.unit, +l.rate, +l.amount]),
      ["Total", +a.total],
    ],
    Benefits: [
      ["Metric", "Estimate"],
      ["Revenue", s.data.revenue],
      ["Operating cost", s.data.operating],
      ["Savings", s.data.savings],
      ["Annual net", a.net],
      ["ROI", a.roi],
      ["Payback (years)", a.payback],
      ["Discount %", s.data.discount],
      ["NPV", a.npv],
      ["IRR", a.irr],
      ["Assumptions", s.data.financialNotes],
    ],
    Flows: [
      ["Annual period", "Incremental cash flow"],
      [0, -Number(a.total)],
      ...s.data.flows.map((v, i) => [i + 1, Number(v)]),
    ],
  });
}
