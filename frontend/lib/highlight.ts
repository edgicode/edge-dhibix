// Lightweight, dependency-free syntax highlighter for the file editor.
// It tokenises text with one combined regex per language family and returns
// plain tokens; the editor renders them as spans behind a transparent textarea.

export type TokenKind = "comment" | "string" | "number" | "keyword" | "key" | "tag" | "plain";
export type Token = { kind: TokenKind; text: string };
export type Lang = "c" | "hash" | "markup" | "ini" | "yaml" | "json" | "sql" | "css" | "none";

const KEYWORDS: Record<string, string[]> = {
  c: ["break", "case", "catch", "class", "const", "continue", "default", "defer", "delete", "do", "else", "enum", "export", "extends",
    "false", "finally", "for", "func", "function", "go", "if", "impl", "import", "in", "interface", "let", "match", "mut", "new", "nil",
    "null", "package", "pub", "return", "self", "static", "struct", "switch", "this", "throw", "true", "try", "type", "typeof", "undefined",
    "use", "var", "void", "while", "async", "await", "yield", "fn", "echo", "public", "private", "protected", "namespace", "require"],
  hash: ["if", "then", "else", "elif", "fi", "for", "while", "do", "done", "case", "esac", "function", "return", "in", "export", "local",
    "def", "class", "import", "from", "as", "with", "try", "except", "finally", "raise", "lambda", "pass", "None", "True", "False",
    "and", "or", "not", "is", "yield", "async", "await", "end", "module", "require", "server", "location", "listen", "include"],
  sql: ["select", "from", "where", "insert", "into", "values", "update", "set", "delete", "create", "table", "alter", "drop", "index",
    "primary", "key", "foreign", "references", "not", "null", "and", "or", "join", "left", "right", "inner", "on", "group", "by",
    "order", "limit", "as", "default", "unique", "if", "exists", "begin", "commit", "returning", "text", "integer", "bigint", "boolean"],
};

export function langFor(name: string): Lang {
  const n = name.toLowerCase();
  const ext = n.includes(".") ? n.split(".").pop()! : n;
  if (/^(js|mjs|cjs|ts|tsx|jsx|go|rs|java|c|h|cpp|hpp|cs|php|swift|kt|scala|dart)$/.test(ext)) return "c";
  if (/^(sh|bash|zsh|py|rb|pl|conf|service|socket|timer|env|gitignore|dockerignore|htaccess|dockerfile|makefile|tf)$/.test(ext) || n === "dockerfile" || n === "makefile") return "hash";
  if (/^(html?|xml|svg|vue)$/.test(ext)) return "markup";
  if (/^(ini|cfg|toml|properties|cnf)$/.test(ext)) return "ini";
  if (/^ya?ml$/.test(ext)) return "yaml";
  if (ext === "json" || ext === "lock") return "json";
  if (ext === "sql") return "sql";
  if (/^(css|scss|less)$/.test(ext)) return "css";
  return "none";
}

const STR = String.raw`"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'`;
const NUM = String.raw`\b(?:0x[0-9a-fA-F]+|\d+(?:\.\d+)?)\b`;
const WORD = String.raw`[A-Za-z_$][\w$]*`;

const PATTERNS: Record<Exclude<Lang, "none">, RegExp> = {
  c: new RegExp(String.raw`(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|(${STR}|\`(?:[^\`\\]|\\.)*\`)|(${NUM})|(${WORD})`, "g"),
  hash: new RegExp(String.raw`(#[^\n]*)|(${STR})|(${NUM})|(${WORD})`, "g"),
  sql: new RegExp(String.raw`(--[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|(${STR})|(${NUM})|(${WORD})`, "g"),
  css: new RegExp(String.raw`(\/\*[\s\S]*?(?:\*\/|$))|(${STR})|(-?\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|s|ms)?\b|#[0-9a-fA-F]{3,8}\b)|([\w-]+(?=\s*:))`, "g"),
  markup: new RegExp(String.raw`(<!--[\s\S]*?(?:-->|$))|(${STR})|((?!))|(<\/?[\w:-]+|\/?>)`, "g"),
  ini: new RegExp(String.raw`(^[ \t]*[;#][^\n]*)|(${STR})|(${NUM})|(^[ \t]*\[[^\]\n]*\]|^[ \t]*[\w.-]+(?=[ \t]*[=:]))`, "gm"),
  yaml: new RegExp(String.raw`((?:^|[ \t])#[^\n]*)|(${STR})|(${NUM}|\b(?:true|false|null|yes|no)\b)|(^[ \t-]*[\w.\-/"']+(?=[ \t]*:(?:\s|$)))`, "gm"),
  json: new RegExp(String.raw`((?!))|("(?:[^"\\\n]|\\.)*"(?=\s*:))|(${STR}|${NUM}|\b(?:true|false|null)\b)|((?!))`, "g"),
};

/** Highlighting is skipped above this size to keep typing responsive. */
export const HIGHLIGHT_LIMIT = 200_000;

export function tokenize(text: string, lang: Lang): Token[] {
  if (lang === "none" || text.length > HIGHLIGHT_LIMIT) return [{ kind: "plain", text }];
  const re = new RegExp(PATTERNS[lang].source, PATTERNS[lang].flags);
  const kw = new Set(KEYWORDS[lang] ?? []);
  const out: Token[] = [];
  let last = 0;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0] === "") { re.lastIndex++; continue; }
    if (m.index > last) out.push({ kind: "plain", text: text.slice(last, m.index) });
    let kind: TokenKind = "plain";
    if (m[1]) kind = "comment";
    else if (m[2]) kind = lang === "json" ? "key" : "string";
    else if (m[3]) kind = lang === "json" ? "string" : "number";
    else if (m[4]) {
      if (lang === "c" || lang === "hash") kind = kw.has(m[4]) ? "keyword" : "plain";
      else if (lang === "sql") kind = kw.has(m[4].toLowerCase()) ? "keyword" : "plain";
      else if (lang === "markup") kind = "tag";
      else kind = "key";
    }
    out.push({ kind, text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ kind: "plain", text: text.slice(last) });
  return out;
}

const IMAGE_MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", ico: "image/x-icon", bmp: "image/bmp", avif: "image/avif",
};
/** MIME type for previewable images, or null. */
export function imageMime(name: string): string | null {
  const ext = name.toLowerCase().split(".").pop() || "";
  return name.includes(".") ? IMAGE_MIME[ext] ?? null : null;
}

const ARCHIVE_RE = /\.(zip|tar|tar\.gz|tgz)$/i;
export const isArchiveName = (name: string) => ARCHIVE_RE.test(name);
/** Folder name an archive extracts into by default ("site.tar.gz" → "site"). */
export const archiveStem = (name: string) => name.replace(ARCHIVE_RE, "") || "extracted";
