/*
Purpose: Minimal browser Buffer shim for reused neat-sqlite modules (CellSearch, CsvImport).
*/
const encoder = new TextEncoder();

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^a-fA-F0-9]/g, '');
  const out = new Uint8Array(clean.length >>> 1);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export const Buffer = {
  byteLength(input: string | Uint8Array | ArrayBufferView): number {
    if (typeof input === 'string') return encoder.encode(input).byteLength;
    return input.byteLength;
  },
  from(input: string | ArrayBuffer | Uint8Array, encoding?: string): Uint8Array {
    if (typeof input === 'string') {
      if (encoding === 'hex') return hexToBytes(input);
      return encoder.encode(input);
    }
    if (input instanceof Uint8Array) return input;
    return new Uint8Array(input);
  },
  isBuffer(value: unknown): value is Uint8Array {
    return value instanceof Uint8Array;
  }
};
