// 描く画面：時間、前の絵、投稿
import { $, h, api, ask, memo, toast } from "./util.js";
import { pad } from "./tools.js";
import { Picture, replay } from "./picture.js";
import { hasInk } from "./strokes.js";
import { nextHint } from "./hints.js";
import { GOAL, checkWords, lastKana, toHira } from "./word.js";
import { byline, loadChain, picture } from "./views.js";
import { reconnect } from "./live.js";

// いま取り組んでいる1枚。{ chain, last, pos, until, canExtend, guess, answer, name, posting }
// ログインで画面が切りかわっても続けられるように、端末に残しておく
let task = memo.get("es-task");
let pics = [];
let session = { me: null, loginReady: false };
let clock = 0;

export const currentTask = () => task;
export const setSession = (s) => (session = s);

function setTask(t) {
  task = t;
  memo.set("es-task", t);
}
const patch = (p) => setTask({ ...task, ...p });

// 描き始める。chain がなければ新しい列
let starting = false;
export const isStarting = () => starting;
export async function begin(chain) {
  starting = true; // 自分の予約の知らせで、画面を読み直さないように
  try {
    await start(chain);
  } finally {
    setTimeout(() => (starting = false), 1500);
  }
}
async function start(chain) {
  if (task && (task.chain || null) === (chain || null) && !chain) return void (location.hash = "#/draw");
  let c = null;
  if (chain) {
    const r = await api("POST", `chain/${chain}/reserve`);
    if (r.error) return void toast(r.error);
    if (r.fresh) reconnect();
    c = await loadChain(chain);
    if (c.error) return void toast(c.error);
  }
  const same = task && task.chain === chain;
  if (!same) {
    if (hasInk(pad.strokes()) && (await ask("描きかけの絵が残っているよ。どうする？", "まっさらな紙で始める", "この絵を使う")) === 0) pad.fresh();
    if (task?.chain) api("POST", `chain/${task.chain}/release`);
    setTask({ chain: chain || null, name: task?.name ?? session.me?.name ?? "", guess: "", answer: "" });
  }
  patch({ pos: c ? c.pics.at(-1).pos + 1 : 1, last: c?.pics.at(-1).id, until: c?.until || null, canExtend: c?.canExtend || false });
  location.hash = "#/draw";
}

export async function openDraw() {
  if (!task) return void (location.hash = "#/");
  pics = [];
  $("#strip").replaceChildren();
  $("#hint").hidden = task.pos > 1;
  tick();
  clearInterval(clock);
  clock = setInterval(tick, 1000);
  if (task.chain) {
    const c = await loadChain(task.chain);
    if (c.error) toast(c.error);
    else {
      pics = c.pics.filter((p) => p.pos < task.pos);
      $("#strip").replaceChildren(...pics.map((p, i) => h("button", { type: "button", "aria-label": `${p.pos}枚目の絵を大きく見る`, onclick: () => look(i) }, picture(p, 120))));
      $("#strip").scrollLeft = 9999;
    }
  }
  if (task.posting) {
    patch({ posting: false, name: task.name || session.me?.name || "" });
    openPost();
  }
}

export function closeDraw() {
  clearInterval(clock);
  for (const d of ["#post", "#look"]) if ($(d).open) $(d).close();
}

// ---------- 残り時間 ----------
function tick() {
  const el = $("#time");
  el.hidden = !task?.until;
  if (el.hidden) return;
  const left = Math.ceil((task.until - Date.now()) / 1000);
  const add = task.canExtend && left > 0 && left <= 180;
  el.disabled = !add;
  el.classList.toggle("hurry", left <= 180);
  el.textContent = left > 0 ? `${add ? "＋5分　" : ""}${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "時間切れ";
  el.setAttribute("aria-label", add ? "5分のばす" : "残り時間");
  el.title = left > 0 ? "" : "ほかの人が描き始めていなければ、まだ投稿できるよ";
}
$("#time").onclick = async () => {
  const r = await api("POST", `chain/${task.chain}/extend`);
  if (r.error) return toast(r.error);
  patch({ until: r.until, canExtend: false });
  tick();
  toast("5分のばしたよ");
};

// ---------- 前の絵を大きく見る ----------
function look(i) {
  const p = pics[i];
  $("#look-body").replaceChildren(picture(p, 1000));
  $("#look-by").textContent = byline(p);
  $("#look-title").textContent = `${p.pos}枚目${i === pics.length - 1 ? "（この続きを描く）" : ""}`;
  $("#look-prev").disabled = i === 0;
  $("#look-next").disabled = i === pics.length - 1;
  $("#look-prev").onclick = () => look(i - 1);
  $("#look-next").onclick = () => look(i + 1);
  if (!$("#look").open) $("#look").showModal();
}

// ---------- お題のヒント・やめる ----------
let hint = null;
$("#hint").onclick = () => {
  hint = nextHint(hint);
  $("#hint").textContent = `💡 ${hint}`;
  $("#hint").title = "押すと別のお題になります";
};
$("#rule").onclick = () => $("#kana").showModal();
$("#kana").onclick = (e) => e.target === $("#kana") && $("#kana").close();
$("#quit").onclick = async () => {
  if (hasInk(pad.strokes()) && (await ask("描くのをやめる？ 絵は、次に描くときに使えるよ。", "やめる", "つづける")) !== 0) return;
  if (task?.chain) await api("POST", `chain/${task.chain}/release`);
  setTask(null);
  location.hash = "#/";
};

// ---------- 投稿 ----------
const view = new Picture($("#replay"));
let stop = () => {};
const play = () => {
  stop();
  stop = replay(view, pad.strokes());
};
$("#again").onclick = play;
$("#finish").onclick = openPost;
$("#post").onclose = () => stop();

function openPost() {
  const more = task.pos > 1;
  $("#guess-row").hidden = !more;
  $("#guess-pic").replaceChildren(...(more && pics.length ? [picture(pics.at(-1), 240)] : []));
  $("#guess").value = task.guess;
  $("#answer").value = task.answer;
  $("#name").value = task.name;
  $("#post-lost").hidden = true;
  $("#send").hidden = false;
  $("#login-note").hidden = Boolean(session.me);
  $("#send").textContent = session.me ? "投稿する" : "ログインして投稿";
  showError("");
  words();
  if (!$("#post").open) $("#post").showModal();
  play();
}

const showError = (t) => ($("#post-error").textContent = t);
function words() {
  patch({ guess: $("#guess").value, answer: $("#answer").value, name: $("#name").value });
  const g = toHira(task.guess);
  const kana = /^[ぁ-ゖ][ぁ-ゖー]*$/.test(g);
  $("#guess-tip").textContent = kana && /[ぁぃぅぇぉっゃゅょゎー]$/.test(g) ? `${g.endsWith("ー") ? "「ー」で終わるから、その前の文字の" : "小さい字で終わるから、大きくして"}「${lastKana(g)}」でつなぐよ` : kana ? "" : "わからなければ、空のままでOK";
  $("#answer-tip").textContent = [
    task.pos > 1 && kana ? `「${lastKana(g)}」から始まる言葉` : "",
    task.pos === GOAL ? "8人目だけ「ん」で終わってもOK！" : "「ん」で終わらない言葉",
  ].filter(Boolean).join("。");
  // 「ー」や小さい字で終わる言葉は、次が何から始まるのか迷いやすい
  const a = toHira(task.answer);
  $("#next-tip").textContent = task.pos < GOAL && /[ぁぃぅぇぉっゃゅょゎー]$/.test(a) && /^[ぁ-ゖ][ぁ-ゖー]*$/.test(a) ? `「${a}」の次の人は、「${lastKana(a)}」から始まる言葉になるよ` : "";
}
for (const id of ["#guess", "#answer", "#name"]) $(id).oninput = words;

$("#post-form").onsubmit = async (e) => {
  e.preventDefault();
  words();
  const guess = toHira(task.guess);
  const answer = toHira(task.answer);
  const bad = checkWords({ pos: task.pos, guess, answer });
  if (bad) return showError(bad);
  showError("");
  if (!session.me) {
    if (!session.loginReady) return showError("ログインの準備がまだできていないよ。もう少し待ってね");
    patch({ posting: true }); // 戻ってきたら、この画面から続ける
    location.href = "/api/auth/google/start";
    return;
  }
  $("#send").disabled = true;
  const r = await api("POST", "post", { chain: task.chain, last: task.last, strokes: pad.strokes(), guess, answer, name: task.name });
  $("#send").disabled = false;
  if (r.error) {
    showError(r.error);
    if (r.status === 401) {
      session.me = null;
      openPost();
    }
    $("#post-lost").hidden = !r.lost;
    $("#send").hidden = Boolean(r.lost);
    return;
  }
  const first = task.pos === 1;
  setTask(null);
  pad.fresh();
  $("#post").close();
  if (r.done) return void (location.hash = `#/c/${r.chain}`);
  location.hash = "#/";
  toast(first ? "新しい列が始まったよ！ だれかがつないでくれるのを待とう" : `つながった！ いま${r.pos}/${GOAL}枚。完成したら、ここでお知らせするね`);
};

// 先を越されたとき：この絵を1枚目にして新しい列にする
$("#post-lost").onclick = () => {
  patch({ chain: null, last: null, pos: 1, until: null, canExtend: false, guess: "" });
  pics = [];
  openDraw();
  openPost();
};
