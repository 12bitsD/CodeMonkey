import { isChineseLocale, resolveLocale } from "../config/locales";

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const pluralize = (value, unit) =>
  `${value} ${unit}${value === 1 ? "" : "s"} ago`;

const formatUnitAgo = (value, zhUnit, enUnit, isChinese) =>
  isChinese ? `${value} ${zhUnit}前` : pluralize(value, enUnit);

const formatDaysAgo = (days, isChinese) => {
  if (days === 1) {
    return isChinese ? "昨天" : "Yesterday";
  }
  return formatUnitAgo(days, "天", "day", isChinese);
};

const formatCalendarDate = (date, language) => {
  const isChinese = isChineseLocale(language);
  return date.toLocaleDateString(resolveLocale(language), {
    year: "numeric",
    month: isChinese ? "numeric" : "short",
    day: "numeric",
  });
};

export const formatLastStudied = (value, language, now = new Date()) => {
  if (!value) {
    return null;
  }

  const activityDate = new Date(value);
  const currentDate = now instanceof Date ? now : new Date(now);
  if (
    Number.isNaN(activityDate.getTime()) ||
    Number.isNaN(currentDate.getTime())
  ) {
    return null;
  }

  const elapsed = Math.max(0, currentDate.getTime() - activityDate.getTime());
  const isChinese = isChineseLocale(language);

  if (elapsed < MINUTE_MS) {
    return isChinese ? "刚刚" : "Just now";
  }
  if (elapsed < HOUR_MS) {
    const minutes = Math.floor(elapsed / MINUTE_MS);
    return formatUnitAgo(minutes, "分钟", "minute", isChinese);
  }
  if (elapsed < DAY_MS) {
    const hours = Math.floor(elapsed / HOUR_MS);
    return formatUnitAgo(hours, "小时", "hour", isChinese);
  }

  const days = Math.floor(elapsed / DAY_MS);
  if (days < 7) {
    return formatDaysAgo(days, isChinese);
  }
  return formatCalendarDate(activityDate, language);
};
