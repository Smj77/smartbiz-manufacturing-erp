import Decimal from "decimal.js";
import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Checkbox,
  Dialog,
  DialogTitle,
  DialogContent,
  FormControlLabel,
  LinearProgress,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from "@mui/material";
import { call, choices, field, grid, money, Choice } from "./shared";
type Posting = {
  id: string;
  number: string;
  item: string;
  task: string;
  category: string;
  kind: string;
  quantity: string;
  purchaseLineId?: string;
  warehouseId?: string;
  description: string;
  actual: string;
  commitment: string;
  postedAt: string;
  unitCost: string;
  remaining: string;
  value: string;
  details: {
    receipt?: string;
    po?: string;
    poId?: string;
    origin?: string;
    policy?: string;
    tax?: string;
    exchange?: string;
  };
};
type Review = {
  id: string;
  actor: string;
  kind: string;
  amount: string;
  description: string;
  category: string;
  status: string;
  comment?: string;
};
type Totals = {
  lines: { task: string; amount: string; period: string }[];
  approved: string;
  actual: string;
  commitment: string;
  available: string;
  utilization: string | null;
  warning: string;
  control: string;
  limit: string;
};
type Data = {
  currency: string;
  status: string;
  totals: Totals;
  rows: Posting[];
  requests: Review[];
  tasks: (Choice & { code: string })[];
  items: (Choice & { itemCode: string; standardCost?: string })[];
  warehouses: Choice[];
  settings: string[];
  categories: { category: string; budget: string; actual: string; commitment: string; available: string }[];
};
type Form = {
  action: string;
  key: string;
  parentId?: string;
  quantity: string;
  description: string;
  warehouseId?: string;
  category: string;
  itemId?: string;
  taskId?: string;
  kind?: string;
  amount: string;
  id?: string;
  decision?: string;
  replacement?: boolean;
};
export function Costing({
  projectId,
  permissions,
  userId,
  procurement,
  openPO,
}: {
  projectId: string;
  permissions: string[];
  userId: string;
  procurement: boolean;
  openPO: (id: string) => void;
}) {
  const path = "/master/" + projectId + "/costs";
  const [group, groupBy] = useState("Category");
  const [data, set] = useState<Data>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [form, edit] = useState<Form>(),
    [search, filter] = useState(""),
    [page, go] = useState(0),
    [message, notify] = useState(""),
    [report, select] = useState(procurement ? "Procurement" : "Ledger");
  const load = () =>
    call(path)
      .then(set)
      .catch((e) => fail(e.message));
  useEffect(() => {
    void load();
  }, [path]);
  const can = (...keys: string[]) => keys.every((k) => permissions.includes(k));
  const create = can("ProjectCosts:create"),
    reverse = can("ProjectReversals:create");
  const canStock = can("Inventory:view", "Inventory:create");
  const parent = data?.rows.find((r) => r.id === form?.parentId);
  const patch = (v: Partial<Form>) => edit((f) => (f ? { ...f, ...v } : undefined));
  const begin = (action: string, extra: Partial<Form> = {}) => {
    fail("");
    notify("");
    edit({
      action,
      key: crypto.randomUUID(),
      quantity: "1",
      category: "",
      amount: "",
      description: "",
      ...extra,
    });
  };
  const run = async () => {
    if (!form || busy || !confirm("Confirm " + form.action + "? Posted transactions are permanent.")) return;
    wait(true);
    fail("");
    try {
      const result = await call(path, "POST", { ...form, comment: form.description });
      edit(undefined);
      go(0);
      notify(result.replayed ? "Already processed." : result.warning || "Saved successfully.");
      await load();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  };
  if (!data) return error ? <Alert severity="error">{error}</Alert> : <LinearProgress />;
  const { totals: s } = data;
  const groups = new Map<
    string,
    { category: string; budget: Decimal; actual: Decimal; commitment: Decimal }
  >();
  function bucket(key: string) {
    if (!groups.has(key))
      groups.set(key, {
        category: key,
        budget: new Decimal(0),
        actual: new Decimal(0),
        commitment: new Decimal(0),
      });
    return groups.get(key)!;
  }
  for (const line of s.lines) {
    const g = bucket(group === "Month" ? line.period : line.task || "Project");
    g.budget = g.budget.plus(line.amount);
  }
  for (const row of data.rows) {
    const g = bucket(group === "Month" ? row.postedAt.slice(0, 7) : row.task || "Project");
    g.actual = g.actual.plus(row.actual);
    g.commitment = g.commitment.plus(row.commitment);
  }
  const grouped =
    group === "Category"
      ? data.categories
      : Array.from(groups.values())
          .sort((a, b) => a.category.localeCompare(b.category))
          .map((g) => ({
            category: g.category,
            budget: g.budget.toFixed(2),
            actual: g.actual.toFixed(2),
            commitment: g.commitment.toFixed(2),
            available: g.budget.minus(g.actual).minus(g.commitment).toFixed(2),
          }));
  const value = (n: string) => money(n, data.currency);
  const rows = data.rows.filter(
    (r) =>
      (!procurement || r.purchaseLineId) &&
      [r.kind, r.item, r.task, r.number, r.category, r.description, r.details.receipt, r.details.po]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const locked = ["Completed", "Closed", "Cancelled"].includes(data.status);
  function actions(r: Posting) {
    if (!+r.remaining || locked) return [];
    const a: string[] = [];
    if (r.kind === "Order" && can("Purchase:view")) {
      if (create && can("Inventory:create")) a.push("Receive");
      if (reverse && can("Purchase:edit")) a.push("Cancel");
    }
    if (r.kind === "Receive") {
      if (create && canStock && r.details.policy === "Stock") a.push("Issue");
      if (reverse && can("Purchase:view", "Purchase:edit", "Inventory:create")) a.push("Purchase return");
    }
    if (["Issue", "Stock issue"].includes(r.kind) && reverse && canStock) a.push("Material return");
    if (reverse && (r.kind === "Adjustment" || (r.kind === "Expense" && can("Expenses:approve"))))
      a.push("Reverse");
    return a;
  }
  const details = field(
    form?.action === "Review" ? "Review reason" : "Description / reference",
    form?.description || "",
    (description) => patch({ description }),
  );
  const expense = form?.action === "Request",
    issue = form?.action === "Stock issue";
  return (
    <Stack gap={1.5}>
      <Stack direction="row" flexWrap="wrap" alignItems="center" gap={1}>
        <Typography variant="h6" mr="auto">
          {procurement ? "Project procurement" : "Cost ledger"} · {data.currency}
        </Typography>
        <Chip size="small" label={"Control: " + s.control} />
        <Button
          onClick={() => {
            fail("");
            void load();
          }}
        >
          Refresh
        </Button>
        {!procurement && create && !locked && (
          <>
            {canStock && (
              <Button variant="outlined" onClick={() => begin("Stock issue")}>
                Issue stock
              </Button>
            )}
            {can("Expenses:create") && (
              <Button variant="contained" onClick={() => begin("Request", { kind: "Expense" })}>
                New expense
              </Button>
            )}
            <Button variant="outlined" onClick={() => begin("Request", { kind: "Adjustment" })}>
              Adjustment
            </Button>
            {s.control === "Approval" && (
              <Button variant="outlined" onClick={() => begin("Request", { kind: "Exception" })}>
                Request higher limit
              </Button>
            )}
          </>
        )}
      </Stack>
      {busy && <LinearProgress />}
      {error && !form && <Alert severity="error">{error}</Alert>}
      {message && (
        <Alert onClose={() => notify("")} severity="info">
          {message}
        </Alert>
      )}
      <Box sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(155px,1fr))", gap: 1 }}>
        {Object.entries({
          "Approved budget": s.approved,
          "Actual costs": s.actual,
          "Open commitments": s.commitment,
          "Available budget": s.available,
        }).map(([k, n]) => (
          <Paper key={k} variant="outlined" sx={{ p: 1.75, bgcolor: "#f6f9fc" }}>
            <Typography variant="body2">{k}</Typography>
            <Typography fontSize={18} fontWeight={750} color={+n < 0 ? "error" : "text.primary"}>
              {value(n)}
            </Typography>
          </Paper>
        ))}
      </Box>
      {s.warning && <Alert severity="warning">{s.warning}</Alert>}
      <Typography variant="body2">
        Actual utilization {s.utilization === null ? "N/A" : s.utilization + "%"}
        {s.control === "Approval" ? " · Authorized spending ceiling " + value(s.limit) : ""}
      </Typography>
      {!procurement && (
        <>
          <Stack direction="row" gap={1}>
            {["Category", "Task", "Month"].map((x) => (
              <Button variant={group === x ? "contained" : "outlined"} key={x} onClick={() => groupBy(x)}>
                {x}
              </Button>
            ))}
          </Stack>
          {group === "Month" && (
            <Typography variant="body2">
              Monthly commitment figures show the net movement posted during each month.
            </Typography>
          )}
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow>
                  {[group, "Budget", "Actual", "Committed", "Available"].map((k) => (
                    <TableCell key={k}>{k}</TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {grouped.map((g) => (
                  <TableRow key={g.category}>
                    <TableCell>{g.category}</TableCell>
                    {[g.budget, g.actual, g.commitment, g.available].map((n, i) => (
                      <TableCell key={i}>{value(n)}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
          {!!data.requests.length && (
            <Box component="details" open={data.requests.some((r) => r.status === "Pending")}>
              <Typography component="summary" fontWeight={700} sx={{ cursor: "pointer" }}>
                Cost requests · {data.requests.filter((r) => r.status === "Pending").length} pending
              </Typography>
              {data.requests.map((r) => (
                <Stack key={r.id} direction="row" flexWrap="wrap" alignItems="center" gap={1} py={1}>
                  <Chip size="small" label={r.status} />
                  <Typography fontWeight={600}>
                    {r.kind} · {value(r.amount)}
                  </Typography>
                  <Typography flex={1}>
                    {r.category} · {r.description} {r.comment && " / " + r.comment}
                  </Typography>
                  {!locked &&
                    r.status === "Pending" &&
                    can("ProjectCosts:approve") &&
                    userId !== r.actor &&
                    (r.kind !== "Expense" || can("Expenses:approve")) &&
                    ["Approved", "Rejected"].map((decision) => (
                      <Button
                        key={decision}
                        onClick={() =>
                          begin("Review", { id: r.id, decision, kind: r.kind, amount: r.amount })
                        }
                      >
                        {decision === "Approved" ? "Approve" : "Reject"}
                      </Button>
                    ))}
                </Stack>
              ))}
            </Box>
          )}
        </>
      )}
      {procurement && (
        <Typography variant="body2">
          Create allocations on purchase order lines. Receive against an order, then issue reserved materials
          from the receipt. Remaining quantity is specific to each source movement.
        </Typography>
      )}
      <Stack direction="row" flexWrap="wrap" alignItems="center" gap={1}>
        <Box mr="auto">
          {field("Search ledger", search, (v) => {
            filter(v);
            go(0);
          })}
        </Box>
        {can("ProjectCosts:export", "Projects:export", "Projects:generate") && (
          <>
            <Box minWidth={180}>
              {field(
                "Report",
                report,
                select,
                choices(["Budget", "Ledger", "Procurement", "Commitments", "Materials"]),
              )}
            </Box>
            {report &&
              ["pdf", "xlsx", "print"].map((f) => (
                <Button
                  key={f}
                  variant="outlined"
                  target={f === "print" ? "_blank" : undefined}
                  rel="noopener"
                  href={"/api/projects" + path + "?report=" + report + "&format=" + f}
                >
                  {f === "xlsx" ? "Excel" : f === "pdf" ? "PDF" : "Print"}
                </Button>
              ))}
          </>
        )}
      </Stack>
      <TableContainer>
        <Table size="small">
          <TableHead>
            <TableRow>
              {[
                "Date / posting",
                "Event",
                "Reference",
                "Coding",
                "Qty",
                "Actual",
                "Commitment Δ",
                "Actions",
              ].map((h) => (
                <TableCell key={h}>{h}</TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody>
            {rows.slice(page * 20, page * 20 + 20).map((r) => {
              const a = actions(r);
              return (
                <TableRow hover key={r.id}>
                  <TableCell>
                    {r.postedAt.slice(0, 10)}
                    <br />
                    {r.number}
                  </TableCell>
                  <TableCell>
                    <Typography fontWeight={650}>{r.kind}</Typography>
                    {r.description}
                    <br />
                    {r.details.policy}
                  </TableCell>
                  <TableCell>
                    {r.details.poId && can("Purchase:view") ? (
                      <Button onClick={() => openPO(r.details.poId!)}>{r.details.po}</Button>
                    ) : (
                      r.details.po
                    )}
                    {r.details.receipt && <div>{r.details.receipt}</div>}
                    {r.details.origin}
                  </TableCell>
                  <TableCell>
                    {r.category}
                    <br />
                    {r.task} {r.item}
                  </TableCell>
                  <TableCell>
                    {r.quantity}
                    {a.length > 0 && (
                      <Typography variant="caption" display="block">
                        Remaining {r.remaining}
                      </Typography>
                    )}
                  </TableCell>
                  <TableCell>{value(r.actual)}</TableCell>
                  <TableCell>{value(r.commitment)}</TableCell>
                  <TableCell>
                    {a.map((k) => (
                      <Button
                        key={k}
                        size="small"
                        onClick={() =>
                          begin(k, {
                            parentId: r.id,
                            warehouseId: r.warehouseId ?? undefined,
                            quantity: k === "Reverse" ? "1" : r.remaining,
                          })
                        }
                      >
                        {k}
                      </Button>
                    ))}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </TableContainer>
      {!rows.length && <Typography>No matching transactions.</Typography>}
      <Stack direction="row" justifyContent="flex-end" alignItems="center">
        <Button disabled={!page} onClick={() => go(page - 1)}>
          Previous
        </Button>
        {page + 1}
        <Button disabled={(page + 1) * 20 >= rows.length} onClick={() => go(page + 1)}>
          Next
        </Button>
      </Stack>
      <Dialog open={!!form} fullWidth maxWidth="sm" onClose={() => !busy && edit(undefined)}>
        {form && (
          <>
            <DialogTitle>
              {form.action} · {form.decision || form.kind || parent?.number}
            </DialogTitle>
            <DialogContent>
              <Stack gap={2} pt={1}>
                {parent && (
                  <Typography>
                    {parent.item} · {parent.category} · {parent.details.policy} · Remaining {parent.remaining}{" "}
                    · {value(parent.value)}
                  </Typography>
                )}
                {form.action === "Review" && (
                  <Typography>
                    {form.kind} · {value(form.amount)}
                  </Typography>
                )}
                {form.kind === "Exception" && (
                  <Alert severity="info">
                    An independent approval authorizes a higher project spending ceiling for this budget
                    version. The approved budget is unchanged.
                  </Alert>
                )}
                {(issue || expense) && (
                  <Box sx={grid}>
                    {field(
                      "Cost category",
                      form.category,
                      (category) => patch({ category }),
                      choices(data.settings),
                    )}
                    {field(
                      "Task (optional)",
                      form.taskId || "",
                      (taskId) => patch({ taskId: taskId || undefined }),
                      data.tasks.map((t) => ({ id: t.id, name: t.code + " " + t.name })),
                    )}
                  </Box>
                )}
                {issue &&
                  field(
                    "Stock item · standard cost",
                    form.itemId || "",
                    (itemId) => patch({ itemId }),
                    data.items.map((i) => ({
                      id: i.id,
                      name: i.itemCode + " · " + i.name + " · " + i.standardCost,
                    })),
                  )}
                {(issue || (form.action === "Receive" && !parent?.warehouseId)) &&
                  field(
                    "Warehouse",
                    form.warehouseId || "",
                    (warehouseId) => patch({ warehouseId }),
                    data.warehouses,
                  )}
                {expense
                  ? field(
                      form.kind === "Exception" ? "Maximum total spending" : "Amount",
                      form.amount,
                      (amount) => patch({ amount }),
                    )
                  : !["Reverse", "Review"].includes(form.action) &&
                    field("Quantity", form.quantity, (quantity) => patch({ quantity }))}
                {form.action === "Purchase return" && (
                  <FormControlLabel
                    control={
                      <Checkbox
                        checked={!!form.replacement}
                        onChange={(e) => patch({ replacement: e.target.checked })}
                      />
                    }
                    label="Replacement expected · reopen this quantity on the PO"
                  />
                )}
                {details}
                {error && <Alert severity="error">{error}</Alert>}
                <Stack direction="row" justifyContent="end" gap={1}>
                  <Button disabled={busy} onClick={() => edit(undefined)}>
                    Close
                  </Button>
                  <Button
                    variant="contained"
                    disabled={busy || !form.description.trim()}
                    onClick={() => void run()}
                  >
                    {expense ? "Submit for approval" : form.action === "Review" ? "Confirm review" : "Post"}
                  </Button>
                </Stack>
              </Stack>
            </DialogContent>
          </>
        )}
      </Dialog>
    </Stack>
  );
}
