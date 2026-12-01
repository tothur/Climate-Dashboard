import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./app/App";
import { registerServiceWorker } from "./registerServiceWorker";
import "./styles/app.css";
import "./styles/observatory.css";
import "./styles/duo.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

registerServiceWorker();
