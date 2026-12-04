import { useEffect } from "react";
import { fingerprint, keyOf } from "../../shared/review";
import type { ApiFunction } from "../../shared/types";
import { useMessages } from "../i18n";
import { StatusBadge } from "./StatusBadge";

interface Props {
  functions: ApiFunction[];
  selected: ApiFunction | null;
  reviewed: Set<string>;
  onSelect: (f: ApiFunction) => void;
}

export function FunctionList({ functions, selected, reviewed, onSelect }: Props) {
  const m = useMessages();
  const byFile = new Map<string, ApiFunction[]>();
  for (const f of functions) byFile.set(f.file, [...(byFile.get(f.file) ?? []), f]);

  useEffect(() => {
    document.querySelector(".fn.selected")?.scrollIntoView({ block: "nearest" });
  }, [selected]);

  return (
    <>
      {[...byFile].map(([file, fns]) => (
        <div key={file} className="file">
          {/* 長いパスは左側を省略するため親は rtl。中身は bdi で ltr に保ち、先頭の "." が右端に回らないようにする */}
          <div className="filename" title={file}>
            <bdi>{file}</bdi>
          </div>
          {fns.map((f) => {
            const done = reviewed.has(fingerprint(f));
            return (
              <div
                key={keyOf(f)}
                className={`fn ${f === selected ? "selected" : ""} ${done ? "done" : ""}`}
                onClick={() => onSelect(f)}
              >
                <StatusBadge status={f.status} />
                <span className="name">{f.name}</span>
                {f.intents.length === 0 && (
                  <span className="nointent" title={m.noIntent}>
                    ?
                  </span>
                )}
                {done && <span className="check">✓</span>}
              </div>
            );
          })}
        </div>
      ))}
    </>
  );
}
