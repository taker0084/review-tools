import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Markdown } from "../src/ui/components/Markdown";

const html = (text: string) => renderToStaticMarkup(<Markdown text={text} />);

describe("Markdown", () => {
  test("太字・インラインコード・箇条書きを整形する", () => {
    const out = html("**重要**: `find` を使う\n\n- 一つ目\n- 二つ目");
    expect(out).toContain("<strong>重要</strong>");
    expect(out).toContain("<code>find</code>");
    expect(out).toContain("<li>一つ目</li>");
  });

  test("コードブロックと表（GFM）", () => {
    expect(html("```ts\nconst x = 1;\n```")).toContain("<pre><code");
    expect(html("| a | b |\n|---|---|\n| 1 | 2 |")).toContain("<table>");
  });

  test("Claude の出力に含まれる生の HTML は実行せず文字として出す", () => {
    const out = html('説明 <img src=x onerror="alert(1)"> <script>alert(1)</script>');
    expect(out).not.toContain("<img");
    expect(out).not.toContain("<script");
  });

  test("javascript: のリンクは無効化し、通常のリンクは別タブで開く", () => {
    expect(html("[x](javascript:alert(1))")).not.toContain("javascript:");
    const out = html("[docs](https://example.com)");
    expect(out).toContain('href="https://example.com"');
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noreferrer noopener"');
  });

  test("書きかけ（ストリーミング途中）の Markdown でも壊れない", () => {
    expect(() => html("**途中で切れた")).not.toThrow();
    expect(() => html("```ts\nconst x =")).not.toThrow();
  });
});
