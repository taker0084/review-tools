import { useEffect, useRef, useState } from "react";
import type { AskMode } from "../../shared/types";
import type { AskTurn } from "../hooks";
import { useMessages } from "../i18n";
import { Markdown } from "./Markdown";

interface Props {
  turns: AskTurn[];
  /** 選んだ行の範囲の表示。空なら関数全体について聞く */
  selectionLabel: string;
  /** その変更を書いたセッションがあるか（なければ「当時の文脈で」は使えない） */
  canResume: boolean;
  onAsk: (question: string, mode: AskMode) => void;
  onCancel: (id: number) => void;
  onClearSelection: () => void;
  /** 値が変わるたびに質問欄へフォーカスする */
  focusSignal: number;
}

export function AskPanel({ turns, selectionLabel, canResume, onAsk, onCancel, onClearSelection, focusSignal }: Props) {
  const m = useMessages();
  const modeLabel: Record<AskMode, string> = { session: m.modeSession, fresh: m.modeFresh };
  const [question, setQuestion] = useState("");
  const [mode, setMode] = useState<AskMode>(canResume ? "session" : "fresh");
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => setMode(canResume ? "session" : "fresh"), [canResume]);
  useEffect(() => {
    if (focusSignal > 0) input.current?.focus();
  }, [focusSignal]);

  const submit = () => {
    const q = question.trim();
    if (!q) return;
    onAsk(q, mode);
    setQuestion("");
  };

  return (
    <section className="ask">
      <div className="label">{m.askLabel}</div>
      {turns.map((t) => (
        <div key={t.id} className="turn">
          <div className="q">
            {t.label && <span className="where">{t.label}</span>}
            {t.question}
            <span className="dim"> · {modeLabel[t.mode]}</span>
          </div>
          <div className="a">
            <Markdown text={t.answer} />
            {t.status === "streaming" && (
              <span className="dim">
                {t.tools.length > 0 && m.runningTool(t.tools.at(-1)!)} ▍
                <button className="link" onClick={() => onCancel(t.id)}>
                  {m.stop}
                </button>
              </span>
            )}
            {t.status === "cancelled" && <span className="dim">{m.stopped}</span>}
            {t.status === "error" && <div className="error">{t.error}</div>}
          </div>
        </div>
      ))}

      <div className="target">
        {selectionLabel ? (
          <>
            {m.selectedLines} <strong>{selectionLabel}</strong>
            <button className="link" onClick={onClearSelection}>
              {m.clearSelection}
            </button>
          </>
        ) : (
          <span className="dim">{m.selectHint}</span>
        )}
      </div>
      <textarea
        ref={input}
        value={question}
        placeholder={m.questionPlaceholder}
        rows={2}
        onChange={(e) => setQuestion(e.target.value)}
        onKeyDown={(e) => {
          // Enter で送信、Shift+Enter で改行（日本語の変換確定中は送らない）
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
          if (e.key === "Escape") (e.target as HTMLTextAreaElement).blur();
        }}
      />
      <div className="controls">
        {(["session", "fresh"] as const).map((mode_) => (
          <label key={mode_} className={mode_ === "session" && !canResume ? "disabled" : ""}>
            <input type="radio" checked={mode === mode_} disabled={mode_ === "session" && !canResume} onChange={() => setMode(mode_)} />
            {modeLabel[mode_]}
          </label>
        ))}
        <span className="spacer" />
        <button onClick={submit} disabled={!question.trim()}>
          {m.send}
        </button>
      </div>
    </section>
  );
}
