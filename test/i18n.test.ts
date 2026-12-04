import { describe, expect, test } from "bun:test";
import { detectLang, isLang, MESSAGES, parseLangFlag } from "../src/shared/i18n";

describe("detectLang", () => {
  test("ロケールが ja で始まれば日本語、それ以外と未設定は英語", () => {
    expect(detectLang({ LANG: "ja_JP.UTF-8" })).toBe("ja");
    expect(detectLang({ LANG: "en_US.UTF-8" })).toBe("en");
    expect(detectLang({ LANG: "C" })).toBe("en");
    expect(detectLang({})).toBe("en");
    expect(detectLang({ LANG: "ja" })).toBe("ja");
    expect(detectLang({ LANG: "fr_FR.UTF-8" })).toBe("en");
  });

  test("LC_ALL → LC_MESSAGES → LANG の順に優先する", () => {
    expect(detectLang({ LC_ALL: "en_US.UTF-8", LANG: "ja_JP.UTF-8" })).toBe("en");
    expect(detectLang({ LC_MESSAGES: "ja_JP.UTF-8", LANG: "en_US.UTF-8" })).toBe("ja");
    expect(detectLang({ LC_ALL: "", LANG: "ja_JP.UTF-8" })).toBe("ja");
  });
});

test("isLang は en と ja だけを受け付ける", () => {
  expect(isLang("en")).toBe(true);
  expect(isLang("ja")).toBe(true);
  expect(isLang("fr")).toBe(false);
  expect(isLang(undefined)).toBe(false);
});

test("両方の言語で同じ文言のキーを持つ", () => {
  expect(Object.keys(MESSAGES.en).sort()).toEqual(Object.keys(MESSAGES.ja).sort());
});

test("英語の行範囲と単数・複数", () => {
  const m = MESSAGES.en;
  expect(m.lineRange(21, 21, false)).toBe("Line 21");
  expect(m.lineRange(21, 22, false)).toBe("Lines 21–22");
  expect(m.lineRange(11, 11, true)).toBe("old line 11");
  expect(m.unchangedLines(1)).toBe("⋯ 1 unchanged line");
  expect(m.unchangedLines(5)).toBe("⋯ 5 unchanged lines");
  expect(m.earlierMessages(2)).toBe("2 earlier messages");
});

describe("parseLangFlag", () => {
  test("指定があればそれを、なければロケールから", () => {
    expect(parseLangFlag("ja", { LANG: "en_US.UTF-8" })).toBe("ja");
    expect(parseLangFlag(undefined, { LANG: "ja_JP.UTF-8" })).toBe("ja");
  });

  test("対応していない値は、対応言語の一覧を添えて例外", () => {
    expect(() => parseLangFlag("fr", {})).toThrow('--lang must be one of en, ja (got "fr")');
  });
});
