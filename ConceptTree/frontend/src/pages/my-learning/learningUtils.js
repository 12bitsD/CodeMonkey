import {
  formatPlanDate as formatPlanDateWith,
  STATUS_COMPLETED,
} from "../../utils/planDisplay";

export {
  getFrequencyLabel,
  getPlanStatusLabel,
  STATUS_COMPLETED,
  STATUS_COMPLETED_KEY,
} from "../../utils/planDisplay";

export const matchesPlanFilter = (plan, filter) => {
  if (filter === "all") {
    return true;
  }
  if (filter === STATUS_COMPLETED) {
    return plan.archivedReason === STATUS_COMPLETED;
  }
  if (filter === "archived") {
    return (
      plan.status === "archived" &&
      plan.archivedReason !== STATUS_COMPLETED
    );
  }
  return plan.status === filter;
};

export const formatPlanDate = (value, language) =>
  formatPlanDateWith(value, language, {
    year: "numeric",
    month: "numeric",
    day: "numeric",
  });

export const countPlansByStatus = (plans) => ({
  active: plans.filter((plan) => plan.status === "active").length,
  completed: plans.filter(
    (plan) => plan.archivedReason === STATUS_COMPLETED,
  ).length,
  paused: plans.filter((plan) => plan.status === "paused").length,
  archived: plans.filter(
    (plan) =>
      plan.status === "archived" &&
      plan.archivedReason !== STATUS_COMPLETED,
  ).length,
});

export function matchesNoteSearch(note, planId, searchQuery) {
  if (planId !== "all" && note.planId !== planId) {
    return false;
  }
  const query = searchQuery.trim().toLowerCase();
  if (!query) {
    return true;
  }
  return [note.content, note.nodeName, note.planTitle].some((field) =>
    field?.toLowerCase().includes(query),
  );
}

export function groupNotesByPlan(notes) {
  return notes.reduce((acc, note) => {
    const key = note.planId;
    if (!acc[key]) {
      acc[key] = { title: note.planTitle || note.planId, notes: [] };
    }
    acc[key].notes.push(note);
    return acc;
  }, {});
}

export function getDistributionColor(domain = "") {
  if (domain.includes("数学")) {
    return "bg-blue-500";
  }
  if (domain.includes("编程")) {
    return "bg-amber-500";
  }
  return "bg-teal-500";
}
