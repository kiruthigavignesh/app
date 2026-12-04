import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ControlBar } from "./ui/bars/ControlBar";
import { RecorderBar } from "./ui/bars/RecorderBar";
import { RegionOverlay } from "./ui/RegionOverlay";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");
// The floating bars are the same app loaded with #bar=recorder or #bar=control.
const bar = new URLSearchParams(window.location.hash.slice(1)).get("bar");
const overlay = new URLSearchParams(window.location.hash.slice(1)).get("overlay");
if (bar) document.body.classList.add("bar-body");
if (overlay) document.body.classList.add("overlay-body");
createRoot(root).render(
  <StrictMode>
    {overlay === "region" ? <RegionOverlay /> : bar === "recorder" ? <RecorderBar /> : bar === "control" ? <ControlBar /> : <App />}
  </StrictMode>,
);
