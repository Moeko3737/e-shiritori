// 答え合わせの演出：絵が描かれ、答えが出て、赤ペンで丸つけ。下をねこが歩いていく
import { $, h } from "./util.js";
import { Picture, replay } from "./picture.js";

const PX = 800;
let run = null; // いま流れている演出

export function stopReveal() {
  if (!run) return;
  run.off = true;
  run.cancel?.();
  clearTimeout(run.timer);
  run.wake?.();
  run = null;
  $("#walk").hidden = true;
}

const parts = (s) => [s.guess, s.paper, s.answer, s.pen, s.mark].filter(Boolean);

// とちゅうを飛ばして全部見せる
export function showAll({ steps, end, again }) {
  stopReveal();
  for (const s of steps) for (const el of parts(s)) el.classList.add("on");
  end.classList.add("on");
  again.hidden = false;
}

// 描いていく様子を見せる。終わったら、下描き用のキャンバスは手放す
function drawIn(me, s, ms) {
  return new Promise((done) => {
    const pic = new Picture(s.paper, PX);
    const free = () => {
      for (const l of pic.layers) l.canvas.width = 0;
      done();
    };
    const stop = replay(pic, s.strokes, { ms, done: free });
    me.cancel = () => {
      stop();
      pic.reset(s.strokes);
      pic.show();
      free();
    };
    s.paper.classList.add("on");
  }).then(() => (me.cancel = null));
}

function confetti(box) {
  const colors = ["#e5383b", "#2b62d9", "#24945a", "#ff8fb4", "#ffffff", "#8a4fd0"];
  const rain = h(
    "div",
    { class: "confetti", "aria-hidden": "true" },
    Array.from({ length: 48 }, (_, i) => h("i", { style: `left:${Math.random() * 100}%;background:${colors[i % colors.length]};--x:${Math.random() * 120 - 60}px;--r:${Math.random() * 900 - 450}deg;animation-delay:${Math.random() * 0.9}s;animation-duration:${2 + Math.random() * 1.6}s` }))
  );
  box.append(rain);
  setTimeout(() => rain.remove(), 5000);
}

export async function playReveal(show, finish) {
  const { steps, end, again, party } = show;
  stopReveal();
  const me = (run = { off: false });
  const wait = (ms) =>
    new Promise((r) => {
      me.wake = r;
      me.timer = setTimeout(r, ms);
    });
  const look = (el, block = "center") => el.scrollIntoView({ block, behavior: "smooth" });

  for (const s of steps) for (const el of parts(s)) el.classList.remove("on");
  end.classList.remove("on");
  again.hidden = true;
  scrollTo({ top: 0 });

  const walk = $("#walk");
  const cat = $("#walk-cat");
  $("#walk-dots").replaceChildren(...steps.map(() => h("li")));
  const dots = [...$("#walk-dots").children];
  const act = (name) => {
    cat.className = "";
    void cat.offsetWidth; // 同じ動きを続けて流すため
    cat.className = name;
  };
  walk.style.setProperty("--at", 0);
  walk.hidden = false;
  $("#walk-skip").onclick = () => {
    showAll(show);
    finish();
    end.scrollIntoView({ block: "center" });
  };

  await wait(500);
  for (const [i, s] of steps.entries()) {
    if (me.off) return;
    if (s.guess) {
      look(s.guess);
      s.guess.classList.add("on");
      await wait(950);
      if (me.off) return;
    }
    act("step");
    walk.style.setProperty("--at", steps.length > 1 ? i / (steps.length - 1) : 0);
    look(s.li);
    if (s.strokes) await drawIn(me, s, 1100);
    else s.paper.classList.add("on");
    if (me.off) return;
    await wait(200);
    if (me.off) return;
    s.answer.classList.add("on");
    await wait(700);
    if (me.off) return;
    if (s.pen) {
      s.pen.classList.add("on");
      await wait(350);
      if (me.off) return;
      s.mark.classList.add("on");
      act(s.ok ? "hop" : "slip");
      dots[i].className = s.ok ? "ok" : "ng";
      await wait(750);
    } else {
      dots[i].className = "ok";
      await wait(300);
    }
  }
  if (me.off) return;
  look(end);
  await wait(500);
  if (me.off) return;
  end.classList.add("on");
  if (party) confetti(end);
  walk.hidden = true;
  again.hidden = false;
  run = null;
  finish();
}
