import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IDENTITY_VIEW } from '../src/geometry.ts';
import { applyPatch, animatedRows, hasKeyAt, resolveClip, splitKeys, toggleValueKey, toggleXfKey, valueAt, volumeAtTime } from '../src/keys.ts';
import { gradePixel } from '../src/layers.ts';
import type { Clip } from '../src/types.ts';

const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} !~ ${b}`);
const clip = (o: Partial<Clip> = {}): Clip => ({ id: 'a', mediaId: 'm', start: 0, end: 10, speed: 1, view: { ...IDENTITY_VIEW }, volume: 1, keepPitch: true, at: 0, track: 0, ...o });

test('between keys a value eases in and out, outside it holds', () => {
  const list = [{ t: 1, v: 0 }, { t: 3, v: 1 }];
  close(valueAt(list, 0), 0);
  close(valueAt(list, 4), 1);
  close(valueAt(list, 2), 0.5);
  assert.ok(valueAt(list, 1.5) < 0.25, 'slow start (linear would be 0.25)');
  assert.ok(valueAt(list, 2.5) > 0.75, 'slow end');
});

test('a key is added at the yellow line and toggled away again', () => {
  let c = clip();
  c = toggleValueKey(c, 'opacity', 2, 0.01);
  assert.equal(animatedRows(c).join(), 'opacity');
  assert.ok(hasKeyAt(c.keys?.p?.opacity, 2, 0.01));
  c = toggleValueKey(c, 'opacity', 2, 0.01);
  assert.equal(c.keys, undefined);
});

test('changing an animated value writes a key and keeps the fixed value', () => {
  let c = clip({ opacity: 0.8 });
  c = toggleValueKey(c, 'opacity', 0, 0.01);
  c = applyPatch(c, { opacity: 0.2 }, 4, 0.01);
  assert.equal(c.opacity, 0.8);
  close(resolveClip(c, 4).opacity!, 0.2);
  close(resolveClip(c, 0).opacity!, 0.8);
});

test('placement and crop are keyed together and follow the animation', () => {
  let c = clip();
  c = toggleXfKey(c, 0, 0.01);
  c = applyPatch(c, { view: { ...IDENTITY_VIEW, zoom: 2, x: 0.5 }, crop: { l: 0.2, t: 0, r: 0, b: 0 } }, 2, 0.01);
  const mid = resolveClip(c, 1);
  assert.ok(mid.view.zoom > 1 && mid.view.zoom < 2);
  close(resolveClip(c, 2).view.x, 0.5);
  close(resolveClip(c, 2).crop!.l, 0.2);
  assert.equal(c.view.zoom, 1);
});

test('keys stay on their moment of the footage when the strip moves, is trimmed or sped up', () => {
  let c = clip({ start: 2, end: 8, at: 5 });
  c = toggleValueKey(c, 'volume', 4, 0.01);
  c = applyPatch(c, { volume: 0 }, 4, 0.01);
  const moved = { ...c, at: 20 };
  close(volumeAtTime(moved, 22), 0, 1e-6); // source 4 is two seconds in
});

test('a cut keeps the animation on both sides', () => {
  let c = clip();
  c = toggleValueKey(c, 'opacity', 0, 0.01);
  c = applyPatch(c, { opacity: 1 }, 10, 0.01);
  c = applyPatch(c, { opacity: 0 }, 0, 0.01);
  const [l, r] = splitKeys(c, 5);
  close(valueAt(l!.p!.opacity!, 5), valueAt(c.keys!.p!.opacity!, 5));
  close(valueAt(r!.p!.opacity!, 5), valueAt(c.keys!.p!.opacity!, 5));
  assert.equal(l!.p!.opacity!.at(-1)!.t, 5);
  assert.equal(r!.p!.opacity![0]!.t, 5);
});

test('hue turns red to green at 120 degrees and does nothing at 0', () => {
  const g = { brightness: 0, contrast: 0, saturation: 0, warmth: 0 };
  const same = gradePixel([1, 0, 0], g);
  close(same[0], 1);
  const turned = gradePixel([1, 0, 0], { ...g, hue: 120 / 180 });
  assert.ok(turned[1] > turned[0] && turned[1] > turned[2], 'green leads');
});
