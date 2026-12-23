import type { ReactNode } from "react";
import { Box, Card, CardContent, Chip, Typography } from "@mui/material";

type HeaderProps = {
  title: string;
  description: string;
  status?: string;
  actions?: ReactNode;
  leadingAction?: ReactNode;
};

export function PageHeader({ title, description, status, actions, leadingAction }: HeaderProps) {
  return <Box sx={{
    position: { sm: "sticky" }, top: 54, zIndex: 1090, display: "flex", alignItems: "center",
    gap: 1.5, flexWrap: "wrap", mx: { xs: -1.25, sm: -2 }, px: { xs: 1.25, sm: 2 },
    minHeight: 64, py: 1, mb: 1.5, borderBottom: "1px solid", borderColor: "divider", bgcolor: "white"
  }}>
    {leadingAction}
    <Box sx={{ flex: "1 1 210px", minWidth: 0 }}>
      <Box sx={{ display: "flex", alignItems: "center", gap: 1, flexWrap: "wrap" }}>
        <Typography variant="h4" sx={{ fontSize: 19, letterSpacing: 0, overflowWrap: "anywhere" }}>{title}</Typography>
        {status && <Chip size="small" label={status.replace(/_/g, " ")} sx={{ bgcolor: "primary.light", color: "primary.dark", fontWeight: 700 }} />}
      </Box>
      <Typography color="text.secondary" sx={{ mt: .25, fontSize: 13 }}>{description}</Typography>
    </Box>
    <Box sx={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 1, "&:empty": { display: "none" } }}>{actions}</Box>
  </Box>;
}

export function OrderPanel({ title, children }: { title: string; children: ReactNode }) {
  return <Card variant="outlined">
    <CardContent>
      <Typography variant="h6" sx={{ mb: 1.75 }}>{title}</Typography>
      <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))" }, gap: 1.5 }}>
        {children}
      </Box>
    </CardContent>
  </Card>;
}

export function MetricCard({ label, value, note, icon, onClick }: { label: string; value: string; note: string; icon: ReactNode; onClick?: () => void }) {
  return <Card variant="outlined" onClick={onClick} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onClick?.(); } }} tabIndex={onClick?0:undefined} role={onClick?"link":undefined} sx={{ height: "100%", cursor: onClick?"pointer":"default", transition: "border-color .18s ease, transform .18s ease, box-shadow .18s ease", "&:hover": { borderColor: "primary.main", transform: "translateY(-2px)", boxShadow: "0 8px 20px rgba(16, 42, 67, .08)" }, "&:focus-visible": { outline: "3px solid #829AB1", outlineOffset: 2 } }}>
    <CardContent sx={{ p: 1.75, "&:last-child": { pb: 1.75 } }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 2 }}>
        <Typography variant="h6">{label}</Typography>
        <Box sx={{ display: "grid", placeItems: "center", width: 38, height: 38, borderRadius: 2, color: "primary.main", backgroundColor: "primary.light" }}>{icon}</Box>
      </Box>
      <Typography variant="h5" sx={{ mb: 0.65, fontVariantNumeric: "tabular-nums" }}>{value}</Typography>
      <Typography color="text.secondary" variant="caption">{note}</Typography>
    </CardContent>
  </Card>;
}
