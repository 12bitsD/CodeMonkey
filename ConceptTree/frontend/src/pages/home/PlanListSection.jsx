import { useNavigate } from "react-router-dom";
import {
  Archive,
  ChevronRight,
  Edit3,
  MoreVertical,
  Pause,
  Play,
} from "lucide-react";
import { useLanguage } from "../../contexts/LanguageContext";
import { getPlanReminder } from "../../utils/planReminders";
import { compactPlanTitle } from "../../utils/planTitle";
import { formatLastStudied } from "../../utils/timeFormatting";
import emptyPathIllustration
  from "../../assets/illustrations/empty-path.jpg";
import {
  formatPlanDate,
  getFrequencyLabel,
  getPlanStatusLabel,
  getReminderLabel,
} from "./homeUtils";

const LIGHT_PILL_CLASS =
  "rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] font-medium text-zinc-500";
const MENU_ITEM_CLASS =
  "flex w-full items-center gap-2 px-4 py-2 text-left text-sm text-zinc-600 " +
  "hover:bg-zinc-50";

function PlanMenu({ plan, menuOpen, onToggleMenu, planActions }) {
  const { t } = useLanguage();
  const isPaused = plan.status === "paused";
  return (
    <div
      className="relative"
      onClick={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        aria-label={t("home.plan.more", { defaultValue: "更多操作" })}
        onClick={() => onToggleMenu(menuOpen ? null : plan.id)}
        className={
          "flex h-8 w-8 items-center justify-center rounded-md text-zinc-500 " +
          "transition-[background-color,color,transform] duration-150 " +
          "hover:bg-black/[0.06] hover:text-zinc-700 active:scale-[0.96]"
        }
      >
        <MoreVertical size={16} />
      </button>
      {menuOpen ? (
        <div className="absolute right-0 top-10 z-20 w-36 rounded-xl border border-zinc-100 bg-white py-1 shadow-xl animate-in fade-in zoom-in-95 duration-100">
          <button
            type="button"
            onClick={() => planActions.openRenameModal(plan)}
            className={MENU_ITEM_CLASS}
          >
            <Edit3 size={14} /> {t("home.plan.rename")}
          </button>
          <button
            type="button"
            onClick={() => planActions.togglePause(plan)}
            className={MENU_ITEM_CLASS}
          >
            {isPaused ? <Play size={14} /> : <Pause size={14} />}
            {t(isPaused ? "home.plan.resume" : "home.plan.pause")}
          </button>
          <button
            type="button"
            onClick={() => planActions.archivePlan(plan.id)}
            className={MENU_ITEM_CLASS}
          >
            <Archive size={14} /> {t("home.plan.archive")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function PlanBadges({ plan, isRecommendedToday, onSetDeadline }) {
  const { language, t } = useLanguage();
  const reminder = getPlanReminder(plan);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={LIGHT_PILL_CLASS}>
        {getPlanStatusLabel(plan, t)}
      </span>
      <span className={LIGHT_PILL_CLASS}>
        {getFrequencyLabel(plan.studyFrequency, plan.studyDaysPerWeek, t)}
      </span>
      {plan.targetEndDate ? (
        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-700">
          {t("home.deadline", {
            date: formatPlanDate(plan.targetEndDate, language),
          })}
        </span>
      ) : (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onSetDeadline(plan);
          }}
          className="rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-700 transition-colors hover:bg-amber-100"
        >
          {t("home.setDeadline")}
        </button>
      )}
      {reminder ? (
        <span className="rounded-full bg-teal-50 px-2.5 py-1 text-[11px] font-medium text-teal-700">
          {getReminderLabel(reminder.level, t)}
        </span>
      ) : null}
      {isRecommendedToday ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-white">
          {t("home.plan.today")}
          <ChevronRight size={12} />
          {t("home.plan.next")}
        </span>
      ) : null}
    </div>
  );
}

function PlanRow({ plan, isRecommendedToday, planActions }) {
  const navigate = useNavigate();
  const { language, t } = useLanguage();
  const percent =
    plan.total > 0 ? Math.round((plan.progress / plan.total) * 100) : 0;
  const lastStudied =
    formatLastStudied(plan.lastAccess, language) || t("home.justNow");

  return (
    <div
      onClick={() => navigate(`/graph/${plan.id}`)}
      className="notion-row group relative cursor-pointer overflow-visible px-3 py-5 sm:px-4"
    >
      <div className="relative z-10 mb-6 flex items-start justify-between">
        <div className="space-y-3">
          <div>
            <h3
              className="mb-1 text-base font-semibold text-zinc-900"
              title={plan.title}
            >
              {compactPlanTitle(plan.title)}
            </h3>
            <p className="text-xs font-medium tracking-wide text-zinc-400">
              {t("home.lastStudied", { value: lastStudied })}
            </p>
          </div>
          <PlanBadges
            plan={plan}
            isRecommendedToday={isRecommendedToday}
            onSetDeadline={planActions.openDeadlineModal}
          />
        </div>
        <PlanMenu
          plan={plan}
          menuOpen={planActions.activeMenuPlanId === plan.id}
          onToggleMenu={planActions.setActiveMenuPlanId}
          planActions={planActions}
        />
      </div>
      <div className="relative z-0">
        <div
          className={
            "mb-2 flex justify-between text-xs font-medium text-zinc-400"
          }
        >
          <span>{t("home.progress")}</span>
          <span className="text-zinc-900">{percent}%</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-zinc-100">
          <div
            className={
              "h-full rounded-full bg-zinc-900 transition-all " +
              "duration-500 ease-out"
            }
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>
    </div>
  );
}

function EmptyPlansState() {
  const { t } = useLanguage();
  return (
    <section className="border-t border-black/[0.1] py-10">
      <div className="flex flex-col items-center text-center">
        <img
          src={emptyPathIllustration}
          alt=""
          className="notion-illustration mb-4 w-full max-w-[260px]"
        />
        <h2 className="text-lg font-semibold text-[#202020]">
          {t("home.plans")}
        </h2>
        <p className="mt-2 max-w-md text-sm leading-6 text-[#6f6e6b]">
          {t("home.subtitle")}
        </p>
      </div>
    </section>
  );
}

export function PlanListSection({
  plans,
  todayPlanId,
  recommendationState,
  planActions,
}) {
  const { t } = useLanguage();
  if (!plans.length) {
    return <EmptyPlansState />;
  }
  const hasRecommendation = Boolean(
    recommendationState.recommendation?.recommended_node_id,
  );
  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="notion-section-label">{t("home.plans")}</h2>
      </div>
      <div className="overflow-visible border-y border-black/[0.1]">
        {plans.map((plan) => (
          <PlanRow
            key={plan.id}
            plan={plan}
            isRecommendedToday={
              hasRecommendation && todayPlanId === plan.id
            }
            planActions={planActions}
          />
        ))}
      </div>
    </section>
  );
}
