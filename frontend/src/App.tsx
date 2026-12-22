import { FormEvent, useEffect, useState } from "react";
import {
  Alert, AppBar, Box, Button, Card, CardContent, Chip, Divider, Drawer,
  IconButton, List, ListItemButton, ListItemIcon, ListItemText, MenuItem, Stack, Table,
  TableBody, TableCell, TableHead, TableRow, TextField, Toolbar, Typography, useMediaQuery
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

type Item = { id: string; code: string; name: string; type: string; unit: string; stock: number; minimumStock: number };
type UnitOption = { code: string; name: string };
const api = (path: string) => fetch(`/api${path}`);

function Metric({ label, value, note }: { label: string; value: string; note: string }) {
  return <Card variant="outlined"><CardContent><Typography color="text.secondary" variant="body2">{label}</Typography><Typography variant="h5" fontWeight={700} sx={{ my: 1 }}>{value}</Typography><Typography color="text.secondary" variant="caption">{note}</Typography></CardContent></Card>;
}

export default function App() {
  const [page, setPage] = useState("Dashboard");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [items, setItems] = useState<Item[]>([]);
  const [units, setUnits] = useState<UnitOption[]>([]);
  const [itemsError, setItemsError] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [form, setForm] = useState({ code: "", name: "", type: "Raw Material", unit: "", stock: "0", minimumStock: "0" });
  const mobile = useMediaQuery("(max-width:800px)");

  const loadItems = async () => {
    setItemsError("");
    try {
      const [itemsResponse, optionsResponse] = await Promise.all([api("/items"), api("/items/options")]);
      const itemData = await itemsResponse.json();
      const optionData = await optionsResponse.json();
      if (!itemsResponse.ok) throw new Error(itemData.error ?? "Could not load items.");
      if (!optionsResponse.ok) throw new Error(optionData.error ?? "Could not load item units.");
      setItems(itemData as Item[]);
      setUnits(optionData.units as UnitOption[]);
    } catch (error) {
      setItemsError(error instanceof Error ? error.message : "Could not connect to the SmartBiz API.");
    }
  };

  useEffect(() => {
    if (page === "Items") void loadItems();
  }, [page]);

  const saveItem = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setFormError("");
    try {
      const saved = await fetch("/api/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, stock: Number(form.stock), minimumStock: Number(form.minimumStock) })
      });
      const result = await saved.json();
      if (!saved.ok) throw new Error(result.error ?? "Could not save the item.");
      setForm({ code: "", name: "", type: "Raw Material", unit: units[0]?.code ?? "", stock: "0", minimumStock: "0" });
      await loadItems();
      setPage("Items");
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not save the item.");
    } finally {
      setSaving(false);
    }
  };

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
        {page !== "New Item" && <Button variant="contained" startIcon={<AddIcon />} onClick={() => page === "Items" ? (setForm({ code: "", name: "", type: "Raw Material", unit: units[0]?.code ?? "", stock: "0", minimumStock: "0" }), setFormError(""), setPage("New Item")) : setPage("New Transaction")}> {page === "Items" ? "Add Item" : "Quick Action"} </Button>}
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
      {page === "Items" && <Card variant="outlined"><CardContent><Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}><Typography variant="h6" fontWeight={700}>Item master</Typography><Chip label="Database" size="small" color="primary" variant="outlined" /></Stack>{itemsError && <Alert severity="error" sx={{ mb: 2 }}>{itemsError}</Alert>}<Table size="small"><TableHead><TableRow>{["Item code","Item name","Type","Unit","Stock","Status"].map(h => <TableCell key={h}>{h}</TableCell>)}</TableRow></TableHead><TableBody>{items.map(item => { const low = item.minimumStock > 0 && item.stock <= item.minimumStock; return <TableRow key={item.id} hover><TableCell>{item.code}</TableCell><TableCell>{item.name}</TableCell><TableCell>{item.type}</TableCell><TableCell>{item.unit}</TableCell><TableCell>{item.stock.toFixed(2)}</TableCell><TableCell><Chip size="small" color={low ? "warning" : "success"} label={low ? "Low stock" : "In stock"} /></TableCell></TableRow>; })}{!itemsError && items.length === 0 && <TableRow><TableCell colSpan={6} align="center">No items yet. Add an item to get started.</TableCell></TableRow>}</TableBody></Table></CardContent></Card>}
      {page === "New Item" && <Card variant="outlined"><CardContent><Typography variant="h6" fontWeight={700} sx={{ mb: 2 }}>Add item</Typography>{formError && <Alert severity="error" sx={{ mb: 2 }}>{formError}</Alert>}{units.length === 0 && !formError && <Alert severity="info" sx={{ mb: 2 }}>Units configured for the first company will appear here. The database must contain a company and unit before you can save an item.</Alert>}<Box component="form" onSubmit={saveItem}><Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 2 }}><TextField label="Item code" value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} required inputProps={{ maxLength: 50 }} /><TextField label="Item name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required inputProps={{ maxLength: 160 }} /><TextField select label="Type" value={form.type} onChange={e => setForm({ ...form, type: e.target.value })}>{["Raw Material", "Finished Good", "Semi Finished", "Consumable"].map(type => <MenuItem key={type} value={type}>{type}</MenuItem>)}</TextField><TextField select label="Unit" value={form.unit} onChange={e => setForm({ ...form, unit: e.target.value })} required disabled={units.length === 0}>{units.map(unit => <MenuItem key={unit.code} value={unit.code}>{unit.code} — {unit.name}</MenuItem>)}</TextField><TextField label="Opening stock" type="number" value={form.stock} onChange={e => setForm({ ...form, stock: e.target.value })} inputProps={{ min: 0, step: "0.001" }} /><TextField label="Minimum stock" type="number" value={form.minimumStock} onChange={e => setForm({ ...form, minimumStock: e.target.value })} inputProps={{ min: 0, step: "0.001" }} /></Box><Stack direction="row" justifyContent="flex-end" spacing={1.5} sx={{ mt: 3 }}><Button onClick={() => { setFormError(""); setPage("Items"); }}>Cancel</Button><Button type="submit" variant="contained" disabled={saving || units.length === 0}>{saving ? "Saving…" : "Save item"}</Button></Stack></Box></CardContent></Card>}
      {!["Dashboard", "Items"].includes(page) && <Card variant="outlined"><CardContent><Typography variant="h6">{page} screen foundation</Typography><Typography color="text.secondary" sx={{ mt: 1 }}>This module is planned for the next development step. The navigation and responsive layout are ready.</Typography></CardContent></Card>}
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 4 }}>SmartBiz ERP • Starter prototype • Demo figures only</Typography>
    </Box>
  </Box>;
}
