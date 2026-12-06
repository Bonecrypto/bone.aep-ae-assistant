/*
 * Выражения ссылаются на ползунки слоя (effect("Вигл1 · частота")(1)). Если аниматор или
 * выражение скопировать на другой слой (Ctrl+C / Ctrl+V), ползунки туда не переезжают — и
 * выражение ломается. Поэтому каждое такое обращение заворачивается в SL(имя, значение):
 * есть ползунок — берём его, нет — значение, которое стояло в панели при применении.
 */
type Ctl = { name: string; value?: number; type?: string };
const HELPER = "function SL(n, d) { try { return effect(n)(1); } catch (err) { return d; } }";

export function withFallbacks(code: string, controls: Ctl[] | undefined, skip = ""): string {
  if (!code || !controls?.length) return code;
  let out = code, used = false;
  for (const c of controls) {
    if (typeof c.value !== "number" || !Number.isFinite(c.value) || c.name === skip) continue;
    if (c.type && !["slider", "angle", "checkbox"].includes(c.type)) continue;
    const lit = `effect(${JSON.stringify(c.name)})(1)`;
    if (!out.includes(lit)) continue;
    out = out.split(lit).join(`SL(${JSON.stringify(c.name)}, ${c.value})`);
    used = true;
  }
  if (!used || out.includes(HELPER)) return out;
  // первая строка-комментарий (подпись «AE Assistant …») остаётся первой
  const nl = out.indexOf("\n");
  return out.startsWith("//") && nl > 0 ? `${out.slice(0, nl + 1)}${HELPER}\n${out.slice(nl + 1)}` : `${HELPER}\n${out}`;
}
