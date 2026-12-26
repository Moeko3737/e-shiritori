// PC で描くときのカーソル：これから描く線と同じ色・太さの丸。消しゴムは白い丸、塗りつぶしは色つきのしずく
import { SIZE } from "./size.js";

export function cursorFor({ tool, color, width }, padWidth) {
  if (!padWidth) return "";
  const svg = (w, h, body) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)}")`;
  if (tool === "fill") {
    // 左上のとがった先が、塗る場所
    return `${svg(30, 30, `<path d="M3 3C16 5 26 11 26 18a8.5 8.5 0 0 1-17 0C9 13 5 9 3 3Z" fill="${color}" stroke="#fff" stroke-width="4"/><path d="M3 3C16 5 26 11 26 18a8.5 8.5 0 0 1-17 0C9 13 5 9 3 3Z" fill="${color}" stroke="#22263a" stroke-width="2"/>`)} 3 3, crosshair`;
  }
  const d = Math.max(3, (width * padWidth) / SIZE); // 画面の上での太さ
  const box = Math.min(128, Math.ceil(d / 2) * 2 + 6);
  const c = box / 2;
  // 紙と同じような色でも見えるように、白と紺の細いふちを付ける
  const ring = `<circle cx="${c}" cy="${c}" r="${d / 2 + 1.5}" fill="none" stroke="#fff" stroke-width="1.5"/><circle cx="${c}" cy="${c}" r="${d / 2 + 0.5}" fill="${tool === "eraser" ? "#ffffff" : color}" stroke="#22263a" stroke-width="1"/>`;
  return `${svg(box, box, ring)} ${Math.round(c)} ${Math.round(c)}, crosshair`;
}
