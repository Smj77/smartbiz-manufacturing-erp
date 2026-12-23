import { useState, useEffect } from "react";
import { Alert, Button, Paper, Box, Tab, Tabs, Stack, Typography, Chip, LinearProgress } from "@mui/material";
import { Options, Line, Draft, call, choices, field, grid, money, userChoices, Report } from "./shared";

const steps = [
  "Basic information",
  "Business justification",
  "Scope and deliverables",
  "Budget estimation",
  "Financial benefits",
  "Schedule and resources",
  "Risks and attachments",
  "Review and submit",
];
const labels: Record<string, string> = {
  name: "Project name",
  date: "Proposal date",
  type: "Project type",
  department: "Department",
  priority: "Priority",
  manager: "Proposed project manager",
  sponsor: "Project sponsor",
  customer: "Customer",
  billing: "Billing type",
  location: "Location",
  overview: "Executive summary",
  problem: "Problem statement",
  justification: "Business justification",
  benefits: "Expected benefits",
  technical: "Technical feasibility",
  commercial: "Commercial feasibility",
  operational: "Operational feasibility",
  assumptions: "Assumptions",
  constraints: "Constraints",
  dependencies: "Dependencies",
  objectives: "Objectives",
  scope: "Project scope",
  exclusions: "Out of scope",
  deliverables: "Deliverables",
  acceptance: "Acceptance criteria",
  funding: "Funding source",
  revenue: "Annual incremental revenue",
  operating: "Annual operating cost",
  savings: "Annual savings",
  discount: "Annual discount rate (%)",
  financialNotes: "Financial assumptions",
  start: "Proposed start",
  end: "Proposed end",
  phases: "Major phases",
  milestones: "Key milestones",
  resources: "Resource availability",
  risks: "Major risks",
  impact: "Risk impact",
  mitigation: "Mitigation",
};
const keys = [
  "name date type department manager sponsor customer priority location billing",
  "overview problem justification benefits technical commercial operational assumptions constraints dependencies",
  "objectives scope exclusions deliverables acceptance",
  "funding",
  "revenue operating savings discount financialNotes",
  "start end phases milestones resources",
  "risks impact mitigation",
  "",
];
const defaultLine = (o: Options): Line => ({
  category: o.data.categories[0],
  description: "",
  quantity: "1",
  unit: "",
  rate: "",
});
export type RecordData = {
  id: string;
  version: number;
  data: Draft;
  status: string;
  number: string;
  revision: number;
  owner: string;
  editable: boolean;
  decision: boolean;
  stage: number;
  route: { name: string }[];
  project?: { code: string };
  files: { id: string; name: string }[];
  history: {
    name: string;
    action: string;
    comment: string;
    revision: number;
    createdAt: string;
    stage: string;
  }[];
};
export function Wizard({
  o,
  can,
  initial,
  onChange,
  onBack,
  onDirty,
}: {
  o: Options;
  can: (s: string) => boolean;
  initial?: RecordData;
  onChange: () => void;
  onBack: () => void;
  onDirty: (d: boolean) => void;
}) {
  const [row, setRow] = useState(initial);
  const [d, set] = useState<Draft>(
    initial?.data ?? {
      date: new Date().toLocaleDateString("sv-SE"),
      priority: o.data.priorities[0],
      type: o.data.types[0],
      lines: [defaultLine(o)],
      flows: [],
      discount: o.data.discount,
    },
  );
  const [step, go] = useState(initial ? 7 : 0),
    [error, fail] = useState(""),
    [message, notify] = useState(""),
    [busy, wait] = useState(false),
    [dirty, mark] = useState(!initial),
    [comment, note] = useState("");
  const [calc, calculate] = useState<{total:string;items:{amount:string}[];net:string;roi:string;npv:string;payback:string;irr:string;duration:number|null}>();
  const read = !!row && (!row.editable || !can("edit") || !["Draft", "Returned"].includes(row.status));
  const path = "/proposals/" + row?.id;
  const update = (patch: Partial<Draft>) => {
    set({ ...d, ...patch } as Draft);
    mark(true);
    onDirty(true);
    notify("");
    fail("");
  };
  const line = (i: number, patch: Partial<Line>) =>
    update({ lines: d.lines.map((l, j) => (i === j ? { ...l, ...patch } : l)) });
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      call("/analysis", "POST", d)
        .then((x) => {
          if (alive) {
            calculate(x);
          }
        })
        .catch((e) => {
          if (alive) {
            calculate(undefined);
            fail(e.message);
          }
        });
    }, 350);
    return () => {
      clearTimeout(t);
      alive = false;
    };
  }, [d]);
  const users = userChoices(o);
  const options: Record<string, typeof users> = {
    type: choices(o.data.types),
    department: choices(o.data.departments),
    manager: users,
    sponsor: users,
    customer: o.customers,
    priority: choices(o.data.priorities),
  };
  const describe = (k: string) => options[k]?.find((v) => v.id === d[k])?.name ?? String(d[k] ?? "");
  async function run(action: string, file?: File) {
    if (!["save", "upload"].includes(action) && !confirm("Confirm " + action + " for this proposal?")) return;
    wait(true);
    fail("");
    notify("");
    try {
      let current = row;
      if (dirty || action === "save") {
        current = await call(row ? path : "/proposals", row ? "PUT" : "POST", {
          data: d,
          version: row?.version,
        });
        if (!current) throw Error("Unable to save");
        current = await call("/proposals/" + current.id);
        setRow(current);
        mark(false);
        onDirty(false);
      }
      if (!current) return;
      const base = "/proposals/" + current.id;
      if (action === "upload" && file)
        await call(
          base + "/files?version=" + current.version + "&name=" + encodeURIComponent(file.name),
          "POST",
          file,
        );
      else if (action !== "save")
        await call(base + "/actions/" + action, "POST", { version: current.version, comment });
      setRow(await call(base));
      note("");
      onChange();
      notify(
        action === "save"
          ? "Draft saved."
          : action === "convert"
            ? "Project created. Open Project Master to view it."
            : "Record updated.",
      );
      if (action !== "save" && action !== "upload") go(7);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <Stack spacing={2}>
      <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
        <Button onClick={onBack} variant="outlined" disabled={busy}>
          ‹ Proposals
        </Button>
        <Typography fontWeight={750} fontSize={17}>
          {row ? row.number + " · Rev " + row.revision : "New project proposal"}
        </Typography>
        <Chip size="small" label={row?.status ?? "Draft"} />
        <Box flex={1} />
        {!read && (
          <Button variant="outlined" disabled={busy} onClick={() => run("save")}>
            Save draft
          </Button>
        )}
        {row?.status === "Approved" && can("convert") && !row.project && (
          <Button variant="contained" disabled={busy} onClick={() => run("convert")}>
            Create project
          </Button>
        )}
        {row?.project && <Chip color="success" label={row.project.code} />}
      </Stack>
      {busy && <LinearProgress />}
      {error && <Alert severity="error">{error}</Alert>}
      {message && <Alert severity="success">{message}</Alert>}
      <Tabs value={step} variant="scrollable" scrollButtons="auto" onChange={(_, v) => go(v)}>
        {steps.map((s, i) => (
          <Tab key={s} label={i + 1 + ". " + s} />
        ))}
      </Tabs>
      <Typography variant="h6">{steps[step]}</Typography>
      {step === 0 && (
        <Typography variant="body2">
          Requested by {users.find((u) => u.id === (row?.owner ?? o.userId))?.name} · {o.currency} · Number
          assigned on first save
        </Typography>
      )}
      <Box
        component="fieldset"
        disabled={busy || read}
        sx={{
          m: 0,
          p: 0,
          border: 0,
          minWidth: 0,
          display: "grid",
          gap: 2,
          pointerEvents: read ? "none" : "auto",
        }}
      >
        <Box sx={grid}>
          {keys[step]
            .split(" ")
            .filter(Boolean)
            .map((k) =>
              field(
                labels[k],
                String(d[k] ?? ""),
                (v) => update({ [k]: v }),
                options[k],
                ["date", "start", "end"].includes(k) ? "date" : "text",
                step === 1 ||
                  step === 2 ||
                  step === 6 ||
                  ["phases", "milestones", "resources", "financialNotes"].includes(k),
              ),
            )}
        </Box>
        {step === 3 && (
          <>
            {d.lines.map((l, i) => (
              <Paper
                variant="outlined"
                key={i}
                sx={{
                  p: 1.75,
                  display: "grid",
                  gap: 1.5,
                  alignItems: "center",
                  gridTemplateColumns: { xs: "1fr 1fr", lg: "1.5fr 2fr 1fr 1fr 1fr 1fr auto" },
                }}
              >
                {field("Category", l.category, (v) => line(i, { category: v }), choices(o.data.categories))}
                {field("Description", l.description, (v) => line(i, { description: v }))}
                {field("Quantity", l.quantity, (v) => line(i, { quantity: v }))}
                {field("Unit", l.unit, (v) => line(i, { unit: v }))}
                {field("Unit cost", l.rate, (v) => line(i, { rate: v }))}
                <Typography>
                  {calc &&
                    money(calc.items[i]?.amount ?? "0", o.currency)}
                </Typography>
                {!read && (
                  <Button color="error" onClick={() => update({ lines: d.lines.filter((_, j) => j !== i) })}>
                    Remove
                  </Button>
                )}
              </Paper>
            ))}
            {!read && (
              <Box>
                <Button variant="outlined" onClick={() => update({ lines: [...d.lines, defaultLine(o)] })}>
                  + Add estimate
                </Button>
              </Box>
            )}
          </>
        )}
        {step === 4 && (
          <>
            <Typography variant="body2">
              Optional. Enter annual net incremental cash flows after the initial investment. Include negative
              values for outflows. Leave assumptions blank for non-financial projects.
            </Typography>
            <Box sx={grid}>
              {d.flows.map((v, i) =>
                field("Year " + (i + 1), v, (x) =>
                  update({ flows: d.flows.map((y, j) => (j === i ? x : y)) }),
                ),
              )}
            </Box>
            {!read && (
              <Box>
                <Button onClick={() => update({ flows: [...d.flows, ""] })}>+ Add year</Button>
                <Button disabled={!d.flows.length} onClick={() => update({ flows: d.flows.slice(0, -1) })}>
                  Remove last year
                </Button>
              </Box>
            )}
          </>
        )}
      </Box>
      {step === 6 && can("upload") && !read && (
        <Box>
          <Button component="label" variant="outlined" disabled={busy}>
            Save and attach file
            <input
              hidden
              type="file"
              accept=".pdf,.png,.jpg,.jpeg"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  if (f.size > 5242880) fail("Select a file up to 5 MB.");
                  else void run("upload", f);
                }
                e.target.value = "";
              }}
            />
          </Button>{" "}
          PDF, PNG or JPEG · 5 MB
        </Box>
      )}
      {step === 7 && (
        <Box sx={grid}>
          {Object.keys(labels)
            .filter((k) => d[k])
            .map((k) => (
              <Box key={k} sx={{ overflowWrap: "anywhere" }}>
                <Typography variant="caption" color="text.secondary">
                  {labels[k]}
                </Typography>
                <Typography>{describe(k)}</Typography>
              </Box>
            ))}
        </Box>
      )}
      {[3, 4, 5, 7].includes(step) && calc && (
        <Paper
          variant="outlined"
          sx={{ bgcolor: "#f1f8fa", p: 2, display: "flex", flexWrap: "wrap", gap: 3 }}
        >
          {Object.entries({
            total: "Proposed investment",
            net: "Annual net",
            roi: "Annual ROI",
            payback: "Payback (years)",
            npv: "NPV",
            irr: "IRR",
            duration: "Days",
          }).map(([k, label]) => (
            <Box key={k}>
              <Typography variant="caption">{label}</Typography>
              <Typography fontWeight={750}>
                {k === "total" ? money(calc.total, o.currency) : (calc[k as Exclude<keyof typeof calc,"items">] ?? "—")}
              </Typography>
            </Box>
          ))}
        </Paper>
      )}
      {step===7&&d.lines.map((line,i)=><Typography key={i} variant="body2">{line.category} ? {line.description} ? {line.quantity} {line.unit} ? {line.rate} = {calc?.items[i]?.amount}</Typography>)}
      {(step === 6 || step === 7) &&
        row?.files.map((f) => (
          <a key={f.id} href={"/api/projects" + path + "/files/" + f.id}>
            {f.name}
          </a>
        ))}
      <Stack direction="row" gap={1}>
        <Button disabled={!step || busy} onClick={() => go(step - 1)}>
          Previous
        </Button>
        <Box flex={1} />
        {step < 7 ? (
          <Button variant="contained" disabled={busy} onClick={() => go(step + 1)}>
            Next
          </Button>
        ) : (
          !read &&
          can("submit") && (
            <Button disabled={busy} variant="contained" onClick={() => run("submit")}>
              Submit for approval
            </Button>
          )
        )}
      </Stack>
      {row && step === 7 && (
        <>
          {row.route.length > 0 && (
            <Typography>Approval route · {row.route.map((x) => x.name).join(" → ")}</Typography>
          )}
          {row.history.map((h) => (
            <Box key={h.createdAt} sx={{ borderLeft: "3px solid #078b83", pl: 1.5 }}>
              <Typography fontWeight={650}>
                Rev {h.revision} · {h.stage} · {h.action} · {h.name}
              </Typography>
              <Typography variant="body2">
                {new Date(h.createdAt).toLocaleString()} {h.comment}
              </Typography>
            </Box>
          ))}
          {row.decision && field("Decision comment or reason", comment, note, undefined, "text", true)}
          <Stack direction="row" gap={1}>
            {row.decision &&
              ["approve", "return", "reject"].filter(can).map((a) => (
                <Button
                  key={a}
                  variant={a === "approve" ? "contained" : "outlined"}
                  color={a === "reject" ? "error" : "primary"}
                  disabled={busy}
                  onClick={() => run(a)}
                >
                  {a === "return" ? "Return for correction" : a[0].toUpperCase() + a.slice(1)}
                </Button>
              ))}
            {row.editable && can("withdraw") && ["Submitted", "Under Review"].includes(row.status) && (
              <Button disabled={busy} onClick={() => run("withdraw")}>
                Withdraw
              </Button>
            )}
          </Stack>
          {can("generate") && !dirty && (
            <Report key={row.version} id={row.id} revision={row.revision} exportable={can("export")} />
          )}
        </>
      )}
    </Stack>
  );
}
