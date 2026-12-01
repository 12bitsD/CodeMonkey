import { formatPlanDate, getFrequencyLabel } from "../../utils/planDisplay";

export { resolveLocale } from "../../config/locales";
export {
  centerNodesInRect,
  computeEdgeGeometries,
} from "../../utils/graphGeometry";
export const COMMON_SAVING_KEY = "common.saving";
export const SPIN_CLASS = "animate-spin";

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
