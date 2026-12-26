import { useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  Chip,
  LinearProgress,
  Stack,
  Typography,
} from "@mui/material";
import { useNavigate } from "react-router-dom";

type Row = {
  area: string;
  action: string;
  count: number;
  open: number;
  amount: string | null;
  outstanding: string | null;
};
export function OperationsReport() {
  const [data, setData] = useState<{ rows: Row[]; currency: string; indicators:Record<string,string> }>();
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  const navigate = useNavigate();
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    fetch("/api/operations/summary", { signal: controller.signal })
      .then(async (r) => {
        const response = await r.json();
        if (!r.ok) throw Error(response.error);
        setData(response);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, [revision]);
  return (
    <Stack spacing={2}>
      <Stack direction="row" justifyContent="space-between">
        <Typography variant="h5">Operations summary</Typography>
        <Button onClick={() => refresh((n) => n + 1)}>Refresh</Button>
      </Stack>
      <Typography color="text.secondary">
        All recorded activity by module. Open counts include unfinished batches,
        unbilled dispatches, unpaid invoices, unresolved failed inspections and
        outstanding service jobs.
      </Typography>
      {data&&!error&&<Stack direction={{xs:"column",md:"row"}} gap={2}>
        {Object.entries(data.indicators).map(([label,value])=><Card key={label} sx={{p:2,flex:1}}>
          <Typography color="text.secondary">{label}</Typography>
          <Typography variant="h5">{value}</Typography>
        </Card>)}
      </Stack>}
      {error ? (
        <Alert severity="error">{error}</Alert>
      ) : !data ? (
        <LinearProgress />
      ) : !data.rows.length ? (
        <Alert severity="info">No activity recorded yet.</Alert>
      ) : (
        <Box
          sx={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,340px),1fr))",
            gap: 2,
          }}
        >
          {[...new Set(data.rows.map((r) => r.area))].map((area) => (
            <Card key={area} sx={{ p: 2 }}>
              <Button
                sx={{ textTransform: "capitalize" }}
                onClick={() => navigate("/" + area + "/operations")}
              >
                {area} →
              </Button>
              {data.rows
                .filter((r) => r.area === area)
                .map((r) => (
                  <Box
                    key={r.action}
                    sx={{ py: 1, borderTop: 1, borderColor: "divider" }}
                  >
                    <Stack direction="row" alignItems="center" spacing={1}>
                      <Typography sx={{ flex: 1 }}>
                        {r.action} · {r.count}
                      </Typography>
                      {r.open > 0 && (
                        <Chip
                          color="warning"
                          size="small"
                          label={r.open + " open"}
                        />
                      )}
                    </Stack>
                    {r.amount && (
                      <Typography variant="body2">
                        {r.amount} {data.currency}
                      </Typography>
                    )}
                    {r.outstanding && (
                      <Typography fontWeight={600}>
                        Outstanding {r.outstanding} {data.currency}
                      </Typography>
                    )}
                  </Box>
                ))}
            </Card>
          ))}
        </Box>
      )}
    </Stack>
  );
}
