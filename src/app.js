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

// GameStore の結果（{ error } か、そのまま返す中身）
const reply = (r, cookies) => json(r ?? { ok: true }, r?.error ? 400 : 200, cookies);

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
export function isAdmin(env, user) {
  return Boolean(user) && String(env.ADMIN_IDS || "").split(",").map((s) => s.trim()).includes(user.id);
}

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

  const token = getCookie(request, SESSION_COOKIE);
  const user = token ? await game.session(token) : null;
  const admin = isAdmin(env, user);
  const rawWho = getCookie(request, WHO_COOKIE);
  const who = rawWho ? await sha256Hex(rawWho) : null;
  const me = { who, user, admin };
  const route = `${method} ${[area, id && "*", action].filter(Boolean).join("/")}`;

  // ---------- だれでも ----------
  switch (route) {
    case "GET home":
      return json({ ...(await game.home(me)), me: user && { id: user.id, name: user.name, admin, isNew: !user.welcomed }, loginReady: googleEnabled(env) });
    case "GET gallery":
      return json(await game.gallery(url.searchParams.get("before")));
    case "GET chain/*": {
      const c = await game.chain(id, me);
      return c ? json(c) : fail("この列は見つからなかったよ", 404);
    }
    case "POST chain/*/reserve": {
      const fresh = who ? null : randomToken(18);
      const ip = request.headers.get("cf-connecting-ip");
      const r = await game.reserve(id, { ...me, who: who || (await sha256Hex(fresh)), ip: ip ? await sha256Hex(`ip:${ip}`) : null });
      return reply(r, fresh ? [cookie(WHO_COOKIE, fresh, url, 365 * DAY)] : []);
    }
    case "POST chain/*/extend":
      return reply(await game.extend(id, who));
    case "POST chain/*/release":
      return reply(await game.release(id, who));
  }

  // ---------- ログインした人だけ ----------
  if (!user) return fail("ログインしてください", 401);
  switch (route) {
    case "POST post": {
      const body = await readJson(request);
      if (!body) return fail("絵を読み取れなかったよ。細かく描きこみすぎると送れないことがあるよ");
      const { chain, last, strokes, guess, answer, name } = body;
      return reply(await game.post({ ...me, chain, last, strokes, guess, answer, name }));
    }
    case "POST notice/*":
      return reply(await game.readNotice(user.id, id));
    case "POST pic/*/hide":
      return reply(await game.hide(id, me));
    case "POST pic/*/report":
      return reply(await game.report(id, user));
    case "POST pic/*/ban":
      return admin ? reply(await game.ban(id, user.id)) : fail("管理人だけが使えます", 403);
    case "DELETE chain/*":
      return admin ? reply(await game.deleteChain(id)) : fail("管理人だけが使えます", 403);
    case "POST logout":
      await game.logout(token);
      return json({ ok: true }, 200, [cookie(SESSION_COOKIE, "", url, 0)]);
    case "PATCH me":
      return reply(await game.setName(user.id, (await readJson(request))?.name));
    case "DELETE me":
      await game.deleteUser(user.id);
      return json({ ok: true }, 200, [cookie(SESSION_COOKIE, "", url, 0)]);
  }
  return fail("見つかりません", 404);
}
