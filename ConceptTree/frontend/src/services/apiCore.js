import { buildApiUrl } from "../config/api";
import { tokenManager } from "./authToken";
import { buildAuthHeaders } from "./sseClient";

export { tokenManager } from "./authToken";
export const AUTH_EXPIRED_EVENT = "concept-tree-auth-expired";
const RECOVERABLE_ERROR_CODES = new Set([
  "DATABASE_UNAVAILABLE",
  "DATABASE_CONNECTION_LOST",
  "DATABASE_ERROR",
  "SCHEMA_NOT_READY",
  "RATE_LIMITED",
]);

export class ApiError extends Error {
  constructor({
    message,
    code = "API_ERROR",
    status = 0,
    endpoint = "",
    payload = null,
  }) {
    super(message || "API Error");
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.endpoint = endpoint;
    this.payload = payload;
    this.recoverable =
      RECOVERABLE_ERROR_CODES.has(code) ||
      status === 0 ||
      status === 408 ||
      status === 429 ||
      status >= 500;
  }
}

export const buildIdempotencyKey = (...parts) => {
  const raw = parts.map((part) => String(part ?? "")).join("|");
  let hash = 0;
  for (let i = 0; i < raw.length; i += 1) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  return `ct-${hash.toString(16)}-${raw.length}`;
};

const notifyAuthExpired = () => {
  tokenManager.remove();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT));
  }
};

const parseResponseJson = async (res, endpoint) => {
  const raw = await res.text();
  if (!raw) {
    throw new ApiError({
      message: `Empty response from server (${res.status})`,
      code: "EMPTY_RESPONSE",
      status: res.status,
      endpoint,
    });
  }
  try {
    return JSON.parse(raw);
  } catch {
    throw new ApiError({
      message: `Invalid JSON response (${res.status})`,
      code: "INVALID_JSON_RESPONSE",
      status: res.status,
      endpoint,
    });
  }
};

const unwrapApiPayload = (json, res, endpoint) => {
  if (!json.success) {
    throw new ApiError({
      message: json.error?.message || "API Error",
      code: json.error?.code || "API_ERROR",
      status: res.status,
      endpoint,
      payload: json.error || null,
    });
  }
  return json.data;
};

const normalizeRequestError = (err, endpoint) => {
  if (err instanceof ApiError) {
    return err;
  }
  return new ApiError({
    message: err?.message || "Network request failed",
    code: err?.name === "AbortError" ? "REQUEST_ABORTED" : "NETWORK_ERROR",
    status: 0,
    endpoint,
    payload: err,
  });
};

export const fetchApi = async (endpoint, options = {}) => {
  const {
    preserveSessionOnUnauthorized = false,
    suppressErrorLog = false,
    ...fetchOptions
  } = options;

  try {
    const res = await fetch(buildApiUrl(endpoint), {
      ...fetchOptions,
      headers: {
        ...buildAuthHeaders({ json: true }),
        ...fetchOptions.headers,
      },
    });
    if (res.status === 401 && !preserveSessionOnUnauthorized) {
      notifyAuthExpired();
    }
    const json = await parseResponseJson(res, endpoint);
    if (res.status === 429 && !json.error) {
      throw new ApiError({
        message: "尝试次数过多，请稍后再试",
        code: "RATE_LIMITED",
        status: 429,
        endpoint,
      });
    }
    return unwrapApiPayload(json, res, endpoint);
  } catch (err) {
    if (!suppressErrorLog) {
      console.error(`API Call Failed: ${endpoint}`, err);
    }
    throw normalizeRequestError(err, endpoint);
  }
};

// edges 字段映射：后端 {from_node, to_node} ↔ 前端 {from, to}
export const mapEdgesFromBackend = (edges) =>
  (edges || []).map((e) => {
    const { from_node, to_node, ...rest } = e;
    return {
      ...rest,
      from: from_node || e.from,
      to: to_node || e.to,
    };
  });

export const mapEdgesToBackend = (edges) =>
  (edges || []).map((e) => {
    const { from, to, ...rest } = e;
    return {
      ...rest,
      from_node: from || e.from_node,
      to_node: to || e.to_node,
    };
  });


export const mapUserProfileToBackground = (profile) => {
  if (!profile) {
    return null;
  }
  return {
    occupation: profile.occupation || "",
    education: profile.education || "",
    programmingLevel: profile.programmingLevel || "",
    mathLevel: profile.mathLevel || "",
    abilities: profile.abilities || [],
    masteredKnowledge: profile.masteredKnowledge || [],
  };
};

