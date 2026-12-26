// Cloudflare Workers の入口。
// Game : 列・絵・予約・アカウントをまとめて持つ Durable Object（全体で1つ）

import { DurableObject } from "cloudflare:workers";
import { handle } from "./app.js";
import { GameStore } from "./game-store.js";
import { Live } from "./live.js";

// 列の見え方が変わるかもしれない操作
const CHANGES = new Set(["reserve", "extend", "release", "post", "hide", "report", "restore", "ban", "deleteMe", "deleteChain"]);

export class Game extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.store = new GameStore(ctx.storage.sql);
    this.live = new Live(ctx, this.store);
    // 生存確認には、眠ったまま自動で返事する
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  login(sub) {
    return this.store.login(sub);
  }

  thumbs(id) {
    return this.store.thumbs(id);
  }

  async call(method, from, args) {
    const r = await this.store.call(method, from, args);
    if (CHANGES.has(method) && !r.out.error) {
      this.live.announce();
      this.live.schedule();
    }
    return r;
  }

  // 画面からの WebSocket
  async fetch(request) {
    if (this.live.full()) return new Response("混みあっています", { status: 503 });
    const user = await this.store.session(request.headers.get("x-token"));
    const pair = new WebSocketPair();
    this.live.accept(pair[1], { who: request.headers.get("x-who") || null, user: user?.id || null });
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  webSocketMessage(ws) {
    ws.close(1008, "bye"); // 画面から届くのは ping だけ
  }

  webSocketClose(ws) {
    try {
      ws.close();
    } catch {}
  }

  alarm() {
    this.live.alarm();
  }
}

export default {
  fetch(request, env) {
    return handle(request, env);
  },
};
