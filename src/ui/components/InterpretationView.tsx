import type { InterpretState } from "../hooks";
import { useMessages } from "../i18n";
import { Markdown } from "./Markdown";

export function InterpretationView({ state, onRequest }: { state: InterpretState | null; onRequest: () => void }) {
  const m = useMessages();
  return (
    <section className="interpretation">
      <div className="label">{m.interpretationLabel}</div>
      {state === null && <button onClick={onRequest}>{m.generateInterpretation}</button>}
      {state?.status === "loading" && <div className="dim">{m.generating}</div>}
      {state?.status === "done" && <Markdown text={state.text} />}
      {state?.status === "error" && (
        <div>
          <div className="error">{state.error}</div>
          <button onClick={onRequest}>{m.retry}</button>
        </div>
      )}
    </section>
  );
}
