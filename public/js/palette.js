// 「もっと色」の色見本。色あい12 × 明るさ6 と、白〜黒
function hsl(h, s, l) {
  const f = (n) => {
    const k = (n + h / 30) % 12;
    const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
    return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))))
      .toString(16)
      .padStart(2, "0");
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}
const HUES = [0, 18, 34, 48, 75, 120, 160, 188, 210, 235, 270, 325];
const TONES = [[85, 91], [88, 78], [88, 64], [80, 50], [72, 36], [60, 22]]; // [あざやかさ, 明るさ] うすい→こい

export const MORE = [
  ...TONES.flatMap(([s, l]) => HUES.map((h) => hsl(h, s, l))),
  ...HUES.map((_, i) => hsl(225, 6, Math.round(100 - (i * 100) / 11))),
];

const KEY = "es-colors";
export function recentColors() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY));
    if (Array.isArray(v)) return v.filter((c) => /^#[0-9a-f]{6}$/.test(c)).slice(0, 12);
  } catch {}
  return [];
}
export function rememberColor(c) {
  try {
    localStorage.setItem(KEY, JSON.stringify([c, ...recentColors().filter((x) => x !== c)].slice(0, 12)));
  } catch {}
}
