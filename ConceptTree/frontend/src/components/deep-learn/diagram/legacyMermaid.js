const MAX_MERMAID_BYTES = 8 * 1024;
const HEADER = /^(?:graph|flowchart)\s+(LR|RL|TD|TB|BT)$/i;
const NODE_ID = "([A-Za-z][A-Za-z0-9_-]{0,31})";
const NODE_LABEL =
  "(?:\\[([^\\]\\n]{1,64})\\]|\\(([^)\\n]{1,64})\\)|\\{([^}\\n]{1,64})\\})?";
const TOKEN = `${NODE_ID}${NODE_LABEL}`;
const EDGE = new RegExp(
  `^\\s*${TOKEN}\\s*(-->|---|-\\.->|<-->)\\s*${TOKEN}\\s*$`,
);
const RELATION_BY_ARROW = {
  "-->": "sequence",
  "---": "related",
  "-.->": "related",
  "<-->": "contrasts",
};

const nodeLabel = (id, ...labels) =>
  labels.find((value) => value?.trim())?.trim() || id;

const applyEdgeLine = (line, nodes, edges) => {
  const match = line.match(EDGE);
  if (!match) {
    return false;
  }
  const source = match[1];
  const sourceLabels = match.slice(2, 5);
  const arrow = match[5];
  const target = match[6];
  const targetLabels = match.slice(7, 10);

  if (!nodes.has(source)) {
    nodes.set(source, nodeLabel(source, ...sourceLabels));
  }
  const targetLabel = nodeLabel(target, ...targetLabels);
  if (!nodes.has(target) || targetLabel !== target) {
    nodes.set(target, targetLabel);
  }
  edges.push({
    source,
    target,
    relation: RELATION_BY_ARROW[arrow],
  });
  return true;
};

const isValidGraphSize = (nodes, edges) =>
  nodes.size >= 2 &&
  nodes.size <= 8 &&
  edges.length >= 1 &&
  edges.length <= 12;

export function convertLegacyMermaid(code) {
  if (
    typeof code !== "string" ||
    new TextEncoder().encode(code).length > MAX_MERMAID_BYTES
  ) {
    return null;
  }
  const lines = code
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const header = lines.length >= 2 ? lines[0].match(HEADER) : null;
  if (!header) {
    return null;
  }

  const nodes = new Map();
  const edges = [];
  for (const line of lines.slice(1)) {
    if (!applyEdgeLine(line, nodes, edges)) {
      return null;
    }
  }
  if (!isValidGraphSize(nodes, edges)) {
    return null;
  }

  const isHorizontal = ["LR", "RL"].includes(header[1].toUpperCase());
  return {
    version: 1,
    title: "旧版知识关系图",
    layout: isHorizontal ? "flow" : "hierarchy",
    nodes: [...nodes.entries()].map(([id, title], index) => ({
      id,
      title: title.slice(0, 32),
      summary: title.slice(0, 96),
      role: index === 0 ? "core" : "support",
      details: { key_points: [] },
    })),
    edges,
  };
}

export function normalizeLegacyVisualMessage(message) {
  if (message?.kind !== "mermaid") {
    return message;
  }
  const spec = convertLegacyMermaid(message.content);
  if (spec) {
    return { ...message, kind: "diagram", content: spec };
  }
  return {
    id: message.id,
    role: message.role || "assistant",
    kind: "legacy_diagram_unavailable",
    content: null,
  };
}

export function migratePinnedVisuals(items) {
  if (!Array.isArray(items)) {
    return [];
  }
  return items.flatMap((item) => {
    if (!item?.url?.startsWith("mermaid:")) {
      return [item];
    }
    const spec = convertLegacyMermaid(item.url.slice(8));
    if (!spec) {
      return [];
    }
    return [
      {
        id: item.id,
        kind: "diagram",
        content: spec,
        caption: item.caption,
      },
    ];
  });
}
