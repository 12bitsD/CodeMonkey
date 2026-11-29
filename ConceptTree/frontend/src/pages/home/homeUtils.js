import { ZH_CN_LOCALE } from "../../config/locales";
import { readLocalCache, writeLocalCache } from "../../services/localCache";

export { ZH_CN_LOCALE } from "../../config/locales";
export {
  formatPlanDate,
  getFrequencyLabel,
  getPlanStatusLabel,
} from "../../utils/planDisplay";

const TODAY_RECOMMENDATION_CACHE_KEY = "concept_tree_today_recommendation";

const REMINDER_TONES = {
  deadline: "bg-amber-100 text-amber-800 border-amber-200",
  overdue: "bg-rose-100 text-rose-800 border-rose-200",
  due: "bg-teal-100 text-teal-800 border-teal-200",
  paused: "bg-zinc-200 text-zinc-700 border-zinc-300",
  default: "bg-white/10 text-zinc-200 border-white/10",
};

const REMINDER_LABEL_KEYS = {
  overdue: "reminder.overdue",
  due: "reminder.due",
  deadline: "reminder.deadline",
  paused: "reminder.paused",
};

const getTodayCacheDate = () => {
  const date = new Date();
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const buildRecommendationCacheKey = (
  plan,
  language = "en-US",
  dateKey = getTodayCacheDate(),
) => {
  if (!plan?.id) {
    return null;
  }
  return [
    dateKey,
    ...(language === ZH_CN_LOCALE ? [] : [language]),
    plan.id,
    plan.progress ?? 0,
    plan.total ?? 0,
    plan.status || "active",
    plan.targetEndDate || "",
  ].join("|");
};

export const readTodayRecommendationCache = (cacheKey) => {
  if (!cacheKey) {
    return null;
  }
  const parsed = readLocalCache(TODAY_RECOMMENDATION_CACHE_KEY, null);
  return parsed?.cacheKey === cacheKey ? parsed.data || null : null;
};

export const writeTodayRecommendationCache = (cacheKey, data) => {
  if (!cacheKey || !data) {
    return false;
  }
  return writeLocalCache(TODAY_RECOMMENDATION_CACHE_KEY, {
    cacheKey,
    data,
    savedAt: new Date().toISOString(),
  });
};

export const getPurposeOptions = (t) =>
  ["explore", "apply", "master"].map((id) => ({
    id,
    label: t(`home.purpose.${id}`),
    description: t(`home.purpose.${id}Help`),
  }));

export const getReminderTone = (level) =>
  REMINDER_TONES[level] || REMINDER_TONES.default;

export const getReminderLabel = (level, t) =>
  t(REMINDER_LABEL_KEYS[level] || "reminder.normal");

const getReminderCount = (reminder) => {
  if (reminder.level === "deadline") {
    return Math.max(reminder.daysToDeadline || 0, 0);
  }
  if (reminder.level === "overdue") {
    return reminder.overdueDays;
  }
  return reminder.intervalDays;
};

export const getReminderCopy = (reminder, plan, t) => {
  const suffix = reminder.level === "on_track" ? "onTrack" : reminder.level;
  const variables = {
    name: plan?.title || "",
    count: getReminderCount(reminder),
  };
  const isPastDeadline =
    reminder.level === "deadline" && reminder.daysToDeadline < 0;
  const detailKey = isPastDeadline
    ? "reminder.detail.deadlinePast"
    : `reminder.detail.${suffix}`;
  return {
    headline: t(`reminder.headline.${suffix}`, variables),
    detail: t(detailKey, variables),
  };
};
