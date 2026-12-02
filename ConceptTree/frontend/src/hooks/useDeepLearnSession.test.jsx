import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  createSessionMock,
  initializeMock,
  sendMessageMock,
  sendCommandMock,
  generateIllustrationMock,
} = vi.hoisted(() => ({
  createSessionMock: vi.fn(),
  initializeMock: vi.fn(),
  sendMessageMock: vi.fn(),
  sendCommandMock: vi.fn(),
  generateIllustrationMock: vi.fn(),
}));

vi.mock("../services/deepLearnApi", () => ({
  deepLearnApi: {
    createSession: createSessionMock,
    initialize: initializeMock,
    sendMessage: sendMessageMock,
    sendCommand: sendCommandMock,
    generateIllustration: generateIllustrationMock,
  },
}));

const { useDeepLearnSession } = await import("./useDeepLearnSession.js");

function sseResponse(events) {
  const encoder = new TextEncoder();
  return {
    ok: true,
    body: new ReadableStream({
      start(controller) {
        for (const event of events) {
          const line = `data: ${JSON.stringify(event)}\n\n`;
          controller.enqueue(encoder.encode(line));
        }
        controller.close();
      },
    }),
  };
}

function Harness() {
  const {
    isStreaming,
    isInitializing,
    messages,
    conceptsStatus,
    canSendMessage,
    sendMessage,
    sendCommand,
    generateIllustration,
    uiFlags,
  } = useDeepLearnSession({
    planId: "plan-1",
    nodeId: "node-1",
  });
  const diagramTitles = messages
    .filter((m) => m.kind === "diagram")
    .map((m) => m.content.title)
    .join(",");
  const imageUrls = messages
    .filter((m) => m.kind === "dalle_image")
    .map((m) => m.content)
    .join(",");
  const completedCount = Object.values(conceptsStatus).filter((status) =>
    ["done", "failed", "skipped"].includes(status),
  ).length;

  return (
    <div>
      <span data-testid="streaming">
        {isStreaming ? "streaming" : "idle"}
      </span>
      <span data-testid="initializing">
        {isInitializing ? "initializing" : "ready"}
      </span>
      <span data-testid="can-send">{canSendMessage ? "yes" : "no"}</span>
      <span data-testid="commands">
        {uiFlags.showCommands ? "shown" : "hidden"}
      </span>
      <span data-testid="test-confirm">
        {uiFlags.showTestConfirm?.commands?.join(",") || "hidden"}
      </span>
      <span data-testid="fail-options">
        {uiFlags.showFailOptions?.options
          ?.map((option) => option.command)
          .join(",") || "hidden"}
      </span>
      <span data-testid="message">
        {messages.map((m) => m.content).join("")}
      </span>
      <span data-testid="kinds">
        {messages.map((m) => m.kind).join(",")}
      </span>
      <span data-testid="message-ids">
        {messages.map((m) => m.id).join(",")}
      </span>
      <span data-testid="diagram-titles">{diagramTitles}</span>
      <span data-testid="image-urls">{imageUrls}</span>
      <span data-testid="completed">{completedCount}</span>
      <button type="button" onClick={() => sendMessage("free text")}>
        send
      </button>
      <button type="button" onClick={() => sendCommand("restart")}>
        restart
      </button>
      <button
        type="button"
        onClick={() => generateIllustration("offer-1")}
      >
        generate illustration
      </button>
    </div>
  );
}

describe("useDeepLearnSession", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    createSessionMock.mockResolvedValue({
      data: {
        session_id: "session-1",
        state: "INITIALIZING",
        node_name: "节点",
        node_why: "",
        what_list: ["概念"],
        concepts_status: {},
        weak_points: [],
      },
    });
  });

  it(
    "leaves streaming state when an SSE response closes even without done",
    async () => {
      initializeMock.mockResolvedValue(
        sseResponse([
          { type: "chunk", text: "第一段" },
          { type: "questions", items: ["问题"] },
        ]),
      );

      render(<Harness />);

      await waitFor(() => {
        expect(screen.getByTestId("message")).toHaveTextContent("第一段");
      });
      await waitFor(() => {
        expect(screen.getByTestId("streaming")).toHaveTextContent("idle");
      });
    },
  );

  it(
    "creates a pending assistant message as soon as the teaching stream starts",
    async () => {
      initializeMock.mockResolvedValue(
        sseResponse([
          { type: "assistant_start" },
          { type: "done" },
        ]),
      );

      render(<Harness />);

      await waitFor(() => {
        expect(screen.getByTestId("kinds")).toHaveTextContent("text");
      });
      expect(screen.getByTestId("message")).toHaveTextContent("");
    },
  );

  it(
    "does not replace a pending image on a fixed 30-second timer",
    async () => {
      const timeoutSpy = vi.spyOn(globalThis, "setTimeout");
      initializeMock.mockResolvedValue(
        sseResponse([
          {
            type: "image_dalle_pending",
            id: "image-1",
            reason: "Learning concept",
          },
          { type: "done" },
        ]),
      );

      render(<Harness />);

      await waitFor(() => {
        expect(screen.getByTestId("kinds")).toHaveTextContent("dalle_pending");
      });
      const hasThirtySecondTimeout = timeoutSpy.mock.calls.some(
        ([, delay]) => delay === 30000,
      );
      timeoutSpy.mockRestore();

      expect(hasThirtySecondTimeout).toBe(false);
    },
  );

  it(
    "receives validated diagrams and illustration offers as typed messages",
    async () => {
      initializeMock.mockResolvedValue(
        sseResponse([
          {
            type: "visual_diagram",
            id: "diagram-1",
            spec: {
              version: 1,
              title: "导数关系图",
              layout: "flow",
              nodes: [],
              edges: [],
            },
            reason: "关系结构",
          },
          {
            type: "illustration_offer",
            id: "offer-1",
            caption: "生成空间演示图",
            reason: "需要观察三维关系",
          },
          { type: "done" },
        ]),
      );

      render(<Harness />);

      await waitFor(() => {
        const kinds = screen.getByTestId("kinds");
        expect(kinds).toHaveTextContent("diagram,illustration_offer");
      });
      expect(screen.getByTestId("diagram-titles")).toHaveTextContent("导数关系图");
    },
  );

  it(
    "generates an offered illustration without restarting the teaching stream",
    async () => {
      initializeMock.mockResolvedValue(
        sseResponse([
          {
            type: "illustration_offer",
            id: "offer-1",
            caption: "生成演示图",
            reason: "需要观察",
          },
          { type: "done" },
        ]),
      );
      generateIllustrationMock.mockResolvedValue({
        success: true,
        data: {
          id: "image-1",
          url: "/static/result.png",
          source_offer_id: "offer-1",
        },
      });

      render(<Harness />);
      await waitFor(() =>
        expect(screen.getByTestId("kinds")).toHaveTextContent(
          "illustration_offer",
        ),
      );

      fireEvent.click(
        screen.getByRole("button", { name: "generate illustration" }),
      );

      await waitFor(() =>
        expect(screen.getByTestId("kinds")).toHaveTextContent("dalle_image"),
      );
      const imageUrls = screen.getByTestId("image-urls");
      expect(imageUrls).toHaveTextContent("/static/result.png");
      expect(generateIllustrationMock).toHaveBeenCalledWith(
        "session-1",
        "offer-1",
      );
    },
  );

  it(
    "preserves persisted offer ids so resumed sessions can generate them",
    async () => {
      createSessionMock.mockResolvedValue({
        data: {
          session_id: "session-1",
          state: "QUESTIONING",
          node_name: "node",
          node_why: "",
          what_list: ["concept"],
          current_concept_index: 0,
          concepts_status: { 0: "current" },
          weak_points: [],
          recent_turns: [{
            id: "offer-1",
            role: "assistant",
            kind: "illustration_offer",
            content: { caption: "生成演示图" },
            reason: "需要观察",
          }],
        },
      });
      generateIllustrationMock.mockResolvedValue({
        success: true,
        data: {
          id: "image-1",
          url: "/static/resumed.png",
          source_offer_id: "offer-1",
        },
      });

      render(<Harness />);
      await waitFor(() =>
        expect(screen.getByTestId("message-ids")).toHaveTextContent(
          "offer-1",
        ),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "generate illustration" }),
      );

      await waitFor(() =>
        expect(screen.getByTestId("kinds")).toHaveTextContent("dalle_image"),
      );
      const imageUrls = screen.getByTestId("image-urls");
      expect(imageUrls).toHaveTextContent("/static/resumed.png");
    },
  );

  it(
    "does not send free-text messages while waiting for a command",
    async () => {
      createSessionMock.mockResolvedValue({
        data: {
          session_id: "session-1",
          state: "AWAITING_COMMAND",
          node_name: "node",
          node_why: "",
          what_list: ["concept"],
          concepts_status: { 0: "current" },
          weak_points: [],
          recent_turns: [],
        },
      });

      render(<Harness />);

      await waitFor(() => {
        expect(screen.getByTestId("commands")).toHaveTextContent("shown");
      });
      expect(screen.getByTestId("can-send")).toHaveTextContent("no");

      fireEvent.click(screen.getByRole("button", { name: "send" }));

      expect(sendMessageMock).not.toHaveBeenCalled();
      expect(screen.getByTestId("message")).toHaveTextContent("");
    },
  );

  it(
    "allows free-text messages when resuming a questioning session",
    async () => {
      createSessionMock.mockResolvedValue({
        data: {
          session_id: "session-1",
          state: "QUESTIONING",
          node_name: "node",
          node_why: "",
          what_list: ["concept"],
          concepts_status: { 0: "current" },
          weak_points: [],
          recent_turns: [],
        },
      });
      sendMessageMock.mockResolvedValue(sseResponse([{ type: "done" }]));

      render(<Harness />);

      await waitFor(() => {
        expect(screen.getByTestId("can-send")).toHaveTextContent("yes");
      });
      expect(screen.getByTestId("commands")).toHaveTextContent("hidden");

      fireEvent.click(screen.getByRole("button", { name: "send" }));

      await waitFor(() => {
        expect(sendMessageMock).toHaveBeenCalledWith("session-1", "free text");
      });
    },
  );

  it(
    "restores persisted question cards when resuming a questioning session",
    async () => {
      createSessionMock.mockResolvedValue({
        data: {
          session_id: "session-1",
          state: "QUESTIONING",
          node_name: "node",
          node_why: "",
          what_list: ["concept"],
          concepts_status: { 0: "current" },
          weak_points: [],
          recent_turns: [
            { role: "assistant", kind: "text", content: "讲解" },
            { role: "assistant", kind: "questions", content: ["问题一", "问题二"] },
          ],
        },
      });

      render(<Harness />);

      await waitFor(() => {
        expect(screen.getByTestId("kinds")).toHaveTextContent("text,questions");
      });
      expect(screen.getByTestId("message")).toHaveTextContent("讲解问题一,问题二");
    },
  );

  it("adds a fallback question card for old resumed questioning sessions without persisted questions", async () => {
    createSessionMock.mockResolvedValue({
      data: {
        session_id: "session-1",
        state: "QUESTIONING",
        node_name: "node",
        node_why: "",
        what_list: ["缺失值处理"],
        current_concept_index: 0,
        concepts_status: { 0: "current" },
        weak_points: [],
        recent_turns: [
          { role: "assistant", kind: "text", content: "讲解" },
        ],
      },
    });

    render(<Harness />);

    await waitFor(() => {
      expect(screen.getByTestId("kinds")).toHaveTextContent("text,questions");
    });
    expect(screen.getByTestId("message")).toHaveTextContent("缺失值处理");
  });

  it(
    "immediately enters initialization and ignores repeated restart clicks",
    async () => {
      createSessionMock.mockResolvedValue({
        data: {
          session_id: "session-1",
          state: "AWAITING_COMMAND",
          node_name: "node",
          node_why: "",
          what_list: ["concept"],
          concepts_status: { 0: "done", 1: "done", 2: "done" },
          weak_points: [],
          recent_turns: [
            { role: "assistant", kind: "text", content: "旧讲解" },
          ],
        },
      });
      sendCommandMock.mockResolvedValue(
        sseResponse([{ type: "restart", new_session_id: "session-2" }]),
      );
      initializeMock.mockResolvedValue(
        sseResponse([{ type: "assistant_start" }, { type: "done" }]),
      );

      render(<Harness />);

      await waitFor(() => {
        expect(screen.getByTestId("message")).toHaveTextContent("旧讲解");
      });

      expect(screen.getByTestId("completed")).toHaveTextContent("3");

      const restartButton = screen.getByRole("button", { name: "restart" });
      fireEvent.click(restartButton);
      fireEvent.click(restartButton);

      const initializing = screen.getByTestId("initializing");
      expect(initializing).toHaveTextContent("initializing");
      expect(screen.getByTestId("message")).toHaveTextContent("");
      expect(screen.getByTestId("completed")).toHaveTextContent("0");

      await waitFor(() => {
        expect(sendCommandMock).toHaveBeenCalledTimes(1);
        expect(initializeMock).toHaveBeenCalledWith("session-2");
      });
    },
  );

  it("restores failure actions for a resumed failed session", async () => {
    createSessionMock.mockResolvedValue({
      data: {
        session_id: "session-1",
        state: "CHOOSING_AFTER_FAIL",
        node_name: "node",
        node_why: "",
        what_list: ["concept"],
        concepts_status: {},
        weak_points: [],
        recent_turns: [],
      },
    });

    render(<Harness />);

    await waitFor(() => {
      expect(screen.getByTestId("fail-options")).toHaveTextContent(
        "restart,not_ready",
      );
    });
  });

  it("restores quiz confirmation actions for a resumed confirming session", async () => {
    createSessionMock.mockResolvedValue({
      data: {
        session_id: "session-1",
        state: "CONFIRMING_TEST",
        node_name: "node",
        node_why: "",
        what_list: ["concept"],
        concepts_status: {},
        weak_points: [],
        recent_turns: [],
      },
    });

    render(<Harness />);

    await waitFor(() => {
      expect(screen.getByTestId("test-confirm")).toHaveTextContent(
        "confirm_test,not_ready",
      );
    });
  });
});
