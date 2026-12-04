// UI の状態管理。表示（components）と通信（api）の間をつなぐ。

import { useCallback, useEffect, useRef, useState } from "react";
import { fingerprint, keyOf } from "../shared/review";
import type { Lang } from "../shared/i18n";
import type { ApiFunction, ApiReport, AskMode } from "../shared/types";
import { askStream, fetchReport, requestInterpretation } from "./api";

const POLL_MS = 4000;

/** レポートを定期的に取り直す。中身が変わったときだけ再描画する。言語が変わったら取り直す（添える解釈が変わるため） */
export function useReport(lang: Lang) {
  const [report, setReport] = useState<ApiReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const last = useRef("");
  const current = useRef(lang);
  current.current = lang;

  const load = useCallback(async () => {
    try {
      const { report, raw } = await fetchReport(lang);
      // 切り替える前の言語で出した依頼の応答が後から届いたら捨てる
      if (report.lang !== current.current) return;
      setError(null);
      setUpdatedAt(new Date());
      const body = raw.replace(/"generatedAt":"[^"]*"/, "");
      if (body !== last.current) {
        last.current = body;
        setReport(report);
      }
    } catch (e) {
      if (lang !== current.current) return;
      setError(String(e));
    }
  }, [lang]);

  useEffect(() => {
    load();
    const id = setInterval(() => document.visibilityState === "visible" && load(), POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  return { report, error, updatedAt, reload: load };
}

/** 確認済みの指紋をリポジトリごとに localStorage に保存する */
export function useReviewed(root: string | undefined) {
  const storageKey = `review-tools:reviewed:${root ?? ""}`;
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (root) setReviewed(new Set(JSON.parse(localStorage.getItem(storageKey) ?? "[]")));
  }, [storageKey, root]);
  const toggle = useCallback(
    (fp: string) =>
      setReviewed((prev) => {
        const next = new Set(prev);
        if (next.has(fp)) next.delete(fp);
        else next.add(fp);
        localStorage.setItem(storageKey, JSON.stringify([...next]));
        return next;
      }),
    [storageKey],
  );
  return { reviewed, toggle };
}

/** 解釈の状態のキー（同じ関数でも言語ごとに別） */
const keyFor = (f: ApiFunction, lang: Lang) => `${lang}\0${fingerprint(f)}`;

export type InterpretState =
  | { status: "loading" }
  | { status: "error"; error: string }
  | { status: "done"; text: string };

/** 関数ごとの解釈（言語ごとに別）。今の言語のレポートに添えられたサーバーのキャッシュがあればそれを、なければ依頼した結果（読み込み中・失敗を含む）を返す */
export function useInterpretations(lang: Lang) {
  const [states, setStates] = useState<Map<string, InterpretState>>(new Map());
  const set = (key: string, st: InterpretState) => setStates((m) => new Map(m).set(key, st));

  const request = useCallback(
    async (f: ApiFunction) => {
      const key = keyFor(f, lang);
      set(key, { status: "loading" });
      try {
        set(key, { status: "done", text: await requestInterpretation(f, lang) });
      } catch (e) {
        set(key, { status: "error", error: String(e) });
      }
    },
    [lang],
  );

  /** reportLang: レポートに添えられた解釈の言語。切り替えた直後は前の言語のものなので使わない */
  const stateOf = useCallback(
    (f: ApiFunction, reportLang: Lang | undefined): InterpretState | null =>
      f.interpretation && reportLang === lang
        ? { status: "done", text: f.interpretation }
        : (states.get(keyFor(f, lang)) ?? null),
    [states, lang],
  );
  return { stateOf, request };
}

export interface AskTurn {
  id: number;
  question: string;
  mode: AskMode;
  /** 選んだ行の範囲の表示（例: "12〜15 行目"）。関数全体なら空 */
  label: string;
  answer: string;
  /** 回答中に Claude が使ったツール（Read など） */
  tools: string[];
  status: "streaming" | "done" | "error" | "cancelled";
  error?: string;
}

/** 関数ごとの質問と回答の履歴（ページを開いている間だけ保持） */
export function useAsk(lang: Lang) {
  const [threads, setThreads] = useState<Map<string, AskTurn[]>>(new Map());
  const controllers = useRef(new Map<number, AbortController>());
  const nextId = useRef(1);

  const update = (key: string, id: number, patch: (t: AskTurn) => Partial<AskTurn>) =>
    setThreads((m) => {
      const turns = (m.get(key) ?? []).map((t) => (t.id === id ? { ...t, ...patch(t) } : t));
      return new Map(m).set(key, turns);
    });

  const ask = useCallback(
    async (f: ApiFunction, req: { question: string; mode: AskMode; selection: string; label: string }) => {
      const key = keyOf(f);
      const id = nextId.current++;
      const turn: AskTurn = { id, question: req.question, mode: req.mode, label: req.label, answer: "", tools: [], status: "streaming" };
      setThreads((m) => new Map(m).set(key, [...(m.get(key) ?? []), turn]));
      const ctrl = new AbortController();
      controllers.current.set(id, ctrl);
      try {
        for await (const ev of askStream({ file: f.file, name: f.name, ...req, lang }, ctrl.signal)) {
          if (ev.type === "text") update(key, id, (t) => ({ answer: t.answer + ev.text }));
          else if (ev.type === "tool") update(key, id, (t) => ({ tools: [...t.tools, ev.name] }));
          else if (ev.type === "error") update(key, id, () => ({ status: "error", error: ev.error }));
          else if (ev.type === "done") update(key, id, (t) => ({ status: t.status === "streaming" ? "done" : t.status }));
        }
      } catch (e) {
        if (ctrl.signal.aborted) update(key, id, () => ({ status: "cancelled" }));
        else update(key, id, () => ({ status: "error", error: String(e) }));
      } finally {
        controllers.current.delete(id);
      }
    },
    [lang],
  );

  const cancel = useCallback((id: number) => controllers.current.get(id)?.abort(), []);
  const turnsOf = useCallback((f: ApiFunction) => threads.get(keyOf(f)) ?? [], [threads]);
  return { ask, cancel, turnsOf };
}

/** 入力欄にフォーカスがないときだけ反応するキーボードショートカット */
export function useShortcuts(handlers: Record<string, () => void>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.target as HTMLElement | null)?.closest?.("input, textarea")) return;
      const h = handlers[e.key];
      if (!h) return;
      e.preventDefault();
      h();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handlers]);
}
