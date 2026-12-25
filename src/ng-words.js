// 答え・推理・名前に使えない言葉（ひらがなに直してから調べる）。
const ANYWHERE = ["ちんこ", "ちんぽ", "まんこ", "せっくす", "おなにー", "れいぷ", "ごうかん", "ふぇら", "ぱいずり", "きちがい", "ころしてやる"];
const EXACT = ["しね", "ころす", "ぶす", "しねよ", "じさつ", "えっち", "えろ"]; // 「かしね」などを巻きこまないよう、ぴったりのときだけ

export function hasNgWord(hira) {
  const w = hira.replace(/ー/g, "");
  return ANYWHERE.some((n) => w.includes(n.replace(/ー/g, ""))) || EXACT.includes(w);
}
