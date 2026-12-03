import { describe, expect, test } from "bun:test";
import { extractFunctions, innermostAt, languageOf } from "../src/core/functions";

const names = async (path: string, src: string) => (await extractFunctions(path, src)).map((s) => s.name);

describe("extractFunctions", () => {
  test("TypeScript: 関数宣言・クラスのメソッド・アロー関数の変数", async () => {
    const src = `
export function top() {}
class Cart {
  add(x: number) { return x; }
}
const arrow = () => 1;
const fnExpr = function () {};
const notFn = 42;
`;
    expect(await names("a.ts", src)).toEqual(["top", "Cart.add", "arrow", "fnExpr"]);
  });

  test("TSX も解析できる", async () => {
    expect(await names("a.tsx", "export function View() { return <div />; }")).toEqual(["View"]);
  });

  test("Go: メソッドはレシーバーの型名を付ける（ポインタ・ジェネリクス）", async () => {
    const src = `package main
func main() {}
func (s *Server) Start() error { return nil }
func (l List[T]) Len() int { return 0 }
`;
    expect(await names("a.go", src)).toEqual(["main", "Server.Start", "List.Len"]);
  });

  test("Python: クラスのメソッドと入れ子の関数。範囲はデコレータを含む", async () => {
    const src = `class Cart:
    @property
    def total(self):
        def helper():
            return 1
        return helper()
`;
    const spans = await extractFunctions("a.py", src);
    expect(spans.map((s) => s.name)).toEqual(["Cart.total", "Cart.total.helper"]);
    expect(spans[0]).toMatchObject({ startLine: 2, endLine: 6 });
  });

  test("Rust: impl のメソッドは型名を付ける", async () => {
    const src = `fn free() {}
impl Counter {
    fn inc(&mut self) {}
}
`;
    expect(await names("a.rs", src)).toEqual(["free", "Counter.inc"]);
  });

  test("対応していない言語は空", async () => {
    expect(await extractFunctions("README.md", "# hi")).toEqual([]);
    expect(languageOf("Makefile")).toBeNull();
  });
});

describe("innermostAt", () => {
  const spans = [
    { name: "outer", startLine: 1, endLine: 10 },
    { name: "outer.inner", startLine: 3, endLine: 5 },
  ];
  test("その行を含む最も内側の関数", () => {
    expect(innermostAt(spans, 4)?.name).toBe("outer.inner");
    expect(innermostAt(spans, 8)?.name).toBe("outer");
  });
  test("どの関数にも含まれなければ null", () => {
    expect(innermostAt(spans, 11)).toBeNull();
  });
});
