#!/usr/bin/env bun
// レビュー UI を配信する（依存を組み立てて起動するだけ）。
// 使い方: bun src/server.ts [--repo <path>] [--base <ref>] [--since <days>] [--port <n>] [--lang en|ja] [--cmux]

import { parseArgs } from "node:util";
import { analyze } from "./core/analyze";
import { planAsk } from "./core/ask";
import { claudeStream } from "./core/claude";
import { gitDir, repoRoot } from "./core/git";
import { Interpreter } from "./core/interpret";
import { createRoutes } from "./http/routes";
import { parseLangFlag, type Lang } from "./shared/i18n";
import index from "./ui/index.html";

const { values } = parseArgs({
  options: {
    repo: { type: "string", default: process.cwd() },
    base: { type: "string", default: "HEAD" },
    since: { type: "string", default: "7" },
    port: { type: "string", default: "0" },
    lang: { type: "string" },
    cmux: { type: "boolean", default: false },
  },
});

let lang: Lang;
try {
  lang = parseLangFlag(values.lang, process.env);
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}

const root = await repoRoot(values.repo!);
const base = values.base!;

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(values.port),
  routes: {
    "/": index,
    ...createRoutes({
      root,
      lang,
      analyze: () => analyze(root, { base, sinceDays: Number(values.since) }),
      interpreter: new Interpreter(root, await gitDir(root)),
      openInEditor: (abs, line) =>
        Bun.spawn(["zed", line ? `${abs}:${line}` : abs], { stdout: "ignore", stderr: "ignore" }),
      ask: async function* (input, signal) {
        const { prompt, opts } = planAsk(input, root, input.lang);
        yield* claudeStream(prompt, { ...opts, signal });
      },
    }),
  },
  development: process.env.NODE_ENV !== "production",
});

const url = server.url.href;
console.log(`review-tools: ${url}  (repo: ${root}, base: ${base}, lang: ${lang})`);

if (values.cmux) {
  if (!process.env.CMUX_WORKSPACE_ID) {
    console.warn("--cmux: not running inside cmux, so no browser pane was opened");
  } else {
    Bun.spawn(["cmux", "browser", "open-split", url], { stdout: "ignore", stderr: "inherit" });
  }
}
