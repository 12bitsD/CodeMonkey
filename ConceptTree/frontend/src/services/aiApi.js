import {
  iterateSseEvents,
  optionalLanguagePayload,
  postSseRequest,
} from "./sseClient";
import { fetchApi, mapUserProfileToBackground } from "./apiCore";

// ─── AI API (Real Backend) ───

const createV2EventHandlers = ({
  onSkeleton,
  onNodeReady,
  onIntegrationDone,
  onError,
}) => ({
  skeleton: (data) => onSkeleton?.(data),
  node_ready: (data) => onNodeReady?.(data),
  integration_done: (data) => onIntegrationDone?.(data),
  node_error: (data) => console.warn("[generateV2] node_error:", data),
  error: (data) => {
    onError?.(data);
    throw new Error(data?.message || "Graph generation failed");
  },
});

const consumeTextChunks = async (res, { onChunk, onEvent, fallbackError }) => {
  let fullText = "";
  for await (const event of iterateSseEvents(res)) {
    if (event.type === "error") {
      throw new Error(event.error?.message || fallbackError);
    }
    if (event.type === "chunk") {
      fullText += event.text;
      onChunk?.(event.text);
      continue;
    }
    onEvent?.(event);
  }
  return fullText;
};

const emptyGraphV2State = () => ({
  nodes: [],
  edges: [],
  targetNodeId: null,
  received: 0,
});

const applyGraphV2Event = (state, event) => {
  if (event.type === "skeleton") {
    const existing = new Map(state.nodes.map((node) => [node.id, node]));
    const nodes = (event.data.nodes || []).map((node) => ({
      why: "",
      what: [],
      mastery: [],
      prompt: "",
      resources: [],
      ...existing.get(node.id),
      ...node,
    }));
    return {
      nodes,
      edges: event.data.edges || [],
      targetNodeId: event.data.targetNodeId || null,
      received: nodes.filter((node) => node._ready).length,
    };
  }
  if (event.type === "node_error" && !event.data?.node_id) {
    return state;
  }
  if (event.type === "node_ready" || event.type === "node_error") {
    const nodeId = event.data.node_id;
    const index = state.nodes.findIndex((node) => node.id === nodeId);
    const nodes = [...state.nodes];
    const previous = index >= 0 ? nodes[index] : { id: nodeId, name: nodeId };
    const wasReady = Boolean(previous._ready);
    const updated = event.type === "node_ready"
      ? {
          ...previous,
          ...event.data,
          id: nodeId,
          _ready: true,
          generationError: null,
        }
      : { ...previous, generationError: event.data.message };
    if (index >= 0) {
      nodes[index] = updated;
    } else {
      nodes.push(updated);
    }
    return {
      ...state,
      nodes,
      received:
        state.received +
        (!wasReady && event.type === "node_ready" ? 1 : 0),
    };
  }
  if (event.type === "integration_done") {
    const revisions = new Map(
      (event.data.revised_nodes || []).map((node) => [
        node.node_id,
        node.what,
      ]),
    );
    return {
      ...state,
      nodes: state.nodes.map((node) =>
        revisions.has(node.id)
          ? { ...node, what: revisions.get(node.id) }
          : node,
      ),
    };
  }
  return state;
};

const publicGraphNodes = (nodes) =>
  nodes.map((node) => {
    const result = { ...node };
    delete result._ready;
    return result;
  });

export const aiApi = {
  parseGoal: async (input, userProfile = null, language = null) => {
    const body = { input, ...optionalLanguagePayload(language) };
    const userBackground = mapUserProfileToBackground(userProfile);
    if (userBackground) {
      body.userBackground = userBackground;
    }
    return await fetchApi("/ai/parse-goal", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  generateV2: async (
    input,
    interpretation,
    learningPurpose,
    userProfile,
    callbacks = {},
    language = null,
    recovery = {},
  ) => {
    const body = {
      input,
      interpretation,
      learning_purpose: learningPurpose,
      ...optionalLanguagePayload(language),
    };
    const userBackground = mapUserProfileToBackground(userProfile);
    if (userBackground) {
      body.userBackground = userBackground;
    }
    const headers = {};
    if (recovery.operationId) {
      headers["X-Run-ID"] = recovery.operationId;
    }
    if (recovery.lastEventId != null) {
      headers["Last-Event-ID"] = String(recovery.lastEventId);
    }
    const res = await postSseRequest("/ai/generate-graph-v2", body, {
      errorMessage: "Failed to generate graph (v2)",
      headers,
      allowStatuses: [409],
    });
    if (res.status === 409 && recovery.lastEventId > 0) {
      return aiApi.generateV2(
        input,
        interpretation,
        learningPurpose,
        userProfile,
        callbacks,
        language,
        { operationId: recovery.operationId },
      );
    }

    let graphState = recovery.graphState || emptyGraphV2State();
    let lastEventId = recovery.lastEventId || 0;
    const handlers = createV2EventHandlers(callbacks);
    for await (const event of iterateSseEvents(res)) {
      if (event.seq != null && event.seq <= lastEventId) {
        continue;
      }
      if (event.seq != null) {
        lastEventId = Math.max(lastEventId, event.seq);
      }
      graphState = applyGraphV2Event(graphState, event);
      callbacks.onEvent?.(event, graphState, lastEventId);
      if (event.type === "done") {
        return {
          runId:
            res.headers.get("X-Run-ID") || recovery.operationId || null,
          nodes: publicGraphNodes(graphState.nodes),
          edges: graphState.edges,
          targetNodeId: graphState.targetNodeId,
          lastEventId,
        };
      }
      handlers[event.type]?.(event.data);
    }
    throw new Error("Graph generation ended without a done event");
  },

  clarifyGoal: async (
    originalGoal,
    newGoal,
    planId = null,
    language = null,
  ) => {
    return await fetchApi("/ai/clarify-goal", {
      method: "POST",
      body: JSON.stringify({
        originalGoal,
        newGoal,
        ...optionalLanguagePayload(language),
        ...(planId ? { planId } : {}),
      }),
    });
  },

  recommendNext: async (planId, options = {}) => {
    return await fetchApi("/ai/recommend-next", {
      method: "POST",
      body: JSON.stringify({
        planId,
        ...optionalLanguagePayload(options.language),
      }),
      signal: options.signal,
    });
  },

  explainTopic: async (
    nodeId,
    topicIndex,
    topicText,
    nodeContext,
    onChunk,
    options = {},
  ) => {
    const res = await postSseRequest(
      "/ai/explain-topic",
      {
        nodeId,
        topicIndex,
        topicText,
        nodeContext,
        ...optionalLanguagePayload(options.language),
      },
      { signal: options.signal, errorMessage: "explain-topic failed" },
    );
    return consumeTextChunks(res, {
      onChunk,
      fallbackError: "explain-topic error",
    });
  },

  chatStream: async (messages, nodeContext, onChunkOrOptions) => {
    const options =
      typeof onChunkOrOptions === "function"
        ? { onChunk: onChunkOrOptions }
        : onChunkOrOptions || {};
    const {
      enableWebSearch = false,
      onChunk,
      onSources,
      onSearchStatus,
      signal,
      language = null,
    } = options;
    const res = await postSseRequest(
      "/ai/chat",
      {
        messages,
        nodeContext,
        enableWebSearch,
        ...optionalLanguagePayload(language),
      },
      { signal, errorMessage: "chat failed" },
    );
    return consumeTextChunks(res, {
      onChunk,
      fallbackError: "chat error",
      onEvent: (event) => {
        if (event.type === "sources") {
          onSources?.(event.sources || []);
        }
        if (event.type === "search_status") {
          onSearchStatus?.(event.status || null);
        }
      },
    });
  },
};

