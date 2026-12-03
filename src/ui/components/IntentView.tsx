import { dedupeIntents } from "../../shared/review";
import type { IntentRecord } from "../../shared/types";
import { Markdown } from "./Markdown";

function time(ts: string) {
  const d = new Date(ts);
  return isNaN(d.getTime())
    ? ""
    : d.toLocaleString("ja-JP", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function IntentView({ intents }: { intents: IntentRecord[] }) {
  if (intents.length === 0) {
    return (
      <div className="empty">
        意図が見つかりません
        <p>Claude Code の Edit / Write 以外で書き換えた変更か、その後さらに書き換えられた箇所です。</p>
      </div>
    );
  }
  return (
    <>
      {dedupeIntents(intents).map((it, i) => {
        const [latest, ...earlier] = [...it.assistantText].reverse();
        return (
          <section key={i} className="intent">
            <div className="meta">
              {time(it.timestamp)} · {it.tool}
              {it.count > 1 && ` ×${it.count}`}
            </div>
            {latest && (
              <div className="said">
                <Markdown text={latest} />
              </div>
            )}
            {earlier.length > 0 && (
              <details>
                <summary>それ以前の発言 {earlier.length} 件</summary>
                {[...earlier].reverse().map((t, j) => (
                  <div key={j} className="said earlier">
                    <Markdown text={t} />
                  </div>
                ))}
              </details>
            )}
            {it.prompt && (
              <div className="prompt">
                <span className="label">指示</span>
                {it.prompt}
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}
