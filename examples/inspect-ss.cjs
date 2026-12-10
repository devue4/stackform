// SPDX-License-Identifier: MIT
const fs = require("node:fs");
const {MAX_FILE_BYTES, decode} = require("../sdk/ss.js");

function readAsset(path) {
  const fd = fs.openSync(path, fs.constants.O_RDONLY | fs.constants.O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) {
      throw new Error("Expected a regular SS file of a supported size.");
    }
    const bytes = Buffer.allocUnsafe(stat.size);
    let loaded = 0;
    while (loaded < bytes.length) {
      const count = fs.readSync(fd, bytes, loaded, bytes.length - loaded, null);
      if (count === 0) throw new Error("The file changed while it was being read.");
      loaded += count;
    }
    if (fs.readSync(fd, Buffer.alloc(1), 0, 1, null) !== 0) {
      throw new Error("The file changed while it was being read.");
    }
    return decode(bytes);
  } finally {
    fs.closeSync(fd);
  }
}

const args = process.argv.slice(2);
const usage = "Usage: node examples/inspect-ss.cjs path/to/asset.ss";
if (args.length !== 1 || args[0] === "--help" || args[0] === "-h") {
  if (args.length === 1) console.log(usage);
  else {
    console.error(usage);
    process.exitCode = 1;
  }
} else {
  try {
    const {layerWidth, layerHeight, layerCount, layerSpacing, pivot, pixelsPerUnit,
      frameCounts, fps, selected, textureEncoding, compression} = readAsset(args[0]);
    console.log(JSON.stringify({
      format: "SSFT", version: 1, layerWidth, layerHeight, layerCount, layerSpacing, pivot,
      pixelsPerUnit, frameCounts, fps, selected, textureEncoding, compression,
    }, null, 2));
  } catch (error) {
    console.error("Could not inspect SS asset: " + error.message);
    process.exitCode = 1;
  }
}
