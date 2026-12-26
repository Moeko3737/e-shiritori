export const $ = (s) => document.querySelector(s);

// 要素を作る。文字は必ず textContent として入るので、投稿された言葉が HTML として動くことはない
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

// 画面の中身を入れかえる（null は飛ばす）
export const fill = (el, ...children) => el.replaceChildren(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));

export async function api(method, path, body) {
  try {
    const res = await fetch(`/api/${path}`, { method, headers: body && { "content-type": "application/json" }, body: body && JSON.stringify(body) });
    const data = await res.json();
    if (!res.ok) return { ...data, error: data.error || "うまくいかなかったよ", status: res.status };
    return data;
  } catch {
    return { error: "つながらなかったよ。電波のいいところで、もう一度試してね" };
  }
}

let timer = 0;
export function toast(text) {
  const el = $("#toast");
  el.textContent = text;
  el.classList.add("on");
  clearTimeout(timer);
  timer = setTimeout(() => el.classList.remove("on"), 4500);
}

// 端末に小さなメモを残す（使えないときは黙ってあきらめる）
export const memo = {
  get(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch {
      return null;
    }
  },
  set(key, v) {
    try {
      v === null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(v));
    } catch {}
  },
};

// ダイアログで聞いて、押されたボタンの番号を返す（外側や Esc は最後のボタンと同じ）
export function ask(text, ...labels) {
  return new Promise((done) => {
    const d = $("#ask");
    let picked = labels.length - 1;
    $("#ask-text").textContent = text;
    $("#ask-buttons").replaceChildren(
      ...labels.map((l, i) => h("button", { type: "button", class: i ? "tool" : "go", onclick: () => ((picked = i), d.close()) }, l))
    );
    d.onclose = () => done(picked);
    d.showModal();
  });
}
