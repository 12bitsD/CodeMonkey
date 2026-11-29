import { useMemo } from "react";
import WorkspaceShell from "../components/common/WorkspaceShell";
import { usePlanContext } from "../contexts/PlanContext";
import { getPlanReminder, getTopPlanReminder } from "../utils/planReminders";
import { HomeHero } from "./home/HomeHero";
import { HomeModals } from "./home/HomeModals";
import { PlanListSection } from "./home/PlanListSection";
import { TodayPlanBanner } from "./home/TodayPlanBanner";
import { useGoalGenerator } from "./home/useGoalGenerator";
import { usePlanActions } from "./home/usePlanActions";
import { useTodayRecommendation } from "./home/useTodayRecommendation";

function selectTodayPlan(currentPlans) {
  const topReminder = getTopPlanReminder(currentPlans);
  const plan = topReminder?.plan || currentPlans[0] || null;
  const reminder =
    topReminder?.reminder || (plan ? getPlanReminder(plan) : null);
  return { plan, reminder };
}

export default function HomePage() {
  const { plans } = usePlanContext();
  const generator = useGoalGenerator();
  const planActions = usePlanActions();
  const currentPlans = useMemo(
    () =>
      plans.filter(
        (plan) => plan.status === "active" || plan.status === "paused",
      ),
    [plans],
  );
  const { plan: todayPlan, reminder: todayReminder } = useMemo(
    () => selectTodayPlan(currentPlans),
    [currentPlans],
  );
  const recommendationState = useTodayRecommendation(todayPlan);

  return (
    <WorkspaceShell active="home">
      <div
        className="notion-page"
        onClick={() => planActions.setActiveMenuPlanId(null)}
      >
        <HomeHero generator={generator} />
        <TodayPlanBanner
          plan={todayPlan}
          reminder={todayReminder}
          recommendationState={recommendationState}
          onSetDeadline={planActions.openDeadlineModal}
        />
        <PlanListSection
          plans={currentPlans}
          todayPlanId={todayPlan?.id}
          recommendationState={recommendationState}
          planActions={planActions}
        />
        <HomeModals generator={generator} planActions={planActions} />
      </div>
    </WorkspaceShell>
  );
}
