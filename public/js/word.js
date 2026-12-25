// しりとりの言葉のルール。画面とサーバーの両方で使う。

export const GOAL = 8; // 何枚で完成か
export const WORD_MAX = 20;
export const NAME_MAX = 12;

const SMALL = "ぁぃぅぇぉっゃゅょゎゕゖ";
const LARGE = "あいうえおつやゆよわかけ";
const SAME = { ぢ: "じ", づ: "ず", を: "お", ゔ: "ぶ" }; // 音が同じ（近い）ものはつながることにする

// カタカナはひらがなに、空白は取る
export function toHira(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, "")
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[〜~‐−–—-]/g, "ー");
}

function kana(c) {
  const i = SMALL.indexOf(c);
  const big = i >= 0 ? LARGE[i] : c;
  return SAME[big] || big;
}

export const firstKana = (w) => kana(w[0]);

// 「ー」で終わったら、その前の文字
export function lastKana(w) {
  const t = w.replace(/ー+$/, "");
  return kana(t[t.length - 1]);
}

export const connects = (prev, next) => lastKana(prev) === firstKana(next);

function checkKana(w, what) {
  if (!w) return `${what}を入れてね`;
  if (w.length > WORD_MAX) return `${what}は${WORD_MAX}文字までだよ`;
  if (!/^[ぁ-ゖ][ぁ-ゖー]*$/.test(w)) return `${what}は、ひらがなで入れてね`;
  return null;
}

// 投稿する言葉を確かめる。だめなら理由、よければ null
//   pos: 何枚目か（1〜GOAL）、guess: 前の絵の推理（"" は「わからなかった」）
export function checkWords({ pos, guess, answer }) {
  if (pos > 1 && guess) {
    const bad = checkKana(guess, "前の絵の名前");
    if (bad) return bad;
    if (lastKana(guess) === "ん") return "とちゅうの絵は「ん」で終わらないよ。前の絵を、もう一度考えてみてね";
  }
  const bad = checkKana(answer, "描いたものの名前");
  if (bad) return bad;
  if (lastKana(answer) === "ん" && pos < GOAL) return `「ん」で終わっていいのは${GOAL}人目だけだよ`;
  if (pos > 1 && guess && !connects(guess, answer)) return `「${guess}」の次だから、「${lastKana(guess)}」から始まる言葉にしてね`;
  return null;
}
