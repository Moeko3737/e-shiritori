// HTTP リクエストの振り分け（サーバー側の入口）。

import { googleEnabled, authUrl, exchangeCode } from "./google.js";
import { randomToken, sha256Hex } from "./crypto.js";

const SESSION_COOKIE = "es_session"; // ログイン状態（30日）
const WHO_COOKIE = "es_who"; // ログインしていなくても予約できるように、ブラウザごとに付ける番号
const OAUTH_COOKIE = "es_oauth"; // Google から戻ってきたときの確認用（10分）
const DAY = 86400;
const MAX_BODY = 500 * 1024;

function json(data, status = 200, cookies = []) {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
  for (const c of cookies) headers.append("set-cookie", c);
  return new Response(JSON.stringify(data), { status, headers });
}

const fail = (message, status = 400) => json({ error: message }, status);

function getCookie(request, name) {
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return v.join("=");
  }
  return null;
}

function cookie(name, value, url, maxAge) {
  const secure = url.protocol === "https:" ? "; Secure" : "";
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

function redirect(location, cookies = []) {
  const headers = new Headers({ location, "cache-control": "no-store" });
  for (const c of cookies) headers.append("set-cookie", c);
  return new Response(null, { status: 302, headers });
}

async function readJson(request) {
  try {
    const text = await request.text();
    const body = text.length <= MAX_BODY ? JSON.parse(text) : null;
    return body && typeof body === "object" ? body : null;
  } catch {
    return null;
  }
}

// 管理人（ADMIN_IDS に書いたユーザーID。カンマ区切り。wrangler secret で登録）
const adminIds = (env) => String(env.ADMIN_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);

// 画面からのお願い → GameStore の処理（CALLS）の名前。* は列や絵の番号
const ROUTES = {
  "GET home": "home",
  "GET gallery": "gallery",
  "GET chain/*": "chain",
  "POST chain/*/reserve": "reserve",
  "POST chain/*/extend": "extend",
  "POST chain/*/release": "release",
  "POST post": "post",
  "POST notice/*": "readNotice",
  "POST pic/*/hide": "hide",
  "POST pic/*/report": "report",
  "PATCH me": "setName",
  "POST logout": "logout",
  "DELETE me": "deleteMe",
  "POST pic/*/ban": "ban",
  "POST pic/*/restore": "restore",
  "DELETE chain/*": "deleteChain",
};

async function auth(request, env, url, game, step) {
  if (!googleEnabled(env)) return redirect("/?auth=off");
  if (step === "start") {
    const state = randomToken(24);
    return redirect(authUrl(env, url, state), [cookie(OAUTH_COOKIE, state, url, 600)]);
  }
  // 描きかけの投稿画面に戻す（絵はブラウザに残っている）
  const back = (why) => redirect(`/${why ? `?auth=${why}` : ""}`, [cookie(OAUTH_COOKIE, "", url, 0)]);
  const q = url.searchParams;
  const state = getCookie(request, OAUTH_COOKIE);
  if (q.get("error")) return back("cancel");
  if (!state || state !== q.get("state") || !q.get("code")) return back("error");
  let sub;
  try {
    sub = await exchangeCode(env, url, q.get("code"));
  } catch {
    return back("error");
  }
  const r = await game.login(sub);
  if (r.error) return back(r.error);
  return redirect("/", [cookie(OAUTH_COOKIE, "", url, 0), cookie(SESSION_COOKIE, r.token, url, 30 * DAY)]);
}

export async function handle(request, env) {
  const url = new URL(request.url);
  const { method } = request;
  const [root, area, id, action] = url.pathname.split("/").slice(1);
  if (root !== "api") return new Response("見つかりません", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });

  // ほかのサイトから勝手に送られたリクエストを断る
  const origin = request.headers.get("origin");
  if (method !== "GET" && origin && origin !== url.origin) return fail("このリクエストは受け付けられません", 403);

  const game = env.GAME.get(env.GAME.idFromName("main"));
  if (area === "auth" && id === "google" && method === "GET" && ["start", "callback"].includes(action)) {
    return auth(request, env, url, game, action);
  }

  // 一覧の小さい絵。だれが見ても同じ中身で、?v= が変わると読み直されるので、ブラウザに取っておいてもらう
  if (method === "GET" && area === "thumbs" && id && !action) {
    const t = await game.thumbs(id);
    if (!t) return fail("この列は見つからなかったよ", 404);
    const res = json(t);
    res.headers.set("cache-control", "private, max-age=86400");
    return res;
  }

  // 列の変化を受け取る WebSocket
  if (method === "GET" && area === "live" && !id) {
    if (request.headers.get("upgrade") !== "websocket") return fail("WebSocket で接続してください", 426);
    if (origin !== url.origin) return fail("このリクエストは受け付けられません", 403);
    const headers = new Headers({ upgrade: "websocket", "x-token": getCookie(request, SESSION_COOKIE) || "" });
    const raw = getCookie(request, WHO_COOKIE);
    if (raw) headers.set("x-who", await sha256Hex(raw));
    return game.fetch(new Request(url, { headers }));
  }

  const name = ROUTES[`${method} ${[area, id && "*", action].filter(Boolean).join("/")}`];
  if (!name) return fail("見つかりません", 404);

  const token = getCookie(request, SESSION_COOKIE);
  let args = { id, before: url.searchParams.get("before") };
  if (["post", "setName"].includes(name)) {
    const body = await readJson(request);
    if (!body) return fail("うまく読み取れなかったよ。絵を細かく描きこみすぎると、送れないことがあるよ");
    args = { ...body, id };
  }
  if (name === "logout") args.token = token;

  const cookies = [];
  let rawWho = getCookie(request, WHO_COOKIE);
  if (name === "reserve" && !rawWho) {
    rawWho = randomToken(18);
    cookies.push(cookie(WHO_COOKIE, rawWho, url, 365 * DAY));
  }
  const ip = name === "reserve" && request.headers.get("cf-connecting-ip");
  const from = { token, who: rawWho ? await sha256Hex(rawWho) : null, ip: ip ? await sha256Hex(`ip:${ip}`) : null, admins: adminIds(env) };

  const { status, out } = await game.call(name, from, args);
  if (cookies.length && !out.error) out.fresh = true; // 予約の番号を新しく付けた
  if (name === "home") out.loginReady = googleEnabled(env);
  if (["logout", "deleteMe"].includes(name) && !out.error) cookies.push(cookie(SESSION_COOKIE, "", url, 0));
  return json(out, status || (out.missing ? 404 : out.error ? 400 : 200), cookies);
}
