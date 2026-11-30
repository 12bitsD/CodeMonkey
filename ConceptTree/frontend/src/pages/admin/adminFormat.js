import { ZH_CN_LOCALE } from "../../config/locales";

export { ZH_CN_LOCALE } from "../../config/locales";

export const formatNumber = (value) =>
  new Intl.NumberFormat(ZH_CN_LOCALE, { maximumFractionDigits: 2 }).format(
    Number(value || 0),
  );

export const formatPercent = (value) =>
  new Intl.NumberFormat(ZH_CN_LOCALE, {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(Number(value || 0));

export const formatDateTime = (value) => {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "—";
  }
  return new Intl.DateTimeFormat(ZH_CN_LOCALE, {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
};

export const formatDuration = (value) => {
  const milliseconds = Number(value || 0);
  if (milliseconds < 1000) {
    return `${Math.round(milliseconds)} ms`;
  }
  return `${(milliseconds / 1000).toFixed(2)} s`;
};

export const dateRangeForDays = (days) => {
  const end = new Date();
  const start = new Date(end);
  start.setUTCDate(start.getUTCDate() - Number(days));
  return { start: start.toISOString(), end: end.toISOString() };
};

const STATUS_TONES = [
  ["success", ["completed", "ok", "passed"]],
  ["danger", ["error", "failed", "abandoned"]],
  ["warning", ["in_progress", "disconnected"]],
];

export const statusTone = (status) => {
  const match = STATUS_TONES.find(([, statuses]) => statuses.includes(status));
  return match ? match[0] : "neutral";
};
