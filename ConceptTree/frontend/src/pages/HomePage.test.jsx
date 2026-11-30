import React from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import HomePage from "./HomePage.jsx";

const {
  navigateMock,
  parseGoalMock,
  generateGraphMock,
  createPlanMock,
  toastErrorMock,
} = vi.hoisted(() => ({
  navigateMock: vi.fn(),
  parseGoalMock: vi.fn(),
  generateGraphMock: vi.fn(),
  createPlanMock: vi.fn(),
  toastErrorMock: vi.fn(),
}));

const userProfile = {
  occupation: "Engineer",
  education: "Bachelor",
  programmingLevel: "intermediate",
  mathLevel: "beginner",
  abilities: ["Python"],
  masteredKnowledge: ["variables"],
};

vi.mock("react-router-dom", () => ({
  useNavigate: () => navigateMock,
}));

vi.mock("../contexts/PlanContext", () => ({
  usePlanContext: () => ({
    userProfile,
    plans: [],
    actions: {
      createPlan: createPlanMock,
      archivePlan: vi.fn(),
      updatePlan: vi.fn(),
      pausePlan: vi.fn(),
      resumePlan: vi.fn(),
    },
  }),
}));

vi.mock("../contexts/AuthContext", () => ({
  useAuth: () => ({
    isAuthenticated: true,
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("../contexts/ToastContext", () => ({
  useToast: () => ({
    error: toastErrorMock,
    success: vi.fn(),
  }),
}));

vi.mock("../services/api", () => ({
  aiApi: {
    parseGoal: parseGoalMock,
    generateV2: generateGraphMock,
  },
}));

describe("HomePage confirm generation", () => {
  beforeEach(() => {
    parseGoalMock.mockResolvedValue({
      interpretation: "理解深度学习中的反向传播",
      backgroundSummary: [],
      suggestedNodeCount: 5,
      shouldSplit: false,
      splitSuggestions: [],
    });
    generateGraphMock.mockResolvedValue({ nodes: [], edges: [] });
    createPlanMock.mockResolvedValue({ id: "plan-1" });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("does not render the decorative square glyph", () => {
    const { container } = render(<HomePage />);

    expect(container.textContent).not.toContain("◫");
  });

  it("passes the confirmed interpretation into graph generation instead of the raw input", async () => {
    render(<HomePage />);

    const rawInput = "我想理解深度学习中的反向传播，我有 Python 基础但数学一般";

    fireEvent.change(
      screen.getByPlaceholderText(
        "例如：我想理解反向传播在神经网络训练中的作用，我有 Python 基础但数学一般...",
      ),
      {
        target: { value: rawInput },
      },
    );

    fireEvent.click(screen.getByRole("button", { name: "生成图谱" }));

    await waitFor(() => {
      expect(screen.getByText("理解深度学习中的反向传播")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "确认生成" }));

    await waitFor(() => {
      expect(generateGraphMock).toHaveBeenCalledWith(
        rawInput,
        "理解深度学习中的反向传播",
        "apply",
        userProfile,
        expect.any(Object),
        expect.any(String),
        expect.objectContaining({ operationId: expect.any(String) }),
      );
    });

    await waitFor(() => expect(createPlanMock).toHaveBeenCalled());
    const operationId = generateGraphMock.mock.calls[0][6].operationId;
    expect(createPlanMock.mock.calls[0][3]).toEqual({ idempotencyKey: operationId });
  });

  it("falls back to raw input when interpretation is empty", async () => {
    parseGoalMock.mockResolvedValue({
      interpretation: "",
      backgroundSummary: [],
      suggestedNodeCount: 5,
      shouldSplit: false,
      splitSuggestions: [],
    });

    render(<HomePage />);

    const rawInput = "fallback test input";

    fireEvent.change(
      screen.getByPlaceholderText(
        "例如：我想理解反向传播在神经网络训练中的作用，我有 Python 基础但数学一般...",
      ),
      {
        target: { value: rawInput },
      },
    );

    fireEvent.click(screen.getByRole("button", { name: "生成图谱" }));

    await waitFor(() => {
      expect(screen.getByText("fallback test input")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "确认生成" }));

    await waitFor(() => {
      expect(generateGraphMock).toHaveBeenCalledWith(
        rawInput,
        rawInput,
        "apply",
        userProfile,
        expect.any(Object),
        expect.any(String),
        expect.objectContaining({ operationId: expect.any(String) }),
      );
    });
  });

  it("falls back to raw input when interpretation is null", async () => {
    parseGoalMock.mockResolvedValue({
      interpretation: null,
      backgroundSummary: [],
      suggestedNodeCount: 5,
      shouldSplit: false,
      splitSuggestions: [],
    });

    render(<HomePage />);

    const rawInput = "null interpretation test";

    fireEvent.change(
      screen.getByPlaceholderText(
        "例如：我想理解反向传播在神经网络训练中的作用，我有 Python 基础但数学一般...",
      ),
      {
        target: { value: rawInput },
      },
    );

    fireEvent.click(screen.getByRole("button", { name: "生成图谱" }));

    await waitFor(() => {
      expect(screen.getByText("null interpretation test")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "确认生成" }));

    await waitFor(() => {
      expect(generateGraphMock).toHaveBeenCalledWith(
        rawInput,
        rawInput,
        "apply",
        userProfile,
        expect.any(Object),
        expect.any(String),
        expect.objectContaining({ operationId: expect.any(String) }),
      );
    });
  });

  it("reuses the same operation id for generation retries", async () => {
    generateGraphMock
      .mockImplementationOnce(async (...args) => {
        args[4].onEvent({ type: "node_ready", seq: 4 }, { nodes: [], edges: [], received: 0 }, 4);
        throw new Error("response lost");
      })
      .mockResolvedValueOnce({ nodes: [], edges: [] });
    render(<HomePage />);

    fireEvent.change(screen.getByPlaceholderText("例如：我想理解反向传播在神经网络训练中的作用，我有 Python 基础但数学一般..."), {
      target: { value: "retry graph" },
    });
    fireEvent.click(screen.getByRole("button", { name: "生成图谱" }));
    await waitFor(() => expect(screen.getByText("理解深度学习中的反向传播")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "确认生成" }));
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith("生成图谱失败，请稍后重试。"));

    fireEvent.click(screen.getByRole("button", { name: "生成图谱" }));
    await waitFor(() => expect(screen.getByText("理解深度学习中的反向传播")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: "确认生成" }));
    await waitFor(() => expect(createPlanMock).toHaveBeenCalled());

    const firstOperationId = generateGraphMock.mock.calls[0][6].operationId;
    const secondOperationId = generateGraphMock.mock.calls[1][6].operationId;
    expect(firstOperationId).toBe(secondOperationId);
    expect(generateGraphMock.mock.calls[1][6]).toEqual(expect.objectContaining({
      lastEventId: 4,
      graphState: expect.any(Object),
    }));
    expect(createPlanMock.mock.calls[0][3]).toEqual({ idempotencyKey: firstOperationId });
  });
});
