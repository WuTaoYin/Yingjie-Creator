import type { SampleSpec } from '../samples';

const cardDetailsHeight = 132;
const maxOverlapRatio = 0.11;
const collisionPadding = 7;
const candidateCount = 260;

interface TilePlacement {
  left: number;
  top: number;
  width: number;
  height: number;
  angle: number;
  focused: boolean;
  zIndex: number;
}

interface OccupiedRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface ScatterTile {
  sample: SampleSpec;
  index: number;
  tileWidth: number;
  tileHeight: number;
  angle: number;
  boundWidth: number;
  boundHeight: number;
}

function hash(value: string, salt: number): number {
  let result = 2166136261 ^ salt;
  for (const character of value) result = Math.imul(result ^ character.charCodeAt(0), 16777619);
  return (result >>> 0) / 4294967295;
}

export function getScatterColumns(rawWidth: number): number {
  const width = Math.max(rawWidth, 320);
  return width < 520 ? 2 : width < 900 ? 3 : width >= 1500 ? 5 : 4;
}

function overlapRatio(left: OccupiedRect, right: OccupiedRect): number {
  const overlapX = Math.max(0, Math.min(left.left + left.width, right.left + right.width) - Math.max(left.left, right.left));
  const overlapY = Math.max(0, Math.min(left.top + left.height, right.top + right.height) - Math.max(left.top, right.top));
  const smallerArea = Math.min(left.width * left.height, right.width * right.height);
  return smallerArea ? overlapX * overlapY / smallerArea : 0;
}

function expandRect<T extends OccupiedRect>(rect: T, padding: number): T {
  return {
    ...rect,
    left: rect.left - padding,
    top: rect.top - padding,
    width: rect.width + padding * 2,
    height: rect.height + padding * 2,
  } as T;
}

function edgeDistance(left: OccupiedRect, right: OccupiedRect): number {
  const gapX = Math.max(0, right.left - (left.left + left.width), left.left - (right.left + right.width));
  const gapY = Math.max(0, right.top - (left.top + left.height), left.top - (right.top + right.height));
  return Math.hypot(gapX, gapY);
}

export function makeScatterLayout(samples: readonly SampleSpec[], rawWidth: number, shuffle: number, focusedId: string | null) {
  const width = Math.max(rawWidth, 320);
  const columns = getScatterColumns(width);
  const columnWidth = (width - 14 * (columns - 1)) / columns;
  const tiles: ScatterTile[] = samples.map((sample, index) => {
    const featured = Boolean(sample.featured);
    const size = featured ? 0.99 : 0.94 + hash(sample.id, shuffle + 11) * 0.06;
    const tileWidth = Math.min(columnWidth * 0.98, Math.max(112, columnWidth * size)) * (sample.id === focusedId ? 1.08 : 1);
    const tileHeight = tileWidth * sample.height / sample.width + cardDetailsHeight;
    const angle = sample.id === focusedId ? 0 : (hash(sample.id, shuffle + 37) - 0.5) * 5;
    const radians = Math.abs(angle) * Math.PI / 180;
    const boundWidth = tileWidth * Math.cos(radians) + tileHeight * Math.sin(radians);
    const boundHeight = tileHeight * Math.cos(radians) + tileWidth * Math.sin(radians);
    return { sample, index, tileWidth, tileHeight, angle, boundWidth, boundHeight };
  });

  if (!tiles.length) return { width, height: 480, columns, positions: new Map<string, TilePlacement>() };

  if (!focusedId) {
    const positions = new Map<string, TilePlacement>();
    const columnBottoms = Array.from({ length: columns }, () => 10);
    const columnLastHeights = Array.from({ length: columns }, () => 0);
    let bottom = 0;

    tiles.forEach((tile, index) => {
      const shortestBottom = Math.min(...columnBottoms);
      const candidates = columnBottoms
        .map((value, column) => ({ column, value }))
        .filter(item => item.value <= shortestBottom + 36)
        .sort((left, right) => index < 3
          ? left.column - right.column
          : hash(`${tile.sample.id}-${left.column}`, shuffle + 81) - hash(`${tile.sample.id}-${right.column}`, shuffle + 81));
      const column = candidates[0]?.column ?? columnBottoms.indexOf(shortestBottom);
      const maxLeft = Math.max(10, width - tile.boundWidth - 10);
      const centeredLeft = column * columnWidth + (columnWidth - tile.boundWidth) / 2;
      const jitterX = (hash(tile.sample.id, shuffle + 91) - 0.5) * Math.min(12, columnWidth * 0.04);
      const previousHeight = columnLastHeights[column];
      const overlap = previousHeight ? Math.min(previousHeight, tile.boundHeight) * 0.06 : 0;
      const jitterY = previousHeight ? (hash(tile.sample.id, shuffle + 101) - 0.5) * 4 : 0;
      const left = Math.max(10, Math.min(maxLeft, centeredLeft + jitterX));
      const top = Math.max(10, columnBottoms[column] - overlap + jitterY);

      positions.set(tile.sample.id, {
        left: left + (tile.boundWidth - tile.tileWidth) / 2,
        top: top + (tile.boundHeight - tile.tileHeight) / 2,
        width: tile.tileWidth,
        height: tile.tileHeight,
        angle: tile.angle,
        focused: false,
        zIndex: tiles.length - index,
      });
      columnBottoms[column] = top + tile.boundHeight;
      columnLastHeights[column] = tile.boundHeight;
      bottom = Math.max(bottom, columnBottoms[column]);
    });

    return { width, height: Math.max(480, Math.ceil(bottom + 20)), columns, positions };
  }

  const surface = tiles.reduce((sum, tile) => sum + tile.boundWidth * tile.boundHeight, 0);
  const tallest = Math.max(...tiles.map(tile => tile.boundHeight));
  let height = Math.max(480, Math.ceil(surface / width * 0.94 + tallest));
  let positions = new Map<string, TilePlacement>();
  let lastOccupied: OccupiedRect[] = [];

  for (let growth = 0; growth < 14; growth++) {
    const occupied: OccupiedRect[] = [];
    const placed = new Map<string, TilePlacement>();
    const focused = tiles.find(tile => tile.sample.id === focusedId);
    const anchor = focused ?? [...tiles].sort((a, b) => b.boundWidth * b.boundHeight - a.boundWidth * a.boundHeight)[0];

    if (anchor) {
      const left = (width - anchor.boundWidth) / 2;
      const top = focused ? (height - anchor.boundHeight) / 2 : 10;
      occupied.push({ left, top, width: anchor.boundWidth, height: anchor.boundHeight });
      placed.set(anchor.sample.id, {
        left: left + (anchor.boundWidth - anchor.tileWidth) / 2,
        top: top + (anchor.boundHeight - anchor.tileHeight) / 2,
        width: anchor.tileWidth,
        height: anchor.tileHeight,
        angle: anchor.angle,
        focused: Boolean(focused),
        zIndex: focused ? 100 : 1 + anchor.index,
      });
    }

    const remaining = tiles
      .filter(tile => tile.sample.id !== anchor?.sample.id)
      .sort((left, right) => right.boundWidth * right.boundHeight - left.boundWidth * left.boundHeight);

    for (const tile of remaining) {
      const xRange = Math.max(0, width - tile.boundWidth - 20);
      const yRange = Math.max(0, height - tile.boundHeight - 20);
      let best: { left: number; top: number } | undefined;
      let bestScore = Number.POSITIVE_INFINITY;

      for (let attempt = 0; attempt < candidateCount; attempt++) {
        const seed = `${tile.sample.id}-${shuffle}-${growth}-${attempt}`;
        const candidate = {
          left: 10 + hash(seed, tile.index + 3) * xRange,
          top: 10 + hash(seed, tile.index + 23) * yRange,
          width: tile.boundWidth,
          height: tile.boundHeight,
        };
        const paddedCandidate = expandRect(candidate, collisionPadding);
        let valid = true;
        let closest = Number.POSITIVE_INFINITY;
        let overlap = 0;
        for (const other of occupied) {
          const paddedOther = expandRect(other, collisionPadding);
          const ratio = overlapRatio(paddedCandidate, paddedOther);
          if (ratio > maxOverlapRatio) valid = false;
          overlap += ratio;
          closest = Math.min(closest, edgeDistance(paddedCandidate, paddedOther));
        }
        if (!valid) continue;

        const score = closest * 0.35 + candidate.top * 0.48 - overlap * 64 + hash(`${seed}-jitter`, tile.index + 71) * 24;
        if (score < bestScore) {
          best = candidate;
          bestScore = score;
        }
      }

      if (!best) break;
      occupied.push({ ...best, width: tile.boundWidth, height: tile.boundHeight });
      placed.set(tile.sample.id, {
        left: best.left + (tile.boundWidth - tile.tileWidth) / 2,
        top: best.top + (tile.boundHeight - tile.tileHeight) / 2,
        width: tile.tileWidth,
        height: tile.tileHeight,
        angle: tile.angle,
        focused: false,
        zIndex: 1 + tile.index,
      });
    }

    positions = placed;
    lastOccupied = occupied;
    if (positions.size === tiles.length) break;
    height = Math.ceil(height * 1.18);
  }

  if (positions.size !== tiles.length) {
    let top = Math.max(0, ...lastOccupied.map(rect => rect.top + rect.height)) + 18;
    for (const tile of tiles.filter(item => !positions.has(item.sample.id))) {
      const left = (width - tile.boundWidth) / 2;
      positions.set(tile.sample.id, {
        left: left + (tile.boundWidth - tile.tileWidth) / 2,
        top: top + (tile.boundHeight - tile.tileHeight) / 2,
        width: tile.tileWidth,
        height: tile.tileHeight,
        angle: tile.angle,
        focused: false,
        zIndex: 1 + tile.index,
      });
      top += tile.boundHeight + 18;
    }
    height = Math.max(height, top + 10);
  }

  return { width, height: height + 20, columns, positions };
}
