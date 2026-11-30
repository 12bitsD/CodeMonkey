import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { plansApi, userProfileApi } from "../services/api";
import { readLocalCache, writeLocalCache } from "../services/localCache";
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
  const parsed = readLocalCache(PLANS_CACHE_KEY, null);
  return Array.isArray(parsed?.plans) ? parsed.plans : null;
};

const writePlansCache = (plans) =>
  writeLocalCache(PLANS_CACHE_KEY, {
    plans: Array.isArray(plans) ? plans : [],
    updatedAt: Date.now(),
  });

const mergePlanById = (plans, nextPlan) =>
  plans.map((plan) =>
    plan.id === nextPlan.id ? { ...plan, ...nextPlan } : plan,
  );

const commitPlans = (updater) => (prev) => {
  const next = typeof updater === "function" ? updater(prev) : updater;
  writePlansCache(next);
  return next;
};

const createPlanActions = (setPlans, setUserProfile, toast, profileRevisionRef) => {
  const runPlanAction = async (request, errorMessage, applyLocal) => {
    try {
      const result = await request();
      if (applyLocal) {
        setPlans(commitPlans((prev) => applyLocal(prev, result)));
      }
      return result;
    } catch (error) {
      toast.error(errorMessage);
      throw error;
    }
  };

  const transitionPlan = (request, errorMessage) =>
    runPlanAction(request, errorMessage, mergePlanById);

  return {
    setPlans(updater) {
      setPlans(commitPlans(updater));
    },
    createPlan: (
      input,
      graphResult,
      learningPurpose = "apply",
      metadata = {},
    ) => {
      const { idempotencyKey, ...planMetadata } = metadata;
      return runPlanAction(
        () =>
          plansApi.create({
            title: graphResult.title || graphResult.interpretation || input,
            originalInput: input,
            targetNodeId: graphResult.targetNodeId,
            nodes: graphResult.nodes,
            edges: graphResult.edges,
            learning_purpose: learningPurpose,
            ...planMetadata,
          }, { idempotencyKey }),
        "创建学习计划失败",
        (prev, newPlan) => [newPlan, ...prev],
      );
    },
    updatePlan: (id, data) =>
      transitionPlan(() => plansApi.update(id, data), "更新学习计划失败"),
    archivePlan: (id, reason = "manual") =>
      transitionPlan(() => plansApi.archive(id, reason), "归档计划失败"),
    restorePlan: (id) =>
      transitionPlan(() => plansApi.restore(id), "恢复计划失败"),
    pausePlan: (id) =>
      transitionPlan(() => plansApi.pause(id), "暂停计划失败"),
    resumePlan: (id) =>
      transitionPlan(() => plansApi.resume(id), "恢复学习节奏失败"),
    deletePlan: (id) =>
      runPlanAction(
        () => plansApi.delete(id),
        "删除计划失败",
        (prev) => prev.filter((plan) => plan.id !== id),
      ),
    updatePlanProgress(planId, progress, total) {
      setPlans(
        commitPlans((prev) =>
          prev.map((plan) =>
            plan.id === planId ? { ...plan, progress, total } : plan,
          ),
        ),
      );
    },
    updateNodeStatusInPlan() {
      // Plan summaries refresh progress via updatePlanProgress elsewhere.
    },
    async setUserProfile(newProfile) {
      setUserProfile(newProfile);
      const revision = ++profileRevisionRef.current;
      try {
        const updated = await userProfileApi.update(newProfile);
        if (profileRevisionRef.current === revision) {
          setUserProfile(updated);
        }
        return updated;
      } catch (error) {
        toast.error("更新用户资料失败");
        throw error;
      }
    },
  };
};

export const PlanProvider = ({ children }) => {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const toast = useToast();

  const [userProfile, setUserProfile] = useState(createEmptyUserProfile());
  const [plans, setPlans] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const profileRevisionRef = useRef(0);

  useEffect(() => {
    const loadPlanData = async () => {
      if (authLoading) {
        return;
      }
      setIsLoading(true);
      try {
        if (isAuthenticated) {
          const [profile, plansList] = await Promise.all([
            userProfileApi.get(),
            plansApi.list(),
          ]);
          if (profile) {
            setUserProfile(profile);
          }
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
    () => createPlanActions(setPlans, setUserProfile, toast, profileRevisionRef),
    [toast],
  );
  const value = useMemo(
    () => ({ userProfile, plans, isLoading, loadError, actions }),
    [actions, isLoading, loadError, plans, userProfile],
  );

  return (
    <PlanContext.Provider value={value}>{children}</PlanContext.Provider>
  );
};
