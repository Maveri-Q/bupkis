import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { JudgePage } from "./JudgePage.tsx";
import "../shop/shop.css";

createRoot(document.getElementById("root")!).render(<StrictMode><JudgePage /></StrictMode>);
