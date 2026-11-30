import { notesApi } from "./plansApi";
import { buildApiUrl } from "../config/api";
import { buildAuthHeaders, optionalLanguagePayload } from "./sseClient";

async function readErrorPayload(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function apiError(response, fallbackMessage) {
  const payload = await readErrorPayload(response);
  const detail = payload?.detail || payload?.error || payload;
  const message =
    typeof detail === "string"
      ? detail
      : detail?.message || fallbackMessage;
  const error = new Error(message);
  error.code = detail?.code || "REQUEST_FAILED";
  error.status = response.status;
  return error;
}

const postJson = (endpoint, body) =>
  fetch(buildApiUrl(endpoint), {
    method: "POST",
    headers: buildAuthHeaders({ json: true }),
    body: JSON.stringify(body),
  });

async function requireOk(response, fallbackMessage) {
  if (!response.ok) {
    throw await apiError(response, fallbackMessage);
  }
  return response;
}

async function readJsonOk(response, fallbackMessage) {
  await requireOk(response, fallbackMessage);
  return response.json();
}

const buildInitializeUrl = (sessionId, language) => {
  const base = buildApiUrl(`/deep-learn/sessions/${sessionId}/initialize`);
  if (!language) {
    return base;
  }
  const query = new URLSearchParams(
    optionalLanguagePayload(language),
  ).toString();
  return `${base}?${query}`;
};

export const deepLearnApi = {
  createSession: async ({ nodeId, planId, language = null }) => {
    const res = await postJson("/deep-learn/sessions", {
      node_id: nodeId,
      plan_id: planId,
      ...optionalLanguagePayload(language),
    });
    return readJsonOk(res, `createSession failed: ${res.status}`);
  },

  getSession: async (sessionId) => {
    const res = await fetch(
      buildApiUrl(`/deep-learn/sessions/${sessionId}`),
      { headers: buildAuthHeaders() },
    );
    return readJsonOk(res, `getSession failed: ${res.status}`);
  },

  getCompletionNote: async (noteId) => {
    const res = await fetch(buildApiUrl(`/deep-learn/notes/${noteId}`), {
      headers: buildAuthHeaders(),
    });
    return readJsonOk(res, `getCompletionNote failed: ${res.status}`);
  },

  initialize: async (sessionId, language = null) => {
    const res = await fetch(buildInitializeUrl(sessionId, language), {
      method: "POST",
      headers: buildAuthHeaders(),
    });
    return requireOk(res, `initialize failed: ${res.status}`);
  },

  sendMessage: async (sessionId, content, language = null) => {
    const res = await postJson(`/deep-learn/sessions/${sessionId}/message`, {
      content,
      ...optionalLanguagePayload(language),
    });
    return requireOk(res, `sendMessage failed: ${res.status}`);
  },

  sendCommand: async (sessionId, command, language = null) => {
    const res = await postJson(`/deep-learn/sessions/${sessionId}/command`, {
      command,
      ...optionalLanguagePayload(language),
    });
    return requireOk(res, `sendCommand failed: ${res.status}`);
  },

  generateIllustration: async (sessionId, offerId) => {
    const res = await postJson(
      `/deep-learn/sessions/${sessionId}/illustrations`,
      { offer_id: offerId },
    );
    return readJsonOk(res, `generateIllustration failed: ${res.status}`);
  },
};

export const createNoteFromDeepLearn = async ({
  planId,
  nodeId,
  content,
}) => {
  return notesApi.create(planId, nodeId, content);
};
