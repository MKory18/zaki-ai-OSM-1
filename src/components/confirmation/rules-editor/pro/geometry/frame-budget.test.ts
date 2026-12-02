import { describe, expect, it } from 'vitest';
import { heatmapOf } from '../heatmap/model/heatmap';
import { dayGridOf } from './day-grid';
import { layoutOf } from './layout';
import { seededWorld } from './seeded-world';

/**
 * RE4b — the budget: one full frame (the day grid, the layout AND the heatmap) under 16 ms at 50 rules and 20 agents — the median of many runs, after a warm-up, over several
 * different worlds so no single lucky one carries it. The bound is the product's (one 60 Hz frame); the measured numbers are printed in the failure message.
 */

describe('a full frame at 50 rules and 20 agents', () => {
  it('the layout and the heatmap together take under 16 ms (median of 21 runs, worst of 5 worlds)', () => {
    const medians: number[] = [];
    for (const seed of [11, 12, 13, 14, 15]) {
      const w = seededWorld(seed, { rules: 50, seats: 20 });
      expect(w.document.rules.length).toBeGreaterThanOrEqual(40);
      expect(w.seats.length).toBe(20);
      const frame = () => {
        const grid = dayGridOf({ document: w.document, seats: w.seats, base: w.base, queue: w.queue, runs: w.runs, date: w.date, dayStartMs: w.dayStartMs });
        return [layoutOf(grid), heatmapOf(grid, 15)] as const;
      };
      for (let i = 0; i < 4; i++) frame();
      const times: number[] = [];
      for (let i = 0; i < 21; i++) {
        const t = performance.now();
        const [layout, heat] = frame();
        times.push(performance.now() - t);
        expect(layout.rects.length).toBeGreaterThan(0);
        expect(heat.cells.length).toBe(20 * 96);
      }
      times.sort((a, b) => a - b);
      medians.push(times[10]);
    }
    expect(Math.max(...medians), `medians (ms): ${medians.map((m) => m.toFixed(2)).join(', ')}`).toBeLessThan(16);
  });
});
