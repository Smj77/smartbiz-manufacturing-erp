import {useLocation,useNavigate} from "react-router-dom";
import {screens,projectPath} from "../../navigation/registry";
import {Costing} from "./Costing";
﻿import { useEffect, useState, type ReactNode } from "react";
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  LinearProgress,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from "@mui/material";
import Decimal from "decimal.js";
import { call, choices, field, grid, money, Options, userChoices } from "./shared";
import { Baseline, Task, Milestone, PlanViews, statuses } from "./PlanViews";
type Line = {
  description: string;
  period: string;
  category: string;
  quantity: string;
  rate: string;
  taskId: string;
  task?: string;
  item: string;
  unit: string;
  amount?: string;
};
type Budget = { kind: string; lines: Line[]; total: string };
type EventRow = {
  kind: string;
  number: number;
  version: number;
  status: string;
  reason: string;
  actor: string;
  createdAt: string;
  snapshot: Budget | Baseline;
};
type Data = Baseline & {
  version: number;
  members: string[];
  files: { name: string; id: string; taskId?: string; milestoneId?: string }[];
  versions: EventRow[];
  projectStatus: string;
  changed: boolean;
  completion: number;
};
type Project = {
  id: string;
  plannedStart: string;
  plannedEnd: string;
  investment?: string;
  currency?: string;
  version: number;
};
type Props = { openPO:(id:string)=>void;row: Project; o: Options; permissions: string[]; children: ReactNode; refresh: () => void };
const date = () => new Date().toISOString().slice(0, 10);
type Submit = (action: string, data: object, file?: File) => Promise<void>;
const amount = (l: Line) => {
  try {
    return new Decimal(l.quantity || 0).times(l.rate || 0).toDP(2);
  } catch {
    return new Decimal(0);
  }
};
function BudgetEditor({
  data,
  row,
  o,
  submit,
  canEdit,
  dirty,
}: {
  data: Data;
  row: Project;
  o: Options;
  submit: Submit;
  canEdit: boolean;
  dirty: (v: boolean) => void;
}) {
  const events = data.versions.filter((e) => e.kind === "Budget");
  const approved = events.filter((e) => e.status === "Approved");
  const current = approved[0]?.snapshot as Budget | undefined;
  const currency = row.currency || o.currency;
  const blank = (): Line => ({
    category: o.data.categories[0],
    period: row.plannedStart.slice(0, 7),
    quantity: "1",
    unit: "",
    rate: "",
    item: "",
    description: "",
    taskId: "",
  });
  const [lines, set] = useState<Line[]>(current?.lines ?? [blank()]),
    [kind, mode] = useState("Budget"),
    [reason, note] = useState("");
  const update = (v: Line[]) => {
    dirty(true);
    set(v);
  };
  const edit = (i: number, v: Partial<Line>) => update(lines.map((l, j) => (j === i ? { ...l, ...v } : l)));
  const total = lines.reduce((v, l) => v.plus(amount(l)), new Decimal(0));
  return (
    <Stack gap={2}>
      <Stack direction="row" gap={3} flexWrap="wrap">
        {Object.entries({
          "Approved investment": row.investment,
          "Original budget": (approved[approved.length - 1]?.snapshot as Budget)?.total,
          "Current budget": current?.total,
        }).map(([key, v]) => (
          <Box key={key}>
            <Typography variant="caption">{key}</Typography>
            <Typography fontSize={19} fontWeight={750}>
              {v ? money(v, currency) : "Pending"}
            </Typography>
          </Box>
        ))}
      </Stack>
      {canEdit && events[0]?.status !== "Submitted" && (
        <>
          <Stack direction="row" alignItems="center" gap={2}>
            <Typography variant="h6" mr="auto">
              {current ? "Propose a revision" : "Initial budget"}
            </Typography>
            {current && (
              <TextField
                select
                label="Proposal"
                value={kind}
                onChange={(e) => mode(e.target.value)}
                sx={{ minWidth: 180 }}
              >
                <MenuItem value="Budget">Revision</MenuItem>
                <MenuItem value="Transfer">Category transfer</MenuItem>
              </TextField>
            )}
            <Button variant="outlined" onClick={() => update([...lines, blank()])}>
              + Add line
            </Button>
          </Stack>
          <Typography variant="body2">
            {kind === "Transfer"
              ? "Reallocate between categories without changing the approved total."
              : current
                ? "Approval replaces the current budget and preserves all earlier versions."
                : "Match the approved investment. Use a separate line for each month and category."}
          </Typography>
          {lines.map((l, i) => (
            <Paper
              key={i}
              variant="outlined"
              sx={{
                p: 2,
                display: "grid",
                gap: 1.5,
                gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(5,minmax(0,1fr))" },
              }}
            >
              {field("Category", l.category, (v) => edit(i, { category: v }), choices(o.data.categories))}
              {field(
                "WBS (optional)",
                l.taskId,
                (v) => edit(i, { taskId: v }),
                data.tasks.map((t) => ({ id: t.id, name: t.code + " " + t.name })),
              )}
              <TextField
                label="Period"
                type="month"
                value={l.period}
                onChange={(e) => edit(i, { period: e.target.value })}
                InputLabelProps={{ shrink: true }}
              />
              {field("Item / resource", l.item, (v) => edit(i, { item: v }))}
              {field("Description", l.description, (v) => edit(i, { description: v }))}
              {field("Quantity", l.quantity, (v) => edit(i, { quantity: v }))}
              {field("Unit", l.unit, (v) => edit(i, { unit: v }))}
              {field("Unit cost", l.rate, (v) => edit(i, { rate: v }))}
              <Typography fontWeight={700}>{money(amount(l).toFixed(2), currency)}</Typography>
              <Button
                disabled={lines.length === 1}
                color="error"
                onClick={() => update(lines.filter((_, j) => i !== j))}
              >
                Remove
              </Button>
            </Paper>
          ))}
          <Typography fontWeight={750}>Proposed total {money(total.toFixed(2), currency)}</Typography>
          {field("Budget justification", reason, (v) => {
            note(v);
            dirty(true);
          })}
          <Box>
            <Button
              variant="contained"
              disabled={!reason.trim()}
              onClick={() => submit("submit", { kind: "Budget", reason, budget: { kind, lines } })}
            >
              Submit budget
            </Button>
          </Box>
        </>
      )}
    </Stack>
  );
}
function Versions({
  events,
  submit,
  approve,
  o,
  currency,
}: {
  events: EventRow[];
  submit: Submit;
  approve: boolean;
  o: Options;
  currency: string;
}) {
  const [note, set] = useState("");
  const latest = events[0];
  const names = userChoices(o);
  return (
    <Stack gap={1.5}>
      <Typography variant="h6">Approval and version history</Typography>
      {!latest && <Typography color="text.secondary">No versions submitted.</Typography>}
      {events.map((e) => {
        const b = e.snapshot as Budget,
          s = e.snapshot as Baseline;
        return (
          <Paper variant="outlined" key={e.version} sx={{ p: 1.5 }}>
            <details open={e === latest}>
              <summary style={{ cursor: "pointer" }}>
                <b>
                  {e.kind} v{e.number} · {e.status}
                </b>{" "}
                · {names.find((v) => v.id === e.actor)?.name || "Inactive user"} ·{" "}
                {new Date(e.createdAt).toLocaleString()}
              </summary>
              <Typography my={1}>{e.reason}</Typography>
              {e.kind === "Budget" ? (
                <>
                  <Typography fontWeight={700}>
                    {b.kind} · {money(b.total, currency)}
                  </Typography>
                  {b.lines.map((l, i) => (
                    <Typography variant="body2" key={i}>
                      {l.period} · {l.task || "Project"} · {l.category} · {l.item} {l.description} ·{" "}
                      {l.quantity} {l.unit} × {l.rate} = {l.amount}
                    </Typography>
                  ))}
                </>
              ) : (
                <>
                  {s.tasks.map((t) => (
                    <Typography variant="body2" key={t.id}>
                      {t.code} · {t.name} · {t.start} — {t.end} · {t.hours}h · Weight {t.weight} · After{" "}
                      {t.predecessors.map((id) => s.tasks.find((v) => v.id === id)?.code).join(", ") || "—"}
                    </Typography>
                  ))}
                  {s.milestones.map((m) => (
                    <Typography variant="body2" key={m.id}>
                      ◆ {m.name} · {m.target} · {m.criteria}
                    </Typography>
                  ))}
                </>
              )}
            </details>
          </Paper>
        );
      })}
      {latest?.status === "Submitted" &&
        (latest.actor === o.userId ? (
          <Alert severity="info">Waiting for a different authorized reviewer.</Alert>
        ) : (
          approve && (
            <>
              {field("Review reason", note, set)}
              <Box>
                {["approve", "reject"].map((action) => (
                  <Button
                    key={action}
                    color={action === "approve" ? "primary" : "error"}
                    variant="outlined"
                    disabled={!note.trim()}
                    onClick={() => submit(action, { kind: latest.kind, reason: note })}
                  >
                    {action === "approve" ? "Approve" : "Reject"}
                  </Button>
                ))}
              </Box>
            </>
          )
        ))}
    </Stack>
  );
}
export function Planning({ openPO,row, o, permissions, children, refresh }: Props) {
  const location=useLocation(),go=useNavigate();
  const selected=screens.find(x=>x.plan&&projectPath(x,row.id)===location.pathname);
  const [tab, select] = useState(selected?.plan||"Overview"),
    [s, show] = useState<Data>(),
    [t, task] = useState<Task>(),
    [m, mark] = useState<Milestone>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    [note, set] = useState(""),
    [dirty, change] = useState(false);
  const path = "/master/" + row.id + "/plan";
  const start = row.plannedStart.slice(0, 10),
    end = row.plannedEnd.slice(0, 10);
  const can = (v: string) => permissions.includes(v);
  const financial = can("Projects:finance");
  const load = () =>
    call(path)
      .then(show)
      .catch((e) => fail(e.message));
  useEffect(() => {
    void load();
  }, [path]);
  const edit = !!s && ["Planned", "Active", "On Hold"].includes(s.projectStatus);
  const plan = edit && can("ProjectPlanning:edit");
  const close = () => {
    task(undefined);
    mark(undefined);
    fail("");
    set("");
  };
  const submit: Submit = async (action, data, file) => {
    if (!s || busy) return;
    if (
      ["submit", "approve", "reject", "accept", "return", "complete"].includes(action) &&
      !confirm("Confirm " + action + "?")
    )
      return;
    wait(true);
    fail("");
    try {
      if (file)
        await call(
          path + "?version=" + s.version + "&id=" + (m || t)?.id + "&name=" + encodeURIComponent(file.name),
          "POST",
          file,
        );
      else await call(path, "POST", { version: s.version, action, data });
      close();
      change(false);
      await load();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  };
  const tabs = [
    "Overview",
    "WBS",
    "Gantt",
    "Kanban",
    "Calendar",
    "Milestones",
    "Baselines",
    ...(financial ? ["Budget"] : []),
    ...(financial&&can("ProjectCosts:view")?[...(can("Purchase:view")?["Procurement"]:[]),"Costs"]:[]),
    ...(can("Projects:generate") && can("Projects:export") ? ["Planning reports"] : []),
  ];
  const members = userChoices(o).filter((u) => s?.members.includes(u.id));
  const user = (id: string) => members.find((v) => v.id === id)?.name || "Unassigned";
  const schedule = s?.versions.filter((v) => v.kind === "Schedule") ?? [];
  const base = schedule.find((v) => v.status === "Approved")?.snapshot as Baseline | undefined;
  const locked = schedule[0]?.status === "Submitted",
    editable = plan && !locked;
  const alert = error && (
    <Alert
      severity="error"
      action={
        <Button
          onClick={() => {
            close();
            void load();
          }}
        >
          Reload
        </Button>
      }
    >
      {error}
    </Alert>
  );
  const changeTask = (v: Partial<Task>) => t && task({ ...t, ...v });
  const changeMark = (v: Partial<Milestone>) => m && mark({ ...m, ...v });
  const newTask = () =>
    task({
      id: "",
      code: "",
      kind: "Task",
      name: "",
      assignee: "",
      department: "",
      description: "",
      priority: o.data.priorities[0],
      parentId: "",
      weight: 1,
      start,
      end,
      status: "Not Started",
      hours: "0",
      progress: 0,
      predecessors: [],
      parent: false,
      depth: 0,
      overdue: false,
    });
  const openMark = (v: Milestone) => {
    set("");
    mark(v);
  };
  const canProgress =
    edit && (plan || (can("ProjectTasks:edit") && (t?.assignee === o.userId || m?.owner === o.userId)));
  return (
    <>
      <Tabs
        variant="scrollable"
        scrollButtons="auto"
        value={tab}
        onChange={(_, v) => {
          if (dirty && !confirm("Discard the unsubmitted budget changes?")) return;
          if (v === "Overview" && s?.version !== row.version) refresh();
          change(false);
          close();
          const target=screens.find(x=>x.plan===v);
          if(target)go(projectPath(target,row.id));
          else if(v==="Overview")go("/projects/master/"+row.id);
          else select(v);
        }}
      >
        {tabs.map((v) => (
          <Tab key={v} value={v} label={v} />
        ))}
      </Tabs>
      {busy && <LinearProgress />}
      {!m && !t && alert}
      {s && (
        <Stack direction="row" alignItems="center" flexWrap="wrap" gap={2}>
          <Box flex="1 1 180px">
            <Typography fontWeight={700}>
              {s.tasks.length ? s.completion + "% complete" : "No tasks planned"}
            </Typography>
            <LinearProgress
              value={s.completion}
              variant="determinate"
              sx={{ borderRadius: 2, mt: 0.5, height: 6 }}
            />
          </Box>
          <Chip label={s.tasks.filter((x) => x.overdue && !x.parent).length + " overdue tasks"} />
          <Chip
            label={
              s.milestones.filter((x) => x.status === "Accepted").length +
              "/" +
              s.milestones.length +
              " milestones accepted"
            }
          />
          {base && (
            <Chip
              color={s.changed ? "warning" : "success"}
              label={s.changed ? "Schedule changed" : "Matches baseline"}
            />
          )}
          {editable && ["WBS", "Gantt", "Kanban", "Calendar"].includes(tab) && (
            <Button variant="contained" onClick={newTask}>
              Add task
            </Button>
          )}
          {editable && tab === "Milestones" && (
            <Button
              variant="contained"
              onClick={() =>
                openMark({
                  id: "",
                  code: "",
                  name: "",
                  target: end,
                  owner: "",
                  taskId: "",
                  description: "",
                  criteria: "",
                  deliverables: "",
                  status: "Open",
                  approval: true,
                })
              }
            >
              Add milestone
            </Button>
          )}
        </Stack>
      )}
      {tab === "Overview" && children}
      {["Procurement","Costs"].includes(tab)&&<Costing key={tab} openPO={openPO} projectId={row.id} permissions={permissions} userId={o.userId} procurement={tab==="Procurement"}/>}
      {s && (
        <>
          {["WBS", "Gantt", "Kanban", "Calendar"].includes(tab) &&
            (s.tasks.length || tab === "Calendar" ? (
              <PlanViews
                view={tab}
                start={start}
                end={end}
                tasks={s.tasks}
                milestones={s.milestones}
                base={base}
                user={user}
                open={task}
                mark={openMark}
              />
            ) : (
              <Alert severity="info">Add the first phase or task to build the schedule.</Alert>
            ))}
          {tab === "Budget" && (
            <>
              <BudgetEditor
                key={s.version}
                row={row}
                o={o}
                data={s}
                canEdit={edit && can("ProjectBudgets:edit")}
                submit={submit}
                dirty={change}
              />
              <Versions
                events={s.versions.filter((e) => e.kind === "Budget")}
                submit={submit}
                approve={edit && can("ProjectBudgets:approve")}
                o={o}
                currency={row.currency || o.currency}
              />
            </>
          )}
          {tab === "Baselines" && (
            <>
              {editable && (
                <Stack direction="row" gap={1}>
                  {field("Schedule reason", note, set)}
                  <Button
                    variant="contained"
                    sx={{ minWidth: 175 }}
                    disabled={!note.trim() || !s.tasks.length || (!!base && !s.changed)}
                    onClick={() => submit("submit", { kind: "Schedule", reason: note })}
                  >
                    Submit baseline
                  </Button>
                </Stack>
              )}
              <Versions
                events={schedule}
                submit={submit}
                approve={edit && can("ProjectPlanning:approve")}
                o={o}
                currency={o.currency}
              />
            </>
          )}
          {tab === "Milestones" && (
            <>
              {!s.milestones.length && <Typography>No milestones yet.</Typography>}
              {[...s.milestones].map((v) => (
                <Paper
                  key={v.id}
                  variant="outlined"
                  sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1.5, p: 1.5 }}
                >
                  <Button onClick={() => openMark(v)}>
                    {v.code} · {v.name}
                  </Button>
                  <Typography flex={1}>{user(v.owner)}</Typography>
                  <Typography
                    color={v.target < date() && v.status !== "Accepted" ? "error" : "text.secondary"}
                  >
                    Target {v.target}
                  </Typography>
                  {v.actual && <Typography>Actual {v.actual}</Typography>}
                  <Chip size="small" label={v.status} />
                </Paper>
              ))}
            </>
          )}
          {tab === "Planning reports" &&
            ["Schedule", "Gantt", "Milestones", ...(financial ? ["Budget"] : [])].map((r) => (
              <Stack key={r} direction="row" alignItems="center" gap={1} flexWrap="wrap">
                <Typography fontWeight={700} mr="auto">
                  {r === "Budget" ? "Current approved budget" : r}
                </Typography>
                {r === "Budget" && !s.versions.some((v) => v.kind === "Budget" && v.status === "Approved")
                  ? "No approved budget"
                  : Object.entries({ pdf: "PDF", xlsx: "Excel", print: "Print" }).map(([f, label]) => (
                      <Button
                        key={f}
                        variant="outlined"
                        target={f === "print" ? "_blank" : undefined}
                        rel="noopener"
                        href={"/api/projects" + path + "?report=" + r + "&format=" + f}
                      >
                        {label}
                      </Button>
                    ))}
              </Stack>
            ))}
          <Dialog open={!!t || !!m} onClose={close} fullWidth maxWidth="md">
            <DialogTitle>{t ? t.code || "New task" : m?.code || "New milestone"}</DialogTitle>
            <DialogContent>
              <Stack gap={2} pt={1}>
                {t && (
                  <>
                    <Box
                      component="fieldset"
                      disabled={!editable || busy}
                      sx={{
                        ...grid,
                        m: 0,
                        p: 0,
                        border: 0,
                        minWidth: 0,
                        pointerEvents: editable ? "auto" : "none",
                      }}
                    >
                      {field("Task name", t.name, (name) => changeTask({ name }))}
                      {field(
                        "Type",
                        t.kind,
                        (kind) => changeTask({ kind }),
                        choices(["Phase", "Task", "Work package", "Deliverable"]),
                      )}
                      {field(
                        "Parent",
                        t.parentId,
                        (parentId) => changeTask({ parentId }),
                        s.tasks
                          .filter((a) => a.id !== t.id)
                          .map((a) => ({ id: a.id, name: a.code + " · " + a.name })),
                      )}
                      {field("Assigned member", t.assignee, (assignee) => changeTask({ assignee }), members)}
                      {field("Planned start", t.start, (start) => changeTask({ start }), undefined, "date")}
                      {field("Planned finish", t.end, (end) => changeTask({ end }), undefined, "date")}
                      {field(
                        "Department",
                        t.department,
                        (department) => changeTask({ department }),
                        choices(o.data.departments),
                      )}
                      {field(
                        "Priority",
                        t.priority,
                        (priority) => changeTask({ priority }),
                        choices(o.data.priorities),
                      )}
                      {field(
                        "Task weight",
                        String(t.weight),
                        (weight) => changeTask({ weight: +weight }),
                        undefined,
                        "number",
                      )}
                      {field("Estimated hours", t.hours, (hours) => changeTask({ hours }))}
                      {financial &&
                        field("Estimated cost", t.estimate ?? "0", (estimate) => changeTask({ estimate }))}
                      {!t.parent && (
                        <TextField
                          select
                          label="Predecessors · finish to start"
                          SelectProps={{ multiple: true }}
                          value={t.predecessors}
                          onChange={(e) =>
                            changeTask({
                              predecessors:
                                typeof e.target.value === "string"
                                  ? e.target.value.split(",")
                                  : e.target.value,
                            })
                          }
                        >
                          {s.tasks
                            .filter((a) => a.id !== t.id && !a.parent)
                            .map((a) => (
                              <MenuItem key={a.id} value={a.id}>
                                {a.code} · {a.name}
                              </MenuItem>
                            ))}
                        </TextField>
                      )}
                      {field(
                        "Description",
                        t.description,
                        (description) => changeTask({ description }),
                        undefined,
                        "text",
                        true,
                      )}
                    </Box>
                    {editable && (
                      <Box>
                        <Button
                          disabled={busy || !t.name.trim()}
                          variant="contained"
                          onClick={() => submit("task", t)}
                        >
                          Save task
                        </Button>
                      </Box>
                    )}
                    {t.id && (
                      <>
                        <Typography variant="h6">
                          Progress · {t.status} · {t.progress}%
                        </Typography>
                        {t.parent ? (
                          <Typography>Progress is calculated from weighted children.</Typography>
                        ) : canProgress ? (
                          <>
                            <Box sx={grid}>
                              {field(
                                "Task status",
                                t.status,
                                (status) =>
                                  changeTask({
                                    status,
                                    progress:
                                      status === "Completed"
                                        ? 100
                                        : status === "Not Started"
                                          ? 0
                                          : t.progress,
                                    actualStart: t.actualStart || date(),
                                    actualEnd: status === "Completed" ? t.actualEnd || date() : "",
                                  }),
                                choices(plan ? statuses : statuses.slice(0, -1)),
                              )}
                              {field(
                                "Completion %",
                                String(t.progress),
                                (v) => changeTask({ progress: +v }),
                                undefined,
                                "number",
                              )}
                              {field(
                                "Actual start",
                                t.actualStart || "",
                                (actualStart) => changeTask({ actualStart }),
                                undefined,
                                "date",
                              )}
                              {field(
                                "Actual finish",
                                t.actualEnd || "",
                                (actualEnd) => changeTask({ actualEnd }),
                                undefined,
                                "date",
                              )}
                              {field("Progress comment", t.comment || "", (comment) =>
                                changeTask({ comment }),
                              )}
                            </Box>
                            <Box>
                              <Button
                                disabled={busy}
                                variant="outlined"
                                onClick={() => submit("progress", t)}
                              >
                                Save progress
                              </Button>
                            </Box>
                          </>
                        ) : (
                          <Typography>{t.comment}</Typography>
                        )}
                      </>
                    )}
                  </>
                )}
                {m && (
                  <>
                    <Box
                      component="fieldset"
                      disabled={!editable || m.status !== "Open" || busy}
                      sx={{
                        ...grid,
                        m: 0,
                        p: 0,
                        border: 0,
                        minWidth: 0,
                        pointerEvents: editable && m.status === "Open" ? "auto" : "none",
                      }}
                    >
                      {field("Milestone name", m.name, (name) => changeMark({ name }))}
                      {field("Responsible member", m.owner, (owner) => changeMark({ owner }), members)}
                      {field("Target date", m.target, (target) => changeMark({ target }), undefined, "date")}
                      {field(
                        "Related task",
                        m.taskId,
                        (taskId) => changeMark({ taskId }),
                        s.tasks.map((v) => ({ id: v.id, name: v.code + " · " + v.name })),
                      )}
                      {field("Description", m.description, (description) => changeMark({ description }))}
                      {field("Acceptance criteria", m.criteria, (criteria) => changeMark({ criteria }))}
                      {field("Deliverables", m.deliverables, (deliverables) => changeMark({ deliverables }))}
                      <FormControlLabel
                        label="Independent sign-off required"
                        control={
                          <Checkbox
                            checked={m.approval}
                            onChange={(e) => changeMark({ approval: e.target.checked })}
                          />
                        }
                      />
                    </Box>
                    {editable && m.status === "Open" && (
                      <Box>
                        <Button
                          variant="contained"
                          disabled={busy || !m.name || !m.owner || !m.criteria}
                          onClick={() => submit("milestone", m)}
                        >
                          Save milestone
                        </Button>
                      </Box>
                    )}
                    {m.status === "Open" && m.id && canProgress && (
                      <>
                        {field(
                          "Actual completion date",
                          m.actual ?? date(),
                          (actual) => changeMark({ actual }),
                          undefined,
                          "date",
                        )}
                        {field("Completion evidence", m.evidence || "", (evidence) =>
                          changeMark({ evidence }),
                        )}
                        <Button
                          disabled={busy || !m.evidence}
                          onClick={() =>
                            submit("complete", { id: m.id, evidence: m.evidence, actual: m.actual ?? date() })
                          }
                        >
                          Complete milestone
                        </Button>
                      </>
                    )}
                    {m.status !== "Open" && (
                      <Typography>
                        {m.status} · {m.evidence} · {m.actual}
                      </Typography>
                    )}
                    {m.signedBy && (
                      <Typography>
                        Reviewed by {user(m.signedBy)} · {m.decision}
                      </Typography>
                    )}
                    {m.status === "Awaiting approval" &&
                      edit &&
                      can("ProjectMilestones:approve") &&
                      m.submittedBy !== o.userId && (
                        <>
                          {field("Review comment", note, set)}
                          <Stack direction="row" gap={1}>
                            <Button
                              disabled={busy}
                              variant="contained"
                              onClick={() => submit("accept", { id: m.id, evidence: note })}
                            >
                              Accept
                            </Button>
                            <Button
                              disabled={!note.trim() || busy}
                              onClick={() => submit("return", { id: m.id, evidence: note })}
                            >
                              Return
                            </Button>
                          </Stack>
                        </>
                      )}
                  </>
                )}
                {(t?.id || m?.id) && (
                  <>
                    {s.files
                      .filter((f) => (t ? f.taskId === t.id : f.milestoneId === m?.id))
                      .map((f) => (
                        <a key={f.id} href={"/api/projects" + path + "/files/" + f.id}>
                          {f.name}
                        </a>
                      ))}
                    {can("Projects:upload") && canProgress && (!m || m.status === "Open") && (
                      <Box>
                        <Button component="label" disabled={busy}>
                          Attach PDF or image
                          <input
                            type="file"
                            hidden
                            accept=".pdf,.png,.jpg,.jpeg"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                if (f.size > 5242880) fail("Maximum 5 MB.");
                                else void submit("file", {}, f);
                              }
                              e.target.value = "";
                            }}
                          />
                        </Button>
                      </Box>
                    )}
                  </>
                )}
                {alert}
                <Button disabled={busy} onClick={close}>
                  Close
                </Button>
              </Stack>
            </DialogContent>
          </Dialog>
        </>
      )}
    </>
  );
}
