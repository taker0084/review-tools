// HTTP API。ロジックは依存として受け取り、ここでは入力の検証と応答の組み立てだけを行う。

import { resolve, sep } from "node:path";
import { isLang, type Lang } from "../shared/i18n";
import type { ApiConfig, ApiReport, AskEvent, AskMode, FunctionChange, Report } from "../shared/types";

export interface ApiDeps {
  /** 対象リポジトリの絶対パス */
  root: string;
  /** 依頼に lang がない（不正な）ときに使う言語。画面は依頼ごとに常に lang を送る */
  lang: Lang;
  analyze: () => Promise<Report>;
  interpreter: {
    get(f: FunctionChange, lang: Lang): Promise<string | null>;
    interpret(f: FunctionChange, lang: Lang): Promise<string>;
  };
  openInEditor: (absPath: string, line?: number) => void;
  /** 質問への回答を少しずつ返す（失敗は例外） */
  ask: (
    input: { fn: FunctionChange; selection: string; question: string; mode: AskMode; lang: Lang },
    signal: AbortSignal,
  ) => AsyncIterable<{ type: "text"; text: string } | { type: "tool"; name: string }>;
}

const MAX_QUESTION_CHARS = 4000;
const MAX_SELECTION_CHARS = 50_000;

/** 他のサイトから叩かれないよう、ブラウザからの POST は同一オリジンのみ受け付ける */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // ブラウザ以外（curl 等）。127.0.0.1 にしか bind しない前提
  try {
    return new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}

const forbidden = () => new Response("forbidden", { status: 403 });

async function jsonBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function createRoutes(deps: ApiDeps) {
  /** 依頼に付いてきた言語。なければ（不正なら）初期値 */
  const langOf = (v: unknown): Lang => (isLang(v) ? v : deps.lang);

  /** 直近に返したレポート。解釈の依頼はここから関数を引く（クライアントの送る差分は信用しない） */
  let latest: Report | null = null;

  return {
    "/api/config": {
      GET: () => Response.json({ lang: deps.lang } satisfies ApiConfig),
    },

    "/api/report": {
      GET: async (req: Request) => {
        const lang = langOf(new URL(req.url).searchParams.get("lang"));
        try {
          latest = await deps.analyze();
          const body: ApiReport = {
            ...latest,
            lang,
            functions: await Promise.all(
              latest.functions.map(async (f) => ({ ...f, interpretation: await deps.interpreter.get(f, lang) })),
            ),
          };
          return Response.json(body);
        } catch (e) {
          return Response.json({ error: String(e) }, { status: 500 });
        }
      },
    },

    "/api/open": {
      POST: async (req: Request) => {
        if (!sameOrigin(req)) return forbidden();
        const body = await jsonBody(req);
        if (typeof body?.file !== "string") return new Response("bad request", { status: 400 });
        const abs = resolve(deps.root, body.file);
        if (!abs.startsWith(deps.root + sep)) return forbidden();
        deps.openInEditor(abs, typeof body.line === "number" && body.line > 0 ? body.line : undefined);
        return new Response(null, { status: 204 });
      },
    },

    "/api/interpret": {
      POST: async (req: Request) => {
        if (!sameOrigin(req)) return forbidden();
        const body = await jsonBody(req);
        const f = latest?.functions.find((x) => x.file === body?.file && x.name === body?.name);
        if (!f) return Response.json({ error: "not found (report is stale?)" }, { status: 404 });
        try {
          return Response.json({ text: await deps.interpreter.interpret(f, langOf(body?.lang)) });
        } catch (e) {
          return Response.json({ error: String(e) }, { status: 502 });
        }
      },
    },

    "/api/ask": {
      POST: async (req: Request) => {
        if (!sameOrigin(req)) return forbidden();
        const body = await jsonBody(req);
        const question = typeof body?.question === "string" ? body.question.trim() : "";
        const selection = typeof body?.selection === "string" ? body.selection : "";
        const mode = body?.mode;
        if (!question || question.length > MAX_QUESTION_CHARS || selection.length > MAX_SELECTION_CHARS)
          return Response.json({ error: "invalid question or selection" }, { status: 400 });
        if (mode !== "session" && mode !== "fresh") return Response.json({ error: "invalid mode" }, { status: 400 });
        const fn = latest?.functions.find((x) => x.file === body?.file && x.name === body?.name);
        if (!fn) return Response.json({ error: "not found (report is stale?)" }, { status: 404 });

        // ブラウザが接続を切ったら claude も止める
        const abort = new AbortController();
        req.signal.addEventListener("abort", () => abort.abort());
        const encoder = new TextEncoder();
        const line = (ev: AskEvent) => encoder.encode(JSON.stringify(ev) + "\n");

        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            try {
              for await (const ev of deps.ask({ fn, selection, question, mode, lang: langOf(body?.lang) }, abort.signal)) controller.enqueue(line(ev));
              controller.enqueue(line({ type: "done" }));
            } catch (e) {
              if (!abort.signal.aborted) controller.enqueue(line({ type: "error", error: e instanceof Error ? e.message : String(e) }));
            } finally {
              try {
                controller.close();
              } catch {
                // 接続が切れた後は閉じられない
              }
            }
          },
          cancel() {
            abort.abort();
          },
        });
        return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
      },
    },
  };
}
