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
    const res = await postSseRequest("/ai/generate-graph-v2", body, {
      errorMessage: "Failed to generate graph (v2)",
    });
    const handlers = createV2EventHandlers(callbacks);
    for await (const event of iterateSseEvents(res)) {
      if (event.type === "done") {
        return;
      }
      handlers[event.type]?.(event.data);
    }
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

