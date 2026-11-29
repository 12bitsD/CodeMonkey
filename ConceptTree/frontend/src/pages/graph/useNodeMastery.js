import { useEffect, useMemo, useState } from "react";
import { useLanguage } from "../../contexts/LanguageContext";
import { useToast } from "../../contexts/ToastContext";
import { readLocalCache, writeLocalCache } from "../../services/localCache";
import {
  buildMasteryCheckKey,
  generateMasteryQuiz,
} from "../../utils/masteryQuiz";

export function useNodeMastery({ planId, selectedNode }) {
  const { language, t } = useLanguage();
  const toast = useToast();
  const storageKey = planId
    ? `concept_tree_mastery_progress:${planId}`
    : null;
  const [progress, setProgress] = useState({});
  const [quiz, setQuiz] = useState(null);

  useEffect(() => {
    setProgress(storageKey ? readLocalCache(storageKey, {}) : {});
  }, [storageKey]);

  const passedKeys = useMemo(() => {
    if (!selectedNode?.mastery?.length) {
      return new Set();
    }
    return new Set(
      selectedNode.mastery
        .map((item, index) =>
          buildMasteryCheckKey(selectedNode.id, index, item),
        )
        .filter((key) => progress[key]?.passed),
    );
  }, [progress, selectedNode]);

  const getItemKey = (item, index, node = selectedNode) =>
    node ? buildMasteryCheckKey(node.id, index, item) : String(index);

  const startQuiz = (standard, index) => {
    if (!selectedNode) {
      return;
    }
    setQuiz({
      key: getItemKey(standard, index, selectedNode),
      nodeId: selectedNode.id,
      nodeName: selectedNode.name,
      index,
      standard,
      questions: generateMasteryQuiz({
        nodeName: selectedNode.name,
        standard,
        language,
      }),
    });
  };

  const handlePassed = ({ key, score, total }) => {
    const next = {
      ...progress,
      [key]: {
        passed: true,
        score,
        total,
        passedAt: new Date().toISOString(),
      },
    };
    setProgress(next);
    if (storageKey) {
      writeLocalCache(storageKey, next);
    }
    toast.success(t("graph.toast.quizPassed"));
  };

  return {
    quiz,
    setQuiz,
    passedKeys,
    getItemKey,
    startQuiz,
    handlePassed,
  };
}
