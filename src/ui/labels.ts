/** Greedy label collision avoidance for the plot: pure geometry, no canvas access. */

export interface LabelReq {
  /** horizontal anchor in CSS pixels (label is centred on it) */
  px: number;
  /** estimated text width in CSS pixels */
  w: number;
  /** candidate vertical offsets (baseline, px), tried in order */
  slots: number[];
}

/** Text height used for collision boxes (12px font plus a little air). */
export const LABEL_H = 14;

interface Box { l: number; r: number; t: number; b: number }

const overlaps = (a: Box, b: Box): boolean => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

export interface Placement { dx: number; dy: number }

/**
 * Chooses an offset for each label so that no two label boxes overlap.
 * Labels are placed in array order, so earlier ones have priority (they get the
 * first candidate). Per slot (row) we try the centred position, then a shift to
 * the left and to the right, so close labels spread sideways in the same row
 * before the layout resorts to stacking them in further rows. If every candidate
 * collides, the one with the fewest collisions is kept.
 */
export function layoutLabels(reqs: LabelReq[], pad = 2): Placement[] {
  const placed: Box[] = [];
  const boxOf = (r: LabelReq, p: Placement): Box => ({ l: r.px + p.dx - r.w / 2 - pad, r: r.px + p.dx + r.w / 2 + pad, t: p.dy - LABEL_H + 2, b: p.dy + 1 });
  return reqs.map((r) => {
    const shift = r.w / 2 + pad + 1;
    const cands: Placement[] = [];
    for (const dy of r.slots) for (const dx of [0, -shift, shift]) cands.push({ dx, dy });
    let best: Placement = cands[0] ?? { dx: 0, dy: 0 };
    let bestHits = Infinity;
    for (const c of cands) {
      const box = boxOf(r, c);
      const hits = placed.filter((q) => overlaps(q, box)).length;
      if (hits < bestHits) { best = c; bestHits = hits; }
      if (hits === 0) break;
    }
    placed.push(boxOf(r, best));
    return best;
  });
}

/** Default slot ladder for labels hanging below the x axis: 16, 32, 48 ... */
export const BELOW_SLOTS = [16, 32, 48, 64];
/** Slot ladder for labels above the axis: -12, -28, ... */
export const ABOVE_SLOTS = [-12, -28, -44, -60];
