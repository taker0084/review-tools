import { useEffect, useRef, useState } from "react";
import type { AskMode } from "../../shared/types";
import type { AskTurn } from "../hooks";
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

const MODE_LABEL: Record<AskMode, string> = { session: "当時の文脈で", fresh: "差分だけで" };

export function AskPanel({ turns, selectionLabel, canResume, onAsk, onCancel, onClearSelection, focusSignal }: Props) {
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
      <div className="label">Claude に聞く</div>
      {turns.map((t) => (
        <div key={t.id} className="turn">
          <div className="q">
            {t.label && <span className="where">{t.label}</span>}
            {t.question}
            <span className="dim"> · {MODE_LABEL[t.mode]}</span>
          </div>
          <div className="a">
            <Markdown text={t.answer} />
            {t.status === "streaming" && (
              <span className="dim">
                {t.tools.length > 0 && ` （${t.tools.at(-1)} を実行中）`} ▍
                <button className="link" onClick={() => onCancel(t.id)}>
                  中止
                </button>
              </span>
            )}
            {t.status === "cancelled" && <span className="dim">（中止しました）</span>}
            {t.status === "error" && <div className="error">{t.error}</div>}
          </div>
        </div>
      ))}

      <div className="target">
        {selectionLabel ? (
          <>
            選んだ行: <strong>{selectionLabel}</strong>
            <button className="link" onClick={onClearSelection}>
              解除
            </button>
          </>
        ) : (
          <span className="dim">差分の行をクリック（Shift+クリックで範囲）すると、その行について聞けます</span>
        )}
      </div>
      <textarea
        ref={input}
        value={question}
        placeholder="例: なぜここで early return している？"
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
        {(["session", "fresh"] as const).map((m) => (
          <label key={m} className={m === "session" && !canResume ? "disabled" : ""}>
            <input type="radio" checked={mode === m} disabled={m === "session" && !canResume} onChange={() => setMode(m)} />
            {MODE_LABEL[m]}
          </label>
        ))}
        <span className="spacer" />
        <button onClick={submit} disabled={!question.trim()}>
          送信
        </button>
      </div>
    </section>
  );
}
