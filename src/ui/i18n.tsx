// 表示言語を components に配る。初期値はサーバー（--lang / ロケール）が決め、
// 画面で切り替えたらブラウザに保存して次回も使う。

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { isLang, MESSAGES, type Lang, type Messages } from "../shared/i18n";

const STORAGE_KEY = "review-tools:lang";

const LangContext = createContext<{ lang: Lang; setLang: (lang: Lang) => void }>({ lang: "en", setLang: () => {} });

/** 保存された言語。なければ（不正なら）null */
export function savedLang(): Lang | null {
  const v = localStorage.getItem(STORAGE_KEY);
  return isLang(v) ? v : null;
}

export function LangProvider({ initial, children }: { initial: Lang; children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initial);
  const setLang = useCallback((next: Lang) => {
    localStorage.setItem(STORAGE_KEY, next);
    setLangState(next);
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  return <LangContext.Provider value={{ lang, setLang }}>{children}</LangContext.Provider>;
}

export const useLang = (): Lang => useContext(LangContext).lang;

export const useSetLang = (): ((lang: Lang) => void) => useContext(LangContext).setLang;

export const useMessages = (): Messages => MESSAGES[useLang()];
