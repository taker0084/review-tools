import { useEffect, useMemo, useState } from "react";
import { fold, parseDiff, selectionText, updateSelection, type Selection } from "../shared/diffView";
import { fingerprint, keyOf, nextIndex } from "../shared/review";
import { TOP_LEVEL, WHOLE_FILE, type ApiFunction } from "../shared/types";
import { openInEditor } from "./api";
import { AskPanel } from "./components/AskPanel";
import { DiffView } from "./components/DiffView";
import { FunctionList } from "./components/FunctionList";
import { IntentView } from "./components/IntentView";
import { InterpretationView } from "./components/InterpretationView";
import { StatusBadge } from "./components/StatusBadge";
import { useAsk, useInterpretations, useReport, useReviewed, useShortcuts } from "./hooks";
import { useLang, useMessages, useSetLang } from "./i18n";
import { LANGS, LOCALE } from "../shared/i18n";

/** 解釈を自動で作るのは名前のある関数だけ（ファイル全体・トップレベルはボタンで） */
const autoInterpret = (f: ApiFunction) => f.name !== WHOLE_FILE && f.name !== TOP_LEVEL;

export function App() {
  const lang = useLang();
  const setLang = useSetLang();
  const m = useMessages();
  const { report, error, updatedAt, reload } = useReport(lang);
  const { stateOf, request } = useInterpretations(lang);
  const { reviewed, toggle } = useReviewed(report?.root);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [hideReviewed, setHideReviewed] = useState(false);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [focusAsk, setFocusAsk] = useState(0);
  const { ask, cancel, turnsOf } = useAsk(lang);

  const all = report?.functions ?? [];
  const isDone = (f: ApiFunction) => reviewed.has(fingerprint(f));
  const visible = useMemo(() => (hideReviewed ? all.filter((f) => !isDone(f)) : all), [all, hideReviewed, reviewed]);
  const selected = visible.find((f) => keyOf(f) === selectedKey) ?? visible[0] ?? null;
  const doneCount = all.filter(isDone).length;

  // 差分の行（選択の範囲計算は折りたたむ前の行で行う）
  const rows = useMemo(() => (selected ? parseDiff(selected.diff) : []), [selected?.diff]);
  const folded = useMemo(() => fold(rows), [rows]);
  const picked = selectionText(rows, selection, lang);
  // 別の関数に移ったら行の選択は解除する
  useEffect(() => setSelection(null), [selected && keyOf(selected)]);

  const move = (delta: number, skip?: (f: ApiFunction) => boolean) => {
    const i = nextIndex(visible, selected ? visible.indexOf(selected) : -1, delta, skip);
    if (i >= 0) setSelectedKey(keyOf(visible[i]!));
  };
  const open = (f: ApiFunction) => openInEditor(f).catch(() => {});

  useShortcuts({
    j: () => move(1),
    k: () => move(-1),
    n: () => move(1, isDone),
    x: () => selected && toggle(fingerprint(selected)),
    o: () => selected && open(selected),
    r: () => reload(),
    a: () => setFocusAsk((n) => n + 1),
    Escape: () => setSelection(null),
  });

  // 選択した関数の解釈がまだなければ自動で作る
  const selectedState = selected ? stateOf(selected, report?.lang) : null;
  useEffect(() => {
    if (selected && autoInterpret(selected) && selectedState === null) request(selected);
  }, [selected, selectedState, request]);

  return (
    <div className="app">
      <header>
        <strong>{report ? report.root.split("/").pop() : "review-tools"}</strong>
        {report && <span className="dim">vs {report.base}</span>}
        <span className="progress">
          {m.reviewedCount(doneCount, all.length)}
        </span>
        <label className="dim">
          <input type="checkbox" checked={hideReviewed} onChange={(e) => setHideReviewed(e.target.checked)} />
          {m.hideReviewed}
        </label>
        <span className="spacer" />
        {error ? (
          <span className="error">{error}</span>
        ) : (
          updatedAt && <span className="dim">{m.updatedAt(updatedAt.toLocaleTimeString(LOCALE[lang]))}</span>
        )}
        <span className="dim keys">{m.keysHelp}</span>
        <span className="lang" role="group" aria-label="Language">
          {LANGS.map((l) => (
            <button key={l} className={l === lang ? "on" : ""} aria-pressed={l === lang} onClick={() => setLang(l)}>
              {l.toUpperCase()}
            </button>
          ))}
        </span>
      </header>

      <nav>
        {!report && !error && <div className="empty">{m.loading}</div>}
        {report && visible.length === 0 && (
          <div className="empty">{all.length ? m.allReviewed : m.noChanges}</div>
        )}
        <FunctionList functions={visible} selected={selected} reviewed={reviewed} onSelect={(f) => setSelectedKey(keyOf(f))} />
      </nav>

      <main>
        {selected && (
          <>
            <div className="title">
              <StatusBadge status={selected.status} />
              <span className="name">{selected.name}</span>
              <span className="dim">
                {selected.file}:{selected.line}
              </span>
              <span className="spacer" />
              <button onClick={() => open(selected)}>{m.openInZed}</button>
              <button className={isDone(selected) ? "on" : ""} onClick={() => toggle(fingerprint(selected))}>
                {isDone(selected) ? m.reviewed : m.markReviewed}
              </button>
            </div>
            <DiffView rows={folded} selection={selection} onLineClick={(idx, shift) => setSelection((s) => updateSelection(s, idx, shift))} />
          </>
        )}
      </main>

      <aside>
        {selected && (
          <>
            <InterpretationView state={selectedState} onRequest={() => request(selected)} />
            <AskPanel
              turns={turnsOf(selected)}
              selectionLabel={picked.label}
              canResume={selected.intents.some((i) => i.sessionId)}
              onAsk={(question, mode) => ask(selected, { question, mode, selection: picked.text, label: picked.label })}
              onCancel={cancel}
              onClearSelection={() => setSelection(null)}
              focusSignal={focusAsk}
            />
            <IntentView intents={selected.intents} />
          </>
        )}
      </aside>
    </div>
  );
}
