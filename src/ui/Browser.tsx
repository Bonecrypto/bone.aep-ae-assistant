import { useEffect, useMemo, useState } from "react";
import { useSelection } from "../lib/selection";
import { getPrefs, setPrefs, usePrefs } from "../lib/store";
import { useBusy } from "../lib/busy";
import { runTool } from "../lib/actions";
import { copyText } from "../lib/clipboard";
import { recordUse } from "../lib/usage";
import { defaults, type Preset, type Values } from "../presets/types";
import { Controls } from "./Controls";
import { Preview } from "./Preview";
import { IconStar } from "./icons";
import { glyphFor } from "./glyphs";
import type { JSX } from "react";

/** Ширина панели: на узкой список пресетов сворачивается в выпадающий. */
export function useWide(min = 470) {
  const [w, setW] = useState(window.innerWidth);
  useEffect(() => { const f = () => setW(window.innerWidth); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  return w >= min;
}

export function Sidebar({ title, presets, current, onPick, favKey, iconFor }: { title: string; presets: Preset[]; current: string; onPick: (id: string) => void; favKey: string; iconFor?: (p: Preset) => JSX.Element | null }) {
  const { favorites } = usePrefs();
  const fav = (id: string) => favorites.includes(`${favKey}:${id}`);
  const toggle = (id: string) => {
    const k = `${favKey}:${id}`;
    setPrefs({ favorites: favorites.includes(k) ? favorites.filter((f) => f !== k) : [...favorites, k] });
  };
  const favs = presets.filter((p) => fav(p.id));
  const groups: { name: string; items: Preset[] }[] = [];
  if (favs.length) groups.push({ name: "Избранное", items: favs });
  for (const p of presets) {
    const g = p.group ?? "";
    let grp = groups.find((x) => x.name === g && x.name !== "Избранное");
    if (!grp) { grp = { name: g, items: [] }; groups.push(grp); }
    grp.items.push(p);
  }
  // длинный список: открыта одна группа (с текущим пресетом), остальные — заголовком с числом
  const named = groups.filter((g) => g.name && g.name !== "Избранное");
  const accordion = presets.length > 14 && named.length > 1;
  const curGroup = presets.find((p) => p.id === current)?.group ?? "";
  const [openG, setOpenG] = useState<string | null>(null);
  const isOpen = (g: string) => !accordion || g === "Избранное" || !g || g === (openG ?? curGroup);
  return (
    <aside className="sidebar">
      <div className="sidebar-head"><span>{title}</span><em>{presets.length}</em></div>
      <div className="sidebar-list">
        {groups.map((g) => (
          <div key={g.name || "_"}>
            {g.name && (accordion && g.name !== "Избранное"
              ? <button className={`sidebar-group fold${isOpen(g.name) ? " open" : ""}`} onClick={() => setOpenG(g.name)}>{g.name}<em>{isOpen(g.name) ? "▾" : g.items.length}</em></button>
              : <div className="sidebar-group">{g.name}</div>)}
            {isOpen(g.name) && g.items.map((p) => (
              <div key={`${g.name}-${p.id}`} className={`sb-item${p.id === current ? " on" : ""}`} title={p.subtitle} onClick={() => onPick(p.id)} role="button" tabIndex={0}
                onKeyDown={(e) => e.key === "Enter" && onPick(p.id)}>
                <span className="sb-ico">{(() => { if (iconFor) { const el = iconFor(p); if (el) return el; } const G = glyphFor(favKey, p.id); return G ? <G /> : <span className="sb-dot" />; })()}</span>
                <span className="sb-text"><b>{p.title}</b></span>
                <button className={`sb-fav${fav(p.id) ? " on" : ""}`} title="В избранное" onClick={(e) => { e.stopPropagation(); toggle(p.id); }}><IconStar /></button>
              </div>
            ))}
          </div>
        ))}
      </div>
    </aside>
  );
}

/** Вкладка-браузер: список пресетов + превью + ползунки + «Применить». */
export function Browser({ id, title, presets, footerHint }: { id: string; title: string; presets: Preset[]; footerHint?: string }) {
  const wide = useWide();
  const sel = useSelection();
  const busy = useBusy();
  const { lastPreset } = usePrefs();
  const [cur, setCur] = useState(() => lastPreset[id] && presets.some((p) => p.id === lastPreset[id]) ? lastPreset[id] : presets[0].id);
  const [values, setValues] = useState<Record<string, Values>>({});
  const [replay, setReplay] = useState(0);
  const [open, setOpen] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const preset = presets.find((p) => p.id === cur) ?? presets[0];
  const v = useMemo(() => values[preset.id] ?? { ...defaults(preset), ...(getPrefs().lastValues[`${id}:${preset.id}`] ?? {}) }, [values, preset, id]);
  const spec = useMemo(() => preset.preview?.(v), [preset, v]);
  const pick = (pid: string) => { setCur(pid); setOpen(false); setReplay((r) => r + 1); setPrefs({ lastPreset: { ...lastPreset, [id]: pid } }); };

  return (
    <div className={`browser${wide ? "" : " narrow"}`}>
      {wide && <Sidebar title={title} presets={presets} current={preset.id} onPick={pick} favKey={id} />}
      <section className="detail">
        <header className="detail-head">
          {wide ? (
            <div><h2>{preset.title}</h2><p>{preset.subtitle}</p></div>
          ) : (
            <button className="picker" onClick={() => setOpen(!open)}><span><b>{preset.title}</b><small>{preset.subtitle}</small></span><i>▾</i></button>
          )}
          <div className="inline">
            {preset.code && <button className={`pill${showCode ? " on" : ""}`} onClick={() => setShowCode(!showCode)} title="Показать код выражения">{"{ }"} Код</button>}
            {spec && spec.kind !== "node" && <button className="pill" onClick={() => setReplay((r) => r + 1)} title="Проиграть превью заново">Повтор ↻</button>}
          </div>
        </header>
        {!wide && open && (
          <div className="picker-pop" onMouseLeave={() => setOpen(false)}>
            <Sidebar title={title} presets={presets} current={preset.id} onPick={pick} favKey={id} />
          </div>
        )}
        <div className="detail-body">
          {spec && <Preview spec={spec} replay={replay} />}
          {preset.code && showCode && (
            <div className="code-wrap">
              <pre className="code">{preset.code(v)}</pre>
              <button className="pill code-copy" onClick={() => copyText(preset.code!(v))}>Копировать</button>
            </div>
          )}
          {preset.controls.length > 0 && <Variants vkey={`${id}:${preset.id}`} values={v} onLoad={(nv) => setValues({ ...values, [preset.id]: nv })} />}
          <Controls controls={preset.controls} values={v} onChange={(nv) => setValues({ ...values, [preset.id]: nv })} />
        </div>
        <footer className="detail-foot">
          <span>{preset.hint ? preset.hint(v, sel) : footerHint}</span>
          <button className="btn primary" disabled={busy} onClick={() => { recordUse(`${id}:${preset.id}`, v); applyPreset(preset, v); }}>{preset.applyLabel ?? "Применить"}</button>
        </footer>
      </section>
    </div>
  );
}

/** Применить пресет кнопкой: особый run или его действие через строку статуса. */
export function applyPreset(p: Preset, v: Values) {
  if (p.run) return p.run(v);
  if (p.build) { const a = p.build(v); return runTool(a.tool, a.input); }
  return Promise.resolve(null);
}

/** Свои варианты настроек пресета: сохранить текущие ползунки под именем и вернуть одним кликом. */
function Variants({ vkey, values, onLoad }: { vkey: string; values: Values; onLoad: (v: Values) => void }) {
  const { variants } = usePrefs();
  const list = variants[vkey] ?? [];
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const save = () => {
    const n = name.trim() || `Вариант ${list.length + 1}`;
    setPrefs({ variants: { ...variants, [vkey]: [...list.filter((x) => x.name !== n), { name: n, values }] } });
    setNaming(false); setName("");
  };
  const remove = (n: string) => setPrefs({ variants: { ...variants, [vkey]: list.filter((x) => x.name !== n) } });
  return (
    <div className="variants">
      {list.map((x) => (
        <button key={x.name} className="chip" onClick={() => onLoad(x.values)} onContextMenu={(e) => { e.preventDefault(); remove(x.name); }}
          title="Клик — загрузить настройки, правый клик — удалить">{x.name}</button>
      ))}
      {naming ? (
        <span className="variant-new">
          <input autoFocus value={name} placeholder="Название" onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") save(); if (e.key === "Escape") setNaming(false); }} />
          <button className="chip on" onClick={save}>OK</button>
        </span>
      ) : (
        <button className="chip ghost" onClick={() => setNaming(true)} title="Сохранить текущие настройки как свой вариант">＋ Сохранить вариант</button>
      )}
    </div>
  );
}
