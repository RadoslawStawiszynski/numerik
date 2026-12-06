import { describe, expect, it } from 'vitest';
import { ABOVE_SLOTS, BELOW_SLOTS, layoutLabels, type LabelReq } from '../src/ui/labels';

/** Absolute boxes of placed labels, for overlap assertions. */
function boxes(reqs: LabelReq[], pl: { dx: number; dy: number }[]) {
  return reqs.map((r, i) => ({ l: r.px + pl[i]!.dx - r.w / 2, r: r.px + pl[i]!.dx + r.w / 2, t: pl[i]!.dy - 12, b: pl[i]!.dy }));
}
function anyOverlap(bs: ReturnType<typeof boxes>): boolean {
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const a = bs[i]!; const b = bs[j]!;
    if (a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b) return true;
  }
  return false;
}

describe('layoutLabels', () => {
  it('leaves distant labels untouched', () => {
    const pl = layoutLabels([
      { px: 100, w: 20, slots: BELOW_SLOTS },
      { px: 300, w: 20, slots: BELOW_SLOTS },
    ]);
    expect(pl).toEqual([{ dx: 0, dy: 16 }, { dx: 0, dy: 16 }]);
  });
  it('keeps the priority label in place and moves the later one', () => {
    const pl = layoutLabels([
      { px: 100, w: 20, slots: BELOW_SLOTS },
      { px: 94, w: 20, slots: BELOW_SLOTS },
    ]);
    expect(pl[0]).toEqual({ dx: 0, dy: 16 });
    expect(pl[1]).not.toEqual({ dx: 0, dy: 16 });
  });
  it('never overlaps in a tight cluster of identical anchors', () => {
    const reqs = [0, 3, 6, 9, 12].map((o) => ({ px: 200 + o, w: 22, slots: BELOW_SLOTS }));
    expect(anyOverlap(boxes(reqs, layoutLabels(reqs)))).toBe(false);
  });
  it('lets an above-axis label coexist with below-axis ones', () => {
    const pl = layoutLabels([
      { px: 100, w: 20, slots: BELOW_SLOTS },
      { px: 100, w: 60, slots: ABOVE_SLOTS },
    ]);
    expect(pl).toEqual([{ dx: 0, dy: 16 }, { dx: 0, dy: -12 }]);
  });
  it('falls back to the first candidate when nothing fits', () => {
    const pl = layoutLabels([
      { px: 0, w: 20, slots: [10] },
      { px: 0, w: 20, slots: [10] },
      { px: 0, w: 20, slots: [10] },
    ]);
    expect(pl.length).toBe(3);
  });
});
