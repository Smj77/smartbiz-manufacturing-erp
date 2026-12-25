import {useNavigate} from "react-router-dom";
import {projectPath,screens,type Screen} from "../../navigation/registry";
import { Planning } from "./Planning";
import { useState, useEffect } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  FormControlLabel,
  LinearProgress,
  Paper,
  Stack,
  Tab,
  Tabs,
  Typography,
  Table,
  TableHead,
  TableCell,
  TableBody,
  TableRow,
  TableContainer,
} from "@mui/material";
import { Options, call, choices, field, grid, money, userChoices, Report } from "./shared";
import { Configuration } from "./Configuration";
import { Wizard, type RecordData } from "./Wizard";

type Props = { screen?:Screen; openPO?:(id:string)=>void;linked?: string; permissions: string[]; settings?: boolean; onDirty?: (b: boolean) => void };
type Row = {
  id: string;
  code?: string;
  number?: string;
  name: string;
  type: string;
  department: string;
  manager: string;
  amount?: string;
  investment?: string;
  currency?: string;
  status: string;
  revision: number;
};
type Dashboard = {
  groups: { status: string; _count: number }[];
  pending: number;
  inbox: number;
  overdue: number;
  overdueMilestones:number;
  progress:{id:string;code:string;name:string;plannedEnd:string;completion:number|null}[];
  budgets:{currency:string;total:string}[];
  costs:{currency:string;_sum:{actual:string;commitment:string}}[];
  funds: { currency: string; _sum: { investment: string } }[];
  upcoming: { name: string; plannedStart: string; code: string }[];
};
const transitions: Record<string, string[]> = {
  Planned: ["Active", "Cancelled"],
  Active: ["On Hold", "Completed", "Cancelled"],
  "On Hold": ["Active", "Cancelled"],
  Completed: ["Active"],
};
function DashboardView({
  data,
  finance,
  open,
}: {
  data: Dashboard;
  finance: boolean;
  open: (s: string,id?:string) => void;
}) {
  const total = data.groups.reduce((n, g) => n + g._count, 0);
  const count = (status: string) => data.groups.find((g) => g.status === status)?._count ?? 0;
  return (
    <Stack gap={2}>
      <Box sx={{ display: "grid", gap: 1.5, gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))" }}>
        {Object.entries({
          "Total projects": total,
          Active: count("Active"),
          Completed: count("Completed"),
          "On Hold": count("On Hold"),
          Cancelled: count("Cancelled"),
          Overdue: data.overdue,
          "Late milestones": data.overdueMilestones,
          ...(finance ? { "Pending approvals": data.pending } : {}),
        }).map(([label, value]) => (
          <Paper
            key={label}
            variant="outlined"
            sx={{
              p: 2,
              borderTop: "3px solid",
              borderTopColor: ["Overdue","Late milestones"].includes(label) && value ? "#b65019" : "#007c7a",
            }}
          >
            <Typography variant="body2">{label}</Typography>
            <Typography fontWeight={800} fontSize={25}>
              {value}
            </Typography>
          </Paper>
        ))}
      </Box>
      {finance && (
        <Stack direction="row" alignItems="center" gap={2} flexWrap="wrap">
          <Typography fontWeight={700}>Approved project investment</Typography>
          {data.funds.length
            ? data.funds.map((f) => <Chip key={f.currency} label={money(f._sum.investment, f.currency)} />)
            : "No approved investments yet"}
          {data.budgets.map(b=><Chip key={"budget"+b.currency} label={"Approved budget "+money(b.total,b.currency)}/>)}
          {data.costs.map(c=><Chip key={"cost"+c.currency} label={"Actual "+money(c._sum.actual,c.currency)+" / Committed "+money(c._sum.commitment,c.currency)}/>)}
          {data.inbox > 0 && (
            <Button variant="contained" onClick={() => open("Approvals")}>
              {data.inbox} pending for your roles
            </Button>
          )}
        </Stack>
      )}
      <Stack direction="row" gap={1} flexWrap="wrap">
        <Button variant="outlined" onClick={()=>open("Project Master")}>Browse projects</Button>
        {finance&&<Button variant="outlined" onClick={()=>open("Proposals")}>Review proposals</Button>}
      </Stack>
      {!!data.progress.length&&<Paper variant="outlined" sx={{p:2}}>
        <Typography variant="h6">Project progress</Typography>
        <Typography variant="body2" color="text.secondary">Up to five open projects by planned end date. Progress uses the planning task weights.</Typography>
        {data.progress.map(p=><Box key={p.id} mt={1.5}>
          <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
            <Button sx={{p:0,textAlign:"left",overflowWrap:"anywhere"}} onClick={()=>open("Project Master",p.id)}>{p.code} / {p.name}</Button>
            <Typography variant="caption" sx={{ml:"auto"}}>Due {p.plannedEnd.slice(0,10)}</Typography>
            <Typography fontWeight={700}>{p.completion===null?"No tasks":p.completion.toFixed(1)+"%"}</Typography>
          </Stack>
          {p.completion!==null&&<LinearProgress aria-label={p.code+" completion"} variant="determinate" value={p.completion}
            sx={{height:6,borderRadius:1,mt:.5,"& .MuiLinearProgress-bar":{bgcolor:"#00827e"}}}/>}
        </Box>)}
      </Paper>}
      <Box sx={grid}>
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="h6" mb={1}>
            Project status
          </Typography>
          {total === 0 && <Typography color="text.secondary">No projects match these filters.</Typography>}
          {data.groups.map((g) => (
            <Box key={g.status} mb={1.5}>
              <Typography variant="body2">
                {g.status} · {g._count}
              </Typography>
              <LinearProgress
                sx={{
                  height: 8,
                  borderRadius: 1,
                  mt: 0.5,
                  "& .MuiLinearProgress-bar": { bgcolor: "#00827e" },
                }}
                variant="determinate"
                value={(g._count * 100) / total}
              />
            </Box>
          ))}
        </Paper>
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography variant="h6" mb={1}>
            Upcoming starts
          </Typography>
          {data.upcoming.length ? (
            data.upcoming.map((p) => (
              <Typography key={p.code}>
                {p.plannedStart.slice(0, 10)} · {p.name}
              </Typography>
            ))
          ) : (
            <Typography color="text.secondary">No upcoming starts.</Typography>
          )}
        </Paper>
      </Box>
    </Stack>
  );
}
type Master = Row & {
  version: number;
  source: string;
  plannedStart: string;
  plannedEnd: string;
  actualStart?: string;
  actualEnd?: string;
  overview: string;
  scope: string;
  objectives: string;
  deliverables: string;
  priority: string;
  billing: string;
  location: string;
  sponsor: string;
  customerName?: string;
  manage: boolean;
  members: { userId: string }[];
  activity: {
    actorUserId: string;
    action: string;
    createdAt: string;
    details: { reason?: string; status?: string };
  }[];
};
function MasterView({openPO,
  permissions,
  row,
  o,
  back,
  refresh,
}: {
  permissions: string[];
  openPO:(id:string)=>void;row: Master;
  o: Options;
  back: () => void;
  refresh: () => void;
}) {
  const [ids, members] = useState(row.members.map((m) => m.userId)),
    [status, set] = useState(""),
    [reason, note] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const name = (id: string) => o.users.find((u) => u.id === id)?.fullName ?? "Inactive user";
  return (
    <Stack gap={2}>
      <Stack direction="row" flexWrap="wrap" alignItems="center" gap={1}>
        <Button onClick={back}>‹ Project Master</Button>
        <Typography fontWeight={750} fontSize={18}>
          {row.code} · {row.name}
        </Typography>
        <Chip label={row.status} />
      </Stack>
      <Planning openPO={openPO} row={row} o={o} permissions={permissions} refresh={refresh}>
        <Box sx={grid}>
          {Object.entries({
            Proposal: row.source + " · Rev " + row.revision,
            Type: row.type,
            Department: row.department,
            Manager: name(row.manager),
            Sponsor: name(row.sponsor),
            Priority: row.priority,
            Customer: row.customerName,
            Billing: row.billing,
            Location: row.location,
            Investment: row.investment && money(row.investment, row.currency!),
            Planned: row.plannedStart.slice(0, 10) + " to " + row.plannedEnd.slice(0, 10),
            Actual: row.actualStart
              ? row.actualStart.slice(0, 10) + (row.actualEnd ? " to " + row.actualEnd.slice(0, 10) : "")
              : "",
            Overview: row.overview,
            Objectives: row.objectives,
            Scope: row.scope,
            Deliverables: row.deliverables,
          }).map(
            ([k, v]) =>
              v && (
                <Box key={k}>
                  <Typography variant="caption">{k}</Typography>
                  <Typography sx={{ whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{v}</Typography>
                </Box>
              ),
          )}
        </Box>
        <Typography variant="h6">Members</Typography>
        <Box>
          {o.users
            .filter((u) => row.manage || ids.includes(u.id))
            .map((u) => (
              <FormControlLabel
                key={u.id}
                label={u.fullName}
                control={
                  <Checkbox
                    disabled={!row.manage || [row.manager, row.sponsor].includes(u.id)}
                    checked={ids.includes(u.id)}
                    onChange={(e) =>
                      members(e.target.checked ? [...ids, u.id] : ids.filter((id) => id !== u.id))
                    }
                  />
                }
              />
            ))}
        </Box>
        {row.manage && transitions[row.status] && (
          <>
            <Box sx={grid}>
              {field("Change status", status, set, choices(transitions[row.status]))}
              {field("Reason for changes", reason, note)}
            </Box>
            <Button
              disabled={busy || !reason.trim()}
              variant="outlined"
              onClick={async () => {
                if (!confirm("Apply the selected status and membership changes?")) return;
                wait(true);
                try {
                  await call("/master/" + row.id, "PATCH", {
                    version: row.version,
                    members: ids,
                    status: status || undefined,
                    reason,
                  });
                  refresh();
                } catch (e) {
                  fail((e as Error).message);
                } finally {
                  wait(false);
                }
              }}
            >
              Save changes
            </Button>
          </>
        )}
        {error && <Alert severity="error">{error}</Alert>}
        <Typography variant="h6">Activity history</Typography>
        {row.activity.map((a) => (
          <Typography key={a.createdAt}>
            {new Date(a.createdAt).toLocaleString()} · {name(a.actorUserId)} · {a.action} {a.details?.status}{" "}
            {a.details?.reason}
          </Typography>
        ))}
      </Planning>
    </Stack>
  );
}

export function ProjectModule({ screen,openPO,linked, permissions, settings, onDirty }: Props) {
  const can = (s: string) => permissions.includes("Projects:" + s);
  const [o, options] = useState<Options>(),
    [error, fail] = useState(""),
    [busy, wait] = useState(false),
    tab = settings ? "Configuration" : screen?.project || "Dashboard",
    [filters, filter] = useState<Record<string, string>>({}),
    [page, paginate] = useState(1),
    [tick, reload] = useState(0);
  const [result, show] = useState<{ rows: Row[]; total: number }>(),
    [dash, chart] = useState<Dashboard>(),
    id = linked ?? "",
    [record, detail] = useState<Master | RecordData>(),
    [dirty, mark] = useState(false);
  const [saved, setSaved] = useState(false);
  const tabs = [
    "Dashboard",
    ...(can("finance") ? ["Proposals", "Approvals"] : []),
    "Project Master",
    ...(can("generate") && can("finance") ? ["Reports"] : []),
    ...(can("configure") ? ["Configuration"] : []),
  ];
  const master = tab === "Project Master";
  const path = master ? "/master" : tab === "Dashboard" ? "/dashboard" : "/proposals";
  const q = new URLSearchParams({
    ...Object.fromEntries(Object.entries(filters).filter(([, v]) => !!v)),
    page: String(page),
    ...(tab === "Approvals" ? { inbox: "1" } : {}),
  }).toString();
  const changeDirty = (v: boolean) => {
    mark(v);
    onDirty?.(v);
  };
  const go=useNavigate();
  function navigate(target:string,newId=""){
    const destination=target===tab&&screen?screen:screens.find(s=>s.project===target);
    if(destination)go(projectPath(destination,newId));
  }
  useEffect(() => {
    let active = true;
    call("/options")
      .then((v) => {
        if (active) options(v);
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [saved]);
  useEffect(() => {
    const leave = (e: BeforeUnloadEvent) => {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [dirty]);
  useEffect(() => {
    if (tab === "Configuration" || id === "new") {
      wait(false);
      return;
    }
    let active = true;
    wait(true);
    fail("");
    const timer = setTimeout(
      () =>
        call(path + (id ? "/" + id : "?" + q))
          .then((v) => {
            if (active) {
              if (id) detail(v);
              else if (tab === "Dashboard") chart(v);
              else show(v);
            }
          })
          .catch((e) => {
            if (active) fail(e.message);
          })
          .finally(() => {
            if (active) wait(false);
          }),
      180,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [tab, q, id, tick, path]);
  const setFilter = (key: string) => (v: string) => {
    paginate(1);
    filter({ ...filters, [key]: v });
  };
  return (
    <Card variant="outlined">
      <CardContent>
        <Stack gap={2}>
          {!settings && (
            <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
              <Tabs
                sx={{ flex: "1 1 300px" }}
                variant="scrollable"
                scrollButtons="auto"
                value={tab}
                onChange={(_, v) => navigate(v)}
              >
                {tabs.map((t) => (
                  <Tab key={t} label={t} value={t} />
                ))}
              </Tabs>
              {can("create") && can("finance") && !id && (
                <Button variant="contained" onClick={() => navigate("Proposals", "new")}>
                  New proposal
                </Button>
              )}
            </Stack>
          )}
          {screen?.plan&&!id&&<Alert severity="info">Select a project to open {screen.label}.</Alert>}
          {error && <Alert severity="error">{error}</Alert>}
          {busy && <LinearProgress />}
          {o && tab === "Configuration" && (
            <>
              {saved && <Alert severity="success">Configuration saved.</Alert>}
              <Configuration
                key={o.version}
                o={o}
                reload={() => {
                  setSaved(true);
                  call("/options")
                    .then(options)
                    .catch((e) => fail(e.message));
                }}
              />
            </>
          )}
          {o && tab !== "Configuration" && !id && (
            <>
              <Box
                sx={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(145px,1fr))", gap: 1.25 }}
              >
                {field("Search", filters.q, setFilter("q"))}
                {field("Project type", filters.type, setFilter("type"), choices(o.data.types))}
                {field(
                  "Department",
                  filters.department,
                  setFilter("department"),
                  choices(o.data.departments),
                )}
                {field("Project manager", filters.manager, setFilter("manager"), userChoices(o))}
                {field(
                  "Status",
                  filters.status,
                  setFilter("status"),
                  choices(
                    master || tab === "Dashboard"
                      ? ["Planned", "Active", "On Hold", "Completed", "Closed", "Cancelled"]
                      : [
                          "Draft",
                          "Submitted",
                          "Under Review",
                          "Approved",
                          "Returned",
                          "Rejected",
                          "Withdrawn",
                        ],
                  ),
                )}
                {field("Created from", filters.from, setFilter("from"), undefined, "date")}
                {field("Created through", filters.to, setFilter("to"), undefined, "date")}
              </Box>
              {tab === "Dashboard" && dash && (
                <DashboardView data={dash} finance={can("finance")} open={navigate} />
              )}
              {tab !== "Dashboard" && result && (
                <>
                  <Stack direction="row" flexWrap="wrap" alignItems="center" gap={1}>
                    <Typography fontWeight={700} mr="auto">
                      {result.total} {master ? "projects" : "proposals"}
                    </Typography>
                    <Button
                      onClick={() => {
                        filter({});
                        paginate(1);
                      }}
                    >
                      Clear filters
                    </Button>
                    <Button onClick={() => reload((t) => t + 1)}>Refresh</Button>
                    {can("export") && (
                      <Button variant="outlined" href={"/api/projects" + path + "?" + q + "&export=1"}>
                        Export Excel
                      </Button>
                    )}
                  </Stack>
                  <TableContainer>
                    <Table size="small">
                      <TableHead>
                        <TableRow>
                          <TableCell>Reference</TableCell>
                          {["name", "status"].map((k) => (
                            <TableCell key={k}>
                              <Button
                                size="small"
                                onClick={() => {
                                  filter({
                                    ...filters,
                                    sort: k,
                                    direction: filters.direction === "asc" ? "desc" : "asc",
                                  });
                                  paginate(1);
                                }}
                              >
                                {k === "name" ? "Project" : "Status"} ↕
                              </Button>
                            </TableCell>
                          ))}
                          <TableCell>Department</TableCell>
                          <TableCell>Manager</TableCell>
                          {can("finance") && <TableCell align="right">Investment</TableCell>}
                          {tab === "Reports" && <TableCell>Reports</TableCell>}
                        </TableRow>
                      </TableHead>
                      <TableBody>
                        {result.rows.map((r) => (
                          <TableRow hover key={r.id}>
                            <TableCell>
                              <Button onClick={() => navigate(tab,r.id)}>{r.code ?? r.number}</Button>
                            </TableCell>
                            <TableCell>{r.name}</TableCell>
                            <TableCell>
                              <Chip
                                size="small"
                                label={r.status}
                                color={["Approved", "Active"].includes(r.status) ? "success" : "default"}
                              />
                            </TableCell>
                            <TableCell>{r.department}</TableCell>
                            <TableCell>{o.users.find((u) => u.id === r.manager)?.fullName}</TableCell>
                            {can("finance") && (
                              <TableCell align="right">
                                {money(r.investment ?? r.amount ?? "0", r.currency ?? o.currency)}
                              </TableCell>
                            )}
                            {tab === "Reports" && (
                              <TableCell>
                                <Report id={r.id} revision={r.revision} exportable={can("export")} />
                              </TableCell>
                            )}
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </TableContainer>
                  {!result.total && <Typography color="text.secondary">No matching records.</Typography>}
                  <Stack direction="row" justifyContent="flex-end" alignItems="center">
                    <Button disabled={page <= 1} onClick={() => paginate(page - 1)}>
                      Previous
                    </Button>
                    {page}
                    <Button disabled={page * 20 >= result.total} onClick={() => paginate(page + 1)}>
                      Next
                    </Button>
                  </Stack>
                </>
              )}
            </>
          )}
          {o &&
            id &&
            (record || id === "new") &&
            (record && "members" in record ? (
              <MasterView openPO={openPO!}
                permissions={permissions}
                key={record.version}
                o={o}
                row={record}
                back={() => navigate(tab)}
                refresh={() => reload((t) => t + 1)}
              />
            ) : (
              <Wizard
                key={id}
                o={o}
                initial={record}
                can={can}
                onChange={() => window.dispatchEvent(new Event("project-update"))}
                onDirty={changeDirty}
                onBack={() => navigate(tab)}
              />
            ))}
        </Stack>
      </CardContent>
    </Card>
  );
}
