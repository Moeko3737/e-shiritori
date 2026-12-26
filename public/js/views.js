// 見る画面：トップ、列のページ、答え合わせ
import { $, h, api, fill, ask, memo, toast } from "./util.js";
import { drawPicture } from "./picture.js";
import { GOAL } from "./word.js";
import { playReveal, showAll, stopReveal } from "./reveal.js";

export { stopReveal };

// ---------- 絵の部品 ----------
export function picture(p, px, label) {
  if (p.hidden) return h("div", { class: "paper hid" }, "非表示");
  const c = h("canvas", { class: "paper", role: "img", "aria-label": label || `${p.pos}枚目の絵` });
  drawPicture(c, p.strokes, px);
  return c;
}

// 画面に入ったときに列の中身を読みこむ（1本につき1回の通信ですむ）
export const loadChain = (id) => api("GET", `chain/${id}`);
// 一覧用の小さい絵。版（v）が同じなら、もう一度は取りに行かない
const cache = new Map();
async function loadThumbs({ id, v }) {
  const key = `${id}?v=${v}`;
  if (!cache.has(key)) {
    const t = await api("GET", `thumbs/${key}`);
    if (t.error) return t;
    cache.set(key, t);
  }
  return cache.get(key);
}
const seen = new IntersectionObserver((es) => {
  for (const e of es) {
    if (!e.isIntersecting) continue;
    seen.unobserve(e.target);
    e.target.load();
  }
}, { rootMargin: "200px" });

// 8つのマス。描かれた分だけ絵が入り、残りは点線
export function film(count, chain) {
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
    c.joined ? h("span", { class: "joined" }, "参加中") : null,
    strip,
    h("p", { class: "card-foot" }, h("strong", {}, left === 1 ? "あと1枚で完成！" : c.count < 3 ? `はじまったばかり ${c.count}/${GOAL}` : `${c.count}/${GOAL}枚`), h("span", { class: c.busy ? "busy" : "cta" }, c.mine ? "描いているとちゅう" : c.busy ? "だれかが描いています" : "続きを描く"))
  );
  card.load = async () => {
    const d = await loadThumbs(c);
    if (d.error) return;
    big.replaceWith(Object.assign(picture(d.pics.at(-1), 600, "いちばん新しい絵"), {}));
    card.firstChild.classList.add("big");
    strip.replaceChildren(film(c.count, d));
  };
  seen.observe(card);
  return h("li", {}, card);
}

function doneCard(c) {
  const strip = h("div", {}, film(c.count, { done: true }));
  const card = h("a", { class: "card done", href: `#/c/${c.id}`, "aria-label": `完成した列（${c.count}枚）の答え合わせを見る` }, strip, h("p", { class: "card-foot" }, h("strong", {}, `${c.count}枚${c.joined ? "・参加した列" : ""}`), h("span", { class: "cta" }, "答え合わせを見る")));
  card.load = async () => {
    const d = await loadThumbs(c);
    if (!d.error) strip.replaceChildren(film(c.count, { ...d, done: true }));
  };
  seen.observe(card);
  return h("li", {}, card);
}

// 変わったカードだけを作り直す（ほかの絵がちらつかないように）
const kept = new Map();
function cards(list, box, make, pop) {
  const old = new Set([...box.children]);
  const items = list.map((c) => {
    const key = JSON.stringify(c);
    const had = kept.get(c.id);
    if (had?.key === key && old.has(had.li)) return had.li;
    const li = make(c);
    if (pop) li.classList.add("pop");
    kept.set(c.id, { key, li });
    return li;
  });
  // 並びも同じなら触らない（キーボードで選んでいるところを外さないため）
  if (items.length !== box.children.length || items.some((li, i) => li !== box.children[i])) box.replaceChildren(...items);
}

// 一覧の中身。home は読みこんだとき、または変化を受け取ったときの状態
export function updateLists(home, live = false) {
  cards(home.open, $("#open"), openCard, live);
  $("#open-empty").hidden = home.open.length > 0;
  const full = home.open.length > 0 && home.open.every((c) => c.busy);
  const block = home.crowded || home.tooSoon;
  $("#start-block").textContent = !block ? "" : full ? "いまは、どの列もだれかが描いているところ。10分くらいで空くので、完成した列を見て待っててね" : block;
  $("#start").classList.toggle("is-off", Boolean(block));
  $("#start").setAttribute("href", block ? "#/" : "#/new");
  // 「もっと見る」で足した古い列は残す
  const first = home.gallery;
  const ids = new Set(first.map((c) => c.id));
  const oldest = first.at(-1)?.doneAt ?? 0;
  shown = [...first, ...(live && first.length === 12 ? shown.filter((c) => !ids.has(c.id) && c.doneAt < oldest) : [])];
  cards(shown, $("#gallery"), doneCard, live);
  $("#gallery-empty").hidden = shown.length > 0;
}
let shown = [];

export function renderHome(home, task, resume, live = false) {
  const bands = [];
  if (task) bands.push(h("button", { class: "band", type: "button", onclick: resume }, "✏️ 描きかけの絵があるよ", h("b", {}, "つづきを描く")));
  for (const id of home.notices) bands.push(h("a", { class: "band party", href: `#/c/${id}` }, "🎉 あなたが参加した列が完成したよ！", h("b", {}, "答え合わせ")));
  $("#bands").replaceChildren(...bands);
  $("#steps").hidden = Boolean(home.me);

  updateLists(home, live);
  if (live) return;
  const more = $("#gallery-more");
  more.hidden = home.gallery.length < 12;
  more.onclick = async () => {
    const r = await api("GET", `gallery?before=${shown.at(-1).doneAt}`);
    if (r.error) return toast(r.error);
    shown = [...shown, ...r.items];
    cards(shown, $("#gallery"), doneCard);
    more.hidden = r.items.length < 12;
  };
}

// ---------- 絵のメニュー（通報・非表示） ----------
function picMenu(p, me, reload) {
  if (!me || (p.hidden && !p.canRestore)) return null;
  const run = async (path, ok) => {
    const r = await api("POST", `pic/${p.id}/${path}`);
    toast(r.error || ok);
    if (!r.error) reload();
  };
  const items = [];
  if (p.hidden) items.push(["非表示をやめて元に戻す", () => run("restore", "元に戻しました")]);
  else if (p.mine || me.admin)
    items.push(["この絵を非表示にする", async () => (await ask("この絵を非表示にする？ 自分では元に戻せないよ。", "非表示にする", "やめる")) === 0 && run("hide", "非表示にしたよ")]);
  if (!p.mine && !p.hidden) items.push(["通報する", async () => (await ask("おやくそくに合わない絵として、通報する？", "通報する", "やめる")) === 0 && run("report", "知らせてくれてありがとう")]);
  if (!p.mine && me.admin)
    items.push(["描いた人を止める", async () => (await ask("この人のアカウントを止めて、描いた絵をすべて消す？ 元には戻せないよ。", "止める", "やめる")) === 0 && run("ban", "止めました")]);
  return h("details", { class: "menu" }, h("summary", { "aria-label": `${p.pos}枚目の絵のメニュー` }, "⋯"), h("div", {}, items.map(([t, f]) => h("button", { type: "button", onclick: f }, t))));
}

// 管理人だけ：列ごと消す
function deleteButton(c, me) {
  if (!me?.admin) return null;
  const run = async () => {
    if ((await ask(`この列を、${c.count}枚の絵ごと消す？ 元には戻せないよ。`, "列ごと消す", "やめる")) !== 0) return;
    const r = await api("DELETE", `chain/${c.id}`);
    if (r.error) return toast(r.error);
    location.hash = "#/";
    toast("列を消しました");
  };
  return h("button", { type: "button", class: "quiet", onclick: run }, "管理人：この列を消す");
}

// だれの絵か（案内が変わる前の絵は、完成するまで出さない）
export const byline = (p) => (p.name === undefined ? "" : `${p.name || "ななしさん"} の絵`);

// ---------- つなぎ中の列 ----------
export function renderOpen(c, me, start, reload) {
  const last = c.pics.at(-1);
  const old = c.pics.slice(0, -1);
  fill($("#chain"), 
    h("h2", {}, `${c.count + 1}人目をぼしゅう中`),
    h("p", { class: "lead" }, "これまでの絵を見て、最後の絵の名前を当ててね。答えは、完成するまでひみつ。"),
    old.length ? h("ol", { class: "past" }, old.map((p) => h("li", {}, picture(p, 400), h("span", { class: "num" }, p.pos), picMenu(p, me, reload), h("p", { class: "by" }, p.name === undefined ? "" : p.name || "ななしさん")))) : null,
    h("div", { class: "latest" }, picture(last, 1000), h("span", { class: "num" }, last.pos), picMenu(last, me, reload)),
    byline(last) ? h("p", { class: "by" }, byline(last)) : null,
    h("p", { class: "ask" }, last.hidden ? "最後の絵は非表示になっています。それまでの絵から想像して続けてね" : "この絵は、なんだろう？"),
    h("section", { class: "kana-box" }, h("h3", {}, "つなぎ方のルール"), $("#kana .kana").cloneNode(true)),
    c.busy
      ? h("p", { class: "wait" }, "いま、ほかの人が続きを描いているよ。少し待つか、別の列を見てみてね")
      : last.mine && !me?.admin
        ? h("p", { class: "wait" }, "あなたの絵の続きを待っているところ。だれかがつないでくれるのを楽しみにしてね")
        : startBox(start, c.until ? "つづきを描く" : "続きを描く（10分）"),
    h("a", { class: "back", href: "#/" }, "ほかの列を見る"),
    deleteButton(c, me)
  );
}

export function renderNew(start) {
  fill($("#chain"), 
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
    h("ul", {}, h("li", {}, "オリジナルの絵で遊んでね（アニメやゲームのキャラ、ロゴ、実在の人、文字はなしでお願いします）"), h("li", {}, h("strong", {}, "描いている途中の様子も、早送りでみんなに見えます"), "（消しゴムで消した線もふくみます。「↩」で戻した線は残りません）"), h("li", {}, "完成した列は、ギャラリーで公開されます。絵の著作権はあなたのもので、あとから非表示にもできます")),
    h("button", { type: "button", class: "go", onclick: start }, label)
  );
}

// ---------- 答え合わせ ----------
// 「りんご」の最後の「ご」と、「ごりら」の最初の「ご」に色をつける
function letters(word, first, last) {
  const end = word.replace(/ー+$/, "").length - 1;
  return h("b", { "aria-label": word }, [...word].map((c, i) => h("i", { "aria-hidden": "true", class: (last && i === end) || (first && i === 0) ? "join" : "", style: `--i:${i}` }, c)));
}

// 赤ペンの まる・ばつ
function redPen(ok) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("class", `pen ${ok ? "ok" : "ng"}`);
  svg.setAttribute("aria-hidden", "true");
  for (const d of ok ? ["M58 9C28 4 7 25 9 53c2 26 24 41 48 36 26-5 38-28 32-50C84 19 66 8 44 13"] : ["M17 15C38 36 60 60 86 86", "M85 13C64 37 40 62 14 88"]) {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("d", d);
    p.setAttribute("pathLength", "1");
    svg.append(p);
  }
  return svg;
}

export function renderDone(c, me, reload) {
  stopReveal();
  const joins = c.pics.slice(1);
  const ok = joins.filter((p) => p.ok).length;
  const perfect = joins.length > 0 && ok === joins.length;

  // 1枚ずつ：推理 → 絵 → 答え → つながったか
  const steps = c.pics.map((p, i) => {
    const next = c.pics[i + 1];
    const guess =
      i > 0 && p.guess !== undefined
        ? h("p", { class: "guess" }, p.hit ? ["「", h("b", {}, p.guess), "」だ！と見ぬいて"] : p.guess ? ["「", h("b", {}, p.guess), "」だと思って…"] : "わからなかったけど…")
        : null;
    const pen = i > 0 ? redPen(p.ok) : null;
    const paper = picture(p, 800);
    const answer = h("div", { class: "answer" }, p.hidden ? h("b", {}, "？？？") : letters(p.answer, i > 0 && p.ok, Boolean(next?.ok)), h("span", {}, p.hidden ? "この絵は非表示になりました" : p.name || "ななしさん"));
    const mark = i > 0 ? h("p", { class: `mark ${p.ok ? "ok" : "ng"}` }, p.ok ? "つながった！" : "つながってない…") : null;
    const li = h("li", {}, guess, h("div", { class: "frame" }, paper, h("span", { class: "num" }, p.pos), pen, picMenu(p, me, reload)), answer, mark);
    return { li, guess, paper, strokes: p.strokes, answer, pen, mark, ok: p.ok };
  });

  const score = perfect ? "ぜんぶつながった！" : ok === 0 ? "みごとに、バラバラ！" : `${joins.length}か所中、${ok}か所つながった`;
  const end = h(
    "div",
    { class: `result${c.finale ? " finale-n" : ""}` },
    c.finale ? h("p", { class: "big-n", "aria-hidden": "true" }, "ん") : null,
    c.finale ? h("p", { class: "finale" }, "「ん」で、きれいにしめくくり！") : null,
    film(c.count, c),
    h("p", { class: "score" }, score),
    c.how === "stale" ? h("p", {}, "続きがしばらくなかったので、ここで答え合わせになりました") : null,
    h("img", { class: "end-cat", src: "/img/cat.png", alt: "" }),
    h("a", { class: "go", href: "#/" }, "ほかの列も見る")
  );
  const again = h("button", { type: "button", class: "tool again" }, "▶ もう一度、最初から見る");
  fill($("#chain"), h("h2", {}, "答え合わせ"), again, h("ol", { class: "reveal" }, steps.map((s) => s.li)), end, deleteButton(c, me));

  // はじめて見る列は1枚ずつ、2回目からは全部見せる
  const key = "es-seen";
  const before = memo.get(key) || [];
  const show = { steps, end, again, party: c.finale || perfect };
  const finish = () => memo.set(key, [c.id, ...before.filter((x) => x !== c.id)].slice(0, 200));
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  again.onclick = () => playReveal(show, finish);
  if (calm || before.includes(c.id)) {
    showAll(show);
    again.hidden = calm;
    finish();
  } else playReveal(show, finish);
}
