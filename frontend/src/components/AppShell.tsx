import { useState, type ReactNode } from "react";
import {
  AppBar, Box, Chip, Drawer, IconButton, List, ListItemButton, ListItemIcon,
  ListItemText, Menu, MenuItem, TextField, Toolbar, Tooltip, Typography, useMediaQuery
} from "@mui/material";
import AccountCircleOutlinedIcon from "@mui/icons-material/AccountCircleOutlined";
import MenuIcon from "@mui/icons-material/Menu";
import NotificationsNoneOutlinedIcon from "@mui/icons-material/NotificationsNoneOutlined";
import SearchRoundedIcon from "@mui/icons-material/SearchRounded";

export type AppNavItem = { label: string; icon: ReactNode };
export type ShellActivity = { id: string; kind: string; number: string };

type AppShellProps = {
  page: string;
  navItems: AppNavItem[];
  notifications: ShellActivity[];
  onOpenActivity: (kind: string, id: string) => void;
  onNavigate: (page: string) => void;
  onLogout: () => void;
  children: ReactNode;
};

export function AppShell({ page, navItems, notifications, onOpenActivity, onNavigate, onLogout, children }: AppShellProps) {
  const mobile = useMediaQuery("(max-width:800px)");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [profileAnchor, setProfileAnchor] = useState<HTMLElement | null>(null);
  const [notificationAnchor, setNotificationAnchor] = useState<HTMLElement | null>(null);

  const activePage = (label: string) => page === label
    || (["New Purchase Order", "Edit Purchase Order", "View Purchase Order"].includes(page) && label === "Purchases")
    || (["New Sales Order", "Edit Sales Order", "View Sales Order"].includes(page) && label === "Sales")
    || (["New Supplier", "New Supplier Site"].includes(page) && label === "Suppliers")
    || (["New Customer", "New Customer Site"].includes(page) && label === "Customers");

  const goToSearchResult = () => {
    const query = search.trim().toLowerCase();
    const match = navItems.find(({ label }) => label.toLowerCase().includes(query));
    if (match) { onNavigate(match.label); setSearch(""); setMobileOpen(false); }
  };

  const sidebar = <Box sx={{ width: 264, minHeight: "100%", display: "flex", flexDirection: "column", backgroundColor: "#17243A", color: "#D9E5EF", py: 2 }}>
    <Box sx={{ px: 2.5, pb: 2.5, display: "flex", alignItems: "center", gap: 1.4 }}><Box sx={{ width: 38, height: 38, borderRadius: 2, display: "grid", placeItems: "center", color: "#FFFFFF", fontSize: 20, fontWeight: 800, background: "linear-gradient(145deg, #486581, #17243A)" }}>S</Box><Box><Typography variant="h6" fontWeight={800} sx={{ color: "#FFFFFF", lineHeight: 1.15 }}>SmartBiz</Typography><Typography variant="caption" sx={{ color: "#9FB3C8", letterSpacing: ".03em" }}>MANUFACTURING ERP</Typography></Box></Box>
    <Box sx={{ px: 2.5, pb: 1.5 }}><Typography variant="overline" sx={{ color: "#7890A8", fontSize: 10, letterSpacing: ".13em", fontWeight: 700 }}>WORKSPACE</Typography></Box>
    <List sx={{ px: 1.25, py: 0 }}>{navItems.map(({ label, icon }) => <ListItemButton key={label} selected={activePage(label)} onClick={() => { onNavigate(label); setMobileOpen(false); }} sx={{ mb: .5, minHeight: 44, borderRadius: 2, color: "#C5D2DE", "& .MuiListItemIcon-root": { minWidth: 38 }, "&:hover": { color: "#FFFFFF", backgroundColor: "rgba(255,255,255,.07)" }, "&.Mui-selected": { color: "#FFFFFF", backgroundColor: "rgba(232,237,243,.12)", boxShadow: "inset 3px 0 #B8C7D9" }, "&.Mui-selected:hover": { backgroundColor: "rgba(232,237,243,.17)" } }}><ListItemIcon><Box sx={{ display: "grid", placeItems: "center", width: 30, height: 30, borderRadius: 1.5, backgroundColor: "#E8EDF3", color: "#17243A" }}>{icon}</Box></ListItemIcon><ListItemText primary={label} primaryTypographyProps={{ fontSize: 14, fontWeight: activePage(label) ? 650 : 500 }} /></ListItemButton>)}</List>
    <Box sx={{ mt: "auto", mx: 2, p: 1.5, border: "1px solid rgba(191,219,239,.15)", borderRadius: 2, backgroundColor: "rgba(255,255,255,.04)" }}><Typography variant="caption" sx={{ color: "#9FB3C8", display: "block" }}>CURRENT COMPANY</Typography><Typography variant="body2" sx={{ color: "#FFFFFF", fontWeight: 600, mt: .35 }}>General Manufacturing</Typography><Typography variant="caption" sx={{ color: "#7890A8" }}>India · INR</Typography></Box>
  </Box>;

  return <Box sx={{ display: "flex", minHeight: "100vh", backgroundColor: "background.default" }}>
    <AppBar position="fixed" color="inherit" elevation={0} sx={{ zIndex: 1201, borderBottom: "1px solid", borderColor: "divider", backgroundColor: "rgba(255,255,255,.96)", backdropFilter: "blur(12px)", left: { sm: 264 }, width: { sm: "calc(100% - 264px)" } }}>
      <Toolbar sx={{ minHeight: "72px !important", px: { xs: 1.5, md: 3 }, gap: 1.25 }}>
        {mobile && <IconButton edge="start" aria-label="Open navigation" onClick={() => setMobileOpen(true)}><MenuIcon /></IconButton>}
        <TextField size="small" placeholder="Search modules…" value={search} onChange={(event) => setSearch(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") goToSearchResult(); }} inputProps={{ "aria-label": "Search SmartBiz modules" }} sx={{ width: { xs: "min(48vw, 210px)", sm: 300, md: 360 }, "& .MuiOutlinedInput-root": { backgroundColor: "#F7F9FB" } }} InputProps={{ startAdornment: <SearchRoundedIcon fontSize="small" sx={{ color: "text.secondary", mr: 1 }} /> }} />
        <Box sx={{ flexGrow: 1 }} />
        <Chip size="small" label="General Manufacturing" sx={{ display: { xs: "none", sm: "inline-flex" }, backgroundColor: "#F1F5F9", color: "#425466", fontWeight: 600, maxWidth: 190 }} />
        <Tooltip title="Notifications"><IconButton aria-label="Notifications" onClick={(event) => setNotificationAnchor(event.currentTarget)}><NotificationsNoneOutlinedIcon /></IconButton></Tooltip>
        <Tooltip title="Profile"><IconButton aria-label="Profile" onClick={(event) => setProfileAnchor(event.currentTarget)} sx={{ color: "primary.main" }}><AccountCircleOutlinedIcon /></IconButton></Tooltip>
        <Menu anchorEl={profileAnchor} open={Boolean(profileAnchor)} onClose={() => setProfileAnchor(null)}><MenuItem disabled>General Manufacturing</MenuItem><MenuItem onClick={() => { setProfileAnchor(null); onNavigate("Settings"); }}>Settings</MenuItem><MenuItem onClick={() => { setProfileAnchor(null); onLogout(); }}>Sign out</MenuItem></Menu>
        <Menu anchorEl={notificationAnchor} open={Boolean(notificationAnchor)} onClose={() => setNotificationAnchor(null)} PaperProps={{ sx: { minWidth: 280, maxWidth: 380, mt: 1 } }}>
          <Box sx={{ px: 2, py: 1.25 }}><Typography variant="subtitle2" fontWeight={700}>Recent activity</Typography></Box>
          {notifications.length ? notifications.slice(0, 5).map((activity) => <MenuItem key={`${activity.kind}-${activity.id}`} onClick={() => { setNotificationAnchor(null); onOpenActivity(activity.kind, activity.id); }}>{activity.kind}: {activity.number}</MenuItem>) : <MenuItem disabled>No recent activity</MenuItem>}
        </Menu>
      </Toolbar>
    </AppBar>
    {!mobile && <Drawer variant="permanent" sx={{ width: 264, flexShrink: 0, "& .MuiDrawer-paper": { width: 264, boxSizing: "border-box", border: 0, backgroundColor: "#17243A", overflowX: "hidden" } }}>{sidebar}</Drawer>}
    <Drawer variant="temporary" open={mobileOpen} onClose={() => setMobileOpen(false)} ModalProps={{ keepMounted: true }} sx={{ "& .MuiDrawer-paper": { backgroundColor: "#17243A" } }}>{sidebar}</Drawer>
    <Box component="main" sx={{ flexGrow: 1, p: { xs: 2, sm: 2.5, lg: 3.5 }, mt: "72px", minWidth: 0 }}>{children}</Box>
  </Box>;
}
