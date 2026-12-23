import { useState, type FormEvent } from "react";
import { Alert, Box, Button, CircularProgress, IconButton, InputAdornment, Stack, TextField, Typography } from "@mui/material";
import FactoryOutlinedIcon from "@mui/icons-material/FactoryOutlined";
import Inventory2OutlinedIcon from "@mui/icons-material/Inventory2Outlined";
import ShowChartOutlinedIcon from "@mui/icons-material/ShowChartOutlined";
import VisibilityOutlinedIcon from "@mui/icons-material/VisibilityOutlined";
import VisibilityOffOutlinedIcon from "@mui/icons-material/VisibilityOffOutlined";

type LoginPageProps = {
  identifier: string;
  password: string;
  error: string;
  busy: boolean;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onIdentifierChange: (value: string) => void;
  onPasswordChange: (value: string) => void;
};

const benefits = [
  { icon: <FactoryOutlinedIcon />, text: "Simplify manufacturing operations" },
  { icon: <Inventory2OutlinedIcon />, text: "Track inventory in real time" },
  { icon: <ShowChartOutlinedIcon />, text: "Keep your business in control" }
];

export function LoginPage({ identifier, password, error, busy, onSubmit, onIdentifierChange, onPasswordChange }: LoginPageProps) {
  const [passwordVisible, setPasswordVisible] = useState(false);

  return <Box sx={{ minHeight: "100vh", display: "grid", gridTemplateColumns: { xs: "1fr", md: "minmax(440px, 1.08fr) minmax(440px, .92fr)" }, bgcolor: "#F3F5F8" }}>
    <Box sx={{ position: "relative", minHeight: { xs: 218, sm: 250, md: "100vh" }, overflow: "hidden", color: "#FFFFFF", backgroundColor: "#17243A", backgroundImage: "linear-gradient(112deg, rgba(23,36,58,.97) 2%, rgba(23,36,58,.88) 43%, rgba(23,36,58,.52) 100%), url('/smartbiz-factory.svg')", backgroundSize: "cover", backgroundPosition: "center" }}>
      <Box sx={{ position: "absolute", inset: 0, pointerEvents: "none", background: "radial-gradient(circle at 90% 8%, rgba(19,168,158,.15), transparent 34%)" }} />
      <Box sx={{ position: "relative", zIndex: 1, display: "flex", flexDirection: "column", height: "100%", minHeight: { xs: 218, sm: 250, md: "100vh" }, px: { xs: 3, sm: 5, lg: 8 }, py: { xs: 3, sm: 4, lg: 6 } }}>
        <Stack direction="row" spacing={1.5} alignItems="center">
          <Box sx={{ width: 44, height: 44, display: "grid", placeItems: "center", borderRadius: "50%", bgcolor: "#13A89E", color: "#FFFFFF", fontSize: 23, fontWeight: 800, boxShadow: "0 8px 24px rgba(19,168,158,.24)" }}>S</Box>
          <Box><Typography sx={{ fontSize: 22, fontWeight: 750, lineHeight: 1.1, letterSpacing: "-.025em" }}>SmartBiz</Typography><Typography sx={{ color: "rgba(231,239,247,.74)", fontSize: 11, letterSpacing: ".14em", mt: .45 }}>MANUFACTURING ERP</Typography></Box>
        </Stack>
        <Box sx={{ maxWidth: 600, mt: { xs: 4, sm: 5, md: "auto" }, mb: { md: 8 }, py: { md: 4 } }}>
          <Box sx={{ width: 42, height: 3, bgcolor: "#13A89E", borderRadius: 2, mb: 2.5 }} />
          <Typography component="h1" sx={{ fontSize: { xs: 31, sm: 40, lg: 52 }, lineHeight: 1.08, letterSpacing: "-.045em", fontWeight: 750, maxWidth: 580 }}>Run Your Factory.<br />Smarter.</Typography>
          <Typography sx={{ mt: 2.2, maxWidth: 480, color: "rgba(231,239,247,.78)", fontSize: { xs: 15, sm: 17 }, lineHeight: 1.7 }}>One platform to manage purchasing, inventory, production and sales.</Typography>
          <Stack spacing={1.7} sx={{ mt: 4, display: { xs: "none", sm: "flex" } }}>{benefits.map((benefit) => <Stack key={benefit.text} direction="row" spacing={1.4} alignItems="center"><Box sx={{ width: 31, height: 31, borderRadius: 1.5, display: "grid", placeItems: "center", bgcolor: "rgba(19,168,158,.14)", color: "#6CE0D3", "& svg": { fontSize: 18 } }}>{benefit.icon}</Box><Typography sx={{ color: "rgba(245,248,251,.88)", fontSize: 14 }}>{benefit.text}</Typography></Stack>)}</Stack>
        </Box>
        <Typography sx={{ display: { xs: "none", md: "block" }, color: "rgba(213,225,236,.58)", fontSize: 12, letterSpacing: ".04em" }}>Built for the people who make things happen.</Typography>
      </Box>
      <Box sx={{ position: "absolute", right: -76, bottom: -100, width: 240, height: 240, borderRadius: "50%", border: "1px solid rgba(116,151,178,.16)", boxShadow: "0 0 0 35px rgba(116,151,178,.035), 0 0 0 70px rgba(116,151,178,.025)", pointerEvents: "none" }} />
    </Box>

    <Box sx={{ minHeight: { md: "100vh" }, display: "grid", placeItems: "center", px: { xs: 2.5, sm: 5, lg: 8 }, py: { xs: 4, md: 6 }, bgcolor: "#F3F5F8" }}>
      <Box sx={{ width: "100%", maxWidth: 460 }}>
        <Box component="form" onSubmit={onSubmit} noValidate sx={{ p: { xs: 3, sm: 4.5 }, border: "1px solid #E7EBF0", borderRadius: 3, bgcolor: "#FFFFFF", boxShadow: "0 18px 52px rgba(23,36,58,.09)" }}>
          <Typography component="h2" sx={{ color: "#202B3C", fontSize: 30, fontWeight: 750, letterSpacing: "-.035em" }}>Welcome back</Typography>
          <Typography sx={{ mt: .75, mb: 3.25, color: "#667085", fontSize: 15 }}>Sign in to your SmartBiz workspace.</Typography>
          {error && <Alert severity="error" sx={{ mb: 2.5, alignItems: "center" }}>{error}</Alert>}
          <Stack spacing={2.25}>
            <TextField label="Email or username" value={identifier} onChange={(event) => onIdentifierChange(event.target.value)} autoComplete="username" required fullWidth disabled={busy} inputProps={{ maxLength: 160 }} />
            <TextField label="Password" type={passwordVisible ? "text" : "password"} value={password} onChange={(event) => onPasswordChange(event.target.value)} autoComplete="current-password" required fullWidth disabled={busy} inputProps={{ maxLength: 200 }} InputProps={{ endAdornment: <InputAdornment position="end"><IconButton aria-label={passwordVisible ? "Hide password" : "Show password"} aria-pressed={passwordVisible} onClick={() => setPasswordVisible((visible) => !visible)} onMouseDown={(event) => event.preventDefault()} edge="end" disabled={busy}>{passwordVisible ? <VisibilityOffOutlinedIcon /> : <VisibilityOutlinedIcon />}</IconButton></InputAdornment> }} />
            <Button type="submit" variant="contained" disabled={busy || !identifier.trim() || !password} fullWidth sx={{ minHeight: 50, mt: .25, bgcolor: "#17243A", color: "#FFFFFF", fontWeight: 700, transition: "background-color .18s ease, transform .18s ease", "&:hover": { bgcolor: "#243B5A", transform: "translateY(-1px)" }, "&.Mui-disabled": { bgcolor: "#AEB8C5", color: "#FFFFFF" } }}>
              {busy ? <Stack direction="row" spacing={1.2} alignItems="center"><CircularProgress size={18} color="inherit" /><span>Signing in…</span></Stack> : "Sign In"}
            </Button>
          </Stack>
        </Box>
        <Typography sx={{ mt: 2.5, textAlign: "center", color: "#7A8493", fontSize: 12 }}>SmartBiz Manufacturing ERP <Box component="span" sx={{ mx: .75, color: "#A8B0BB" }}>·</Box> Secure company workspace</Typography>
      </Box>
    </Box>
  </Box>;
}
