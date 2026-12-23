import { useEffect, useState } from "react";
import { Alert, Box, Button, LinearProgress, MenuItem, Stack, TextField, Typography } from "@mui/material";

type Config = {
  layout: string;
  orientation: string;
  color: string;
  logo: string;
  header: string;
  footer: string;
  payment: string;
  delivery: string;
  terms: string;
  signature: string;
  prefix: string;
  padding: number;
};
type Settings = {
  template: boolean;
  sequence: boolean;
  version: number;
  config: Config;
  company: { name: string; legalName?: string; settings?: { financialYearStartMonth: number } };
};
async function request(path: string, init?: RequestInit) {
  const response = await fetch("/api/" + path, init);
  const data = await response.json();
  if (!response.ok) throw Error(data.error || "Could not load documents.");
  return data;
}
export function DocumentSettings({enabled}:{enabled:string[]}) {
  const [kind, setKind] = useState(enabled.includes("procurement")?"PO":"SO");
  return (
    <Stack gap={2}>
      <Typography variant="h6">Document Templates &amp; Numbering</Typography>
      <TextField
        select
        label="Document type"
        value={kind}
        onChange={(e) => setKind(e.target.value)}
        sx={{ maxWidth: 360 }}
      >
        {enabled.includes("procurement")&&<MenuItem value="PO">Purchase Order</MenuItem>}
        {enabled.includes("sales")&&<MenuItem value="SO">Sales Order</MenuItem>}
      </TextField>
      <Editor key={kind} kind={kind} />
    </Stack>
  );
}
function Editor({ kind }: { kind: string }) {
  const path = "documents/settings/" + kind;
  const [data, setData] = useState<Settings>();
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [orders, setOrders] = useState<{ id: string; number: string }[]>([]);
  const [preview, setPreview] = useState("");
  const [id, setId] = useState("");
  useEffect(() => {
    request(path)
      .then(setData)
      .catch((e) => setError(e.message));
    request(kind === "PO" ? "purchases" : "sales")
      .then((v) => setOrders(Array.isArray(v) ? v : []))
      .catch(() => setOrders([]));
  }, [path, kind]);
  if (!data) return error ? <Alert severity="error">{error}</Alert> : <LinearProgress />;
  const c = data.config;
  const { prefix, padding, ...branding } = c;
  const update = (patch: Partial<Config>) => {
    setData({ ...data, config: { ...c, ...patch } });
    setSaved(false);
    setPreview("");
    setError("");
  };
  async function submit(sample: boolean) {
    if (!data) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const value = await request(sample ? "documents/" + kind + "/" + id + "/preview" : path, {
        method: sample ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          sample
            ? { branding }
            : {
                version: data.version,
                branding: data.template ? branding : undefined,
                numbering: data.sequence ? { prefix, padding } : undefined,
              },
        ),
      });
      if (sample) setPreview(value.html);
      else {
        setData({ ...data, version: value.version });
        setSaved(true);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save.");
    } finally {
      setBusy(false);
    }
  }
  const grid = { display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr" }, gap: 2 };
  return (
    <>
      <Typography>
        {data.company.legalName || data.company.name} · A4 · Version {data.version}
      </Typography>
      {data.template && (
        <>
          <Box sx={grid}>
            <TextField
              select
              label="Default template"
              value={c.layout}
              onChange={(e) => update({ layout: e.target.value })}
            >
              {["Standard", "Compact"].map((x) => (
                <MenuItem key={x} value={x}>
                  {x}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label="Orientation"
              value={c.orientation}
              onChange={(e) => update({ orientation: e.target.value })}
            >
              {["portrait", "landscape"].map((x) => (
                <MenuItem key={x} value={x}>
                  {x}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              type="color"
              label="Brand color"
              value={c.color}
              onChange={(e) => update({ color: e.target.value })}
            />
            <Stack direction="row" gap={1} alignItems="center">
              {c.logo && <img src={c.logo} alt="Company logo" style={{ maxWidth: 100, maxHeight: 45 }} />}
              <Button component="label" variant="outlined">
                Upload PNG · 64 KB
                <input
                  hidden
                  type="file"
                  accept="image/png"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    if (f.size > 65536 || f.type !== "image/png")
                      return setError("Select a PNG up to 64 KB.");
                    const reader = new FileReader();
                    reader.onload = () => update({ logo: String(reader.result) });
                    reader.readAsDataURL(f);
                  }}
                />
              </Button>
              {c.logo && <Button onClick={() => update({ logo: "" })}>Remove</Button>}
            </Stack>
            {(
              [
                ["header", "Header"],
                ["footer", "Footer"],
                ["payment", "Default payment terms"],
                ["delivery", "Default delivery terms"],
                ["terms", "Terms and conditions"],
                ["signature", "Authorized signatory"],
              ] as const
            ).map(([key, label]) => (
              <TextField
                key={key}
                multiline={key === "terms"}
                minRows={key === "terms" ? 3 : undefined}
                label={label}
                value={c[key]}
                onChange={(e) => update({ [key]: e.target.value })}
              />
            ))}
          </Box>
        </>
      )}
      {data.sequence && (
        <>
          <Typography variant="h6">Financial year numbering</Typography>
          <Box sx={grid}>
            <TextField
              label="Prefix"
              value={prefix}
              onChange={(e) => update({ prefix: e.target.value.toUpperCase() })}
              helperText="1–10 letters, digits or hyphens"
            />
            <TextField
              type="number"
              label="Number padding"
              value={padding}
              inputProps={{ min: 3, max: 10 }}
              onChange={(e) => update({ padding: Number(e.target.value) })}
            />
          </Box>
          <Typography variant="body2">
            Format {prefix}/YY-YY/{"1".padStart(Math.min(10, Math.max(3, padding)), "0")} · Year starts in
            month {data.company.settings?.financialYearStartMonth ?? 4}. Existing numbers stay unchanged.
          </Typography>
        </>
      )}
      {error && <Alert severity="error">{error}</Alert>}
      {saved && <Alert severity="success">Settings saved. Archived PDFs remain unchanged.</Alert>}
      <Stack direction="row" flexWrap="wrap" gap={1}>
        <Button disabled={busy} variant="contained" onClick={() => void submit(false)}>
          Save settings
        </Button>
        {data.template && orders.length > 0 && (
          <>
            <TextField
              select
              label="Saved order for preview"
              value={id}
              onChange={(e) => {
                setId(e.target.value);
                setPreview("");
              }}
              sx={{ minWidth: 220 }}
            >
              {orders.map((o) => (
                <MenuItem key={o.id} value={o.id}>
                  {o.number}
                </MenuItem>
              ))}
            </TextField>
            <Button disabled={!id || busy} variant="outlined" onClick={() => void submit(true)}>
              Preview template
            </Button>
          </>
        )}
      </Stack>
      {busy && <LinearProgress />}
      {preview && (
        <iframe
          sandbox=""
          title="Template preview"
          srcDoc={preview}
          style={{ border: 0, width: "100%", height: "65vh" }}
        />
      )}
    </>
  );
}
