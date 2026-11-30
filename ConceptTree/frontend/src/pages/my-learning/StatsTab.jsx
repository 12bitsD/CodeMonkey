import { useEffect, useState } from "react";
import { ChartBar, StatCard } from "../../components/common";
import { useLanguage } from "../../contexts/LanguageContext";
import { usePlanContext } from "../../contexts/PlanContext";
import { statsApi } from "../../services/api";
import { countPlansByStatus, getDistributionColor } from "./learningUtils";

function useLearningStats() {
  const [overview, setOverview] = useState(null);
  const [distribution, setDistribution] = useState([]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      statsApi.getOverview().catch(() => null),
      statsApi.getDistribution().catch(() => []),
    ]).then(([stats, dist]) => {
      if (cancelled) {
        return;
      }
      if (stats) {
        setOverview(stats);
      }
      setDistribution(Array.isArray(dist) ? dist : dist.distribution || []);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return { overview, distribution };
}

export default function StatsTab() {
  const { t } = useLanguage();
  const { plans } = usePlanContext();
  const { overview, distribution } = useLearningStats();
  const counts = countPlansByStatus(plans);
  const summary = overview?.summary;

  return (
    <div className="space-y-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <section>
        <h2
          className={
            "mb-6 text-sm font-bold uppercase tracking-widest text-zinc-400"
          }
        >
          {t("learning.stats.overview")}
        </h2>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <StatCard
            label={t("learning.stats.completed")}
            value={summary?.completedPlans ?? counts.completed}
          />
          <StatCard
            label={t("learning.stats.active")}
            value={summary?.activePlans ?? counts.active}
          />
          <StatCard
            label={t("learning.stats.paused")}
            value={counts.paused}
          />
          <StatCard
            label={t("learning.stats.archived")}
            value={counts.archived}
          />
        </div>
      </section>
      <section>
        <h2
          className={
            "mb-6 text-sm font-bold uppercase tracking-widest text-zinc-400"
          }
        >
          {t("learning.stats.distribution")}
        </h2>
        <div
          className={
            "space-y-6 rounded-2xl border border-zinc-100 bg-zinc-50 p-8"
          }
        >
          {distribution.length > 0 ? (
            distribution.map((item, index) => (
              <ChartBar
                key={item.domain || index}
                label={item.domain || t("learning.stats.uncategorized")}
                value={item.percentage || 0}
                color={getDistributionColor(item.domain)}
                count={item.count || 0}
              />
            ))
          ) : (
            <div className="py-8 text-center text-sm text-zinc-400">
              {t("learning.stats.empty")}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
