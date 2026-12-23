import { useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Stack,
  Typography,
} from "@mui/material";
import DescriptionOutlined from "@mui/icons-material/DescriptionOutlined";

type Preview = { html: string; number: string; status: string; generated: boolean };
type Props = { id: string; kind: "PO" | "SO"; permissions: string[] };

export function DocumentActions({ id, kind, permissions }: Props) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState(100);
  const can = (a: string) => permissions.includes("Documents:" + a);
  if (!can("view") || !permissions.includes((kind === "PO" ? "Purchase" : "Sales") + ":view")) return null;
  async function run(action: string) {
    setBusy(true);
    setError("");
    const tab = action === "print" ? window.open("", "_blank") : null;
    if (tab) tab.opener = null;
    try {
      if (action === "print" && !tab) throw Error("Allow pop-ups to open the print view.");
      const post = async (a: string) => {
        const response = await fetch("/api/documents/" + kind + "/" + id + "/" + a, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: "{}",
        });
        if (!response.ok) throw Error((await response.json()).error || "Document unavailable.");
        return response;
      };
      if (action === "generate") await post("generate");
      if (action === "preview" || action === "generate") {
        setPreview(await (await post("preview")).json());
        return;
      }
      const url = URL.createObjectURL(await (await post(action)).blob());
      if (tab) {
        tab.location.replace(url);
        tab.onload = () => tab.print();
      } else {
        const link = document.createElement("a");
        link.href = url;
        link.download = (preview?.number || kind).replace(/[^a-z0-9_-]/gi, "-") + ".pdf";
        link.click();
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 120000);
    } catch (e) {
      tab?.close();
      setError(e instanceof Error ? e.message : "Document request failed.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        variant="outlined"
        startIcon={<DescriptionOutlined />}
        onClick={() => {
          setOpen(true);
          setPreview(undefined);
          void run("preview");
        }}
      >
        Documents
      </Button>
      <Dialog open={open} fullWidth maxWidth="lg" onClose={() => !busy && setOpen(false)}>
        <DialogTitle component="div">
          <Stack direction="row" alignItems="center" flexWrap="wrap" gap={1}>
            <Typography fontWeight={700} sx={{ mr: "auto" }}>
              {preview?.number || "Order document"}
            </Typography>
            {preview && (
              <Chip
                size="small"
                label={preview.status}
                color={preview.status === "ORDERED" ? "success" : "default"}
              />
            )}
            <Button disabled={zoom <= 40} onClick={() => setZoom(zoom - 20)} aria-label="Zoom out">
              −
            </Button>
            {zoom}%
            <Button disabled={zoom >= 180} onClick={() => setZoom(zoom + 20)} aria-label="Zoom in">
              +
            </Button>
            {can("generate") && !preview?.generated && (
              <Button variant="contained" disabled={busy || !preview} onClick={() => void run("generate")}>
                Generate PDF
              </Button>
            )}
            {can("download") && (
              <Button
                variant="outlined"
                disabled={busy || !preview?.generated}
                onClick={() => void run("download")}
              >
                Download PDF
              </Button>
            )}
            {can("print") && (
              <Button
                variant="outlined"
                disabled={busy || !preview?.generated}
                onClick={() => void run("print")}
              >
                Print
              </Button>
            )}
            <Button disabled={busy} onClick={() => setOpen(false)}>
              Close
            </Button>
          </Stack>
          <Typography variant="body2" mt={1} color="text.secondary">
            {preview?.generated
              ? "Archived PDF available."
              : preview?.status === "DRAFT"
                ? "Preview uses the last saved draft. Save edits before generating."
                : "Generating a finalized order permanently preserves this version."}
          </Typography>
        </DialogTitle>
        {busy && <LinearProgress />}
        {error && <Alert severity="error">{error}</Alert>}
        <DialogContent sx={{ p: 0, bgcolor: "#e7ecf2" }}>
          {preview && (
            <Box
              component="iframe"
              title="A4 order preview"
              sandbox=""
              srcDoc={preview.html}
              sx={{
                border: 0,
                display: "block",
                zoom: zoom / 100,
                width: 10000 / zoom + "%",
                height: 6800 / zoom + "vh",
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
