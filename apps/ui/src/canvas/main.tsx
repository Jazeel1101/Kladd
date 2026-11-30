import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { frames } from "./frames";
import "../styles.css";

/* The design canvas's script: each frame holds <div data-frame="L-02">, drawn here. */
for (const element of document.querySelectorAll<HTMLElement>("[data-frame]")) {
  const frame = frames.find((f) => f.code === element.dataset["frame"]);
  if (frame === undefined) continue;
  element.style.width = `${frame.size[0]}px`;
  element.style.height = `${frame.size[1]}px`;
  createRoot(element).render(<StrictMode>{frame.render()}</StrictMode>);
}
