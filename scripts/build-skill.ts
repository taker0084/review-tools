#!/usr/bin/env bun
// 配布用のスキル（SKILL.md だけ）を dist/skill/ に書き出す。
// SKILL.md はアプリを GitHub のタグから取得し、コミットの SHA で照合する。そのタグと SHA を埋め込む。
// 使い方: bun scripts/build-skill.ts <tag>   （タグは push 済みであること）

import { rm } from "node:fs/promises";
import { join } from "node:path";
import { $ } from "bun";

const tag = process.argv[2];
if (!tag) {
  console.error("usage: bun scripts/build-skill.ts <tag>  (e.g. v1.0.0)");
  process.exit(1);
}

const root = join(import.meta.dir, "..");
const commit = (await $`git -C ${root} rev-parse ${tag}^{commit}`.text()).trim();
// 利用者が取得するのは GitHub のタグなので、push 済みで手元と同じコミットを指しているか確かめる
const remote = (await $`git -C ${root} ls-remote origin refs/tags/${tag} refs/tags/${tag}^{}`.text()).trim();
const remoteCommit = remote.split("\n").at(-1)?.split("\t")[0];
if (remoteCommit !== commit) {
  console.error(`tag ${tag} on origin (${remoteCommit ?? "missing"}) does not match local ${commit}. Push the tag first.`);
  process.exit(1);
}

const template = await Bun.file(join(root, "skill", "SKILL.md")).text();
const skill = template.replaceAll("{{VERSION}}", tag).replaceAll("{{COMMIT}}", commit);
if (/\{\{\w+\}\}/.test(skill)) throw new Error("unfilled placeholder in skill/SKILL.md");

const out = join(root, "dist", "skill");
await rm(out, { recursive: true, force: true });
await Bun.write(join(out, "SKILL.md"), skill);
console.log(`dist/skill/SKILL.md: ${tag} @ ${commit}`);
