import { formatPlanDate, getFrequencyLabel } from "../../utils/planDisplay";

export { resolveLocale } from "../../config/locales";
export const COMMON_SAVING_KEY = "common.saving";
export const SPIN_CLASS = "animate-spin";

const NODE_HALF_W = 90;
const NODE_HALF_H = 22;

export const getPlanFrequencyOptions = (t) =>
  ["flexible", "daily", "weekly", "custom"].map((value) => ({
    value,
    label: t(`frequency.${value === "custom" ? "customLabel" : value}`),
  }));

export const createPlanSettingsState = (plan) => ({
  startDate: plan?.startDate ? String(plan.startDate).slice(0, 10) : "",
  targetEndDate: plan?.targetEndDate
    ? String(plan.targetEndDate).slice(0, 10)
    : "",
  studyFrequency: plan?.studyFrequency || "flexible",
  studyDaysPerWeek: plan?.studyDaysPerWeek || 3,
  reminderEnabled: Boolean(plan?.reminderEnabled),
  reminderTime: plan?.reminderTime || "20:00",
  reminderTimezone:
    plan?.reminderTimezone ||
    Intl.DateTimeFormat().resolvedOptions().timeZone ||
    "Asia/Shanghai",
});

export const getPlanFrequencyLabel = getFrequencyLabel;

export const formatPlanDateLabel = (value, language) =>
  formatPlanDate(value, language, { month: "short", day: "numeric" });

export const getLocalDateInputValue = (value = new Date()) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

function buildOrthogonalEdgePath(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) {
    const exitX = dx >= 0 ? from.x + NODE_HALF_W : from.x - NODE_HALF_W;
    const enterX = dx >= 0 ? to.x - NODE_HALF_W : to.x + NODE_HALF_W;
    const midX = (exitX + enterX) / 2;
    return `M ${exitX} ${from.y} L ${midX} ${from.y} L ${midX} ${to.y} L ${enterX} ${to.y}`;
  }
  const exitY = dy >= 0 ? from.y + NODE_HALF_H : from.y - NODE_HALF_H;
  const enterY = dy >= 0 ? to.y - NODE_HALF_H : to.y + NODE_HALF_H;
  const midY = (exitY + enterY) / 2;
  return `M ${from.x} ${exitY} L ${from.x} ${midY} L ${to.x} ${midY} L ${to.x} ${enterY}`;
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

export function getSearchMoreResourcesLabel({
  loading,
  added,
  expandedCount,
  t,
}) {
  if (loading) {
    return t("graph.resource.searching");
  }
  if (added > 0) {
    return t("graph.resource.added", { count: added });
  }
  if (expandedCount > 0) {
    return t("graph.resource.expanded", { count: expandedCount });
  }
  return t("graph.resource.more");
}

export function getPreloadedExplainStates(nodes) {
  const preloaded = {};
  for (const node of nodes) {
    const cache = node.contentCache || {};
    for (const [indexStr, text] of Object.entries(cache)) {
      if (text) {
        preloaded[`${node.id}_${indexStr}`] = {
          loading: false,
          content: text,
          expanded: false,
        };
      }
    }
  }
  return preloaded;
}

export const openDateInputPicker = (event) => {
  try {
    event.currentTarget.showPicker?.();
    return true;
  } catch {
    return false;
  }
};
