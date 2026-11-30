import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import DeepLearnChat from "./DeepLearnChat.jsx";

const baseProps = {
  canSendMessage: true,
  uiFlags: { showCommands: false, showTestConfirm: null, showFailOptions: null },
  onSendMessage: vi.fn(),
  onSendCommand: vi.fn(),
};

describe("DeepLearnChat", () => {
  it("renders markdown inside question cards", () => {
    const { container } = render(
      <DeepLearnChat
        {...baseProps}
        isStreaming={false}
        messages={[
          {
            id: "q1",
            role: "assistant",
            kind: "questions",
            content: ["**诊断题** 假设你要创建数组，应该使用哪个函数？"],
          },
        ]}
      />,
    );

    expect(screen.getByText("诊断题")).toBeInTheDocument();
    expect(container.querySelector("strong")).toHaveTextContent("诊断题");
  });

  it("shows a document-style pending mentor response", () => {
    render(
      <DeepLearnChat
        {...baseProps}
        isStreaming
        messages={[
          { id: "a1", role: "assistant", kind: "text", content: "" },
        ]}
      />,
    );

    expect(screen.getByText("学习导师")).toBeInTheDocument();
    expect(document.querySelector(".deep-tutor-message .deep-pending-lines")).toBeInTheDocument();
    expect(document.querySelector(".bg-gradient-to-br")).not.toBeInTheDocument();
  });
  it("shows the comprehensive test confirmation command", () => {
    const onSendCommand = vi.fn();
    render(
      <DeepLearnChat
        {...baseProps}
        isStreaming={false}
        messages={[]}
        uiFlags={{
          showCommands: false,
          showTestConfirm: {
            message: "ready for test?",
            commands: ["confirm_test", "not_ready"],
          },
          showFailOptions: null,
        }}
        onSendCommand={onSendCommand}
      />,
    );

    expect(screen.getByText("ready for test?")).toBeInTheDocument();

    const commandButtons = screen
      .getAllByRole("button")
      .filter((button) => !button.disabled);
    fireEvent.click(commandButtons[0]);

    expect(onSendCommand).toHaveBeenCalledWith("confirm_test");
  });
  it("contains long teaching content without shifting the composer", () => {
    render(
      <DeepLearnChat
        {...baseProps}
        isStreaming={false}
        messages={[{
          id: "long-answer",
          role: "assistant",
          kind: "text",
          content: "error=".repeat(120),
        }]}
      />,
    );

    expect(screen.getByTestId("deep-learn-chat")).toHaveClass("min-w-0", "overflow-hidden");
    expect(screen.getByTestId("deep-learn-scroll-area")).toHaveClass("min-w-0", "overflow-x-hidden");
    expect(screen.getByTestId("deep-learn-composer")).toHaveClass("min-w-0");
  });

  it("renders assessment content from the event payload", () => {
    render(
      <DeepLearnChat
        {...baseProps}
        isStreaming={false}
        messages={[{
          id: "assessment-1",
          role: "assistant",
          kind: "assessment",
          content: { is_correct: false, explanation: "还需巩固链式法则", feedback: "建议重新学习局部梯度。" },
        }]}
      />,
    );

    expect(screen.getByText("还需巩固链式法则")).toBeInTheDocument();
    expect(screen.getByText("建议重新学习局部梯度。")).toBeInTheDocument();
  });

  it("shows the current concept or test progress", () => {
    render(<DeepLearnChat {...baseProps} isStreaming={false} messages={[]} progressLabel="概念 2 / 3" />);

    expect(screen.getByText("概念 2 / 3")).toBeInTheDocument();
  });

  it("numbers assessment feedback across the whole session", () => {
    render(<DeepLearnChat {...baseProps} isStreaming={false} messages={[
      { id: "a1", role: "assistant", kind: "assessment", content: { explanation: "第一段反馈" } },
      { id: "a2", role: "assistant", kind: "assessment", content: { explanation: "第二段反馈" } },
    ]} />);

    expect(screen.getByText("评估反馈 1")).toBeInTheDocument();
    expect(screen.getByText("评估反馈 2")).toBeInTheDocument();
  });

  it("shows a dedicated note generation state instead of mentor thinking", () => {
    render(<DeepLearnChat {...baseProps} isStreaming isGeneratingNote messages={[]} />);

    expect(screen.getAllByText("检测已完成，正在生成学习笔记").length).toBeGreaterThan(0);
    expect(screen.getByText(/不需要继续答题/)).toBeInTheDocument();
    expect(screen.queryByPlaceholderText("导师正在思考...")).not.toBeInTheDocument();
  });
});
