// tree-sitter でソースから関数（メソッド含む）の範囲と修飾名を取り出す。

import { Language, Parser, type Node } from "web-tree-sitter";

export interface FunctionSpan {
  /** 例: "Server.handle", "outer.inner" */
  name: string;
  /** 1 始まり、両端含む */
  startLine: number;
  endLine: number;
}

type LangId = "typescript" | "tsx" | "javascript" | "go" | "python" | "rust";

const EXT: Record<string, LangId> = {
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "tsx",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  go: "go",
  py: "python",
  rs: "rust",
};

const WASM: Record<LangId, string> = {
  typescript: "tree-sitter-typescript/tree-sitter-typescript.wasm",
  tsx: "tree-sitter-typescript/tree-sitter-tsx.wasm",
  javascript: "tree-sitter-javascript/tree-sitter-javascript.wasm",
  go: "tree-sitter-go/tree-sitter-go.wasm",
  python: "tree-sitter-python/tree-sitter-python.wasm",
  rust: "tree-sitter-rust/tree-sitter-rust.wasm",
};

/** 関数として扱うノード */
const FUNCTION_TYPES = new Set([
  "function_declaration",
  "generator_function_declaration",
  "method_definition",
  "method_declaration", // go
  "function_definition", // python
  "function_item", // rust
]);

/** 名前の接頭辞になる入れ物 */
const CONTAINER_TYPES = new Set([
  "class_declaration",
  "abstract_class_declaration",
  "class_definition", // python
  "impl_item", // rust
  "trait_item", // rust
]);

let initialized: Promise<void> | null = null;
const languages = new Map<LangId, Promise<Language>>();

export function languageOf(path: string): LangId | null {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  return EXT[ext] ?? null;
}

async function loadLanguage(id: LangId): Promise<Language> {
  initialized ??= Parser.init();
  await initialized;
  let lang = languages.get(id);
  if (!lang) {
    // ファイルの置き場所に依存しないよう、パッケージ名から解決する
    lang = Language.load(Bun.resolveSync(WASM[id], import.meta.dir));
    languages.set(id, lang);
  }
  return lang;
}

/** 関数ノードなら自身の名前を返す。無名関数・関数でないノードは null。 */
function functionName(node: Node): string | null {
  if (FUNCTION_TYPES.has(node.type)) {
    const name = node.childForFieldName("name")?.text ?? null;
    if (node.type === "method_declaration") {
      // Go: func (s *Server) Handle() → Server.Handle
      const recv = node.childForFieldName("receiver")?.text ?? "";
      const type = /(\w+)(?:\[[^\]]*\])?\s*\)\s*$/.exec(recv)?.[1];
      return type ? `${type}.${name}` : name;
    }
    return name;
  }
  // const foo = () => {} / const foo = function () {}
  if (node.type === "variable_declarator") {
    const value = node.childForFieldName("value");
    if (value && (value.type === "arrow_function" || value.type === "function_expression")) {
      return node.childForFieldName("name")?.text ?? null;
    }
  }
  return null;
}

function containerName(node: Node): string | null {
  if (!CONTAINER_TYPES.has(node.type)) return null;
  if (node.type === "impl_item") return node.childForFieldName("type")?.text ?? null;
  return node.childForFieldName("name")?.text ?? null;
}

/** 範囲は Python のデコレータを含める */
function outerNode(node: Node): Node {
  return node.parent?.type === "decorated_definition" ? node.parent : node;
}

export async function extractFunctions(path: string, source: string): Promise<FunctionSpan[]> {
  const id = languageOf(path);
  if (!id) return [];
  const language = await loadLanguage(id);
  const parser = new Parser();
  parser.setLanguage(language);
  const tree = parser.parse(source);
  if (!tree) return [];

  const spans: FunctionSpan[] = [];
  const walk = (node: Node, prefix: string[]) => {
    const fn = functionName(node);
    const container = fn ? null : containerName(node);
    if (fn) {
      const outer = outerNode(node);
      spans.push({
        name: [...prefix, fn].join("."),
        startLine: outer.startPosition.row + 1,
        endLine: outer.endPosition.row + 1,
      });
    }
    const next = fn ? [...prefix, fn] : container ? [...prefix, container] : prefix;
    for (const child of node.namedChildren) if (child) walk(child, next);
  };
  walk(tree.rootNode, []);
  tree.delete();
  parser.delete();
  return spans;
}

/** その行を含む最も内側の関数 */
export function innermostAt(spans: FunctionSpan[], line: number): FunctionSpan | null {
  let best: FunctionSpan | null = null;
  for (const s of spans) {
    if (s.startLine <= line && line <= s.endLine) {
      if (!best || s.endLine - s.startLine < best.endLine - best.startLine) best = s;
    }
  }
  return best;
}
