import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./styles.css";

document.addEventListener("copy", (event) => event.preventDefault());
document.addEventListener("contextmenu", (event) => {
  if (event.target instanceof Element && event.target.closest("input:read-write, textarea:read-write")) return;
  event.preventDefault();
});

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
