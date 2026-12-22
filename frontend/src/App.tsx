import { FormEvent, useEffect, useState } from "react";
import {
  Alert, AppBar, Box, Button, Card, CardContent, Checkbox, Chip, Divider, Drawer,
  FormControlLabel, IconButton, List, ListItemButton, ListItemIcon, ListItemText, MenuItem, Stack,
  Table, TableBody, TableCell, TableHead, TableRow, TextField, Toolbar,
  Typography, useMediaQuery
} from "@mui/material";
import DashboardRoundedIcon from "@mui/icons-material/DashboardRounded";
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined";
import FactoryOutlinedIcon from "@mui/icons-material/FactoryOutlined";
import ShoppingCartOutlinedIcon from "@mui/icons-material/ShoppingCartOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import MenuIcon from "@mui/icons-material/Menu";
import AddIcon from "@mui/icons-material/Add";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import StorefrontOutlinedIcon from "@mui/icons-material/StorefrontOutlined";

const nav = [
  ["Dashboard", <DashboardRoundedIcon />],
  ["Items", <Inventory2OutlinedIcon />],
  ["Suppliers", <StorefrontOutlinedIcon />],
  ["Purchases", <ShoppingCartOutlinedIcon />],
  ["Production", <FactoryOutlinedIcon />],
  ["Sales", <ReceiptLongOutlinedIcon />]
] as const;

type Item = { id: string; code: string; name: string; type: string; unit: string; stock: number; minimumStock: number };
type UnitOption = { code: string; name: string };
type PurchaseItem = { id: string; code: string; name: string; unit: string };
type Supplier = { id: string; name: string };
type PurchaseOrder = { id: string; number: string; supplier: string; date: string; status: string; lineCount: number; total: number };
type PurchaseOrderDetail = { id: string; number: string; supplierId: string; date: string; status: string; notes: string; lines: Array<{ itemId: string; quantity: number; rate: number; taxPercent: number }> };
type PurchaseLine = { itemId: string; quantity: string; rate: string; taxPercent: string };
type SupplierSiteDraft = { siteCode: string; siteName: string; siteType: string; contactPerson: string; phone: string; email: string; gstin: string; address: string; city: string; state: string; postalCode: string; isPrimary: boolean };
type SupplierSite = Pick<SupplierSiteDraft, "siteCode" | "siteName" | "siteType" | "city" | "state" | "isPrimary"> & { id: string };
type SupplierRecord = { id: string; name: string; contactPerson: string | null; phone: string | null; email: string | null; gstin: string | null; openingBalance: number; sites: SupplierSite[] };

const api = (path: string) => fetch(`/api${path}`);
const localDate = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
const makeOrderNumber = () => `PO-${new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14)}`;
const formatMoney = (amount: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(amount);
const lineTotal = (line: PurchaseLine) => Number(line.quantity || 0) * Number(line.rate || 0) * (1 + Number(line.taxPercent || 0) / 100);
const blankSite = (isPrimary = false): SupplierSiteDraft => ({ siteCode: "", siteName: "", siteType: "PURCHASING", contactPerson: "", phone: "", email: "", gstin: "", address: "", city: "", state: "", postalCode: "", isPrimary });

function SupplierSiteFields({ site, onChange }: { site: SupplierSiteDraft; onChange: (site: SupplierSiteDraft) => void }) {
  const field = <K extends keyof SupplierSiteDraft>(key: K, value: SupplierSiteDraft[K]) => onChange({ ...site, [key]: value });
  return <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", lg: "repeat(3, 1fr)" }, gap: 2 }}>
    <TextField label="Site code" value={site.siteCode} onChange={(e) => field("siteCode", e.target.value)} required inputProps={{ maxLength: 40 }} />
    <TextField label="Site name" value={site.siteName} onChange={(e) => field("siteName", e.target.value)} required inputProps={{ maxLength: 120 }} />
    <TextField select label="Site use" value={site.siteType} onChange={(e) => field("siteType", e.target.value)}><MenuItem value="PURCHASING">Purchasing / delivery</MenuItem><MenuItem value="PAYMENT">Payment / billing</MenuItem><MenuItem value="BOTH">Both</MenuItem></TextField>
    <TextField label="Contact person" value={site.contactPerson} onChange={(e) => field("contactPerson", e.target.value)} inputProps={{ maxLength: 120 }} />
    <TextField label="Phone" value={site.phone} onChange={(e) => field("phone", e.target.value)} inputProps={{ maxLength: 30 }} />
    <TextField label="Email" type="email" value={site.email} onChange={(e) => field("email", e.target.value)} inputProps={{ maxLength: 160 }} />
    <TextField label="GSTIN" value={site.gstin} onChange={(e) => field("gstin", e.target.value)} inputProps={{ maxLength: 15 }} />
    <TextField label="City" value={site.city} onChange={(e) => field("city", e.target.value)} inputProps={{ maxLength: 80 }} />
    <TextField label="State" value={site.state} onChange={(e) => field("state", e.target.value)} inputProps={{ maxLength: 80 }} />
    <TextField label="Postal code" value={site.postalCode} onChange={(e) => field("postalCode", e.target.value)} inputProps={{ maxLength: 12 }} />
    <TextField label="Address" value={site.address} onChange={(e) => field("address", e.target.value)} multiline minRows={2} sx={{ gridColumn: { lg: "span 2" } }} />
    <FormControlLabel control={<Checkbox checked={site.isPrimary} onChange={(e) => field("isPrimary", e.target.checked)} />} label="Primary supplier site" />
  </Box>;
}

function Metric({ label, value, note }: { label: string; value: string; note: string }) {
  return <Card variant="outlined"><CardContent><Typography color="text.secondary" variant="body2">{label}</Typography><Typography variant="h5" fontWeight={700} sx={{ my: 1 }}>{value}</Typography><Typography color="text.secondary" variant="caption">{note}</Typography></CardContent></Card>;
}

export default function App() {
  const [page, setPage] = useState("Dashboard");
  const [mobileOpen, setMobileOpen] = useState(false);
  const mobile = useMediaQuery("(max-width:800px)");

  const [items, setItems] = useState<Item[]>([]);
  const [units, setUnits] = useState<UnitOption[]>([]);
  const [itemsError, setItemsError] = useState("");
  const [itemSaving, setItemSaving] = useState(false);
  const [itemError, setItemError] = useState("");
  const [itemForm, setItemForm] = useState({ code: "", name: "", type: "Raw Material", unit: "", stock: "0", minimumStock: "0" });

  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [purchaseItems, setPurchaseItems] = useState<PurchaseItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchasesError, setPurchasesError] = useState("");
  const [purchaseSaving, setPurchaseSaving] = useState(false);
  const [purchaseError, setPurchaseError] = useState("");
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [purchaseForm, setPurchaseForm] = useState({ number: makeOrderNumber(), date: localDate(), status: "DRAFT", supplierId: "new", newSupplierName: "", notes: "" });
  const [purchaseLines, setPurchaseLines] = useState<PurchaseLine[]>([{ itemId: "", quantity: "1", rate: "0", taxPercent: "0" }]);

  const [supplierRecords, setSupplierRecords] = useState<SupplierRecord[]>([]);
  const [suppliersError, setSuppliersError] = useState("");
  const [supplierSaving, setSupplierSaving] = useState(false);
  const [supplierFormError, setSupplierFormError] = useState("");
  const [supplierForm, setSupplierForm] = useState({ name: "", contactPerson: "", phone: "", email: "", gstin: "", address: "", openingBalance: "0" });
  const [supplierSites, setSupplierSites] = useState<SupplierSiteDraft[]>([blankSite(true)]);
  const [siteSupplierId, setSiteSupplierId] = useState("");
  const [siteForm, setSiteForm] = useState<SupplierSiteDraft>(blankSite());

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

  const loadPurchases = async () => {
    setPurchasesError("");
    try {
      const [ordersResponse, optionsResponse] = await Promise.all([api("/purchases"), api("/purchases/options")]);
      const ordersData = await ordersResponse.json();
      const optionsData = await optionsResponse.json();
      if (!ordersResponse.ok) throw new Error(ordersData.error ?? "Could not load purchase orders.");
      if (!optionsResponse.ok) throw new Error(optionsData.error ?? "Could not load purchase order options.");
      setOrders(ordersData as PurchaseOrder[]);
      setPurchaseItems(optionsData.items as PurchaseItem[]);
      setSuppliers(optionsData.suppliers as Supplier[]);
    } catch (error) {
      setPurchasesError(error instanceof Error ? error.message : "Could not connect to the SmartBiz API.");
    }
  };

  const loadSuppliers = async () => {
    setSuppliersError("");
    try {
      const response = await api("/suppliers");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not load suppliers.");
      setSupplierRecords(data as SupplierRecord[]);
    } catch (error) {
      setSuppliersError(error instanceof Error ? error.message : "Could not connect to the SmartBiz API.");
    }
  };

  useEffect(() => {
    if (page === "Items") void loadItems();
    if (page === "Suppliers") void loadSuppliers();
    if (page === "Purchases") void loadPurchases();
  }, [page]);

  const saveItem = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setItemSaving(true);
    setItemError("");
    try {
      const response = await fetch("/api/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...itemForm, stock: Number(itemForm.stock), minimumStock: Number(itemForm.minimumStock) })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save the item.");
      await loadItems();
      setPage("Items");
    } catch (error) {
      setItemError(error instanceof Error ? error.message : "Could not save the item.");
    } finally {
      setItemSaving(false);
    }
  };

  const startItem = () => {
    setItemForm({ code: "", name: "", type: "Raw Material", unit: units[0]?.code ?? "", stock: "0", minimumStock: "0" });
    setItemError("");
    setPage("New Item");
  };

  const startPurchaseOrder = () => {
    setEditingOrderId(null);
    setPurchaseForm({ number: makeOrderNumber(), date: localDate(), status: "DRAFT", supplierId: "new", newSupplierName: "", notes: "" });
    setPurchaseLines([{ itemId: purchaseItems[0]?.id ?? "", quantity: "1", rate: "0", taxPercent: "0" }]);
    setPurchaseError("");
    setPage("New Purchase Order");
  };

  const editPurchaseOrder = async (id: string) => {
    setPurchaseError("");
    try {
      const response = await api(`/purchases/${id}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not load the purchase order.");
      const order = result as PurchaseOrderDetail;
      setEditingOrderId(order.id);
      setPurchaseForm({ number: order.number, date: order.date, status: order.status, supplierId: order.supplierId, newSupplierName: "", notes: order.notes });
      setPurchaseLines(order.lines.map((line) => ({ itemId: line.itemId, quantity: String(line.quantity), rate: String(line.rate), taxPercent: String(line.taxPercent) })));
      setPage(order.status === "DRAFT" ? "Edit Purchase Order" : "View Purchase Order");
    } catch (error) {
      setPurchaseError(error instanceof Error ? error.message : "Could not load the purchase order.");
    }
  };

  const savePurchaseOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPurchaseSaving(true);
    setPurchaseError("");
    try {
      const response = await fetch(editingOrderId ? `/api/purchases/${editingOrderId}` : "/api/purchases", {
        method: editingOrderId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          poNumber: purchaseForm.number,
          orderDate: purchaseForm.date,
          status: purchaseForm.status,
          supplierId: purchaseForm.supplierId === "new" ? undefined : purchaseForm.supplierId,
          newSupplierName: purchaseForm.supplierId === "new" ? purchaseForm.newSupplierName : undefined,
          notes: purchaseForm.notes,
          lines: purchaseLines.map((line) => ({ itemId: line.itemId, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent) }))
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save the purchase order.");
      await loadPurchases();
      setEditingOrderId(null);
      setPage("Purchases");
    } catch (error) {
      setPurchaseError(error instanceof Error ? error.message : "Could not save the purchase order.");
    } finally {
      setPurchaseSaving(false);
    }
  };

  const startSupplier = () => {
    setSupplierForm({ name: "", contactPerson: "", phone: "", email: "", gstin: "", address: "", openingBalance: "0" });
    setSupplierSites([blankSite(true)]);
    setSupplierFormError("");
    setPage("New Supplier");
  };

  const saveSupplier = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSupplierSaving(true);
    setSupplierFormError("");
    try {
      const response = await fetch("/api/suppliers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...supplierForm, openingBalance: Number(supplierForm.openingBalance), sites: supplierSites })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save the supplier.");
      await loadSuppliers();
      setPage("Suppliers");
    } catch (error) {
      setSupplierFormError(error instanceof Error ? error.message : "Could not save the supplier.");
    } finally {
      setSupplierSaving(false);
    }
  };

  const startSupplierSite = (supplierId: string) => {
    setSiteSupplierId(supplierId);
    setSiteForm(blankSite());
    setSupplierFormError("");
    setPage("New Supplier Site");
  };

  const saveSupplierSite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSupplierSaving(true);
    setSupplierFormError("");
    try {
      const response = await fetch(`/api/suppliers/${siteSupplierId}/sites`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(siteForm)
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save the supplier site.");
      await loadSuppliers();
      setPage("Suppliers");
    } catch (error) {
      setSupplierFormError(error instanceof Error ? error.message : "Could not save the supplier site.");
    } finally {
      setSupplierSaving(false);
    }
  };

  const sidebar = <Box sx={{ width: 240, pt: 2 }}>
    <Box sx={{ px: 2.5, pb: 2 }}><Typography variant="h6" fontWeight={800} color="primary">SmartBiz</Typography><Typography variant="caption" color="text.secondary">Manufacturing ERP</Typography></Box>
    <Divider />
    <List>{nav.map(([label, icon]) => <ListItemButton key={label} selected={page === label || (["New Purchase Order", "Edit Purchase Order", "View Purchase Order"].includes(page) && label === "Purchases") || (["New Supplier", "New Supplier Site"].includes(page) && label === "Suppliers")} onClick={() => { setPage(label); setMobileOpen(false); }}><ListItemIcon>{icon}</ListItemIcon><ListItemText primary={label} /></ListItemButton>)}</List>
  </Box>;

  const heading = page === "New Purchase Order" ? "Create purchase order" : page === "Edit Purchase Order" ? "Edit purchase order" : page === "View Purchase Order" ? "Purchase order" : page === "New Supplier" ? "Create supplier" : page === "New Supplier Site" ? "Add supplier site" : page;
  const headingDescription = ["New Purchase Order", "Edit Purchase Order"].includes(page) ? "Choose a supplier, edit line items, and save the order to your database." : page === "View Purchase Order" ? "Review the saved purchase order and its line items." : ["New Supplier", "New Supplier Site"].includes(page) ? "Store supplier contacts and purchasing or payment locations." : "A simple view of your manufacturing business.";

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
        <Box><Typography variant="h4" fontWeight={800}>{heading}</Typography><Typography color="text.secondary">{headingDescription}</Typography></Box>
        {page === "Purchases" && <Button variant="contained" startIcon={<AddIcon />} onClick={startPurchaseOrder}>Create Purchase Order</Button>}
        {page === "Items" && <Button variant="contained" startIcon={<AddIcon />} onClick={startItem}>Add Item</Button>}
        {page === "Suppliers" && <Button variant="contained" startIcon={<AddIcon />} onClick={startSupplier}>Add Supplier</Button>}
        {!["Purchases", "Items", "Suppliers", "New Item", "New Purchase Order", "Edit Purchase Order", "View Purchase Order", "New Supplier", "New Supplier Site"].includes(page) && <Button variant="contained" startIcon={<AddIcon />} onClick={() => setPage("New Transaction")}>Quick Action</Button>}
        {["New Purchase Order", "Edit Purchase Order", "View Purchase Order"].includes(page) && <Button startIcon={<ArrowBackIcon />} onClick={() => { setEditingOrderId(null); setPage("Purchases"); }}>Back to purchases</Button>}
        {["New Supplier", "New Supplier Site"].includes(page) && <Button startIcon={<ArrowBackIcon />} onClick={() => setPage("Suppliers")}>Back to suppliers</Button>}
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

      {page === "Items" && <Card variant="outlined"><CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}><Typography variant="h6" fontWeight={700}>Item master</Typography><Chip label="Database" size="small" color="primary" variant="outlined" /></Stack>
        {itemsError && <Alert severity="error" sx={{ mb: 2 }}>{itemsError}</Alert>}
        <Table size="small"><TableHead><TableRow>{["Item code", "Item name", "Type", "Unit", "Stock", "Status"].map((label) => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead><TableBody>
          {items.map((item) => { const low = item.minimumStock > 0 && item.stock <= item.minimumStock; return <TableRow key={item.id} hover><TableCell>{item.code}</TableCell><TableCell>{item.name}</TableCell><TableCell>{item.type}</TableCell><TableCell>{item.unit}</TableCell><TableCell>{item.stock.toFixed(2)}</TableCell><TableCell><Chip size="small" color={low ? "warning" : "success"} label={low ? "Low stock" : "In stock"} /></TableCell></TableRow>; })}
          {!itemsError && items.length === 0 && <TableRow><TableCell colSpan={6} align="center">No items yet. Add an item to get started.</TableCell></TableRow>}
        </TableBody></Table>
      </CardContent></Card>}

      {page === "New Item" && <Card variant="outlined"><CardContent>
        <Typography variant="h6" fontWeight={700} sx={{ mb: 2 }}>Add item</Typography>
        {itemError && <Alert severity="error" sx={{ mb: 2 }}>{itemError}</Alert>}
        {units.length === 0 && !itemError && <Alert severity="info" sx={{ mb: 2 }}>Units configured for the first company will appear here. The database must contain a company and unit before you can save an item.</Alert>}
        <Box component="form" onSubmit={saveItem}>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 2 }}>
            <TextField label="Item code" value={itemForm.code} onChange={(e) => setItemForm({ ...itemForm, code: e.target.value })} required inputProps={{ maxLength: 50 }} />
            <TextField label="Item name" value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} required inputProps={{ maxLength: 160 }} />
            <TextField select label="Type" value={itemForm.type} onChange={(e) => setItemForm({ ...itemForm, type: e.target.value })}>{["Raw Material", "Finished Good", "Semi Finished", "Consumable"].map((type) => <MenuItem key={type} value={type}>{type}</MenuItem>)}</TextField>
            <TextField select label="Unit" value={itemForm.unit} onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })} required disabled={units.length === 0}>{units.map((unit) => <MenuItem key={unit.code} value={unit.code}>{unit.code} — {unit.name}</MenuItem>)}</TextField>
            <TextField label="Opening stock" type="number" value={itemForm.stock} onChange={(e) => setItemForm({ ...itemForm, stock: e.target.value })} inputProps={{ min: 0, step: "0.001" }} />
            <TextField label="Minimum stock" type="number" value={itemForm.minimumStock} onChange={(e) => setItemForm({ ...itemForm, minimumStock: e.target.value })} inputProps={{ min: 0, step: "0.001" }} />
          </Box>
          <Stack direction="row" justifyContent="flex-end" spacing={1.5} sx={{ mt: 3 }}><Button onClick={() => setPage("Items")}>Cancel</Button><Button type="submit" variant="contained" disabled={itemSaving || units.length === 0}>{itemSaving ? "Saving…" : "Save item"}</Button></Stack>
        </Box>
      </CardContent></Card>}

      {page === "Suppliers" && <Card variant="outlined"><CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}><Typography variant="h6" fontWeight={700}>Supplier directory</Typography><Chip label={`${supplierRecords.length} suppliers`} size="small" color="primary" variant="outlined" /></Stack>
        {suppliersError && <Alert severity="error" sx={{ mb: 2 }}>{suppliersError}</Alert>}
        <Table size="small"><TableHead><TableRow>{["Supplier", "Contact", "GSTIN", "Sites", "Opening balance", "Actions"].map((label) => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead><TableBody>
          {supplierRecords.map((supplier) => <TableRow key={supplier.id} hover>
            <TableCell><Typography fontWeight={600}>{supplier.name}</Typography><Typography variant="caption" color="text.secondary">{supplier.email ?? ""}</Typography></TableCell>
            <TableCell>{supplier.contactPerson ?? "—"}<br /><Typography variant="caption" color="text.secondary">{supplier.phone ?? ""}</Typography></TableCell>
            <TableCell>{supplier.gstin ?? "—"}</TableCell>
            <TableCell><Stack spacing={0.5}>{supplier.sites.map((site) => <Box key={site.id}><Chip size="small" variant={site.isPrimary ? "filled" : "outlined"} color={site.isPrimary ? "primary" : "default"} label={`${site.siteCode} · ${site.siteName}`} /><Typography variant="caption" display="block" color="text.secondary">{site.siteType} · {[site.city, site.state].filter(Boolean).join(", ") || "No location"}</Typography></Box>)}</Stack></TableCell>
            <TableCell>{formatMoney(supplier.openingBalance)}</TableCell>
            <TableCell><Button size="small" startIcon={<AddIcon />} onClick={() => startSupplierSite(supplier.id)}>Add site</Button></TableCell>
          </TableRow>)}
          {!suppliersError && supplierRecords.length === 0 && <TableRow><TableCell colSpan={6} align="center">No suppliers yet. Add a supplier with its first site to get started.</TableCell></TableRow>}
        </TableBody></Table>
      </CardContent></Card>}

      {page === "New Supplier" && <Card variant="outlined"><CardContent>
        <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>Supplier details</Typography>
        <Typography color="text.secondary" variant="body2" sx={{ mb: 2 }}>Supplier and site records are saved together.</Typography>
        {supplierFormError && <Alert severity="error" sx={{ mb: 2 }}>{supplierFormError}</Alert>}
        <Box component="form" onSubmit={saveSupplier}>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" }, gap: 2 }}>
            <TextField label="Supplier name" value={supplierForm.name} onChange={(e) => setSupplierForm({ ...supplierForm, name: e.target.value })} required inputProps={{ maxLength: 160 }} />
            <TextField label="Supplier GSTIN" value={supplierForm.gstin} onChange={(e) => setSupplierForm({ ...supplierForm, gstin: e.target.value })} inputProps={{ maxLength: 15 }} />
            <TextField label="Primary contact" value={supplierForm.contactPerson} onChange={(e) => setSupplierForm({ ...supplierForm, contactPerson: e.target.value })} inputProps={{ maxLength: 120 }} />
            <TextField label="Phone" value={supplierForm.phone} onChange={(e) => setSupplierForm({ ...supplierForm, phone: e.target.value })} inputProps={{ maxLength: 30 }} />
            <TextField label="Email" type="email" value={supplierForm.email} onChange={(e) => setSupplierForm({ ...supplierForm, email: e.target.value })} inputProps={{ maxLength: 160 }} />
            <TextField label="Opening balance" type="number" value={supplierForm.openingBalance} onChange={(e) => setSupplierForm({ ...supplierForm, openingBalance: e.target.value })} inputProps={{ min: 0, step: "0.01" }} />
            <TextField label="Supplier address" value={supplierForm.address} onChange={(e) => setSupplierForm({ ...supplierForm, address: e.target.value })} multiline minRows={2} sx={{ gridColumn: { md: "1 / -1" } }} />
          </Box>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 3, mb: 1 }}><Typography variant="subtitle1" fontWeight={700}>Supplier sites</Typography><Button startIcon={<AddIcon />} onClick={() => setSupplierSites([...supplierSites, blankSite()])}>Add site</Button></Stack>
          <Stack spacing={2}>{supplierSites.map((site, index) => <Card variant="outlined" key={index}><CardContent sx={{ "&:last-child": { pb: 2 } }}><Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}><Typography fontWeight={600}>Site {index + 1}</Typography><IconButton aria-label="Remove site" disabled={supplierSites.length === 1} onClick={() => setSupplierSites(supplierSites.filter((_, i) => i !== index))}><DeleteOutlineIcon /></IconButton></Stack><SupplierSiteFields site={site} onChange={(next) => setSupplierSites(supplierSites.map((current, i) => i === index ? next : next.isPrimary ? { ...current, isPrimary: false } : current))} /></CardContent></Card>)}</Stack>
          <Stack direction="row" justifyContent="flex-end" spacing={1.5} sx={{ mt: 3 }}><Button onClick={() => setPage("Suppliers")}>Cancel</Button><Button type="submit" variant="contained" disabled={supplierSaving}>{supplierSaving ? "Saving…" : "Save supplier and sites"}</Button></Stack>
        </Box>
      </CardContent></Card>}

      {page === "New Supplier Site" && <Card variant="outlined"><CardContent>
        <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>Add site to supplier</Typography>
        <Typography color="text.secondary" variant="body2" sx={{ mb: 2 }}>Add another delivery, purchasing, or payment location.</Typography>
        {supplierFormError && <Alert severity="error" sx={{ mb: 2 }}>{supplierFormError}</Alert>}
        <Box component="form" onSubmit={saveSupplierSite}>
          <TextField select label="Supplier" value={siteSupplierId} onChange={(e) => setSiteSupplierId(e.target.value)} required fullWidth sx={{ mb: 2 }}>{supplierRecords.map((supplier) => <MenuItem key={supplier.id} value={supplier.id}>{supplier.name}</MenuItem>)}</TextField>
          <SupplierSiteFields site={siteForm} onChange={setSiteForm} />
          <Stack direction="row" justifyContent="flex-end" spacing={1.5} sx={{ mt: 3 }}><Button onClick={() => setPage("Suppliers")}>Cancel</Button><Button type="submit" variant="contained" disabled={supplierSaving || supplierRecords.length === 0}>{supplierSaving ? "Saving…" : "Save supplier site"}</Button></Stack>
        </Box>
      </CardContent></Card>}

      {page === "Purchases" && <Card variant="outlined"><CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}><Typography variant="h6" fontWeight={700}>Purchase orders</Typography><Chip label={`${orders.length} orders`} size="small" color="primary" variant="outlined" /></Stack>
        {purchasesError && <Alert severity="error" sx={{ mb: 2 }}>{purchasesError}</Alert>}
        <Table size="small"><TableHead><TableRow>{["PO number", "Order date", "Supplier", "Lines", "Total", "Status", "Action"].map((label) => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead><TableBody>
          {orders.map((order) => <TableRow key={order.id} hover onClick={() => void editPurchaseOrder(order.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); void editPurchaseOrder(order.id); } }} tabIndex={0} role="button" aria-label={`Open purchase order ${order.number}`} sx={{ cursor: "pointer", "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: -2 } }}><TableCell>{order.number}</TableCell><TableCell>{order.date}</TableCell><TableCell>{order.supplier}</TableCell><TableCell>{order.lineCount}</TableCell><TableCell>{formatMoney(order.total)}</TableCell><TableCell><Chip size="small" color={order.status === "ORDERED" ? "primary" : "default"} label={order.status === "ORDERED" ? "Ordered" : "Draft"} /></TableCell><TableCell>{order.status === "DRAFT" ? <Button size="small" onClick={(event) => { event.stopPropagation(); void editPurchaseOrder(order.id); }}>Edit</Button> : <Typography variant="body2" color="text.secondary">Locked</Typography>}</TableCell></TableRow>)}
          {!purchasesError && orders.length === 0 && <TableRow><TableCell colSpan={7} align="center">No purchase orders yet. Create one to get started.</TableCell></TableRow>}
        </TableBody></Table>
      </CardContent></Card>}

      {["New Purchase Order", "Edit Purchase Order", "View Purchase Order"].includes(page) && <Card variant="outlined"><CardContent>
        <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>{page === "View Purchase Order" ? "Purchase order details" : editingOrderId ? "Edit order details" : "Order details"}</Typography>
        <Typography color="text.secondary" variant="body2" sx={{ mb: 2 }}>Select a supplier and add the items, quantities, rates, and applicable tax.</Typography>
        {purchaseError && <Alert severity="error" sx={{ mb: 2 }}>{purchaseError}</Alert>}
        {purchaseItems.length === 0 && <Alert severity="info" sx={{ mb: 2 }}>Add at least one active item before creating a purchase order.</Alert>}
        <Box component="form" onSubmit={savePurchaseOrder}>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" }, gap: 2 }}>
            <TextField label="PO number" value={purchaseForm.number} onChange={(e) => setPurchaseForm({ ...purchaseForm, number: e.target.value })} required disabled={page === "View Purchase Order"} inputProps={{ maxLength: 40 }} />
            <TextField label="Order date" type="date" value={purchaseForm.date} onChange={(e) => setPurchaseForm({ ...purchaseForm, date: e.target.value })} required disabled={page === "View Purchase Order"} InputLabelProps={{ shrink: true }} />
            <TextField select label="Supplier" value={purchaseForm.supplierId} onChange={(e) => setPurchaseForm({ ...purchaseForm, supplierId: e.target.value })} required disabled={page === "View Purchase Order"}><MenuItem value="new">Add a new supplier</MenuItem>{suppliers.map((supplier) => <MenuItem key={supplier.id} value={supplier.id}>{supplier.name}</MenuItem>)}</TextField>
            {purchaseForm.supplierId === "new" && <TextField label="New supplier name" value={purchaseForm.newSupplierName} onChange={(e) => setPurchaseForm({ ...purchaseForm, newSupplierName: e.target.value })} required disabled={page === "View Purchase Order"} inputProps={{ maxLength: 160 }} />}
            <TextField select label="Status" value={purchaseForm.status} onChange={(e) => setPurchaseForm({ ...purchaseForm, status: e.target.value })} disabled={page === "View Purchase Order"}><MenuItem value="DRAFT">Draft</MenuItem><MenuItem value="ORDERED">Ordered</MenuItem></TextField>
            <TextField label="Notes" value={purchaseForm.notes} onChange={(e) => setPurchaseForm({ ...purchaseForm, notes: e.target.value })} multiline minRows={2} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 2000 }} sx={{ gridColumn: { md: "1 / -1" } }} />
          </Box>

          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 3, mb: 1 }}><Typography variant="subtitle1" fontWeight={700}>Order lines</Typography>{page !== "View Purchase Order" && <Button startIcon={<AddIcon />} disabled={purchaseItems.length === 0} onClick={() => setPurchaseLines([...purchaseLines, { itemId: purchaseItems[0]?.id ?? "", quantity: "1", rate: "0", taxPercent: "0" }])}>Add line</Button>}</Stack>
          <Stack spacing={1.5}>{purchaseLines.map((line, index) => <Card variant="outlined" key={index}><CardContent sx={{ "&:last-child": { pb: 2 } }}><Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr 1fr", lg: "2fr 1fr 1.2fr 1fr 1.2fr auto" }, gap: 1.5, alignItems: "center" }}>
            <TextField select label="Item" value={line.itemId} onChange={(e) => setPurchaseLines(purchaseLines.map((current, i) => i === index ? { ...current, itemId: e.target.value } : current))} required disabled={page === "View Purchase Order"}>{purchaseItems.map((item) => <MenuItem key={item.id} value={item.id}>{item.code} · {item.name} ({item.unit})</MenuItem>)}</TextField>
            <TextField label="Quantity" type="number" value={line.quantity} onChange={(e) => setPurchaseLines(purchaseLines.map((current, i) => i === index ? { ...current, quantity: e.target.value } : current))} required disabled={page === "View Purchase Order"} inputProps={{ min: 0.001, step: "0.001" }} />
            <TextField label="Rate" type="number" value={line.rate} onChange={(e) => setPurchaseLines(purchaseLines.map((current, i) => i === index ? { ...current, rate: e.target.value } : current))} required disabled={page === "View Purchase Order"} inputProps={{ min: 0, step: "0.0001" }} />
            <TextField label="Tax %" type="number" value={line.taxPercent} onChange={(e) => setPurchaseLines(purchaseLines.map((current, i) => i === index ? { ...current, taxPercent: e.target.value } : current))} disabled={page === "View Purchase Order"} inputProps={{ min: 0, max: 100, step: "0.001" }} />
            <Box sx={{ px: 1 }}><Typography variant="caption" color="text.secondary">Line total</Typography><Typography fontWeight={700}>{formatMoney(lineTotal(line))}</Typography></Box>
            {page !== "View Purchase Order" && <IconButton aria-label="Remove line" disabled={purchaseLines.length === 1} onClick={() => setPurchaseLines(purchaseLines.filter((_, i) => i !== index))}><DeleteOutlineIcon /></IconButton>}
          </Box></CardContent></Card>)}</Stack>
          <Stack direction="row" justifyContent="flex-end" sx={{ mt: 2 }}><Typography variant="h6" fontWeight={800}>Order total: {formatMoney(purchaseLines.reduce((total, line) => total + lineTotal(line), 0))}</Typography></Stack>
          {page !== "View Purchase Order" && <Stack direction="row" justifyContent="flex-end" spacing={1.5} sx={{ mt: 3 }}><Button onClick={() => { setEditingOrderId(null); setPage("Purchases"); }}>Cancel</Button><Button type="submit" variant="contained" disabled={purchaseSaving || purchaseItems.length === 0}>{purchaseSaving ? "Saving…" : editingOrderId ? "Update purchase order" : "Save purchase order"}</Button></Stack>}
        </Box>
      </CardContent></Card>}

      {!['Dashboard', 'Items', 'New Item', 'Suppliers', 'New Supplier', 'New Supplier Site', 'Purchases', 'New Purchase Order', 'Edit Purchase Order', 'View Purchase Order'].includes(page) && <Card variant="outlined"><CardContent><Typography variant="h6">{page} screen foundation</Typography><Typography color="text.secondary" sx={{ mt: 1 }}>This module is planned for the next development step. The navigation and responsive layout are ready.</Typography></CardContent></Card>}
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 4 }}>SmartBiz ERP • Starter prototype • Demo figures only</Typography>
    </Box>
  </Box>;
}
