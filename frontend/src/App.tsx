import {OperationsReport} from "./components/OperationsReport";
import {Operations} from "./components/Operations";
import {Inventory} from "./components/Inventory";
import {Buying} from "./components/Buying";
import {MasterDirectory} from "./components/MasterDirectory";
import {Overview} from "./components/Overview";
import {MasterDetails} from "./components/MasterDetails";
import {ModuleConfiguration} from "./components/ModuleConfiguration";
import {Navigate,useLocation,useNavigate,useBlocker} from "react-router-dom";
import {resolve,url,visible,type Access} from "./navigation/registry";
import {PurchaseAllocation,type Allocation} from "./modules/projects/PurchaseAllocation";
import {ProjectModule} from "./modules/projects/ProjectModule";
import AccountTreeOutlinedIcon from "@mui/icons-material/AccountTreeOutlined";
import {DocumentActions} from "./components/documents/DocumentActions";
import Decimal from "decimal.js";
import { FormEvent, useEffect, useState } from "react";
import {
  Alert, Box, Button, Card, CardContent, Checkbox, Chip, FormControlLabel,
  IconButton, MenuItem, Stack, Tab, Tabs, Table, TableBody, TableCell, TableHead,
  TableRow, TextField, Typography, Tooltip
} from "@mui/material";
import DashboardRoundedIcon from "@mui/icons-material/DashboardRounded";
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined";
import FactoryOutlinedIcon from "@mui/icons-material/FactoryOutlined";
import ShoppingCartOutlinedIcon from "@mui/icons-material/ShoppingCartOutlined";
import ReceiptLongOutlinedIcon from "@mui/icons-material/ReceiptLongOutlined";
import AddIcon from "@mui/icons-material/Add";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import StorefrontOutlinedIcon from "@mui/icons-material/StorefrontOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import RefreshIcon from "@mui/icons-material/Refresh";
import PaymentsOutlinedIcon from "@mui/icons-material/PaymentsOutlined";
import WarningAmberOutlinedIcon from "@mui/icons-material/WarningAmberOutlined";
import SettingsOutlinedIcon from "@mui/icons-material/SettingsOutlined";
import { MetricCard, OrderPanel, PageHeader } from "./components/Ui";
import { AppShell } from "./components/AppShell";
import { SettingsPage } from "./components/SettingsPage";
import { LoginPage } from "./components/LoginPage";



type Preset={id:string;code:string;name:string;value:number};
type Item = { sellingPrice:string; categoryId:string|null; id: string; code: string; name: string; type: string; unit: string; stock: number; minimumStock: number };
type UnitOption = { code: string; name: string };
type PurchaseItem = { id: string; code: string; name: string; unit: string };
type SupplierSiteOption = { id: string; siteCode: string; siteName: string; isPrimary: boolean };
type Supplier = { id: string; name: string; sites?: SupplierSiteOption[] };
type WarehouseOption = { id: string; name: string; location: string | null; isDefault: boolean };
type PurchaseOrder = { id: string; number: string; supplier: string; date: string; status: string; lineCount: number; total: number; currencyCode?: string };
type PurchaseOrderDetail = { id: string; number: string; supplierId: string; supplierSiteId: string; date: string; expectedDate: string; status: string; buyerName: string; vendorReference: string; currencyCode: string; paymentTerms: string; deliveryTerms: string; shippingMethod: string; warehouseId: string; shipToName: string; shipToContact: string; shipToPhone: string; shipToAddress: string; shipToCity: string; shipToState: string; shipToPostalCode: string; shipToCountry: string; billToName: string; billToGstin: string; billToEmail: string; billToAddress: string; billToCity: string; billToState: string; billToPostalCode: string; billToCountry: string; notes: string; lines: Array<{ id?:string;allocations?:Allocation[];restricted?:boolean;itemId: string; quantity: number; rate: number; taxPercent: number; discountPercent: number; expectedDate: string }> };
type PurchaseLine = {id?:string;allocations?:Allocation[];restricted?:boolean; itemId: string; quantity: string; rate: string; taxPercent: string; discountPercent?: string; expectedDate?: string };
type SalesOrder = { id: string; number: string; customer: string; date: string; status: string; lineCount: number; total: number };
type SalesOrderDetail = { id: string; number: string; customerId: string; date: string; status: string; notes: string; lines: Array<{ itemId: string; quantity: number; rate: number; taxPercent: number }> };
type SalesItem = PurchaseItem & { sellingPrice: number };
type SupplierSiteDraft = { siteCode: string; siteName: string; siteType: string; contactPerson: string; phone: string; email: string; gstin: string; address: string; city: string; state: string; postalCode: string; isPrimary: boolean };
type SupplierSite = Pick<SupplierSiteDraft, "siteCode" | "siteName" | "siteType" | "city" | "state" | "isPrimary"> & { id: string };
type SupplierRecord = { id: string; name: string; contactPerson: string | null; phone: string | null; email: string | null; gstin: string | null; openingBalance: number; sites: SupplierSite[] };
type CustomerRecord = SupplierRecord;
type DashboardSummary = { todaySales: number; purchasesToday: number; lowStockItems: number; openProductionOrders: number; recentActivity: Array<{ id: string; kind: string; number: string; party: string; status: string; total: number; createdAt: string }>; asOf: string };

const api = (path: string) => fetch(`/api${path}`);
const localDate = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
};
const formatMoney = (amount: number, currency = "INR") => new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(amount);
function commercial(line:PurchaseLine){
  const gross=new Decimal(line.quantity||0).toDP(3).mul(new Decimal(line.rate||0).toDP(4)).toDP(2);
  const discount=gross.mul(new Decimal(line.discountPercent||0).toDP(3)).div(100).toDP(2);
  const taxable=gross.minus(discount);
  const tax=taxable.mul(new Decimal(line.taxPercent||0).toDP(3)).div(100).toDP(2);
  return {gross,discount,tax,total:taxable.plus(tax)};
}
const lineTotal=(l:PurchaseLine)=>commercial(l).total.toNumber();
const lineSubtotal=(l:PurchaseLine)=>commercial(l).gross.toNumber();
const lineDiscount=(l:PurchaseLine)=>commercial(l).discount.toNumber();
const lineTax=(l:PurchaseLine)=>commercial(l).tax.toNumber();
const blankSite = (isPrimary = false): SupplierSiteDraft => ({ siteCode: "", siteName: "", siteType: "PURCHASING", contactPerson: "", phone: "", email: "", gstin: "", address: "", city: "", state: "", postalCode: "", isPrimary });
const blankCustomerSite = (isPrimary = false): SupplierSiteDraft => ({ ...blankSite(isPrimary), siteType: "SALES" });

function SupplierSiteFields({ site, onChange, partyType = "supplier" }: { site: SupplierSiteDraft; onChange: (site: SupplierSiteDraft) => void; partyType?: "supplier" | "customer" }) {
  const field = <K extends keyof SupplierSiteDraft>(key: K, value: SupplierSiteDraft[K]) => onChange({ ...site, [key]: value });
  const siteUseOptions = partyType === "customer"
    ? [<MenuItem key="SALES" value="SALES">Sales</MenuItem>, <MenuItem key="DELIVERY" value="DELIVERY">Delivery</MenuItem>, <MenuItem key="BILLING" value="BILLING">Billing</MenuItem>, <MenuItem key="BOTH" value="BOTH">Sales and delivery</MenuItem>]
    : [<MenuItem key="PURCHASING" value="PURCHASING">Purchasing / delivery</MenuItem>, <MenuItem key="PAYMENT" value="PAYMENT">Payment / billing</MenuItem>, <MenuItem key="BOTH" value="BOTH">Both</MenuItem>];
  return <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, 1fr)", lg: "repeat(3, 1fr)" }, gap: 2 }}>
    <TextField label="Site code" value={site.siteCode} onChange={(e) => field("siteCode", e.target.value)} required inputProps={{ maxLength: 40 }} />
    <TextField label="Site name" value={site.siteName} onChange={(e) => field("siteName", e.target.value)} required inputProps={{ maxLength: 120 }} />
    <TextField select label="Site use" value={site.siteType} onChange={(e) => field("siteType", e.target.value)}>{siteUseOptions}</TextField>
    <TextField label="Contact person" value={site.contactPerson} onChange={(e) => field("contactPerson", e.target.value)} inputProps={{ maxLength: 120 }} />
    <TextField label="Phone" value={site.phone} onChange={(e) => field("phone", e.target.value)} inputProps={{ maxLength: 30 }} />
    <TextField label="Email" type="email" value={site.email} onChange={(e) => field("email", e.target.value)} inputProps={{ maxLength: 160 }} />
    <TextField label="GSTIN" value={site.gstin} onChange={(e) => field("gstin", e.target.value)} inputProps={{ maxLength: 15 }} />
    <TextField label="City" value={site.city} onChange={(e) => field("city", e.target.value)} inputProps={{ maxLength: 80 }} />
    <TextField label="State" value={site.state} onChange={(e) => field("state", e.target.value)} inputProps={{ maxLength: 80 }} />
    <TextField label="Postal code" value={site.postalCode} onChange={(e) => field("postalCode", e.target.value)} inputProps={{ maxLength: 12 }} />
    <TextField label="Address" value={site.address} onChange={(e) => field("address", e.target.value)} multiline minRows={2} sx={{ gridColumn: { lg: "span 2" } }} />
    <FormControlLabel control={<Checkbox checked={site.isPrimary} onChange={(e) => field("isPrimary", e.target.checked)} />} label={`Primary ${partyType} site`} />
  </Box>;
}

export default function App() {
  const [projectDirty,setProjectDirty]=useState(false);

  const [session, setSession] = useState<Access & { user: { fullName: string; companyName: string } } | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [loginIdentifier, setLoginIdentifier] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [loginError, setLoginError] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  useEffect(() => { fetch("/api/auth/me").then((r) => r.ok ? r.json() : null).then((data) => setSession(data)).catch(() => setSession(null)).finally(() => setSessionReady(true)); }, []);
  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setLoginBusy(true); setLoginError("");
    try {
      const response = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ identifier: loginIdentifier, password: loginPassword }) });
      const body = await response.text();
      let data: { error?: string; user?: { fullName: string; companyName: string } } = {};
      try { data = body ? JSON.parse(body) : {}; } catch { /* handled with a safe message below */ }
      if (!response.ok) throw new Error(data.error ?? (response.status >= 500 ? "SmartBiz could not reach the database. Please try again shortly." : "Sign in failed. Check your details and try again."));
      if (!data.user) throw new Error("SmartBiz returned an incomplete sign-in response. Please retry.");
      const profile=await api("/auth/me"); if(!profile.ok) throw Error("Unable to load permissions."); setSession(await profile.json()); setLoginPassword("");
    } catch (error) {
      setLoginError(error instanceof TypeError ? "Could not connect to SmartBiz. Check that the backend is running and retry." : error instanceof Error ? error.message : "Sign in failed.");
    } finally { setLoginBusy(false); }
  };
  const signOut = async () => { await fetch("/api/auth/logout", { method: "POST" }).catch(() => undefined); setSession(null); window.location.replace("/"); };
  const location=useLocation(), navigate=useNavigate();
  const route=session?resolve(location.pathname.replace(/\/+$/,"")||"/",session):undefined;
  const page=route?.page||"";
  const has=(p:string)=>!!session?.permissions.includes(p);
  const setPage=(name:string)=>navigate(url(name));
  const blocker=useBlocker(projectDirty);
  useEffect(()=>{
    if(blocker.state==="blocked"){
      if(confirm("Discard unsaved proposal changes?")){setProjectDirty(false);blocker.proceed()}
      else blocker.reset();
    }
  },[blocker]);
  useEffect(()=>{
    if(!session)return;
    let alive=true;
    const update=async()=>{
      try{
        const r=await api("/auth/me");
        if(!alive)return;
        if(r.status===401){window.location.reload();return}
        if(r.ok){
          const next=await r.json();
          if(alive&&JSON.stringify({...next,navigation:null})!==JSON.stringify({...session,navigation:null}))window.location.reload();
        }
      }catch{/* Keep the current screen during transient network failures. */}
    };
    const channel=typeof BroadcastChannel==="undefined"?null:new BroadcastChannel("smartbiz-access");
    if(channel)channel.onmessage=event=>{if(event.data==="refresh")void update()};
    window.addEventListener("focus",update);
    const timer=window.setInterval(update,60000);
    return ()=>{alive=false;channel?.close();window.clearInterval(timer);window.removeEventListener("focus",update)};
  },[session]);
  const [ready,markReady]=useState("");
  const [directoryQuery,searchDirectory]=useState("");
  useEffect(()=>searchDirectory(""),[location.pathname]);
  const [items, setItems] = useState<Item[]>([]);
  const [categories,setCategories]=useState<{id:string;name:string}[]>([]);
  const [taxes,setTaxes]=useState<Preset[]>([]),[terms,setTerms]=useState<Preset[]>([]);
  const [assigning,setAssigning]=useState(false);
  async function assignCategory(item:Item,categoryId:string|null){
    setAssigning(true);setItemsError("");
    try{
      const response=await fetch("/api/items/"+item.id+"/category",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({categoryId,previous:item.categoryId})});
      if(!response.ok)throw Error((await response.json()).error);
      setItems(rows=>rows.map(r=>r.id===item.id?{...r,categoryId}:r));
    }catch(e){setItemsError((e as Error).message)}finally{setAssigning(false)}
  }
  const [units, setUnits] = useState<UnitOption[]>([]);
  const [itemsError, setItemsError] = useState("");
  const [itemSaving, setItemSaving] = useState(false);
  const [itemError, setItemError] = useState("");
  const [itemForm, setItemForm] = useState({ categoryId:"", code: "", name: "", type: "Raw Material", unit: "", stock: "0", minimumStock: "0" });
  const [dashboardSummary, setDashboardSummary] = useState<DashboardSummary | null>(null);
  const [dashboardError, setDashboardError] = useState("");
  const [dashboardLoading, setDashboardLoading] = useState(false);

  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [purchaseItems, setPurchaseItems] = useState<PurchaseItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchaseWarehouses, setPurchaseWarehouses] = useState<WarehouseOption[]>([]);
  const [purchaseCompany, setPurchaseCompany] = useState({ name: "", address: "", gstin: "" });
  const [purchasesError, setPurchasesError] = useState("");
  const [purchaseSaving, setPurchaseSaving] = useState(false);
  const [purchaseKey, setPurchaseKey]=useState("");
  const [purchaseWarning,setPurchaseWarning]=useState("");
  const [purchaseError, setPurchaseError] = useState("");
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [purchaseForm, setPurchaseForm] = useState({ number: "", date: localDate(), expectedDate: "", status: "DRAFT", supplierId: "new", newSupplierName: "", supplierSiteId: "", warehouseId: "", buyerName: "", vendorReference: "", currencyCode: "INR", paymentTerms: "Net 30", deliveryTerms: "", shippingMethod: "", shipToName: "", shipToContact: "", shipToPhone: "", shipToAddress: "", shipToCity: "", shipToState: "", shipToPostalCode: "", shipToCountry: "India", billToName: "", billToGstin: "", billToEmail: "", billToAddress: "", billToCity: "", billToState: "", billToPostalCode: "", billToCountry: "India", notes: "" });
  const [purchaseLines, setPurchaseLines] = useState<PurchaseLine[]>([{ itemId: "", quantity: "1", rate: "0", taxPercent: "0", discountPercent: "0", expectedDate: "" }]);
  const [purchaseTab, setPurchaseTab] = useState(0);

  const [salesOrders, setSalesOrders] = useState<SalesOrder[]>([]);
  const [salesItems, setSalesItems] = useState<SalesItem[]>([]);
  const [salesCustomers, setSalesCustomers] = useState<Supplier[]>([]);
  const [salesError, setSalesError] = useState("");
  const [salesSaving, setSalesSaving] = useState(false);
  const [editingSalesId, setEditingSalesId] = useState<string | null>(null);
  const [salesForm, setSalesForm] = useState({ number: "", date: localDate(), status: "DRAFT", customerId: "new", newCustomerName: "", notes: "" });
  const [salesLines, setSalesLines] = useState<PurchaseLine[]>([{ itemId: "", quantity: "1", rate: "0", taxPercent: "0" }]);

  const [supplierRecords, setSupplierRecords] = useState<SupplierRecord[]>([]);
  const [suppliersError, setSuppliersError] = useState("");
  const [supplierSaving, setSupplierSaving] = useState(false);
  const [supplierFormError, setSupplierFormError] = useState("");
  const [supplierForm, setSupplierForm] = useState({ name: "", contactPerson: "", phone: "", email: "", gstin: "", address: "", openingBalance: "0" });
  const [supplierSites, setSupplierSites] = useState<SupplierSiteDraft[]>([blankSite(true)]);
  const [siteSupplierId, setSiteSupplierId] = useState("");
  const [siteForm, setSiteForm] = useState<SupplierSiteDraft>(blankSite());
  const [customerRecords, setCustomerRecords] = useState<CustomerRecord[]>([]);
  const [customersError, setCustomersError] = useState("");
  const [customerSaving, setCustomerSaving] = useState(false);
  const [customerFormError, setCustomerFormError] = useState("");
  const [customerForm, setCustomerForm] = useState({ name: "", contactPerson: "", phone: "", email: "", gstin: "", address: "", openingBalance: "0" });
  const [customerSites, setCustomerSites] = useState<SupplierSiteDraft[]>([blankCustomerSite(true)]);
  const [siteCustomerId, setSiteCustomerId] = useState("");
  const [customerSiteForm, setCustomerSiteForm] = useState<SupplierSiteDraft>(blankCustomerSite());

  const loadItems = async () => {
    setItemsError("");
    try {
      const [itemsResponse, optionsResponse] = await Promise.all([api("/items"), api("/items/options")]);
      const itemData = await itemsResponse.json();
      const optionData = await optionsResponse.json();
      if (!itemsResponse.ok) throw new Error(itemData.error ?? "Could not load items.");
      if (!optionsResponse.ok) throw new Error(optionData.error ?? "Could not load item units.");
      setItems(itemData as Item[]);
      setCategories(optionData.categories||[]);
      setUnits(optionData.units as UnitOption[]);
      if(page==="New Item")setItemForm(f=>({...f,unit:f.unit||optionData.units[0]?.code||""}));
    } catch (error) {
      setItemsError(error instanceof Error ? error.message : "Could not connect to the SmartBiz API.");
    }
  };

  const loadDashboard = async () => {
    setDashboardLoading(true);
    setDashboardError("");
    try {
      const response = await api("/dashboard/summary");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not load dashboard data.");
      setDashboardSummary(data as DashboardSummary);
    } catch (error) {
      setDashboardError(error instanceof Error ? error.message : "Could not connect to the SmartBiz API.");
    } finally {
      setDashboardLoading(false);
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
      setTaxes(optionsData.taxes||[]);setTerms(optionsData.terms||[]);
      setPurchaseItems(optionsData.items as PurchaseItem[]);
      setSuppliers(optionsData.suppliers as Supplier[]);
      setPurchaseWarehouses(optionsData.warehouses as WarehouseOption[]);
      if(page==="New Purchase Order")setPurchaseForm(f=>({...f,warehouseId:f.warehouseId||optionsData.warehouses.find((w:WarehouseOption)=>w.isDefault)?.id||""}));
      setPurchaseCompany({ name: optionsData.companyName ?? "", address: optionsData.companyAddress ?? "", gstin: optionsData.companyGstin ?? "" });
    } catch (error) {
      setPurchasesError(error instanceof Error ? error.message : "Could not connect to the SmartBiz API.");
    }
  };

  const loadSales = async (active=()=>true) => {
    setSalesError("");
    try {
      const [ordersResponse, optionsResponse] = await Promise.all([api("/sales"), api("/sales/options")]);
      const ordersData = await ordersResponse.json();
      const optionsData = await optionsResponse.json();
      if (!ordersResponse.ok) throw new Error(ordersData.error ?? "Could not load sales orders.");
      if (!optionsResponse.ok) throw new Error(optionsData.error ?? "Could not load sales order options.");
      if(!active())return;
      const first:SalesItem|undefined=optionsData.items[0];
      if(page==="New Sales Order"&&first)setSalesLines(rows=>rows.map((line,i)=>
        i===0&&!line.itemId&&line.rate==="0"?{...line,itemId:first.id,rate:String(first.sellingPrice)}:line));
      setSalesOrders(ordersData as SalesOrder[]);
      setTaxes(optionsData.taxes||[]);
      setSalesItems(optionsData.items as SalesItem[]);
      setSalesCustomers(optionsData.customers as Supplier[]);
    } catch (error) {
      setSalesError(error instanceof Error ? error.message : "Could not connect to the SmartBiz API.");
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

  const loadCustomers = async () => {
    setCustomersError("");
    try {
      const response = await api("/customers");
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not load customers.");
      setCustomerRecords(data as CustomerRecord[]);
    } catch (error) {
      setCustomersError(error instanceof Error ? error.message : "Could not connect to the SmartBiz API.");
    }
  };

  useEffect(() => {
    if (!session) return;
    let active=true;
    markReady("");
    const id=route?.id;
    if (page==="Dashboard") void loadDashboard();
    if (route?.screen.key==="items") void loadItems();
    if (route?.screen.key==="suppliers") void loadSuppliers();
    if (route?.screen.key==="customers") void loadCustomers();
    if (route?.screen.key==="po"){void loadPurchases();if(id)void loadPO(id,()=>active)}
    if (route?.screen.key==="so"){void loadSales(()=>active);if(id)void loadSO(id,()=>active)}
    if(page==="New Item")startItem();
    if(page==="New Purchase Order")startPurchaseOrder();
    if(page==="New Sales Order")startSalesOrder();
    if(page==="New Supplier")startSupplier();
    if(page==="New Customer")startCustomer();
    if(page==="New Supplier Site"&&id)startSupplierSite(id);
    if(page==="New Customer Site"&&id)startCustomerSite(id);
    return ()=>{active=false};
  }, [page, session,location.key]);

  useEffect(() => {
    if (!session || page !== "Dashboard") return;
    const timer = window.setInterval(() => void loadDashboard(), 30000);
    return () => window.clearInterval(timer);
  }, [page, session]);

  const saveItem = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setItemSaving(true);
    setItemError("");
    try {
      const response = await fetch("/api/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...itemForm, categoryId:itemForm.categoryId||null,stock: Number(itemForm.stock), minimumStock: Number(itemForm.minimumStock) })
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
    setItemForm({ categoryId:"", code: "", name: "", type: "Raw Material", unit: units[0]?.code ?? "", stock: "0", minimumStock: "0" });
    setItemError("");

  };

  const startPurchaseOrder = () => {
    setPurchaseKey(crypto.randomUUID());setPurchaseWarning("");
    setEditingOrderId(null);
    setPurchaseTab(0);
    setPurchaseForm({ number: "", date: localDate(), expectedDate: "", status: "DRAFT", supplierId: "new", newSupplierName: "", supplierSiteId: "", warehouseId: purchaseWarehouses.find((warehouse) => warehouse.isDefault)?.id ?? "", buyerName: "", vendorReference: "", currencyCode: "INR", paymentTerms: "Net 30", deliveryTerms: "", shippingMethod: "", shipToName: "", shipToContact: "", shipToPhone: "", shipToAddress: "", shipToCity: "", shipToState: "", shipToPostalCode: "", shipToCountry: "India", billToName: purchaseCompany.name, billToGstin: purchaseCompany.gstin, billToEmail: "", billToAddress: purchaseCompany.address, billToCity: "", billToState: "", billToPostalCode: "", billToCountry: "India", notes: "" });
    setPurchaseLines([{ itemId: purchaseItems[0]?.id ?? "", quantity: "1", rate: "0", taxPercent: "0", discountPercent: "0", expectedDate: "" }]);
    setPurchaseError("");

  };

  const editPurchaseOrder=(id:string)=>navigate(url("View Purchase Order",id));
  const loadPO = async (id: string, active:()=>boolean) => {
    setPurchaseError("");
    try {
      const response = await api(`/purchases/${id}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not load the purchase order.");
      if(!active())return;
      const order = result as PurchaseOrderDetail;
      setPurchaseTab(0);
      setPurchaseKey(crypto.randomUUID());setPurchaseWarning("");
      setEditingOrderId(order.id);
      setPurchaseForm({ number: order.number, date: order.date, expectedDate: order.expectedDate, status: order.status, supplierId: order.supplierId, newSupplierName: "", supplierSiteId: order.supplierSiteId, warehouseId: order.warehouseId, buyerName: order.buyerName, vendorReference: order.vendorReference, currencyCode: order.currencyCode || "INR", paymentTerms: order.paymentTerms, deliveryTerms: order.deliveryTerms, shippingMethod: order.shippingMethod, shipToName: order.shipToName, shipToContact: order.shipToContact, shipToPhone: order.shipToPhone, shipToAddress: order.shipToAddress, shipToCity: order.shipToCity, shipToState: order.shipToState, shipToPostalCode: order.shipToPostalCode, shipToCountry: order.shipToCountry, billToName: order.billToName, billToGstin: order.billToGstin, billToEmail: order.billToEmail, billToAddress: order.billToAddress, billToCity: order.billToCity, billToState: order.billToState, billToPostalCode: order.billToPostalCode, billToCountry: order.billToCountry, notes: order.notes });
      setPurchaseLines(order.lines.map((line) => ({ id:line.id,allocations:line.allocations,restricted:line.restricted,itemId: line.itemId, quantity: String(line.quantity), rate: String(line.rate), taxPercent: String(line.taxPercent), discountPercent: String(line.discountPercent), expectedDate: line.expectedDate })));
      const target=(order.status==="DRAFT"&&has("Purchase:edit")?"Edit ":"View ")+"Purchase Order";
      if(target!==page)navigate(url(target,id),{replace:true});
      else markReady(location.key);
    } catch (error) {
      if(!active())return;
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
          poNumber: purchaseForm.number,requestKey:purchaseKey,
          orderDate: purchaseForm.date,
          status: purchaseForm.status,
          supplierId: purchaseForm.supplierId === "new" ? undefined : purchaseForm.supplierId,
          newSupplierName: purchaseForm.supplierId === "new" ? purchaseForm.newSupplierName : undefined,
          supplierSiteId: purchaseForm.supplierSiteId || undefined,
          warehouseId: purchaseForm.warehouseId || undefined,
          expectedDate: purchaseForm.expectedDate || undefined,
          buyerName: purchaseForm.buyerName,
          vendorReference: purchaseForm.vendorReference,
          currencyCode: purchaseForm.currencyCode,
          paymentTerms: purchaseForm.paymentTerms,
          deliveryTerms: purchaseForm.deliveryTerms,
          shippingMethod: purchaseForm.shippingMethod,
          shipToName: purchaseForm.shipToName,
          shipToContact: purchaseForm.shipToContact,
          shipToPhone: purchaseForm.shipToPhone,
          shipToAddress: purchaseForm.shipToAddress,
          shipToCity: purchaseForm.shipToCity,
          shipToState: purchaseForm.shipToState,
          shipToPostalCode: purchaseForm.shipToPostalCode,
          shipToCountry: purchaseForm.shipToCountry,
          billToName: purchaseForm.billToName,
          billToGstin: purchaseForm.billToGstin,
          billToEmail: purchaseForm.billToEmail,
          billToAddress: purchaseForm.billToAddress,
          billToCity: purchaseForm.billToCity,
          billToState: purchaseForm.billToState,
          billToPostalCode: purchaseForm.billToPostalCode,
          billToCountry: purchaseForm.billToCountry,
          notes: purchaseForm.notes,
          lines: purchaseLines.map((line) => ({ id:line.id,allocations:line.allocations,itemId: line.itemId, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent), discountPercent: Number(line.discountPercent || 0), expectedDate: line.expectedDate || undefined }))
        })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save the purchase order.");
      setPurchaseWarning(result.warning||"");
      await loadPurchases();
      setEditingOrderId(null);
      setPage("Purchases");
    } catch (error) {
      setPurchaseError(error instanceof Error ? error.message : "Could not save the purchase order.");
    } finally {
      setPurchaseSaving(false);
    }
  };

  const startSalesOrder = () => {
    setEditingSalesId(null);
    setSalesForm({ number: "", date: localDate(), status: "DRAFT", customerId: "new", newCustomerName: "", notes: "" });
    setSalesLines([{ itemId: "", quantity: "1", rate: "0", taxPercent: "0" }]);
    setSalesError("");

  };

  const openSalesOrder=(id:string)=>navigate(url("View Sales Order",id));
  const loadSO = async (id: string, active:()=>boolean) => {
    setSalesError("");
    try {
      const response = await api(`/sales/${id}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not load the sales order.");
      if(!active())return;
      const order = result as SalesOrderDetail;
      setEditingSalesId(order.id);
      setSalesForm({ number: order.number, date: order.date, status: order.status, customerId: order.customerId, newCustomerName: "", notes: order.notes });
      setSalesLines(order.lines.map((line) => ({ itemId: line.itemId, quantity: String(line.quantity), rate: String(line.rate), taxPercent: String(line.taxPercent) })));
      const target=(order.status==="DRAFT"&&has("Sales:edit")?"Edit ":"View ")+"Sales Order";
      if(target!==page)navigate(url(target,id),{replace:true});
      else markReady(location.key);
    } catch (error) {
      if(!active())return;
      setSalesError(error instanceof Error ? error.message : "Could not load the sales order.");
    }
  };

  const saveSalesOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSalesSaving(true);
    setSalesError("");
    try {
      const response = await fetch(editingSalesId ? `/api/sales/${editingSalesId}` : "/api/sales", {
        method: editingSalesId ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderNumber: salesForm.number, orderDate: salesForm.date, status: salesForm.status, customerId: salesForm.customerId === "new" ? undefined : salesForm.customerId, newCustomerName: salesForm.customerId === "new" ? salesForm.newCustomerName : undefined, notes: salesForm.notes, lines: salesLines.map((line) => ({ itemId: line.itemId, quantity: Number(line.quantity), rate: Number(line.rate), taxPercent: Number(line.taxPercent) })) })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save the sales order.");
      await loadSales();
      setEditingSalesId(null);
      setPage("Sales");
    } catch (error) {
      setSalesError(error instanceof Error ? error.message : "Could not save the sales order.");
    } finally {
      setSalesSaving(false);
    }
  };

  const startSupplier = () => {
    setSupplierForm({ name: "", contactPerson: "", phone: "", email: "", gstin: "", address: "", openingBalance: "0" });
    setSupplierSites([blankSite(true)]);
    setSupplierFormError("");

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

  const startCustomer = () => {
    setCustomerForm({ name: "", contactPerson: "", phone: "", email: "", gstin: "", address: "", openingBalance: "0" });
    setCustomerSites([blankCustomerSite(true)]);
    setCustomerFormError("");

  };

  const saveCustomer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCustomerSaving(true);
    setCustomerFormError("");
    try {
      const response = await fetch("/api/customers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...customerForm, openingBalance: Number(customerForm.openingBalance), sites: customerSites }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save the customer.");
      await loadCustomers();
      setPage("Customers");
    } catch (error) {
      setCustomerFormError(error instanceof Error ? error.message : "Could not save the customer.");
    } finally {
      setCustomerSaving(false);
    }
  };

  const startCustomerSite = (customerId: string) => {
    setSiteCustomerId(customerId);
    setCustomerSiteForm(blankCustomerSite());
    setCustomerFormError("");

  };

  const saveCustomerSite = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setCustomerSaving(true);
    setCustomerFormError("");
    try {
      const response = await fetch(`/api/customers/${siteCustomerId}/sites`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(customerSiteForm) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not save the customer site.");
      await loadCustomers();
      setPage("Customers");
    } catch (error) {
      setCustomerFormError(error instanceof Error ? error.message : "Could not save the customer site.");
    } finally {
      setCustomerSaving(false);
    }
  };

  const [projectAlerts,setProjectAlerts]=useState<{kind:string;id:string;number:string}[]>([]);

  useEffect(()=>{
    setProjectAlerts([]);
    if(!session?.permissions?.includes("Projects:view"))return;
    let alive=true;
    const refresh=async()=>{try{const r=await api("/projects/notifications");if(r.ok){const alerts=await r.json();if(alive)setProjectAlerts(alerts)}}catch{/* retry on the next refresh */}};
    void refresh();
    const timer=window.setInterval(refresh,60000);
    window.addEventListener("project-update",refresh);
    return ()=>{alive=false;clearInterval(timer);window.removeEventListener("project-update",refresh)};
  },[session]);
  const openActivity = (kind: string, id: string) => {
    if(kind==="Project approval"){navigate("/projects/approvals/"+id);return}
    if (kind === "Purchase order") void editPurchaseOrder(id);
    else if (kind === "Sales order") void openSalesOrder(id);

  };

  const purchaseSubtotal = purchaseLines.reduce((total, line) => total + lineSubtotal(line), 0);
  const purchaseDiscount = purchaseLines.reduce((total, line) => total + lineDiscount(line), 0);
  const purchaseTax = purchaseLines.reduce((total, line) => total + lineTax(line), 0);
  const purchaseTotal = purchaseLines.reduce((total, line) => total + lineTotal(line), 0);
  const salesSubtotal = salesLines.reduce((total, line) => total + lineSubtotal(line), 0);
  const salesTax = salesLines.reduce((total, line) => total + lineTax(line), 0);
  const salesTotal = salesLines.reduce((total, line) => total + lineTotal(line), 0);
  const activeOrder = page.endsWith("Purchase Order") ? purchaseForm : page.endsWith("Sales Order") ? salesForm : undefined;

  const heading = page === "New Purchase Order" ? "Create purchase order" : page === "Edit Purchase Order" ? "Edit purchase order" : page === "View Purchase Order" ? "Purchase order" : page === "New Sales Order" ? "Create sales order" : page === "Edit Sales Order" ? "Edit sales order" : page === "View Sales Order" ? "Sales order" : page === "New Supplier" ? "Create supplier" : page === "New Supplier Site" ? "Add supplier site" : page === "New Customer" ? "Create customer" : page === "New Customer Site" ? "Add customer site" : page;
  const headingDescription = page==="Project Management"?"Proposals, investment approvals and approved projects.":["New Purchase Order", "Edit Purchase Order"].includes(page) ? "Choose a supplier, edit line items, and save the order to your database." : page === "View Purchase Order" ? "Review the saved purchase order and its line items." : ["New Sales Order", "Edit Sales Order"].includes(page) ? "Choose a customer, add line items, and save the order to your database." : page === "View Sales Order" ? "Review the saved sales order and its line items." : ["New Supplier", "New Supplier Site"].includes(page) ? "Store supplier contacts and purchasing or payment locations." : ["New Customer", "New Customer Site"].includes(page) ? "Store customer contacts and sales, delivery, or billing locations." : "A simple view of your manufacturing business.";

  const dashboardActions = page === "Dashboard" ? <Tooltip title={dashboardLoading ? "Refreshing dashboard" : "Refresh dashboard"}><span><IconButton aria-label="Refresh dashboard" onClick={() => void loadDashboard()} disabled={dashboardLoading} sx={{ border: "1px solid", borderColor: "divider", backgroundColor: "background.paper" }}><RefreshIcon /></IconButton></span></Tooltip> : null;
  const backButtonSx = { minWidth: 36, width: 36, height: 36, p: 0 };
  const pageBackAction = page === "New Item" ? <Button variant="outlined" sx={backButtonSx}  onClick={() => setPage("Items")} aria-label="Back to items" title="Back to items"><ArrowBackIcon fontSize="small" /></Button>
    : ["New Purchase Order", "Edit Purchase Order", "View Purchase Order"].includes(page) ? <Button variant="outlined" sx={backButtonSx}  onClick={() => { setEditingOrderId(null); setPage("Purchases"); }} aria-label="Back to purchases" title="Back to purchases"><ArrowBackIcon fontSize="small" /></Button>
    : ["New Sales Order", "Edit Sales Order", "View Sales Order"].includes(page) ? <Button variant="outlined" sx={backButtonSx}  onClick={() => { setEditingSalesId(null); setPage("Sales"); }} aria-label="Back to sales" title="Back to sales"><ArrowBackIcon fontSize="small" /></Button>
    : ["New Supplier", "New Supplier Site"].includes(page) ? <Button variant="outlined" sx={backButtonSx}  onClick={() => setPage("Suppliers")} aria-label="Back to suppliers" title="Back to suppliers"><ArrowBackIcon fontSize="small" /></Button>
    : ["New Customer", "New Customer Site"].includes(page) ? <Button variant="outlined" sx={backButtonSx}  onClick={() => setPage("Customers")} aria-label="Back to customers" title="Back to customers"><ArrowBackIcon fontSize="small" /></Button>
    : null;

  if (!sessionReady) return <Box sx={{ minHeight: "100vh", display: "grid", placeItems: "center", color: "text.secondary" }}>Loading SmartBiz…</Box>;
  if (!session) return <LoginPage identifier={loginIdentifier} password={loginPassword} error={loginError} busy={loginBusy} onSubmit={signIn} onIdentifierChange={setLoginIdentifier} onPasswordChange={setLoginPassword} />;

  if(route?.redirect)return <Navigate replace to={route.redirect+location.search+location.hash}/>;
  const query=directoryQuery.toLowerCase().trim();
  const matches=(...values:(string|null|undefined)[])=>!query||values.some(v=>v?.toLowerCase().includes(query));
  const partnerMatches=(r:SupplierRecord)=>matches(r.name,r.contactPerson,r.email,r.phone,r.gstin,
    ...r.sites.flatMap(s=>[s.siteCode,s.siteName,s.city,s.state]));
  const filteredItems=page==="Items"?items.filter(i=>matches(i.code,i.name,i.type,i.unit,
    categories.find(c=>c.id===i.categoryId)?.name||"Unclassified")):[];
  const filteredSuppliers=page==="Suppliers"?supplierRecords.filter(partnerMatches):[];
  const filteredCustomers=page==="Customers"?customerRecords.filter(partnerMatches):[];
  const directorySearch=(n:number)=><Stack direction="row" alignItems="center" gap={1} mb={2}>
    <TextField size="small" fullWidth label={page==="Items"?"Search code, name, type, unit or category":"Search name, contact, GSTIN or site"}
      value={directoryQuery} onChange={e=>searchDirectory(e.target.value)} onKeyDown={e=>{if(e.key==="Escape")searchDirectory("")}}/>
    {directoryQuery&&<Button onClick={()=>searchDirectory("")}>Clear</Button>}
    <Typography variant="caption" noWrap role="status">{n} results</Typography>
  </Stack>;
  const screens=visible(session).flatMap(g=>g.children);
  const activities=(dashboardSummary?.recentActivity||[]).filter(a=>a.kind!=="Production order");
  const waiting=route?.id&&["po","so"].includes(route.screen.key)&&ready!==location.key;
  return <AppShell session={session} screen={route?.screen} detail={route&&page!==route.screen.page?heading:route?.id?"Details":undefined}
    notifications={[...projectAlerts.filter(()=>has("Projects:finance")),...activities]} onOpenActivity={openActivity}
    onLogout={()=>{if(!projectDirty||confirm("Discard unsaved proposal changes and sign out?")){setProjectDirty(false);void signOut()}}}>
    {!route?<Box p={3}><Typography variant="h5">Screen unavailable</Typography>Check the address or contact your administrator.</Box>:
    waiting?<Box p={3}>{(route.screen.key==="po"?purchaseError:salesError)||"Loading order..."}</Box>:
    page==="Reports"?<Box p={3}><Typography variant="h5">Report catalog</Typography>{screens.filter(s=>s.report).map(s=><Button key={s.key} onClick={()=>navigate(s.path)}>{s.label}</Button>)}</Box>:<>
      <PageHeader title={activeOrder?.number || (page===route.screen.page?route.screen.label:heading)} status={activeOrder?.status} description={route.screen.description?route.screen.description:route.screen.tab===10?"Manage company access and review activation history.":activeOrder ? heading : headingDescription} leadingAction={pageBackAction} actions={<>
        {page === "Purchases" && has("Purchase:create") && <Button variant="contained" startIcon={<AddIcon />} onClick={()=>setPage("New Purchase Order")}>Create Purchase Order</Button>}
        {page === "Sales" && has("Sales:create") && <Button variant="contained" startIcon={<AddIcon />} onClick={()=>setPage("New Sales Order")}>Create Sales Order</Button>}
        {page === "Items" && has("Masters:create") && <Button variant="contained" startIcon={<AddIcon />} onClick={()=>setPage("New Item")}>Add Item</Button>}
        {page === "Suppliers" && has("Masters:create") && <Button variant="contained" startIcon={<AddIcon />} onClick={()=>setPage("New Supplier")}>Add Supplier</Button>}
        {page === "Customers" && has("Masters:create") && <Button variant="contained" startIcon={<AddIcon />} onClick={()=>setPage("New Customer")}>Add Customer</Button>}
        {page === "New Item" && <><Button onClick={() => setPage("Items")}>Cancel</Button><Button type="submit" form="item-form" variant="contained" disabled={itemSaving || units.length === 0}>{itemSaving ? "Saving…" : "Save item"}</Button></>}
        {page === "New Supplier" && <><Button onClick={() => setPage("Suppliers")}>Cancel</Button><Button type="submit" form="supplier-form" variant="contained" disabled={supplierSaving}>{supplierSaving ? "Saving…" : "Save supplier and sites"}</Button></>}
        {page === "New Supplier Site" && <><Button onClick={() => setPage("Suppliers")}>Cancel</Button><Button type="submit" form="supplier-site-form" variant="contained" disabled={supplierSaving || supplierRecords.length === 0}>{supplierSaving ? "Saving…" : "Save supplier site"}</Button></>}
        {page === "New Customer" && <><Button onClick={() => setPage("Customers")}>Cancel</Button><Button type="submit" form="customer-form" variant="contained" disabled={customerSaving}>{customerSaving ? "Saving…" : "Save customer and sites"}</Button></>}
        {page === "New Customer Site" && <><Button onClick={() => setPage("Customers")}>Cancel</Button><Button type="submit" form="customer-site-form" variant="contained" disabled={customerSaving}>{customerSaving ? "Saving…" : "Save customer site"}</Button></>}
        {["New Purchase Order", "Edit Purchase Order"].includes(page) && <><Button onClick={() => { setEditingOrderId(null); setPage("Purchases"); }}>Cancel</Button><Button type="submit" form="purchase-order-form" variant="contained" disabled={purchaseSaving || purchaseItems.length === 0}>{purchaseSaving ? "Saving…" : editingOrderId ? "Update purchase order" : "Save"}</Button></>}
        {["New Sales Order", "Edit Sales Order"].includes(page) && <><Button onClick={() => { setEditingSalesId(null); setPage("Sales"); }}>Cancel</Button><Button type="submit" form="sales-order-form" variant="contained" disabled={salesSaving || salesItems.length === 0}>{salesSaving ? "Saving…" : editingSalesId ? "Update sales order" : "Save sales order"}</Button></>}
        {activeOrder && (activeOrder===purchaseForm?editingOrderId:editingSalesId) &&
          <DocumentActions kind={activeOrder===purchaseForm?"PO":"SO"} id={(activeOrder===purchaseForm?editingOrderId:editingSalesId)!} permissions={session.permissions??[]} />}
        {dashboardActions}
      </>} />

      {page === "Dashboard" && <>
        {dashboardError && <Alert severity="error" sx={{ mb: 2 }} action={<Button color="inherit" size="small" onClick={() => void loadDashboard()}>Retry</Button>}>{dashboardError}</Alert>}
        <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "repeat(2, minmax(0, 1fr))", lg: "repeat(4, minmax(0, 1fr))" }, gap: 2 }}>
          {has("Sales:view")&&<MetricCard label="Today's sales" value={dashboardSummary ? formatMoney(dashboardSummary.todaySales) : "--"} note="Ordered sales today | View sales" icon={<PaymentsOutlinedIcon />} onClick={() => setPage("Sales")} />}
          {has("Purchase:view")&&<MetricCard label="Today's purchases" value={dashboardSummary ? formatMoney(dashboardSummary.purchasesToday) : "--"} note="Ordered purchases today | View purchases" icon={<ShoppingCartOutlinedIcon />} onClick={() => setPage("Purchases")} />}
          {has("Masters:view")&&<MetricCard label="Low stock items" value={dashboardSummary ? String(dashboardSummary.lowStockItems) : "--"} note="At or below minimum stock | View items" icon={<WarningAmberOutlinedIcon />} onClick={() => setPage("Items")} />}
          {has("Production:view")&&<MetricCard label="Open production" value={dashboardSummary ? String(dashboardSummary.openProductionOrders) : "--"} note="Released or in progress" icon={<FactoryOutlinedIcon />} onClick={()=>navigate("/production")}/>}
        </Box>
        <Card variant="outlined" sx={{ mt: 3, overflow: "hidden" }}>
          <CardContent sx={{ p: { xs: 1.5, sm: 2.5 }, "&:last-child": { pb: { xs: 1.5, sm: 2.5 } } }}>
            <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" alignItems={{ sm: "center" }} spacing={1.5} sx={{ mb: 2 }}>
              <Box><Typography variant="h6">Recent activity</Typography><Typography variant="body2" color="text.secondary">The latest sales, purchasing, and production activity.</Typography></Box>
              {dashboardSummary && <Chip size="small" variant="outlined" label={`Updated ${new Date(dashboardSummary.asOf).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`} sx={{ alignSelf: { xs: "flex-start", sm: "center" } }} />}
            </Stack>
            <Box sx={{ width: "100%", overflowX: "auto" }}><Table size="small" aria-label="Recent business activity" sx={{ minWidth: 720 }}><TableHead><TableRow>{["Type", "Number", "Customer / supplier", "Total", "Status", "Created"].map((label) => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead><TableBody>
              {activities.map((activity) => <TableRow key={`${activity.kind}-${activity.id}`} hover role="link" tabIndex={0} aria-label={`Open ${activity.kind} ${activity.number}`} onClick={() => openActivity(activity.kind, activity.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openActivity(activity.kind, activity.id); } }} sx={{ cursor: "pointer", "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: -2 } }}><TableCell>{activity.kind}</TableCell><TableCell sx={{ color: "primary.dark", fontWeight: 650 }}>{activity.number}</TableCell><TableCell>{activity.party || "--"}</TableCell><TableCell>{activity.kind === "Production order" ? "--" : formatMoney(activity.total)}</TableCell><TableCell><Chip size="small" variant="outlined" color={activity.status === "ORDERED" || activity.status === "IN_PROGRESS" ? "success" : "default"} label={activity.status.replace(/_/g, " ")} /></TableCell><TableCell>{new Date(activity.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</TableCell></TableRow>)}
              {!dashboardLoading && dashboardSummary?.recentActivity.length === 0 && <TableRow><TableCell colSpan={6} align="center" sx={{ py: 5 }}><Typography variant="body2" color="text.secondary">No recent activity yet. Saved orders will appear here.</Typography></TableCell></TableRow>}
              {!dashboardSummary && dashboardLoading && <TableRow><TableCell colSpan={6} align="center" sx={{ py: 5 }}>Loading live dashboard data...</TableCell></TableRow>}
            </TableBody></Table></Box>
          </CardContent>
        </Card>
      </>}
      {page==="Project Management"&&session.permissions?.includes("Projects:view")&&<ProjectModule openPO={editPurchaseOrder} key={location.pathname} linked={route.id} screen={route.screen} permissions={session.permissions} onDirty={setProjectDirty}/>}
      {page==="OperationsReport"&&<OperationsReport/>}
      {page==="Controls"&&<Operations key={route.screen.key} area={route.screen.key} title={route.screen.label}/>}
      {page==="Operations"&&<Operations key={route.screen.key} area={route.screen.parentKey} title={route.screen.label}/>}
      {page==="Inventory"&&<Inventory key={route.screen.key} section={route.screen.key} session={session}/>}
      {page==="Buying"&&<Buying tracking={!!session.inventoryReady} key={route.screen.key} section={route.screen.key}/>}
      {page==="Directory"&&<MasterDirectory key={route.screen.key} screen={route.screen} permissions={session.permissions}/>}
      {(page.endsWith("Purchase Order")||page.endsWith("Sales Order"))&&<>
        <datalist id="tax-options">{taxes.map(t=><option key={t.id} value={t.value}>{t.code} - {t.name}</option>)}</datalist>
        <datalist id="term-options">{terms.map(t=><option key={t.id} value={t.name}>{t.code} - {t.value} days</option>)}</datalist>
      </>}
      {page==="Overview"&&<Overview key={route.screen.key} moduleKey={route.screen.entitlement!} session={session}/>}
      {page==="Settings"&&route.screen.tab===10&&<ModuleConfiguration editable={has("Settings:edit")}/>}
      {page === "Settings" && route.screen.tab!==10 && <SettingsPage enabled={session.enabledModules||[]} admin={session.moduleAdmin===true} key={route.screen.key} tab={route.screen.tab!} permissions={session.permissions??[]} />}
      {page === "Items" && <Card variant="outlined"><CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}><Typography variant="h6" fontWeight={700}>Item master</Typography><Chip label="Database" size="small" color="primary" variant="outlined" /></Stack>
        {itemsError && <Alert severity="error" sx={{ mb: 2 }}>{itemsError}</Alert>}
        {directorySearch(filteredItems.length)}
        <Box sx={{overflowX:"auto"}}><Table size="small"><TableHead><TableRow>{["Item code", "Item name", "Type", "Category", "Unit", "Stock", "Minimum", "Selling price", "Status", "Actions"].map((label) => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead><TableBody>
          {filteredItems.map((item) => { const low = item.minimumStock > 0 && item.stock <= item.minimumStock; return <TableRow key={item.id} hover><TableCell>{item.code}</TableCell><TableCell>{item.name}</TableCell><TableCell>{item.type}</TableCell>
            <TableCell>{has("Masters:edit")?<TextField select size="small" sx={{minWidth:140}} disabled={assigning} value={item.categoryId||""} SelectProps={{displayEmpty:true,inputProps:{"aria-label":"Category for "+item.code}}} onChange={e=>void assignCategory(item,e.target.value||null)}>
              <MenuItem value="">Unclassified</MenuItem>{categories.map(c=><MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
            </TextField>:categories.find(c=>c.id===item.categoryId)?.name||"Unclassified"}</TableCell><TableCell>{item.unit}</TableCell><TableCell>{item.stock.toLocaleString("en-IN",{maximumFractionDigits:3})}</TableCell>
            <TableCell>{item.minimumStock}</TableCell><TableCell>{item.sellingPrice}</TableCell>
            <TableCell><Chip size="small" color={item.stock<=0?"error":low?"warning":"success"} label={item.stock<=0?"Out of stock":low?"Low stock":"In stock"} /></TableCell>
            <TableCell>{has("Masters:edit")&&<MasterDetails kind="items" record={item} reload={loadItems}/>}</TableCell></TableRow>; })}
          {!itemsError && items.length === 0 && <TableRow><TableCell colSpan={10} align="center">No items yet. Add an item to get started.</TableCell></TableRow>}
        </TableBody></Table></Box>
      </CardContent></Card>}

      {page === "New Item" && <Card variant="outlined"><CardContent>
        <Typography variant="h6" fontWeight={700} sx={{ mb: 2 }}>Add item</Typography>
        {itemError && <Alert severity="error" sx={{ mb: 2 }}>{itemError}</Alert>}
        {units.length === 0 && !itemError && <Alert severity="info" sx={{ mb: 2 }}>Add a unit under Master Data / Units of Measure before saving an item.</Alert>}
        <Box component="form" id="item-form" onSubmit={saveItem}>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", sm: "1fr 1fr" }, gap: 2 }}>
            <TextField label="Item code" value={itemForm.code} onChange={(e) => setItemForm({ ...itemForm, code: e.target.value })} required inputProps={{ maxLength: 50 }} />
            <TextField label="Item name" value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} required inputProps={{ maxLength: 160 }} />
            <TextField select label="Type" value={itemForm.type} onChange={(e) => setItemForm({ ...itemForm, type: e.target.value })}>{["Raw Material", "Finished Good", "Semi Finished", "Consumable"].map((type) => <MenuItem key={type} value={type}>{type}</MenuItem>)}</TextField>
            <TextField select label="Category" value={itemForm.categoryId} onChange={e=>setItemForm({...itemForm,categoryId:e.target.value})}>
              <MenuItem value="">Unclassified</MenuItem>{categories.map(c=><MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
            </TextField>
            <TextField select label="Unit" value={itemForm.unit} onChange={(e) => setItemForm({ ...itemForm, unit: e.target.value })} required disabled={units.length === 0}>{units.map((unit) => <MenuItem key={unit.code} value={unit.code}>{unit.code} - {unit.name}</MenuItem>)}</TextField>
            <TextField label="Opening stock" type="number" value={itemForm.stock} onChange={(e) => setItemForm({ ...itemForm, stock: e.target.value })} inputProps={{ min: 0, step: "0.001" }} />
            <TextField label="Minimum stock" type="number" value={itemForm.minimumStock} onChange={(e) => setItemForm({ ...itemForm, minimumStock: e.target.value })} inputProps={{ min: 0, step: "0.001" }} />
          </Box>
        </Box>
      </CardContent></Card>}

      {page === "Suppliers" && <Card variant="outlined"><CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}><Typography variant="h6" fontWeight={700}>Supplier directory</Typography><Chip label={`${supplierRecords.length} suppliers`} size="small" color="primary" variant="outlined" /></Stack>
        {suppliersError && <Alert severity="error" sx={{ mb: 2 }}>{suppliersError}</Alert>}
        {directorySearch(filteredSuppliers.length)}
        <Box sx={{overflowX:"auto"}}><Table size="small"><TableHead><TableRow>{["Supplier", "Contact", "GSTIN", "Sites", "Opening balance", "Actions"].map((label) => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead><TableBody>
          {filteredSuppliers.map((supplier) => <TableRow key={supplier.id} hover>
            <TableCell><Typography fontWeight={600}>{supplier.name}</Typography><Typography variant="caption" color="text.secondary">{supplier.email ?? ""}</Typography></TableCell>
            <TableCell>{supplier.contactPerson ?? "--"}<br /><Typography variant="caption" color="text.secondary">{supplier.phone ?? ""}</Typography></TableCell>
            <TableCell>{supplier.gstin ?? "--"}</TableCell>
            <TableCell><Stack spacing={0.5}>{supplier.sites.map((site) => <Box key={site.id}><Chip size="small" variant={site.isPrimary ? "filled" : "outlined"} color={site.isPrimary ? "primary" : "default"} label={`${site.siteCode} - ${site.siteName}`} /><Typography variant="caption" display="block" color="text.secondary">{site.siteType} - {[site.city, site.state].filter(Boolean).join(", ") || "No location"}</Typography></Box>)}</Stack></TableCell>
            <TableCell>{formatMoney(supplier.openingBalance)}</TableCell>
            <TableCell>{has("Masters:edit")&&<MasterDetails kind="suppliers" record={supplier} reload={loadSuppliers}/>}<Button size="small" startIcon={<AddIcon />} disabled={!has("Masters:create")} onClick={() => navigate(url("New Supplier Site",supplier.id))}>Add site</Button></TableCell>
          </TableRow>)}
          {!suppliersError && supplierRecords.length === 0 && <TableRow><TableCell colSpan={6} align="center">No suppliers yet. Add a supplier with its first site to get started.</TableCell></TableRow>}
        </TableBody></Table></Box>
      </CardContent></Card>}

      {page === "Customers" && <Card variant="outlined"><CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}><Typography variant="h6" fontWeight={700}>Customer directory</Typography><Chip label={`${customerRecords.length} customers`} size="small" color="primary" variant="outlined" /></Stack>
        {customersError && <Alert severity="error" sx={{ mb: 2 }}>{customersError}</Alert>}
        {directorySearch(filteredCustomers.length)}
        <Box sx={{overflowX:"auto"}}><Table size="small"><TableHead><TableRow>{["Customer", "Contact", "GSTIN", "Sites", "Opening balance", "Actions"].map((label) => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead><TableBody>
          {filteredCustomers.map((customer) => <TableRow key={customer.id} hover>
            <TableCell><Typography fontWeight={600}>{customer.name}</Typography><Typography variant="caption" color="text.secondary">{customer.email ?? ""}</Typography></TableCell>
            <TableCell>{customer.contactPerson ?? "--"}<br /><Typography variant="caption" color="text.secondary">{customer.phone ?? ""}</Typography></TableCell>
            <TableCell>{customer.gstin ?? "--"}</TableCell>
            <TableCell><Stack spacing={0.5}>{customer.sites.map((site) => <Box key={site.id}><Chip size="small" variant={site.isPrimary ? "filled" : "outlined"} color={site.isPrimary ? "primary" : "default"} label={`${site.siteCode} - ${site.siteName}`} /><Typography variant="caption" display="block" color="text.secondary">{site.siteType} - {[site.city, site.state].filter(Boolean).join(", ") || "No location"}</Typography></Box>)}</Stack></TableCell>
            <TableCell>{formatMoney(customer.openingBalance)}</TableCell>
            <TableCell>{has("Masters:edit")&&<MasterDetails kind="customers" record={customer} reload={loadCustomers}/>}<Button size="small" startIcon={<AddIcon />} disabled={!has("Masters:create")} onClick={() => navigate(url("New Customer Site",customer.id))}>Add site</Button></TableCell>
          </TableRow>)}
          {!customersError && customerRecords.length === 0 && <TableRow><TableCell colSpan={6} align="center">No customers yet. Add a customer with its first site to get started.</TableCell></TableRow>}
        </TableBody></Table></Box>
      </CardContent></Card>}

      {page === "New Customer" && <Card variant="outlined"><CardContent>
        <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>Customer details</Typography>
        <Typography color="text.secondary" variant="body2" sx={{ mb: 2 }}>Customer and first site are saved together.</Typography>
        {customerFormError && <Alert severity="error" sx={{ mb: 2 }}>{customerFormError}</Alert>}
        <Box component="form" id="customer-form" onSubmit={saveCustomer}>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" }, gap: 2 }}>
            <TextField label="Customer name" value={customerForm.name} onChange={(event) => setCustomerForm({ ...customerForm, name: event.target.value })} required inputProps={{ maxLength: 160 }} />
            <TextField label="Customer GSTIN" value={customerForm.gstin} onChange={(event) => setCustomerForm({ ...customerForm, gstin: event.target.value })} inputProps={{ maxLength: 15 }} />
            <TextField label="Primary contact" value={customerForm.contactPerson} onChange={(event) => setCustomerForm({ ...customerForm, contactPerson: event.target.value })} inputProps={{ maxLength: 120 }} />
            <TextField label="Phone" value={customerForm.phone} onChange={(event) => setCustomerForm({ ...customerForm, phone: event.target.value })} inputProps={{ maxLength: 30 }} />
            <TextField label="Email" type="email" value={customerForm.email} onChange={(event) => setCustomerForm({ ...customerForm, email: event.target.value })} inputProps={{ maxLength: 160 }} />
            <TextField label="Opening balance" type="number" value={customerForm.openingBalance} onChange={(event) => setCustomerForm({ ...customerForm, openingBalance: event.target.value })} inputProps={{ min: 0, step: "0.01" }} />
            <TextField label="Customer address" value={customerForm.address} onChange={(event) => setCustomerForm({ ...customerForm, address: event.target.value })} multiline minRows={2} sx={{ gridColumn: { md: "1 / -1" } }} />
          </Box>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 3, mb: 1 }}><Typography variant="subtitle1" fontWeight={700}>Customer sites</Typography><Button startIcon={<AddIcon />} onClick={() => setCustomerSites([...customerSites, blankCustomerSite()])}>Add site</Button></Stack>
          <Stack spacing={2}>{customerSites.map((site, index) => <Card variant="outlined" key={index}><CardContent sx={{ "&:last-child": { pb: 2 } }}><Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}><Typography fontWeight={600}>Site {index + 1}</Typography><IconButton aria-label="Remove site" disabled={customerSites.length === 1} onClick={() => setCustomerSites(customerSites.filter((_, i) => i !== index))}><DeleteOutlineIcon /></IconButton></Stack><SupplierSiteFields site={site} partyType="customer" onChange={(next) => setCustomerSites(customerSites.map((current, i) => i === index ? next : next.isPrimary ? { ...current, isPrimary: false } : current))} /></CardContent></Card>)}</Stack>
        </Box>
      </CardContent></Card>}

      {page === "New Customer Site" && <Card variant="outlined"><CardContent>
        <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>Add site to customer</Typography>
        <Typography color="text.secondary" variant="body2" sx={{ mb: 2 }}>Add another sales, delivery, or billing location.</Typography>
        {customerFormError && <Alert severity="error" sx={{ mb: 2 }}>{customerFormError}</Alert>}
        <Box component="form" id="customer-site-form" onSubmit={saveCustomerSite}>
          <TextField select label="Customer" value={siteCustomerId} onChange={(event) => setSiteCustomerId(event.target.value)} required fullWidth sx={{ mb: 2 }}>{customerRecords.map((customer) => <MenuItem key={customer.id} value={customer.id}>{customer.name}</MenuItem>)}</TextField>
          <SupplierSiteFields site={customerSiteForm} partyType="customer" onChange={setCustomerSiteForm} />
        </Box>
      </CardContent></Card>}

      {page === "New Supplier" && <Card variant="outlined"><CardContent>
        <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>Supplier details</Typography>
        <Typography color="text.secondary" variant="body2" sx={{ mb: 2 }}>Supplier and site records are saved together.</Typography>
        {supplierFormError && <Alert severity="error" sx={{ mb: 2 }}>{supplierFormError}</Alert>}
        <Box component="form" id="supplier-form" onSubmit={saveSupplier}>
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
        </Box>
      </CardContent></Card>}

      {page === "New Supplier Site" && <Card variant="outlined"><CardContent>
        <Typography variant="h6" fontWeight={700} sx={{ mb: 0.5 }}>Add site to supplier</Typography>
        <Typography color="text.secondary" variant="body2" sx={{ mb: 2 }}>Add another delivery, purchasing, or payment location.</Typography>
        {supplierFormError && <Alert severity="error" sx={{ mb: 2 }}>{supplierFormError}</Alert>}
        <Box component="form" id="supplier-site-form" onSubmit={saveSupplierSite}>
          <TextField select label="Supplier" value={siteSupplierId} onChange={(e) => setSiteSupplierId(e.target.value)} required fullWidth sx={{ mb: 2 }}>{supplierRecords.map((supplier) => <MenuItem key={supplier.id} value={supplier.id}>{supplier.name}</MenuItem>)}</TextField>
          <SupplierSiteFields site={siteForm} onChange={setSiteForm} />
        </Box>
      </CardContent></Card>}

      {page === "Purchases" && <Card variant="outlined"><CardContent>
      {purchaseWarning&&<Alert severity="warning" onClose={()=>setPurchaseWarning("")}>{purchaseWarning}</Alert>}
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}><Typography variant="h6" fontWeight={700}>Purchase orders</Typography><Chip label={`${orders.length} orders`} size="small" color="primary" variant="outlined" /></Stack>
        {purchasesError && <Alert severity="error" sx={{ mb: 2 }}>{purchasesError}</Alert>}
        <Table size="small"><TableHead><TableRow>{["PO number", "Order date", "Supplier", "Lines", "Total", "Status", "Action"].map((label) => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead><TableBody>
          {orders.map((order) => <TableRow key={order.id} hover onClick={() => void editPurchaseOrder(order.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); void editPurchaseOrder(order.id); } }} tabIndex={0} role="button" aria-label={`Open purchase order ${order.number}`} sx={{ cursor: "pointer", "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: -2 } }}><TableCell>{order.number}</TableCell><TableCell>{order.date}</TableCell><TableCell>{order.supplier}</TableCell><TableCell>{order.lineCount}</TableCell><TableCell>{formatMoney(order.total, order.currencyCode || "INR")}</TableCell><TableCell><Chip size="small" color={order.status === "ORDERED" ? "primary" : "default"} label={order.status === "ORDERED" ? "Ordered" : "Draft"} /></TableCell><TableCell>{order.status === "DRAFT" && has("Purchase:edit") ? <Button size="small" onClick={(event) => { event.stopPropagation(); void editPurchaseOrder(order.id); }}>Edit</Button> : <Typography variant="body2" color="text.secondary">Locked</Typography>}</TableCell></TableRow>)}
          {!purchasesError && orders.length === 0 && <TableRow><TableCell colSpan={7} align="center">No purchase orders yet. Create one to get started.</TableCell></TableRow>}
        </TableBody></Table>
      </CardContent></Card>}

      {["New Purchase Order", "Edit Purchase Order", "View Purchase Order"].includes(page) && <>
        <Typography variant="h6" sx={{ mb: 1, pl: .5, fontSize: 16 }}>Order summary</Typography>

        {purchaseError && <Alert severity="error" sx={{ mb: 2 }}>{purchaseError}</Alert>}
        {purchaseItems.length === 0 && <Alert severity="info" sx={{ mb: 2 }}>Add at least one active item before creating a purchase order.</Alert>}
        <Box component="form" id="purchase-order-form" onSubmit={savePurchaseOrder}>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr", lg: "1fr 1.25fr 1.25fr" }, gap: 1.25, mb: 1.25 }}>
            <OrderPanel title="Commercials">
              <Box sx={{ gridColumn: "1 / -1", fontVariantNumeric: "tabular-nums" }}>
                <Typography variant="caption" fontWeight={700}>ORDER TOTAL</Typography>
                <Typography variant="h5" fontWeight={800} mb={1}>{formatMoney(purchaseTotal, purchaseForm.currencyCode)}</Typography>
                {[["Subtotal", formatMoney(purchaseSubtotal, purchaseForm.currencyCode)], ["Discount", formatMoney(purchaseDiscount, purchaseForm.currencyCode)], ["Tax", formatMoney(purchaseTax, purchaseForm.currencyCode)]].map(([label, amount]) =>
                  <Box key={label} sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                    <Typography variant="body2" fontWeight={600}>{label}</Typography>
                    <Typography variant="body2" color="text.secondary">{amount}</Typography>
                  </Box>)}
              </Box>
              <TextField sx={{ gridColumn: "1 / -1" }} select label="Currency" value={purchaseForm.currencyCode} onChange={(e) => setPurchaseForm({ ...purchaseForm, currencyCode: e.target.value })} disabled={page === "View Purchase Order"}><MenuItem value="INR">INR - Indian Rupee</MenuItem><MenuItem value="USD">USD - US Dollar</MenuItem><MenuItem value="EUR">EUR - Euro</MenuItem><MenuItem value="GBP">GBP - British Pound</MenuItem></TextField>
            </OrderPanel>
            <OrderPanel title="Supplier and order">
            <TextField label="PO number" value={purchaseForm.number} placeholder="Assigned on save" InputLabelProps={{shrink:true}} InputProps={{readOnly:true}} />
            <TextField label="Order date" type="date" value={purchaseForm.date} onChange={(e) => setPurchaseForm({ ...purchaseForm, date: e.target.value })} required disabled={page === "View Purchase Order"} InputLabelProps={{ shrink: true }} />
            <TextField select label="Supplier" value={purchaseForm.supplierId} onChange={(e) => setPurchaseForm({ ...purchaseForm, supplierId: e.target.value, supplierSiteId: suppliers.find((supplier) => supplier.id === e.target.value)?.sites?.find((site) => site.isPrimary)?.id ?? "" })} required disabled={page === "View Purchase Order"}><MenuItem value="new">Add a new supplier</MenuItem>{suppliers.map((supplier) => <MenuItem key={supplier.id} value={supplier.id}>{supplier.name}</MenuItem>)}</TextField>
            {purchaseForm.supplierId === "new" && <TextField label="New supplier name" value={purchaseForm.newSupplierName} onChange={(e) => setPurchaseForm({ ...purchaseForm, newSupplierName: e.target.value })} required disabled={page === "View Purchase Order"} inputProps={{ maxLength: 160 }} />}
            {purchaseForm.supplierId !== "new" && <TextField select label="Supplier site" value={purchaseForm.supplierSiteId} onChange={(e) => setPurchaseForm({ ...purchaseForm, supplierSiteId: e.target.value })} disabled={page === "View Purchase Order"}><MenuItem value="">Select supplier site (optional)</MenuItem>{(suppliers.find((supplier) => supplier.id === purchaseForm.supplierId)?.sites ?? []).map((site) => <MenuItem key={site.id} value={site.id}>{site.siteCode} - {site.siteName}{site.isPrimary ? " (Primary)" : ""}</MenuItem>)}</TextField>}
            <TextField label="Supplier reference" value={purchaseForm.vendorReference} onChange={(e) => setPurchaseForm({ ...purchaseForm, vendorReference: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 80 }} />
            </OrderPanel>
            <OrderPanel title="Ownership and delivery">
            <TextField label="Buyer / requester" value={purchaseForm.buyerName} onChange={(e) => setPurchaseForm({ ...purchaseForm, buyerName: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 120 }} />
            <TextField label="Expected delivery date" type="date" value={purchaseForm.expectedDate} onChange={(e) => setPurchaseForm({ ...purchaseForm, expectedDate: e.target.value })} disabled={page === "View Purchase Order"} InputLabelProps={{ shrink: true }} />
            <TextField select label="Ship-to warehouse" value={purchaseForm.warehouseId} onChange={(e) => setPurchaseForm({ ...purchaseForm, warehouseId: e.target.value })} disabled={page === "View Purchase Order"}><MenuItem value="">Select warehouse (optional)</MenuItem>{purchaseWarehouses.map((warehouse) => <MenuItem key={warehouse.id} value={warehouse.id}>{warehouse.name}{warehouse.location ? ` - ${warehouse.location}` : ""}{warehouse.isDefault ? " (Default)" : ""}</MenuItem>)}</TextField>
            <TextField select label="Status" value={purchaseForm.status} onChange={(e) => setPurchaseForm({ ...purchaseForm, status: e.target.value })} disabled={page === "View Purchase Order"}><MenuItem value="DRAFT">Draft</MenuItem><MenuItem value="ORDERED">Ordered</MenuItem></TextField>
            <TextField label="Delivery terms" value={purchaseForm.deliveryTerms} onChange={(e) => setPurchaseForm({ ...purchaseForm, deliveryTerms: e.target.value })} disabled={page === "View Purchase Order"} placeholder="Incoterms / agreed terms" inputProps={{ maxLength: 80 }} />
            <TextField label="Shipping method" value={purchaseForm.shippingMethod} onChange={(e) => setPurchaseForm({ ...purchaseForm, shippingMethod: e.target.value })} disabled={page === "View Purchase Order"} placeholder="Road, courier, pickup..." inputProps={{ maxLength: 80 }} />
            </OrderPanel>
          </Box>
          <Card variant="outlined" component="details" sx={{ mb: 1.25, p: 1.5 }}>
            <Typography component="summary" variant="h6" sx={{ cursor: "pointer" }}>Payment details and notes</Typography>
            <Box sx={{ display: "grid", gap: 1.5, mt: 2 }}>
            <TextField label="Payment terms" value={purchaseForm.paymentTerms} onChange={(e) => setPurchaseForm({ ...purchaseForm, paymentTerms: e.target.value })} disabled={page === "View Purchase Order"} placeholder="Net 30" inputProps={{ maxLength: 80,list:"term-options" }} />
            <TextField label="Notes / instructions" value={purchaseForm.notes} onChange={(e) => setPurchaseForm({ ...purchaseForm, notes: e.target.value })} multiline minRows={2} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 2000 }} sx={{ gridColumn: { md: "1 / -1" } }} />
            </Box>
          </Card>
          <Card variant="outlined"><CardContent>

          <Tabs value={purchaseTab} onChange={(_event, value: number) => setPurchaseTab(value)} aria-label="Purchase order sections" sx={{ mt: 0, mb: 2, borderBottom: 1, borderColor: "divider" }}>
            <Tab label="Lines" />
            <Tab label="Ship to" />
            <Tab label="Bill to" />
          </Tabs>
          {purchaseTab === 0 && <>
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}><Typography variant="subtitle1" fontWeight={700}>Lines ? {purchaseLines.length}</Typography>{page !== "View Purchase Order" && <Button variant="contained" startIcon={<AddIcon />} disabled={purchaseItems.length === 0} onClick={() => setPurchaseLines([...purchaseLines, { itemId: purchaseItems[0]?.id ?? "", quantity: "1", rate: "0", taxPercent: "0", discountPercent: "0", expectedDate: purchaseForm.expectedDate }])}>Add line</Button>}</Stack>
          <Stack spacing={1.5}>{purchaseLines.map((line, index) => <Card variant="outlined" key={index}><CardContent sx={{ "&:last-child": { pb: 2 } }}><Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr 1fr", md: "repeat(3, 1fr)", xl: "2fr .8fr .8fr 1.1fr .9fr .9fr 1.2fr 1.2fr auto" }, gap: 1.5, alignItems: "center" }}>
            <TextField select label="Item" value={line.itemId} onChange={(e) => setPurchaseLines(purchaseLines.map((current, i) => i === index ? { ...current, itemId: e.target.value } : current))} required disabled={page === "View Purchase Order"}>{purchaseItems.map((item) => <MenuItem key={item.id} value={item.id}>{item.code} - {item.name} ({item.unit})</MenuItem>)}</TextField>
            <TextField label="Quantity" type="number" value={line.quantity} onChange={(e) => setPurchaseLines(purchaseLines.map((current, i) => i === index ? { ...current, quantity: e.target.value } : current))} required disabled={page === "View Purchase Order"} inputProps={{ min: 0.001, step: "0.001" }} />
            <TextField label="Unit" value={purchaseItems.find((item) => item.id === line.itemId)?.unit ?? ""} disabled />
            <TextField label="Unit price" type="number" value={line.rate} onChange={(e) => setPurchaseLines(purchaseLines.map((current, i) => i === index ? { ...current, rate: e.target.value } : current))} required disabled={page === "View Purchase Order"} inputProps={{ min: 0, step: "0.0001" }} />
            <TextField label="Discount %" type="number" value={line.discountPercent ?? "0"} onChange={(e) => setPurchaseLines(purchaseLines.map((current, i) => i === index ? { ...current, discountPercent: e.target.value } : current))} disabled={page === "View Purchase Order"} inputProps={{ min: 0, max: 100, step: "0.001" }} />
            <TextField label="Tax %" type="number" value={line.taxPercent} onChange={(e) => setPurchaseLines(purchaseLines.map((current, i) => i === index ? { ...current, taxPercent: e.target.value } : current))} disabled={page === "View Purchase Order"} inputProps={{ list:"tax-options",min: 0, max: 100, step: "0.001" }} />
            <TextField label="Required date" type="date" value={line.expectedDate ?? ""} onChange={(e) => setPurchaseLines(purchaseLines.map((current, i) => i === index ? { ...current, expectedDate: e.target.value } : current))} disabled={page === "View Purchase Order"} InputLabelProps={{ shrink: true }} />
            <Box sx={{ px: 1 }}><Typography variant="caption" color="text.secondary">Line total</Typography><Typography fontWeight={700}>{formatMoney(lineTotal(line), purchaseForm.currencyCode)}</Typography></Box>
            {page !== "View Purchase Order" && <IconButton aria-label="Remove line" disabled={purchaseLines.length === 1} onClick={() => setPurchaseLines(purchaseLines.filter((_, i) => i !== index))}><DeleteOutlineIcon /></IconButton>}
          </Box>
            {session.permissions?.includes("ProjectCosts:view")&&session.permissions.includes("Projects:finance")&&<PurchaseAllocation value={line.allocations??[]} quantity={line.quantity} currency={purchaseForm.currencyCode} restricted={line.restricted} readonly={page==="View Purchase Order"||!session.permissions.includes("ProjectCosts:create")} update={allocations=>setPurchaseLines(purchaseLines.map((v,j)=>index===j?{...v,allocations}:v))}/>}
          </CardContent></Card>)}</Stack>
          </>}
          {purchaseTab === 1 && <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" }, gap: 2, py: 1 }}>
            <TextField label="Ship-to name / organization" value={purchaseForm.shipToName} onChange={(e) => setPurchaseForm({ ...purchaseForm, shipToName: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 160 }} />
            <TextField label="Receiving contact" value={purchaseForm.shipToContact} onChange={(e) => setPurchaseForm({ ...purchaseForm, shipToContact: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 120 }} />
            <TextField label="Contact phone" value={purchaseForm.shipToPhone} onChange={(e) => setPurchaseForm({ ...purchaseForm, shipToPhone: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 30 }} />
            <TextField label="Country" value={purchaseForm.shipToCountry} onChange={(e) => setPurchaseForm({ ...purchaseForm, shipToCountry: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 80 }} />
            <TextField label="Street address" value={purchaseForm.shipToAddress} onChange={(e) => setPurchaseForm({ ...purchaseForm, shipToAddress: e.target.value })} multiline minRows={3} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 2000 }} sx={{ gridColumn: { md: "1 / -1" } }} />
            <TextField label="City" value={purchaseForm.shipToCity} onChange={(e) => setPurchaseForm({ ...purchaseForm, shipToCity: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 80 }} />
            <TextField label="State / province" value={purchaseForm.shipToState} onChange={(e) => setPurchaseForm({ ...purchaseForm, shipToState: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 80 }} />
            <TextField label="Postal code" value={purchaseForm.shipToPostalCode} onChange={(e) => setPurchaseForm({ ...purchaseForm, shipToPostalCode: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 12 }} />
          </Box>}
          {purchaseTab === 2 && <Box sx={{ py: 1 }}>
            {page !== "View Purchase Order" && <Stack direction="row" justifyContent="flex-end" sx={{ mb: 2 }}><Button onClick={() => setPurchaseForm({ ...purchaseForm, billToName: purchaseForm.shipToName, billToAddress: purchaseForm.shipToAddress, billToCity: purchaseForm.shipToCity, billToState: purchaseForm.shipToState, billToPostalCode: purchaseForm.shipToPostalCode, billToCountry: purchaseForm.shipToCountry })}>Copy ship-to address</Button></Stack>}
            <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "repeat(2, 1fr)" }, gap: 2 }}>
              <TextField label="Bill-to name / legal entity" value={purchaseForm.billToName} onChange={(e) => setPurchaseForm({ ...purchaseForm, billToName: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 160 }} />
              <TextField label="GSTIN / tax registration" value={purchaseForm.billToGstin} onChange={(e) => setPurchaseForm({ ...purchaseForm, billToGstin: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 15 }} />
              <TextField label="Billing email" type="email" value={purchaseForm.billToEmail} onChange={(e) => setPurchaseForm({ ...purchaseForm, billToEmail: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 160 }} />
              <TextField label="Country" value={purchaseForm.billToCountry} onChange={(e) => setPurchaseForm({ ...purchaseForm, billToCountry: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 80 }} />
              <TextField label="Billing address" value={purchaseForm.billToAddress} onChange={(e) => setPurchaseForm({ ...purchaseForm, billToAddress: e.target.value })} multiline minRows={3} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 2000 }} sx={{ gridColumn: { md: "1 / -1" } }} />
              <TextField label="City" value={purchaseForm.billToCity} onChange={(e) => setPurchaseForm({ ...purchaseForm, billToCity: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 80 }} />
              <TextField label="State / province" value={purchaseForm.billToState} onChange={(e) => setPurchaseForm({ ...purchaseForm, billToState: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 80 }} />
              <TextField label="Postal code" value={purchaseForm.billToPostalCode} onChange={(e) => setPurchaseForm({ ...purchaseForm, billToPostalCode: e.target.value })} disabled={page === "View Purchase Order"} inputProps={{ maxLength: 12 }} />
            </Box>
          </Box>}
          </CardContent></Card>
        </Box>
      </>}

      {page === "Sales" && <Card variant="outlined"><CardContent>
        <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}><Typography variant="h6" fontWeight={700}>Sales orders</Typography><Chip label={`${salesOrders.length} orders`} size="small" color="primary" variant="outlined" /></Stack>
        {salesError && <Alert severity="error" sx={{ mb: 2 }}>{salesError}</Alert>}
        <Table size="small"><TableHead><TableRow>{["Order number", "Order date", "Customer", "Lines", "Total", "Status", "Action"].map((label) => <TableCell key={label}>{label}</TableCell>)}</TableRow></TableHead><TableBody>
          {salesOrders.map((order) => <TableRow key={order.id} hover tabIndex={0} role="button" aria-label={`Open sales order ${order.number}`} sx={{ cursor: "pointer" }} onClick={() => void openSalesOrder(order.id)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); void openSalesOrder(order.id); } }}><TableCell>{order.number}</TableCell><TableCell>{order.date}</TableCell><TableCell>{order.customer}</TableCell><TableCell>{order.lineCount}</TableCell><TableCell>{formatMoney(order.total)}</TableCell><TableCell><Chip size="small" color={order.status === "ORDERED" ? "primary" : "default"} label={order.status === "ORDERED" ? "Ordered" : "Draft"} /></TableCell><TableCell>{order.status === "DRAFT" && has("Sales:edit") ? <Button size="small" onClick={(event) => { event.stopPropagation(); void openSalesOrder(order.id); }}>Edit</Button> : <Typography variant="body2" color="text.secondary">Locked</Typography>}</TableCell></TableRow>)}
          {!salesError && salesOrders.length === 0 && <TableRow><TableCell colSpan={7} align="center">No sales orders yet. Create one to get started.</TableCell></TableRow>}
        </TableBody></Table>
      </CardContent></Card>}

      {["New Sales Order", "Edit Sales Order", "View Sales Order"].includes(page) && <>
        <Typography variant="h6" sx={{ mb: 1, pl: .5, fontSize: 16 }}>Order summary</Typography>

        {salesError && <Alert severity="error" sx={{ mb: 2 }}>{salesError}</Alert>}
        {salesItems.length === 0 && <Alert severity="info" sx={{ mb: 2 }}>Add at least one active item before creating a sales order.</Alert>}
        <Box component="form" id="sales-order-form" onSubmit={saveSalesOrder}>
          <Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr", md: "1fr 1fr", lg: "1fr 1.25fr 1.25fr" }, gap: 1.25, mb: 1.25 }}>
            <OrderPanel title="Commercials">
              <Box sx={{ gridColumn: "1 / -1", fontVariantNumeric: "tabular-nums" }}>
                <Typography variant="caption" fontWeight={700}>ORDER TOTAL</Typography>
                <Typography variant="h5" fontWeight={800} mb={1}>{formatMoney(salesTotal)}</Typography>
                {[["Subtotal", formatMoney(salesSubtotal)], ["Tax", formatMoney(salesTax)]].map(([label, amount]) =>
                  <Box key={label} sx={{ display: "flex", justifyContent: "space-between", gap: 1 }}>
                    <Typography variant="body2" fontWeight={600}>{label}</Typography>
                    <Typography variant="body2" color="text.secondary">{amount}</Typography>
                  </Box>)}
              </Box>

            </OrderPanel>
            <OrderPanel title="Customer and order">
            <TextField label="Sales order number" value={salesForm.number} placeholder="Assigned on save" InputLabelProps={{shrink:true}} InputProps={{readOnly:true}} />
            <TextField label="Order date" type="date" value={salesForm.date} onChange={(event) => setSalesForm({ ...salesForm, date: event.target.value })} required disabled={page === "View Sales Order"} InputLabelProps={{ shrink: true }} />
            <TextField select label="Customer" value={salesForm.customerId} onChange={(event) => setSalesForm({ ...salesForm, customerId: event.target.value })} required disabled={page === "View Sales Order"}><MenuItem value="new">Add a new customer</MenuItem>{salesCustomers.map((customer) => <MenuItem key={customer.id} value={customer.id}>{customer.name}</MenuItem>)}</TextField>
            {salesForm.customerId === "new" && <TextField label="New customer name" value={salesForm.newCustomerName} onChange={(event) => setSalesForm({ ...salesForm, newCustomerName: event.target.value })} required disabled={page === "View Sales Order"} inputProps={{ maxLength: 160 }} />}
            </OrderPanel>
            <OrderPanel title="Status and notes">
            <TextField select label="Status" value={salesForm.status} onChange={(event) => setSalesForm({ ...salesForm, status: event.target.value })} disabled={page === "View Sales Order"}><MenuItem value="DRAFT">Draft</MenuItem><MenuItem value="ORDERED">Ordered</MenuItem></TextField>
            <TextField label="Notes" value={salesForm.notes} onChange={(event) => setSalesForm({ ...salesForm, notes: event.target.value })} multiline minRows={2} disabled={page === "View Sales Order"} sx={{ gridColumn: { md: "1 / -1" } }} />
            </OrderPanel>
          </Box>

          <Card variant="outlined"><CardContent>

          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mt: 0, mb: 1 }}><Typography variant="subtitle1" fontWeight={700}>Lines ? {salesLines.length}</Typography>{page !== "View Sales Order" && <Button variant="contained" startIcon={<AddIcon />} disabled={salesItems.length === 0} onClick={() => setSalesLines([...salesLines, { itemId: salesItems[0]?.id ?? "", quantity: "1", rate: String(salesItems[0]?.sellingPrice ?? 0), taxPercent: "0" }])}>Add line</Button>}</Stack>
          <Stack spacing={1.5}>{salesLines.map((line, index) => <Card variant="outlined" key={index}><CardContent><Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr 1fr", lg: "2fr 1fr 1.2fr 1fr 1.2fr auto" }, gap: 1.5, alignItems: "center" }}>
            <TextField select label="Item" value={line.itemId} onChange={(event) => setSalesLines(salesLines.map((current, i) => i === index ? { ...current, itemId: event.target.value, rate: String(salesItems.find((item) => item.id === event.target.value)?.sellingPrice ?? current.rate) } : current))} required disabled={page === "View Sales Order"}>{salesItems.map((item) => <MenuItem key={item.id} value={item.id}>{item.code} - {item.name} ({item.unit})</MenuItem>)}</TextField>
            <TextField label="Quantity" type="number" value={line.quantity} onChange={(event) => setSalesLines(salesLines.map((current, i) => i === index ? { ...current, quantity: event.target.value } : current))} required disabled={page === "View Sales Order"} inputProps={{ min: 0.001, step: "0.001" }} />
            <TextField label="Rate" type="number" value={line.rate} onChange={(event) => setSalesLines(salesLines.map((current, i) => i === index ? { ...current, rate: event.target.value } : current))} required disabled={page === "View Sales Order"} inputProps={{ min: 0, step: "0.0001" }} />
            <TextField label="Tax %" type="number" value={line.taxPercent} onChange={(event) => setSalesLines(salesLines.map((current, i) => i === index ? { ...current, taxPercent: event.target.value } : current))} disabled={page === "View Sales Order"} inputProps={{ list:"tax-options",min: 0, max: 100, step: "0.001" }} />
            <Box sx={{ px: 1 }}><Typography variant="caption" color="text.secondary">Line total</Typography><Typography fontWeight={700}>{formatMoney(lineTotal(line))}</Typography></Box>
            {page !== "View Sales Order" && <IconButton aria-label="Remove line" disabled={salesLines.length === 1} onClick={() => setSalesLines(salesLines.filter((_, i) => i !== index))}><DeleteOutlineIcon /></IconButton>}
          </Box></CardContent></Card>)}</Stack>
          </CardContent></Card>
        </Box>
      </>}

    </>}
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 4 }}>SmartBiz Manufacturing ERP</Typography>
  </AppShell>;
}
