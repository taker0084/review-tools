import type { InterpretState } from "../hooks";
import { Markdown } from "./Markdown";

export function InterpretationView({ state, onRequest }: { state: InterpretState | null; onRequest: () => void }) {
  return (
    <section className="interpretation">
      <div className="label">Claude の解釈</div>
      {state === null && <button onClick={onRequest}>解釈を生成</button>}
      {state?.status === "loading" && <div className="dim">生成中…</div>}
      {state?.status === "done" && <Markdown text={state.text} />}
      {state?.status === "error" && (
        <div>
          <div className="error">{state.error}</div>
          <button onClick={onRequest}>再試行</button>
        </div>
      )}
    </section>
  );
}
