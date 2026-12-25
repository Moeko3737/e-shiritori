import test from "node:test";
import assert from "node:assert/strict";
import { addPoint, finalStrokes, hasInk, validOps, ERASER } from "../public/js/strokes.js";
import { HINTS } from "../public/js/hints.js";

test("点は整数にまるめ、紙の外にはみ出さず、近すぎる点は捨てる", () => {
  const s = { c: 0, w: 9, p: [] };
  assert.equal(addPoint(s, 10.4, 20.6), true);
  assert.equal(addPoint(s, 11, 21), false);
  addPoint(s, 9999, -50);
  assert.deepEqual(s.p, [10, 21, 600, 0]);
});

test("全消しより前の線は投稿に入れない。消しゴムだけなら白紙", () => {
  const a = { c: 0, w: 9, p: [1, 1] };
  const e = { c: ERASER, w: 9, p: [2, 2] };
  assert.deepEqual(finalStrokes([a, { clear: true }, e]), [e]);
  assert.equal(hasInk([a, { clear: true }, e]), false);
  assert.equal(hasInk([a, e]), true);
});

test("壊れた保存データは読まない", () => {
  assert.equal(validOps([{ c: 0, w: 9, p: [1, 1] }, { clear: true }]), true);
  for (const bad of [null, [null], [{ c: 99, w: 9, p: [1, 1] }], [{ c: 0, w: 7, p: [1, 1] }], [{ c: 0, w: 9, p: [1] }], [{ c: 0, w: 9, p: [1, 601] }]])
    assert.equal(validOps(bad), false);
});

test("お題のヒントに「ん」で終わるものがない", () => {
  assert.deepEqual(HINTS.filter((h) => /[んン]$/.test(h)), []);
});
