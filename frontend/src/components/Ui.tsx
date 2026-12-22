import type { ReactNode } from "react";
import { Box, Breadcrumbs, Card, CardContent, Typography } from "@mui/material";

export function PageHeader({ title, description, section, actions }: { title: string; description: string; section?: string; actions?: ReactNode }) {
  return <Box sx={{ display: "flex", alignItems: { xs: "flex-start", sm: "flex-end" }, justifyContent: "space-between", gap: 2, mb: 3, flexWrap: "wrap" }}>
    <Box>
      {section && <Breadcrumbs aria-label="breadcrumb" sx={{ mb: 0.75, fontSize: 12 }}><Typography color="text.secondary" variant="caption">{section}</Typography><Typography color="text.primary" variant="caption">{title}</Typography></Breadcrumbs>}
      <Typography variant="h4">{title}</Typography>
      <Typography color="text.secondary" sx={{ mt: 0.5 }}>{description}</Typography>
    </Box>
    {actions && <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>{actions}</Box>}
  </Box>;
}

export function MetricCard({ label, value, note, icon, onClick }: { label: string; value: string; note: string; icon: ReactNode; onClick: () => void }) {
  return <Card variant="outlined" onClick={onClick} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onClick(); } }} tabIndex={0} role="link" sx={{ height: "100%", cursor: "pointer", transition: "border-color .18s ease, transform .18s ease, box-shadow .18s ease", "&:hover": { borderColor: "primary.main", transform: "translateY(-2px)", boxShadow: "0 8px 20px rgba(16, 42, 67, .08)" }, "&:focus-visible": { outline: "3px solid #829AB1", outlineOffset: 2 } }}>
    <CardContent sx={{ p: 2.5, "&:last-child": { pb: 2.5 } }}>
      <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 2 }}>
        <Typography color="text.secondary" variant="body2" fontWeight={550}>{label}</Typography>
        <Box sx={{ display: "grid", placeItems: "center", width: 38, height: 38, borderRadius: 2, color: "#17243A", backgroundColor: "#E8EDF3" }}>{icon}</Box>
      </Box>
      <Typography variant="h5" sx={{ mb: 0.65, fontVariantNumeric: "tabular-nums" }}>{value}</Typography>
      <Typography color="text.secondary" variant="caption">{note}</Typography>
    </CardContent>
  </Card>;
}
