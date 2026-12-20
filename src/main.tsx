import "@fontsource-variable/geist/index.css";
import "@fontsource-variable/geist-mono/index.css";
import "@fontsource-variable/newsreader/index.css";
import "@fontsource-variable/newsreader/wght-italic.css";
import { createRoot } from "react-dom/client";
import App from "./App";
import { isMacPlatform, isTauri } from "./lib/bridge";
import "./styles.css";

document.documentElement.dataset.tauri = isTauri ? "true" : "false";
document.documentElement.dataset.platform = isMacPlatform ? "mac" : "other";

const container = document.getElementById("root");
if (!container) {
  throw new Error("Elemento #root não encontrado.");
}

createRoot(container).render(<App />);
