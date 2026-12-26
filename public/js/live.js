// サーバーとつないで、列の変化を受け取る。切れたら、少し待ってつなぎ直す
let ws = null;
let tries = 0;
let timer = 0;
let beat = 0;
let onChange = () => {};
let onBack = () => {};

function open() {
  clearTimeout(timer);
  if (document.hidden) return; // 見ていないあいだはつながない
  const s = (ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api/live`));
  s.onopen = () => {
    if (tries > 0) onBack(); // 切れていたあいだの変化を読み直す
    tries = 0;
    clearInterval(beat);
    beat = setInterval(() => s.readyState === 1 && s.send("ping"), 60000);
  };
  s.onmessage = (e) => {
    if (e.data === "pong") return;
    try {
      onChange(JSON.parse(e.data));
    } catch {}
  };
  s.onclose = () => {
    if (ws !== s) return;
    ws = null;
    clearInterval(beat);
    // いっせいに切れたとき、いっせいに戻ってこないようにばらつかせる
    const wait = Math.min(60000, 2000 * 2 ** tries++) * (0.5 + Math.random());
    timer = setTimeout(open, wait);
  };
}

export function startLive(handlers) {
  ({ onChange, onBack } = handlers);
  open();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || ws) return;
    tries = 0; // 戻ってきたときの読み直しは、画面側がする
    open();
  });
}

// はじめて予約したときなど、「自分」の番号が変わったらつなぎ直す
export function reconnect() {
  const old = ws;
  ws = null;
  old?.close();
  tries = 0;
  open();
}
