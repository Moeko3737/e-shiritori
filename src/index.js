// Cloudflare Workers の入口。
// Game : 列・絵・予約・アカウントをまとめて持つ Durable Object（全体で1つ）

import { DurableObject } from "cloudflare:workers";
import { handle } from "./app.js";
import { GameStore } from "./game-store.js";

export class Game extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.store = new GameStore(ctx.storage.sql);
  }
}

// GameStore のうち、app.js から呼ぶものだけを公開する
const METHODS = ["login", "session", "logout", "setName", "deleteUser", "home", "gallery", "chain", "readNotice", "reserve", "extend", "release", "post", "hide", "report", "ban", "deleteChain"];
for (const m of METHODS) {
  Game.prototype[m] = function (...args) {
    return this.store[m](...args);
  };
}

export default {
  fetch(request, env) {
    return handle(request, env);
  },
};
