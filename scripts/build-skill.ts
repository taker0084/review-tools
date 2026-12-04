#!/usr/bin/env bun
// 配布用のスキル一式を dist/skill/ に組み立てる（SKILL.md + app/ にアプリのソース）。
// 使い方: bun scripts/build-skill.ts

import { rm } from "node:fs/promises";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const out = join(root, "dist", "skill");

/** app/ に入れるファイル（テスト・ドキュメント・画像は入れない） */
const APP_FILES = ["package.json", "bun.lock", "tsconfig.json", "LICENSE"];

await rm(out, { recursive: true, force: true });

const files: string[] = [];
const copy = async (from: string, to: string) => {
  await Bun.write(join(out, to), Bun.file(join(root, from)));
  files.push(to);
};

await copy("skill/SKILL.md", "SKILL.md");
for (const f of APP_FILES) await copy(f, `app/${f}`);
for await (const f of new Bun.Glob("src/**/*").scan({ cwd: root, onlyFiles: true })) await copy(f, `app/${f}`);

const bytes = (await Promise.all(files.map((f) => Bun.file(join(out, f)).size))).reduce((a, b) => a + b, 0);
console.log(`dist/skill: ${files.length} files, ${(bytes / 1024).toFixed(1)} KiB`);
