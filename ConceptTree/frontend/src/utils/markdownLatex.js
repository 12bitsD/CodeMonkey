const MATRIX_BODY = String.raw`[\s\S]+?`;
const BMATRIX =
  String.raw`\\begin\{?bmatrix\}?` +
  MATRIX_BODY +
  String.raw`\\end\{?bmatrix\}?`;
const PMATRIX =
  String.raw`\\begin\{?pmatrix\}?` +
  MATRIX_BODY +
  String.raw`\\end\{?pmatrix\}?`;
const SYMBOL = String.raw`[A-Za-z][A-Za-z0-9_]*`;
const TEX_ATOM =
  String.raw`(?:\\[A-Za-z]+(?:\{[^}]*\})?` +
  String.raw`|[A-Za-z0-9_.+\-*/^{}()[\]\\]+)`;
const TEX_OP = String.raw`(?:[+\-*/<>]=?|→)`;
const EQUATION =
  String.raw`${SYMBOL}(?:'?\([^\n)]{1,32}\))?\s*=\s*${TEX_ATOM}` +
  String.raw`(?:\s*${TEX_OP}\s*${TEX_ATOM})*`;
const TEX_COMMANDS =
  "det|mathbf|mathrm|mathbb|frac|sqrt|mu|lambda|min|max|in|top|" +
  "leq?|geq?|cdot|times|nabla";
const COMMAND_EXPR =
  String.raw`\\(?:${TEX_COMMANDS})(?:\{[^}]*\})?` +
  String.raw`(?:(?:\s*[A-Za-z0-9()[\]{}_^+\-=<>|,.&]+|\\[A-Za-z]+(?:\{[^}]*\})?)+)?`;
export const LATEX_PATTERN = new RegExp(
  [
    `${SYMBOL}\\s*=\\s*${BMATRIX}`,
    `${SYMBOL}\\s*=\\s*${PMATRIX}`,
    BMATRIX,
    PMATRIX,
    EQUATION,
    COMMAND_EXPR,
  ].join("|"),
  "g",
);

export function sanitizeLatex(input) {
  return String(input || "")
    .trim()
    .replace(/^\\\(/, "")
    .replace(/\\\)$/, "")
    .replace(/^\\\[/, "")
    .replace(/\\\]$/, "")
    .replace(/^\$\$/, "")
    .replace(/\$\$$/, "")
    .replace(/\\beginbmatrix/g, "\\begin{bmatrix}")
    .replace(/\\endbmatrix/g, "\\end{bmatrix}")
    .replace(/\\beginpmatrix/g, "\\begin{pmatrix}")
    .replace(/\\endpmatrix/g, "\\end{pmatrix}")
    .replace(/\/\/\s*(.*?)\s*\/\//g, "\\|$1\\|")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeLatex(input) {
  return String(input || "")
    .replace(/\\left/g, "")
    .replace(/\\right/g, "")
    .replace(/\\begin\{?bmatrix\}?/g, "[")
    .replace(/\\end\{?bmatrix\}?/g, "]")
    .replace(/\\begin\{?pmatrix\}?/g, "(")
    .replace(/\\end\{?pmatrix\}?/g, ")")
    .replace(/\\mathbf\{([^}]+)\}/g, "$1")
    .replace(/\\mathrm\{([^}]+)\}/g, "$1")
    .replace(/\\mathbb\{R\}/g, "R")
    .replace(/\^\\top/g, "^T")
    .replace(/\\top/g, "^T")
    .replace(/\\mu/g, "mu")
    .replace(/\\lambda/g, "lambda")
    .replace(/\\det/g, "det")
    .replace(/\\min/g, "min")
    .replace(/\\max/g, "max")
    .replace(/\\in/g, "in")
    .replace(/\\geq?/g, ">=")
    .replace(/\\leq?/g, "<=")
    .replace(/\\cdot/g, "*")
    .replace(/\\times/g, "x")
    .replace(/\\nabla/g, "grad")
    .replace(/\\\|/g, "||")
    .replace(/\\\(/g, "")
    .replace(/\\\)/g, "")
    .replace(/\\\[/g, "")
    .replace(/\\\]/g, "")
    .replace(/\^\{([^}]+)\}/g, "^$1")
    .replace(/\^\^/g, "^")
    .replace(/_\{([^}]+)\}/g, "_$1")
    .replace(/\{([^{}]+)\}/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

