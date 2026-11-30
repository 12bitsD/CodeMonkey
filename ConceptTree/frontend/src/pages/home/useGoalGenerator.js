import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { usePlanContext } from "../../contexts/PlanContext";
import { useToast } from "../../contexts/ToastContext";
import { aiApi } from "../../services/api";
import { calculateLayout } from "../../utils/layoutEngine";

const ANALYSIS_STEP_INTERVAL_MS = 900;

function buildGraphResult(result, title, interpretation) {
  const nodes = result.nodes || [];
  const edges = result.edges || [];
  const positions = calculateLayout(nodes, edges, result.targetNodeId);
  return {
    title,
    interpretation,
    targetNodeId: result.targetNodeId,
    edges,
    nodes: nodes.map((node) => ({
      ...node,
      status: "unlearned",
      x: positions[node.id]?.x ?? node.x ?? 0,
      y: positions[node.id]?.y ?? node.y ?? 0,
      isTarget: node.id === result.targetNodeId,
    })),
  };
}

export function useGoalGenerator() {
  const navigate = useNavigate();
  const { language, t } = useLanguage();
  const { userProfile, actions } = usePlanContext();
  const { isAuthenticated, logout } = useAuth();
  const toast = useToast();
  const [inputText, setInputText] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisStep, setAnalysisStep] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [streamProgress, setStreamProgress] = useState(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [parsedGoal, setParsedGoal] = useState(null);
  const [learningPurpose, setLearningPurpose] = useState("apply");
  const generationOperationRef = useRef(null);
  const generationRecoveryRef = useRef({ lastEventId: 0, graphState: null });

  const resetGeneration = () => {
    generationOperationRef.current = null;
    generationRecoveryRef.current = { lastEventId: 0, graphState: null };
  };

  const setGoalInput = (value) => {
    setInputText(value);
    resetGeneration();
  };

  const changeLearningPurpose = (value) => {
    if (value !== learningPurpose) {
      resetGeneration();
    }
    setLearningPurpose(value);
  };

  const redirectToLogin = async (message) => {
    if (message) {
      toast.error(message);
    }
    if (isAuthenticated) {
      await logout();
    }
    navigate(`/auth?redirect=${encodeURIComponent("/")}`);
  };

  const startAnalysis = async () => {
    if (!inputText.trim()) {
      return;
    }
    if (!isAuthenticated) {
      toast.info(t("toast.signInForAi"));
      navigate("/auth?redirect=%2F");
      return;
    }
    setIsAnalyzing(true);
    setAnalysisStep(0);
    let step = 0;
    const interval = setInterval(() => {
      step += 1;
      setAnalysisStep(step);
    }, ANALYSIS_STEP_INTERVAL_MS);

    try {
      const result = await aiApi.parseGoal(inputText, userProfile, language);
      setParsedGoal(result);
      setShowConfirmModal(true);
    } catch (error) {
      if (error?.status === 401) {
        await redirectToLogin(t("toast.sessionExpired"));
      } else {
        toast.error(t("toast.parseFailed"));
      }
    } finally {
      clearInterval(interval);
      setIsAnalyzing(false);
    }
  };

  const confirmGeneration = async () => {
    const interpretation = parsedGoal?.interpretation?.trim() || inputText;
    setShowConfirmModal(false);
    setIsGenerating(true);
    setStreamProgress(null);

    try {
      if (!generationOperationRef.current) {
        generationOperationRef.current = crypto.randomUUID();
      }
      const operationId = generationOperationRef.current;
      const result = await aiApi.generateV2(
        inputText,
        interpretation,
        learningPurpose,
        userProfile,
        {
          onEvent: (_event, graphState, lastEventId) => {
            generationRecoveryRef.current = { lastEventId, graphState };
            setStreamProgress({
              received: graphState.received,
              total: graphState.nodes.length,
            });
          },
        },
        language,
        { operationId, ...generationRecoveryRef.current },
      );
      const title = parsedGoal?.title?.trim() || interpretation;
      const graphResult = buildGraphResult(result, title, interpretation);
      const newPlan = await actions.createPlan(
        inputText,
        graphResult,
        learningPurpose,
        { idempotencyKey: operationId },
      );
      resetGeneration();
      navigate(`/graph/${newPlan.id}`);
      setInputText("");
    } catch (error) {
      if (error?.status === 401) {
        await redirectToLogin(t("toast.sessionExpired"));
      } else {
        toast.error(t("toast.graphFailed"));
      }
    } finally {
      setIsGenerating(false);
      setStreamProgress(null);
    }
  };

  return {
    inputText,
    setInputText: setGoalInput,
    isAnalyzing,
    analysisStep,
    isGenerating,
    streamProgress,
    showConfirmModal,
    setShowConfirmModal,
    parsedGoal,
    learningPurpose,
    setLearningPurpose: changeLearningPurpose,
    startAnalysis,
    confirmGeneration,
  };
}
