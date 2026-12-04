// サーバー API の呼び出し。UI からの通信はすべてここを通す。

import type { Lang } from "../shared/i18n";
import type { ApiConfig, ApiFunction, ApiReport, AskEvent, AskRequest } from "../shared/types";

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  const parsed = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(parsed?.error ?? (text || res.statusText));
  return parsed as T;
}

export async function fetchConfig(): Promise<ApiConfig> {
  const res = await fetch("/api/config");
  if (!res.ok) throw new Error(res.statusText);
  return res.json();
}

/** レポートと、その生の JSON（変化の検出用） */
export async function fetchReport(lang: Lang): Promise<{ report: ApiReport; raw: string }> {
  const res = await fetch(`/api/report?lang=${lang}`);
  const raw = await res.text();
  if (!res.ok) throw new Error(JSON.parse(raw).error ?? res.statusText);
  return { report: JSON.parse(raw), raw };
}

export const openInEditor = (f: ApiFunction) => postJson<null>("/api/open", { file: f.file, line: f.line });

export const requestInterpretation = (f: ApiFunction, lang: Lang) =>
  postJson<{ text: string }>("/api/interpret", { file: f.file, name: f.name, lang }).then((r) => r.text);

/** 質問を送り、回答のイベントを届いた順に返す */
export async function* askStream(req: AskRequest, signal: AbortSignal): AsyncGenerator<AskEvent> {
  const res = await fetch("/api/ask", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(req),
    signal,
  });
  if (!res.ok || !res.body) {
    const text = await res.text();
    let message = text || res.statusText;
    try {
      message = JSON.parse(text).error ?? message;
    } catch {
      // 本文が JSON でなければそのまま
    }
    throw new Error(message);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let nl: number;
    while ((nl = buf.indexOf("\n")) !== -1) {
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 1);
      if (line) yield JSON.parse(line) as AskEvent;
    }
  }
}
