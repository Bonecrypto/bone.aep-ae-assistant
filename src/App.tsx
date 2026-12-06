import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { buildCommands } from "./commands";
import { BUILD, VERSION } from "./config";
import { callHost, inAE, registerShortcuts } from "./lib/cep";
import { startSelectionPolling, useSelection } from "./lib/selection";
import { setPrefs, setStatus, usePrefs, useStatus } from "./lib/store";
import { fetchReleases, isNewer, type Release } from "./lib/update";
import { hexToRgb, plural } from "./lib/format";
import { MOD } from "./lib/platform";
import { TABS_PRESETS } from "./presets/all";
import { ChatSection } from "./sections/Chat";
import { EaseSection } from "./sections/Ease";
import { LibrarySection } from "./sections/Library";
import { ProjectSection } from "./sections/Project";
import { startProjectWatcher } from "./lib/project";
import { libraryTransitions } from "./presets/transitions";
import { useLibrary } from "./lib/library";
import { SettingsSection } from "./sections/Settings";
import { MyAnimsSection } from "./sections/MyAnims";
import { Browser } from "./ui/Browser";
import { Palette } from "./ui/Palette";
import { Dock } from "./ui/Dock";
import { IconProject, IconFolder, IconBookmark, IconBraces, IconChat, IconCurve, IconGear, IconHelp, IconLayers, IconPlus, IconSearch, IconSparkles, IconText, IconWave, IconWrench } from "./ui/icons";

// Разделы: цветная плитка-иконка + название; группы — как в списке приложений.
const TABS = [
  { id: "project", title: "Проект", hint: "Старт проекта и порядок", icon: IconProject, color: "#30d158", group: "" },
  { id: "library", title: "Библиотека", hint: "Свои шаблоны, пресеты и футажи", icon: IconFolder, color: "#ff9f0a", group: "" },
  { id: "myanims", title: "Мои анимации", hint: "Сохранить анимацию и наложить на другие слои", icon: IconBookmark, color: "#ff375f", group: "" },
  { id: "text", title: "Текст", hint: "Появление, вигл, стиль", icon: IconText, color: "#0a84ff", group: "Анимация" },
  { id: "transitions", title: "Переходы", hint: "Слоёв и сцен", icon: IconLayers, color: "#bf5af2", group: "Анимация" },
  { id: "ease", title: "Скорость", hint: "Кривые ease", icon: IconCurve, color: "#64d2ff", group: "Анимация" },
  { id: "shakes", title: "Тряска", hint: "Удары и дрожание", icon: IconWave, color: "#ff453a", group: "Анимация" },
  { id: "expr", title: "Выражения", hint: "Bounce, wiggle и другие", icon: IconBraces, color: "#ffd60a", group: "Анимация" },
  { id: "styles", title: "Стили", hint: "Свечение, тени, цвет", icon: IconSparkles, color: "#ff2d92", group: "Графика" },
  { id: "create", title: "Создать", hint: "Фигуры, счётчики, плашки", icon: IconPlus, color: "#5e5ce6", group: "Графика" },
  { id: "service", title: "Сервис", hint: "Раскладка, ключи, слои", icon: IconWrench, color: "#8e8e93", group: "Ещё" },
  { id: "chat", title: "Чат с ИИ", hint: "Сделать словами", icon: IconChat, color: "#ffcc00", group: "Ещё" },
] as const;

/** Цвет плитки и его прозрачные оттенки (color-mix во встроенном Chromium AE нет). */
function tileStyle(hex: string): CSSProperties {
  const [r, g, b] = hexToRgb(hex).map((x) => Math.round(x * 255));
  return { "--tile": hex, "--tile-soft": `rgba(${r},${g},${b},.16)`, "--tile-on": `rgba(${r},${g},${b},.14)`, "--tile-line": `rgba(${r},${g},${b},.32)` } as CSSProperties;
}

export function App() {
  const { tab, accent, theme, dock, hints } = usePrefs();
  const status = useStatus();
  const sel = useSelection();
  const [palette, setPalette] = useState(false);
  const [update, setUpdate] = useState<Release | null>(null);
  const [recent, setRecent] = useState(false);
  const goTo = (id: string) => setPrefs({ tab: id });
  const commands = useMemo(() => buildCommands(goTo, { ...Object.fromEntries(TABS.map((t) => [t.id, t.title])), settings: "Настройки" }), []);

  useEffect(() => {
    registerShortcuts();
    callHost("system.ping").then((r) => { if (!r.ok) setStatus({ kind: "error", text: "Скрипт панели не загрузился в AE. Переоткройте панель." }); });
    const stop = startSelectionPolling();
    const stopProject = startProjectWatcher();
    if (inAE()) fetchReleases().then((l) => setUpdate(l.find(isNewer) ?? null)).catch(() => {});
    const onKey = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.code === "KeyK") { e.preventDefault(); setPalette((v) => !v); } };
    document.addEventListener("keydown", onKey);
    return () => { stop(); stopProject(); document.removeEventListener("keydown", onKey); };
  }, []);

  // сообщение о действии висит в строке состояния 6 секунд, потом снова видна композиция
  useEffect(() => {
    if (status.kind === "idle") return;
    setRecent(true);
    if (status.kind === "busy") return;
    const t = setTimeout(() => setRecent(false), 6000);
    return () => clearTimeout(t);
  }, [status]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--accent", accent);
    const [r, g, b] = hexToRgb(accent).map((x) => Math.round(x * 255));
    const mix = (k: number, to: number) => `rgb(${[r, g, b].map((c) => Math.round(c + (to - c) * k)).join(",")})`;
    root.style.setProperty("--accent-soft", `rgba(${r},${g},${b},.22)`);
    root.style.setProperty("--accent-glow", `rgba(${r},${g},${b},.4)`);
    root.style.setProperty("--accent-light", mix(0.35, 255));
    root.style.setProperty("--accent-text", theme === "light" ? mix(0.25, 0) : mix(0.55, 255));
    // текст на акцентном фоне: тёмный для светлых акцентов (Soft Lilac), иначе белый
    const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    root.style.setProperty("--on-accent", lum > 0.62 ? "#11001c" : "#ffffff");
    root.dataset.theme = theme;
  }, [accent, theme]);

  const current = tab === "settings" ? null : TABS.find((t) => t.id === tab) ?? TABS[0];
  const lib = useLibrary();
  const base = current && TABS_PRESETS[current.id];
  // во вкладку «Переходы» добавляются переходы из библиотеки пользователя
  const browser = base && current!.id === "transitions" ? { ...base, presets: [...base.presets, ...libraryTransitions(lib.items)] } : base;

  const info = sel.comp
    ? `${sel.comp}${sel.selected ? ` · ${sel.selected} ${plural(sel.selected, "слой", "слоя", "слоёв")}` : ""}`
    : inAE() ? "Нет активной композиции" : "Режим браузера";

  return (
    <div className="app" data-hints={hints ? "on" : "off"}>
      <div className="body">
      <nav className="nav" aria-label="Разделы">
        <div className="nav-brand"><span className="nav-logo">A</span><b>Assistant</b></div>
        <button className="nav-search" title={`Поиск действий (${MOD}K)`} onClick={() => setPalette(true)}><span className="nav-tile plain"><IconSearch /></span><span className="nav-label">Поиск</span></button>
        <div className="nav-list">
          {TABS.map((t, i) => (
            <div key={t.id} className="nav-group-wrap">
              {t.group && t.group !== TABS[i - 1]?.group && <div className="nav-group">{t.group}</div>}
              <button className={`nav-item${t.id === current?.id ? " on" : ""}`} title={`${t.title} — ${t.hint}`} onClick={() => goTo(t.id)} style={tileStyle(t.color)}>
                <span className="nav-tile"><t.icon /></span><span className="nav-label">{t.title}</span>
              </button>
            </div>
          ))}
          <button className={`nav-item${tab === "settings" ? " on" : ""}`} title="Настройки и обновления" onClick={() => goTo("settings")} style={tileStyle("#8e8e93")}>
            <span className="nav-tile"><IconGear />{update && <i className="update-dot" />}</span><span className="nav-label">Настройки{update ? " · новое" : ""}</span>
          </button>
          {dock && <><div className="nav-group">Избранное</div><Dock inline /></>}
        </div>
        <button className={`nav-hints${hints ? " on" : ""}`} title={hints ? "Скрыть пояснения в разделах" : "Показать пояснения в разделах"} onClick={() => setPrefs({ hints: !hints })}>
          <IconHelp /><span className="nav-label">{hints ? "Пояснения вкл." : "Пояснения"}</span>
        </button>
      </nav>
      <main className="main">
        {tab === "settings" && <SettingsSection />}
        {current?.id === "ease" && <EaseSection />}
        {current?.id === "library" && <LibrarySection />}
        {current?.id === "project" && <ProjectSection />}
        {current?.id === "myanims" && <MyAnimsSection />}
        {current?.id === "chat" && <ChatSection onOpenSettings={() => goTo("settings")} />}
        {browser && <Browser key={current!.id} id={current!.id} title={browser.title} presets={browser.presets} />}
      </main>
      </div>

      <footer className={`statusbar status-${recent ? status.kind : sel.connected || !inAE() ? "ok" : "error"}`} title={recent ? status.text : info}>
        <span className="status-dot" />
        <span className="status-text">{recent ? status.text : `${sel.connected ? "Подключено" : inAE() ? "Нет связи с AE" : "Демо"} · ${info}`}</span>
        <span className="status-ver">AE Assistant {VERSION}{BUILD ? ` · ${BUILD}` : ""}</span>
      </footer>

      {palette && <Palette commands={commands} onClose={() => setPalette(false)} />}
    </div>
  );
}
