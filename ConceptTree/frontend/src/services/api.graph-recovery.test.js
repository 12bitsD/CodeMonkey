import { beforeEach, describe, expect, it, vi } from "vitest";

const { aiApi } = await import("./api.js");

describe("graph generation recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("localStorage", {
      getItem: vi.fn(() => null),
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });
  });

  it("forwards operation and checkpoint ids and returns the run id", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ "X-Run-ID": "run-1" }),
      body: new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('data: {"type":"done","data":{}}\n\n'));
          controller.close();
        },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await aiApi.generateV2(
      "goal",
      "goal",
      "apply",
      null,
      {},
      null,
      { operationId: "run-1", lastEventId: 4 },
    );

    const [, options] = fetchMock.mock.calls[0];
    expect(options.headers["X-Run-ID"]).toBe("run-1");
    expect(options.headers["Last-Event-ID"]).toBe("4");
    expect(result.runId).toBe("run-1");
  });

  it("assembles graph content, integration revisions, and sequence checkpoints", async () => {
    const events = [
      { type: "skeleton", seq: 1, data: { nodes: [{ id: "n1", name: "Node", domain: "Theory" }], edges: [], targetNodeId: "n1" } },
      { type: "node_ready", seq: 2, data: { node_id: "n1", why: "Why", what: ["A", "B"], mastery: ["Explain"], prompt: "Ask", resources: [] } },
      { type: "integration_done", seq: 3, data: { revised_nodes: [{ node_id: "n1", what: ["A"] }] } },
      { type: "done", seq: 4, data: {} },
    ];
    const checkpoints = [];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ "X-Run-ID": "run-1" }),
      body: new ReadableStream({
        start(controller) {
          for (const event of events) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
          controller.close();
        },
      }),
    }));

    const result = await aiApi.generateV2("goal", "goal", "apply", null, {
      onEvent: (_event, state, lastEventId) => checkpoints.push({ state, lastEventId }),
    });

    expect(result.nodes).toEqual([expect.objectContaining({ id: "n1", why: "Why", what: ["A"] })]);
    expect(result.targetNodeId).toBe("n1");
    expect(result.lastEventId).toBe(4);
    expect(checkpoints.at(-1).state.received).toBe(1);
  });

  it("ignores legacy node errors without a node id", async () => {
    const events = [
      { type: "skeleton", seq: 1, data: { nodes: [{ id: "n1", name: "Node" }], edges: [], targetNodeId: "n1" } },
      { type: "node_error", seq: 2, data: { message: "validation failed" } },
      { type: "done", seq: 3, data: {} },
    ];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers(),
      body: new ReadableStream({
        start(controller) {
          for (const event of events) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
          controller.close();
        },
      }),
    }));

    const result = await aiApi.generateV2("goal", "goal", "apply");

    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0]).toMatchObject({ id: "n1", name: "Node" });
    expect(result.nodes.some((node) => node.id == null)).toBe(false);
  });

  it("deduplicates replayed events and keeps failed nodes in the final graph", async () => {
    const events = [
      { type: "skeleton", seq: 1, data: { nodes: [{ id: "n1", name: "Node" }], edges: [], targetNodeId: "n1" } },
      { type: "node_error", seq: 2, data: { node_id: "n1", message: "failed" } },
      { type: "node_error", seq: 2, data: { node_id: "n1", message: "failed" } },
      { type: "done", seq: 3, data: {} },
    ];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers(),
      body: new ReadableStream({
        start(controller) {
          for (const event of events) controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`));
          controller.close();
        },
      }),
    }));

    const result = await aiApi.generateV2("goal", "goal", "apply");

    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].generationError).toBe("failed");
  });
});
