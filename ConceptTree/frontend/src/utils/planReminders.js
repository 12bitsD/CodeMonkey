const MS_PER_DAY = 24 * 60 * 60 * 1000;

const normalizeDate = (value, fallback = null) => {
  if (!value) {
    return fallback;
  }
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? fallback : date;
};

const daysBetween = (from, to) => {
  const start = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.floor((end - start) / MS_PER_DAY);
};

export const getStudyIntervalDays = (plan) => {
  switch (plan?.studyFrequency) {
    case "daily":
      return 1;
    case "weekly":
      return 7;
    case "custom": {
      const perWeek = Math.max(1, plan?.studyDaysPerWeek || 3);
      return Math.max(1, Math.round(7 / perWeek));
    }
    default:
      return 3;
  }
};

const INACTIVE_REMINDERS = {
  completed: {
    level: "completed",
    priority: 0,
    headline: (title) => `「${title}」已经完成`,
    detail: "这条计划已经学完，可以回顾笔记或开始新的主题。",
  },
  archived: {
    level: "archived",
    priority: 0,
    headline: (title) => `「${title}」已归档`,
    detail: "这条计划目前已收纳进历史记录，不会再参与今日提醒。",
  },
  paused: {
    level: "paused",
    priority: 1,
    headline: (title) => `「${title}」当前已暂停`,
    detail: "暂停中的计划不会继续催学，你随时可以恢复。",
  },
};

const resolveInactiveKind = (plan) => {
  if (plan.archivedReason === "completed") {
    return "completed";
  }
  if (plan.status === "archived") {
    return "archived";
  }
  if (plan.status === "paused") {
    return "paused";
  }
  return null;
};

const buildInactiveReminder = (
  plan,
  kind,
  intervalDays,
  completionRatio,
) => {
  const spec = INACTIVE_REMINDERS[kind];
  return {
    id: plan.id,
    level: spec.level,
    priority: spec.priority,
    headline: spec.headline(plan.title),
    detail: spec.detail,
    dueToday: false,
    overdueDays: 0,
    intervalDays,
    completionRatio,
  };
};

const evaluateRhythm = ({
  title,
  intervalDays,
  dueToday,
  overdueDays,
  lastStudyDaysAgo,
}) => {
  if (!dueToday) {
    return {
      level: "on_track",
      priority: 2,
      headline: `今天继续推进「${title}」`,
      detail: `按当前节奏建议每 ${intervalDays} 天学习一次。`,
    };
  }
  if (overdueDays > 0) {
    return {
      level: "overdue",
      priority: 5,
      headline: `「${title}」已经拖延 ${overdueDays} 天`,
      detail: `你上次学习距今 ${lastStudyDaysAgo} 天，已经超过当前节奏。`,
    };
  }
  return {
    level: "due",
    priority: 4,
    headline: `今天适合继续学习「${title}」`,
    detail: "按照当前节奏，今天正好适合接着推进这条计划。",
  };
};

const applyDeadlineUrgency = (
  rhythm,
  { title, daysToDeadline, completionRatio },
) => {
  const isUrgent =
    daysToDeadline !== null && daysToDeadline <= 3 && completionRatio < 1;
  if (!isUrgent) {
    return rhythm;
  }
  const remaining = Math.max(daysToDeadline, 0);
  return {
    level: "deadline",
    priority: Math.max(rhythm.priority, 6),
    headline: `「${title}」距离目标日期只剩 ${remaining} 天`,
    detail:
      daysToDeadline < 0
        ? "目标日期已经过去，建议尽快恢复节奏或重新调整计划。"
        : "如果你还想按时完成，这几天最好优先推进这条计划。",
  };
};

export const getPlanReminder = (plan, now = new Date()) => {
  if (!plan) {
    return null;
  }

  const current = normalizeDate(now, new Date());
  const lastAccessDate = normalizeDate(plan.lastAccess, null);
  const targetEndDate = normalizeDate(plan.targetEndDate, null);
  const intervalDays = getStudyIntervalDays(plan);
  const total = Number(plan.total || 0);
  const completionRatio = total > 0 ? Number(plan.progress || 0) / total : 0;

  const inactiveKind = resolveInactiveKind(plan);
  if (inactiveKind) {
    return buildInactiveReminder(
      plan,
      inactiveKind,
      intervalDays,
      completionRatio,
    );
  }

  const lastStudyDaysAgo = lastAccessDate
    ? Math.max(0, daysBetween(lastAccessDate, current))
    : null;
  const dueToday =
    lastStudyDaysAgo === null || lastStudyDaysAgo >= intervalDays;
  const overdueDays =
    lastStudyDaysAgo === null
      ? intervalDays
      : Math.max(0, lastStudyDaysAgo - intervalDays);
  const daysToDeadline = targetEndDate
    ? daysBetween(current, targetEndDate)
    : null;

  const rhythm = evaluateRhythm({
    title: plan.title,
    intervalDays,
    dueToday,
    overdueDays,
    lastStudyDaysAgo,
  });
  const urgency = applyDeadlineUrgency(rhythm, {
    title: plan.title,
    daysToDeadline,
    completionRatio,
  });

  return {
    id: plan.id,
    ...urgency,
    dueToday,
    overdueDays,
    intervalDays,
    lastStudyDaysAgo,
    daysToDeadline,
    completionRatio,
  };
};

export const getTopPlanReminder = (plans, now = new Date()) => {
  const inactiveLevels = ["archived", "completed"];
  const reminders = (plans || [])
    .map((plan) => ({ plan, reminder: getPlanReminder(plan, now) }))
    .filter(
      (item) =>
        item.reminder && !inactiveLevels.includes(item.reminder.level),
    )
    .sort((a, b) => b.reminder.priority - a.reminder.priority);

  return reminders[0] || null;
};
