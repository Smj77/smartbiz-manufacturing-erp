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
    h4: { fontSize: "2rem", fontWeight: 750, letterSpacing: "-0.035em", lineHeight: 1.2 },
    h5: { fontSize: "1.5rem", fontWeight: 700, letterSpacing: "-0.025em" },
    h6: { fontSize: "1.125rem", fontWeight: 700, letterSpacing: "-0.015em" },
    subtitle1: { fontWeight: 650 },
    button: { fontWeight: 650, textTransform: "none", letterSpacing: "0.005em" },
    body2: { lineHeight: 1.55 }
  },
  components: {
    MuiCssBaseline: { styleOverrides: { body: { minWidth: 360 }, "::selection": { backgroundColor: "#CBD5E1" } } },
    MuiButton: { styleOverrides: { root: { minHeight: 40, borderRadius: 10, paddingInline: 16, boxShadow: "none" }, contained: { boxShadow: "0 2px 5px rgba(23, 36, 58, .16)" } } },
    MuiIconButton: { styleOverrides: { root: { borderRadius: 10 } } },
    MuiCard: { styleOverrides: { root: { borderColor: "#E3E9EF", boxShadow: "0 1px 2px rgba(18, 38, 63, .025)" } } },
    MuiPaper: { styleOverrides: { outlined: { borderColor: "#E3E9EF" } } },
    MuiTableCell: { styleOverrides: { head: { color: "#657386", fontWeight: 650, backgroundColor: "#F8FAFC", whiteSpace: "nowrap" }, root: { borderColor: "#E8EDF2", paddingTop: 13, paddingBottom: 13 } } },
    MuiTextField: { defaultProps: { size: "medium" } },
    MuiOutlinedInput: { styleOverrides: { root: { borderRadius: 10, backgroundColor: "#FFFFFF" } } }
  }
});
