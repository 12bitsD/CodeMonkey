import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { aiApi } from "../../services/api";
import {
  buildRecommendationCacheKey,
  readTodayRecommendationCache,
  writeTodayRecommendationCache,
} from "./homeUtils";

const RECOMMENDATION_TIMEOUT_MS = 15000;

const shouldFetchRemotely = ({ isAuthenticated, planId, status }) =>
  Boolean(isAuthenticated && planId && status === "active");

export function useTodayRecommendation(todayPlan) {
  const { isAuthenticated } = useAuth();
  const { language } = useLanguage();
  const [recommendation, setRecommendation] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const planId = todayPlan?.id || null;
  const status = todayPlan?.status || null;
  const cacheKey = useMemo(
    () => buildRecommendationCacheKey(todayPlan, language),
    [language, todayPlan],
  );

  useEffect(() => {
    if (!shouldFetchRemotely({ isAuthenticated, planId, status })) {
      setRecommendation(null);
      return undefined;
    }
    const cached = readTodayRecommendationCache(cacheKey);
    if (cached) {
      setRecommendation(cached);
      return undefined;
    }

    let cancelled = false;
    const controller = new AbortController();
    const timeoutId = setTimeout(
      () => controller.abort(),
      RECOMMENDATION_TIMEOUT_MS,
    );
    setIsLoading(true);

    const load = async () => {
      try {
        const result = await aiApi.recommendNext(planId, {
          signal: controller.signal,
          language,
        });
        if (cancelled) {
          return;
        }
        setRecommendation(result || null);
        if (result?.recommended_node_id) {
          writeTodayRecommendationCache(cacheKey, result);
        }
      } catch (error) {
        if (!cancelled && error?.name !== "AbortError") {
          setRecommendation(null);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    load().finally(() => clearTimeout(timeoutId));
    return () => {
      cancelled = true;
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, [isAuthenticated, language, planId, status, cacheKey]);

  return { recommendation, isLoading };
}
