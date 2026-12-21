import React from "react";
import ReactDOM from "react-dom/client";
import { CssBaseline, ThemeProvider, createTheme } from "@mui/material";
import App from "./App";

const theme = createTheme({
  palette: { mode: "light", primary: { main: "#2457A6" }, background: { default: "#F5F7FA" } },
  shape: { borderRadius: 10 },
  typography: { fontFamily: "Inter, Arial, sans-serif" }
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><ThemeProvider theme={theme}><CssBaseline /><App /></ThemeProvider></React.StrictMode>
);