import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import AdminPage from "./AdminPage";
import { adminApi } from "../../services/adminApi";

vi.mock("../../services/adminApi", () => ({
  ADMIN_SESSION_EXPIRED_EVENT: "concept-tree-admin-session-expired",
  adminApi: {
    me: vi.fn(),
    elevate: vi.fn(),
    logout: vi.fn(),
    overview: vi.fn(),
    timeseries: vi.fn(),
    users: vi.fn(),
  },
}));

const overview = {
  totalUsers: 12,
  newUsers: 2,
  activeUsers: 8,
  deepSessions: 6,
  completedSessions: 3,
  completionRate: 0.5,
  plansCreated: 4,
  activePlans: 7,
  learningEvents: 21,
  notesCreated: 5,
  totalTokens: 1000,
  traceErrors: 1,
  estimatedCostUsd: 0,
  costTrackingAvailable: false,
};

const renderAdminPage = (route) =>
  render(
    <MemoryRouter initialEntries={[route]}>
      <AdminPage />
    </MemoryRouter>,
  );

describe("AdminPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    adminApi.overview.mockResolvedValue(overview);
    adminApi.timeseries.mockResolvedValue({ items: [] });
    adminApi.users.mockResolvedValue({ items: [], nextCursor: null });
  });

  it("shows password re-entry when the admin cookie is missing", async () => {
    adminApi.me.mockRejectedValue({ status: 401 });
    renderAdminPage("/admin");

    const heading = await screen.findByRole("heading", {
      name: "管理员验证",
    });
    expect(heading).toBeInTheDocument();
    const input = screen.getByPlaceholderText("输入当前登录账户的密码");
    expect(input).toBeInTheDocument();
  });

  it("loads the dashboard only after administrator verification", async () => {
    adminApi.me.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
    renderAdminPage("/admin/overview");

    const heading = await screen.findByRole("heading", { name: "平台总览" });
    expect(heading).toBeInTheDocument();
    await waitFor(() => expect(adminApi.overview).toHaveBeenCalled());
    expect(screen.getByText("费用定价尚未配置")).toBeInTheDocument();
  });

  it("navigates from the icon rail to the users page", async () => {
    adminApi.me.mockResolvedValue({ user: { id: "admin-1", role: "admin" } });
    renderAdminPage("/admin/overview");

    const userButtons = await screen.findAllByRole("button", { name: "用户" });
    fireEvent.click(userButtons[0]);

    const heading = await screen.findByRole("heading", { name: "用户" });
    expect(heading).toBeInTheDocument();
    await waitFor(() => expect(adminApi.users).toHaveBeenCalled());
  });
});
