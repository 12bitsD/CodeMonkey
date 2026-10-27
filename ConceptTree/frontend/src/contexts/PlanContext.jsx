import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { plansApi, userProfileApi } from "../services/api";
import { createEmptyUserProfile } from "../types";
import { useAuth } from "./AuthContext";
import { useToast } from "./ToastContext";

const PlanContext = createContext(null);
const PLANS_CACHE_KEY = "concept_tree_plans_cache";

export const usePlanContext = () => {
  const context = useContext(PlanContext);
  if (!context) {
    throw new Error("usePlanContext must be used within a PlanProvider");
  }
  return context;
};

const readPlansCache = () => {
  try {
    const raw = window.localStorage.getItem(PLANS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.plans) ? parsed.plans : null;
  } catch {
    return null;
  }
};

const writePlansCache = (plans) => {
  try {
    window.localStorage.setItem(
      PLANS_CACHE_KEY,
      JSON.stringify({ plans: Array.isArray(plans) ? plans : [], updatedAt: Date.now() }),
    );
  } catch {
    // localStorage may be unavailable; keep in-memory state.
  }
};

const mergePlanById = (plans, nextPlan) =>
  plans.map((plan) => (plan.id === nextPlan.id ? { ...plan, ...nextPlan } : plan));

const commitPlans = (updater) => (prev) => {
  const next = typeof updater === "function" ? updater(prev) : updater;
  writePlansCache(next);
  return next;
};

const mutatePlan = async ({ id, optimisticPlan, request, previousPlans, setPlans, onError }) => {
  setPlans(commitPlans((prev) => prev.map((plan) => plan.id === id ? { ...plan, ...optimisticPlan } : plan)));
  try {
    const updated = await request();
    setPlans(commitPlans((prev) => mergePlanById(prev, updated)));
    return updated;
  } catch (error) {
    setPlans(commitPlans(previousPlans));
    onError();
    throw error;
  }
};

export const PlanProvider = ({ children }) => {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const toast = useToast();

  const [userProfile, setUserProfile] = useState(createEmptyUserProfile());
  const [plans, setPlans] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const profileMutationVersionRef = useRef(0);
  const userProfileRef = useRef(userProfile);
  userProfileRef.current = userProfile;
  const plansRef = useRef(plans);
  plansRef.current = plans;

  useEffect(() => {
    const loadPlanData = async () => {
      if (authLoading) return;

      setIsLoading(true);
      try {
        if (isAuthenticated) {
          const [profile, plansList] = await Promise.all([
            userProfileApi.get(),
            plansApi.list(),
          ]);
          if (profile) setUserProfile(profile);
          if (plansList) {
            setPlans(commitPlans(plansList));
            setLoadError(null);
          }
        } else {
          setUserProfile(createEmptyUserProfile());
          setPlans(commitPlans([]));
          setLoadError(null);
        }
      } catch (error) {
        if (error?.status === 401) {
          setUserProfile(createEmptyUserProfile());
          setPlans(commitPlans([]));
          setLoadError(null);
          return;
        }
        const cachedPlans = readPlansCache();
        setLoadError(error);
        if (cachedPlans) {
          setPlans(cachedPlans);
          toast.error("加载学习计划失败，已显示本地缓存");
        } else {
          toast.error("加载学习计划失败，请稍后重试");
        }
      } finally {
        setIsLoading(false);
      }
    };

    loadPlanData();
  }, [authLoading, isAuthenticated, toast]);

  const actions = useMemo(
    () => ({
      setPlans(updater) {
        setPlans(commitPlans(updater));
      },
      async createPlan(input, graphResult, learningPurpose = "apply", metadata = {}) {
        try {
          const newPlan = await plansApi.create({
            title: graphResult.title || graphResult.interpretation || input,
            originalInput: input,
            targetNodeId: graphResult.targetNodeId,
            nodes: graphResult.nodes,
            edges: graphResult.edges,
            learning_purpose: learningPurpose,
            ...metadata,
          });
          setPlans(commitPlans((prev) => [newPlan, ...prev]));
          return newPlan;
        } catch (error) {
          toast.error("创建学习计划失败");
          throw error;
        }
      },
      async updatePlan(id, data) {
        return mutatePlan({
          id,
          optimisticPlan: data,
          request: () => plansApi.update(id, data),
          previousPlans: plansRef.current,
          setPlans,
          onError: () => toast.error("更新学习计划失败"),
        });
      },
      async archivePlan(id, reason = "manual") {
        return mutatePlan({
          id,
          optimisticPlan: { status: "archived", archivedReason: reason },
          request: () => plansApi.archive(id, reason),
          previousPlans: plansRef.current,
          setPlans,
          onError: () => toast.error("归档计划失败"),
        });
      },
      async restorePlan(id) {
        return mutatePlan({
          id,
          optimisticPlan: { status: "active", archivedReason: null },
          request: () => plansApi.restore(id),
          previousPlans: plansRef.current,
          setPlans,
          onError: () => toast.error("恢复计划失败"),
        });
      },
      async pausePlan(id) {
        return mutatePlan({
          id,
          optimisticPlan: { status: "paused" },
          request: () => plansApi.pause(id),
          previousPlans: plansRef.current,
          setPlans,
          onError: () => toast.error("暂停计划失败"),
        });
      },
      async resumePlan(id) {
        return mutatePlan({
          id,
          optimisticPlan: { status: "active" },
          request: () => plansApi.resume(id),
          previousPlans: plansRef.current,
          setPlans,
          onError: () => toast.error("恢复学习节奏失败"),
        });
      },
      async deletePlan(id) {
        const previousPlans = plansRef.current;
        setPlans(commitPlans((prev) => prev.filter((plan) => plan.id !== id)));
        try {
          await plansApi.delete(id);
        } catch (error) {
          setPlans(commitPlans(previousPlans));
          toast.error("删除计划失败");
          throw error;
        }
      },
      updatePlanProgress(planId, progress, total) {
        setPlans(
          commitPlans((prev) =>
            prev.map((plan) => (plan.id === planId ? { ...plan, progress, total } : plan)),
          ),
        );
      },
      updateNodeStatusInPlan() {
        // The plan list does not carry full graph details. Progress is refreshed elsewhere.
      },
      async setUserProfile(newProfile) {
        const version = ++profileMutationVersionRef.current;
        const previousProfile = userProfileRef.current;
        setUserProfile(newProfile);
        try {
          const updated = await userProfileApi.update(newProfile);
          if (version === profileMutationVersionRef.current) {
            setUserProfile(updated);
          }
          return updated;
        } catch (error) {
          if (version === profileMutationVersionRef.current) {
            setUserProfile(previousProfile);
          }
          toast.error("更新用户资料失败");
          throw error;
        }
      },
    }),
    [toast],
  );

  const value = useMemo(
    () => ({
      userProfile,
      plans,
      isLoading,
      loadError,
      actions,
    }),
    [actions, isLoading, loadError, plans, userProfile],
  );

  return <PlanContext.Provider value={value}>{children}</PlanContext.Provider>;
};
