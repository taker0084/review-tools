#!/usr/bin/env bun
// 使い方: bun src/cli.ts [--repo <path>] [--base <ref>] [--since <days>] [--lang en|ja] [--summary]

import { parseArgs } from "node:util";
import { analyze } from "./core/analyze";
import { repoRoot } from "./core/git";
import { MESSAGES, parseLangFlag, type Lang } from "./shared/i18n";

const { values } = parseArgs({
  options: {
    repo: { type: "string", default: process.cwd() },
    base: { type: "string", default: "HEAD" },
    since: { type: "string", default: "7" },
    lang: { type: "string" },
    summary: { type: "boolean", default: false },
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
const report = await analyze(root, { base: values.base!, sinceDays: Number(values.since) });

if (values.summary) {
  for (const f of report.functions) {
    const intent = f.intents.at(-1)?.prompt?.split("\n")[0]?.slice(0, 60) ?? MESSAGES[lang].noIntent;
    console.log(`[${f.status.padEnd(8)}] ${f.file} :: ${f.name}  (${f.intents.length} edits) ← ${intent}`);
  }
} else {
  console.log(JSON.stringify(report, null, 2));
}
