import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { PassPage } from "./PassPage.tsx";
import "./pass.css";

createRoot(document.getElementById("root")!).render(<StrictMode><PassPage /></StrictMode>);
