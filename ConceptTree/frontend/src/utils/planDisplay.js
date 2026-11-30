import { resolveLocale } from "../config/locales";

export const STATUS_COMPLETED = "completed";
export const STATUS_COMPLETED_KEY = "status.completed";
const DEFAULT_STUDY_DAYS_PER_WEEK = 3;

const FREQUENCY_KEYS = Object.freeze({
  daily: "frequency.daily",
  weekly: "frequency.weekly",
});

export const getFrequencyLabel = (frequency, daysPerWeek, t) => {
  if (frequency === "custom") {
    return t("frequency.custom", {
      count: daysPerWeek || DEFAULT_STUDY_DAYS_PER_WEEK,
    });
  }
  return t(FREQUENCY_KEYS[frequency] || "frequency.flexible");
};

export const getPlanStatusLabel = (plan, t) => {
  if (plan.status === "paused") {
    return t("status.paused");
  }
  if (plan.archivedReason === STATUS_COMPLETED) {
    return t(STATUS_COMPLETED_KEY);
  }
  if (plan.status === "archived") {
    return t("status.archived");
  }
  return t("status.active");
};

export const formatPlanDate = (
  value,
  language,
  options = { month: "numeric", day: "numeric" },
) => {
  if (!value) {
    return null;
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toLocaleDateString(resolveLocale(language), options);
};
