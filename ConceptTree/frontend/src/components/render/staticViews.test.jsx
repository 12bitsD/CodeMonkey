import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import {
  computeAdaptiveGraphLayout,
  computeGraphBounds,
  estimateNodeWidth,
} from "../../utils/graphGeometry";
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

describe("adaptive graph layout for wide labels", () => {
  const wideNodes = [
    { id: "n1", name: "一元函数导数与极限定义" },
    { id: "n2", name: "多元函数偏导数与梯度向量" },
    { id: "n3", name: "多元复合函数链式法则" },
    { id: "n4", name: "神经网络前向传播与计算图" },
    { id: "n5", name: "计算图上的局部梯度回传" },
  ];
  const wideEdges = [
    { from: "n1", to: "n2" },
    { from: "n2", to: "n3" },
    { from: "n3", to: "n5" },
    { from: "n4", to: "n5" },
  ];

  it("estimates CJK labels wider than short ASCII labels", () => {
    expect(estimateNodeWidth("多元函数偏导数与梯度向量")).toBeGreaterThan(
      estimateNodeWidth("Gradient"),
    );
  });

  it("spaces columns by actual node widths and keeps bounds unclipped", () => {
    const positioned = computeAdaptiveGraphLayout(wideNodes, wideEdges, "n5");
    const byId = new Map(positioned.map((n) => [n.id, n]));
    const n2 = byId.get("n2");
    const n3 = byId.get("n3");
    const minGap = n2.x + n2.halfWidth + 40;
    expect(n3.x - n3.halfWidth).toBeGreaterThanOrEqual(minGap);

    const bounds = computeGraphBounds(positioned, 48);
    for (const node of positioned) {
      const left = node.x - node.halfWidth + bounds.offsetX;
      const right = node.x + node.halfWidth + bounds.offsetX;
      expect(left).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(bounds.width);
    }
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

describe("DiagramStaticView long Chinese content", () => {
  it("clamps card titles and overlays labels above nodes", () => {
    const longTitle = "反向传播中链式法则与梯度消失的数学推导过程详解";
    const longSummary = "当网络层数较深且激活函数导数小于 1 时梯度逐层衰减";
    const spec = {
      version: 1,
      title: "长文本测试",
      layout: "flow",
      nodes: [
        {
          id: "a",
          title: longTitle,
          summary: longSummary,
          details: {},
        },
        { id: "b", title: "输出", summary: "结果", details: {} },
      ],
      edges: [
        {
          source: "a",
          target: "b",
          relation: "causes",
          label: "检查数值稳定性",
        },
      ],
    };
    const { container } = render(
      <DiagramStaticView spec={spec} language="zh-CN" />,
    );
    const cardTitle = container.querySelector(
      '[data-testid="diagram-node-a"] [data-testid="diagram-node-title"]',
    );
    expect(cardTitle.className).toContain("line-clamp-2");

    const detail = screen.getByTestId("diagram-detail-a");
    expect(within(detail).getByText(longTitle)).toBeInTheDocument();
    expect(within(detail).getByText(longSummary)).toBeInTheDocument();

    const overlay = screen.getByTestId("diagram-edge-labels");
    expect(
      within(overlay).getByText("检查数值稳定性"),
    ).toBeInTheDocument();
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
