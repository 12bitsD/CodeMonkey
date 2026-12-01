import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { computeGraphBounds } from "../../utils/graphGeometry";
import DiagramStaticView from "./DiagramStaticView";
import GraphStaticView from "./GraphStaticView";
import NoteStaticView from "./NoteStaticView";

const PLAN = {
  title: "反向传播学习路径",
  targetNodeId: "n2",
  nodes: [
    { id: "n1", name: "导数基础", status: "learned" },
    { id: "n2", name: "链式法则", status: "unlearned", isTarget: true },
  ],
  edges: [{ from_node: "n1", to_node: "n2" }],
};

const DIAGRAM_SPEC = {
  version: 1,
  title: "链式法则结构",
  layout: "flow",
  nodes: [
    {
      id: "outer",
      title: "外层函数",
      summary: "对中间变量求导",
      role: "core",
      details: {
        key_points: ["先求外层导数"],
        example: "sin(u)",
        misconception: "漏乘内层",
      },
    },
    {
      id: "inner",
      title: "内层函数",
      summary: "对自变量求导",
      details: {},
    },
  ],
  edges: [
    {
      source: "outer",
      target: "inner",
      relation: "sequence",
      label: "乘以内层导数",
    },
  ],
};

describe("computeGraphBounds", () => {
  it("computes padded bounding box around positioned nodes", () => {
    const nodes = [
      { id: "a", x: 0, y: -100 },
      { id: "b", x: 280, y: 100 },
    ];
    expect(computeGraphBounds(nodes, 50)).toEqual({
      minX: -50,
      minY: -150,
      width: 380,
      height: 300,
      offsetX: 50,
      offsetY: 150,
    });
  });
});

describe("GraphStaticView", () => {
  it("auto-layouts nodes and renders edges without LanguageProvider", () => {
    const { container } = render(
      <GraphStaticView plan={PLAN} language="zh-CN" />,
    );

    expect(screen.getByText("反向传播学习路径")).toBeInTheDocument();
    expect(screen.getByText("导数基础")).toBeInTheDocument();
    expect(screen.getByText("链式法则")).toBeInTheDocument();
    const paths = container.querySelectorAll("svg path[stroke]");
    expect(paths.length).toBeGreaterThanOrEqual(2);
    const target = screen.getByTestId("graph-node-n2");
    expect(target.className).toContain("border-teal-500");
  });
});

describe("DiagramStaticView", () => {
  it("renders diagram nodes, edge label, and teaching details", () => {
    render(<DiagramStaticView spec={DIAGRAM_SPEC} language="zh-CN" />);

    expect(screen.getByText("链式法则结构")).toBeInTheDocument();
    const outer = screen.getByTestId("diagram-node-outer");
    expect(within(outer).getByText("外层函数")).toBeInTheDocument();
    expect(screen.getAllByText("乘以内层导数").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("先求外层导数")).toBeInTheDocument();
    expect(screen.getByText("漏乘内层")).toBeInTheDocument();
  });
});

describe("NoteStaticView", () => {
  it("renders title, markdown, and KaTeX formulas", () => {
    const formula =
      "## 核心公式\n\n**复合函数求导**：" +
      "$\\frac{dy}{dx} = \\frac{dy}{du} \\cdot \\frac{du}{dx}$";
    const { container } = render(
      <NoteStaticView
        title="链式法则笔记"
        markdown={formula}
        language="zh-CN"
      />,
    );

    expect(screen.getByText("链式法则笔记")).toBeInTheDocument();
    expect(screen.getByText("核心公式")).toBeInTheDocument();
    expect(screen.getByText("复合函数求导")).toBeInTheDocument();
    expect(container.querySelector(".katex")).not.toBeNull();
  });
});
