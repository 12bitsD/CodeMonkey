import React from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { LATEX_PATTERN, normalizeLatex, sanitizeLatex } from "./markdownLatex";
import { parseBlocks } from "./markdownBlocks";

const SAFE_HREF_PATTERN = /^(https?:|mailto:|#|\/)/i;

const INLINE_TOKEN_PATTERN = new RegExp(
  [
    String.raw`\\\(.+?\\\)`,
    String.raw`\$[^$\n]+\$`,
    "`[^`]+`",
    String.raw`\[[^\]]+\]\([^)]+\)`,
    String.raw`\*\*[^*]+\*\*`,
    "__[^_]+__",
    String.raw`\*[^*]+\*`,
    "_[^_]+_",
  ].join("|"),
  "g",
);


const HEADING_CLASSES = {
  1: "text-base font-semibold text-zinc-900",
  2: "text-sm font-semibold text-zinc-900",
  3: "text-sm font-medium text-zinc-800",
};
const HEADING_TAGS = { 1: "h1", 2: "h2", 3: "h3" };


function MathText({ children, block = false }) {
  const latex = sanitizeLatex(children);
  const fallback = normalizeLatex(latex);
  const html = katex.renderToString(latex, {
    displayMode: block,
    output: "html",
    strict: false,
    throwOnError: false,
    trust: false,
  });

  if (block) {
    return (
      <div
        className={
          "my-3 overflow-x-auto rounded-2xl border border-teal-100 " +
          "bg-white/80 px-4 py-3 text-[15px] leading-7 text-zinc-900"
        }
      >
        <span dangerouslySetInnerHTML={{ __html: html }} />
        <span className="sr-only">{fallback}</span>
      </div>
    );
  }

  return (
    <span className="inline-flex max-w-full align-baseline text-zinc-900">
      <span dangerouslySetInnerHTML={{ __html: html }} />
      <span className="sr-only">{fallback}</span>
    </span>
  );
}

function splitByPattern(text, pattern) {
  const parts = [];
  let lastIndex = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    parts.push(match[0]);
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function splitPlainTextByLatex(text) {
  const parts = [];
  let lastIndex = 0;
  for (const match of text.matchAll(LATEX_PATTERN)) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    parts.push({ math: match[0] });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function renderPlainText(text, keyPrefix) {
  return splitPlainTextByLatex(text).map((part, index) => {
    const key = `${keyPrefix}-plain-${index}`;
    if (typeof part === "string") {
      return <React.Fragment key={key}>{part}</React.Fragment>;
    }
    return <MathText key={key}>{part.math}</MathText>;
  });
}

const isWrappedBy = (segment, start, end) =>
  segment.startsWith(start) && segment.endsWith(end);

function renderLink(segment, key) {
  const linkMatch = segment.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
  if (!linkMatch) {
    return null;
  }
  const [, label, href] = linkMatch;
  const safeHref = href.trim();
  if (!SAFE_HREF_PATTERN.test(safeHref)) {
    return <React.Fragment key={key}>{label}</React.Fragment>;
  }
  return (
    <a
      key={key}
      href={safeHref}
      target="_blank"
      rel="noreferrer"
      className={
        "font-medium text-teal-700 underline decoration-teal-300 " +
        "underline-offset-4 transition-colors hover:text-teal-900"
      }
    >
      {label}
    </a>
  );
}

function renderInlineSegment(segment, key) {
  if (isWrappedBy(segment, "`", "`")) {
    return (
      <code
        key={key}
        className={
          "rounded-md bg-zinc-900/5 px-1.5 py-0.5 " +
          "font-mono text-[0.92em] text-teal-700"
        }
      >
        {normalizeLatex(segment.slice(1, -1))}
      </code>
    );
  }

  if (
    isWrappedBy(segment, "\\(", "\\)") ||
    isWrappedBy(segment, "$", "$")
  ) {
    const content = segment.startsWith("\\(")
      ? segment.slice(2, -2)
      : segment.slice(1, -1);
    return <MathText key={key}>{content}</MathText>;
  }

  const link = renderLink(segment, key);
  if (link) {
    return link;
  }

  if (
    isWrappedBy(segment, "**", "**") ||
    isWrappedBy(segment, "__", "__")
  ) {
    return (
      <strong key={key}>{parseInline(segment.slice(2, -2), key)}</strong>
    );
  }

  if (isWrappedBy(segment, "*", "*") || isWrappedBy(segment, "_", "_")) {
    return <em key={key}>{parseInline(segment.slice(1, -1), key)}</em>;
  }

  return (
    <React.Fragment key={key}>
      {renderPlainText(segment, key)}
    </React.Fragment>
  );
}

function parseInline(text, keyPrefix) {
  return splitByPattern(text, INLINE_TOKEN_PATTERN).map((segment, index) =>
    renderInlineSegment(segment, `${keyPrefix}-${index}`),
  );
}


function renderHeading(block, key) {
  const level = block.level <= 2 ? block.level : 3;
  return React.createElement(
    HEADING_TAGS[level],
    { key, className: HEADING_CLASSES[level] },
    parseInline(block.content, key),
  );
}

function renderList(block, key) {
  const className = block.ordered
    ? "ml-5 list-decimal space-y-2"
    : "ml-5 list-disc space-y-2";
  const items = block.items.map((item, itemIndex) => (
    <li key={`${key}-${itemIndex}`}>
      {parseInline(item, `${key}-${itemIndex}`)}
    </li>
  ));
  return React.createElement(
    block.ordered ? "ol" : "ul",
    { key, className },
    items,
  );
}

function renderTable(block, key) {
  return (
    <div
      key={key}
      className="overflow-x-auto rounded-2xl border border-zinc-200 bg-white"
    >
      <table className="min-w-full border-collapse text-left text-xs">
        <thead className="bg-zinc-50 text-zinc-600">
          <tr>
            {block.headers.map((header, headerIndex) => (
              <th
                key={`${key}-h-${headerIndex}`}
                className="border-b border-zinc-200 px-3 py-2 font-semibold"
              >
                {parseInline(header, `${key}-h-${headerIndex}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {block.rows.map((row, rowIndex) => (
            <tr
              key={`${key}-r-${rowIndex}`}
              className="border-t border-zinc-100"
            >
              {block.headers.map((_, cellIndex) => (
                <td
                  key={`${key}-r-${rowIndex}-${cellIndex}`}
                  className="px-3 py-2 align-top text-zinc-700"
                >
                  {parseInline(
                    row[cellIndex] || "",
                    `${key}-r-${rowIndex}-${cellIndex}`,
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const BLOCK_RENDERERS = {
  heading: renderHeading,
  blockquote: (block, key) => (
    <blockquote
      key={key}
      className={
        "border-l-2 border-teal-200/90 bg-white/75 px-4 py-3 " +
        "italic text-zinc-600"
      }
    >
      {parseInline(block.content, key)}
    </blockquote>
  ),
  code: (block, key) => (
    <pre
      key={key}
      className={
        "max-w-full overflow-x-auto rounded-xl border border-black/[0.08] " +
        "bg-zinc-50 px-4 py-3 text-[12px] leading-6 text-zinc-800 shadow-inner"
      }
    >
      <code
        data-language={block.language || undefined}
        className="bg-transparent p-0 text-inherit"
      >
        {block.content}
      </code>
    </pre>
  ),
  math: (block, key) => (
    <MathText key={key} block>
      {block.content}
    </MathText>
  ),
  list: renderList,
  table: renderTable,
};

export function renderMarkdown(markdown) {
  return parseBlocks(markdown).map((block, index) => {
    const key = `md-block-${index}`;
    const renderer = BLOCK_RENDERERS[block.type];
    if (renderer) {
      return renderer(block, key);
    }
    return (
      <p key={key} className="text-zinc-700">
        {parseInline(block.content, key)}
      </p>
    );
  });
}
