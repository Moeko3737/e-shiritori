import { Pad } from "./pad.js";
import { Picture } from "./picture.js";
import { COLORS, WIDTHS, LAYERS, hasInk } from "./strokes.js";
import { nextHint } from "./hints.js";
import { MORE, recentColors, rememberColor } from "./palette.js";

const $ = (s) => document.querySelector(s);
const pad = new Pad($("#pad"), { key: "es-draft", onChange: refresh });

// ---------- 色・太さ ----------
function setColor(hex) {
  pad.color = hex;
  if (pad.tool === "eraser") pad.tool = "pen";
  refresh();
}
COLORS.forEach((c) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "color";
  b.style.setProperty("--c", c.hex);
  b.setAttribute("aria-label", c.name);
  b.title = c.name;
  b.onclick = () => setColor(c.hex);
  $("#colors").append(b);
});

// もっと色：色見本・最近使った色・自分で作る
const more = document.createElement("button");
more.type = "button";
more.id = "more";
more.className = "color";
more.setAttribute("aria-label", "もっと色を選ぶ");
more.title = "もっと色";
$("#colors").append(more);

function swatch(hex) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "swatch";
  b.style.setProperty("--c", hex);
  b.setAttribute("aria-label", hex);
  b.setAttribute("aria-pressed", String(pad.color === hex));
  b.onclick = () => pickMore(hex);
  return b;
}
function pickMore(hex) {
  rememberColor(hex);
  setColor(hex);
  $("#palette").close();
}
more.onclick = () => {
  const recent = recentColors();
  $("#recent-wrap").hidden = !recent.length;
  $("#recent").replaceChildren(...recent.map(swatch));
  $("#swatches").replaceChildren(...MORE.map(swatch));
  $("#custom").value = pad.color;
  $("#palette").showModal();
};
$("#custom").onchange = (e) => pickMore(e.target.value.toLowerCase());
$("#palette").onclick = (e) => e.target === $("#palette") && $("#palette").close(); // 外側を押したら閉じる
WIDTHS.forEach((w, i) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "width";
  b.style.setProperty("--d", `${[5, 10, 17, 26][i]}px`);
  b.setAttribute("aria-label", ["ほそい", "ふつう", "ふとい", "とてもふとい"][i]);
  b.onclick = () => {
    pad.width = w;
    if (pad.tool === "fill") pad.tool = "pen";
    refresh();
  };
  $("#widths").append(b);
});

for (const tool of ["eraser", "fill"])
  $(`#${tool}`).onclick = () => {
    pad.tool = pad.tool === tool ? "pen" : tool;
    refresh();
  };
$("#undo").onclick = () => pad.undo();
$("#redo").onclick = () => pad.redo();
$("#clear").onclick = () => pad.clear();
window.addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || document.querySelector("dialog[open]")) return;
  e.preventDefault();
  e.shiftKey ? pad.redo() : pad.undo();
});

function refresh() {
  const ink = hasInk(pad.strokes());
  $("#layer").textContent = `レイヤー${pad.layer + 1}`;
  const at = COLORS.findIndex((c) => c.hex === pad.color);
  [...$("#colors").children].forEach((b, i) => b.setAttribute("aria-pressed", String(pad.tool !== "eraser" && (at < 0 ? COLORS.length : at) === i)));
  more.classList.toggle("is-custom", at < 0);
  if (at < 0) more.style.setProperty("--c", pad.color);
  [...$("#widths").children].forEach((b, i) => b.setAttribute("aria-pressed", String(pad.tool !== "fill" && pad.width === WIDTHS[i])));
  $("#widths").style.setProperty("--ink", pad.tool === "eraser" ? "#c3c9d8" : pad.color);
  for (const tool of ["eraser", "fill"]) $(`#${tool}`).setAttribute("aria-pressed", String(pad.tool === tool));
  $("#undo").disabled = !pad.ops.length;
  $("#redo").disabled = !pad.redoOps.length;
  $("#clear").disabled = pad.isEmpty();
  $("#finish").disabled = !ink;
}

for (const b of document.querySelectorAll("[data-close]")) b.onclick = () => b.closest("dialog").close();

// ---------- お題のヒント ----------
let hint = null;
$("#hint").onclick = () => {
  hint = nextHint(hint);
  $("#hint").textContent = `💡 ${hint}`;
  $("#hint").title = "押すと別のお題になります";
};

// ---------- レイヤー ----------
function renderLayers() {
  const rows = pad.picture.order.toReversed().map((l, row) => {
    const li = document.createElement("li");
    const move = document.createElement("div");
    move.className = "layer-move";
    for (const [mark, name, step, end] of [["▲", "手前へ", 1, 0], ["▼", "奥へ", -1, LAYERS - 1]]) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = mark;
      b.setAttribute("aria-label", `レイヤー${l + 1}を${name}`);
      b.disabled = row === end;
      b.onclick = () => {
        pad.moveLayer(l, step);
        renderLayers();
      };
      move.append(b);
    }
    const hidden = pad.hidden.includes(l);
    li.classList.toggle("is-hidden", hidden);
    const pick = document.createElement("button");
    pick.type = "button";
    pick.className = "layer-pick";
    pick.setAttribute("aria-pressed", String(pad.layer === l));
    const thumb = document.createElement("canvas");
    thumb.width = thumb.height = 128;
    pad.picture.thumb(l, thumb);
    pick.append(thumb, `レイヤー${l + 1}`);
    pick.onclick = () => {
      pad.layer = l;
      pad.setHidden(l, false);
      refresh();
      $("#layers").close();
    };
    const eye = document.createElement("button");
    eye.type = "button";
    eye.className = "tool";
    eye.textContent = hidden ? "見せる" : "かくす";
    eye.setAttribute("aria-label", `レイヤー${l + 1}を${eye.textContent}`);
    eye.onclick = () => {
      pad.setHidden(l, !hidden);
      renderLayers();
    };
    const wipe = document.createElement("button");
    wipe.type = "button";
    wipe.className = "tool";
    wipe.textContent = "消す";
    wipe.setAttribute("aria-label", `レイヤー${l + 1}の絵を消す`);
    wipe.disabled = pad.isEmpty(l);
    wipe.onclick = () => {
      pad.clear(l);
      renderLayers();
    };
    li.append(move, pick, eye, wipe);
    return li;
  });
  $("#layer-list").replaceChildren(...rows);
}
$("#layer").onclick = () => {
  renderLayers();
  $("#layers").showModal();
};
$("#layers").onclick = (e) => e.target === $("#layers") && $("#layers").close();

// ---------- 描き終わり：描いた過程を早送りで見る ----------
const view = new Picture($("#replay"));
let raf = 0;

function replay() {
  cancelAnimationFrame(raf);
  const strokes = pad.strokes();
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    view.reset(strokes);
    return view.show();
  }
  const total = strokes.reduce((n, s) => n + s.p.length / 2, 0);
  const ms = Math.min(4000, 800 + total * 6);
  const start = performance.now();
  let at = 0; // 描き終わった線の数
  let done = 0; // 描き終わった点の数
  view.reset([]);
  const step = (now) => {
    const goal = Math.ceil(Math.max(0, Math.min(1, (now - start) / ms)) * total);
    while (at < strokes.length && done < goal) {
      const n = strokes[at].p.length / 2;
      view.add(strokes[at], goal - done);
      if (done + n > goal) break;
      done += n;
      at++;
    }
    view.show();
    if (now - start < ms) return void (raf = requestAnimationFrame(step));
    view.reset(strokes); // 最後にきれいに描き直す
    view.show();
  };
  raf = requestAnimationFrame(step);
}
$("#finish").onclick = () => {
  $("#done").showModal();
  replay();
};
$("#again").onclick = replay;
$("#done").onclose = () => cancelAnimationFrame(raf);

refresh();
