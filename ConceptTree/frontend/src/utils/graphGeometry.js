const NODE_HALF_W = 90;
const NODE_HALF_H = 22;

export function buildOrthogonalEdgePath(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const exitX = dx >= 0 ? from.x + NODE_HALF_W : from.x - NODE_HALF_W;
    const enterX = dx >= 0 ? to.x - NODE_HALF_W : to.x + NODE_HALF_W;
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
  const xs = nodes.map((node) => node.x);
  const ys = nodes.map((node) => node.y);
  const minX = Math.min(...xs) - padding;
  const minY = Math.min(...ys) - padding;
  const maxX = Math.max(...xs) + padding;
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
