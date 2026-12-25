import { createTheme } from "@mui/material/styles";

export const navigationColors = {
  background: "#002d56", selected: "#125076", accent: "#57e2cc",
  text: "#dceaf5", muted: "#acc9df", rail: "#315373"
} as const;

export const theme = createTheme({
  palette: {
    mode: "light",
    primary: { main: "#1068C9", dark: "#084EA1", light: "#E4EFFD", contrastText: "#FFFFFF" },
    secondary: { main: "#D97706" },
    background: { default: "#E9EDF2", paper: "#FFFFFF" },
    text: { primary: "#142337", secondary: "#59697B" },
    divider: "#DEE5ED",
    success: { main: "#08775B" },
    warning: { main: "#B45309" },
    error: { main: "#B42318" }
  },
  shape: { borderRadius: 10 },
  spacing: 8,
  typography: {
    fontFamily: 'Inter, "Segoe UI", Arial, sans-serif',
    body1: { fontSize: "0.9rem", lineHeight: 1.5 },
    body2: { fontSize: "0.82rem", lineHeight: 1.5 },
    h4: { fontSize: "1.8rem", fontWeight: 750, letterSpacing: "-0.035em", lineHeight: 1.18 },
    h5: { fontSize: "1.35rem", fontWeight: 700, letterSpacing: "-0.025em" },
    h6: { fontSize: "0.88rem", color: "#0967CB", textTransform: "uppercase", fontWeight: 800, letterSpacing: ".025em" },
    subtitle1: { fontWeight: 650 },
    button: { fontWeight: 650, textTransform: "none", letterSpacing: "0.005em" },
    caption: { fontSize: "0.72rem", lineHeight: 1.45 }
  },
  components: {
    MuiCssBaseline: { styleOverrides: { body: { minWidth: 360 }, "::selection": { backgroundColor: "#CBD5E1" } } },
    MuiButton: { styleOverrides: { root: { minHeight: 34, borderRadius: 8, paddingInline: 13, fontSize: "0.82rem", boxShadow: "none" }, outlinedPrimary: { backgroundColor: "#F7F9FB", borderColor: "#CFDBE7", color: "#142337" }, contained: { boxShadow: "0 2px 5px rgba(23, 36, 58, .14)" } } },
    MuiIconButton: { styleOverrides: { root: { borderRadius: 10 } } },
    MuiCardContent: { styleOverrides: { root: { padding: 14, "&:last-child": { paddingBottom: 14 } } } },
    MuiTab: { styleOverrides: { root: { minHeight: 42, fontWeight: 700 } } },
    MuiTabs: { styleOverrides: { root: { minHeight: 42 } } },
    MuiCard: { styleOverrides: { root: { borderColor: "#DEE5ED", boxShadow: "0 1px 2px rgba(18, 38, 63, .025)" } } },
    MuiPaper: { styleOverrides: { outlined: { borderColor: "#DEE5ED" } } },
    MuiTableCell: { styleOverrides: { head: { textTransform: "uppercase", letterSpacing: ".02em", "&:not(:last-child)": { borderRight: "1px solid #DEE5ED" }, color: "#59697B", fontWeight: 650, fontSize: "0.74rem", backgroundColor: "#F8FAFC", whiteSpace: "nowrap" }, root: { borderColor: "#E8EDF2", fontSize: "0.82rem", padding: "6px 10px" } } },
    MuiTextField: { defaultProps: { size: "small" } },
    MuiInputLabel: { styleOverrides: { root: { fontSize: "0.8rem" } } },
    MuiInputBase: { styleOverrides: { root: { fontSize: "0.88rem" } } },
    MuiOutlinedInput: { styleOverrides: { root: { "& fieldset": { borderColor: "#CFDBE7" }, minHeight: 38, borderRadius: 8, backgroundColor: "#FFFFFF" }, input: { padding: "10px 13px" }, inputSizeSmall: { padding: "8px 12px" }, inputMultiline: { padding: "8px 12px" } } }
  }
});
