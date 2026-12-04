import { dedupeIntents } from "../../shared/review";
import { LOCALE, type Lang } from "../../shared/i18n";
import type { IntentRecord } from "../../shared/types";
import { useLang, useMessages } from "../i18n";
import { Markdown } from "./Markdown";

function time(ts: string, lang: Lang) {
  const d = new Date(ts);
  return isNaN(d.getTime())
    ? ""
    : d.toLocaleString(LOCALE[lang], { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function IntentView({ intents }: { intents: IntentRecord[] }) {
  const lang = useLang();
  const m = useMessages();
  if (intents.length === 0) {
    return (
      <div className="empty">
        {m.noIntentTitle}
        <p>{m.noIntentDetail}</p>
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
              {time(it.timestamp, lang)} · {it.tool}
              {it.count > 1 && ` ×${it.count}`}
            </div>
            {latest && (
              <div className="said">
                <Markdown text={latest} />
              </div>
            )}
            {earlier.length > 0 && (
              <details>
                <summary>{m.earlierMessages(earlier.length)}</summary>
                {[...earlier].reverse().map((t, j) => (
                  <div key={j} className="said earlier">
                    <Markdown text={t} />
                  </div>
                ))}
              </details>
            )}
            {it.prompt && (
              <div className="prompt">
                <span className="label">{m.promptLabel}</span>
                {it.prompt}
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}
