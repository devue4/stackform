// SPDX-License-Identifier: MIT
(function (factory) {
  const sdk = factory();
  if (typeof module === "object" && module.exports) module.exports = sdk;
  else globalThis.StackformSS = sdk;
})(function () {
  "use strict";
  const DIR_END = 76;
  const MAX_FILE_BYTES = DIR_END + 8 + 8 * 4 + 8 + 64 * 1024 * 1024;
  const magic = 0x54465353, frms = 0x534d5246, texs = 0x53584554;
  const fail = (reason) => { throw new Error("SSFT: " + reason); };
  const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
  const byteView = (value) => value instanceof ArrayBuffer ? new Uint8Array(value)
    : value instanceof Uint8Array || value instanceof Uint8ClampedArray
      ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
      : fail("expected binary bytes");
  const positive = (value) => typeof value === "number" && Number.isFinite(Math.fround(value)) &&
    Math.fround(value) > 0;
  function geometry(width, height, spacing, pivot, ppu) {
    if (!integer(width, 1, 128) || !integer(height, 1, 128)) fail("invalid layer dimensions");
    if (!positive(spacing) || !positive(ppu) || !Array.isArray(pivot) || pivot.length !== 3 ||
        !Array.from(pivot).every(v => typeof v === "number" && Number.isFinite(Math.fround(v)))) fail("invalid transform");
    return width * height * 4;
  }
  function timeline(counts, fps, selected) {
    if (!integer(counts.length, 1, 8) || !integer(fps, 1, 24) ||
        !integer(selected, 0, counts.length - 1) || !counts.every(n => integer(n, 1, 128))) fail("invalid timeline");
    return counts.reduce((n, count) => n + count, 0);
  }
  function decode(input) {
    const bytes = byteView(input);
    if (bytes.length < DIR_END + 20 || bytes.length > MAX_FILE_BYTES) fail("invalid file size");
    const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = (at) => d.getUint16(at, true);
    const u32 = (at) => d.getUint32(at, true);
    const f32 = (at) => d.getFloat32(at, true);
    if (u32(0) !== magic || u16(4) !== 1 || u32(40) !== 2) fail("unsupported header");
    const flags = u16(6);
    const layerWidth = u32(8), layerHeight = u32(12), layerCount = u32(16);
    const layerSpacing = f32(20), pivot = [f32(24), f32(28), f32(32)], pixelsPerUnit = f32(36);
    const layerBytes = geometry(layerWidth, layerHeight, layerSpacing, pivot, pixelsPerUnit);
    if (!integer(layerCount, 1, 1024)) fail("invalid total layer count");
    const frmsSize = u32(52), texStart = u32(64), payload = layerCount * layerBytes;
    if (u32(44) !== frms || u32(48) !== DIR_END || !integer(frmsSize, 12, 40) ||
        u32(56) !== frmsSize || u32(60) !== texs || texStart !== DIR_END + frmsSize ||
        u32(68) !== payload + 8 || u32(72) !== payload || bytes.length !== texStart + 8 + payload) {
      fail("invalid section offsets or sizes");
    }
    const frameCount = u32(DIR_END);
    if (!integer(frameCount, 1, 8) || frmsSize !== 8 + 4 * frameCount ||
        flags !== (frameCount > 1 ? 1 : 0)) fail("invalid frame count or flags");
    const fps = u16(DIR_END + 4), selected = u16(DIR_END + 6);
    const frameCounts = Object.freeze(Array.from({length: frameCount}, (_, i) => u32(DIR_END + 8 + 4 * i)));
    if (timeline(frameCounts, fps, selected) !== layerCount) fail("layer count mismatch");
    if (u16(texStart) !== 1 || u16(texStart + 2) !== 0 || u32(texStart + 4) !== 0) {
      fail("unsupported texture metadata");
    }
    const texture = bytes.subarray(texStart + 8);
    const starts = [];
    frameCounts.reduce((n, count, i) => { starts[i] = n; return n + count; }, 0);
    function layer(frame, z) {
      if (!integer(frame, 0, frameCount - 1) || !integer(z, 0, frameCounts[frame] - 1)) return undefined;
      const at = (starts[frame] + z) * layerBytes;
      return texture.subarray(at, at + layerBytes);
    }
    function rgbaAt(frame, x, y, z) {
      if (!integer(x, 0, layerWidth - 1) || !integer(y, 0, layerHeight - 1)) return undefined;
      const at = (y * layerWidth + x) * 4;
      return layer(frame, z)?.subarray(at, at + 4);
    }
    return {layerWidth, layerHeight, layerCount, layerSpacing, pivot, pixelsPerUnit,
      frameCounts, fps, selected, textureEncoding: 1, compression: 0, texture, layer, rgbaAt};
  }
  function encode(asset) {
    const {layerWidth: w, layerHeight: h, layerSpacing: spacing, pivot, pixelsPerUnit: ppu,
      frames, fps, selected} = asset;
    const layerBytes = geometry(w, h, spacing, pivot, ppu);
    if (!Array.isArray(frames) || frames.length > 8 || !Array.from(frames).every(Array.isArray)) fail("invalid frames");
    const counts = frames.map(frame => frame.length);
    const count = timeline(counts, fps, selected);
    const layers = frames.flatMap(frame => frame.map(layer => {
      const bytes = byteView(layer);
      if (bytes.length !== layerBytes) fail("invalid layer byte size");
      return bytes;
    }));
    if (layers.length !== count) fail("missing layer");
    const tableSize = 8 + counts.length * 4, texStart = DIR_END + tableSize, payload = layerBytes * count;
    const bytes = new Uint8Array(texStart + 8 + payload);
    const d = new DataView(bytes.buffer);
    const u16 = (at, n) => d.setUint16(at, n, true);
    const u32 = (at, n) => d.setUint32(at, n, true);
    const f32 = (at, n) => d.setFloat32(at, n, true);
    u32(0, magic); u16(4, 1); u16(6, counts.length > 1 ? 1 : 0);
    u32(8, w); u32(12, h); u32(16, count); f32(20, spacing);
    pivot.forEach((n, i) => f32(24 + 4 * i, n)); f32(36, ppu);
    u32(40, 2);
    u32(44, frms); u32(48, DIR_END); u32(52, tableSize); u32(56, tableSize);
    u32(60, texs); u32(64, texStart); u32(68, payload + 8); u32(72, payload);
    u32(DIR_END, counts.length); u16(DIR_END + 4, fps); u16(DIR_END + 6, selected);
    counts.forEach((n, i) => u32(DIR_END + 8 + i * 4, n));
    u16(texStart, 1);
    layers.forEach((layer, i) => bytes.set(layer, texStart + 8 + i * layerBytes));
    return bytes;
  }
  return Object.freeze({MAX_FILE_BYTES, decode, encode});
});
