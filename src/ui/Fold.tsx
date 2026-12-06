import type { ReactNode } from "react";
import { getPrefs, setPrefs, usePrefs } from "../lib/store";

/** Блок раздела, который сворачивается по клику на заголовок (состояние запоминается). */
export function Fold({ id, title, open: def = true, children }: { id: string; title: ReactNode; open?: boolean; children: ReactNode }) {
  const { folds } = usePrefs();
  const open = folds[id] ?? def;
  return (
    <div className={`panel fold${open ? "" : " folded"}`}>
      <button className="panel-title fold-head" onClick={() => setPrefs({ folds: { ...getPrefs().folds, [id]: !open } })} aria-expanded={open}>
        <span>{title}</span><i className="fold-chev">{open ? "▾" : "▸"}</i>
      </button>
      {open && children}
    </div>
  );
}
