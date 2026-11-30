import { useNavigate } from "react-router-dom";
import { Bell, CalendarDays, Target } from "lucide-react";
import { Button } from "../../components/ui";
import { useLanguage } from "../../contexts/LanguageContext";
import {
  formatPlanDate,
  getFrequencyLabel,
  getPlanStatusLabel,
  getReminderCopy,
  getReminderTone,
} from "./homeUtils";

const DARK_PILL_CLASS =
  "inline-flex h-6 items-center gap-1 rounded-full bg-white/10 px-3";

function RecommendationCard({ recommendation, planId }) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  const isLocal = recommendation.recommendation_source === "local";
  return (
    <div
      className={
        "max-w-5xl rounded-2xl border border-white/10 bg-white/5 p-4"
      }
    >
      <p
        className={
          "mb-2 text-[10px] font-semibold uppercase tracking-[0.22em] " +
          "text-zinc-400"
        }
      >
        {t(
          isLocal ? "home.recommendation.local" : "home.recommendation.ai",
        )}
      </p>
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold leading-6 text-white">
            {t("home.recommendation.heading")}
          </p>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-zinc-300">
            {recommendation.reason || t("home.recommendation.fallback")}
          </p>
          {isLocal ? (
            <p className="mt-1 text-xs leading-5 text-zinc-500">
              {t("home.recommendation.localHelp")}
            </p>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() =>
            navigate(
              `/graph/${planId}?node=${recommendation.recommended_node_id}`,
            )
          }
          className={
            "inline-flex h-11 w-full shrink-0 items-center justify-center " +
            "rounded-full bg-white px-5 text-sm font-semibold leading-none " +
            "text-zinc-900 transition-[background-color,transform] " +
            "duration-150 hover:bg-zinc-100 active:scale-[0.97] md:w-auto"
          }
        >
          {t("home.goLearn")}
        </button>
      </div>
    </div>
  );
}

function RecommendationSlot({ recommendation, isLoading, planId }) {
  const { t } = useLanguage();
  if (recommendation?.recommended_node_id) {
    return (
      <RecommendationCard recommendation={recommendation} planId={planId} />
    );
  }
  if (isLoading) {
    return (
      <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-zinc-300">
        {t("home.recommendation.loading")}
      </div>
    );
  }
  return null;
}

function PlanMetaPills({ plan, reminder, onSetDeadline }) {
  const { language, t } = useLanguage();
  return (
    <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium text-zinc-300">
      <span
        className={`inline-flex h-6 items-center rounded-full border px-3 ${getReminderTone(
          reminder.level,
        )}`}
      >
        {getPlanStatusLabel(plan, t)}
      </span>
      <span className={DARK_PILL_CLASS}>
        <CalendarDays size={12} />
        {getFrequencyLabel(plan.studyFrequency, plan.studyDaysPerWeek, t)}
      </span>
      {plan.reminderEnabled ? (
        <span className={DARK_PILL_CLASS}>
          <Bell size={12} />
          {plan.reminderTime || t("home.reminderOn")}
        </span>
      ) : null}
      {plan.targetEndDate ? (
        <span className={DARK_PILL_CLASS}>
          <Target size={12} />
          {t("home.deadline", {
            date: formatPlanDate(plan.targetEndDate, language),
          })}
        </span>
      ) : (
        <button
          type="button"
          onClick={() => onSetDeadline(plan)}
          className={`${DARK_PILL_CLASS} transition-colors hover:bg-white/15 hover:text-white`}
        >
          <Target size={12} />
          {t("home.setDeadline")}
        </button>
      )}
    </div>
  );
}

function TodayPlanProgress({ plan, reminder }) {
  const navigate = useNavigate();
  const { t } = useLanguage();
  return (
    <div className="space-y-3 text-sm text-zinc-300 md:text-right">
      <p>
        {t("home.currentProgress")}{" "}
        <span className="font-semibold text-white">
          {plan.progress}/{plan.total || 0}
        </span>
      </p>
      <p>
        {reminder.lastStudyDaysAgo === null
          ? t("home.neverStarted")
          : t("home.daysSince", { count: reminder.lastStudyDaysAgo })}
      </p>
      <Button
        variant="secondary"
        onClick={() => navigate(`/graph/${plan.id}`)}
        size="sm"
      >
        {t("home.continue")}
      </Button>
    </div>
  );
}

export function TodayPlanBanner({
  plan,
  reminder,
  recommendationState,
  onSetDeadline,
}) {
  const { t } = useLanguage();
  if (!plan || !reminder) {
    return null;
  }
  const copy = getReminderCopy(reminder, plan, t);
  return (
    <section className="relative mb-14 overflow-hidden rounded-xl border border-black/10 bg-[#202020] p-6 text-white shadow-[0_1px_2px_rgba(0,0,0,0.12)] sm:p-8">
      <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0 flex-1 space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-zinc-400">
            {t("home.today")}
          </p>
          <h2 className="max-w-3xl text-2xl font-semibold leading-snug text-white md:text-[26px]">
            {copy?.headline}
          </h2>
          <p className="max-w-2xl text-sm leading-6 text-zinc-300">
            {copy?.detail}
          </p>
          <PlanMetaPills
            plan={plan}
            reminder={reminder}
            onSetDeadline={onSetDeadline}
          />
          <RecommendationSlot
            recommendation={recommendationState.recommendation}
            isLoading={recommendationState.isLoading}
            planId={plan.id}
          />
        </div>
        <TodayPlanProgress plan={plan} reminder={reminder} />
      </div>
    </section>
  );
}
