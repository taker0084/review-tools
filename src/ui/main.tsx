import { createRoot } from "react-dom/client";
import { isLang } from "../shared/i18n";
import { App } from "./App";
import { fetchConfig } from "./api";
import { LangProvider, savedLang } from "./i18n";

// 画面で選んだ言語 → サーバーの初期値 → 英語 の順。初期値が取れなくても画面は出す
const config = await fetchConfig().catch(() => null);
const initial = savedLang() ?? (isLang(config?.lang) ? config.lang : "en");

createRoot(document.getElementById("root")!).render(
  <LangProvider initial={initial}>
    <App />
  </LangProvider>,
);
