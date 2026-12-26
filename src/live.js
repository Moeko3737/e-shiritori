// 見ている人の画面へ、列の変化をその場で知らせる（WebSocket）。
// だれも話さないあいだ Durable Object は眠っていられるので、つなぎっぱなしでも無料枠をほとんど使わない。

const MAX_SOCKETS = 1500;

export class Live {
  constructor(ctx, store) {
    this.ctx = ctx;
    this.store = store;
    this.last = null; // 前に知らせた内容。同じなら送らない
  }

  full() {
    return this.ctx.getWebSockets().length >= MAX_SOCKETS;
  }

  // who = ブラウザの番号、user = ログインしている人の番号
  accept(ws, { who, user }) {
    this.ctx.acceptWebSocket(ws);
    ws.serializeAttachment({ who, user });
  }

  announce() {
    const sockets = this.ctx.getWebSockets();
    if (!sockets.length) return void (this.last = null);
    const state = this.store.liveState();
    const key = JSON.stringify(state);
    if (key === this.last) return;
    this.last = key;
    for (const ws of sockets) {
      try {
        const { who, user } = ws.deserializeAttachment();
        ws.send(JSON.stringify(this.store.liveFor(state, who, user)));
      } catch {} // 切れかけの相手は飛ばす
    }
  }

  // いちばん早く切れる予約の時刻に起きて、「描いています」を外す
  schedule() {
    const at = this.store.nextExpiry();
    if (at) this.ctx.storage.setAlarm(at + 500);
  }

  alarm() {
    this.store.sweep();
    this.announce();
    this.schedule();
  }
}
