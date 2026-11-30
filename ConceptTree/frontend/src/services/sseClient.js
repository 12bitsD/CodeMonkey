import { tokenManager } from "./authToken";
import { buildApiUrl } from "../config/api";
import { resolveLocale } from "../config/locales";

const SSE_PREFIX = "data: ";

export const normalizeApiLanguage = resolveLocale;

export const optionalLanguagePayload = (language) =>
  language ? { language: normalizeApiLanguage(language) } : {};

export const buildAuthHeaders = ({ json = false } = {}) => {
  const headers = json ? { "Content-Type": "application/json" } : {};
  const token = tokenManager.get();
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
};

export const parseSseLine = (line) => {
  if (!line.startsWith(SSE_PREFIX)) {
    return null;
  }
  const raw = line.slice(SSE_PREFIX.length).trim();
  if (!raw) {
    return null;
  }
  return JSON.parse(raw);
};

export async function* iterateSseEvents(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";
    for (const line of lines) {
      const event = parseSseLine(line);
      if (event !== null) {
        yield event;
      }
    }
  }
}

export const postSseRequest = async (
  endpoint,
  body,
  { signal, errorMessage, headers = {}, allowStatuses = [] } = {},
) => {
  const res = await fetch(buildApiUrl(endpoint), {
    method: "POST",
    headers: { ...buildAuthHeaders({ json: true }), ...headers },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok && !allowStatuses.includes(res.status)) {
    const detail = errorMessage || "request failed";
    throw new Error(`HTTP ${res.status}: ${detail}`);
  }
  return res;
};
