// SPDX-License-Identifier: MIT
const {test} = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {execFileSync, spawnSync} = require("node:child_process");
const ss = require("../sdk/ss.js");

function fixture(animated = true) {
  let b = 0;
  return {layerWidth: 7, layerHeight: 5, layerSpacing: 1.5, pivot: [3.5, -2, 0.75],
    pixelsPerUnit: 24, fps: 12, selected: animated ? 1 : 0,
    frames: (animated ? [2, 3, 1] : [2]).map(n => Array.from({length: n}, () =>
      Uint8Array.from({length: 7 * 5 * 4}, () => (b++ * 53 + 97) & 255)))};
}

function reencode(asset) {
  return ss.encode({...asset, frames: asset.frameCounts.map((n, i) =>
    Array.from({length: n}, (_, z) => asset.layer(i, z)))});
}

function corruptions(bytes) {
  const mutate = (change) => { const bad = bytes.slice(); change(new DataView(bad.buffer)); return bad; };
  return [
    bytes.subarray(0, bytes.length - 1), Uint8Array.from([...bytes, 0]),
    mutate(d => d.setUint16(4, 2, true)), mutate(d => d.setUint16(6, 2, true)),
    mutate(d => d.setUint32(8, 0xffffffff, true)), mutate(d => d.setUint32(16, 0, true)),
    mutate(d => d.setFloat32(20, Infinity, true)), mutate(d => d.setFloat32(24, NaN, true)),
    mutate(d => d.setFloat32(36, 0, true)), mutate(d => d.setUint32(48, 48, true)),
    mutate(d => d.setUint32(64, 76, true)), mutate(d => d.setUint32(72, 0xffffffff, true)),
    mutate(d => d.setUint16(82, 3, true)), mutate(d => d.setUint32(84, 128, true)),
    mutate(d => d.setUint16(d.getUint32(64, true) + 2, 1, true)),
  ];
}

test("JS header, transforms, poses and raw RGBA round-trip", () => {
  const input = fixture(), bytes = ss.encode(input);
  const view = new DataView(bytes.buffer);
  assert.equal(Buffer.from(bytes.subarray(0, 4)).toString(), "SSFT");
  assert.equal(view.getUint32(8, true), 7);
  assert.equal(view.getUint32(16, true), 6);
  const padded = Buffer.concat([Buffer.alloc(7), Buffer.from(bytes), Buffer.alloc(9)]);
  const got = ss.decode(padded.subarray(7, -9));
  for (const key of ["layerWidth", "layerHeight", "layerSpacing", "pivot", "pixelsPerUnit", "fps", "selected"])
    assert.deepEqual(got[key], input[key]);
  assert.deepEqual(got.frameCounts, [2, 3, 1]);
  for (let i = 0; i < input.frames.length; i++)
    for (let z = 0; z < input.frames[i].length; z++)
      assert.deepEqual(got.layer(i, z), input.frames[i][z]);
  assert.deepEqual(got.rgbaAt(1, 1, 0, 1), input.frames[1][1].subarray(4, 8));
  assert.equal(got.rgbaAt(2, 0, 0, 1), undefined);
  assert.deepEqual(reencode(got), bytes);
  assert.throws(() => ss.encode({...input, frames: [new Array(1)], selected: 0}), /SSFT/);
  assert.throws(() => ss.encode({...input, pivot: new Array(3)}), /SSFT/);
});

test("JS rejects malformed headers and sections", () => {
  for (const bad of corruptions(ss.encode(fixture()))) assert.throws(() => ss.decode(bad), /SSFT/);
});

const renderCheckPath = path.join(__dirname, "../examples/ss-render-check.ss");

test("JS render check preserves pose depth, transform and RGBA markers", () => {
  const bytes = fs.readFileSync(renderCheckPath);
  const a = ss.decode(bytes);
  assert.equal(bytes.length, 148);
  assert.deepEqual([a.layerWidth, a.layerHeight, a.selected, a.fps], [2, 2, 1, 4]);
  assert.deepEqual(a.frameCounts, [1, 2]);
  assert.deepEqual([a.layerSpacing, a.pixelsPerUnit, a.pivot], [1.5, 2, [0.5, 0.5, 1]]);
  assert.deepEqual(Array.from(a.rgbaAt(0, 0, 0, 0)), [255, 0, 0, 255]);
  assert.deepEqual(Array.from(a.rgbaAt(1, 0, 0, 0)), [0, 255, 0, 255]);
  assert.deepEqual(Array.from(a.rgbaAt(1, 0, 0, 1)), [7, 8, 9, 0]);
  assert.deepEqual(Array.from(a.rgbaAt(1, 1, 0, 1)), [0, 0, 255, 128]);
  assert.equal(a.rgbaAt(0, 0, 0, 1), undefined);
  assert.deepEqual(Buffer.from(reencode(a)), bytes);
});

test("JS and Rust agree on wire data and reject malformed input", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "stackform-ss-"));
  try {
    const manifest = path.join(__dirname, "../sdk/rust/Cargo.toml");
    execFileSync("cargo", ["build", "--offline", "--locked", "--manifest-path", manifest,
      "--target-dir", temp, "--example", "ss-bridge"], {stdio: "inherit"});
    const exe = path.join(temp, "debug/examples", process.platform === "win32" ? "ss-bridge.exe" : "ss-bridge");
    const input = path.join(temp, "asset.ss"), output = path.join(temp, "out.ss");
    for (const animated of [false, true]) {
      const bytes = ss.encode(fixture(animated));
      fs.writeFileSync(input, bytes);
      execFileSync(exe, ["rewrite", input, output]);
      assert.deepEqual(fs.readFileSync(output), Buffer.from(bytes));
    }
    const beaconPath = path.join(__dirname, "../examples/signal-beacon.ss");
    const beaconBytes = fs.readFileSync(beaconPath);
    const beacon = ss.decode(beaconBytes);
    assert.deepEqual([beacon.layerWidth, beacon.layerHeight, beacon.fps], [24, 24, 6]);
    assert.deepEqual(beacon.frameCounts, Array(6).fill(20));
    execFileSync(exe, ["rewrite", beaconPath, output]);
    assert.deepEqual(fs.readFileSync(output), beaconBytes);
    execFileSync(exe, ["rewrite", renderCheckPath, output]);
    assert.deepEqual(fs.readFileSync(output), fs.readFileSync(renderCheckPath));
    execFileSync(exe, ["fixture", input]);
    const bytes = fs.readFileSync(input), asset = ss.decode(bytes);
    assert.deepEqual([asset.layerWidth, asset.layerHeight, asset.fps, asset.selected], [3, 2, 11, 1]);
    assert.deepEqual(asset.frameCounts, [2, 1, 3]);
    assert.deepEqual(asset.pivot, [1.5, -0.25, 2]);
    assert.equal(asset.layerSpacing, 1.25);
    assert.equal(asset.pixelsPerUnit, 16);
    const expected = Uint8Array.from({length: 3 * 2 * 6 * 4}, (_, i) => (i * 73 + 11) & 255);
    expected.set([31,62,93,0,17,34,51,128,255,0,88,255]);
    assert.deepEqual(Uint8Array.from(asset.texture), expected);
    assert.deepEqual(Buffer.from(reencode(asset)), bytes);
    for (const bad of corruptions(ss.encode(fixture()))) {
      fs.writeFileSync(input, bad);
      const result = spawnSync(exe, ["rewrite", input, output]);
      assert.equal(result.error, undefined);
      assert.ok(result.status > 0);
    }
  } finally {
    fs.rmSync(temp, {recursive: true, force: true});
  }
});

test("SS inspector reports sample metadata and fails cleanly on malformed input", () => {
  const cli = path.join(__dirname, "../examples/inspect-ss.cjs");
  const sample = path.join(__dirname, "../examples/signal-beacon.ss");
  const result = spawnSync(process.execPath, [cli, sample], {encoding: "utf8"});
  assert.equal(result.status, 0, result.stderr);
  const metadata = JSON.parse(result.stdout);
  assert.deepEqual([metadata.format, metadata.version, metadata.layerWidth, metadata.layerHeight],
    ["SSFT", 1, 24, 24]);
  assert.deepEqual(metadata.frameCounts, [20, 20, 20, 20, 20, 20]);
  assert.deepEqual([metadata.layerCount, metadata.fps, metadata.textureEncoding, metadata.compression],
    [120, 6, 1, 0]);
  assert.ok(!Object.hasOwn(metadata, "texture"));
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "inspect-ss-"));
  try {
    const invalid = path.join(temp, "invalid.ss");
    const bytes = ss.encode(fixture());
    fs.writeFileSync(invalid, bytes.subarray(0, bytes.length - 1));
    const refused = spawnSync(process.execPath, [cli, invalid], {encoding: "utf8"});
    assert.equal(refused.status, 1);
    assert.equal(refused.stdout, "");
    assert.match(refused.stderr, /Could not inspect SS asset: SSFT:/);
    fs.truncateSync(invalid, ss.MAX_FILE_BYTES + 1);
    const oversized = spawnSync(process.execPath, [cli, invalid], {encoding: "utf8"});
    assert.equal(oversized.status, 1);
    assert.match(oversized.stderr, /supported size/);
  } finally {
    fs.rmSync(temp, {recursive: true, force: true});
  }
});
