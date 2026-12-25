// 見る画面：トップ、列のページ、答え合わせ
import { $, h, api, ask, memo, toast } from "./util.js";
import { drawPicture } from "./picture.js";
import { GOAL } from "./word.js";

// ---------- 絵の部品 ----------
export function picture(p, px, label) {
  if (p.hidden) return h("div", { class: "paper hid" }, "非表示");
  const c = h("canvas", { class: "paper", role: "img", "aria-label": label || `${p.pos}枚目の絵` });
  drawPicture(c, p.strokes, px);
  return c;
}

// 画面に入ったときに列の中身を読みこむ（1本につき1回の通信ですむ）
const cache = new Map();
export async function loadChain(id, fresh = false) {
  if (!fresh && cache.has(id)) return cache.get(id);
  const c = await api("GET", `chain/${id}`);
  if (!c.error) cache.set(id, c);
  return c;
}
const seen = new IntersectionObserver((es) => {
  for (const e of es) {
    if (!e.isIntersecting) continue;
    seen.unobserve(e.target);
    e.target.load();
  }
}, { rootMargin: "200px" });

// 8つのマス。描かれた分だけ絵が入り、残りは点線
function film(count, chain) {
  const slots = chain?.done ? count : GOAL;
  return h("ol", { class: "film", "aria-hidden": "true" }, Array.from({ length: slots }, (_, i) => h("li", {}, chain?.pics?.[i] ? picture(chain.pics[i], 120) : i < count ? h("div", { class: "paper" }) : null)));
}

// ---------- トップ ----------
function openCard(c) {
  const left = GOAL - c.count;
  const big = h("div", { class: "paper big" });
  const strip = h("div", {}, film(c.count));
  const card = h(
    "a",
    { class: `card${left === 1 ? " last-one" : ""}`, href: `#/c/${c.id}` },
    big,
    strip,
    h("p", { class: "card-foot" }, h("strong", {}, left === 1 ? "あと1枚で完成！" : c.count < 3 ? `はじまったばかり ${c.count}/${GOAL}` : `${c.count}/${GOAL}枚`), h("span", { class: c.busy ? "busy" : "cta" }, c.mine ? "描いているとちゅう" : c.busy ? "だれかが描いています" : "続きを描く"))
  );
  card.load = async () => {
    const d = await loadChain(c.id, true);
    if (d.error || !d.pics.length) return;
    big.replaceWith(Object.assign(picture(d.pics.at(-1), 600, "いちばん新しい絵"), {}));
    card.firstChild.classList.add("big");
    strip.replaceChildren(film(d.count, d));
  };
  seen.observe(card);
  return h("li", {}, card);
}

function doneCard(c) {
  const strip = h("div", {}, film(c.count, { done: true }));
  const card = h("a", { class: "card done", href: `#/c/${c.id}`, "aria-label": `完成した列（${c.count}枚）の答え合わせを見る` }, strip, h("p", { class: "card-foot" }, h("strong", {}, `${c.count}枚`), h("span", { class: "cta" }, "答え合わせを見る")));
  card.load = async () => {
    const d = await loadChain(c.id);
    if (!d.error) strip.replaceChildren(film(d.count, d));
  };
  seen.observe(card);
  return h("li", {}, card);
}

export function renderHome(home, task, resume) {
  const bands = [];
  if (task) bands.push(h("button", { class: "band", type: "button", onclick: resume }, "✏️ 描きかけの絵があるよ", h("b", {}, "つづきを描く")));
  for (const id of home.notices) bands.push(h("a", { class: "band party", href: `#/c/${id}` }, "🎉 あなたが参加した列が完成したよ！", h("b", {}, "答え合わせ")));
  $("#bands").replaceChildren(...bands);

  $("#open").replaceChildren(...home.open.map(openCard));
  $("#open-empty").hidden = home.open.length > 0;
  $("#start-block").textContent = home.startBlock || "";
  $("#start").classList.toggle("is-off", Boolean(home.startBlock));
  $("#start").setAttribute("href", home.startBlock ? "#/" : "#/new");

  $("#gallery").replaceChildren(...home.gallery.map(doneCard));
  $("#gallery-empty").hidden = home.gallery.length > 0;
  const more = $("#gallery-more");
  let last = home.gallery.at(-1);
  more.hidden = home.gallery.length < 12;
  more.onclick = async () => {
    const r = await api("GET", `gallery?before=${last.doneAt}`);
    if (r.error) return toast(r.error);
    $("#gallery").append(...r.items.map(doneCard));
    last = r.items.at(-1) || last;
    more.hidden = r.items.length < 12;
  };
}

// ---------- 絵のメニュー（通報・非表示） ----------
function picMenu(p, me, reload) {
  if (!me || p.hidden) return null;
  const run = async (path, ok) => {
    const r = await api("POST", `pic/${p.id}/${path}`);
    toast(r.error || ok);
    if (!r.error) reload();
  };
  const items = [];
  if (p.mine || me.admin)
    items.push(["この絵を非表示にする", async () => (await ask("この絵を非表示にする？ あとから元には戻せないよ。", "非表示にする", "やめる")) === 0 && run("hide", "非表示にしたよ")]);
  if (!p.mine) items.push(["通報する", async () => (await ask("おやくそくに合わない絵として、通報する？", "通報する", "やめる")) === 0 && run("report", "知らせてくれてありがとう")]);
  if (!p.mine && me.admin)
    items.push(["描いた人を止める", async () => (await ask("この人のアカウントを止めて、描いた絵をすべて消す？ 元には戻せないよ。", "止める", "やめる")) === 0 && run("ban", "止めました")]);
  return h("details", { class: "menu" }, h("summary", { "aria-label": `${p.pos}枚目の絵のメニュー` }, "⋯"), h("div", {}, items.map(([t, f]) => h("button", { type: "button", onclick: f }, t))));
}

// ---------- つなぎ中の列 ----------
export function renderOpen(c, me, start, reload) {
  const last = c.pics.at(-1);
  const old = c.pics.slice(0, -1);
  $("#chain").replaceChildren(
    h("h2", {}, `${c.count + 1}人目をぼしゅう中`),
    h("p", { class: "lead" }, "これまでの絵を見て、最後の絵の名前を当ててね。答えは、完成するまでひみつ。"),
    old.length ? h("ol", { class: "past" }, old.map((p) => h("li", {}, picture(p, 400), h("span", { class: "num" }, p.pos), picMenu(p, me, reload)))) : null,
    h("div", { class: "latest" }, picture(last, 1000), h("span", { class: "num" }, last.pos), picMenu(last, me, reload)),
    h("p", { class: "ask" }, last.hidden ? "最後の絵は非表示になっています。それまでの絵から想像して続けてね" : "この絵は、なんだろう？"),
    c.busy
      ? h("p", { class: "wait" }, "いま、ほかの人が続きを描いているよ。少し待つか、別の列を見てみてね")
      : last.mine && !me?.admin
        ? h("p", { class: "wait" }, "あなたの絵の続きを待っているところ。だれかがつないでくれるのを楽しみにしてね")
        : startBox(start, c.until ? "つづきを描く" : "続きを描く（10分）"),
    h("a", { class: "back", href: "#/" }, "ほかの列を見る")
  );
}

export function renderNew(start) {
  $("#chain").replaceChildren(
    h("h2", {}, "新しい列を始める"),
    h("p", { class: "lead" }, "すきなものを1つ描いてね。そこから、みんながしりとりをつないでくれるよ。「ん」で終わるものはなし。"),
    startBox(start, "1枚目を描く"),
    h("a", { class: "back", href: "#/" }, "もどる")
  );
}

function startBox(start, label) {
  return h(
    "div",
    { class: "start-box" },
    h("ul", {}, h("li", {}, "オリジナルの絵で遊んでね（アニメやゲームのキャラ、ロゴ、実在の人、文字はなしでお願いします）"), h("li", {}, "完成した列は、ギャラリーで公開されます。絵の著作権はあなたのもので、あとから非表示にもできます")),
    h("button", { type: "button", class: "go", onclick: start }, label)
  );
}

// ---------- 答え合わせ ----------
let playing = 0;
export function stopReveal() {
  clearTimeout(playing);
}

export function renderDone(c, me, reload) {
  stopReveal();
  const links = c.pics.slice(1);
  const ok = links.filter((p) => p.ok).length;
  const steps = [];
  const add = (el) => (steps.push(el), el);

  const list = h(
    "ol",
    { class: "reveal" },
    c.pics.map((p, i) => {
      const prev = c.pics[i - 1];
      const link =
        prev &&
        add(
          h(
            "div",
            { class: `link ${p.ok ? "ok" : "ng"}` },
            p.guess === undefined ? null : h("p", { class: "guess" }, p.hit ? ["「", h("b", {}, p.guess), "」だ！と見ぬいて"] : p.guess ? ["「", h("b", {}, p.guess), "」だと思って…"] : "わからなかったけど…"),
            h("span", { class: "mark" }, p.ok ? "⭕ つながった" : "❌ つながってない")
          )
        );
      return h(
        "li",
        {},
        link,
        h("div", { class: "frame" }, picture(p, 1000), h("span", { class: "num" }, p.pos), picMenu(p, me, reload)),
        add(h("div", { class: "answer" }, p.hidden ? h("b", {}, "？？？") : h("b", {}, p.answer), h("span", {}, p.hidden ? "この絵は非表示になりました" : p.name || "ななしさん")))
      );
    })
  );
  const end = add(
    h(
      "div",
      { class: "result" },
      c.finale ? h("p", { class: "finale" }, "🎉「ん」で、きれいにしめくくり！") : null,
      h("p", { class: "score" }, ok === links.length ? "ぜんぶつながった！" : `${links.length}か所のうち、${ok}か所つながった`),
      c.how === "stale" ? h("p", {}, "続きがしばらくなかったので、ここで答え合わせになりました") : null,
      h("a", { class: "go", href: "#/" }, "ほかの列も見る")
    )
  );
  // まず答えをかくして、1つずつめくる。2回目からは全部見せる
  const key = "es-seen";
  const before = memo.get(key) || [];
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const show = h("button", { type: "button", class: "tool skip" }, "全部めくる");
  const again = h("button", { type: "button", class: "tool again" }, "もう一度、順番にめくる");
  const all = () => {
    stopReveal();
    for (const s of steps) s.classList.add("on");
    show.hidden = true;
    again.hidden = calm;
    memo.set(key, [c.id, ...before.filter((x) => x !== c.id)].slice(0, 200));
  };
  const play = () => {
    for (const s of steps) s.classList.remove("on");
    show.hidden = false;
    again.hidden = true;
    let i = 0;
    const next = () => {
      const s = steps[i++];
      s.classList.add("on");
      s.scrollIntoView({ block: "center", behavior: "smooth" });
      if (i === steps.length) all();
      else playing = setTimeout(next, s.classList.contains("link") ? 1100 : 1500);
    };
    playing = setTimeout(next, 900);
  };
  show.onclick = all;
  again.onclick = () => {
    scrollTo({ top: 0 });
    play();
  };
  $("#chain").replaceChildren(h("h2", {}, "答え合わせ"), again, list, end, show);
  if (calm || before.includes(c.id)) all();
  else play();
}
