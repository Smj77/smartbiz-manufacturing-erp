import { createTheme } from "@mui/material/styles";

export const theme = createTheme({
  palette: {
    mode: "light",
    primary: { main: "#17243A", dark: "#101B2D", light: "#E8EDF3", contrastText: "#FFFFFF" },
    secondary: { main: "#D97706" },
    background: { default: "#F3F5F8", paper: "#FFFFFF" },
    text: { primary: "#17212F", secondary: "#657386" },
    divider: "#E3E9EF",
    success: { main: "#17243A" },
    warning: { main: "#B45309" },
    error: { main: "#B42318" }
  },
  shape: { borderRadius: 12 },
  spacing: 8,
  typography: {
    fontFamily: 'Inter, "Segoe UI", Arial, sans-serif',
    body1: { fontSize: "0.9rem", lineHeight: 1.5 },
    body2: { fontSize: "0.82rem", lineHeight: 1.5 },
    h4: { fontSize: "1.8rem", fontWeight: 750, letterSpacing: "-0.035em", lineHeight: 1.18 },
    h5: { fontSize: "1.35rem", fontWeight: 700, letterSpacing: "-0.025em" },
    h6: { fontSize: "1.05rem", fontWeight: 700, letterSpacing: "-0.015em" },
    subtitle1: { fontWeight: 650 },
    button: { fontWeight: 650, textTransform: "none", letterSpacing: "0.005em" },
    caption: { fontSize: "0.72rem", lineHeight: 1.45 }
  },
  components: {
    MuiCssBaseline: { styleOverrides: { body: { minWidth: 360 }, "::selection": { backgroundColor: "#CBD5E1" } } },
    MuiButton: { styleOverrides: { root: { minHeight: 36, borderRadius: 8, paddingInline: 13, fontSize: "0.82rem", boxShadow: "none" }, contained: { boxShadow: "0 2px 5px rgba(23, 36, 58, .14)" } } },
    MuiIconButton: { styleOverrides: { root: { borderRadius: 10 } } },
    MuiCard: { styleOverrides: { root: { borderColor: "#E3E9EF", boxShadow: "0 1px 2px rgba(18, 38, 63, .025)" } } },
    MuiPaper: { styleOverrides: { outlined: { borderColor: "#E3E9EF" } } },
    MuiTableCell: { styleOverrides: { head: { color: "#657386", fontWeight: 650, fontSize: "0.78rem", backgroundColor: "#F8FAFC", whiteSpace: "nowrap" }, root: { borderColor: "#E8EDF2", fontSize: "0.82rem", paddingTop: 9, paddingBottom: 9 } } },
    MuiTextField: { defaultProps: { size: "small" } },
    MuiInputLabel: { styleOverrides: { root: { fontSize: "0.8rem" } } },
    MuiInputBase: { styleOverrides: { root: { fontSize: "0.88rem" } } },
    MuiOutlinedInput: { styleOverrides: { root: { minHeight: 42, borderRadius: 8, backgroundColor: "#FFFFFF" }, input: { padding: "10px 13px" }, inputSizeSmall: { padding: "8px 12px" }, inputMultiline: { padding: "8px 12px" } } }
  }
});
