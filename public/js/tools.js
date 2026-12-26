// 道具箱：色・太さ・塗りつぶし・消しゴム・もどす・レイヤー
import { Pad } from "./pad.js";
import { COLORS, WIDTHS, LAYERS, hasInk } from "./strokes.js";
import { MORE, recentColors, rememberColor } from "./palette.js";
import { SHAPES } from "./shapes.js";
import { cursorFor } from "./cursor.js";
import { $ } from "./util.js";

export const pad = new Pad($("#pad"), { key: "es-draft", onChange: refresh });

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
// 図形：一覧からえらぶ。使っているときにもう一度押すとペンに戻る
const shapeButtons = SHAPES.map((s) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "shape-pick";
  const mark = document.createElement("span");
  mark.textContent = s.mark;
  mark.setAttribute("aria-hidden", "true");
  b.append(mark, s.name);
  b.onclick = () => {
    pad.shape = s.id;
    pad.tool = "shape";
    refresh();
    $("#shapes").close();
  };
  return b;
});
$("#shape-list").append(...shapeButtons);
$("#shape").onclick = () => {
  if (pad.tool !== "shape") return $("#shapes").showModal();
  pad.tool = "pen";
  refresh();
};
$("#shapes").onclick = (e) => e.target === $("#shapes") && $("#shapes").close();
$("#undo").onclick = () => pad.undo();
$("#redo").onclick = () => pad.redo();
$("#clear").onclick = () => pad.clear();
window.addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || document.querySelector("dialog[open]") || $("#draw").hidden) return;
  e.preventDefault();
  e.shiftKey ? pad.redo() : pad.undo();
});

const setCursor = () => ($("#pad").style.cursor = cursorFor(pad, $("#pad").clientWidth));
new ResizeObserver(setCursor).observe($("#pad"));

function refresh() {
  setCursor();
  const ink = hasInk(pad.strokes());
  $("#layer").textContent = `レイヤー${pad.layer + 1}`;
  const at = COLORS.findIndex((c) => c.hex === pad.color);
  [...$("#colors").children].forEach((b, i) => b.setAttribute("aria-pressed", String(pad.tool !== "eraser" && (at < 0 ? COLORS.length : at) === i)));
  more.classList.toggle("is-custom", at < 0);
  if (at < 0) more.style.setProperty("--c", pad.color);
  [...$("#widths").children].forEach((b, i) => b.setAttribute("aria-pressed", String(pad.tool !== "fill" && pad.width === WIDTHS[i])));
  $("#widths").style.setProperty("--ink", pad.tool === "eraser" ? "#c3c9d8" : pad.color);
  $("#shape").textContent = pad.tool === "shape" ? SHAPES.find((s) => s.id === pad.shape).name : "図形";
  for (const tool of ["eraser", "fill", "shape"]) $(`#${tool}`).setAttribute("aria-pressed", String(pad.tool === tool));
  $("#undo").disabled = !pad.ops.length;
  $("#redo").disabled = !pad.redoOps.length;
  $("#clear").disabled = pad.isEmpty();
  $("#finish").disabled = !ink;
}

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

refresh();
