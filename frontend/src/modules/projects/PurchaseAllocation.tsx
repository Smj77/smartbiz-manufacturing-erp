import { useState, useEffect } from "react";
import { Alert, Box, Button, Typography, Stack } from "@mui/material";
import { call, choices, field } from "./shared";
export type Allocation = {
  projectId: string;
  taskId: string;
  category: string;
  quantity: string;
  policy: string;
  exchange: string;
  tax: string;
};
type Options = {
  projects: { id: string; code: string; name: string; currency: string; status: string }[];
  tasks: { id: string; code: string; name: string; projectId: string }[];
  categories: string[];
};
export function PurchaseAllocation({
  value,
  quantity,
  currency,
  update,
  readonly,
  restricted,
}: {
  value: Allocation[];
  quantity: string;
  currency: string;
  update: (v: Allocation[]) => void;
  readonly: boolean;
  restricted?: boolean;
}) {
  const [o, set] = useState<Options>(),
    [error, fail] = useState("");
  const [open, toggle] = useState(value.length > 0);
  useEffect(() => {
    if (open)
      call("/cost-options")
        .then(set)
        .catch((e) => fail(e.message));
  }, [open]);
  if (restricted) return <Alert severity="info">Project allocations are restricted.</Alert>;
  if (!open)
    return readonly ? null : (
      <Button size="small" onClick={() => toggle(true)}>
        + Allocate to project
      </Button>
    );
  const patch = (i: number, p: Partial<Allocation>) =>
    update(value.map((x, k) => (i === k ? { ...x, ...p } : x)));
  const remaining = Number(quantity) - value.reduce((n, v) => n + Number(v.quantity), 0);
  return (
    <Box mt={1.25} sx={{ p: 1.5, bgcolor: "#f1f6fa", borderRadius: 1 }}>
      <Stack direction="row" alignItems="center" gap={1} flexWrap="wrap">
        <Typography variant="h6" mr="auto">
          Project allocations
        </Typography>
        <Typography variant="body2" color={remaining < -0.0001 ? "error" : "text.secondary"}>
          Unallocated {Number(remaining.toFixed(3))}
        </Typography>
        {!readonly && (
          <Button
            size="small"
            disabled={!o || value.length >= 10}
            onClick={() =>
              update([
                ...value,
                {
                  projectId: "",
                  taskId: "",
                  category: "",
                  quantity: String(Math.max(0, +remaining.toFixed(3))),
                  policy: "Direct",
                  exchange: "1",
                  tax: "Exclude",
                },
              ])
            }
          >
            + Split quantity
          </Button>
        )}
      </Stack>
      {error && <Alert severity="error">{error}</Alert>}
      {o && !value.length && (
        <Typography variant="body2">
          Choose Split quantity to assign part or all of this line. Unallocated quantities follow normal
          purchasing.
        </Typography>
      )}
      {o &&
        value.map((x, i) => {
          const project = o.projects.find((p) => p.id === x.projectId);
          if (readonly)
            return (
              <Typography key={i}>
                {project?.code} · {x.category} · {x.quantity} · {x.policy} · {x.tax} tax · FX {x.exchange}
              </Typography>
            );
          return (
            <Box
              key={i}
              sx={{
                display: "grid",
                gap: 1.5,
                mt: 2,
                gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr", lg: "repeat(4,minmax(0,1fr))" },
              }}
            >
              {field(
                "Project",
                x.projectId,
                (projectId) => patch(i, { projectId, taskId: "", exchange: "1" }),
                o.projects
                  .filter((p) => ["Planned", "Active"].includes(p.status) || x.projectId === p.id)
                  .map((p) => ({ id: p.id, name: p.code + " · " + p.name })),
              )}
              {field(
                "Task (optional)",
                x.taskId,
                (taskId) => patch(i, { taskId }),
                o.tasks
                  .filter((t) => t.projectId === x.projectId)
                  .map((t) => ({ id: t.id, name: t.code + " · " + t.name })),
              )}
              {field("Category", x.category, (category) => patch(i, { category }), choices(o.categories))}
              {field("Allocated quantity", x.quantity, (v) => patch(i, { quantity: v }))}
              {field("Recognize cost", x.policy, (policy) => patch(i, { policy }), [
                { id: "Direct", name: "Direct · at receipt" },
                { id: "Stock", name: "Stock · at issue" },
              ])}
              {field(
                "Tax in project cost",
                x.tax,
                (tax) => patch(i, { tax }),
                choices(["Exclude", "Include"]),
              )}
              {project &&
                project.currency !== currency &&
                field(project.currency + " per " + currency, x.exchange, (exchange) =>
                  patch(i, { exchange }),
                )}
              <Button color="error" onClick={() => update(value.filter((_, j) => j !== i))}>
                Remove allocation
              </Button>
            </Box>
          );
        })}
    </Box>
  );
}
