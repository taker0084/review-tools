// HTTP API を、偽の依存を渡した実サーバーで確かめる。

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createRoutes, type ApiDeps } from "../src/http/routes";
import type { FunctionChange, Report } from "../src/shared/types";

const ROOT = "/repo";
const fn: FunctionChange = { file: "a.ts", name: "f", status: "modified", line: 3, diff: "+x", intents: [] };
const report: Report = { root: ROOT, base: "HEAD", generatedAt: "t", functions: [fn] };

let opened: [string, number | undefined][] = [];
let interpretCalls = 0;
let interpretLangs: string[] = [];
let getLangs: string[] = [];
let askCalls: { name: string; selection: string; question: string; mode: string; lang: string }[] = [];
let aborted = false;
let server: ReturnType<typeof Bun.serve>;
let url: string;

const deps: ApiDeps = {
  root: ROOT,
  lang: "ja",
  analyze: async () => report,
  interpreter: {
    get: async (_f, lang) => {
      getLangs.push(lang);
      return null;
    },
    interpret: async (f, lang) => {
      interpretCalls++;
      interpretLangs.push(lang);
      if (f.name === "boom") throw new Error("claude failed");
      return `解釈 of ${f.name}`;
    },
  },
  openInEditor: (abs, line) => opened.push([abs, line]),
  ask: async function* ({ fn, selection, question, mode, lang }, signal) {
    askCalls.push({ name: fn.name, selection, question, mode, lang });
    yield { type: "tool", name: "Read" };
    yield { type: "text", text: "答え" };
    if (question === "boom") throw new Error("claude failed");
    if (question === "slow") {
      await new Promise((resolve) => signal.addEventListener("abort", resolve));
      aborted = true;
      return;
    }
    yield { type: "text", text: "です" };
  },
};

beforeAll(() => {
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, routes: createRoutes(deps) });
  url = server.url.origin;
});
afterAll(() => server.stop(true));

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

test("/api/config は表示言語の初期値を返す", async () => {
  const res = await fetch(`${url}/api/config`);
  expect(await res.json()).toEqual({ lang: "ja" });
});

describe("言語の切り替え", () => {
  test("report: ?lang の言語の解釈を添え、その言語を応答に書く。不正・省略なら初期値", async () => {
    getLangs = [];
    expect((await (await fetch(`${url}/api/report?lang=en`)).json()).lang).toBe("en");
    expect(getLangs.length).toBeGreaterThan(0);
    expect(getLangs.every((l) => l === "en")).toBe(true);
    expect((await (await fetch(`${url}/api/report?lang=fr`)).json()).lang).toBe("ja");
    expect((await (await fetch(`${url}/api/report`)).json()).lang).toBe("ja");
  });

  test("interpret / ask: 本文の lang を使い、不正なら初期値", async () => {
    await fetch(`${url}/api/report`);
    interpretLangs = [];
    await post("/api/interpret", { file: "a.ts", name: "f", lang: "en" });
    await post("/api/interpret", { file: "a.ts", name: "f", lang: "xx" });
    expect(interpretLangs).toEqual(["en", "ja"]);

    askCalls = [];
    await (await post("/api/ask", { file: "a.ts", name: "f", selection: "", question: "why?", mode: "fresh", lang: "en" })).text();
    expect(askCalls.map((c) => c.lang)).toEqual(["en"]);
  });
});

describe("/api/report", () => {
  test("レポートにキャッシュ済みの解釈を添えて返す", async () => {
    const body = await (await fetch(url + "/api/report")).json();
    expect(body.functions).toEqual([{ ...fn, interpretation: null }]);
  });
});

describe("/api/open", () => {
  test("リポジトリ内のファイルを指定行で開く", async () => {
    opened = [];
    expect((await post("/api/open", { file: "src/a.ts", line: 3 })).status).toBe(204);
    expect(opened).toEqual([["/repo/src/a.ts", 3]]);
  });

  test("リポジトリ外へのパスは拒否", async () => {
    opened = [];
    expect((await post("/api/open", { file: "../etc/passwd" })).status).toBe(403);
    expect((await post("/api/open", { file: "/etc/passwd" })).status).toBe(403);
    expect(opened).toEqual([]);
  });

  test("別オリジンのブラウザからの依頼は拒否", async () => {
    expect((await post("/api/open", { file: "a.ts" }, { origin: "http://evil.example" })).status).toBe(403);
    expect((await post("/api/open", { file: "a.ts" }, { origin: url })).status).toBe(204);
  });

  test("不正な本文は 400", async () => {
    const res = await fetch(url + "/api/open", { method: "POST", body: "not json" });
    expect(res.status).toBe(400);
  });
});

describe("/api/interpret", () => {
  test("直近のレポートにある関数だけ解釈する（クライアントの差分は使わない）", async () => {
    await fetch(url + "/api/report");
    const res = await post("/api/interpret", { file: "a.ts", name: "f", diff: "+malicious" });
    expect(await res.json()).toEqual({ text: "解釈 of f" });
  });

  test("レポートにない関数は 404 で、Claude を呼ばない", async () => {
    interpretCalls = 0;
    const res = await post("/api/interpret", { file: "a.ts", name: "nope" });
    expect(res.status).toBe(404);
    expect(interpretCalls).toBe(0);
  });

  test("別オリジンからは拒否（課金が発生する操作）", async () => {
    interpretCalls = 0;
    expect((await post("/api/interpret", { file: "a.ts", name: "f" }, { origin: "http://evil.example" })).status).toBe(403);
    expect(interpretCalls).toBe(0);
  });
});

describe("/api/ask", () => {
  const events = async (res: Response) => (await res.text()).trim().split("\n").map((l) => JSON.parse(l));

  test("回答を NDJSON で少しずつ返し、最後に done", async () => {
    await fetch(url + "/api/report");
    askCalls = [];
    const res = await post("/api/ask", { file: "a.ts", name: "f", selection: "+x", question: "なぜ？", mode: "session" });
    expect(res.headers.get("content-type")).toContain("application/x-ndjson");
    expect(await events(res)).toEqual([
      { type: "tool", name: "Read" },
      { type: "text", text: "答え" },
      { type: "text", text: "です" },
      { type: "done" },
    ]);
    expect(askCalls).toEqual([{ name: "f", selection: "+x", question: "なぜ？", mode: "session", lang: "ja" }]);
  });

  test("途中で失敗したら error イベントで終わる", async () => {
    const res = await post("/api/ask", { file: "a.ts", name: "f", selection: "", question: "boom", mode: "fresh" });
    expect((await events(res)).at(-1)).toEqual({ type: "error", error: "claude failed" });
  });

  test("入力の検証: 空の質問・不正なモード・レポートにない関数・別オリジン", async () => {
    askCalls = [];
    expect((await post("/api/ask", { file: "a.ts", name: "f", question: "  ", mode: "fresh" })).status).toBe(400);
    expect((await post("/api/ask", { file: "a.ts", name: "f", question: "q", mode: "write" })).status).toBe(400);
    expect((await post("/api/ask", { file: "a.ts", name: "f", question: "x".repeat(5000), mode: "fresh" })).status).toBe(400);
    expect((await post("/api/ask", { file: "a.ts", name: "nope", question: "q", mode: "fresh" })).status).toBe(404);
    expect((await post("/api/ask", { file: "a.ts", name: "f", question: "q", mode: "fresh" }, { origin: "http://evil.example" })).status).toBe(403);
    expect(askCalls).toEqual([]);
  });

  test("ブラウザが接続を切ったら Claude への問い合わせも中断する", async () => {
    aborted = false;
    const ctrl = new AbortController();
    const res = await fetch(url + "/api/ask", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file: "a.ts", name: "f", selection: "", question: "slow", mode: "fresh" }),
      signal: ctrl.signal,
    });
    const reader = res.body!.getReader();
    await reader.read(); // 最初のイベントが届いた
    ctrl.abort();
    for (let i = 0; i < 50 && !aborted; i++) await Bun.sleep(20);
    expect(aborted).toBe(true);
  });
});
