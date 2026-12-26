// 絵しりとりの中身。列・絵・予約・ログイン状態・通報をまとめて扱う。
// Durable Object の SQLite（ctx.storage.sql）を受け取って動く。テストでは Node の SQLite を渡す。

import { randomToken, sha256Hex } from "./crypto.js";
import { hasNgWord } from "./ng-words.js";
import { GOAL, NAME_MAX, checkWords, connects, lastKana, toHira } from "../public/js/word.js";
import { ERASER, hasInk, layerOf, validOps } from "../public/js/strokes.js";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
export const RULES = {
  reserve: 10 * MIN, // 続きを描く人の予約
  extend: 5 * MIN, // 延長（1回だけ）
  stale: DAY, // 続きがないまま、これだけたったら答え合わせ
  staleMin: 3, // ただし、この枚数以上のときだけ
  freeMax: 5, // 今すぐ描ける列がこれだけあれば、新しい列は始められない
  perIp: 6, // 同じ回線から同時に予約できる数
  postsPerHour: 20,
  startsPerHour: 1,
  reportsToHide: 3,
  maxBytes: 400 * 1024, // 絵1枚のデータの大きさ
  maxStrokes: 5000,
};
const SESSION = 30 * DAY;
const HIDE = { self: 1, report: 2, admin: 3 }; // 本人・通報・管理人

// 画面から届いた絵を確かめて、必要な項目だけにする
export function cleanStrokes(ops) {
  if (!Array.isArray(ops) || ops.length > RULES.maxStrokes || !validOps(ops) || ops.some((o) => o.clear)) return null;
  if (!hasInk(ops)) return null;
  const text = JSON.stringify(
    ops.map((s) => (s.u === undefined ? { c: s.c || ERASER, w: s.w, l: layerOf(s), p: s.p } : { c: s.c, l: layerOf(s), p: s.p, u: s.u, o: s.o }))
  );
  return text.length <= RULES.maxBytes ? text : null;
}

function cleanName(input) {
  const name = String(input ?? "").replace(/[\p{C}\s]+/gu, " ").trim();
  if ([...name].length > NAME_MAX) return { error: `名前は${NAME_MAX}文字までだよ` };
  if (hasNgWord(toHira(name))) return { error: "名前に使えない言葉が入っているよ" };
  return { name };
}

const canRestore = (p) => (p.hidden === HIDE.report || p.hidden === HIDE.admin) && p.strokes !== "[]";

// 一覧に出す列のまとめ。? は見ている人の番号
const SUMMARY = `(SELECT COUNT(*) FROM pics p WHERE p.chain_id = c.id) AS count,
  (SELECT COUNT(*) FROM pics p WHERE p.chain_id = c.id AND p.hidden > 0) AS hides,
  EXISTS (SELECT 1 FROM pics p WHERE p.chain_id = c.id AND p.user_id = ?) AS joined`;
// v は中身の版。絵が増えたり非表示になったりすると変わる
const summary = (c) => ({ id: c.id, count: c.count, v: `${c.count}-${c.hides}`, joined: c.joined === 1 });

const holder = (c, who) => ({ busy: Boolean(c.who) && c.who !== who, mine: Boolean(c.who) && c.who === who });

// 画面から呼べるもの：[必要なログイン, 処理]
const CALLS = {
  home: [null, (g, me) => ({ ...g.home(me), me: me.user && { id: me.user.id, name: me.user.name, admin: me.admin, isNew: !me.user.welcomed } })],
  gallery: [null, (g, me, { before }) => g.gallery(before, me.user?.id)],
  chain: [null, (g, me, { id }) => g.chain(id, me) || { error: "この列は見つからなかったよ", missing: true }],
  reserve: [null, (g, me, { id }) => g.reserve(id, me)],
  extend: [null, (g, me, { id }) => g.extend(id, me.who)],
  release: [null, (g, me, { id }) => g.release(id, me.who)],
  post: ["user", (g, me, { chain, last, strokes, guess, answer, name }) => g.post({ ...me, chain, last, strokes, guess, answer, name })],
  readNotice: ["user", (g, me, { id }) => g.readNotice(me.user.id, id)],
  hide: ["user", (g, me, { id }) => g.hide(id, me)],
  report: ["user", (g, me, { id }) => g.report(id, me.user)],
  setName: ["user", (g, me, { name }) => g.setName(me.user.id, name)],
  logout: ["user", (g, me, { token }) => g.logout(token)],
  deleteMe: ["user", (g, me) => g.deleteUser(me.user.id)],
  ban: ["admin", (g, me, { id }) => g.ban(id, me.user.id)],
  restore: ["admin", (g, me, { id }) => g.restore(id)],
  deleteChain: ["admin", (g, me, { id }) => g.deleteChain(id)],
};

export class GameStore {
  constructor(sql, now = () => Date.now()) {
    this.sql = sql;
    this.now = now;
    for (const q of [
      `CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY, google_sub TEXT UNIQUE NOT NULL, name TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)`,
      `CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL)`,
      // 管理人が止めたアカウント
      `CREATE TABLE IF NOT EXISTS banned (google_sub TEXT PRIMARY KEY, at INTEGER NOT NULL)`,
      // 列。how: full = 8枚そろった、stale = 続きがなかった
      `CREATE TABLE IF NOT EXISTS chains (
        id TEXT PRIMARY KEY, done_at INTEGER, how TEXT, started_by TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
      // 絵。name が空なら匿名。hidden: 非表示の理由（HIDE）。列の途中の絵は伏せて残す
      `CREATE TABLE IF NOT EXISTS pics (
        id TEXT PRIMARY KEY, chain_id TEXT NOT NULL, pos INTEGER NOT NULL, user_id TEXT, name TEXT NOT NULL,
        strokes TEXT NOT NULL, guess TEXT NOT NULL, answer TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL)`,
      `CREATE INDEX IF NOT EXISTS pics_chain ON pics(chain_id, pos)`,
      `CREATE INDEX IF NOT EXISTS pics_user ON pics(user_id)`,
      // 予約。who = ブラウザごとの番号のハッシュ、ip = 接続元のハッシュ
      `CREATE TABLE IF NOT EXISTS reserves (
        chain_id TEXT PRIMARY KEY, who TEXT NOT NULL, ip TEXT NOT NULL, until INTEGER NOT NULL, extended INTEGER NOT NULL DEFAULT 0)`,
      `CREATE TABLE IF NOT EXISTS reports (pic_id TEXT NOT NULL, user_id TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (pic_id, user_id))`,
      // 「完成したよ」のお知らせ（まだ見ていないもの）
      `CREATE TABLE IF NOT EXISTS notices (user_id TEXT NOT NULL, chain_id TEXT NOT NULL, PRIMARY KEY (user_id, chain_id))`,
    ])
      sql.exec(q);
    // あとから足した列（すでにあれば何もしない）。welcomed: はじめての名前の設定がすんだか
    // name_open: 列の途中でも名前を見せてよいか。「名前は完成してから出る」と案内していたころの絵は 0 のまま
    for (const q of ["ALTER TABLE users ADD COLUMN welcomed INTEGER NOT NULL DEFAULT 0", "ALTER TABLE pics ADD COLUMN name_open INTEGER NOT NULL DEFAULT 0"]) {
      try {
        sql.exec(q);
      } catch {}
    }
    sql.exec("CREATE INDEX IF NOT EXISTS chains_done ON chains(done_at)");
  }

  rows(query, ...args) {
    return this.sql.exec(query, ...args).toArray();
  }

  first(query, ...args) {
    return this.rows(query, ...args)[0] || null;
  }

  // 画面からの呼び出しの入口。ログインの確認と中身の処理を1回ですませる
  // （Durable Object の呼び出し回数には、1日の上限があるため）
  async call(method, { token, who, ip, admins }, args = {}) {
    const user = token ? await this.session(token) : null;
    const admin = Boolean(user) && admins.includes(user.id);
    const [need, run] = CALLS[method];
    if (need && !user) return { status: 401, out: { error: "ログインしてください" } };
    if (need === "admin" && !admin) return { status: 403, out: { error: "管理人だけが使えます" } };
    return { user, admin, out: (await run(this, { user, admin, who, ip }, args)) ?? { ok: true } };
  }

  // ---------- ログイン ----------
  async login(sub) {
    if (typeof sub !== "string" || !sub) return { error: "error" };
    if (this.first("SELECT 1 AS x FROM banned WHERE google_sub = ?", sub)) return { error: "banned" };
    let u = this.first("SELECT id FROM users WHERE google_sub = ?", sub);
    if (!u) {
      u = { id: crypto.randomUUID() };
      this.sql.exec("INSERT INTO users (id, google_sub, created_at) VALUES (?, ?, ?)", u.id, sub, this.now());
    }
    const token = randomToken();
    this.sql.exec("DELETE FROM sessions WHERE expires_at < ?", this.now());
    this.sql.exec("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)", await sha256Hex(token), u.id, this.now() + SESSION);
    return { token };
  }

  async session(token) {
    if (typeof token !== "string" || token.length < 20) return null;
    return this.first(
      "SELECT u.id, u.name, u.welcomed FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?",
      await sha256Hex(token),
      this.now()
    );
  }

  // 名前を決める・変える。空なら「ななしさん」。もう投稿した絵の名前は変わらない
  setName(userId, input) {
    const { name, error } = cleanName(input);
    if (error) return { error };
    this.sql.exec("UPDATE users SET name = ?, welcomed = 1 WHERE id = ?", name, userId);
    return { name };
  }

  async logout(token) {
    this.sql.exec("DELETE FROM sessions WHERE token_hash = ?", await sha256Hex(String(token)));
  }

  // アカウントを消す。描いた絵のデータも消し、列の中では伏せる
  deleteUser(userId) {
    for (const p of this.rows("SELECT id FROM pics WHERE user_id = ?", userId)) this.hidePic(p.id, HIDE.self);
    this.sql.exec("UPDATE pics SET strokes = '[]', guess = '', answer = '', name = '', user_id = NULL WHERE user_id = ?", userId);
    for (const t of ["sessions", "notices", "reports"]) this.sql.exec(`DELETE FROM ${t} WHERE user_id = ?`, userId);
    this.sql.exec("DELETE FROM users WHERE id = ?", userId);
  }

  // ---------- 列を見る ----------
  // 期限切れの予約を片づけ、続きのない列を答え合わせにする。何か読み書きするたびに呼ぶ
  sweep() {
    const now = this.now();
    this.sql.exec("DELETE FROM reserves WHERE until < ?", now);
    const stale = this.rows(
      `SELECT c.id FROM chains c WHERE c.done_at IS NULL AND c.updated_at < ?
       AND NOT EXISTS (SELECT 1 FROM reserves r WHERE r.chain_id = c.id)
       AND (SELECT COUNT(*) FROM pics p WHERE p.chain_id = c.id) >= ?`,
      now - RULES.stale,
      RULES.staleMin
    );
    for (const c of stale) this.finish(c.id, "stale");
  }

  finish(chainId, how, exceptUser = null) {
    this.sql.exec("UPDATE chains SET done_at = ?, how = ? WHERE id = ?", this.now(), how, chainId);
    this.sql.exec("DELETE FROM reserves WHERE chain_id = ?", chainId);
    this.sql.exec(
      "INSERT OR IGNORE INTO notices (user_id, chain_id) SELECT DISTINCT user_id, chain_id FROM pics WHERE chain_id = ? AND user_id IS NOT NULL AND user_id IS NOT ?",
      chainId,
      exceptUser
    );
  }

  openChains(who, userId = null) {
    return this.rows(
      `SELECT c.id, r.who, r.until, ${SUMMARY}
       FROM chains c LEFT JOIN reserves r ON r.chain_id = c.id
       WHERE c.done_at IS NULL ORDER BY count DESC, c.created_at`,
      userId
    ).map((c) => ({ ...summary(c), ...holder(c, who) }));
  }

  // 新しい列を始められるか。だめなら理由
  crowded() {
    const free = this.first("SELECT COUNT(*) AS n FROM chains c WHERE c.done_at IS NULL AND NOT EXISTS (SELECT 1 FROM reserves r WHERE r.chain_id = c.id)").n;
    return free >= RULES.freeMax ? "いまは続きを待っている列がたくさんあるよ。先に、どれかの続きを描いてね" : null;
  }

  tooSoon(user) {
    if (!user) return null;
    const n = this.first("SELECT COUNT(*) AS n FROM chains WHERE started_by = ? AND created_at > ?", user.id, this.now() - HOUR).n;
    return n >= RULES.startsPerHour ? "新しい列を始められるのは、1時間に1回までだよ" : null;
  }

  startBlock(user, admin) {
    return admin ? null : this.crowded() || this.tooSoon(user);
  }

  home({ who, user, admin }) {
    this.sweep();
    return {
      open: this.openChains(who, user?.id),
      crowded: admin ? null : this.crowded(),
      tooSoon: admin ? null : this.tooSoon(user),
      gallery: this.gallery(null, user?.id).items,
      notices: this.notices(user?.id),
    };
  }

  notices(userId) {
    return userId ? this.rows("SELECT chain_id AS id FROM notices WHERE user_id = ?", userId).map((n) => n.id) : [];
  }

  // ---------- その場で知らせる ----------
  // 全員に共通の状態を1回だけ読み、liveFor で見ている人に合わせる
  liveState() {
    const open = this.rows(
      `SELECT c.id, r.who, ${SUMMARY} FROM chains c LEFT JOIN reserves r ON r.chain_id = c.id
       WHERE c.done_at IS NULL ORDER BY count DESC, c.created_at`,
      null
    );
    const done = this.rows(`SELECT c.id, c.done_at AS doneAt, ${SUMMARY} FROM chains c WHERE c.done_at IS NOT NULL ORDER BY c.done_at DESC LIMIT 12`, null);
    const members = {};
    for (const { id } of [...open, ...done]) members[id] = this.rows("SELECT DISTINCT user_id AS u FROM pics WHERE chain_id = ?", id).map((r) => r.u);
    return { open, done, members, crowded: this.crowded() };
  }

  liveFor({ open, done, members, crowded }, who, userId) {
    const base = (c) => ({ ...summary(c), joined: Boolean(userId) && members[c.id].includes(userId) });
    return {
      open: open.map((c) => ({ ...base(c), ...holder(c, who) })),
      gallery: done.map((c) => ({ ...base(c), doneAt: c.doneAt })),
      crowded,
      notices: this.notices(userId),
    };
  }

  nextExpiry() {
    return this.first("SELECT MIN(until) AS at FROM reserves").at;
  }

  // 一覧用の小さい絵。だれが見ても同じ中身なので、画面側で取っておける
  thumbs(chainId) {
    const pics = this.rows("SELECT pos, hidden, strokes FROM pics WHERE chain_id = ? ORDER BY pos", String(chainId));
    return pics.length ? { pics: pics.map((p) => (p.hidden ? { pos: p.pos, hidden: true } : { pos: p.pos, strokes: JSON.parse(p.strokes) })) } : null;
  }

  gallery(before, userId = null) {
    const items = this.rows(
      `SELECT c.id, c.done_at AS doneAt, ${SUMMARY}
       FROM chains c WHERE c.done_at IS NOT NULL AND c.done_at < ? ORDER BY c.done_at DESC LIMIT 12`,
      userId,
      Number(before) || Number.MAX_SAFE_INTEGER
    );
    return { items: items.map((c) => ({ ...summary(c), doneAt: c.doneAt })) };
  }

  // 列1本。答えと推理は、完成するまで渡さない
  chain(id, { who, user, admin }) {
    this.sweep();
    const c = this.first("SELECT * FROM chains WHERE id = ?", String(id));
    if (!c) return null;
    const done = c.done_at !== null;
    const pics = this.rows("SELECT * FROM pics WHERE chain_id = ? ORDER BY pos", c.id);
    const r = this.first("SELECT * FROM reserves WHERE chain_id = ?", c.id);
    const out = {
      id: c.id,
      done,
      how: c.how,
      count: pics.length,
      busy: Boolean(r) && r.who !== who,
      until: r && r.who === who ? r.until : null,
      canExtend: Boolean(r) && r.who === who && !r.extended,
      pics: pics.map((p, i) => {
        const v = { id: p.id, pos: p.pos, hidden: p.hidden > 0, canRestore: admin && canRestore(p) ? true : undefined, mine: Boolean(user) && p.user_id === user.id };
        if (!v.hidden) v.strokes = JSON.parse(p.strokes);
        if (!done) return p.name_open && !v.hidden ? { ...v, name: p.name } : v;
        const prev = pics[i - 1];
        // 伏せた絵は答えも伏せる。つながったかどうかだけは残す
        if (!v.hidden) Object.assign(v, { answer: p.answer, name: p.name });
        if (prev && !v.hidden && !prev.hidden) Object.assign(v, { guess: p.guess, hit: p.guess === prev.answer });
        if (prev) v.ok = Boolean(prev.answer && p.answer) && connects(prev.answer, p.answer);
        return v;
      }),
    };
    const last = pics.at(-1);
    if (done) out.finale = c.how === "full" && Boolean(last?.answer) && lastKana(last.answer) === "ん";
    return out;
  }

  readNotice(userId, chainId) {
    this.sql.exec("DELETE FROM notices WHERE user_id = ? AND chain_id = ?", userId, String(chainId));
  }

  // ---------- 予約 ----------
  // 同じ人が続けて描けないか（管理人は、お試しや最初の列づくりのために続けて描ける）
  isLastMine(chainId, user, admin) {
    if (!user || admin) return false;
    return this.first("SELECT user_id FROM pics WHERE chain_id = ? ORDER BY pos DESC LIMIT 1", chainId)?.user_id === user.id;
  }

  reserve(chainId, { who, ip, user, admin }) {
    this.sweep();
    const c = this.first("SELECT * FROM chains WHERE id = ?", String(chainId));
    if (!c) return { error: "この列は見つからなかったよ" };
    if (c.done_at !== null) return { error: "この列は、もう完成しているよ" };
    if (this.isLastMine(c.id, user, admin)) return { error: "自分の絵の続きは描けないよ。ほかの人が描くのを待ってね" };
    const r = this.first("SELECT * FROM reserves WHERE chain_id = ?", c.id);
    if (r && r.who !== who) return { error: "いま、ほかの人が続きを描いているよ" };
    if (!r) {
      this.sql.exec("DELETE FROM reserves WHERE who = ?", who); // 予約は1人1列まで
      if (ip && this.first("SELECT COUNT(*) AS n FROM reserves WHERE ip = ?", ip).n >= RULES.perIp) {
        return { error: "同じ場所から描いている人が多いみたい。少し待ってから試してね" };
      }
      this.sql.exec("INSERT INTO reserves (chain_id, who, ip, until) VALUES (?, ?, ?, ?)", c.id, who, ip || "", this.now() + RULES.reserve);
    }
    return { ok: true };
  }

  extend(chainId, who) {
    this.sweep();
    const r = this.first("SELECT * FROM reserves WHERE chain_id = ? AND who = ?", String(chainId), who);
    if (!r) return { error: "時間切れになっちゃった。でも、ほかの人が描き始めていなければ投稿できるよ" };
    if (r.extended) return { error: "のばせるのは1回だけだよ" };
    const until = r.until + RULES.extend;
    this.sql.exec("UPDATE reserves SET until = ?, extended = 1 WHERE chain_id = ?", until, r.chain_id);
    return { until };
  }

  release(chainId, who) {
    this.sql.exec("DELETE FROM reserves WHERE chain_id = ? AND who = ?", String(chainId), who);
  }

  // ---------- 投稿 ----------
  // chain が空なら新しい列。last は、描き始めたときに最後だった絵の番号
  post({ who, user, admin, chain, last, strokes, guess, answer, name: nameInput }) {
    this.sweep();
    const now = this.now();
    const text = cleanStrokes(strokes);
    if (!text) return { error: "絵を読み取れなかったよ。細かく描きこみすぎると送れないことがあるよ" };
    let pos = 1;
    if (chain) {
      const c = this.first("SELECT * FROM chains WHERE id = ?", String(chain));
      if (!c || c.done_at !== null) return { error: "この列は、もう完成しているよ", lost: true };
      const end = this.first("SELECT id, pos FROM pics WHERE chain_id = ? ORDER BY pos DESC LIMIT 1", c.id);
      const r = this.first("SELECT who FROM reserves WHERE chain_id = ?", c.id);
      // 時間切れでも、だれも描き始めていなければ受け取る
      if (end.id !== last || (r && r.who !== who)) return { error: "時間切れのあいだに、ほかの人が続きを描き始めたみたい", lost: true };
      if (this.isLastMine(c.id, user, admin)) return { error: "自分の絵の続きは描けないよ", lost: true };
      pos = end.pos + 1;
    } else {
      const block = this.startBlock(user, admin);
      if (block) return { error: block };
    }
    guess = pos > 1 ? toHira(guess) : "";
    answer = toHira(answer);
    const { name, error } = cleanName(nameInput);
    if (error) return { error };
    const bad = checkWords({ pos, guess, answer });
    if (bad) return { error: bad };
    if ([guess, answer].some(hasNgWord)) return { error: "使えない言葉が入っているよ" };
    if (!admin && this.first("SELECT COUNT(*) AS n FROM pics WHERE user_id = ? AND created_at > ?", user.id, now - HOUR).n >= RULES.postsPerHour) {
      return { error: "たくさん描いてくれてありがとう！少し休んでから、また来てね" };
    }

    const chainId = chain ? String(chain) : randomToken(6);
    if (!chain) this.sql.exec("INSERT INTO chains (id, started_by, created_at, updated_at) VALUES (?, ?, ?, ?)", chainId, user.id, now, now);
    this.sql.exec(
      "INSERT INTO pics (id, chain_id, pos, user_id, name, strokes, guess, answer, created_at, name_open) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)",
      randomToken(9), chainId, pos, user.id, name, text, guess, answer, now
    );
    this.sql.exec("UPDATE chains SET updated_at = ? WHERE id = ?", now, chainId);
    // まだ名前を決めていない人は、最初に投稿した名前をそのまま使う
    if (name) this.sql.exec("UPDATE users SET name = ?, welcomed = 1 WHERE id = ? AND name = ''", name, user.id);
    this.sql.exec("DELETE FROM reserves WHERE chain_id = ?", chainId);
    const done = pos >= GOAL;
    if (done) this.finish(chainId, "full", user.id);
    return { chain: chainId, pos, done };
  }

  // ---------- 非表示・通報 ----------
  hidePic(picId, why) {
    const p = this.first("SELECT * FROM pics WHERE id = ?", picId);
    if (!p || p.hidden) return;
    const c = this.first("SELECT * FROM chains WHERE id = ?", p.chain_id);
    const isLast = !this.first("SELECT 1 AS x FROM pics WHERE chain_id = ? AND pos > ?", p.chain_id, p.pos);
    const busy = this.first("SELECT 1 AS x FROM reserves WHERE chain_id = ? AND until >= ?", p.chain_id, this.now());
    if (c.done_at === null && isLast && !busy) {
      // 最後の1枚なら、なかったことにして1つ前からつなぎ直す
      this.sql.exec("DELETE FROM pics WHERE id = ?", picId);
      if (p.pos === 1) this.sql.exec("DELETE FROM chains WHERE id = ?", p.chain_id);
    } else {
      this.sql.exec("UPDATE pics SET hidden = ? WHERE id = ?", why, picId);
    }
  }

  // 自分の絵か、管理人なら、どの絵でも
  hide(picId, { user, admin }) {
    const p = this.first("SELECT id, user_id FROM pics WHERE id = ?", String(picId));
    if (!p || (!admin && p.user_id !== user.id)) return { error: "この絵は非表示にできないよ" };
    this.hidePic(p.id, p.user_id === user.id ? HIDE.self : HIDE.admin);
    return { ok: true };
  }

  // 管理人：通報や管理人が非表示にした絵を、元に戻す（本人が引っこめた絵は戻さない）
  restore(picId) {
    const p = this.first("SELECT id, hidden, strokes FROM pics WHERE id = ?", String(picId));
    if (!p || !canRestore(p)) return { error: "この絵は元に戻せないよ" };
    this.sql.exec("DELETE FROM reports WHERE pic_id = ?", p.id);
    this.sql.exec("UPDATE pics SET hidden = 0 WHERE id = ?", p.id);
    return { ok: true };
  }

  // 1人1回。3人から届いたら自動で非表示
  report(picId, user) {
    const p = this.first("SELECT id, user_id FROM pics WHERE id = ?", String(picId));
    if (!p || p.user_id === user.id) return { error: "この絵は通報できないよ" };
    this.sql.exec("INSERT OR IGNORE INTO reports (pic_id, user_id, at) VALUES (?, ?, ?)", p.id, user.id, this.now());
    if (this.first("SELECT COUNT(*) AS n FROM reports WHERE pic_id = ?", p.id).n >= RULES.reportsToHide) this.hidePic(p.id, HIDE.report);
    return { ok: true };
  }

  // 管理人：列を、絵・お知らせ・通報ごと消す（つなぎ中でも、完成したあとでも）
  deleteChain(chainId) {
    const id = String(chainId);
    if (!this.first("SELECT 1 AS x FROM chains WHERE id = ?", id)) return { error: "この列は見つからなかったよ" };
    this.sql.exec("DELETE FROM reports WHERE pic_id IN (SELECT id FROM pics WHERE chain_id = ?)", id);
    for (const t of ["pics", "reserves", "notices"]) this.sql.exec(`DELETE FROM ${t} WHERE chain_id = ?`, id);
    this.sql.exec("DELETE FROM chains WHERE id = ?", id);
    return { ok: true };
  }

  // 管理人：この絵を描いた人を止めて、その人の絵をすべて非表示にする
  ban(picId, adminId) {
    const u = this.first("SELECT u.id, u.google_sub FROM pics p JOIN users u ON u.id = p.user_id WHERE p.id = ?", String(picId));
    if (!u || u.id === adminId) return { error: "この人は止められないよ" };
    this.sql.exec("INSERT OR IGNORE INTO banned (google_sub, at) VALUES (?, ?)", u.google_sub, this.now());
    this.deleteUser(u.id);
    return { ok: true };
  }
}
