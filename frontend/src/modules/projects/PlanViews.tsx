import { useState } from "react";
import {
  Box,
  Button,
  Chip,
  LinearProgress,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
export const statuses = ["Not Started", "In Progress", "On Hold", "Blocked", "Completed", "Cancelled"];
export type Task = {
  id: string;
  code: string;
  name: string;
  kind: string;
  description: string;
  parentId: string;
  assignee: string;
  priority: string;
  department: string;
  start: string;
  end: string;
  hours: string;
  weight: number;
  estimate?: string;
  progress: number;
  status: string;
  actualStart?: string;
  actualEnd?: string;
  comment?: string;
  predecessors: string[];
  depth: number;
  parent: boolean;
  overdue: boolean;
};
export type Milestone = {
  id: string;
  code: string;
  name: string;
  owner: string;
  taskId: string;
  description: string;
  criteria: string;
  deliverables: string;
  approval: boolean;
  target: string;
  status: string;
  actual?: string;
  evidence?: string;
  signedBy?: string;
  decision?: string;
  submittedBy?: string;
};
export type Baseline = { tasks: Task[]; milestones: Milestone[] };
type Props = {
  view: string;
  start: string;
  end: string;
  tasks: Task[];
  milestones: Milestone[];
  base?: Baseline;
  user: (id: string) => string;
  open: (task: Task) => void;
  mark: (m: Milestone) => void;
};
const day = 86400000;
const fmt = (n: number) =>
  new Date(n).toLocaleDateString("en-IN", { month: "short", day: "numeric", timeZone: "UTC" });
const tint = (t: Task) =>
  t.status === "Completed"
    ? "#087864"
    : t.overdue || t.status === "Blocked"
      ? "#b54723"
      : t.status === "Cancelled"
        ? "#687887"
        : "#1769c2";
export function PlanViews({ view, start, end, tasks, milestones, base, user, open, mark }: Props) {
  const [month, setMonth] = useState(start.slice(0, 7)),
    [scale, zoom] = useState(1),
    [folded, fold] = useState<string[]>([]);
  const rows = tasks.filter((t) => {
    let node = t;
    while (node.parentId) {
      if (folded.includes(node.parentId)) return false;
      node = tasks.find((n) => n.id === node.parentId)!;
    }
    return true;
  });
  const leaf = tasks.filter((t) => !t.parent);
  const total = Date.parse(end) - Date.parse(start) + day;
  const pos = (date: string) => ((Date.parse(date) - Date.parse(start)) / total) * 100;
  const title = (t: Task) => (
    <Button
      sx={{
        textAlign: "left",
        justifyContent: "start",
        fontWeight: t.parent ? 800 : 600,
        overflowWrap: "anywhere",
        p: 0.5,
      }}
      onClick={() => open(t)}
    >
      {t.code} · {t.name}
    </Button>
  );
  if (view === "Calendar") {
    const first = Date.parse(month + "-01"),
      offset = new Date(first).getUTCDay();
    return (
      <Stack gap={1}>
        <TextField
          type="month"
          label="Calendar month"
          value={month}
          onChange={(e) => {
            if (e.target.value) setMonth(e.target.value);
          }}
          sx={{ maxWidth: 220 }}
        />
        <Box sx={{ overflowX: "auto" }}>
          <Box
            sx={{
              display: "grid",
              gridTemplateColumns: "repeat(7,minmax(115px,1fr))",
              minWidth: 805,
              gap: "1px",
              bgcolor: "divider",
              p: "1px",
            }}
          >
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((n) => (
              <Typography key={n} bgcolor="#eef4fa" p={0.75} fontWeight={700}>
                {n}
              </Typography>
            ))}
            {Array.from({ length: 42 }, (_, i) => {
              const date = new Date(first + (i - offset) * day).toISOString().slice(0, 10);
              return (
                <Box
                  key={date}
                  sx={{ bgcolor: date.startsWith(month) ? "white" : "#f5f7fa", p: 0.75, minHeight: 80 }}
                >
                  <Typography variant="caption">{fmt(Date.parse(date))}</Typography>
                  {leaf
                    .filter((t) => t.start <= date && t.end >= date)
                    .map((t) => (
                      <Button
                        key={t.id}
                        fullWidth
                        sx={{
                          color: tint(t),
                          bgcolor: "#eff6fb",
                          fontSize: 12,
                          justifyContent: "start",
                          p: 0.25,
                          mt: 0.25,
                        }}
                        onClick={() => open(t)}
                      >
                        {t.code} {t.name}
                      </Button>
                    ))}
                  {milestones
                    .filter((m) => m.target === date)
                    .map((m) => (
                      <Button key={m.id} onClick={() => mark(m)} sx={{ color: "#75549c", p: 0 }}>
                        ◆ {m.name}
                      </Button>
                    ))}
                </Box>
              );
            })}
          </Box>
        </Box>
      </Stack>
    );
  }
  if (view === "Kanban")
    return (
      <Stack direction="row" gap={1} sx={{ overflowX: "auto", pb: 2 }}>
        {statuses.map((status) => {
          const items = leaf.filter((t) => t.status === status);
          return (
            <Box key={status} sx={{ bgcolor: "#edf2f7", borderRadius: 1, p: 1, minWidth: 205, flex: 1 }}>
              <Typography fontWeight={700} mb={1}>
                {status} · {items.length}
              </Typography>
              {items.map((t) => (
                <Paper key={t.id} variant="outlined" sx={{ p: 1, mb: 1, borderTop: "3px solid " + tint(t) }}>
                  {title(t)}
                  <Typography variant="body2">
                    {user(t.assignee)} · {t.progress}%
                  </Typography>
                  <LinearProgress variant="determinate" value={t.progress} sx={{ my: 1 }} />
                  <Typography variant="caption" color={t.overdue ? "error" : "text.secondary"}>
                    {t.overdue ? "Overdue" : "Due"} {t.end}
                  </Typography>
                </Paper>
              ))}
            </Box>
          );
        })}
      </Stack>
    );
  if (view === "Gantt") {
    const bar = (a: string, b: string) => ({
      position: "absolute",
      left: pos(a) + "%",
      width: Math.max(0.25, ((Date.parse(b) - Date.parse(a) + day) / total) * 100) + "%",
      minWidth: 3,
    });
    return (
      <Stack gap={1}>
        <Stack direction="row" flexWrap="wrap" gap={1} alignItems="center">
          <Typography variant="body2" mr="auto">
            Dark fill shows progress · Grey is the approved baseline · Diamonds mark milestones
          </Typography>
          <Button disabled={scale === 1} onClick={() => zoom(scale - 1)}>
            Zoom out
          </Button>
          <Button disabled={scale >= 5} onClick={() => zoom(scale + 1)}>
            Zoom in
          </Button>
        </Stack>
        <Box sx={{ overflow: "auto", border: "1px solid", borderColor: "divider", borderRadius: 1 }}>
          <Box sx={{ display: "grid", gridTemplateColumns: "245px 1fr", minWidth: 245 + 650 * scale }}>
            <Box sx={{ p: 1, bgcolor: "#06375e", color: "white", position: "sticky", left: 0, zIndex: 2 }}>
              Work breakdown
            </Box>
            <Box
              sx={{
                display: "flex",
                justifyContent: "space-between",
                p: 1,
                bgcolor: "#06375e",
                color: "white",
              }}
            >
              {Array.from({ length: 7 * scale + 1 }, (_, i) => (
                <span key={i}>
                  {fmt(Date.parse(start) + Math.round((i * (total / day - 1)) / (7 * scale)) * day)}
                </span>
              ))}
            </Box>
            {tasks.map((t) => {
              const b = base?.tasks.find((v) => v.id === t.id);
              return (
                <Box key={t.id} sx={{ display: "contents" }}>
                  <Box
                    sx={{
                      position: "sticky",
                      left: 0,
                      zIndex: 1,
                      bgcolor: "white",
                      borderBottom: "1px solid #dae2ec",
                      pl: 1 + t.depth,
                    }}
                  >
                    {title(t)}
                  </Box>
                  <Box
                    sx={{
                      position: "relative",
                      minHeight: 44,
                      borderBottom: "1px solid #dae2ec",
                      background:
                        "repeating-linear-gradient(to right,#e2e9ef 0 1px, transparent 1px " +
                        100 / (7 * scale) +
                        "%)",
                    }}
                  >
                    {b && (
                      <Box
                        title={"Approved " + b.start + " – " + b.end}
                        sx={{ ...bar(b.start, b.end), height: 5, bottom: 5, bgcolor: "#94a3b8" }}
                      />
                    )}
                    <Box
                      component="button"
                      onClick={() => open(t)}
                      title={t.start + " – " + t.end + " · " + t.progress + "%"}
                      aria-label={t.name + " timeline"}
                      sx={{
                        ...bar(t.start, t.end),
                        top: 7,
                        height: 20,
                        p: 0,
                        border: 0,
                        borderRadius: 0.5,
                        bgcolor: tint(t),
                        color: "white",
                        cursor: "pointer",
                        overflow: "hidden",
                      }}
                    >
                      <Box
                        sx={{ position: "absolute", inset: 0, width: t.progress + "%", bgcolor: "#00294c66" }}
                      />
                      <span style={{ position: "relative" }}>{t.progress}%</span>
                    </Box>
                  </Box>
                </Box>
              );
            })}
            {milestones.map((m) => (
              <Box key={m.id} sx={{ display: "contents" }}>
                <Box sx={{ position: "sticky", left: 0, zIndex: 1, bgcolor: "white", pl: 1 }}>
                  <Button onClick={() => mark(m)}>
                    {m.code} {m.name}
                  </Button>
                </Box>
                <Box sx={{ position: "relative" }}>
                  <Button
                    title={m.target}
                    sx={{
                      position: "absolute",
                      left: pos(m.target) + "%",
                      minWidth: 15,
                      p: 0,
                      color: "#7043ab",
                    }}
                    onClick={() => mark(m)}
                  >
                    ◆
                  </Button>
                </Box>
              </Box>
            ))}
          </Box>
        </Box>
      </Stack>
    );
  }
  return (
    <TableContainer>
      <Table size="small">
        <TableHead>
          <TableRow>
            {[
              "Work breakdown",
              "Owner",
              "Status",
              "Planned",
              "Actual",
              "Finish to start",
              "Hours",
              "Progress",
            ].map((x) => (
              <TableCell key={x}>{x}</TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((t) => (
            <TableRow key={t.id} hover>
              <TableCell sx={{ pl: 1 + t.depth * 2, minWidth: 225 }}>
                {t.parent && (
                  <Button
                    aria-label={"Toggle " + t.name}
                    sx={{ minWidth: 24, p: 0 }}
                    onClick={() =>
                      fold(folded.includes(t.id) ? folded.filter((v) => v !== t.id) : [...folded, t.id])
                    }
                  >
                    {folded.includes(t.id) ? "▸" : "▾"}
                  </Button>
                )}
                {title(t)}
              </TableCell>
              <TableCell>{user(t.assignee)}</TableCell>
              <TableCell>
                <Chip size="small" label={t.status} sx={{ color: tint(t) }} />
                {t.overdue && (
                  <Typography color="error" variant="caption">
                    {" "}
                    Overdue
                  </Typography>
                )}
              </TableCell>
              <TableCell sx={{ whiteSpace: "nowrap" }}>
                {t.start}
                <br />
                {t.end}
              </TableCell>
              <TableCell>
                {t.actualStart || "—"}
                <br />
                {t.actualEnd}
              </TableCell>
              <TableCell>
                {t.predecessors.map((id) => tasks.find((a) => a.id === id)?.code).join(", ") || "—"}
              </TableCell>
              <TableCell>{t.hours}</TableCell>
              <TableCell>
                {t.progress}%<LinearProgress variant="determinate" value={t.progress} />
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}
