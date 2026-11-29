import { describe, expect, it } from "vitest";
import {
  iterateSseEvents,
  normalizeApiLanguage,
  parseSseLine,
} from "./sseClient";

const encode = (text) => new TextEncoder().encode(text);

const streamFromChunks = (chunks) =>
  new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encode(chunk));
      }
      controller.close();
    },
  });

describe("parseSseLine", () => {
  it("parses data lines and ignores comments or empty payloads", () => {
    expect(parseSseLine('data: {"type":"done"}')).toEqual({ type: "done" });
    expect(parseSseLine(": keep-alive")).toBeNull();
    expect(parseSseLine("data:   ")).toBeNull();
  });
});

describe("iterateSseEvents", () => {
  it("reassembles events split across network chunks", async () => {
    const body = streamFromChunks([
      'data: {"type":"chunk","text":"hel',
      'lo"}\n\nda',
      'ta: {"type":"done"}\n\n',
    ]);
    const events = [];
    for await (const event of iterateSseEvents({ body })) {
      events.push(event);
    }
    expect(events).toEqual([
      { type: "chunk", text: "hello" },
      { type: "done" },
    ]);
  });
});

describe("normalizeApiLanguage", () => {
  it("only passes zh-CN through and defaults others to en-US", () => {
    expect(normalizeApiLanguage("zh-CN")).toBe("zh-CN");
    expect(normalizeApiLanguage("fr")).toBe("en-US");
  });
});
