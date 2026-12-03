import { describe, expect, it } from 'vitest';
import { sampleSpecs } from '../samples';
import { getScatterColumns, makeScatterLayout } from './relicWallLayout';

describe('relic wall scatter layout', () => {
  it.each([390, 1280])('places every sample inside the canvas at %i px', width => {
    const layout = makeScatterLayout(sampleSpecs, width, 3, null);

    expect(layout.positions.size).toBe(sampleSpecs.length);
    for (const position of layout.positions.values()) {
      expect(Number.isFinite(position.left) && Number.isFinite(position.top)).toBe(true);
      expect(position.left).toBeGreaterThanOrEqual(0);
      expect(position.top).toBeGreaterThanOrEqual(0);
      expect(position.left + position.width).toBeLessThanOrEqual(layout.width);
      expect(position.top).toBeLessThan(layout.height);
    }
  });

  it('allows controlled overlap so the photo wall stays dense', () => {
    const layout = makeScatterLayout(sampleSpecs, 1280, 17, null);
    const bounds = sampleSpecs.map(sample => {
      const position = layout.positions.get(sample.id)!;
      const radians = position.angle * Math.PI / 180;
      const cosine = Math.abs(Math.cos(radians));
      const sine = Math.abs(Math.sin(radians));
      const height = position.height;
      const width = position.width * cosine + height * sine;
      const rotatedHeight = height * cosine + position.width * sine;
      return {
        left: position.left - (width - position.width) / 2,
        top: position.top - (rotatedHeight - height) / 2,
        width,
        height: rotatedHeight,
      };
    });

    let overlapCount = 0;
    for (let firstIndex = 0; firstIndex < bounds.length; firstIndex++) {
      for (let secondIndex = firstIndex + 1; secondIndex < bounds.length; secondIndex++) {
        const first = bounds[firstIndex];
        const second = bounds[secondIndex];
        const overlapX = Math.max(0, Math.min(first.left + first.width, second.left + second.width) - Math.max(first.left, second.left));
        const overlapY = Math.max(0, Math.min(first.top + first.height, second.top + second.height) - Math.max(first.top, second.top));
        const overlapArea = overlapX * overlapY;
        if (overlapArea > 0) overlapCount++;
        expect(overlapArea / Math.min(first.width * first.height, second.width * second.height)).toBeLessThanOrEqual(0.11);
      }
    }
    expect(overlapCount).toBeGreaterThan(0);
  });

  it('uses larger cards on desktop while keeping a four-column layout', () => {
    const layout = makeScatterLayout(sampleSpecs, 1280, 9, null);
    const regularSample = sampleSpecs.find(sample => !sample.featured)!;
    const placement = layout.positions.get(regularSample.id)!;

    expect(layout.columns).toBe(4);
    expect(placement.width).toBeGreaterThanOrEqual(250);
  });

  it('uses five columns only on ultra-wide canvases', () => {
    expect(makeScatterLayout(sampleSpecs, 1499, 4, null).columns).toBe(4);
    expect(makeScatterLayout(sampleSpecs, 1500, 4, null).columns).toBe(5);
  });

  it('fills the first screen with several staggered rows', () => {
    const many = Array.from({ length: 16 }, (_, index) => ({ ...sampleSpecs[index % sampleSpecs.length], id: 'test-' + index }));
    const layout = makeScatterLayout(many, 1280, 13, null);
    const visibleFirstRows = [...layout.positions.values()].filter(position => position.top < 900);

    expect(visibleFirstRows.length).toBeGreaterThanOrEqual(8);
  });

  it('uses the same column count to define the first two visible row slots', () => {
    expect(getScatterColumns(390) * 2).toBe(4);
    expect(getScatterColumns(1280) * 2).toBe(8);
    expect(getScatterColumns(1800) * 2).toBe(10);
  });

  it('centers a focused artifact and removes its tilt', () => {
    const focusedSample = sampleSpecs[0];
    const layout = makeScatterLayout(sampleSpecs, 390, 5, focusedSample.id);
    const position = layout.positions.get(focusedSample.id);

    expect(position).toMatchObject({ focused: true, angle: 0 });
    expect(position?.left! + position!.width / 2).toBeCloseTo(layout.width / 2, 0);
    const height = position!.height;
    expect(position!.top + height / 2).toBeCloseTo((layout.height - 20) / 2, 0);
    expect(layout.positions.size).toBe(sampleSpecs.length);
  });
});
