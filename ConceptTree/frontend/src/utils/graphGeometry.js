import { calculateLayout } from "./layoutEngine";

const DEFAULT_NODE_HALF_W = 90;
const NODE_HALF_H = 22;
const MIN_NODE_WIDTH = 120;
const COLUMN_GAP = 110;
const CJK_CHAR_PX = 15;
const ASCII_CHAR_PX = 8.5;
const NODE_CHROME_PX = 76;

export function estimateNodeWidth(name = "") {
  let textPx = 0;
  for (const ch of String(name)) {
    textPx += ch.codePointAt(0) > 0x2e7f ? CJK_CHAR_PX : ASCII_CHAR_PX;
  }
  return Math.max(MIN_NODE_WIDTH, Math.ceil(textPx + NODE_CHROME_PX));
}

export function computeAdaptiveGraphLayout(nodes = [], edges = [], targetId) {
  const base = calculateLayout(nodes, edges, targetId);
  const columns = new Map();
  for (const node of nodes) {
    const width = estimateNodeWidth(node.name);
    const pos = base[node.id] || { x: node.x || 0, y: node.y || 0 };
    const measured = { ...node, ...pos, width, halfWidth: width / 2 };
    const col = columns.get(pos.x) || [];
    col.push(measured);
    columns.set(pos.x, col);
  }
  const positioned = [];
  let cursorX = 0;
  let prevHalf = null;
  for (const key of [...columns.keys()].sort((a, b) => a - b)) {
    const col = columns.get(key);
    const colHalf = Math.max(...col.map((node) => node.halfWidth));
    cursorX += prevHalf === null ? colHalf : prevHalf + colHalf + COLUMN_GAP;
    for (const node of col) {
      positioned.push({ ...node, x: cursorX });
    }
    prevHalf = colHalf;
  }
  return positioned;
}

export function buildOrthogonalEdgePath(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const fromHalfW = from.halfWidth ?? DEFAULT_NODE_HALF_W;
  const toHalfW = to.halfWidth ?? DEFAULT_NODE_HALF_W;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const exitX = dx >= 0 ? from.x + fromHalfW : from.x - fromHalfW;
    const enterX = dx >= 0 ? to.x - toHalfW : to.x + toHalfW;
    const midX = (exitX + enterX) / 2;
    return (
      `M ${exitX} ${from.y} L ${midX} ${from.y} ` +
      `L ${midX} ${to.y} L ${enterX} ${to.y}`
    );
  }
  const exitY = dy >= 0 ? from.y + NODE_HALF_H : from.y - NODE_HALF_H;
  const enterY = dy >= 0 ? to.y - NODE_HALF_H : to.y + NODE_HALF_H;
  const midY = (exitY + enterY) / 2;
  return (
    `M ${from.x} ${exitY} L ${from.x} ${midY} ` +
    `L ${to.x} ${midY} L ${to.x} ${enterY}`
  );
}

export function computeEdgeGeometries(edges, nodeMap) {
  return edges.flatMap((edge, index) => {
    const from = nodeMap.get(edge.from);
    const to = nodeMap.get(edge.to);
    if (!from || !to) {
      return [];
    }
    return [
      {
        key: `${edge.from}-${edge.to}-${index}`,
        path: buildOrthogonalEdgePath(from, to),
        midpoint: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
        isTraversed: from.status === "learned",
        isSkipped: from.status === "skipped",
      },
    ];
  });
}

export function centerNodesInRect(nodes, rect) {
  const xs = nodes.map((node) => node.x);
  const ys = nodes.map((node) => node.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return { x: rect.width / 2 - cx, y: rect.height / 2 - cy };
}

export function normalizeGraphEdges(edges = []) {
  return edges
    .map((edge) => ({
      from: edge.from ?? edge.from_node,
      to: edge.to ?? edge.to_node,
    }))
    .filter((edge) => Boolean(edge.from && edge.to));
}

export function computeGraphBounds(nodes, padding = 80) {
  if (!nodes.length) {
    return {
      minX: 0,
      minY: 0,
      width: 640,
      height: 360,
      offsetX: 0,
      offsetY: 0,
    };
  }
  const lefts = nodes.map((node) => node.x - (node.halfWidth ?? 0));
  const rights = nodes.map((node) => node.x + (node.halfWidth ?? 0));
  const ys = nodes.map((node) => node.y);
  const minX = Math.min(...lefts) - padding;
  const minY = Math.min(...ys) - padding;
  const maxX = Math.max(...rights) + padding;
  const maxY = Math.max(...ys) + padding;
  return {
    minX,
    minY,
    width: Math.max(320, maxX - minX),
    height: Math.max(240, maxY - minY),
    offsetX: -minX,
    offsetY: -minY,
  };
}
