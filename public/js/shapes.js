// 図形：押した場所から、離した場所までの大きさで描く。できあがりはふつうの線と同じデータになる
import { SIZE } from "./size.js";

export const SHAPES = [
  { id: "circle", mark: "○", name: "まる" },
  { id: "rect", mark: "▢", name: "しかく" },
  { id: "triangle", mark: "△", name: "さんかく" },
  { id: "line", mark: "／", name: "まっすぐ" },
];

const clamp = (n) => Math.max(0, Math.min(SIZE, Math.round(n)));

// (x0, y0) から (x1, y1) までの図形の点の並び。小さすぎるときは null
//   even: 縦と横を同じ長さに（まっすぐな線は 45 度ずつに）そろえる
export function shapePoints(id, x0, y0, x1, y1, even = false) {
  let w = x1 - x0;
  let h = y1 - y0;
  if (Math.hypot(w, h) < 6) return null;
  if (id === "line") {
    if (even) {
      const a = Math.round(Math.atan2(h, w) / (Math.PI / 4)) * (Math.PI / 4);
      const r = Math.hypot(w, h);
      [w, h] = [Math.cos(a) * r, Math.sin(a) * r];
    }
    return [x0, y0, x0 + w, y0 + h].map(clamp);
  }
  if (even) {
    // 紙からはみ出して形がくずれないように、入る大きさまで
    const room = Math.min(w < 0 ? x0 : SIZE - x0, h < 0 ? y0 : SIZE - y0);
    const r = Math.min(Math.max(Math.abs(w), Math.abs(h)), room);
    w = Math.sign(w || 1) * r;
    h = Math.sign(h || 1) * r;
  }
  if (id === "circle") {
    // 点が細かすぎると、整数にまるめたときにでこぼこする。大きさに合わせた数の点を、なめらかにつなぐ
    const n = Math.max(10, Math.min(32, Math.round((Math.abs(w) + Math.abs(h)) / 14)));
    const grow = 1 / Math.cos(Math.PI / n); // 曲線は点の少し内側を通るので、その分だけ外へ
    const at = (i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      return [x0 + (w / 2) * (1 + Math.cos(a) * grow), y0 + (h / 2) * (1 + Math.sin(a) * grow)];
    };
    // 1周したあと少しだけ重ねて、つなぎ目が見えないようにする
    const mid = (i) => [(at(i)[0] + at(i + 1)[0]) / 2, (at(i)[1] + at(i + 1)[1]) / 2];
    return [mid(0), ...Array.from({ length: n + 1 }, (_, i) => at(i + 1)), mid(1)].flat().map(clamp);
  }
  const [a, ...rest] =
    id === "triangle"
      ? [[x0 + w / 2, y0], [x0 + w, y0 + h], [x0, y0 + h]]
      : [[x0, y0], [x0 + w, y0], [x0 + w, y0 + h], [x0, y0 + h]];
  // 線は点と点をなめらかにつなぐので、角は同じ点を2つ重ねてとがらせる
  return [a, ...rest.flatMap((p) => [p, p]), a].flat().map(clamp);
}
