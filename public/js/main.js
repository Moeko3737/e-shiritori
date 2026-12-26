// 画面の切りかえと、最初の読みこみ
import { $, api, ask, toast } from "./util.js";
import { loadChain, renderDone, renderHome, renderNew, renderOpen, stopReveal } from "./views.js";
import { startLive } from "./live.js";
import { begin, closeDraw, isStarting, currentTask, openDraw, setSession } from "./draw.js";

let me = null;
let first = null;
let home = null; // いまの一覧
let seen = ""; // 列のページで見ている中身の版
let notices = new Set(); // まだ見ていない「完成したよ」

function show(view) {
  for (const v of ["home", "chain", "draw"]) $(`#${v}`).hidden = v !== view;
  document.body.classList.toggle("drawing", view === "draw");
}

async function refreshHome() {
  const home = await api("GET", "home");
  if (home.error) {
    toast(home.error);
    return null;
  }
  me = home.me;
  notices = new Set(home.notices);
  setSession(home);
  $("#account").textContent = me ? me.name || "ななしさん" : "ログイン";
  return home;
}

async function route(stay) {
  stopReveal();
  closeDraw();
  const [, view, id] = location.hash.split("/");
  if (view) first = null;
  if (view === "draw") {
    if (!currentTask()) return void (location.hash = "#/");
    show("draw");
    return openDraw();
  }
  if (view === "new") {
    show("chain");
    renderNew(() => begin(null));
    return scrollTo(0, 0);
  }
  if (view === "c" && id) {
    const c = await loadChain(id);
    if (c.error) {
      toast(c.error);
      return void (location.hash = "#/");
    }
    show("chain");
    seen = c.done ? "done" : `${c.count}-${c.pics.filter((p) => p.hidden).length} ${c.busy}`;
    if (c.done) {
      renderDone(c, me, route);
      if (notices.delete(id)) api("POST", `notice/${id}`);
    } else renderOpen(c, me, () => begin(c.id), route);
    return stay === true ? undefined : scrollTo(0, 0);
  }
  show("home");
  const got = first || (await refreshHome()); // 開いた直後は、もう読んである
  first = null;
  if (!got) return;
  home = got;
  renderHome(home, currentTask(), () => (location.hash = "#/draw"));
  if (me?.isNew && !document.querySelector("dialog[open]")) openMe(true);
}

// ---------- その場で変わる ----------
// だれかが描き始めた・描き終わった・完成した。描いている最中の画面には何もしない
function changed(news) {
  if (home) home = { ...home, ...news, crowded: me?.admin ? null : news.crowded };
  notices = new Set(news.notices);
  if (home && !$("#home").hidden) return renderHome(home, currentTask(), () => (location.hash = "#/draw"), true);
  const [, view, id] = location.hash.split("/");
  if (view !== "c" || isStarting() || $("#chain").hidden || seen === "done" || document.querySelector("dialog[open]")) return;
  const c = news.open.find((x) => x.id === id);
  if (c && `${c.v} ${c.busy}` === seen) return;
  const done = !c && news.gallery.some((x) => x.id === id);
  toast(done ? "列が完成したよ！ 答え合わせが始まります" : !c ? "この列はなくなりました" : c.busy ? "だれかが続きを描き始めたよ" : seen.startsWith(`${c.v} `) ? "いま、続きを描けるようになったよ" : "列に変化があったよ");
  route(true);
}

// ---------- アカウント ----------
$("#account").onclick = () => {
  if (!me) return void (location.href = "/api/auth/google/start");
  openMe(false);
};
// はじめてのとき（first）は、あいさつと名前だけ
function openMe(first) {
  $("#me-title").textContent = first ? "ようこそ！" : "アカウント";
  $("#me-first").hidden = !first;
  $("#me-more").hidden = first;
  $("#me-cancel").textContent = first ? "ななしさんで始める" : "とじる";
  $("#me-name").value = me.name;
  $("#me-error").textContent = "";
  $("#me-id").textContent = me.id;
  $("#me").showModal();
}
$("#me-form").onsubmit = async (e) => {
  e.preventDefault();
  const r = await api("PATCH", "me", { name: $("#me-name").value });
  if (r.error) return void ($("#me-error").textContent = r.error);
  me.name = r.name;
  me.isNew = false;
  $("#account").textContent = me.name || "ななしさん";
  $("#me").close();
  toast(me.name ? `「${me.name}」にしたよ` : "「ななしさん」にしたよ");
};
// 決めずに閉じても、次からは聞かない
$("#me").onclose = () => {
  if (!me?.isNew) return;
  me.isNew = false;
  api("PATCH", "me", { name: me.name });
};
$("#logout").onclick = async () => {
  await api("POST", "logout");
  location.href = "/";
};
$("#delete-me").onclick = async () => {
  if ((await ask("アカウントを消す？ 描いた絵もすべて消えて、元には戻せないよ。", "消す", "やめる")) !== 0) return;
  const r = await api("DELETE", "me");
  if (r.error) return toast(r.error);
  location.href = "/";
};

for (const b of document.querySelectorAll("[data-close]")) b.onclick = () => b.closest("dialog").close();

// 絵の「⋯」メニュー：外を押したとき、中のどれかを押したとき、Esc で閉じる。開くのは一度に1つだけ
function closeMenus(except) {
  for (const m of document.querySelectorAll(".menu[open]")) if (m !== except) m.open = false;
}
document.addEventListener("click", (e) => closeMenus(e.target.closest(".menu button") ? null : e.target.closest(".menu")));
document.addEventListener("keydown", (e) => {
  const m = e.key === "Escape" && document.querySelector(".menu[open]");
  if (!m) return;
  m.open = false;
  m.querySelector("summary").focus();
});

// ---------- はじまり ----------
// アプリの中のブラウザでは Google ログインが使えないことがある
$("#in-app").hidden = !/Line\/|FBAN|FBAV|Instagram|Twitter|Slack/i.test(navigator.userAgent);

const why = new URLSearchParams(location.search).get("auth");
if (why) {
  history.replaceState(null, "", `/${location.hash}`);
  toast({ cancel: "ログインをやめたよ", banned: "このアカウントは利用できません", off: "ログインの準備がまだできていないよ" }[why] || "ログインがうまくいかなかったよ。もう一度試してね");
}
first = await refreshHome();
if (currentTask()?.posting) history.replaceState(null, "", "#/draw"); // 投稿のとちゅうでログインしに行っていた人
addEventListener("hashchange", () => route());
route();
// ほかの人が続きを描いているかもしれないので、戻ってきたら読み直す
document.addEventListener("visibilitychange", () => !document.hidden && !$("#home").hidden && route());
startLive({ onChange: changed, onBack: () => !$("#home").hidden && route() });
