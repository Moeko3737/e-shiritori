import { Pad } from "./pad.js";
import { COLORS, WIDTHS, SIZE, drawAll, drawStroke, finalStrokes, hasInk, paper } from "./strokes.js";
import { nextHint } from "./hints.js";

const $ = (s) => document.querySelector(s);
const pad = new Pad($("#pad"), { key: "es-draft", onChange: refresh });

// ---------- 色・太さ ----------
COLORS.forEach((c, i) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "color";
  b.style.setProperty("--c", c.hex);
  b.setAttribute("aria-label", c.name);
  b.title = c.name;
  b.onclick = () => {
    pad.color = i;
    pad.erasing = false;
    refresh();
  };
  $("#colors").append(b);
});
WIDTHS.forEach((w, i) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "width";
  b.style.setProperty("--d", `${[5, 10, 17, 26][i]}px`);
  b.setAttribute("aria-label", ["ほそい", "ふつう", "ふとい", "とてもふとい"][i]);
  b.onclick = () => {
    pad.width = w;
    refresh();
  };
  $("#widths").append(b);
});

$("#eraser").onclick = () => {
  pad.erasing = !pad.erasing;
  refresh();
};
$("#undo").onclick = () => pad.undo();
$("#redo").onclick = () => pad.redo();
$("#clear").onclick = () => pad.clear();
window.addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z" || $("#done").open) return;
  e.preventDefault();
  e.shiftKey ? pad.redo() : pad.undo();
});

function refresh() {
  const ink = hasInk(pad.ops);
  [...$("#colors").children].forEach((b, i) => b.setAttribute("aria-pressed", String(!pad.erasing && pad.color === i)));
  [...$("#widths").children].forEach((b, i) => b.setAttribute("aria-pressed", String(pad.width === WIDTHS[i])));
  $("#widths").style.setProperty("--ink", pad.erasing ? "#c3c9d8" : COLORS[pad.color].hex);
  $("#eraser").setAttribute("aria-pressed", String(pad.erasing));
  $("#undo").disabled = !pad.ops.length;
  $("#redo").disabled = !pad.redoOps.length;
  $("#clear").disabled = !ink;
  $("#finish").disabled = !ink;
}

// ---------- お題のヒント ----------
let hint = null;
$("#hint").onclick = () => {
  hint = nextHint(hint);
  $("#hint").textContent = `💡 ${hint}`;
  $("#hint").title = "押すと別のお題になります";
};

// ---------- 描き終わり：描いた過程を早送りで見る ----------
const view = $("#replay");
view.width = view.height = SIZE * 2;
const vctx = view.getContext("2d");
vctx.scale(2, 2);
let raf = 0;

function replay() {
  cancelAnimationFrame(raf);
  const strokes = finalStrokes(pad.ops);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return drawAll(vctx, strokes);
  const total = strokes.reduce((n, s) => n + s.p.length / 2, 0);
  const ms = Math.min(4000, 800 + total * 6);
  const start = performance.now();
  const step = (now) => {
    let left = Math.ceil(Math.min(1, (now - start) / ms) * total);
    paper(vctx);
    for (const s of strokes) {
      if (left <= 0) break;
      drawStroke(vctx, s, left);
      left -= s.p.length / 2;
    }
    if (now - start < ms) raf = requestAnimationFrame(step);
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
