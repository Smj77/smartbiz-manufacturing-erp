import { useState } from "react";
import {
  Alert,
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  LinearProgress,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
export type Choice = { id: string; name: string };
export type Rule = {
  type: string;
  department: string;
  min: string;
  max: string;
  roles: string[];
  separate: boolean;
};
export type Config = {
 budgetControl:string;warningPercent:number;
  types: string[];
  departments: string[];
  priorities: string[];
  categories: string[];
  rules: Rule[];
  proposal: { prefix: string; padding: number };
  project: { prefix: string; padding: number };
  header: string;
  footer: string;
  discount: string;
};
export type Options = {
  users: { id: string; fullName: string }[];
  customers: Choice[];
  roles: Choice[];
  currency: string;
  userId: string;
  data: Config;
  version: number;
};
export type Line = { category: string; description: string; quantity: string; unit: string; rate: string };
export type Draft = { lines: Line[]; flows: string[]; [key: string]: string | Line[] | string[] };
export const grid = {
  display: "grid",
  gridTemplateColumns: { xs: "1fr", md: "repeat(2,minmax(0,1fr))" },
  gap: 2,
};
export const choices = (xs: string[]) => xs.map((name) => ({ name, id: name }));
export const userChoices = (o: Options) => o.users.map((u) => ({ name: u.fullName, id: u.id }));
export function field(
  label: string,
  value: string,
  update: (v: string) => void,
  options?: Choice[],
  type = "text",
  large = false,
) {
  return (
    <TextField
      key={label}
      fullWidth
      label={label}
      type={type}
      select={!!options}
      value={value ?? ""}
      onChange={(e) => update(e.target.value)}
      multiline={large}
      minRows={large ? 2 : undefined}
      InputLabelProps={type === "date" ? { shrink: true } : undefined}
    >
      {options
        ? [
            <MenuItem value="" key="">
              —
            </MenuItem>,
            ...options.map((c) => (
              <MenuItem key={c.id} value={c.id}>
                {c.name}
              </MenuItem>
            )),
          ]
        : undefined}
    </TextField>
  );
}
export function money(n: string | number, currency: string) {
  return Number(n).toLocaleString("en-IN", { style: "currency", currency, minimumFractionDigits: 2 });
}
export async function call(path: string, method = "GET", value?: unknown) {
  const response = await fetch("/api/projects" + path, {
    method,
    headers: { "Content-Type": value instanceof File ? "application/octet-stream" : "application/json" },
    body: value instanceof File ? value : JSON.stringify(value),
  });
  if (!response.ok)
    throw Error(
      (await response.json().catch(() => ({}))).error || "Request failed. Check the file size and try again.",
    );
  return response.json();
}
export const reports = {
  approval: "Investment approval",
  feasibility: "Feasibility",
  investment: "Investment analysis",
  charter: "Project charter",
  history: "Approval history",
};
export function Report({ id, revision, exportable }: { id: string; revision: number; exportable: boolean }) {
  const [kind, setKind] = useState("approval"),
    [rev, setRev] = useState(revision),
    [html, setHtml] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const path = "/proposals/" + id + "/report?kind=" + kind + "&revision=" + rev + "&format=";
  return (
    <Stack direction="row" flexWrap="wrap" alignItems="center" gap={1}>
      <TextField
        label="Report"
        select
        value={kind}
        sx={{ minWidth: 190 }}
        onChange={(e) => setKind(e.target.value)}
      >
        {Object.entries(reports).map(([k, v]) => (
          <MenuItem key={k} value={k}>
            {v}
          </MenuItem>
        ))}
      </TextField>
      <TextField
        label="Revision"
        select
        sx={{ minWidth: 90 }}
        value={rev}
        onChange={(e) => setRev(+e.target.value)}
      >
        {Array.from({ length: revision }, (_, i) => (
          <MenuItem key={i} value={i + 1}>
            {i + 1}
          </MenuItem>
        ))}
      </TextField>
      <Button
        variant="outlined"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            setHtml((await call(path + "html")).html);
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Preview report
      </Button>
      {exportable && <Button href={"/api/projects" + path + "xlsx"}>Excel schedules</Button>}
      {busy && <LinearProgress sx={{ width: "100%" }} />}
      {error && <Alert severity="error">{error}</Alert>}
      <Dialog open={!!html} fullWidth maxWidth="md" onClose={() => setHtml("")}>
        <DialogTitle component="div">
          <Stack direction="row" gap={1} flexWrap="wrap" alignItems="center">
            <Typography fontWeight={700} mr="auto">
              Report preview
            </Typography>
            {exportable && (
              <>
                <Button href={"/api/projects" + path + "pdf"}>Download PDF</Button>
                <Button href={"/api/projects" + path + "print"} target="_blank" rel="noopener">
                  Print / PDF viewer
                </Button>
              </>
            )}
            <Button onClick={() => setHtml("")}>Close</Button>
          </Stack>
        </DialogTitle>
        <DialogContent sx={{ p: 0 }}>
          <iframe
            sandbox=""
            title="A4 project report"
            srcDoc={html}
            style={{ width: "100%", height: "74vh", border: 0 }}
          />
        </DialogContent>
      </Dialog>
    </Stack>
  );
}
