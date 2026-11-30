const TABLE_DIVIDER = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/;

function tryParseCodeBlock(lines, i) {
  const codeStart = lines[i].trim().match(/^```(\w+)?$/);
  if (!codeStart) {
    return null;
  }
  const content = [];
  let pos = i + 1;
  while (pos < lines.length && !lines[pos].trim().startsWith("```")) {
    content.push(lines[pos]);
    pos += 1;
  }
  if (pos < lines.length) {
    pos += 1;
  }
  return {
    block: {
      type: "code",
      language: codeStart[1] || "",
      content: content.join("\n"),
    },
    next: pos,
  };
}

function tryParseMathBlock(lines, i) {
  const trimmed = lines[i].trim();
  if (trimmed !== "\\[" && trimmed !== "$$") {
    const oneLine =
      trimmed.match(/^\\\[(.+)\\\]$/) || trimmed.match(/^\$\$(.+)\$\$$/);
    if (!oneLine) {
      return null;
    }
    return {
      block: { type: "math", content: oneLine[1] },
      next: i + 1,
    };
  }
  const closeToken = trimmed === "\\[" ? "\\]" : "$$";
  const content = [];
  let pos = i + 1;
  while (pos < lines.length && lines[pos].trim() !== closeToken) {
    content.push(lines[pos]);
    pos += 1;
  }
  if (pos < lines.length) {
    pos += 1;
  }
  return {
    block: { type: "math", content: content.join(" ") },
    next: pos,
  };
}

const splitTableRow = (row) =>
  row
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());

function tryParseTable(lines, i) {
  const isTable =
    lines[i].trim().includes("|") &&
    i + 1 < lines.length &&
    TABLE_DIVIDER.test(lines[i + 1]);
  if (!isTable) {
    return null;
  }
  const headers = splitTableRow(lines[i]);
  const rows = [];
  let pos = i + 2;
  while (pos < lines.length && lines[pos].trim().includes("|")) {
    rows.push(splitTableRow(lines[pos]));
    pos += 1;
  }
  return { block: { type: "table", headers, rows }, next: pos };
}

function tryParseHeading(lines, i) {
  const match = lines[i].trim().match(/^(#{1,6})\s+(.+)$/);
  if (!match) {
    return null;
  }
  return {
    block: { type: "heading", level: match[1].length, content: match[2] },
    next: i + 1,
  };
}

function tryParsePrefixedLines(lines, i, rule) {
  if (!rule.match.test(lines[i].trim())) {
    return null;
  }
  const items = [];
  let pos = i;
  while (pos < lines.length && rule.match.test(lines[pos].trim())) {
    items.push(lines[pos].trim().replace(rule.strip, ""));
    pos += 1;
  }
  return { block: rule.build(items), next: pos };
}

const BLOCKQUOTE_PATTERN = /^>/;
const UL_PATTERN = /^[-*+]\s+/;
const OL_PATTERN = /^\d+\.\s+/;

const PREFIXED_BLOCK_RULES = [
  {
    match: BLOCKQUOTE_PATTERN,
    strip: /^>\s?/,
    build: (items) => ({ type: "blockquote", content: items.join(" ") }),
  },
  {
    match: UL_PATTERN,
    strip: UL_PATTERN,
    build: (items) => ({ type: "list", ordered: false, items }),
  },
  {
    match: OL_PATTERN,
    strip: OL_PATTERN,
    build: (items) => ({ type: "list", ordered: true, items }),
  },
];

const BLOCK_PARSERS = [
  tryParseCodeBlock,
  tryParseMathBlock,
  tryParseTable,
  tryParseHeading,
  ...PREFIXED_BLOCK_RULES.map(
    (rule) => (lines, i) => tryParsePrefixedLines(lines, i, rule),
  ),
];

const isSpecialLine = (current) =>
  !current ||
  current.startsWith("```") ||
  current === "\\[" ||
  current === "$$" ||
  /^\\\[.+\\\]$/.test(current) ||
  /^\$\$.+\$\$$/.test(current) ||
  BLOCKQUOTE_PATTERN.test(current) ||
  /^#{1,6}\s+/.test(current) ||
  UL_PATTERN.test(current) ||
  OL_PATTERN.test(current);

function parseParagraph(lines, i) {
  const paragraph = [];
  let pos = i;
  while (pos < lines.length && !isSpecialLine(lines[pos].trim())) {
    paragraph.push(lines[pos].trim());
    pos += 1;
  }
  return {
    block: { type: "paragraph", content: paragraph.join(" ") },
    next: pos,
  };
}

export function parseBlocks(markdown) {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    if (!lines[i].trim()) {
      i += 1;
      continue;
    }
    let parsed = null;
    for (const parser of BLOCK_PARSERS) {
      parsed = parser(lines, i);
      if (parsed) {
        break;
      }
    }
    const result = parsed || parseParagraph(lines, i);
    blocks.push(result.block);
    i = result.next;
  }

  return blocks;
}

