import {
  DIAGRAM_CANVAS_HEIGHT,
  DIAGRAM_CANVAS_WIDTH,
  DIAGRAM_NODE_HEIGHT,
  DIAGRAM_NODE_WIDTH,
  layoutDiagram,
} from "./layoutDiagram";

export const MIN_SCALE = 0.6;
export const COMPACT_MIN_SCALE = 0.7;
export const COMPACT_SCALE = 0.85;
const COMPACT_CANVAS_WIDTH = 240;
const COMPACT_NODE_WIDTH = 184;
const COMPACT_NODE_HEIGHT = 68;
const COMPACT_NODE_GAP = 105;
const MAX_SCALE = 1.8;
export const SCALE_STEP = 0.15;

export const ROLE_CLASSES = {
  core:
    "border-teal-300 bg-teal-50 text-zinc-950 " +
    "shadow-[0_12px_35px_rgba(13,148,136,0.12)]",
  support: "border-zinc-200 bg-white text-zinc-900",
  example: "border-amber-200 bg-amber-50/80 text-zinc-900",
  warning: "border-rose-200 bg-rose-50/80 text-zinc-900",
};

export const EDGE_STYLES = {
  prerequisite: { dash: undefined, curve: false, both: false },
  sequence: { dash: undefined, curve: false, both: false },
  causes: { dash: undefined, curve: true, both: false },
  contains: { dash: undefined, curve: false, both: false },
  contrasts: { dash: "8 6", curve: true, both: true },
  supports: { dash: undefined, curve: false, both: false },
  feedback: { dash: undefined, curve: true, both: true },
  related: { dash: "5 6", curve: false, both: false },
};

export const clampScale = (value, minimum = MIN_SCALE) =>
  Math.min(MAX_SCALE, Math.max(minimum, Number(value.toFixed(2))));

export function edgeAnchors(from, to, nodeSize) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) {
    return { from, to };
  }
  const boundaryRatio =
    1 /
    Math.max(
      Math.abs(dx) / (nodeSize.width / 2),
      Math.abs(dy) / (nodeSize.height / 2),
    );
  const insetX = dx * boundaryRatio;
  const insetY = dy * boundaryRatio;
  return {
    from: { x: from.x + insetX, y: from.y + insetY },
    to: { x: to.x - insetX, y: to.y - insetY },
  };
}

export function edgePath(from, to, style) {
  if (style.curve) {
    const bend = Math.max(55, Math.abs(to.x - from.x) * 0.22);
    return (
      `M ${from.x} ${from.y} C ${from.x + bend} ${from.y - 50}, ` +
      `${to.x - bend} ${to.y - 50}, ${to.x} ${to.y}`
    );
  }
  if (Math.abs(from.y - to.y) > 100) {
    const middleY = (from.y + to.y) / 2;
    return (
      `M ${from.x} ${from.y} L ${from.x} ${middleY} ` +
      `L ${to.x} ${middleY} L ${to.x} ${to.y}`
    );
  }
  return `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
}

export function edgeLabelPosition(from, to, nodeSize, compact) {
  const midX = (from.x + to.x) / 2;
  const midY = (from.y + to.y) / 2;
  if (compact) {
    return { x: midX, y: midY };
  }
  const horizontal = Math.abs(to.x - from.x) >= Math.abs(to.y - from.y);
  return horizontal
    ? { x: midX, y: midY - nodeSize.height / 2 - 18 }
    : { x: midX + nodeSize.width / 2 + 18, y: midY };
}

export function isUsableSpec(spec) {
  if (
    !spec ||
    spec.version !== 1 ||
    !Array.isArray(spec.nodes) ||
    !Array.isArray(spec.edges)
  ) {
    return false;
  }
  if (
    spec.nodes.length < 2 ||
    spec.nodes.length > 8 ||
    spec.edges.length > 12
  ) {
    return false;
  }
  const ids = new Set(spec.nodes.map((node) => node.id));
  return (
    ids.size === spec.nodes.length &&
    spec.edges.every(
      (edge) => ids.has(edge.source) && ids.has(edge.target),
    )
  );
}


export const COMPACT_VIEW = {
  sectionClass: "overflow-hidden bg-[#fbfbfa]",
  headerPadding: "px-3 py-3 pr-16",
  titleClamp: "line-clamp-2 leading-5",
  viewportHeight: "h-[340px]",
  canvasTop: "top-0",
  transformOrigin: "top center",
  nodePadding: "px-3 py-2",
  nodeTitleSize: "text-xs",
  nodeSummarySize: "text-[10px] leading-3.5",
};

export const FULL_VIEW = {
  sectionClass:
    "my-3 overflow-hidden rounded-2xl border border-zinc-200 " +
    "bg-[#fbfbfa] shadow-sm",
  headerPadding: "px-4 py-3",
  titleClamp: "truncate",
  viewportHeight: "h-[430px]",
  canvasTop: "top-1/2",
  transformOrigin: "center",
  nodePadding: "px-4 py-3",
  nodeTitleSize: "text-sm",
  nodeSummarySize: "text-[11px] leading-4",
};

export function canvasTransformFor(compact, offset, scale) {
  if (compact) {
    return (
      `translate(calc(-50% + ${offset.x}px), ${offset.y}px) ` +
      `scale(${scale})`
    );
  }
  return (
    `translate(calc(-50% + ${offset.x}px), ` +
    `calc(-50% + ${offset.y}px)) scale(${scale})`
  );
}


export function resolveDiagramGeometry(spec, compact) {
  if (!compact) {
    return {
      canvasWidth: DIAGRAM_CANVAS_WIDTH,
      canvasHeight: DIAGRAM_CANVAS_HEIGHT,
      nodeWidth: DIAGRAM_NODE_WIDTH,
      nodeHeight: DIAGRAM_NODE_HEIGHT,
    };
  }
  const nodeCount = spec?.nodes?.length || 0;
  return {
    canvasWidth: COMPACT_CANVAS_WIDTH,
    canvasHeight: Math.max(260, nodeCount * COMPACT_NODE_GAP + 28),
    nodeWidth: COMPACT_NODE_WIDTH,
    nodeHeight: COMPACT_NODE_HEIGHT,
  };
}

export function computeDiagramPositions(spec, compact) {
  if (!compact) {
    return layoutDiagram(spec);
  }
  return (spec?.nodes || []).map((node, index) => ({
    id: node.id,
    x: COMPACT_CANVAS_WIDTH / 2,
    y: 48 + index * COMPACT_NODE_GAP,
  }));
}

