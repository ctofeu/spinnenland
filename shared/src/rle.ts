/**
 * Run-length encoding for chunk voxel arrays.
 * Each tuple is [paletteIndex, runLength].
 */
export function encodeChunkRLE(blocks: Uint8Array): [number, number][] {
  if (blocks.length === 0) return [];
  const runs: [number, number][] = [];
  let current = blocks[0];
  let count = 1;
  for (let i = 1; i < blocks.length; i++) {
    const val = blocks[i];
    if (val === current) {
      count++;
    } else {
      runs.push([current, count]);
      current = val;
      count = 1;
    }
  }
  runs.push([current, count]);
  return runs;
}

export function decodeChunkRLE(
  rle: [number, number][],
  expectedLength: number,
  paletteLength?: number
): Uint8Array {
  const out = new Uint8Array(expectedLength);
  let cursor = 0;
  for (let i = 0; i < rle.length; i++) {
    const entry = rle[i];
    if (!Array.isArray(entry) || entry.length !== 2) {
      throw new Error(`Invalid RLE entry at index ${i}`);
    }
    const [val, count] = entry;
    if (!Number.isInteger(val) || val < 0 || !Number.isInteger(count) || count <= 0) {
      throw new Error(`Invalid RLE tuple [${val}, ${count}] at index ${i}`);
    }
    if (paletteLength !== undefined && val >= paletteLength) {
      throw new Error(`RLE palette index ${val} out of range (palette length ${paletteLength})`);
    }
    if (cursor + count > expectedLength) {
      throw new Error(`RLE decoded length exceeds expected ${expectedLength}`);
    }
    out.fill(val, cursor, cursor + count);
    cursor += count;
  }
  if (cursor !== expectedLength) {
    throw new Error(`RLE decoded length ${cursor} does not match expected ${expectedLength}`);
  }
  return out;
}
