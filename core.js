/* Stackform shared core: color math, voxel volumes, sample objects. */
(function (global) {
  "use strict";

  const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
  const lerp = (a, b, t) => a + (b - a) * t;
  const pad2 = (n) => String(n).padStart(2, "0");

  const HEX_RE = /^#?([0-9a-f]{6})$/i;
  const colorCache = new Map();

  function normalizeHex(value) {
    const raw = String(value || "").trim();
    const match = raw.match(HEX_RE);
    if (!match) return null;
    return "#" + match[1].toUpperCase();
  }

  function parseColor(value) {
    const key = typeof value === "string" ? value : String(value);
    if (colorCache.has(key)) return colorCache.get(key);
    const normalized = normalizeHex(key);
    if (!normalized) return [0, 0, 0, 255];
    const n = parseInt(normalized.slice(1), 16);
    const rgba = [(n >> 16) & 255, (n >> 8) & 255, n & 255, 255];
    colorCache.set(key, rgba);
    return rgba;
  }

  function rgbToHex(r, g, b) {
    const to = (n) => clamp(Math.round(n), 0, 255).toString(16).padStart(2, "0");
    return ("#" + to(r) + to(g) + to(b)).toUpperCase();
  }

  function rgbaToHex(r, g, b) {
    return rgbToHex(r, g, b);
  }

  function mixHex(a, b, t) {
    const ca = parseColor(a);
    const cb = parseColor(b);
    const k = clamp(t, 0, 1);
    return rgbToHex(
      lerp(ca[0], cb[0], k),
      lerp(ca[1], cb[1], k),
      lerp(ca[2], cb[2], k)
    );
  }

  // Hue-shifted pixel-art ramp: highlights lean warm, shadows lean cool.
  function shadeColor(value, amount) {
    const c = parseColor(value);
    const target = amount >= 0 ? [255, 246, 222] : [14, 20, 29];
    const t = Math.abs(clamp(amount, -1, 1)) * 0.52;
    return rgbaToHex(
      lerp(c[0], target[0], t),
      lerp(c[1], target[1], t),
      lerp(c[2], target[2], t)
    );
  }

  function rgbShade(r, g, b, amount) {
    const target = amount >= 0 ? [255, 246, 222] : [14, 20, 29];
    const t = Math.abs(clamp(amount, -1, 1)) * 0.52;
    return [
      clamp(Math.round(lerp(r, target[0], t)), 0, 255),
      clamp(Math.round(lerp(g, target[1], t)), 0, 255),
      clamp(Math.round(lerp(b, target[2], t)), 0, 255),
    ];
  }

  function hexToRgbArray(value) {
    return parseColor(value).slice(0, 3);
  }

  function hexToHsv(value) {
    const [r8, g8, b8] = parseColor(value);
    const r = r8 / 255;
    const g = g8 / 255;
    const b = b8 / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const d = max - min;
    let h = 0;
    if (d !== 0) {
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
      if (h < 0) h += 360;
    }
    return { h, s: max === 0 ? 0 : d / max, v: max };
  }

  function hsvToRgb(h, s, v) {
    const hh = ((h % 360) + 360) % 360;
    const c = v * s;
    const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
    const m = v - c;
    let r = 0;
    let g = 0;
    let b = 0;
    if (hh < 60) [r, g, b] = [c, x, 0];
    else if (hh < 120) [r, g, b] = [x, c, 0];
    else if (hh < 180) [r, g, b] = [0, c, x];
    else if (hh < 240) [r, g, b] = [0, x, c];
    else if (hh < 300) [r, g, b] = [x, 0, c];
    else [r, g, b] = [c, 0, x];
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
  }

  function hsvToHex(h, s, v) {
    const [r, g, b] = hsvToRgb(h, s, v);
    return rgbToHex(r, g, b);
  }

  function luminance(value) {
    const [r, g, b] = parseColor(value);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  }

  function contrastInk(background) {
    return luminance(background) > 0.62 ? "#10140b" : "#F4F1E8";
  }

  function hash(x, y, z = 0, seed = 0) {
    const n = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 13.13) * 43758.5453;
    return n - Math.floor(n);
  }

  function angleDiff(a, b) {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }

  function slugify(value) {
    return String(value || "stack")
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "stack";
  }

  function totalSlicesMemory(layers) {
    return layers.reduce((sum, layer) => sum + layer.byteLength, 0);
  }

  class VoxelVolume {
    constructor(width, height, slices) {
      this.width = width;
      this.height = height;
      this.slices = slices;
      this.data = new Uint8ClampedArray(width * height * slices * 4);
    }

    index(x, y, z) {
      return (((z * this.height + y) * this.width + x) * 4);
    }

    inside(x, y, z) {
      return x >= 0 && y >= 0 && z >= 0 && x < this.width && y < this.height && z < this.slices;
    }

    solid(x, y, z) {
      if (!this.inside(x, y, z)) return false;
      return this.data[this.index(x, y, z) + 3] > 0;
    }

    set(x, y, z, color, alpha = 255) {
      if (!this.inside(x, y, z)) return false;
      const normalized = normalizeHex(color);
      if (!normalized) return false;
      const [r, g, b] = parseColor(normalized);
      const i = this.index(x, y, z);
      this.data[i] = r;
      this.data[i + 1] = g;
      this.data[i + 2] = b;
      this.data[i + 3] = clamp(alpha, 0, 255);
      return true;
    }

    remove(x, y, z) {
      if (!this.inside(x, y, z)) return;
      this.data[this.index(x, y, z) + 3] = 0;
    }

    getColor(x, y, z) {
      if (!this.inside(x, y, z)) return null;
      const i = this.index(x, y, z);
      if (this.data[i + 3] === 0) return null;
      return rgbaToHex(this.data[i], this.data[i + 1], this.data[i + 2]);
    }

    // Fill an ellipse on one z plane. colorFn may return a hex or null to skip.
    ellipse(z, cx, cy, rx, ry, colorFn) {
      const x0 = Math.max(0, Math.floor(cx - rx));
      const x1 = Math.min(this.width - 1, Math.ceil(cx + rx));
      const y0 = Math.max(0, Math.floor(cy - ry));
      const y1 = Math.min(this.height - 1, Math.ceil(cy + ry));
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const dx = (x + 0.5 - cx) / rx;
          const dy = (y + 0.5 - cy) / ry;
          const d2 = dx * dx + dy * dy;
          if (d2 > 1) continue;
          const d = Math.sqrt(d2);
          const theta = Math.atan2(dy, dx);
          const color = typeof colorFn === "function" ? colorFn(x, y, d, theta, z) : colorFn;
          if (color) this.set(x, y, z, color);
        }
      }
    }

    box(x0, y0, z0, x1, y1, z1, color) {
      for (let z = z0; z <= z1; z++) {
        for (let y = y0; y <= y1; y++) {
          for (let x = x0; x <= x1; x++) {
            this.set(x, y, z, color);
          }
        }
      }
    }

    // Directional shading from exposed faces. Gives volumes instant 3-tone form.
    shade(options = {}) {
      const light = {
        x: options.x ?? -0.55,
        y: options.y ?? -0.62,
        z: options.z ?? 0.82,
      };
      const lightLen = Math.hypot(light.x, light.y, light.z) || 1;
      light.x /= lightLen;
      light.y /= lightLen;
      light.z /= lightLen;
      const strength = options.strength ?? 0.4;
      const w = this.width;
      const h = this.height;
      const n = this.slices;
      const data = this.data;

      for (let z = 0; z < n; z++) {
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const i = this.index(x, y, z);
            if (data[i + 3] === 0) continue;
            let nx = 0;
            let ny = 0;
            let nz = 0;
            if (!this.solid(x - 1, y, z)) nx -= 1;
            if (!this.solid(x + 1, y, z)) nx += 1;
            if (!this.solid(x, y - 1, z)) ny -= 1;
            if (!this.solid(x, y + 1, z)) ny += 1;
            if (!this.solid(x, y, z - 1)) nz -= 1;
            if (!this.solid(x, y, z + 1)) nz += 1;
            if (nx === 0 && ny === 0 && nz === 0) continue;
            const len = Math.hypot(nx, ny, nz) || 1;
            const ndl = (nx / len) * light.x + (ny / len) * light.y + (nz / len) * light.z;
            let amount = ndl * strength;
            if (nz > 0) amount += 0.055;
            if (nz < 0) amount -= 0.06;
            if (Math.abs(amount) < 0.012) continue;
            const [r, g, b] = rgbShade(data[i], data[i + 1], data[i + 2], amount);
            data[i] = r;
            data[i + 1] = g;
            data[i + 2] = b;
          }
        }
      }
      return this;
    }

    layerIsEmpty(z) {
      const start = z * this.width * this.height * 4;
      const end = start + this.width * this.height * 4;
      for (let i = start + 3; i < end; i += 4) {
        if (this.data[i] > 0) return false;
      }
      return true;
    }

    toLayers(options = {}) {
      const trim = options.trim !== false;
      let start = 0;
      let end = this.slices - 1;
      if (trim) {
        while (start < end && this.layerIsEmpty(start)) start++;
        while (end > start && this.layerIsEmpty(end)) end--;
      }
      const layers = [];
      const planeBytes = this.width * this.height * 4;
      for (let z = start; z <= end; z++) {
        const offset = z * planeBytes;
        layers.push(new Uint8ClampedArray(this.data.subarray(offset, offset + planeBytes)));
      }
      return layers;
    }

    toProject(name) {
      return {
        name,
        width: this.width,
        height: this.height,
        layers: this.toLayers({ trim: true }),
      };
    }
  }

  /* =========================================================
     Sample object: Lumen Cap
     ========================================================= */

  function buildMushroom() {
    const W = 32;
    const H = 32;
    const N = 32;
    const v = new VoxelVolume(W, H, N);
    const cx = 16;
    const cy = 16;

    const C = {
      mossDeep: "#274733",
      moss: "#436d3d",
      mossMid: "#5c8945",
      mossLight: "#88a852",
      mossHot: "#b3c96a",
      stemShade: "#a5845c",
      stem: "#d8bb8b",
      stemLight: "#efd9ab",
      gill: "#b76f4c",
      gillDark: "#78412f",
      gillLight: "#dc9b66",
      capDeep: "#8e352f",
      capShade: "#b64436",
      cap: "#df5a42",
      capLight: "#f17b57",
      capHot: "#ff9a68",
      spot: "#f7e5bd",
      spotShade: "#d3b585",
      frame: "#674430",
      door: "#33241f",
      doorLight: "#5f3f2e",
      amber: "#ffcb61",
      amberHot: "#fff0a4",
      stone: "#70766f",
      stoneLight: "#a5a497",
    };

    // Moss island, with a ragged silhouette and a gently raised centre.
    for (let z = 0; z <= 1; z++) {
      const baseR = z === 0 ? 10.9 : 7.1;
      v.ellipse(z, cx, cy, baseR + 1.3, baseR * 0.93 + 0.4, (x, y, d, theta) => {
        const edge =
          baseR +
          Math.sin(theta * 3.1 + 0.8) * 1.15 +
          Math.sin(theta * 7.3 - 1.6) * 0.48 +
          Math.cos(theta * 11.7) * 0.2;
        const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        const edgeY = edge * 0.94;
        if (dist > edgeY) return null;
        const n = hash(x, y, z, 12);
        let color = n < 0.2 ? C.mossDeep : n < 0.58 ? C.moss : n < 0.86 ? C.mossMid : C.mossLight;
        if (dist > edgeY - 1.5) color = n > 0.62 ? C.mossMid : C.mossDeep;
        if (z === 1 && dist < 3.2) color = C.mossMid;
        return color;
      });
    }

    // Pebble clusters and tiny ground tufts.
    const pebbles = [
      [8, 21, 2, C.stone, C.stoneLight],
      [24, 8, 2, C.stone, C.stone],
      [22, 23, 1, C.stoneLight, C.stone],
      [10, 9, 1, C.stone, C.stoneLight],
    ];
    for (const [px, py, r, a, b] of pebbles) {
      for (let y = py - r; y <= py + r; y++) {
        for (let x = px - r; x <= px + r; x++) {
          if (hash(x, y, 4, 92) < 0.3) continue;
          if (Math.hypot(x - px, y - py) > r + 0.35) continue;
          v.set(x, y, 1, hash(x, y, 8, 2) > 0.55 ? b : a);
        }
      }
    }

    // Stem. Tall enough that the cap reads as a canopy, not a ball.
    for (let z = 2; z <= 18; z++) {
      const t = (z - 2) / 16;
      let r = 3.9 + 1.1 * Math.pow(1 - t, 1.7);
      if (z === 2) r = 5.7;
      if (z === 3) r = 5.0;
      v.ellipse(z, cx, cy, r, r * 0.91, (x, y, d, theta) => {
        const bucket = Math.floor(((theta + Math.PI) / (Math.PI * 2)) * 12) % 12;
        let color = C.stem;
        if (d > 0.82) color = C.stemShade;
        if (bucket === 2 || bucket === 9) color = C.stemShade;
        if (bucket === 5 && d < 0.8) color = C.stemLight;
        if (z === 2 && d < 0.55) color = C.mossMid;
        return color;
      });
    }

    // A little mossy foot around the stem.
    for (let z = 2; z <= 3; z++) {
      const r = z === 2 ? 6.2 : 5.5;
      v.ellipse(z, cx, cy, r, r * 0.82, (x, y, d, theta) => {
        const patch = Math.sin(theta * 4.4 + z) * 0.5 + hash(x, y, z, 5) * 0.5;
        if (patch < 0.37) return null;
        return patch > 0.7 ? C.mossMid : C.moss;
      });
    }

    // A ragged little collar at the waist.
    for (let z = 10; z <= 11; z++) {
      const r = z === 10 ? 5.2 : 4.8;
      v.ellipse(z, cx, cy, r, r * 0.9, (x, y, d, theta) => {
        if (d < 0.58) return null;
        if (Math.sin(theta * 5.5 + 0.7) < -0.5) return null;
        return z === 11 ? C.stemLight : C.stemShade;
      });
    }

    const capRadius = (z) => {
      if (z === 19) return 9.4;
      if (z === 20) return 13.4;
      const t = clamp((z - 21) / 10.5, 0, 1);
      return Math.max(1.6, 15.25 * Math.sqrt(Math.max(0, 1 - t * t)));
    };

    // Underside, rim, and a flatter dome.
    for (let z = 19; z <= 31; z++) {
      const r = capRadius(z);
      const ry = r * 0.96;
      v.ellipse(z, cx, cy, r, ry, (x, y, d, theta) => {
        if (z === 19) {
          const gill = Math.floor(((theta + Math.PI) / (Math.PI * 2)) * 22) % 2;
          let color = gill ? C.gill : C.gillDark;
          if (d > 0.78) color = C.gillLight;
          return color;
        }
        if (z === 20) return C.capDeep;
        let color = C.cap;
        if (d > 0.8) color = C.capShade;
        if (z === 21) color = C.capLight;
        if (z >= 29) color = C.capLight;
        if (z >= 30) color = z === 31 ? C.capHot : C.capLight;
        return color;
      });
    }

    v.shade({ x: -0.62, y: -0.5, z: 0.86 }, 0.4);

    // Cream cap spots along the dome flank. Each spot wraps around the surface
    // for several slices so it survives every orbit angle.
    const flankSpots = [
      { a: -2.45, z0: 21, z1: 27, w: 0.21 },
      { a: -1.13, z0: 20, z1: 24, w: 0.17 },
      { a: 0.48, z0: 22, z1: 29, w: 0.22 },
      { a: 1.72, z0: 20, z1: 23, w: 0.145 },
      { a: 2.82, z0: 23, z1: 30, w: 0.19 },
      { a: -1.78, z0: 26, z1: 30, w: 0.115 },
      { a: 3.55, z0: 20, z1: 22, w: 0.1 },
    ];

    for (const spot of flankSpots) {
      for (let z = spot.z0; z <= Math.min(31, spot.z1); z++) {
        const r = capRadius(z);
        const edge = z >= spot.z1 - 1 ? C.spotShade : C.spot;
        for (let y = 5; y < 27; y++) {
          for (let x = 5; x < 27; x++) {
            if (!v.solid(x, y, z)) continue;
            const dx = x + 0.5 - cx;
            const dy = y + 0.5 - cy;
            const dist = Math.hypot(dx, dy);
            if (dist < r - 2.1) continue;
            const theta = Math.atan2(dy, dx);
            if (Math.abs(angleDiff(theta, spot.a)) <= spot.w) {
              v.set(x, y, z, edge);
            }
          }
        }
      }
    }

    // Spots on the crown.
    const topSpots = [
      { x: 11.5, y: 14.5, r: 2.6 },
      { x: 20.2, y: 11.8, r: 2.1 },
      { x: 18.3, y: 21.7, r: 2.35 },
      { x: 16, y: 16, r: 1.7 },
    ];
    for (let z = 27; z <= 31; z++) {
      for (const spot of topSpots) {
        const rr = spot.r * (z >= 30 ? 0.8 : 1);
        for (let y = Math.floor(spot.y - rr - 2); y <= spot.y + rr + 2; y++) {
          for (let x = Math.floor(spot.x - rr - 2); x <= spot.x + rr + 2; x++) {
            if (!v.solid(x, y, z)) continue;
            const d = Math.hypot(x + 0.5 - spot.x, y + 0.5 - spot.y);
            if (d <= rr) v.set(x, y, z, z >= 30 ? C.spot : C.spotShade);
          }
        }
      }
    }

    // Door and windows are painted on the outer wall of the stem.
    const paintStemArc = (angle, z0, z1, halfArc, colorFn) => {
      for (let z = z0; z <= z1; z++) {
        const t = (z - 2) / 16;
        let r = 3.9 + 1.1 * Math.pow(1 - t, 1.7);
        if (z === 2) r = 5.7;
        if (z === 3) r = 5.0;
        for (let y = 5; y < 27; y++) {
          for (let x = 5; x < 27; x++) {
            if (!v.solid(x, y, z)) continue;
            const dx = x + 0.5 - cx;
            const dy = y + 0.5 - cy;
            const dist = Math.hypot(dx, dy);
            if (dist < r - 1.8) continue;
            const theta = Math.atan2(dy, dx);
            if (Math.abs(angleDiff(theta, angle)) <= halfArc) {
              v.set(x, y, z, typeof colorFn === "function" ? colorFn(z, theta, dist) : colorFn);
            }
          }
        }
      }
    };

    // Front door, with a warm speck as its handle.
    paintStemArc(Math.PI / 2, 3, 6, 0.5, (z) => (z === 6 ? C.doorLight : C.door));
    paintStemArc(Math.PI / 2, 7, 7, 0.33, C.doorLight);

    // Three lantern windows around the trunk.
    for (const angle of [-0.52, 2.31, 4.62]) {
      paintStemArc(angle, 8, 8, 0.35, C.frame);
      paintStemArc(angle, 9, 12, 0.3, (z) => (z === 10 || z === 11 ? C.amberHot : C.amber));
      paintStemArc(angle, 13, 13, 0.35, C.frame);
    }

    // Small door glow.
    for (let y = 15; y < 21; y++) {
      for (let x = 16; x < 24; x++) {
        if (!v.solid(x, y, 3)) continue;
        if (v.getColor(x, y, 3) === C.door) {
          if (hash(x, y, 3, 2) > 0.7) v.set(x, y, 3, C.amber);
        }
      }
    }

    // Mossy sparkles and flower dots on the island top.
    const flowers = [
      [7, 16, 0],
      [25, 20, 1],
      [18, 26, 2],
    ];
    for (const [fx, fy] of flowers) {
      v.set(fx, fy, 1, C.mossDeep);
      v.set(fx + 1, fy, 1, C.mossLight);
      v.set(fx + 1, fy + 1, 1, C.amber);
      v.set(fx, fy + 1, 1, C.mossMid);
    }

    return v.toProject("Lumen Cap");
  }

  /* =========================================================
     Sample object: Turbo Finch
     ========================================================= */

  function buildScout() {
    const W = 40;
    const H = 28;
    const N = 15;
    const v = new VoxelVolume(W, H, N);
    const cx = 20;
    const cy = 14;

    const C = {
      ink: "#101820",
      hullDeep: "#35434f",
      hullDark: "#232f3a",
      wingDeep: "#19333f",
      wing: "#285d68",
      wingLight: "#3c8288",
      coral: "#db5a43",
      coralLight: "#f47b58",
      coralHot: "#ffa274",
      cream: "#f0e2c1",
      creamDim: "#c8b78f",
      glassDark: "#164553",
      glass: "#2f8b96",
      glassLight: "#6ed3d2",
      glassHot: "#d5fffa",
      cyan: "#63dcdb",
      cyanHot: "#c3fffa",
      amber: "#ffd16c",
      steel: "#7b878d",
    };

    // A cyan singularity under the scout. The one-slice gap above it reads as
    // a levitation field rather than a misplaced body.
    v.ellipse(0, cx, cy, 16.4, 6.6, (x, y, d, theta) => {
      if (d < 0.74) return null;
      const pulse = Math.sin(theta * 14 + 0.9) * 0.5 + 0.5;
      if (d > 0.93) return pulse > 0.36 ? C.cyan : C.cyanHot;
      return pulse > 0.56 ? C.glass : C.ink;
    });

    // Swept manta wings, thickest at the bottom.
    const wingScale = (z) => (z === 2 ? 1 : z === 3 ? 0.8 : z === 4 ? 0.5 : 0);
    const inTriangle = (px, py, ax, ay, bx, by, tx, ty) => {
      const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
      const d2 = (px - tx) * (by - ty) - (bx - tx) * (py - ty);
      const d3 = (px - ax) * (ty - ay) - (tx - ax) * (py - ay);
      const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
      const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
      return !(hasNeg && hasPos);
    };

    for (let z = 2; z <= 4; z++) {
      const scale = wingScale(z);
      if (!scale) continue;
      for (const side of [-1, 1]) {
        const ax = 4;
        const ay = cy + side * 4.9;
        const bx = 27;
        const by = cy + side * 5.9;
        const tx = 13;
        const ty = cy + side * (5.2 + 7.6 * scale);
        const minY = Math.floor(Math.min(ay, by, ty));
        const maxY = Math.ceil(Math.max(ay, by, ty));
        for (let y = Math.max(0, minY); y <= Math.min(H - 1, maxY); y++) {
          for (let x = 3; x <= 28; x++) {
            if (!inTriangle(x + 0.5, y + 0.5, ax, ay, bx, by, tx, ty)) continue;
            if (v.solid(x, y, z)) continue;
            let color = z === 2 ? C.wingDeep : z === 3 ? C.wing : C.wingLight;
            if (x < 7) color = C.ink;
            if (y < 3 || y > H - 4) color = C.wingDeep;
            v.set(x, y, z, color);
          }
        }
      }
    }

    // Main hull, low and wedged.
    for (let z = 2; z <= 8; z++) {
      const t = (z - 2) / 6;
      const rx = 15.2 - t * 2.6;
      const ry = 6.8 - t * 2.4;
      v.ellipse(z, cx, cy, rx, ry, (x, y, d, theta) => {
        if (z <= 4) {
          if (d > 0.82) return C.hullDeep;
          if (z === 4 && x > cx + 5) return C.coral;
          return C.hullDark;
        }
        let color = C.coral;
        if (d > 0.85) color = C.coralLight;
        if (x > cx + 9) color = C.coralLight;
        const panel = Math.sin(theta * 9 + z) > 0.82;
        if (panel && x > cx - 6) color = C.coralLight;
        return color;
      });
    }

    // Nose spear.
    for (let z = 4; z <= 7; z++) {
      const reach = z === 4 ? 35 : z === 5 ? 37 : z === 6 ? 38 : 36;
      const half = z <= 5 ? 2 : 1;
      for (let x = 32; x <= reach; x++) {
        for (let y = cy - half; y <= cy + half; y++) {
          const edge = y === cy - half || y === cy + half || x === reach;
          v.set(x, y, z, edge ? C.creamDim : C.cream);
        }
      }
    }

    // Canopy dome.
    const canopyX = 22.5;
    for (let z = 9; z <= 14; z++) {
      const t = (z - 9) / 5.8;
      const factor = Math.sqrt(Math.max(0.04, 1 - t * t));
      const rx = 6.4 * factor;
      const ry = 4.2 * factor;
      v.ellipse(z, canopyX, cy, rx, ry, (x, y, d, theta) => {
        if (z <= 10 && d > 0.78) return C.glassDark;
        if (d > 0.9) return C.glassDark;
        let color = C.glass;
        if (z >= 12) color = C.glassLight;
        if (z === 14) color = C.glassHot;
        if (Math.sin(theta * 4.8 + z * 0.7) > 0.7) color = C.cyan;
        return color;
      });
    }

    // Rear engine block and twin exhaust ports.
    for (let z = 4; z <= 8; z++) {
      v.ellipse(z, 5.3, cy, 3.2, 5.2, (x, y, d) => {
        if (d > 0.78) return C.hullDeep;
        return C.hullDark;
      });
    }
    for (const py of [10.4, 17.6]) {
      for (let z = 4; z <= 7; z++) {
        v.ellipse(z, 6.5, py, 1.9, 1.9, (x, y, d) => (d > 0.62 ? C.hullDeep : C.ink));
      }
    }

    // Small dorsal stabiliser with a bright cap.
    for (let z = 10; z <= 14; z++) {
      for (let y = 12; y <= 15; y++) {
        for (let x = 6; x <= 8; x++) {
          let color = z >= 13 ? C.cream : z >= 12 ? C.coral : C.wing;
          if (z >= 13) color = x === 6 || z === 14 ? C.creamDim : C.cream;
          else if (x === 6) color = C.ink;
          v.set(x, y, z, color);
        }
      }
    }

    v.shade({ x: -0.62, y: -0.55, z: 0.85 }, 0.4);

    // A continuous cream trim around the wing edges.
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!v.solid(x, y, 3)) continue;
        const open = !v.solid(x - 1, y, 3) || !v.solid(x + 1, y, 3) || !v.solid(x, y - 1, 3) || !v.solid(x, y + 1, 3);
        if (open && Math.abs(y - cy) > 4) v.set(x, y, 3, C.creamDim);
      }
    }

    // Cream centre stripe on the hull deck, kept clear of the canopy.
    for (let x = 9; x <= 34; x++) {
      for (let y = 12; y <= 15; y++) {
        if (!v.solid(x, y, 8)) continue;
        if (x >= 18 && x <= 28) continue;
        v.set(x, y, 8, y === 12 || y === 15 ? C.creamDim : C.cream);
      }
    }

    // Side intake slashes.
    for (let y = 3; y < H - 3; y++) {
      if (v.solid(17, y, 5)) v.set(17, y, 5, C.ink);
      if (v.solid(18, y, 5)) v.set(18, y, 5, C.ink);
    }

    // Canopy glints and rim seam.
    v.set(20, 11, 13, C.cream);
    v.set(21, 11, 13, C.glassHot);
    v.set(20, 12, 13, C.glassHot);
    v.set(23, 10, 13, C.cream);
    for (let y = 10; y <= 18; y++) {
      if (v.solid(16, y, 10)) v.set(16, y, 10, C.ink);
    }

    // Nose lamps.
    for (let y = 12; y <= 16; y++) {
      if (v.solid(35, y, 6)) v.set(35, y, 6, y === 12 || y === 16 ? C.cream : C.amber);
    }

    // Exhaust glow.
    for (const py of [10, 11, 17, 18]) {
      for (let z = 5; z <= 7; z++) {
        for (let x = 2; x <= 3; x++) {
          if (v.solid(x, py, z)) v.set(x, py, z, z === 6 ? C.cyanHot : C.cyan);
        }
      }
    }

    // Wingtip running lights.
    for (const py of [1, 2, H - 3, H - 2]) {
      for (let x = 11; x <= 14; x++) {
        if (v.solid(x, py, 3)) v.set(x, py, 3, py === 1 || py === H - 2 ? C.cyanHot : C.cream);
      }
    }

    return v.toProject("Turbo Finch");
  }

  /* =========================================================
     Sample object: Tidal Relic
     ========================================================= */

  function buildRelic() {
    const W = 40;
    const H = 40;
    const N = 34;
    const v = new VoxelVolume(W, H, N);
    const cx = 20;
    const cy = 20;
    const zc = 17;
    const R = 10.2;

    const C = {
      deep: "#10303f",
      sea: "#1b4a5e",
      teal: "#2b7780",
      aqua: "#4aa394",
      mint: "#90c6a5",
      foam: "#d9e3c4",
      sand: "#d9b77b",
      sandLight: "#f2d99f",
      core: "#f6cf7a",
      ringDark: "#6d4a30",
      ring: "#bd8650",
      ringLight: "#e8bd78",
      ringHot: "#ffedb3",
      scar: "#0a2230",
      crater: "#6d9f97",
    };

    // Planet body, built as a dimpled sphere of latitude bands.
    const bandColors = [C.deep, C.sea, C.teal, C.aqua, C.mint, C.teal, C.sea];
    for (let z = zc - R; z <= zc + R; z++) {
      const zz = Math.round(z);
      if (zz < 0 || zz >= N) continue;
      const dz = (zz + 0.5 - zc - 0.5) / R;
      const rxy = R * Math.sqrt(Math.max(0, 1 - dz * dz));
      if (rxy < 0.6) continue;
      v.ellipse(zz, cx, cy, rxy, rxy * 0.96, (x, y, d, theta) => {
        const bandT = clamp((zz - (zc - R)) / (R * 2), 0, 1);
        let band = Math.floor(bandT * 7) + (hash(x, y, zz, 4) > 0.72 ? 1 : 0);
        band = clamp(band, 0, bandColors.length - 1);
        let color = bandColors[band];
        if (Math.abs(zz - zc) <= 1) color = C.sand;
        const swirl = Math.sin(theta * 3.1 + zz * 0.8 + Math.cos(theta * 2.2) * 1.4);
        if (swirl > 0.82) color = band >= 3 ? C.mint : C.aqua;
        if (swirl < -0.86) color = C.sea;
        if (d > 0.88) color = shadeColorLocal(color, -0.08);
        return color;
      });
    }

    function shadeColorLocal(hex, amount) {
      return shadeColor(hex, amount);
    }

    v.shade({ x: -0.6, y: -0.6, z: 0.9 }, 0.45);

    // Great storm swirls on the visible crown.
    const storms = [
      { x: 15, y: 17, r: 2.7, z0: 24, z1: 27 },
      { x: 25, y: 21, r: 1.7, z0: 23, z1: 25 },
      { x: 22, y: 13, r: 1.3, z0: 25, z1: 26 },
    ];
    for (const storm of storms) {
      for (let z = storm.z0; z <= storm.z1; z++) {
        for (let y = Math.floor(storm.y - storm.r - 1); y <= storm.y + storm.r + 1; y++) {
          for (let x = Math.floor(storm.x - storm.r - 1); x <= storm.x + storm.r + 1; x++) {
            if (!v.solid(x, y, z)) continue;
            const d = Math.hypot(x + 0.5 - storm.x, y + 0.5 - storm.y);
            if (d > storm.r) continue;
            if (d > storm.r * 0.72) v.set(x, y, z, C.sand);
            else if (d > storm.r * 0.3) v.set(x, y, z, C.sea);
            else if (z >= storm.z1 - 1) v.set(x, y, z, C.sandLight);
          }
        }
      }
    }

    // Pitted crater rims around the flank.
    const craters = [
      { a: -2.1, z0: 12, z1: 15 },
      { a: 0.8, z0: 21, z1: 23 },
      { a: 2.55, z0: 13, z1: 16 },
      { a: -0.4, z0: 10, z1: 12 },
    ];
    for (const crater of craters) {
      for (let z = crater.z0; z <= crater.z1; z++) {
        const dz = (z + 0.5 - zc) / R;
        const rr = R * Math.sqrt(Math.max(0, 1 - dz * dz));
        for (let y = 5; y < 35; y++) {
          for (let x = 5; x < 35; x++) {
            if (!v.solid(x, y, z)) continue;
            const dx = x + 0.5 - cx;
            const dy = y + 0.5 - cy;
            const dist = Math.hypot(dx, dy);
            if (dist < rr - 1.9) continue;
            const theta = Math.atan2(dy, dx);
            if (Math.abs(angleDiff(theta, crater.a)) < 0.12) {
              v.set(x, y, z, z === crater.z0 ? C.scar : C.sand);
            }
          }
        }
      }
    }

    // A flat, camera-friendly ring. One layer defines the broad band; a darker
    // layer underneath gives it thickness without scattering segments in Z.
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const dx = x + 0.5 - cx;
        const dy = (y + 0.5 - cy) / 0.94;
        const radius = Math.hypot(dx, dy);
        if (radius < 12.35 || radius > 19.0) continue;
        const theta = Math.atan2(dy, dx);
        // Two clean orbital gaps instead of random holes.
        if ((radius > 14.95 && radius < 15.18) || (radius > 17.35 && radius < 17.55)) continue;
        if (radius > 18.15 && Math.sin(theta * 15 + 2.1) > 0.93) continue;
        let color;
        if (radius < 12.8) color = C.ringDark;
        else if (radius < 14.95) color = C.ring;
        else if (radius < 15.84) color = C.ringLight;
        else if (radius < 17.35) color = C.ring;
        else if (radius < 18.3) color = C.ringDark;
        else color = C.ringLight;
        const light = Math.cos(theta - 0.75);
        if (light > 0.55) color = shadeColor(color, 0.12);
        if (light < -0.6) color = shadeColor(color, -0.08);
        v.set(x, y, zc + 1, color);
        v.set(x, y, zc, shadeColor(color, -0.2));
        if (radius > 16.9 && radius < 17.25) v.set(x, y, zc + 1, C.ringHot);
      }
    }

    // Fine dust flecks that stay on the ring plane.
    for (let i = 0; i < 78; i++) {
      const angle = hash(i, 2, 8, 3) * Math.PI * 2;
      const radius = 12.5 + hash(i, 4, 2, 9) * 6.2;
      const x = Math.round(cx - 0.5 + Math.cos(angle) * radius);
      const y = Math.round(cy - 0.5 + Math.sin(angle) * radius * 0.94);
      if (v.solid(x, y, zc + 1)) {
        const n = hash(i, 9, 1, 4);
        if (n > 0.7) v.set(x, y, zc + 1, C.ringHot);
      }
    }

    return v.toProject("Tidal Relic");
  }

  const SAMPLES = {
    mushroom: {
      label: "Lumen Cap",
      build: buildMushroom,
    },
    scout: {
      label: "Turbo Finch",
      build: buildScout,
    },
    relic: {
      label: "Tidal Relic",
      build: buildRelic,
    },
  };

  global.StackformCore = {
    clamp,
    lerp,
    pad2,
    normalizeHex,
    parseColor,
    rgbToHex,
    rgbaToHex,
    mixHex,
    shadeColor,
    hexToRgbArray,
    hexToHsv,
    hsvToRgb,
    hsvToHex,
    luminance,
    contrastInk,
    hash,
    angleDiff,
    slugify,
    totalSlicesMemory,
    VoxelVolume,
    SAMPLES,
  };
})(window);
