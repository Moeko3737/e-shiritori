import test from "node:test";
import assert from "node:assert/strict";
import { handle } from "../src/app.js";
import { GameStore, RULES } from "../src/game-store.js";
import { checkWords, connects, toHira } from "../public/js/word.js";
import { Live } from "../src/live.js";
import { fakeSql } from "./fakes.js";

const ORIGIN = "https://e.example";
const PIC = [{ c: "#22263a", w: 9, l: 0, p: [10, 10, 50, 50] }];
const WORDS = ["りんご", "ごりら", "らっぱ", "ぱんだ", "だちょう", "うし", "しか", "かん"];
const MIN = 60000;

function world() {
  const clock = { t: Date.UTC(2026, 11, 26) };
  const store = new GameStore(fakeSql(), () => clock.t);
  const env = { GOOGLE_CLIENT_ID: "cid", GOOGLE_CLIENT_SECRET: "sec", ADMIN_IDS: "", GAME: { idFromName: (n) => n, get: () => store } };
  const person = (ip = "1.1.1.1") => {
    const jar = new Map();
    const go = async (method, path, body) => {
      const headers = new Headers({ origin: ORIGIN, "cf-connecting-ip": ip });
      if (jar.size) headers.set("cookie", [...jar].map(([k, v]) => `${k}=${v}`).join("; "));
      const res = await handle(new Request(ORIGIN + path, { method, headers, body: body && JSON.stringify(body) }), env);
      for (const c of res.headers.getSetCookie()) {
        const [k, v] = c.split(";")[0].split("=");
        v ? jar.set(k, v) : jar.delete(k);
      }
      return { status: res.status, location: res.headers.get("location"), body: res.status === 302 ? null : await res.json() };
    };
    go.jar = jar;
    go.login = async (sub) => {
      const { token } = await store.login(sub);
      jar.set("es_session", token);
      return go;
    };
    return go;
  };
  return { clock, store, env, person };
}

// 続きを予約して投稿する
async function draw(go, chain, answer, guess, extra = {}) {
  let last;
  if (chain) {
    const r = await go("POST", `/api/chain/${chain}/reserve`);
    if (r.body.error) return r;
    last = (await go("GET", `/api/chain/${chain}`)).body.pics.at(-1).id;
  }
  return go("POST", "/api/post", { chain, last, strokes: PIC, answer, guess, name: "", ...extra });
}

async function people(w, n) {
  return Promise.all(Array.from({ length: n }, (_, i) => w.person(`10.0.0.${i}`).login(`sub-${i}`)));
}

test("言葉のルール：つながり方と「ん」", () => {
  assert.equal(toHira(" ケーキ "), "けーき");
  assert.ok(connects("こーひー", "ひまわり"));
  assert.ok(connects("でんしゃ", "やかん"));
  assert.ok(connects("はなぢ", "じてんしゃ"));
  assert.ok(!connects("りんご", "こま"));
  assert.match(checkWords({ pos: 3, guess: "りんご", answer: "ごはん" }), /8人目だけ/);
  assert.match(checkWords({ pos: 3, guess: "りんご", answer: "ごーん" }), /8人目だけ/);
  assert.equal(checkWords({ pos: 8, guess: "りんご", answer: "ごはん" }), null);
  assert.match(checkWords({ pos: 2, guess: "りんご", answer: "ねこ" }), /「ご」から/);
  assert.match(checkWords({ pos: 2, guess: "みかん", answer: "ねこ" }), /終わらない/);
  assert.equal(checkWords({ pos: 2, guess: "", answer: "ねこ" }), null);
  for (const bad of ["", "林檎", "ーあ", "apple", "あ".repeat(21)]) assert.ok(checkWords({ pos: 1, answer: bad }));
});

test("8人でつなぐと完成。答えは完成するまで見えず、参加した人にお知らせが届く", async () => {
  const w = world();
  const ps = await people(w, 8);
  const id = (await draw(ps[0], null, WORDS[0], undefined, { name: "いちばん" })).body.chain;
  for (let i = 1; i < 7; i++) {
    const guess = i === 3 ? "" : WORDS[i - 1];
    assert.equal((await draw(ps[i], id, WORDS[i], guess)).body.pos, i + 1);
  }
  const mid = (await w.person()("GET", `/api/chain/${id}`)).body;
  assert.equal(mid.count, 7);
  assert.equal(mid.pics.length, 7); // それまでの絵は全部見える
  assert.ok(!/りんご|answer|guess|user/.test(JSON.stringify(mid)));
  assert.deepEqual([mid.pics[0].name, mid.pics[1].name], ["いちばん", ""]); // だれの絵かは途中でも見える
  w.store.sql.exec("UPDATE pics SET name_open = 0 WHERE pos = 1"); // 「完成してから出る」と案内していたころの絵
  assert.equal((await w.person()("GET", `/api/chain/${id}`)).body.pics[0].name, undefined);
  assert.deepEqual((await draw(ps[7], id, WORDS[7], "しま")).body, { error: "「しま」の次だから、「ま」から始まる言葉にしてね" });
  assert.equal((await draw(ps[7], id, WORDS[7], WORDS[6])).body.done, true);

  const end = (await w.person()("GET", `/api/chain/${id}`)).body;
  assert.deepEqual([end.done, end.how, end.finale], [true, "full", true]);
  assert.deepEqual(end.pics.map((p) => p.answer), WORDS);
  assert.equal(end.pics[0].name, "いちばん");
  assert.ok(end.pics.slice(1).every((p) => p.ok));
  assert.deepEqual([end.pics[2].hit, end.pics[3].hit, end.pics[3].guess], [true, false, ""]);
  assert.ok(!/user_id|sub-/.test(JSON.stringify(end)));

  assert.deepEqual((await ps[0]("GET", "/api/home")).body.notices, [id]);
  assert.deepEqual((await ps[7]("GET", "/api/home")).body.notices, []);
  await ps[0]("POST", `/api/notice/${id}`);
  assert.deepEqual((await ps[0]("GET", "/api/home")).body.notices, []);
  assert.equal((await ps[0]("GET", "/api/home")).body.gallery[0].id, id);
  assert.match((await draw(ps[1], id, "ねこ", "")).body.error, /完成している/);
});

test("予約：1人1列、ほかの人は待つ、延長は1回、時間切れでも空いていれば投稿できる", async () => {
  const w = world();
  const [a, b, c] = await people(w, 3);
  const x = (await draw(a, null, "りんご")).body.chain;
  const y = (await draw(b, null, "ねこ")).body.chain;
  const guest = w.person("9.9.9.9");
  assert.equal((await guest("POST", `/api/chain/${x}/reserve`)).body.ok, true); // ログインなしで描き始められる
  assert.match((await c("POST", `/api/chain/${x}/reserve`)).body.error, /ほかの人/);
  const home = (await c("GET", "/api/home")).body.open;
  assert.equal(home.find((o) => o.id === x).busy, true);
  await guest("POST", `/api/chain/${y}/reserve`); // 別の列に移ると、前の予約は外れる
  assert.equal((await c("POST", `/api/chain/${x}/reserve`)).body.ok, true);

  const until = (await c("GET", `/api/chain/${x}`)).body.until;
  assert.equal(until, w.clock.t + 10 * MIN);
  assert.equal((await c("POST", `/api/chain/${x}/extend`)).body.until, until + 5 * MIN);
  assert.match((await c("POST", `/api/chain/${x}/extend`)).body.error, /1回だけ/);

  const last = (await c("GET", `/api/chain/${x}`)).body.pics.at(-1).id;
  const mine = { chain: x, last, strokes: PIC, answer: "ごま", guess: "りんご" };
  w.clock.t += 16 * MIN;
  await b("POST", `/api/chain/${x}/reserve`);
  assert.equal((await c("POST", "/api/post", mine)).body.lost, true); // 先に描き始められた
  await b("POST", `/api/chain/${x}/release`);
  assert.equal((await c("POST", "/api/post", mine)).body.pos, 2); // だれもいなければ間に合う
  assert.equal((await b("POST", "/api/post", mine)).body.lost, true); // 古い「最後の絵」への続きは受け取らない
});

test("自分の続きは描けない（管理人は描ける）。ログインしないと投稿できない", async () => {
  const w = world();
  const [a] = await people(w, 1);
  const id = (await draw(a, null, "りんご")).body.chain;
  assert.match((await draw(a, id, "ごま", "りんご")).body.error, /自分の絵の続き/);
  assert.equal((await draw(w.person(), id, "ごま", "りんご")).status, 401);
  w.clock.t += 11 * MIN; // ログインしていない人の予約が切れるのを待つ
  w.env.ADMIN_IDS = (await a("GET", "/api/home")).body.me.id;
  assert.equal((await draw(a, id, "ごま", "りんご")).body.pos, 2);
});

test("新しい列は1時間に1回。空いている列が5本あれば始められない", async () => {
  const w = world();
  const ps = await people(w, 7);
  await draw(ps[0], null, "りんご");
  assert.match((await draw(ps[0], null, "ねこ")).body.error, /1時間に1回/);
  for (let i = 1; i < 5; i++) assert.ok((await draw(ps[i], null, "ねこ")).body.chain);
  assert.match((await draw(ps[5], null, "ねこ")).body.error, /たくさんある/);
  const { open } = (await ps[6]("GET", "/api/home")).body;
  await ps[6]("POST", `/api/chain/${open[0].id}/reserve`); // 1本ふさがれば、また始められる
  assert.ok((await draw(ps[5], null, "ねこ")).body.chain);
});

test("24時間続きがなければ答え合わせ（3枚以上のとき）", async () => {
  const w = world();
  const ps = await people(w, 4);
  const x = (await draw(ps[0], null, "りんご")).body.chain;
  const y = (await draw(ps[3], null, "ねこ")).body.chain;
  await draw(ps[1], x, "ごりら", "りんご");
  await draw(ps[2], x, "らっぱ", "ごりら");
  w.clock.t += RULES.stale + 1;
  const h = (await ps[0]("GET", "/api/home")).body;
  assert.deepEqual(h.gallery.map((g) => g.id), [x]);
  assert.deepEqual(h.open.map((o) => o.id), [y]);
  assert.deepEqual(h.notices, [x]);
});

test("通報3人で非表示。最後の絵なら1つ前から、途中なら伏せて続ける", async () => {
  const w = world();
  const ps = await people(w, 6);
  const id = (await draw(ps[0], null, "りんご")).body.chain;
  await draw(ps[1], id, "ごりら", "りんご");
  const bad = (await ps[0]("GET", `/api/chain/${id}`)).body.pics[1].id;
  assert.ok((await ps[1]("POST", `/api/pic/${bad}/report`)).body.error); // 自分の絵
  assert.equal((await w.person()("POST", `/api/pic/${bad}/report`)).status, 401);
  for (let i = 0; i < 3; i++) await ps[2]("POST", `/api/pic/${bad}/report`); // 同じ人が何度押しても1回
  assert.equal((await ps[0]("GET", `/api/chain/${id}`)).body.count, 2);
  await ps[3]("POST", `/api/pic/${bad}/report`);
  await ps[4]("POST", `/api/pic/${bad}/report`);
  assert.equal((await ps[0]("GET", `/api/chain/${id}`)).body.count, 1);

  await draw(ps[2], id, "ごま", "りんご");
  await draw(ps[3], id, "まり", "ごま");
  const mid = (await ps[2]("GET", `/api/chain/${id}`)).body.pics[1];
  assert.equal(mid.mine, true);
  assert.ok((await ps[4]("POST", `/api/pic/${mid.id}/hide`)).body.error); // 他人の絵は消せない
  await ps[2]("POST", `/api/pic/${mid.id}/hide`);
  const after = (await ps[0]("GET", `/api/chain/${id}`)).body;
  assert.equal(after.count, 3);
  assert.deepEqual([after.pics[1].hidden, after.pics[1].strokes], [true, undefined]);
  w.clock.t += RULES.stale + 1;
  const done = (await ps[0]("GET", `/api/chain/${id}`)).body;
  assert.ok(done.done && !JSON.stringify(done).includes("ごま")); // 伏せた絵の答えも、推理からもれない
});

test("管理人が止めた人は、絵が消えて、ログインし直せない。アカウント削除でも絵が消える", async () => {
  const w = world();
  const ps = await people(w, 4);
  w.env.ADMIN_IDS = (await ps[0]("GET", "/api/home")).body.me.id;
  const id = (await draw(ps[1], null, "りんご")).body.chain;
  await draw(ps[2], id, "ごりら", "りんご");
  await draw(ps[3], id, "らっぱ", "ごりら");
  const { pics } = (await ps[0]("GET", `/api/chain/${id}`)).body;
  assert.equal((await ps[2]("POST", `/api/pic/${pics[0].id}/ban`)).status, 403);
  assert.equal((await ps[0]("POST", `/api/pic/${pics[0].id}/ban`)).body.ok, true);
  assert.equal((await ps[1]("GET", "/api/home")).body.me, null);
  assert.equal((await w.store.login("sub-1")).error, "banned");
  await ps[2]("DELETE", "/api/me");
  const left = (await ps[0]("GET", `/api/chain/${id}`)).body;
  assert.deepEqual(left.pics.map((p) => p.hidden), [true, true, false]);
  assert.equal(w.store.first("SELECT COUNT(*) AS n FROM pics WHERE strokes = '[]'").n, 2);
});

test("おかしな絵・言葉・よそのサイトからの送信は断る", async () => {
  const w = world();
  const [a] = await people(w, 1);
  const post = (extra) => a("POST", "/api/post", { strokes: PIC, answer: "りんご", ...extra });
  for (const strokes of [null, [], [{ clear: true }], [{ c: "", w: 9, p: [1, 1] }], [{ c: "red", w: 9, p: [1, 1] }], Array(5001).fill(PIC[0])]) {
    assert.match((await post({ strokes })).body.error, /絵を読み取れ/);
  }
  assert.match((await post({ answer: "ちんこ" })).body.error, /使えない言葉/);
  assert.match((await post({ name: "あ".repeat(13) })).body.error, /12文字/);
  const r = await handle(new Request(`${ORIGIN}/api/post`, { method: "POST", headers: { origin: "https://evil.example" }, body: "{}" }), w.env);
  assert.equal(r.status, 403);
  // 余計な項目は保存しない
  await post({ strokes: [{ ...PIC[0], x: "<script>" }] });
  assert.ok(!w.store.first("SELECT strokes FROM pics").strokes.includes("script"));
});

test("Google ログイン：確認用の値が合わなければ断り、合えばログインできる", async () => {
  const w = world();
  const go = w.person();
  const loc = new URL((await go("GET", "/api/auth/google/start")).location);
  assert.equal(loc.searchParams.get("scope"), "openid");
  assert.equal(loc.searchParams.get("redirect_uri"), `${ORIGIN}/api/auth/google/callback`);
  assert.equal((await w.person()("GET", "/api/auth/google/callback?state=x&code=y")).location, "/?auth=error");
  const real = globalThis.fetch;
  const part = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const claims = { iss: "https://accounts.google.com", aud: "cid", sub: "g1", exp: Date.now() / 1000 + 999 };
  globalThis.fetch = async () => Response.json({ id_token: `${part({})}.${part(claims)}.s` });
  try {
    const r = await go("GET", `/api/auth/google/callback?state=${loc.searchParams.get("state")}&code=y`);
    assert.equal(r.location, "/");
  } finally {
    globalThis.fetch = real;
  }
  assert.ok((await go("GET", "/api/home")).body.me.id);
  await go("POST", "/api/logout");
  assert.equal((await go("GET", "/api/home")).body.me, null);
});

test("名前：はじめてだけ聞かれ、あとから変えられる。匿名で投稿しても名前は消えない", async () => {
  const w = world();
  const [a, b] = await people(w, 2);
  const me = async (go) => (await go("GET", "/api/home")).body.me;
  assert.equal((await me(a)).isNew, true);
  assert.match((await a("PATCH", "/api/me", { name: "あ".repeat(13) })).body.error, /12文字/);
  assert.match((await a("PATCH", "/api/me", { name: "チンコ" })).body.error, /使えない/);
  assert.equal((await a("PATCH", "/api/me", { name: "  もえ\n こ " })).body.name, "もえ こ");
  await draw(a, null, "りんご", "", { name: "" });
  assert.deepEqual([(await me(a)).name, (await me(a)).isNew], ["もえ こ", false]);
  await draw(b, null, "ねこ", "", { name: "びー" }); // 先に投稿した人は、その名前になる
  assert.deepEqual([(await me(b)).name, (await me(b)).isNew], ["びー", false]);
  assert.equal((await w.person()("PATCH", "/api/me", { name: "x" })).status, 401);
});

test("管理人は列ごと消せる。ほかの人は消せない", async () => {
  const w = world();
  const ps = await people(w, 4);
  w.env.ADMIN_IDS = (await ps[0]("GET", "/api/home")).body.me.id;
  const id = (await draw(ps[1], null, "りんご")).body.chain;
  await draw(ps[2], id, "ごりら", "りんご");
  await draw(ps[3], id, "らっぱ", "ごりら");
  const other = (await draw(ps[2], null, "ねこ")).body.chain;
  const pic = (await ps[0]("GET", `/api/chain/${id}`)).body.pics[0].id;
  await ps[2]("POST", `/api/pic/${pic}/report`);
  w.clock.t += RULES.stale + 1;
  assert.deepEqual((await ps[1]("GET", "/api/home")).body.notices, [id]); // 完成ずみ
  assert.equal((await ps[1]("DELETE", `/api/chain/${id}`)).status, 403);
  assert.equal((await w.person()("DELETE", `/api/chain/${id}`)).status, 401);
  assert.equal((await ps[0]("DELETE", `/api/chain/${id}`)).body.ok, true);
  const h = (await ps[1]("GET", "/api/home")).body;
  assert.deepEqual([h.gallery, h.notices, h.open.map((o) => o.id)], [[], [], [other]]);
  assert.equal((await ps[0]("GET", `/api/chain/${id}`)).status, 404);
  assert.deepEqual([w.store.first("SELECT COUNT(*) AS n FROM pics").n, w.store.first("SELECT COUNT(*) AS n FROM reports").n], [1, 0]);
});

test("同時に「描く」を押しても、予約できるのは1人だけ。全部予約中なら新しい列を始められる", async () => {
  const w = world();
  const ps = await people(w, 7);
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push((await draw(ps[i], null, "ねこ")).body.chain);
  const guests = Array.from({ length: 5 }, (_, i) => w.person(`5.5.5.${i}`));
  const tries = await Promise.all(guests.map((g) => g("POST", `/api/chain/${ids[0]}/reserve`)));
  assert.equal(tries.filter((r) => r.body.ok).length, 1);
  for (const [i, id] of ids.entries()) await w.person(`6.6.6.${i}`)("POST", `/api/chain/${id}/reserve`);
  const h = (await ps[6]("GET", "/api/home")).body;
  assert.deepEqual([h.open.every((c) => c.busy), h.crowded], [true, null]);
});

test("通報で消えた絵は管理人が戻せる。本人が引っこめた絵は戻せない。一覧の版も変わる", async () => {
  const w = world();
  const ps = await people(w, 7);
  w.env.ADMIN_IDS = (await ps[0]("GET", "/api/home")).body.me.id;
  const id = (await draw(ps[1], null, "りんご")).body.chain;
  await draw(ps[2], id, "ごりら", "りんご");
  await draw(ps[3], id, "らっぱ", "ごりら");
  const card = async (go) => (await go("GET", "/api/home")).body.open[0];
  assert.deepEqual([(await card(ps[1])).joined, (await card(ps[4])).joined, (await card(ps[4])).v], [true, false, "3-0"]);
  const [a, b] = (await ps[0]("GET", `/api/chain/${id}`)).body.pics;
  for (const i of [4, 5, 6]) await ps[i]("POST", `/api/pic/${a.id}/report`);
  await ps[2]("POST", `/api/pic/${b.id}/hide`);
  assert.equal((await card(ps[4])).v, "3-2");
  const t = (await w.person()("GET", `/api/thumbs/${id}`)).body.pics;
  assert.deepEqual(t.map((p) => Boolean(p.strokes)), [false, false, true]);
  assert.ok(!/answer|りんご|user/.test(JSON.stringify(t)));
  const view = async (go) => (await go("GET", `/api/chain/${id}`)).body.pics.map((p) => Boolean(p.canRestore));
  assert.deepEqual([await view(ps[0]), await view(ps[4])], [[true, false, false], [false, false, false]]);
  assert.equal((await ps[4]("POST", `/api/pic/${a.id}/restore`)).status, 403);
  assert.ok((await ps[0]("POST", `/api/pic/${b.id}/restore`)).body.error);
  await ps[0]("POST", `/api/pic/${a.id}/restore`);
  await ps[4]("POST", `/api/pic/${a.id}/report`); // 前の通報は数え直し
  assert.equal((await card(ps[4])).v, "3-1");
});

test("その場で知らせる：描き始め・投稿・時間切れ・完成。人ごとに見え方を合わせ、ほかの人の番号はもらさない", async () => {
  const w = world();
  const ps = await people(w, 9);
  const sockets = [];
  const ctx = { alarm: null, storage: { setAlarm: (t) => (ctx.alarm = t) }, getWebSockets: () => sockets, acceptWebSocket: (ws) => sockets.push(ws) };
  const live = new Live(ctx, w.store);
  const watch = async (who, sub) => {
    const got = [];
    const ws = { send: (m) => got.push(JSON.parse(m)), serializeAttachment: (a) => (ws.a = a), deserializeAttachment: () => ws.a };
    live.accept(ws, { who, user: sub && w.store.first("SELECT id FROM users WHERE google_sub = ?", sub).id });
    return got;
  };
  const tick = () => (live.announce(), live.schedule());
  const id = (await draw(ps[0], null, WORDS[0])).body.chain;
  const guest = await watch(null, null);
  const starter = await watch(null, "sub-0");
  tick();
  assert.deepEqual([guest.at(-1).open[0].joined, starter.at(-1).open[0].joined], [false, true]);

  await ps[1]("POST", `/api/chain/${id}/reserve`);
  tick();
  assert.equal(guest.at(-1).open[0].busy, true);
  const n = guest.length;
  tick(); // 変わっていなければ送らない
  assert.equal(guest.length, n);
  assert.equal(ctx.alarm, w.clock.t + RULES.reserve + 500);
  w.clock.t = ctx.alarm;
  live.alarm();
  assert.equal(guest.at(-1).open[0].busy, false);

  for (let i = 1; i < 8; i++) await draw(ps[i], id, WORDS[i], "");
  tick();
  assert.deepEqual([guest.at(-1).open, guest.at(-1).gallery[0].id, guest.at(-1).notices, starter.at(-1).notices], [[], id, [], [id]]);
  assert.ok(!/who|members|user|りんご/.test(JSON.stringify([guest, starter])));
});
