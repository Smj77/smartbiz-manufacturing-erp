import { useState } from "react";
import {
  AppBar, Box, Button, Card, CardContent, Chip, CssBaseline, Divider, Drawer,
  IconButton, List, ListItemButton, ListItemIcon, ListItemText, Stack, Table,
  TableBody, TableCell, TableHead, TableRow, Toolbar, Typography, useMediaQuery
} from "@mui/material";
import DashboardRoundedIcon from "@mui/icons-material/DashboardRounded";
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined";
import FactoryOutlinedIcon from "@mui/icons-material/FactoryOutlined";
import ShoppingCartOutlinedIcon from "@mui/icons-material/ShoppingCartOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import MenuIcon from "@mui/icons-material/Menu";
import AddIcon from "@mui/icons-material/Add";

const nav = [
  ["Dashboard", <DashboardRoundedIcon />],
  ["Items", <Inventory2OutlinedIcon />],
  ["Purchases", <ShoppingCartOutlinedIcon />],
  ["Production", <FactoryOutlinedIcon />],
  ["Sales", <ReceiptLongOutlinedIcon />]
] as const;

const demoItems = [
  { code: "RM-001", name: "Mild Steel Sheet", type: "Raw Material", unit: "KG", stock: "250.00", status: "In stock" },
  { code: "RM-002", name: "Industrial Paint", type: "Raw Material", unit: "LTR", stock: "18.00", status: "Low stock" },
  { code: "FG-001", name: "Metal Storage Rack", type: "Finished Good", unit: "PCS", stock: "32.00", status: "In stock" },
  { code: "CS-001", name: "Packing Material", type: "Consumable", unit: "PCS", stock: "500.00", status: "In stock" }
];

function Metric({ label, value, note }: { label: string; value: string; note: string }) {
  return <Card variant="outlined"><CardContent><Typography color="text.secondary" variant="body2">{label}</Typography><Typography variant="h5" fontWeight={700} sx={{ my: 1 }}>{value}</Typography><Typography color="text.secondary" variant="caption">{note}</Typography></CardContent></Card>;
}

export default function App() {
  const [page, setPage] = useState("Dashboard");
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobile = useMediaQuery("(max-width:800px)");

  const sidebar = <Box sx={{ width: 240, pt: 2 }}>
    <Box sx={{ px: 2.5, pb: 2 }}><Typography variant="h6" fontWeight={800} color="primary">SmartBiz</Typography><Typography variant="caption" color="text.secondary">Manufacturing ERP</Typography></Box>
    <Divider />
    <List>{nav.map(([label, icon]) => <ListItemButton key={label} selected={page === label} onClick={() => { setPage(label); setMobileOpen(false); }}><ListItemIcon>{icon}</ListItemIcon><ListItemText primary={label} /></ListItemButton>)}</List>
  </Box>;

  return <Box sx={{ display: "flex", minHeight: "100vh" }}>
    <AppBar position="fixed" color="inherit" elevation={0} sx={{ borderBottom: "1px solid #E5E9F0", zIndex: 1201 }}>
      <Toolbar>
        {mobile && <IconButton edge="start" onClick={() => setMobileOpen(true)} sx={{ mr: 1 }}><MenuIcon /></IconButton>}
        <Typography fontWeight={700} sx={{ flexGrow: 1 }}>General Manufacturing</Typography>
        <Chip size="small" label="Demo company" variant="outlined" />
      </Toolbar>
    </AppBar>
    {!mobile && <Drawer variant="permanent" sx={{ width: 240, flexShrink: 0, "& .MuiDrawer-paper": { width: 240, boxSizing: "border-box", top: 64, borderRight: "1px solid #E5E9F0" } }}>{sidebar}</Drawer>}
    <Drawer variant="temporary" open={mobileOpen} onClose={() => setMobileOpen(false)}>{sidebar}</Drawer>
    <Box component="main" sx={{ flexGrow: 1, p: { xs: 2, md: 3 }, mt: 8, minWidth: 0 }}>
      <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ sm: "center" }} spacing={2} sx={{ mb: 3 }}>
        <Box><Typography variant="h4" fontWeight={800}>{page}</Typography><Typography color="text.secondary">A simple view of your manufacturing business.</Typography></Box>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setPage(page === "Items" ? "New Item" : "New Transaction")}> {page === "Items" ? "Add Item" : "Quick Action"} </Button>
      </Stack>
      {page === "Dashboard" && <>
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(4, 1fr)" }, gap: 2 }}>
          <Metric label="Today's sales" value="₹24,500" note="Demo figures" />
          <Metric label="Today's purchases" value="₹12,800" note="Demo figures" />
          <Metric label="Low stock items" value="4" note="Review reorder levels" />
          <Metric label="Open production" value="6" note="Orders in progress" />
        </Box>
        <Card variant="outlined" sx={{ mt: 3 }}><CardContent><Typography variant="h6" fontWeight={700}>Recent activity</Typography><Typography color="text.secondary" sx={{ mt: 1 }}>Your purchase, inventory and production activity will appear here once transactions are connected.</Typography></CardContent></Card>
      </>}
      {page === "Items" && <Card variant="outlined"><CardContent><Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}><Typography variant="h6" fontWeight={700}>Item master</Typography><Chip label="Demo data" size="small" /></Stack><Table size="small"><TableHead><TableRow>{["Item code","Item name","Type","Unit","Stock","Status"].map(h => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead><TableBody>{demoItems.map(item => <TableRow key={item.code} hover><TableCell>{item.code}</TableCell><TableCell>{item.name}</TableCell><TableCell>{item.type}</TableCell><TableCell>{item.unit}</TableCell><TableCell>{item.stock}</TableCell><TableCell><Chip size="small" color={item.status === "Low stock" ? "warning" : "success"} label={item.status} /></TableCell></TableRow>)}</TableBody></Table></CardContent></Card>}
      {!["Dashboard", "Items"].includes(page) && <Card variant="outlined"><CardContent><Typography variant="h6">{page} screen foundation</Typography><Typography color="text.secondary" sx={{ mt: 1 }}>This module is planned for the next development step. The navigation and responsive layout are ready.</Typography></CardContent></Card>}
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 4 }}>SmartBiz ERP • Starter prototype • Demo figures only</Typography>
    </Box>
  </Box>;
}
