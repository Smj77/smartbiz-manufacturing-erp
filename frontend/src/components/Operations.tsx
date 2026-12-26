import Decimal from "decimal.js";
import { useEffect, useState, type FormEvent } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  DialogActions,
  LinearProgress,
  MenuItem,
  Pagination,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
type Entry = {
  id: string;
  reference: string;
  action: string;
  date: string;
  actor: string;
  details: Record<string, string>;
};
type Data = {
  requirements: { code:string; name:string; unit:string; due:string; needed:string; free:string; shortage:string }[] | null;
  positions: {
    item: string;
    warehouse: string;
    lot: string;
    serial: string;
    expiry: string | null;
    available: string;
    code: string;
    name: string;
    unit: string;
    location: string;
  }[];
  canDownload: boolean;
  canExport: boolean;
  events: Entry[];
  items: { id: string; itemCode: string; name: string }[];
  orders: {
    id: string;
    orderNumber: string;
    lines: { id: string; item:string; name: string; remaining: string; unit: string }[];
    customer: { name: string };
  }[];
  warehouses: { id: string; name: string }[];
  actions: string[];
  receivables: {
    reference: string;
    customer: string;
    tax: string;
    balance: string;
    amount: string;
  }[];
  balances: { kind: string; account: string; balance: string }[];
  currency: string;
};
const fields: Record<string, string> = {
  Plan: "product quantity start end routing",
  WorkCentre: "description capacity",
  RouteStep: "parent description minutes",
  JobCard: "parent step due operator",
  CompleteJob: "parent actualMinutes description",
  Release: "parent",
  Cancel: "parent",
  Issue: "parent warehouse",
  Finish: "parent warehouse processed rejects waste",
  Quote: "customer description amount validUntil",
  Dispatch: "order warehouse",
  Invoice: "parent",
  Return: "parent description",
  Collect: "parent amount",
  Inspect: "stage item batch result description",
  Quarantine: "position held stage result description",
  Disposition: "parent decision description",
  Correct: "parent rootCause description prevention",
  Verify: "parent description",
  Register: "equipment location",
  Schedule: "parent due description",
  Breakdown: "parent description",
  Spare: "parent item warehouse quantity",
  Service: "parent technician description",
  Journal: "date debit debitClass credit creditClass amount description",
  Expense: "date category credit creditClass amount description",
};
const sources: Record<string, string[]> = {
  RouteStep: ["WorkCentre"],
  JobCard: ["Plan"],
  CompleteJob: ["JobCard"],
  Release: ["Plan"],
  Issue: ["Plan"],
  Finish: ["Plan"],
  Cancel: ["Plan"],
  Invoice: ["Dispatch"],
  Return: ["Dispatch"],
  Collect: ["Invoice"],
  Disposition: ["Quarantine"],
  Correct: ["Inspect", "Quarantine"],
  Verify: ["Correct"],
  Schedule: ["Register"],
  Breakdown: ["Register"],
  Spare: ["Schedule", "Breakdown"],
  Service: ["Schedule", "Breakdown"],
};
const labels: Record<string, string> = {
  WorkCentre: "Work centre",
  RouteStep: "Route step",
  JobCard: "Job card",
  CompleteJob: "Complete job",
  capacity: "Daily capacity (minutes)",
  minutes: "Minutes per job",
  actualMinutes: "Actual minutes",
  step: "Route step",
  position: "Available stock",
  held: "Quantity on hold",
  rootCause: "Root cause",
  prevention: "Preventive action",
  parent: "Source record",
  reference: "Unique reference",
  routing: "Operations in sequence",
  quantity: "Planned output",
  rejects: "Rejected quantity",
  waste: "Wastage",
  order: "Confirmed sales order",
  debitClass: "Debit account type",
  creditClass: "Credit account type",
  taxAmount: "Tax",
  category: "Expense account",
  validUntil: "Valid until",
  batch: "Batch or order reference",
};
const label = (k: string) => labels[k] || k[0].toUpperCase() + k.slice(1);
function positionKey(p: Data["positions"][number]) {
  return JSON.stringify([p.item, p.warehouse, p.lot, p.serial, p.expiry]);
}
function summary(e: Entry, d: Data) {
  return Object.entries(e.details)
    .filter(
      ([k]) =>
        ![
          "shipment",
          "step",
          "snapshot",
          "company",
          "address",
          "request",
          "reference",
          "action",
          "parent",
          "product",
          "item",
          "order",
        ].includes(k),
    )
    .map(([k, v]) => {
      if (k === "materials" && Array.isArray(v))
        return v
          .map(
            (m) =>
              m.quantity +
              " × " +
              (d.items.find((i) => i.id === m.item)?.name || m.item),
          )
          .join(", ");
      return (
        label(k) +
        " " +
        (k === "warehouse"
          ? d.warehouses.find((w) => w.id === v)?.name || v
          : typeof v === "object" ? JSON.stringify(v) : v)
      );
    })
    .join(" · ");
}
export function Operations({ area, title }: { area: string; title: string }) {
  const [selected, selectSource] = useState("");
  const [data, setData] = useState<Data>(),
    [action, setAction] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [revision, reload] = useState(0),
    [query, search] = useState("");
  const [from, setFrom] = useState(""),
    [until, setUntil] = useState(""),
    [page, setPage] = useState(1);
  useEffect(() => setPage(1), [query, from, until, revision]);
  const [count, setCount] = useState(1),
    [request, setRequest] = useState("");
  const url = "/api/operations/" + area;
  useEffect(() => {
    const ctrl = new AbortController();
    fetch(url, { signal: ctrl.signal })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw Error(body.error);
        setData(body);
        setError("");
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) setError(e.message);
      });
    return () => ctrl.abort();
  }, [revision, url]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      request,
      action,
      reference: form.get("reference"),
    };
    for (const k of fields[action].split(" ")) body[k] = form.get(k);
    if (action === "Quarantine") {
      const p = data?.positions.find((row) => positionKey(row) === body.position);
      if (!p) return setError("Select an available stock position.");
      delete body.position;
      Object.assign(body, {
        item: p.item,
        warehouse: p.warehouse,
        lot: p.lot,
        serial: p.serial,
        expiry: p.expiry,
      });
    }
    const picks:Record<string,unknown> = {};
    for (const [key,value] of form.entries()) {
      if (!key.startsWith("pick.") || !value) continue;
      const line = key.slice(5);
      if(action==="Dispatch" && !Number(form.get(line))) continue;
      const pos = data?.positions.find(p => positionKey(p) === value);
      if(!pos || pos.warehouse!==body.warehouse) return setError("Choose stock from the selected warehouse.");
      picks[line]={lot:pos.lot,serial:pos.serial,expiry:pos.expiry};
    }
    if(Object.keys(picks).length) body.picks=picks;
    if(action==="Finish" && (form.get("lot") || form.get("serial") || form.get("expiry")))
      body.output={lot:form.get("lot"),serial:form.get("serial"),expiry:form.get("expiry")||null};
    if (action === "Dispatch")
      body.lines = data?.orders
        .find((o) => o.id === body.order)
        ?.lines.map((l) => ({ line: l.id, quantity: form.get(l.id) }))
        .filter((l) => l.quantity && Number(l.quantity) !== 0);
    if (action === "Plan")
      body.materials = Array.from({ length: count }, (_, i) => ({
        item: form.get("item" + i),
        quantity: form.get("qty" + i),
      }));
    setBusy(true);
    setError("");
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw Error((await r.json()).error);
      setAction("");
      reload((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!data)
    return error ? <Alert severity="error">{error}</Alert> : <LinearProgress />;
  const d = data;
  const net = (kind: string) =>
    d.balances
      .filter((b) => b.kind === kind)
      .reduce((sum, b) => sum.plus(b.balance), new Decimal(0));
  const profit = net("Income").neg().minus(net("Expense"));
  const classes = ["Asset", "Liability", "Equity", "Income", "Expense"].map(
    (k) => [k, k],
  );
  const children = new Map<string, string[]>(),
    processed = new Map<string, Decimal>();
  for (const e of d.events) {
    if (e.action === "Finish")
      processed.set(
        e.details.parent,
        (processed.get(e.details.parent) ?? new Decimal(0))
          .add(e.details.processed ?? e.details.good)
          .add(e.details.processed ? 0 : e.details.rejects)
          .add(e.details.processed ? 0 : e.details.waste),
      );
    if (e.details.parent) {
      if (!children.has(e.details.parent)) children.set(e.details.parent, []);
      children.get(e.details.parent)!.push(e.action);
    }
  }
  const rows = d.events
    .filter((e) => {
      const day = e.date.slice(0, 10);
      return (!from || day >= from) && (!until || day <= until);
    })
    .filter(
      (e) =>
        !query.trim() ||
        [e.reference, e.action, e.actor, summary(e, d)]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    );
  const items = d.items.map((i) => [i.id, i.itemCode + " · " + i.name]);
  const left = (e: Entry) =>
    new Decimal(e.details.quantity).sub(processed.get(e.id) ?? 0);
  const plan = d.events.find((e) => e.action === "Plan" && e.id === selected);
  const pickLines = action==="Dispatch" ? d.orders.find(o=>o.id===selected)?.lines :
    plan && (action==="Issue" || (action==="Finish" && !children.get(plan.id)?.includes("Issue"))) ?
    (plan.details.materials as unknown as {item:string}[]).map(m=>({id:m.item,item:m.item,name:d.items.find(i=>i.id===m.item)?.name})) : [];
  const jobs = d.events.filter(e => e.action === "JobCard" && !children.get(e.details.parent)?.includes("Cancel"))
    .sort((a,b) => a.details.due.localeCompare(b.details.due) || a.details.source.localeCompare(b.details.source) ||
      Number(a.details.sequence) - Number(b.details.sequence));
  const pending = jobs.filter(j => !children.get(j.id)?.includes("CompleteJob"));
  const loads = new Map<string, {used:number; centre:string}>();
  for (const j of jobs) {
    const key = j.details.due + " · " + j.details.centre;
    loads.set(key, {used:(loads.get(key)?.used || 0) + Number(j.details.minutes), centre:j.details.centre});
  }
  const choices: Record<string, string[][]> = {
    step: d.events.filter(e => e.action === "RouteStep").map(e =>
      [e.id, e.reference + " · " + e.details.source + " · " + e.details.description + " · " + e.details.minutes + " min"]),
    position: d.positions.map((p) => [
      positionKey(p),
      [
        p.code,
        p.name,
        p.location,
        p.lot,
        p.serial,
        p.expiry,
        p.available + " " + p.unit,
      ]
        .filter(Boolean)
        .join(" / "),
    ]),
    decision: [
      ["Release", "Release to available stock"],
      ["Scrap", "Scrap and deduct stock"],
    ],
    debitClass: classes,
    creditClass: classes,
    item: items,
    product: items,
    warehouse: d.warehouses.map((w) => [w.id, w.name]),
    order: d.orders.map((o) => [o.id, o.orderNumber + " · " + o.customer.name]),
    stage: ["Incoming", "In process", "Final"].map((s) => [s, s]),
    result: [
      ["Pass", "Pass"],
      ["Fail", "Fail"],
    ],
    parent: d.events
      .filter((e) => {
        if (!sources[action]?.includes(e.action)) return false;
        const done = children.get(e.id) ?? [];
        if (action === "RouteStep") return true;
        if (action === "JobCard") return !done.includes("Cancel") && !done.includes("Release");
        if (action === "CompleteJob")
          return children.get(e.details.parent)?.includes("Release") &&
            pending.find(j => j.details.parent === e.details.parent)?.id === e.id;
        if (e.action === "Plan")
          return (
            !done.includes("Cancel") &&
            left(e).gt(0) &&
            (!done.includes("Finish") || action === "Finish") &&
            (action === "Finish" || !done.includes(action)) &&
            (action === "Release" ||
              (action === "Cancel" && !done.includes("Issue")) ||
              (["Issue", "Finish"].includes(action) &&
                done.includes("Release")))
          );
        if (e.action === "Invoice")
          return d.receivables.some(
            (r) => r.reference === e.reference && new Decimal(r.balance).gt(0),
          );
        if (e.action === "Dispatch") return !done.length;
        if (
          e.action === "Quarantine" &&
          (done.includes("Disposition") ||
            (action === "Correct" && e.details.result !== "Fail"))
        )
          return false;
        if (e.action === "Inspect" && e.details.result !== "Fail") return false;
        if (action === "Spare") return !done.includes("Service");
        return ["Register", "Invoice"].includes(e.action) || !done.length;
      })
      .map((e) => [
        e.id,
        e.reference + " · " + e.action + " · " + summary(e, d).slice(0, 70),
      ]),
  };
  function field(k: string, name = k, caption = label(k)) {
    const options = choices[k],
      date = ["date", "start", "end", "due", "validUntil"].includes(k);
    return (
      <TextField
        key={k === "processed" ? name + selected : name}
        onChange={
          k === "order" || k === "parent"
            ? (e) => selectSource(e.target.value)
            : undefined
        }
        fullWidth
        required
        name={name}
        label={k === "amount" ? caption + " (" + d.currency + ")" : caption}
        select={!!options}
        type={date ? "date" : "text"}
        InputLabelProps={date ? { shrink: true } : undefined}
        defaultValue={
          k === "processed" && plan
            ? left(plan).toString()
            : ["rejects", "waste"].includes(k)
              ? "0"
              : ""
        }
        helperText={
          options && !options.length
            ? "No eligible records available"
            : undefined
        }
      >
        {options?.map(([id, text]) => (
          <MenuItem key={id} value={id}>
            {text}
          </MenuItem>
        ))}
      </TextField>
    );
  }
  function download() {
    const lines = [
      ["Date", "Action", "Reference", "Details", "User"],
      ...rows.map((e) => [
        e.date,
        e.action,
        e.reference,
        summary(e, d),
        e.actor,
      ]),
    ];
    const csv = lines
      .map((row) =>
        row
          .map(
            (v) =>
              '"' +
              (/^\s*[=+@-]/.test(v) ? "'" : "") +
              v.replace(/"/g, '""') +
              '"',
          )
          .join(","),
      )
      .join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    link.download = area + ".csv";
    link.click();
    URL.revokeObjectURL(link.href);
  }
  return (
    <Stack spacing={2}>
      <Typography variant="h5">{title}</Typography>
      {error && !action && <Alert severity="error">{error}</Alert>}
      <Stack direction="row" gap={1} flexWrap="wrap">
        {d.actions.map((a, i) => (
          <Button
            key={a}
            variant={i ? "outlined" : "contained"}
            onClick={() => {
              setError("");
              setCount(1);
              selectSource("");
              setRequest(crypto.randomUUID());
              setAction(a);
            }}
          >
            {label(a)}
          </Button>
        ))}
      </Stack>
      {area === "production" && <>
        {d.requirements && <Card sx={{p:2}}>
          <Typography variant="h6">Material requirements</Typography>
          <Typography variant="body2" color="text.secondary">Unissued demand by start date across warehouses. Free stock excludes tracked goods and earlier demand.</Typography>
          {!d.requirements.length && <Typography>No outstanding materials.</Typography>}
          {d.requirements.map(r => <Stack key={r.code+r.due} direction="row" gap={1} flexWrap="wrap" mt={1}>
            <strong>{r.due} · {r.code} · {r.name}</strong>
            <Typography>Need {r.needed} {r.unit} · Free {r.free}</Typography>
            <Chip size="small" color={Number(r.shortage) ? "warning" : "success"}
              label={Number(r.shortage) ? "Short " + r.shortage + " " + r.unit : "Covered"}/>
          </Stack>)}
        </Card>}
        <Card sx={{p:2}}>
          <Typography variant="h6">Work centre capacity</Typography>
          <Typography variant="body2" color="text.secondary">Create a work centre and reusable route steps. Add job cards in sequence before releasing the plan.</Typography>
          {Array.from(loads, ([key, {used, centre:ref}]) => {
            const centre = d.events.find(e => e.action === "WorkCentre" && e.reference === ref);
            const capacity = Number(centre?.details.capacity);
            return <Box key={key} mt={1}>
              <Typography>{key} · {used} / {capacity} min booked</Typography>
              <LinearProgress variant="determinate" value={100*used/capacity}/>
            </Box>;
          })}
          <Typography variant="h6" mt={2}>Open job cards</Typography>
          {!pending.length && <Typography>No jobs waiting.</Typography>}
          {pending.map(({id, reference, details:j}) => <Box key={id} mt={1}>
            <strong>{j.due} · {j.source} · Step {j.sequence} · {j.operation}</strong>
            <Typography variant="body2">{reference} · {j.centre} · {j.operator} · {j.minutes} min · {children.get(j.parent)?.includes("Release") ? "Released" : "Draft"}</Typography>
          </Box>)}
        </Card>
      </>}
      {area === "quality" && (
        <Card sx={{ p: 2 }}>
          <Typography variant="h6">Open quarantine</Typography>
          <Typography color="text.secondary" variant="body2">
            Quarantine blocks stock. Inspect records a check without holding
            inventory.
          </Typography>
          {d.events
            .filter(
              (e) =>
                e.action === "Quarantine" &&
                !children.get(e.id)?.includes("Disposition"),
            )
            .map((e) => {
              const fix = d.events.find(
                (f) => f.action === "Correct" && f.details.parent === e.id,
              );
              const state =
                e.details.result === "Pass"
                  ? "Awaiting release"
                  : !fix
                    ? "Nonconformance open"
                    : children.get(fix.id)?.includes("Verify")
                      ? "Correction verified"
                      : "Awaiting verification";
              return (
                <Box key={e.id} mt={1}>
                  <Chip
                    size="small"
                    color={e.details.result === "Pass" ? "info" : "warning"}
                    label={state}
                  />{" "}
                  <strong>{e.reference}</strong>
                  <Typography variant="body2">{summary(e, d)}</Typography>
                </Box>
              );
            })}
        </Card>
      )}
      {area === "sales" && d.receivables.length > 0 && (
        <Card sx={{ p: 2 }}>
          <Typography variant="h6">Invoice register · {d.currency}</Typography>
          {d.receivables.map((r) => (
            <Box key={r.reference} sx={{ py: 1 }}>
              <Typography>
                {r.reference} · {r.customer}
              </Typography>
              <Typography variant="body2">
                Total {r.amount} · Included tax {r.tax} · Due {r.balance}
              </Typography>
            </Box>
          ))}
        </Card>
      )}
      {area === "finance" && (
        <Card sx={{ p: 2 }}>
          <Typography variant="h6">
            Manual trial balance · {d.currency}
          </Typography>
          {d.balances.map((b) => (
            <Stack
              key={b.account}
              direction="row"
              justifyContent="space-between"
            >
              <Typography>
                {b.account} · {b.kind}
              </Typography>
              <Typography>
                {b.balance.startsWith("-") ? "Cr" : "Dr"}{" "}
                {b.balance.replace("-", "")}
              </Typography>
            </Stack>
          ))}
          <Typography variant="h6" mt={2}>
            Profit and loss · all manual entries
          </Typography>
          <Typography>
            Income {net("Income").neg().toFixed(2)} · Expenses{" "}
            {net("Expense").toFixed(2)} · Net {profit.toFixed(2)}
          </Typography>
          <Typography variant="h6" mt={2}>
            Balance sheet · manual entries
          </Typography>
          <Typography>
            Assets {net("Asset").toFixed(2)} · Liabilities{" "}
            {net("Liability").neg().toFixed(2)} · Equity including earnings{" "}
            {net("Equity").neg().plus(profit).toFixed(2)}
          </Typography>
        </Card>
      )}
      <Stack direction={{ xs: "column", sm: "row" }} spacing={1}>
        <TextField
          label="Posted from (UTC)"
          InputLabelProps={{ shrink: true }}
          size="small"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <TextField
          label="Through (UTC)"
          InputLabelProps={{ shrink: true }}
          size="small"
          type="date"
          value={until}
          onChange={(e) => setUntil(e.target.value)}
        />
        {(from || until) && (
          <Button
            onClick={() => {
              setFrom("");
              setUntil("");
            }}
          >
            Clear dates
          </Button>
        )}
      </Stack>
      {from && until && from > until && (
        <Alert severity="warning">The start date is after the end date.</Alert>
      )}
      <Stack direction="row" spacing={1}>
        <TextField
          size="small"
          fullWidth
          label="Search activity"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <Button onClick={() => reload((n) => n + 1)}>Refresh</Button>
        {d.canExport && (
          <Button onClick={download} disabled={!rows.length}>
            CSV
          </Button>
        )}
      </Stack>
      <Card sx={{ p: 2 }}>
        <Typography variant="h6">Activity · {rows.length}</Typography>
        {!rows.length && (
          <Typography color="text.secondary">No matching records.</Typography>
        )}
        {rows.length > 25 && (
          <Pagination
            page={page}
            count={Math.ceil(rows.length / 25)}
            onChange={(_, p) => setPage(p)}
          />
        )}
        {rows.slice((page - 1) * 25, page * 25).map((e) => (
          <Box
            key={e.id}
            sx={{
              py: 1.5,
              borderBottom: 1,
              borderColor: "divider",
              overflowWrap: "anywhere",
            }}
          >
            <Stack direction="row" alignItems="center" spacing={1}>
              <Chip size="small" label={e.action} />
              <Typography fontWeight={650}>{e.reference}</Typography>
              {d.canExport &&
                d.canDownload &&
                ["Quote", "Dispatch", "Invoice"].includes(e.action) && (
                  <Button component="a" href={url + "/" + e.id + "/pdf"}>
                    PDF
                  </Button>
                )}
            </Stack>
            <Typography variant="body2" my={0.5}>
              {summary(e, d)}
            </Typography>
            <Typography color="text.secondary" variant="caption">
              {e.actor} · {new Date(e.date).toLocaleString()}
            </Typography>
          </Box>
        ))}
      </Card>
      {action && (
        <Dialog open fullWidth onClose={() => !busy && setAction("")}>
          <form onSubmit={submit}>
            <DialogTitle>{label(action)}</DialogTitle>
            <DialogContent>
              <Stack spacing={2} pt={1}>
                {error && <Alert severity="error">{error}</Alert>}
                {["Dispatch", "Issue", "Finish", "Return"].includes(action) && (
                  <Alert severity="info">
                    {action === "Dispatch"
                      ? "Enter quantities for this shipment. Set a line to zero to skip it."
                      : action === "Finish"
                        ? "Processed quantity includes rejects and waste. The batch stays open until all units are accounted for."
                        : action === "Issue"
                          ? "Manual issue sets aside the full material requirement."
                          : "Returns reverse only the selected unbilled shipment."}{" "}
                    Uses untracked stock.
                  </Alert>
                )}
                {action === "Disposition" && (
                  <Alert severity="warning">
                    Release restores availability. Scrap permanently deducts the
                    full held quantity. A different user must approve the
                    inspection.
                  </Alert>
                )}
                {field("reference")}
                {fields[action]
                  .split(" ")
                  .map((k) =>
                    field(
                      k,
                      k,
                      action === "Spare" && k === "quantity"
                        ? "Quantity"
                        : label(k),
                    ),
                  )}
                {action === "Dispatch" &&
                  d.orders
                    .find((o) => o.id === selected)
                    ?.lines.map((l) => (
                      <TextField
                        key={l.id}
                        name={l.id}
                        label={l.name + " (" + l.unit + ")"}
                        defaultValue={l.remaining}
                        helperText={"Remaining " + l.remaining}
                      />
                    ))}
                {pickLines?.map(l=>{
                  const options=d.positions.filter(p=>p.item===l.item && (p.lot||p.serial));
                  return options.length ? <TextField select key={"pick"+l.id} name={"pick."+l.id} defaultValue="" label={"Tracking · "+l.name}>
                    <MenuItem value="">Untracked</MenuItem>
                    {options.map(p=><MenuItem key={positionKey(p)} value={positionKey(p)}>{[p.location,p.lot,p.serial,p.expiry,p.available+" "+p.unit].filter(Boolean).join(" · ")}</MenuItem>)}
                  </TextField> : null;
                })}
                {action==="Finish" && <Stack spacing={1}>
                  <TextField name="lot" label="Output lot (optional)"/>
                  <TextField name="serial" label="Output serial (optional)"/>
                  <TextField name="expiry" label="Output expiry" type="date" InputLabelProps={{shrink:true}}/>
                </Stack>}
                {action === "Finish" && plan && (
                  <Typography>
                    Remaining before posting: {left(plan).toString()}
                  </Typography>
                )}
                {action === "Plan" && (
                  <>
                    <Typography>
                      Bill of materials · totals for this batch
                    </Typography>
                    {Array.from({ length: count }, (_, i) => (
                      <Stack direction="row" key={i} spacing={1}>
                        {field("item", "item" + i, "Material")}
                        {field("qty", "qty" + i, "Quantity")}
                      </Stack>
                    ))}
                    <Stack direction="row">
                      <Button
                        disabled={count >= 50}
                        onClick={() => setCount(count + 1)}
                      >
                        Add material
                      </Button>
                      <Button
                        disabled={count === 1}
                        onClick={() => setCount(count - 1)}
                      >
                        Remove last
                      </Button>
                    </Stack>
                  </>
                )}
              </Stack>
            </DialogContent>
            <DialogActions>
              <Button disabled={busy} onClick={() => setAction("")}>
                Close
              </Button>
              <Button disabled={busy} variant="contained" type="submit">
                Post {label(action).toLowerCase()}
              </Button>
            </DialogActions>
          </form>
        </Dialog>
      )}
    </Stack>
  );
}
