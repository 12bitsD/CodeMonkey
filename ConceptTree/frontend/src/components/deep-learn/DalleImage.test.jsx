import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import DalleImage from "./DalleImage.jsx";
import { LanguageProvider } from "../../contexts/LanguageContext.jsx";

describe("DalleImage", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it(
    "keeps showing the pending state during a normal 91-second generation",
    () => {
      vi.useFakeTimers();

      render(
        <LanguageProvider>
          <DalleImage
            id="image-pending"
            url=""
            reason="Learning concept"
            pending
          />
        </LanguageProvider>,
      );

      act(() => vi.advanceTimersByTime(91000));

      expect(screen.getByText("Creating image...")).toBeInTheDocument();
      const diagram = screen.queryByText("Architecture diagram");
      expect(diagram).not.toBeInTheDocument();
    },
  );

  it("shows a localized failure state without fabricating an architecture diagram", () => {
    render(
      <LanguageProvider>
        <DalleImage id="image-1" url="" reason="Gradient checking" />
      </LanguageProvider>,
    );

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Could not create image");
    expect(screen.queryByText("Architecture diagram")).not.toBeInTheDocument();
    expect(screen.queryByText("Mechanism")).not.toBeInTheDocument();
  });

  it("does not render the internal image-decision reason in the fallback diagram", () => {
    const reason =
      "导数的几何意义——曲面沿不同方向坡度不同，属于 Mermaid 难以表达的" +
      "3D空间关系，且文中明确用了登山类比，符合规则";
    window.localStorage.setItem("concept_tree_language", "zh-CN");

    render(
      <LanguageProvider>
        <DalleImage id="image-2" url="" reason={reason} />
      </LanguageProvider>,
    );

    expect(screen.getByRole("status")).toHaveTextContent("图片生成失败");
    expect(screen.queryByText("架构图")).not.toBeInTheDocument();
    expect(screen.queryByText(reason)).not.toBeInTheDocument();
  });
});
