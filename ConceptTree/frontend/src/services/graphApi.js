import { buildApiUrl } from "../config/api";
import {
  buildAuthHeaders,
  iterateSseEvents,
  optionalLanguagePayload,
} from "./sseClient";
import {
  buildIdempotencyKey,
  fetchApi,
  mapEdgesFromBackend,
  mapUserProfileToBackground,
} from "./apiCore";

const GRAPH_GENERATION_TIMEOUT_MS = 120000;
const GRAPH_TIMEOUT_MESSAGE =
  "生成图谱超时，请稍后重试或换一个更具体的学习目标";

// ─── 图谱 API (Real Backend) ───

const resolveGenerateArgs = (input, profileOrInterpretation, userProfile) => {
  if (profileOrInterpretation && typeof profileOrInterpretation === "object") {
    return { interpretation: input, profile: profileOrInterpretation };
  }
  return {
    interpretation: profileOrInterpretation || input,
    profile: userProfile,
  };
};

const applyGraphStreamEvent = (event, state, onProgress) => {
  if (event.type === "error") {
    throw new Error(event.error?.message || "Generation failed");
  }
  if (event.type === "meta") {
    state.meta = event;
    onProgress?.({ type: "meta", ...event });
  }
  if (event.type === "node") {
    state.nodes.push(event.node);
    onProgress?.({
      type: "node",
      node: event.node,
      received: state.nodes.length,
      total: state.meta?.totalNodes,
    });
  }
  if (event.type === "edges") {
    state.edges = event.edges;
  }
  return event.type === "done";
};

const postGenerateGraph = (endpoint, body, signal) =>
  fetch(buildApiUrl(endpoint), {
    method: "POST",
    headers: buildAuthHeaders({ json: true }),
    body: JSON.stringify(body),
    signal,
  });

export const graphApi = {
  generate: async (
    input,
    userProfileOrInterpretation = null,
    userProfile = null,
    learningPurpose = "apply",
    onProgress = null,
    language = "zh-CN",
  ) => {
    const { interpretation, profile } = resolveGenerateArgs(
      input,
      userProfileOrInterpretation,
      userProfile,
    );
    const body = {
      input,
      interpretation,
      learning_purpose: learningPurpose,
      ...optionalLanguagePayload(language),
    };
    const userBackground = mapUserProfileToBackground(profile);
    if (userBackground) {
      body.userBackground = userBackground;
    }

    const controller = new AbortController();
    const timeoutId = window.setTimeout(
      () => controller.abort(),
      GRAPH_GENERATION_TIMEOUT_MS,
    );
    const state = { meta: null, nodes: [], edges: [] };
    try {
      const res = await postGenerateGraph(
        "/ai/generate-graph",
        body,
        controller.signal,
      );
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}: Failed to generate graph`);
      }
      for await (const event of iterateSseEvents(res)) {
        if (applyGraphStreamEvent(event, state, onProgress)) {
          break;
        }
      }
    } catch (error) {
      if (error?.name === "AbortError") {
        throw new Error(GRAPH_TIMEOUT_MESSAGE);
      }
      throw error;
    } finally {
      window.clearTimeout(timeoutId);
    }

    return {
      interpretation: state.meta?.interpretation,
      targetNodeId: state.meta?.targetNodeId,
      nodes: state.nodes,
      edges: mapEdgesFromBackend(state.edges),
    };
  },

  get: async (planId) => {
    const result = await fetchApi(`/plans/${planId}/graph`);
    return {
      ...result,
      edges: mapEdgesFromBackend(result.edges),
    };
  },

  updateNodeStatus: async (planId, nodeId, status, options = {}) => {
    const idempotencyKey =
      options.idempotencyKey ||
      buildIdempotencyKey("node-status", planId, nodeId, status);
    return await fetchApi(`/plans/${planId}/nodes/${nodeId}/status`, {
      method: "PUT",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ status }),
    });
  },

  updateNodePosition: async (planId, nodeId, x, y) => {
    return await fetchApi(`/plans/${planId}/nodes/${nodeId}/position`, {
      method: "PUT",
      body: JSON.stringify({ x, y }),
    });
  },

  updateNodePositions: async (planId, positions) => {
    return await fetchApi(`/plans/${planId}/nodes/positions`, {
      method: "PUT",
      body: JSON.stringify({ positions }),
    });
  },

  updateNode: async (planId, nodeId, data) => {
    return await fetchApi(`/plans/${planId}/nodes/${nodeId}`, {
      method: "PUT",
      body: JSON.stringify(data),
    });
  },

  searchNodeResources: async (planId, nodeId, query = null) => {
    const url = `/plans/${planId}/nodes/${nodeId}/search-resources`;
    return await fetchApi(url, {
      method: "POST",
      body: JSON.stringify(query ? { query } : {}),
    });
  },

  applyChanges: async (planId, { keep, remove, add, newTitle }) => {
    return await fetchApi(`/plans/${planId}/apply-changes`, {
      method: "POST",
      body: JSON.stringify({ keep, remove, add, newTitle }),
    });
  },
};

