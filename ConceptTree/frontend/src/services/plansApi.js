import { createEmptyUserProfile } from "../types";
import {
  buildIdempotencyKey,
  fetchApi,
  mapEdgesToBackend,
} from "./apiCore";

// ─── 认证 API (Real Backend) ───

export const authApi = {
  register: async (email, password) => {
    return await fetchApi("/auth/register", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },

  login: async (email, password) => {
    return await fetchApi("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
  },

  logout: async () => {
    await fetchApi("/auth/logout", { method: "POST" }).catch(() => undefined);
  },
  forgotPassword: async (email) => {
    return await fetchApi("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    });
  },
  resetPassword: async (token, newPassword, confirmPassword) => {
    return await fetchApi("/auth/reset-password", {
      method: "POST",
      body: JSON.stringify({
        token,
        new_password: newPassword,
        confirm_password: confirmPassword,
      }),
    });
  },
};

// ─── 用户画像 API (Real Backend) ───

export const userProfileApi = {
  get: async () => {
    try {
      return await fetchApi("/user/profile");
    } catch (error) {
      console.warn(
        "Failed to fetch profile from backend, using empty profile",
        error,
      );
      return createEmptyUserProfile();
    }
  },

  update: async (profile) => {
    return await fetchApi("/user/profile", {
      method: "PUT",
      body: JSON.stringify(profile),
    });
  },
};

// ─── 学习计划 API (Real Backend) ───

export const plansApi = {
  list: async () => {
    return await fetchApi("/plans");
  },

  create: async ({
    title,
    originalInput,
    targetNodeId,
    nodes,
    edges,
    learning_purpose = "apply",
    startDate = null,
    targetEndDate = null,
    studyFrequency = "flexible",
    studyDaysPerWeek = 3,
    reminderEnabled = false,
    reminderTime = null,
    reminderTimezone = null,
    idempotencyKey = null,
  }, options = {}) => {
    const operationKey = options.idempotencyKey || idempotencyKey;
    return await fetchApi("/plans", {
      method: "POST",
      headers: operationKey
        ? { "Idempotency-Key": operationKey }
        : {},
      body: JSON.stringify({
        title,
        originalInput,
        targetNodeId,
        nodes,
        edges: mapEdgesToBackend(edges),
        learning_purpose,
        startDate,
        targetEndDate,
        studyFrequency,
        studyDaysPerWeek,
        reminderEnabled,
        reminderTime,
        reminderTimezone,
      }),
    });
  },

  update: async (id, data) => {
    const updateData = { ...data };
    if (updateData.edges) {
      updateData.edges = mapEdgesToBackend(updateData.edges);
    }

    return await fetchApi(`/plans/${id}`, {
      method: "PUT",
      body: JSON.stringify(updateData),
    });
  },

  archive: async (id, reason = "manual") => {
    return await fetchApi(`/plans/${id}/archive`, {
      method: "PUT",
      body: JSON.stringify({ reason }),
    });
  },

  restore: async (id) => {
    return await fetchApi(`/plans/${id}/restore`, {
      method: "PUT",
    });
  },

  pause: async (id) => {
    return await fetchApi(`/plans/${id}/pause`, {
      method: "PUT",
    });
  },

  resume: async (id) => {
    return await fetchApi(`/plans/${id}/resume`, {
      method: "PUT",
    });
  },

  delete: async (id) => {
    return await fetchApi(`/plans/${id}`, {
      method: "DELETE",
    });
  },
};

// ─── 笔记 API (Real Backend) ───

export const notesApi = {
  list: async (planId = null) => {
    const params = planId ? `?planId=${planId}` : "";
    return await fetchApi(`/notes${params}`);
  },

  create: async (planId, nodeId, content, options = {}) => {
    const idempotencyKey =
      options.idempotencyKey ||
      buildIdempotencyKey("note-create", planId, nodeId, content);
    return await fetchApi("/notes", {
      method: "POST",
      headers: { "Idempotency-Key": idempotencyKey },
      body: JSON.stringify({ planId, nodeId, content }),
    });
  },

  update: async (noteId, content) => {
    return await fetchApi(`/notes/${noteId}`, {
      method: "PUT",
      body: JSON.stringify({ content }),
    });
  },

  delete: async (noteId) => {
    return await fetchApi(`/notes/${noteId}`, {
      method: "DELETE",
    });
  },
};

// ─── 统计 API (Real Backend) ───

export const statsApi = {
  getOverview: async () => {
    return await fetchApi("/stats/overview");
  },

  getDistribution: async () => {
    return await fetchApi("/stats/distribution");
  },
};
