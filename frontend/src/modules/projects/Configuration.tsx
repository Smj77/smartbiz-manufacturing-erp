import { useState } from "react";
import { Box, Stack, Button, Typography, Alert, Checkbox, FormControlLabel, Paper } from "@mui/material";
import { Config, Rule, Options, call, grid, field, choices } from "./shared";
export function Configuration({ o, reload }: { o: Options; reload: () => void }) {
  const [c, set] = useState<Config>(o.data),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const update = (patch: Partial<Config>) => set({ ...c, ...patch });
  const rule = (i: number, patch: Partial<Rule>) =>
    update({ rules: c.rules.map((r, j) => (i === j ? { ...r, ...patch } : r)) });
  return (
    <Stack gap={2}>
      <Typography variant="h6">Project Management Configuration · Version {o.version}</Typography>
      <Box sx={grid}>
        {(["types", "departments", "priorities", "categories"] as const).map((k, i) => (
          <ListField
            key={k}
            label={
              ["Project types", "Departments", "Priorities", "Cost categories"][i] + " · comma separated"
            }
            values={c[k]}
            change={(xs) => update({ [k]: xs })}
          />
        ))}
        {(["proposal", "project"] as const).map((k) => (
          <Stack key={k} direction="row" gap={1}>
            {field(k + " prefix", c[k].prefix, (v) => update({ [k]: { ...c[k], prefix: v.toUpperCase() } }))}
            {field(
              "Padding",
              String(c[k].padding),
              (v) => update({ [k]: { ...c[k], padding: +v } }),
              undefined,
              "number",
            )}
          </Stack>
        ))}
        {field("Budget control",c.budgetControl,budgetControl=>update({budgetControl}),choices(["None","Warn","Block","Approval"]))}
 {field("Warning threshold (%)",String(c.warningPercent),v=>update({warningPercent:Number(v)}),undefined,"number")}
 {field("Report header", c.header, (v) => update({ header: v }))}
        {field("Report footer", c.footer, (v) => update({ footer: v }))}
        {field("Default annual discount rate (%)", c.discount, (v) => update({ discount: v }))}
        <Typography variant="body2">
          Currency and financial year follow company settings. Reports use the company logo configured for
          purchase orders.
        </Typography>
      </Box>
      <Typography variant="h6">Approval workflows</Typography>
      <Typography variant="body2">
        First matching rule wins. Blank filters cover all values. Amount limits are inclusive. Stages run in
        order. Each role needs an active user with Projects view, finance and approve permissions.
      </Typography>
      {!c.rules.length && (
        <Alert severity="warning">Submission is blocked until you configure an approval route.</Alert>
      )}
      {c.rules.map((r, i) => (
        <Paper key={i} variant="outlined" sx={{ p: 2 }}>
          <Stack gap={2}>
            <Stack direction="row" alignItems="center">
              <Typography fontWeight={700} mr="auto">
                Rule {i + 1}
              </Typography>
              <Button
                disabled={!i}
                onClick={() => {
                  const rules = c.rules.slice();
                  rules.splice(i - 1, 0, ...rules.splice(i, 1));
                  update({ rules });
                }}
              >
                Move up
              </Button>
              <Button color="error" onClick={() => update({ rules: c.rules.filter((_, j) => i !== j) })}>
                Remove rule
              </Button>
            </Stack>
            <Box sx={grid}>
              {field("Project type", r.type, (v) => rule(i, { type: v }), choices(c.types))}
              {field("Department", r.department, (v) => rule(i, { department: v }), choices(c.departments))}
              {field("Minimum amount", r.min, (v) => rule(i, { min: v }))}
              {field("Maximum amount", r.max, (v) => rule(i, { max: v }))}
            </Box>
            {r.roles.map((id, j) => (
              <Stack key={j} direction="row" gap={1}>
                {field(
                  "Stage " + (j + 1) + " role",
                  id,
                  (v) => rule(i, { roles: r.roles.map((x, n) => (j === n ? v : x)) }),
                  o.roles,
                )}
                <Button
                  disabled={r.roles.length === 1}
                  onClick={() => rule(i, { roles: r.roles.filter((_, n) => n !== j) })}
                >
                  Remove
                </Button>
              </Stack>
            ))}
            <Box>
              <Button onClick={() => rule(i, { roles: [...r.roles, ""] })}>+ Add stage</Button>
            </Box>
            <FormControlLabel
              control={
                <Checkbox checked={r.separate} onChange={(e) => rule(i, { separate: e.target.checked })} />
              }
              label="Require different approvers and exclude the requester and submitter"
            />
          </Stack>
        </Paper>
      ))}
      <Stack direction="row" gap={1}>
        <Button
          variant="outlined"
          onClick={() =>
            update({
              rules: [
                ...c.rules,
                { type: "", department: "", min: "", max: "", roles: [""], separate: true },
              ],
            })
          }
        >
          Add approval rule
        </Button>
        <Button
          variant="contained"
          disabled={busy}
          onClick={async () => {
            if (!confirm("Save project configuration for future submissions?")) return;
            wait(true);
            fail("");
            try {
              await call("/configuration", "PUT", { data: c, version: o.version });
              reload();
            } catch (e) {
              fail((e as Error).message);
            } finally {
              wait(false);
            }
          }}
        >
          Save configuration
        </Button>
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
    </Stack>
  );
}
function ListField({
  label,
  values,
  change,
}: {
  label: string;
  values: string[];
  change: (xs: string[]) => void;
}) {
  const [text, set] = useState(values.join(", "));
  return field(
    label,
    text,
    (v) => {
      set(v);
      change(
        v
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean),
      );
    },
    undefined,
    "text",
    true,
  );
}
