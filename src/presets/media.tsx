import { setBusy } from "../lib/busy";
import { decodeFile, detectBeats, toCompTimes } from "../lib/beats";
import { callHost } from "../lib/cep";
import { copyText } from "../lib/clipboard";
import { getPrefs, setStatus } from "../lib/store";
import { splitSegments, transcribe } from "../lib/stt";
import { humanError } from "../tools/errors";
import { addMarkers, morph, subtitles } from "../tools/ae/audio";
import { act, slider, type Ctl, type Preset, type Values } from "./types";
import type { ToolResult } from "../tools/types";

// Долгие действия со звуком: читаем файл и считаем в панели, а в AE только ставим результат.
async function step<T>(text: string, fn: () => Promise<T>): Promise<T> {
  setStatus({ kind: "busy", text });
  return fn();
}

async function withAudio(run: (info: any) => Promise<ToolResult | null>): Promise<ToolResult | null> {
  setBusy(true);
  try {
    const info = await callHost("ae.audioInfo");
    if (!info.ok) { setStatus({ kind: "error", text: humanError(info.code, info) }); return null; }
    return await run(info);
  } catch (e) {
    setStatus({ kind: "error", text: (e as Error).message ?? String(e) });
    return null;
  } finally {
    setBusy(false);
  }
}

const bars = <div className="beat-stage">{Array.from({ length: 16 }, (_, i) => <span key={i} style={{ animationDelay: `${(i % 4) * 0.12}s`, height: `${30 + ((i * 37) % 60)}%` }} />)}</div>;

export const BEATS: Preset = {
  id: "beats", title: "Маркеры на биты", subtitle: "Найти удары в музыке", group: "Звук",
  controls: [
    { type: "seg", key: "mode", label: "Ловить", value: "bass", options: [{ value: "bass", label: "Бочку (бас)" }, { value: "all", label: "Все акценты" }] },
    slider("sens", "Чувствительность", 60, 0, 100, 1, "%"),
    slider("gap", "Не чаще чем раз в", 0.3, 0.05, 2, 0.05, "с"),
    { type: "seg", key: "target", label: "Куда", value: "comp", options: [{ value: "comp", label: "На композицию" }, { value: "layer", label: "На слой звука" }] },
    { type: "toggle", key: "replace", label: "Заменить прошлые маркеры битов", value: true },
  ] as Ctl[],
  preview: () => ({ kind: "node", node: bars }),
  hint: () => "Выделите слой с музыкой (или он найдётся сам)",
  applyLabel: "Найти биты",
  run: (v: Values) => withAudio(async (info) => {
    const { samples, sampleRate } = await step(`Читаю звук «${info.name}»…`, () => decodeFile(String(info.path)));
    const raw = await step("Ищу биты…", async () => detectBeats(samples, sampleRate, { bass: v.mode === "bass", sensitivity: v.sens / 100, minGap: v.gap }));
    const times = toCompTimes(raw, info);
    if (!times.length) { setStatus({ kind: "error", text: "Битов не нашлось — увеличьте чувствительность." }); return null; }
    setBusy(false);
    const r = await addMarkers.run({ times, comment: "Бит", target: v.target, layerIndex: Number(info.index), replace: v.replace });
    setStatus({ kind: r.ok ? "ok" : "error", text: r.message });
    return r;
  }),
};

const caption = <div className="sub-stage"><span>Так будут выглядеть субтитры</span></div>;

export const SUBTITLES: Preset = {
  id: "subtitles", title: "Субтитры из звука", subtitle: "Речь → слои по фразам или весь текст целиком", group: "Субтитры",
  controls: [
    { type: "seg", key: "mode", label: "Что сделать", value: "layers", options: [{ value: "layers", label: "Слои по фразам" }, { value: "full", label: "Весь текст" }] },
    { type: "seg", key: "lang", label: "Язык", value: "auto", options: [{ value: "auto", label: "Авто" }, { value: "ru", label: "Рус" }, { value: "en", label: "Eng" }, { value: "uk", label: "Укр" }] },
    slider("chars", "Символов в строке", 42, 15, 90, 1),
    { type: "seg", key: "pos", label: "Где", value: "bottom", options: [{ value: "bottom", label: "Внизу" }, { value: "center", label: "По центру" }] },
    { type: "toggle", key: "style", label: "Стиль из «Копировать стиль»", value: true },
  ] as Ctl[],
  preview: () => ({ kind: "node", node: caption }),
  hint: () => (getPrefs().sttKey || getPrefs().sttProvider === "custom" ? "Выделите слой со звуком или видео с речью" : "Нужен ключ Groq или OpenAI — шестерёнка → «Субтитры»"),
  applyLabel: "Распознать",
  run: (v: Values) => withAudio(async (info) => {
    const segs = await step(`Распознаю речь «${info.name}»… (может занять минуту)`, () => transcribe(String(info.path), v.lang));
    if (v.mode === "full") return fullText(segs, String(info.name));
    const k = (Number(info.stretch) || 100) / 100;
    const parts = splitSegments(segs, v.chars)
      .map((s) => ({ ...s, start: Number(info.startTime) + s.start * k, end: Number(info.startTime) + s.end * k }))
      .filter((s) => s.end > Number(info.inPoint) && s.start < Number(info.outPoint));
    if (!parts.length) { setStatus({ kind: "error", text: "Речь не распознана." }); return null; }
    setBusy(false);
    const r = await subtitles.run({ segments: parts, position: v.pos, style: v.style ? getPrefs().textStyle : null });
    setStatus({ kind: r.ok ? "ok" : "error", text: r.message });
    return r;
  }),
};

/** Весь распознанный текст: в буфер обмена и в .txt на рабочий стол. */
async function fullText(segs: { text: string }[], name: string): Promise<null> {
  const text = segs.map((s) => s.text).join(" ").replace(/\s+/g, " ").trim();
  if (!text) { setStatus({ kind: "error", text: "Речь не распознана." }); return null; }
  await copyText(text);
  let where = "";
  try {
    const w = window as any, req = typeof w.require === "function" ? w.require : w.cep_node?.require;
    if (req) {
      const fs = req("fs"), path = req("path"), os = req("os");
      const dir = fs.existsSync(path.join(os.homedir(), "Desktop")) ? path.join(os.homedir(), "Desktop") : os.homedir();
      const base = name.replace(/[\\/:*?"<>|]/g, "_").replace(/\.[^.]+$/, "");
      let file = path.join(dir, `${base} — текст.txt`);
      for (let n = 2; fs.existsSync(file); n++) file = path.join(dir, `${base} — текст ${n}.txt`); // чужой файл не перезаписываем
      fs.writeFileSync(file, text + "\n", "utf8");
      where = ` и в файл «${path.basename(file)}» на рабочем столе`;
    }
  } catch { /* только буфер */ }
  const words = text.split(" ").length;
  setStatus({ kind: "ok", text: `Весь текст (${words} слов) — в буфере обмена${where}. Начало: «${text.slice(0, 80)}${text.length > 80 ? "…" : ""}»` });
  return null;
}

const morphStage = <div className="morph-stage"><span /></div>;

export const MORPH: Preset = {
  id: "morph", title: "Морфинг фигур", subtitle: "Одна фигура перетекает в другую", group: "Морфинг",
  controls: [slider("duration", "Длительность", 1, 0.1, 10, 0.05, "с")],
  preview: () => ({ kind: "node", node: morphStage }),
  hint: (_v, sel) => (sel.selected === 2 ? "Сначала выделенная фигура перетечёт во вторую" : "Выделите ровно две шейп-фигуры: сначала «из», потом «в»"),
  build: (v) => act(morph, { duration: v.duration }),
};
