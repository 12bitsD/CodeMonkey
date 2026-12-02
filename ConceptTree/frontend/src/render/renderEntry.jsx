import { createElement } from "react";
import { createRoot } from "react-dom/client";
import "katex/dist/katex.min.css";
import "../index.css";

import DiagramStaticView from "../components/render/DiagramStaticView";
import GraphStaticView from "../components/render/GraphStaticView";
import NoteStaticView from "../components/render/NoteStaticView";

const VIEWS = {
  graph: GraphStaticView,
  diagram: DiagramStaticView,
  note: NoteStaticView,
};

const root = createRoot(document.getElementById("root"));

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

function buildProps(type, payload, language) {
  const lang = language || "zh-CN";
  if (type === "graph") {
    return { plan: payload, language: lang };
  }
  if (type === "diagram") {
    return { spec: payload, language: lang };
  }
  return { ...payload, language: lang };
}

window.renderConceptTreeArtifact = async ({ type, payload, language }) => {
  const viewComponent = VIEWS[type];
  if (!viewComponent) {
    throw new Error(`unsupported artifact kind: ${type}`);
  }
  window.__ARTIFACT_READY__ = false;
  const wrapperStyle = { display: "inline-block", padding: 16 };
  root.render(
    createElement(
      "div",
      { id: "artifact-root", style: wrapperStyle },
      createElement(viewComponent, buildProps(type, payload, language)),
    ),
  );
  await nextFrame();
  await nextFrame();
  if (document.fonts?.ready) {
    await document.fonts.ready;
  }
  const rect = document.getElementById("artifact-root").getBoundingClientRect();
  window.__ARTIFACT_READY__ = true;
  return { width: Math.ceil(rect.width), height: Math.ceil(rect.height) };
};

if (window.__INITIAL_ARTIFACT__) {
  window.renderConceptTreeArtifact(window.__INITIAL_ARTIFACT__);
}
