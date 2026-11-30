import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Archive, Pause, Play, RotateCcw } from "lucide-react";
import { Button } from "../../components/ui";
import { useLanguage } from "../../contexts/LanguageContext";
import { usePlanContext } from "../../contexts/PlanContext";
import { compactPlanTitle } from "../../utils/planTitle";
import { formatLastStudied } from "../../utils/timeFormatting";
import {
  formatPlanDate,
  getFrequencyLabel,
  getPlanStatusLabel,
  matchesPlanFilter,
  STATUS_COMPLETED,
  STATUS_COMPLETED_KEY,
} from "./learningUtils";

const META_BADGE_CLASS =
  "rounded-md bg-[#f7f6f3] px-2.5 py-1 text-xs font-medium text-zinc-500";

const getStatusFilters = (t) => [
  { id: "all", label: t("learning.filter.all") },
  { id: "active", label: t("status.active") },
  { id: "paused", label: t("status.paused") },
  { id: STATUS_COMPLETED, label: t(STATUS_COMPLETED_KEY) },
  { id: "archived", label: t("status.archived") },
];

function PlanMetaBadges({ plan }) {
  const { language, t } = useLanguage();
  return (
    <div className="flex flex-wrap gap-2">
      <span className={META_BADGE_CLASS}>
        {getFrequencyLabel(plan.studyFrequency, plan.studyDaysPerWeek, t)}
      </span>
      {plan.targetEndDate ? (
        <span className="rounded-md bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-700">
          {t("home.deadline", {
            date: formatPlanDate(plan.targetEndDate, language),
          })}
        </span>
      ) : null}
      {plan.reminderEnabled ? (
        <span className="rounded-md bg-teal-50 px-2.5 py-1 text-xs font-medium text-teal-700">
          {t("learning.plans.reminder", {
            value: plan.reminderTime || t("graph.reminderOn"),
          })}
        </span>
      ) : null}
      {plan.archivedReason ? (
        <span className="rounded-md bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-500">
          {t("learning.plans.archiveReason", {
            value: t(
              plan.archivedReason === STATUS_COMPLETED
                ? STATUS_COMPLETED_KEY
                : "learning.plans.manual",
            ),
          })}
        </span>
      ) : null}
    </div>
  );
}

function PlanActions({ plan, actions }) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const isPaused = plan.status === "paused";

  const handleToggle = async () => {
    if (isPaused) {
      await actions.resumePlan(plan.id);
    } else if (plan.status === "active") {
      await actions.pausePlan(plan.id);
    }
  };

  return (
    <div className="flex flex-wrap gap-3">
      <Button size="sm" onClick={() => navigate(`/graph/${plan.id}`)}>
        {t("learning.plans.open")}
      </Button>
      {plan.status === "archived" ? (
        <Button
          size="sm"
          variant="outline"
          icon={RotateCcw}
          onClick={() => actions.restorePlan(plan.id)}
        >
          {t("home.plan.resume")}
        </Button>
      ) : (
        <Button
          size="sm"
          variant="outline"
          icon={isPaused ? Play : Pause}
          onClick={handleToggle}
        >
          {t(
            isPaused
              ? "learning.plans.resumeLearning"
              : "learning.plans.pause",
          )}
        </Button>
      )}
    </div>
  );
}

function PlanCard({ plan, actions }) {
  const { language, t } = useLanguage();
  const percent =
    plan.total > 0 ? Math.round((plan.progress / plan.total) * 100) : 0;
  const lastStudied =
    formatLastStudied(plan.lastAccess, language) || t("home.justNow");

  return (
    <div className="notion-row p-5">
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-medium text-zinc-900">
              {compactPlanTitle(plan.title)}
            </h3>
            <p className="mt-1 text-xs text-zinc-400">
              {t("learning.plans.recent", { value: lastStudied })}
            </p>
          </div>
          <span className="rounded-md bg-[#f7f6f3] px-2.5 py-1 text-xs font-medium text-zinc-600">
            {getPlanStatusLabel(plan, t)}
          </span>
        </div>
        <PlanMetaBadges plan={plan} />
        <div>
          <div
            className={
              "mb-2 flex justify-between text-xs font-medium text-zinc-400"
            }
          >
            <span>{t("learning.plans.completion")}</span>
            <span className="text-zinc-900">{percent}%</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-zinc-200/70">
            <div
              className={
                "h-full rounded-full bg-zinc-900 transition-all duration-500"
              }
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>
        <PlanActions plan={plan} actions={actions} />
      </div>
    </div>
  );
}

function PlanFilterBar({ activeFilter, onChange }) {
  const { t } = useLanguage();
  const filters = useMemo(() => getStatusFilters(t), [t]);
  return (
    <div className="flex flex-col gap-4 border-b border-zinc-50 pb-6 md:flex-row md:items-center md:justify-between">
      <div>
        <h2
          className={
            "text-sm font-bold uppercase tracking-widest text-zinc-400"
          }
        >
          {t("learning.tab.plans")}
        </h2>
        <p className="mt-2 text-sm text-zinc-500">{t("learning.plans.help")}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {filters.map((filter) => (
          <button
            key={filter.id}
            type="button"
            onClick={() => onChange(filter.id)}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
              activeFilter === filter.id
                ? "bg-zinc-900 text-white"
                : "bg-zinc-100 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-900"
            }`}
          >
            {filter.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function PlansTab() {
  const { t } = useLanguage();
  const { plans, actions } = usePlanContext();
  const [planFilter, setPlanFilter] = useState("all");
  const filteredPlans = useMemo(
    () => plans.filter((plan) => matchesPlanFilter(plan, planFilter)),
    [planFilter, plans],
  );

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <PlanFilterBar activeFilter={planFilter} onChange={setPlanFilter} />
      <div className="border-y border-black/[0.1]">
        {filteredPlans.map((plan) => (
          <PlanCard key={plan.id} plan={plan} actions={actions} />
        ))}
      </div>
      {filteredPlans.length === 0 ? (
        <div className="py-20 text-center text-zinc-400">
          <Archive
            size={48}
            className="mx-auto mb-4 opacity-20"
            strokeWidth={1}
          />
          {t("learning.plans.empty")}
        </div>
      ) : null}
    </div>
  );
}
