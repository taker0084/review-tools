#!/usr/bin/env bun
// 使い方: bun src/cli.ts [--repo <path>] [--base <ref>] [--since <days>] [--summary]

import { parseArgs } from "node:util";
import { analyze } from "./core/analyze";
import { repoRoot } from "./core/git";

const { values } = parseArgs({
  options: {
    repo: { type: "string", default: process.cwd() },
    base: { type: "string", default: "HEAD" },
    since: { type: "string", default: "7" },
    summary: { type: "boolean", default: false },
  },
});

const root = await repoRoot(values.repo!);
const report = await analyze(root, { base: values.base!, sinceDays: Number(values.since) });

if (values.summary) {
  for (const f of report.functions) {
    const intent = f.intents.at(-1)?.prompt?.split("\n")[0]?.slice(0, 60) ?? "意図不明";
    console.log(`[${f.status.padEnd(8)}] ${f.file} :: ${f.name}  (${f.intents.length} edits) ← ${intent}`);
  }
} else {
  console.log(JSON.stringify(report, null, 2));
}
