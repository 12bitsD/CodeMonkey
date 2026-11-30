import { useEffect, useState } from "react";
import { useGraphContext } from "../../contexts/GraphContext";
import { useLanguage } from "../../contexts/LanguageContext";
import { useNoteContext } from "../../contexts/NoteContext";
import { useToast } from "../../contexts/ToastContext";
import { aiApi } from "../../services/api";
import { saveExplainNoteToNotes } from "../../utils/noteCapture";
import { getPreloadedExplainStates } from "./graphUtils";

function settleLoadingExplainStates(prev) {
  const next = {};
  for (const [key, state] of Object.entries(prev)) {
    if (state?.loading && !state?.content) {
      continue;
    }
    next[key] = state?.loading ? { ...state, loading: false } : state;
  }
  return next;
}

function withCachedTopic(nodes, nodeId, topicIndex, text) {
  return nodes.map((node) =>
    node.id === nodeId
      ? {
          ...node,
          contentCache: { ...(node.contentCache || {}), [topicIndex]: text },
        }
      : node,
  );
}

export function useTopicExplain({
  planId,
  planTitle,
  plan,
  nodes,
  setNodes,
  selectedNode,
  selectedNodeId,
  nodeNotes,
  registryRef,
}) {
  const { language, t } = useLanguage();
  const { actions: graphActions } = useGraphContext();
  const { actions: noteActions } = useNoteContext();
  const toast = useToast();
  const [states, setStates] = useState({});
  const [savingNotes, setSavingNotes] = useState({});
  const [savedNotes, setSavedNotes] = useState({});

  useEffect(() => {
    if (nodes.length) {
      const preloaded = getPreloadedExplainStates(nodes);
      setStates((prev) => ({ ...preloaded, ...prev }));
    }
  }, [nodes]);

  useEffect(() => {
    registryRef.current.abortMatching(
      (key) => key.startsWith("chat:") || key.startsWith("explain:"),
    );
    setStates(settleLoadingExplainStates);
    setSavingNotes({});
    setSavedNotes({});
  }, [selectedNodeId, registryRef]);

  const cacheTopicText = (nodeId, topicIndex, text) => {
    setNodes((prev) => withCachedTopic(prev, nodeId, topicIndex, text));
    graphActions.updateGraphNodes(planId, (prev) =>
      withCachedTopic(prev, nodeId, topicIndex, text),
    );
  };

  const streamTopic = async (topicText, topicIndex, key, requestKey) => {
    const registry = registryRef.current;
    const request = registry.begin(requestKey, { dedupe: true });
    if (request.deduped) {
      return;
    }
    const nodeId = selectedNode.id;
    setStates((prev) => ({
      ...prev,
      [key]: { loading: true, content: "", expanded: true },
    }));
    let accumulated = "";
    try {
      await aiApi.explainTopic(
        nodeId,
        topicIndex,
        topicText,
        {
          nodeName: selectedNode.name,
          why: selectedNode.why,
          planTitle: planTitle || plan?.title,
        },
        (chunk) => {
          if (!registry.isCurrent(requestKey, request.requestId)) {
            return;
          }
          accumulated += chunk;
          setStates((prev) => ({
            ...prev,
            [key]: { loading: false, content: accumulated, expanded: true },
          }));
        },
        { signal: request.signal, language },
      );
      if (
        request.signal.aborted ||
        !registry.isCurrent(requestKey, request.requestId)
      ) {
        return;
      }
      setStates((prev) => ({
        ...prev,
        [key]: {
          loading: false,
          content: prev[key]?.content || t("graph.emptyContent"),
          expanded: true,
        },
      }));
      if (accumulated) {
        cacheTopicText(nodeId, topicIndex, accumulated);
      }
    } catch (err) {
      if (
        err?.name !== "AbortError" &&
        registry.isCurrent(requestKey, request.requestId)
      ) {
        console.error("[explainTopic] error:", err);
        setStates((prev) => ({
          ...prev,
          [key]: {
            loading: false,
            content: t("graph.explainFailed"),
            expanded: true,
          },
        }));
      }
    } finally {
      registry.finish(requestKey, request.requestId);
    }
  };

  const explainTopic = async (topicText, topicIndex) => {
    if (!selectedNode) {
      return;
    }
    const key = `${selectedNode.id}_${topicIndex}_${language}`;
    const current = states[key];
    if (current?.loading) {
      return;
    }
    if (current?.content) {
      setStates((prev) => ({
        ...prev,
        [key]: { ...prev[key], expanded: !prev[key].expanded },
      }));
      return;
    }
    const requestKey =
      `explain:${planId}:${selectedNode.id}:${topicIndex}:${language}`;
    await streamTopic(topicText, topicIndex, key, requestKey);
  };

  const saveExplainNote = async (topicText, topicIndex) => {
    if (!selectedNode) {
      return;
    }
    const key = `${selectedNode.id}_${topicIndex}_${language}`;
    if (savingNotes[key]) {
      return;
    }
    setSavingNotes((prev) => ({ ...prev, [key]: true }));
    try {
      const result = await saveExplainNoteToNotes({
        topicText,
        explainContent: states[key]?.content || "",
        nodeName: selectedNode.name,
        existingNotes: nodeNotes,
        planId,
        nodeId: selectedNode.id,
        selectedNodeId,
        noteActions,
        toast,
      });
      if (result.saved) {
        setSavedNotes((prev) => ({ ...prev, [key]: true }));
      }
    } finally {
      setSavingNotes((prev) => ({ ...prev, [key]: false }));
    }
  };

  return {
    states,
    savingNotes,
    savedNotes,
    explainTopic,
    saveExplainNote,
  };
}
