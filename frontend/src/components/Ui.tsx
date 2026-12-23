import type { ReactNode } from "react";
import { Box, Breadcrumbs, Card, CardContent, Typography } from "@mui/material";

export function PageHeader({ title, description, section, actions, leadingAction, summary }: { title: string; description: string; section?: string; actions?: ReactNode; leadingAction?: ReactNode; summary?: ReactNode }) {
  return <Box sx={{ position: "sticky", top: "72px", zIndex: 1100, display: "flex", alignItems: { xs: "stretch", md: "center" }, justifyContent: "space-between", gap: { xs: 1.25, md: 2.5 }, mb: { xs: 1.75, md: 2 }, px: { xs: 1.5, sm: 2 }, py: { xs: 1.25, sm: 1.5 }, flexWrap: "wrap", border: "1px solid #DCE4EC", borderLeft: "4px solid", borderLeftColor: "primary.main", borderRadius: 2, bgcolor: "#FFFFFF", boxShadow: "0 3px 12px rgba(23,36,58,.08)" }}>
    <Box sx={{ flex: "1 1 360px", minWidth: 0 }}>
      {section && <Breadcrumbs aria-label="breadcrumb" sx={{ mb: 0.4, fontSize: 12 }}><Typography color="text.secondary" variant="caption">{section}</Typography><Typography color="text.primary" variant="caption">{title}</Typography></Breadcrumbs>}
      <Typography variant="h4" sx={{ fontSize: { xs: "1.4rem", sm: "1.6rem", lg: "1.72rem" }, lineHeight: 1.15 }}>{title}</Typography>
      <Typography color="text.secondary" sx={{ mt: 0.3, fontSize: { xs: 12.5, sm: 13 } }}>{description}</Typography>
      {leadingAction && <Box sx={{ mt: 0.75, display: "flex", justifyContent: "flex-start" }}>{leadingAction}</Box>}
    </Box>
    {(actions || summary) && <Box sx={{ display: "flex", flexDirection: "column", alignItems: { xs: "flex-start", md: "flex-end" }, justifyContent: "center", gap: 0.4, ml: { md: "auto" }, minWidth: { md: 235 } }}>
      {actions && <Box sx={{ display: "flex", alignItems: "center", justifyContent: { xs: "flex-start", md: "flex-end" }, gap: 0.75, flexWrap: "wrap" }}>{actions}</Box>}
      {summary}
    </Box>}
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
