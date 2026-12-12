/* Stackform editor application. */
(function () {
  "use strict";

  const core = window.StackformCore;
  if (!core) {
    console.error("Stackform core failed to load.");
    return;
  }

  const {
    clamp,
    pad2,
    normalizeHex,
    parseColor,
    rgbToHex,
    shadeColor,
    hexToHsv,
    hsvToHex,
    slugify,
    angleDiff,
    hash,
    VoxelVolume,
    SAMPLES,
  } = core;

  const FORMAT = "stackform";
  const VERSION = 1;
  const STORAGE_KEY = "stackform.draft.v1";
  const SEEN_KEY = "stackform.seen.v1";
  const MAX_LAYERS = 128;
  const MAX_DIM = 128;
  const MAX_FRAMES = 8;
  // Eight maximum-size RGBA poses total 64 MiB before PNG and base64 encoding.
  // Leave room for base64 expansion, PNG overhead, and the JSON metadata.
  const MAX_PROJECT_FILE_BYTES = 96 * 1024 * 1024;
  const DEFAULT_FPS = 8;
  const MAX_FPS = 24;
  const HISTORY_LIMIT = 36;
  const HISTORY_BYTES = 64 * 1024 * 1024;

  const motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");

  const PALETTE_FAMILIES = [
    ["#FFF7E4", "#B9AF9D", "#6A5A4A", "#16191D"],
    ["#FFB49C", "#FF7A5C", "#C74E37", "#7D3028"],
    ["#FFE6A3", "#F3C565", "#BC8B3F", "#6F5127"],
    ["#EBFF9E", "#D7FF5B", "#9CBE36", "#567222"],
    ["#C4F7D5", "#82E6A3", "#4AA36A", "#2B5F43"],
    ["#C1F8F2", "#67D5E2", "#3B94A6", "#23606F"],
    ["#BCD7FF", "#6E9EF5", "#456CC0", "#2C4279"],
    ["#DFC9FF", "#A98AF5", "#7556C9", "#46337D"],
    ["#FFD0E2", "#FF85B3", "#C95380", "#7C2F4F"],
  ];

  const PALETTE = [];
  for (let row = 0; row < 4; row++) {
    for (const family of PALETTE_FAMILIES) PALETTE.push(family[row]);
  }

  const TOOL_INFO = {
    pencil: { label: "Pencil", key: "B", hint: "Draw pixels · Alt to sample · Right-click erases" },
    eraser: { label: "Eraser", key: "E", hint: "Remove pixels from this slice" },
    bucket: { label: "Fill", key: "G", hint: "Flood-fill a connected region" },
    eyedropper: { label: "Ink picker", key: "I", hint: "Sample a pixel color" },
    line: { label: "Line", key: "L", hint: "Drag a line · Shift snaps to 45°" },
    rect: { label: "Rectangle", key: "R", hint: "Drag a filled rectangle · Shift for square" },
    ellipse: { label: "Ellipse", key: "O", hint: "Drag a filled ellipse · Shift for circle" },
  };

  const SAMPLE_ACTIVE = {
    mushroom: 24,
    scout: 6,
    relic: 10,
  };

  const SAMPLE_VIEW = {
    mushroom: { yaw: 0.65, pitch: 0.7, spread: 1.35, zoom: 1 },
    scout: { yaw: 0.18, pitch: 0.62, spread: 1.3, zoom: 1.1 },
    relic: { yaw: 0.75, pitch: 0.7, spread: 1.35, zoom: 1.05 },
  };

  const byId = (id) => document.getElementById(id);

  const dom = {
    app: byId("app"),
    framePlay: byId("framePlay"),
    frameAdd: byId("frameAdd"),
    frameDuplicate: byId("frameDuplicate"),
    frameDelete: byId("frameDelete"),
    frameEarlier: byId("frameEarlier"),
    frameLater: byId("frameLater"),
    frameFps: byId("frameFps"),
    frameList: byId("frameList"),
    framePosition: byId("framePosition"),
    frameHint: byId("frameHint"),
    projectName: byId("projectName"),
    saveState: byId("saveState"),
    saveStateText: byId("saveStateText"),
    draftRecovery: byId("draftRecovery"),
    draftRecoveryMessage: byId("draftRecoveryMessage"),
    downloadDraft: byId("downloadDraft"),
    unreadableRecovery: byId("unreadableRecovery"),
    downloadUnreadableDraft: byId("downloadUnreadableDraft"),
    replaceUnreadableDraft: byId("replaceUnreadableDraft"),
    undoBtn: byId("undoBtn"),
    redoBtn: byId("redoBtn"),
    newBtn: byId("newBtn"),
    samplesBtn: byId("samplesBtn"),
    samplesMenu: byId("samplesMenu"),
    importBtn: byId("importBtn"),
    saveBtn: byId("saveBtn"),
    exportBtn: byId("exportBtn"),
    exportMenu: byId("exportMenu"),
    overflowBtn: byId("overflowBtn"),
    overflowMenu: byId("overflowMenu"),
    helpBtn: byId("helpBtn"),
    inspectorToggle: byId("inspectorToggle"),
    railInk: byId("railInk"),
    railInkSwatch: byId("railInkSwatch"),
    railHelpBtn: byId("railHelpBtn"),
    stage: byId("stage"),
    previewCard: byId("previewCard"),
    paintCard: byId("paintCard"),
    mobilePreviewBtn: byId("mobilePreviewBtn"),
    mobilePaintBtn: byId("mobilePaintBtn"),
    stageBody: byId("stageBody"),
    previewCanvas: byId("previewCanvas"),
    stageDims: byId("stageDims"),
    stageVoxelCount: byId("stageVoxelCount"),
    spinToggle: byId("spinToggle"),
    floorToggle: byId("floorToggle"),
    outlineToggle: byId("outlineToggle"),
    stageReadout: byId("stageReadout"),
    emptyPreview: byId("emptyPreview"),
    emptyVolumeBtn: byId("emptyVolumeBtn"),
    zoomOutBtn: byId("zoomOutBtn"),
    zoomInBtn: byId("zoomInBtn"),
    resetViewBtn: byId("resetViewBtn"),
    pitchInput: byId("pitchInput"),
    pitchValue: byId("pitchValue"),
    spreadInput: byId("spreadInput"),
    spreadValue: byId("spreadValue"),
    sliceFootnote: byId("sliceFootnote"),
    paintCanvas: byId("paintCanvas"),
    painterBody: byId("painterBody"),
    painterScroll: byId("painterScroll"),
    canvasWrap: byId("canvasWrap"),
    layerOrdinal: byId("layerOrdinal"),
    layerTotal: byId("layerTotal"),
    layerStateLabel: byId("layerStateLabel"),
    onionBtn: byId("onionBtn"),
    gridBtn: byId("gridBtn"),
    fitPaintBtn: byId("fitPaintBtn"),
    paintInkSwatch: byId("paintInkSwatch"),
    paintInkHex: byId("paintInkHex"),
    paintCoords: byId("paintCoords"),
    paintTip: byId("paintTip"),
    brushDown: byId("brushDown"),
    brushUp: byId("brushUp"),
    brushValue: byId("brushValue"),
    mirrorXBtn: byId("mirrorXBtn"),
    mirrorYBtn: byId("mirrorYBtn"),
    paintZoomOut: byId("paintZoomOut"),
    paintZoomIn: byId("paintZoomIn"),
    paintZoomValue: byId("paintZoomValue"),
    inspector: byId("inspector"),
    inspectorClose: byId("inspectorClose"),
    inspectorBackdrop: byId("inspectorBackdrop"),
    inspectorMobileHead: document.querySelector(".inspector-mobile-head"),
    layerList: byId("layerList"),
    sliceCountBadge: byId("sliceCountBadge"),
    addSliceBtn: byId("addSliceBtn"),
    volumeBtn: byId("volumeBtn"),
    volumeCta: byId("volumeCta"),
    volumeRailBtn: byId("volumeRailBtn"),
    layerUpBtn: byId("layerUpBtn"),
    layerDownBtn: byId("layerDownBtn"),
    duplicateLayerBtn: byId("duplicateLayerBtn"),
    clearLayerBtn: byId("clearLayerBtn"),
    deleteLayerBtn: byId("deleteLayerBtn"),
    activeInkSwatch: byId("activeInkSwatch"),
    hexInput: byId("hexInput"),
    svArea: byId("svArea"),
    svHandle: byId("svHandle"),
    hueInput: byId("hueInput"),
    recentSwatches: byId("recentSwatches"),
    paletteGrid: byId("paletteGrid"),
    statusTool: byId("statusTool"),
    statusHint: byId("statusHint"),
    statusCoords: byId("statusCoords"),
    statusStats: byId("statusStats"),
    toasts: byId("toasts"),
    newDialog: byId("newDialog"),
    newForm: byId("newForm"),
    newName: byId("newName"),
    newWidth: byId("newWidth"),
    newDepth: byId("newDepth"),
    newSlices: byId("newSlices"),
    volumeDialog: byId("volumeDialog"),
    volumeForm: byId("volumeForm"),
    volWidth: byId("volWidth"),
    volDepth: byId("volDepth"),
    volHeight: byId("volHeight"),
    volWidthOut: byId("volWidthOut"),
    volDepthOut: byId("volDepthOut"),
    volHeightOut: byId("volHeightOut"),
    volumeInkSwatch: byId("volumeInkSwatch"),
    volumeInkHex: byId("volumeInkHex"),
    volumePreserve: byId("volumePreserve"),
    volumeCurrentLabel: byId("volumeCurrentLabel"),
    volumeNote: byId("volumeNote"),
    importDialog: byId("importDialog"),
    importForm: byId("importForm"),
    importPreviewCanvas: byId("importPreviewCanvas"),
    importFilename: byId("importFilename"),
    importPixels: byId("importPixels"),
    importSlots: byId("importSlots"),
    importCount: byId("importCount"),
    importReadout: byId("importReadout"),
    importRemoveBg: byId("importRemoveBg"),
    importWarning: byId("importWarning"),
    importConfirmBtn: byId("importConfirmBtn"),
    confirmDialog: byId("confirmDialog"),
    confirmTitle: byId("confirmTitle"),
    confirmCopy: byId("confirmCopy"),
    confirmOkBtn: byId("confirmOkBtn"),
    confirmCancelBtn: byId("confirmCancelBtn"),
    helpDialog: byId("helpDialog"),
    fileInput: byId("fileInput"),
    dropOverlay: byId("dropOverlay"),
  };

  const state = {
    project: null,
    animation: newAnimation(),
    activeLayer: 0,
    tool: "pencil",
    lastPaintTool: "pencil",
    brush: 2,
    color: "#D7FF5B",
    recent: ["#D7FF5B", "#F3C565", "#FF7A5C", "#67D5E2", "#F4F1E8"],
    hsv: hexToHsv("#D7FF5B"),
    mirrorX: false,
    mirrorY: false,
    onion: true,
    grid: true,
    view: {
      yaw: -0.62,
      pitch: 0.75,
      spread: 1,
      zoom: 1,
      autoSpin: !motionPreference.matches,
      outline: true,
      floor: true,
    },
    undo: [],
    redo: [],
    undoBytes: 0,
    redoBytes: 0,
    layerCanvases: [],
    layerCounts: [],
    stats: { voxels: 0 },
    pointer: null,
    hover: null,
    svDragging: false,
    painterBaseCell: 12,
    painterCell: 12,
    painterZoom: 1,
    previewNeedsRender: true,
    paintNeedsRender: true,
    previewDragging: false,
    saveTimer: null,
    lastDraftRaw: null,
    unreadableDraft: null,
    booted: false,
    pristine: true,
    openMenu: null,
    pendingConfirmResolve: null,
    pendingImport: null,
    mobileView: "preview",
    inspectorOpen: false,
    lastRenderedScale: 1,
  };

  const preview = {
    canvas: dom.previewCanvas,
    ctx: dom.previewCanvas.getContext("2d"),
    art: document.createElement("canvas"),
    out: document.createElement("canvas"),
  };
  preview.artCtx = preview.art.getContext("2d", { willReadFrequently: true });
  preview.outCtx = preview.out.getContext("2d");

  let layerBoundsCache = new WeakMap();
  const TAU = Math.PI * 2;

  let paintRaf = 0;
  let resizeRaf = 0;
  let frameLast = 0;
  let frameStarted = false;

  /* =========================================================
     Small utilities
     ========================================================= */

  function clampInt(value, min, max, fallback = min) {
    const n = Number.parseInt(value, 10);
    return Number.isFinite(n) ? clamp(n, min, max) : fallback;
  }

  function formatNumber(n) {
    return Number(n || 0).toLocaleString("en-US");
  }

  function humanTime(date = new Date()) {
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function makeEmptyLayer(width, height) {
    return new Uint8ClampedArray(width * height * 4);
  }

  function createBlankProject(name, width, height, slices) {
    const layers = [];
    for (let i = 0; i < slices; i++) layers.push(makeEmptyLayer(width, height));
    return { name, width, height, layers };
  }

  function projectNameSafe(project) {
    const name = String(project && project.name ? project.name : "").trim();
    return name || "Untitled Object";
  }

  function fileBase() {
    return slugify(projectNameSafe(state.project));
  }

  function layerBytes(layers) {
    return layers.reduce((sum, layer) => sum + layer.byteLength, 0);
  }

  function setSaveState(kind, text) {
    dom.saveState.classList.toggle("is-saving", kind === "saving" || kind === "pending");
    dom.saveState.classList.toggle("is-error", kind === "error");
    dom.saveStateText.textContent = text;
  }

  function getSolidCount(data) {
    let count = 0;
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] > 0) count++;
    }
    return count;
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.rel = "noopener";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function downloadText(text, filename, mime = "text/plain") {
    downloadBlob(new Blob([text], { type: mime }), filename);
  }

  function toast(message, kind = "ok", timeout = 3000) {
    if (!dom.toasts) return;
    while (dom.toasts.children.length >= 3) dom.toasts.firstElementChild.remove();
    const el = document.createElement("div");
    el.className = "toast" + (kind === "error" ? " is-error" : "");
    el.innerHTML =
      '<svg class="icon" aria-hidden="true"><use href="#' +
      (kind === "error" ? "i-warning" : "i-check") +
      '"></use></svg><span></span>';
    el.querySelector("span").textContent = message;
    dom.toasts.appendChild(el);
    setTimeout(() => {
      el.classList.add("is-leaving");
      setTimeout(() => el.remove(), 180);
    }, timeout);
  }

  function isSmallViewport() {
    return window.matchMedia("(max-width: 860px)").matches;
  }

  function isDrawerBreakpoint() {
    return window.matchMedia("(max-width: 1180px)").matches;
  }

  /* =========================================================
     Tool state and status
     ========================================================= */

  function updateToolUI() {
    document.querySelectorAll(".tool-btn[data-tool]").forEach((btn) => {
      const active = btn.dataset.tool === state.tool;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });
    const info = TOOL_INFO[state.tool] || TOOL_INFO.pencil;
    dom.statusTool.textContent = info.label + " · " + info.key;
    dom.statusHint.textContent = info.hint;
    dom.paintTip.textContent = info.hint;
    dom.paintCanvas.setAttribute("aria-label", info.label + " tool on the current slice. " + info.hint);
  }

  function setTool(tool, options = {}) {
    if (!TOOL_INFO[tool]) return;
    if (tool !== "eyedropper") state.lastPaintTool = tool;
    state.tool = tool;
    updateToolUI();
    if (options.focus !== false) dom.paintCanvas.focus({ preventScroll: true });
    state.paintNeedsRender = true;
    requestPainterRender();
  }

  function updateBrushUI() {
    dom.brushValue.textContent = String(state.brush);
    dom.brushDown.disabled = state.brush <= 1;
    dom.brushUp.disabled = state.brush >= 8;
  }

  function setBrush(size) {
    state.brush = clamp(size, 1, 8);
    updateBrushUI();
    requestPainterRender();
  }

  function setMirror(axis, value) {
    if (axis === "x") state.mirrorX = value;
    else state.mirrorY = value;
    dom.mirrorXBtn.setAttribute("aria-pressed", state.mirrorX ? "true" : "false");
    dom.mirrorYBtn.setAttribute("aria-pressed", state.mirrorY ? "true" : "false");
    state.paintNeedsRender = true;
    requestPainterRender();
  }

  function setGrid(value) {
    state.grid = Boolean(value);
    dom.gridBtn.classList.toggle("is-on", state.grid);
    dom.gridBtn.setAttribute("aria-pressed", state.grid ? "true" : "false");
    state.paintNeedsRender = true;
    requestPainterRender();
  }

  function setOnion(value) {
    state.onion = Boolean(value);
    dom.onionBtn.classList.toggle("is-on", state.onion);
    dom.onionBtn.setAttribute("aria-pressed", state.onion ? "true" : "false");
    state.paintNeedsRender = true;
    requestPainterRender();
  }

  function updateViewControls() {
    dom.spinToggle.classList.toggle("is-on", state.view.autoSpin);
    dom.spinToggle.setAttribute("aria-pressed", state.view.autoSpin ? "true" : "false");
    dom.floorToggle.classList.toggle("is-on", state.view.floor);
    dom.floorToggle.setAttribute("aria-pressed", state.view.floor ? "true" : "false");
    dom.outlineToggle.classList.toggle("is-on", state.view.outline);
    dom.outlineToggle.setAttribute("aria-pressed", state.view.outline ? "true" : "false");
    dom.stage.classList.toggle("floor-on", state.view.floor);
    dom.pitchInput.value = String(Math.round(state.view.pitch * 100));
    dom.pitchValue.textContent = state.view.pitch.toFixed(2);
    dom.spreadInput.value = String(Math.round(state.view.spread * 100));
    dom.spreadValue.textContent = state.view.spread.toFixed(2);
    state.previewNeedsRender = true;
    requestPreviewRender();
  }

  function resetCamera(announce = false) {
    state.view.yaw = -0.62;
    state.view.pitch = 0.75;
    state.view.spread = 1;
    state.view.zoom = 1;
    updateViewControls();
    if (announce) toast("Camera reset");
  }

  function updateHistoryUI() {
    dom.undoBtn.disabled = state.undo.length === 0;
    dom.redoBtn.disabled = state.redo.length === 0;
  }

  /* =========================================================
     Color system
     ========================================================= */

  function buildPalette() {
    const fragment = document.createDocumentFragment();
    PALETTE.forEach((color) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "swatch";
      button.dataset.color = color;
      button.style.setProperty("--swatch-color", color);
      button.title = color;
      button.setAttribute("aria-label", "Use color " + color);
      fragment.appendChild(button);
    });
    dom.paletteGrid.appendChild(fragment);
  }

  function renderRecent() {
    dom.recentSwatches.textContent = "";
    if (!state.recent.length) {
      const empty = document.createElement("span");
      empty.className = "recent-empty";
      empty.textContent = "Sample a color to keep it";
      dom.recentSwatches.appendChild(empty);
      return;
    }
    state.recent.forEach((color) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "recent-swatch";
      button.dataset.recentColor = color;
      button.style.background = color;
      button.title = color;
      button.setAttribute("aria-label", "Use recent color " + color);
      dom.recentSwatches.appendChild(button);
    });
  }

  function addRecent(color) {
    const normalized = normalizeHex(color);
    if (!normalized) return;
    state.recent = [normalized, ...state.recent.filter((c) => c !== normalized)].slice(0, 9);
    renderRecent();
  }

  function updateColorUI() {
    const color = state.color;
    const hsv = state.hsv;
    dom.railInkSwatch.style.background = color;
    dom.activeInkSwatch.style.background = color;
    dom.paintInkSwatch.style.background = color;
    dom.paintInkHex.textContent = color;
    dom.volumeInkSwatch.style.background = color;
    dom.volumeInkHex.textContent = color;
    dom.railInk.setAttribute("aria-label", "Current ink " + color + ", open palette");
    if (document.activeElement !== dom.hexInput) dom.hexInput.value = color.slice(1);
    dom.hueInput.value = String(Math.round(hsv.h));
    dom.svArea.style.setProperty("--sv-color", "hsl(" + hsv.h.toFixed(1) + " 100% 50%)");
    dom.svHandle.style.left = (hsv.s * 100).toFixed(2) + "%";
    dom.svHandle.style.top = ((1 - hsv.v) * 100).toFixed(2) + "%";
    dom.svArea.setAttribute(
      "aria-label",
      "Saturation " + Math.round(hsv.s * 100) + " percent, brightness " + Math.round(hsv.v * 100) + " percent. Use arrow keys to adjust."
    );
    dom.paletteGrid.querySelectorAll(".swatch").forEach((button) => {
      button.classList.toggle("is-active", button.dataset.color === color);
    });
  }

  function setActiveColor(value, options = {}) {
    const normalized = normalizeHex(value);
    if (!normalized) return;
    state.color = normalized;
    if (!options.keepHsv) state.hsv = hexToHsv(normalized);
    if (options.remember) addRecent(normalized);
    updateColorUI();
    if (state.tool === "eyedropper" && options.fromEyedropper) {
      setTool(state.lastPaintTool || "pencil", { focus: false });
    }
  }

  function pickerColorFromPointer(event) {
    const rect = dom.svArea.getBoundingClientRect();
    const s = clamp((event.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    const v = 1 - clamp((event.clientY - rect.top) / Math.max(1, rect.height), 0, 1);
    state.hsv.h = Number(dom.hueInput.value);
    state.hsv.s = s;
    state.hsv.v = v;
    setActiveColor(hsvToHex(state.hsv.h, s, v), { keepHsv: true });
  }

  /* =========================================================
     Layer surfaces and stats
     ========================================================= */

  function invalidateLayer(z) {
    if (!state.project || z < 0 || z >= state.project.layers.length) return;
    layerBoundsCache.delete(state.project.layers[z]);
    if (z >= 0 && z < state.layerCanvases.length) state.layerCanvases[z] = null;
    state.previewNeedsRender = true;
    state.paintNeedsRender = true;
  }

  function rebuildLayerCaches() {
    if (!state.project) return;
    state.layerCanvases = new Array(state.project.layers.length).fill(null);
    layerBoundsCache = new WeakMap();
  }

  function getLayerCanvas(z) {
    const project = state.project;
    if (!project || z < 0 || z >= project.layers.length) return null;
    let canvas = state.layerCanvases[z];
    if (canvas) return canvas;
    const { width, height } = project;
    canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    const layer = project.layers[z];
    if (layer && getSolidCount(layer) > 0) {
      ctx.putImageData(new ImageData(new Uint8ClampedArray(layer), width, height), 0, 0);
    }
    state.layerCanvases[z] = canvas;
    return canvas;
  }

  function refreshStats() {
    const project = state.project;
    if (!project) return;
    const counts = new Array(project.layers.length).fill(0);
    let voxels = 0;
    for (let z = 0; z < project.layers.length; z++) {
      const count = getSolidCount(project.layers[z]);
      counts[z] = count;
      voxels += count;
    }
    state.layerCounts = counts;
    state.stats.voxels = voxels;

    const count = project.layers.length;
    dom.sliceCountBadge.textContent = String(count);
    dom.layerTotal.textContent = String(count);
    dom.stageDims.textContent = project.width + " × " + project.height + " × " + count;
    dom.stageVoxelCount.textContent = formatNumber(voxels) + (voxels === 1 ? " voxel" : " voxels");
    dom.statusStats.textContent = count + " slices · " + formatNumber(voxels) + " voxels";
    dom.sliceFootnote.textContent = count + (count === 1 ? " slice" : " slices");
    dom.emptyPreview.hidden = state.animation.previewIndex !== null || voxels > 0;
    updateLayerActions();
  }

  function snapshotProject() {
    const project = state.project;
    if (!project) return null;
    const layers = project.layers.map((layer) => new Uint8ClampedArray(layer));
    return {
      width: project.width,
      height: project.height,
      layers,
      activeLayer: state.activeLayer,
      bytes: layerBytes(layers),
    };
  }

  function trimHistory(list, bytesKey) {
    while (list.length > HISTORY_LIMIT) {
      const removed = list.shift();
      state[bytesKey] -= removed.bytes || 0;
    }
    while (state[bytesKey] > HISTORY_BYTES && list.length > 1) {
      const removed = list.shift();
      state[bytesKey] -= removed.bytes || 0;
    }
  }

  function pushHistory() {
    const snapshot = snapshotProject();
    if (!snapshot) return null;
    // The history entry precedes an edit on the selected pose, not the preview pose.
    stopAnimation();
    state.undo.push(snapshot);
    state.undoBytes += snapshot.bytes;
    trimHistory(state.undo, "undoBytes");
    state.redo = [];
    state.redoBytes = 0;
    trimCachedFrameHistory();
    updateHistoryUI();
    return snapshot;
  }

  function restoreSnapshot(snapshot) {
    if (!snapshot || !state.project) return;
    stopAnimation();
    state.project.layers = snapshot.layers.map((layer) => new Uint8ClampedArray(layer));
    state.activeLayer = clamp(snapshot.activeLayer, 0, state.project.layers.length - 1);
    rebuildLayerCaches();
    state.pointer = null;
    state.hover = null;
    refreshStats();
    renderLayerList({ scrollActive: true });
    syncLayerHeader();
    state.paintNeedsRender = true;
    state.previewNeedsRender = true;
    requestPainterRender();
    renderPreview();
  }

  function undo() {
    if (!state.undo.length) return;
    const current = snapshotProject();
    const snapshot = state.undo.pop();
    if (!snapshot) return;
    state.undoBytes -= snapshot.bytes || 0;
    if (current) {
      state.redo.push(current);
      state.redoBytes += current.bytes || 0;
    }
    restoreSnapshot(snapshot);
    updateHistoryUI();
    markChanged({ saveDelay: 900 });
    toast("Undone");
  }

  function redo() {
    if (!state.redo.length) return;
    const current = snapshotProject();
    const snapshot = state.redo.pop();
    if (!snapshot) return;
    state.redoBytes -= snapshot.bytes || 0;
    if (current) {
      state.undo.push(current);
      state.undoBytes += current.bytes || 0;
    }
    restoreSnapshot(snapshot);
    updateHistoryUI();
    markChanged({ saveDelay: 900 });
    toast("Redone");
  }

  function markChanged(options = {}) {
    state.pristine = false;
    scheduleAutosave(options.saveDelay || 800);
  }

  /* =========================================================
     Layer list + header
     ========================================================= */

  function layerTag(z, count) {
    if (z === 0) return '<span class="layer-tag tag-ground">Ground</span>';
    if (z === count - 1) return '<span class="layer-tag tag-top">Top</span>';
    return "";
  }

  function drawLayerThumb(canvas, z) {
    const project = state.project;
    if (!project) return;
    const ctx = canvas.getContext("2d");
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;
    const layerCanvas = getLayerCanvas(z);
    if (!layerCanvas || state.layerCounts[z] === 0) return;
    const scale = Math.min(w / project.width, h / project.height);
    const dw = Math.max(1, Math.round(project.width * scale));
    const dh = Math.max(1, Math.round(project.height * scale));
    const dx = Math.floor((w - dw) / 2);
    const dy = Math.floor((h - dh) / 2);
    ctx.drawImage(layerCanvas, 0, 0, project.width, project.height, dx, dy, dw, dh);
  }

  function updateLayerThumb(z) {
    const row = dom.layerList.querySelector('[data-layer="' + z + '"]');
    if (!row) return;
    const canvas = row.querySelector("canvas");
    if (canvas) drawLayerThumb(canvas, z);
    const count = state.layerCounts[z] || 0;
    const total = state.project ? state.project.width * state.project.height : 1;
    const countEl = row.querySelector(".layer-px");
    if (countEl) countEl.textContent = formatNumber(count) + " px";
    const meter = row.querySelector(".layer-meter span");
    if (meter) meter.style.width = Math.min(100, Math.max(0, (count / total) * 100)).toFixed(1) + "%";
  }

  function renderLayerList(options = {}) {
    const project = state.project;
    if (!project) return;
    const previousScroll = dom.layerList.scrollTop;
    const fragment = document.createDocumentFragment();
    const count = project.layers.length;
    const totalPixels = Math.max(1, project.width * project.height);

    for (let z = count - 1; z >= 0; z--) {
      const solid = state.layerCounts[z] || 0;
      const active = z === state.activeLayer;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "layer-row" + (active ? " is-active" : "");
      button.dataset.layer = String(z);
      button.setAttribute("role", "option");
      button.setAttribute("aria-selected", active ? "true" : "false");
      button.setAttribute("aria-label", "Slice " + (z + 1) + (z === 0 ? ", ground" : z === count - 1 ? ", top" : "") + ", " + solid + " pixels");
      button.innerHTML =
        '<span class="layer-thumb"><canvas width="68" height="68" aria-hidden="true"></canvas></span>' +
        '<span class="layer-copy">' +
          '<span class="layer-name"><span class="layer-index">SLICE ' + pad2(z + 1) + "</span>" + layerTag(z, count) + "</span>" +
          '<span class="layer-sub"><span class="layer-px">' + formatNumber(solid) + " px</span>" +
            '<span class="layer-meter" aria-hidden="true"><span style="width:' + Math.min(100, (solid / totalPixels) * 100).toFixed(1) + '%"></span></span>' +
          "</span>" +
        "</span>" +
        '<span class="layer-current" aria-hidden="true"></span>';
      fragment.appendChild(button);
    }

    dom.layerList.textContent = "";
    dom.layerList.appendChild(fragment);
    dom.layerList.scrollTop = previousScroll;
    dom.layerList.querySelectorAll(".layer-row").forEach((row) => {
      drawLayerThumb(row.querySelector("canvas"), Number(row.dataset.layer));
    });
    if (options.scrollActive) scrollActiveLayerIntoView();
    updateLayerActions();
  }

  function scrollActiveLayerIntoView() {
    const row = dom.layerList.querySelector('[data-layer="' + state.activeLayer + '"]');
    if (row && row.scrollIntoView) row.scrollIntoView({ block: "nearest" });
  }

  function updateLayerActions() {
    const project = state.project;
    if (!project) return;
    const z = state.activeLayer;
    const count = project.layers.length;
    dom.layerUpBtn.disabled = z >= count - 1;
    dom.layerDownBtn.disabled = z <= 0;
    dom.duplicateLayerBtn.disabled = count >= MAX_LAYERS;
    dom.addSliceBtn.disabled = count >= MAX_LAYERS;
    dom.deleteLayerBtn.disabled = count <= 1;
    dom.clearLayerBtn.disabled = (state.layerCounts[z] || 0) === 0;
    dom.volumeCurrentLabel.textContent = "z" + (z + 1);
  }

  function syncLayerHeader() {
    if (!state.project) return;
    const count = state.project.layers.length;
    const z = state.activeLayer;
    dom.layerOrdinal.textContent = pad2(z + 1);
    dom.layerTotal.textContent = String(count);
    dom.sliceCountBadge.textContent = String(count);
    dom.layerStateLabel.textContent = z === 0 ? "Ground" : z === count - 1 ? "Top" : "Z" + pad2(z + 1);
    dom.statusTool.textContent = (TOOL_INFO[state.tool] || TOOL_INFO.pencil).label + " · " + (TOOL_INFO[state.tool] || TOOL_INFO.pencil).key;
    dom.layerList.querySelectorAll(".layer-row").forEach((row) => {
      const active = Number(row.dataset.layer) === z;
      row.classList.toggle("is-active", active);
      row.setAttribute("aria-selected", active ? "true" : "false");
    });
    updateLayerActions();
  }

  function setActiveLayer(z, options = {}) {
    if (!state.project) return;
    const next = clamp(z, 0, state.project.layers.length - 1);
    if (next === state.activeLayer && !options.force) {
      if (options.scroll !== false) scrollActiveLayerIntoView();
      return;
    }
    state.activeLayer = next;
    state.pointer = null;
    state.hover = null;
    syncLayerHeader();
    state.paintNeedsRender = true;
    requestPainterRender();
    if (options.scroll !== false) scrollActiveLayerIntoView();
    dom.paintCoords.textContent = "X — · Y —";
    if (isSmallViewport()) {
      closeInspector();
      setMobileView("paint", { focus: false });
    }
  }

  /* =========================================================
     Project lifecycle
     ========================================================= */

  function resetProjectUI() {
    state.pointer = null;
    state.hover = null;
    state.paintNeedsRender = true;
    state.previewNeedsRender = true;
    dom.paintCoords.textContent = "X — · Y —";
    dom.layerList.scrollTop = 0;
  }

  function guardAutoSpin() {
    if (!state.view.autoSpin || state.stats.voxels <= 250000) return;
    state.view.autoSpin = false;
    updateViewControls();
    toast("Large stack — auto-spin paused to keep painting responsive.", "ok", 4400);
  }

  /* The selected frame lives in state.project; null reserves its timeline slot. */
  function newAnimation() {
    return { frames: [null], selected: 0, fps: DEFAULT_FPS, previewIndex: null, started: 0 };
  }

  function updateTimeline() {
    const { frames, selected, fps, previewIndex } = state.animation;
    dom.framePlay.disabled = frames.length < 2;
    dom.frameHint.hidden = frames.length > 1;
    dom.framePlay.textContent = previewIndex === null ? "Play" : "Stop";
    dom.framePlay.setAttribute("aria-pressed", String(previewIndex !== null));
    dom.frameAdd.disabled = frames.length >= MAX_FRAMES;
    dom.frameDuplicate.disabled = frames.length >= MAX_FRAMES;
    dom.frameDelete.disabled = frames.length < 2;
    dom.frameEarlier.disabled = selected === 0;
    dom.frameLater.disabled = selected === frames.length - 1;
    dom.frameFps.value = fps;
    if (dom.frameList.children.length !== frames.length) {
      dom.frameList.replaceChildren(...frames.map((_, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.frame = index;
        button.setAttribute("aria-label", "Edit frame " + (index + 1));
        button.textContent = String(index + 1);
        return button;
      }));
    }
    syncTimelinePosition();
  }

  function syncTimelinePosition() {
    const { frames, selected, previewIndex } = state.animation;
    Array.from(dom.frameList.children).forEach((button, index) => {
      button.setAttribute("aria-pressed", String(index === selected));
      button.classList.toggle("is-previewing", index === previewIndex);
    });
    const playing = previewIndex !== null;
    dom.framePosition.textContent = (playing ? "Playing " + (previewIndex + 1) : "Editing " + (selected + 1)) +
      " / " + frames.length;
    const voxels = state.stats.voxels;
    dom.emptyPreview.hidden = playing || voxels > 0;
    dom.stageVoxelCount.textContent = playing ? "Frame " + (previewIndex + 1) + " / " + frames.length
      : formatNumber(voxels) + (voxels === 1 ? " voxel" : " voxels");
  }

  function stopAnimation() {
    if (state.animation.previewIndex === null) return;
    state.animation.previewIndex = null;
    updateTimeline();
    requestPreviewRender();
  }

  function animationFrame() {
    return {
      layers: state.project.layers,
      activeLayer: state.activeLayer,
      undo: state.undo, redo: state.redo,
      undoBytes: state.undoBytes, redoBytes: state.redoBytes,
    };
  }

  function trimCachedFrameHistory() {
    const cached = state.animation.frames.filter(Boolean);
    let remaining = cached.reduce((bytes, frame) =>
      bytes + (frame.undoBytes || 0) + (frame.redoBytes || 0), state.undoBytes + state.redoBytes);
    for (const frame of cached) {
      for (const [key, bytesKey] of [["undo", "undoBytes"], ["redo", "redoBytes"]]) {
        while (remaining > HISTORY_BYTES && frame[key]?.length) {
          const { bytes } = frame[key].shift();
          frame[bytesKey] -= bytes;
          remaining -= bytes;
        }
      }
    }
  }

  function activateFrame(index) {
    const timeline = state.animation;
    const frame = timeline.frames[index];
    timeline.frames[index] = null;
    timeline.selected = index;
    state.project.layers = frame.layers;
    state.activeLayer = clamp(frame.activeLayer || 0, 0, frame.layers.length - 1);
    state.undo = frame.undo || [];
    state.redo = frame.redo || [];
    state.undoBytes = frame.undoBytes || 0;
    state.redoBytes = frame.redoBytes || 0;
    state.pointer = null;
    state.hover = null;
    rebuildLayerCaches();
    refreshStats();
    renderLayerList({ scrollActive: true });
    syncLayerHeader();
    updateHistoryUI();
    updateTimeline();
    requestPainterRender();
    requestPreviewRender();
    trimCachedFrameHistory();
  }

  function selectFrame(index) {
    const timeline = state.animation;
    if (!state.project || state.pointer) return;
    // Selecting the active edit pose should also leave playback.
    if (index === timeline.selected) {
      stopAnimation();
      return;
    }
    if (!timeline.frames[index]) return;
    stopAnimation();
    timeline.frames[timeline.selected] = animationFrame();
    activateFrame(index);
    scheduleAutosave();
  }

  function insertFrame(duplicate) {
    const timeline = state.animation;
    if (!state.project || state.pointer || timeline.frames.length >= MAX_FRAMES) return;
    stopAnimation();
    const layers = state.project.layers.map((layer) =>
      duplicate ? new Uint8ClampedArray(layer) : new Uint8ClampedArray(layer.length)
    );
    const next = timeline.selected + 1;
    timeline.frames[timeline.selected] = animationFrame();
    timeline.frames.splice(next, 0, { layers, activeLayer: state.activeLayer });
    activateFrame(next);
    dom.frameList.children[next].focus();
    markChanged();
  }

  function moveFrame(direction) {
    const timeline = state.animation;
    const from = timeline.selected;
    const to = from + direction;
    if (!state.project || state.pointer || to < 0 || to >= timeline.frames.length) return;
    stopAnimation();
    // Move the active pose's null slot, not its live art or history. The
    // displaced pose moves with its own cached layer and undo/redo state.
    timeline.frames[from] = timeline.frames[to];
    timeline.frames[to] = null;
    timeline.selected = to;
    updateTimeline();
    dom.frameList.children[to].focus();
    markChanged();
  }

  function bindTimeline() {
    dom.framePlay.addEventListener("click", () => {
      const timeline = state.animation;
      if (timeline.previewIndex !== null) return stopAnimation();
      if (timeline.frames.length < 2 || state.pointer) return;
      timeline.started = performance.now();
      timeline.previewIndex = timeline.selected;
      if (isSmallViewport()) setMobileView("preview", { focus: false });
      updateTimeline();
      requestPreviewRender();
    });
    dom.frameList.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-frame]");
      if (button) selectFrame(Number(button.dataset.frame));
    });
    dom.frameList.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const button = event.target.closest("button[data-frame]");
      if (!button || state.pointer) return;
      const last = state.animation.frames.length - 1;
      const index = Number(button.dataset.frame);
      let next;
      switch (event.key) {
        case "ArrowLeft": next = Math.max(0, index - 1); break;
        case "ArrowRight": next = Math.min(last, index + 1); break;
        case "Home": next = 0; break;
        case "End": next = last; break;
        default: return;
      }
      event.preventDefault();
      selectFrame(next);
      dom.frameList.children[next].focus();
    });
    dom.frameAdd.addEventListener("click", () => insertFrame(false));
    dom.frameDuplicate.addEventListener("click", () => insertFrame(true));
    dom.frameEarlier.addEventListener("click", () => moveFrame(-1));
    dom.frameLater.addEventListener("click", () => moveFrame(1));
    dom.frameDelete.addEventListener("click", async () => {
      const timeline = state.animation;
      const selected = timeline.selected;
      if (timeline.frames.length < 2 || state.pointer) return;
      stopAnimation();
      const approved = await askConfirm({
        title: "Delete frame " + (selected + 1) + "?",
        message: "Only this frame will be removed. This cannot be undone.",
        okLabel: "Delete frame",
      });
      if (!approved || timeline !== state.animation || selected !== timeline.selected) return;
      timeline.frames.splice(selected, 1);
      const next = Math.min(selected, timeline.frames.length - 1);
      activateFrame(next);
      dom.frameList.children[next].focus();
      markChanged();
    });
    dom.frameFps.addEventListener("change", commitFrameFps);
  }

  function commitFrameFps() {
    const fps = clampInt(dom.frameFps.value, 1, MAX_FPS, DEFAULT_FPS);
    dom.frameFps.value = fps;
    const timeline = state.animation;
    if (timeline.fps === fps) return;
    if (timeline.previewIndex !== null) {
      const now = performance.now();
      // Keep the current position in the loop, including time within its pose.
      const phase = (Math.max(0, now - timeline.started) * timeline.fps / 1000)
        % timeline.frames.length;
      timeline.started = now - phase * 1000 / fps;
    }
    timeline.fps = fps;
    markChanged();
  }

  function setProject(project, options = {}) {
    if (!project || !Array.isArray(project.layers)) return false;
    const width = clampInt(project.width, 1, MAX_DIM, 32);
    const height = clampInt(project.height, 1, MAX_DIM, 32);
    let layers = project.layers.slice(0, MAX_LAYERS).map((layer) => {
      const copy = layer instanceof Uint8ClampedArray ? new Uint8ClampedArray(layer) : new Uint8ClampedArray(layer || []);
      if (copy.length !== width * height * 4) {
        const normalized = new Uint8ClampedArray(width * height * 4);
        normalized.set(copy.subarray(0, Math.min(copy.length, normalized.length)));
        return normalized;
      }
      return copy;
    });
    if (!layers.length) layers = [makeEmptyLayer(width, height)];

    state.project = {
      ...(project.ss ? { ss: project.ss } : {}),
      name: String(project.name || "Untitled Object").slice(0, 42),
      width,
      height,
      layers,
    };
    state.animation = options.animation
      ? { ...newAnimation(), ...options.animation }
      : newAnimation();
    state.layerCanvases = new Array(layers.length).fill(null);
    state.undo = [];
    state.redo = [];
    state.undoBytes = 0;
    state.redoBytes = 0;
    state.activeLayer = clamp(
      Number.isFinite(options.activeLayer) ? options.activeLayer : Math.floor((layers.length - 1) * 0.5),
      0,
      layers.length - 1
    );
    state.pristine = options.pristine !== undefined ? Boolean(options.pristine) : true;
    state.painterZoom = 1;
    resetProjectUI();
    if (options.resetView) {
      state.view.yaw = -0.62;
      state.view.pitch = 0.75;
      state.view.spread = 1;
      state.view.zoom = 1;
    } else if (options.view) {
      state.view.yaw = Number.isFinite(options.view.yaw) ? options.view.yaw : state.view.yaw;
      state.view.pitch = clamp(Number(options.view.pitch) || 0.75, 0.35, 1);
      state.view.spread = clamp(Number(options.view.spread) || 1, 0.3, 2.2);
      state.view.zoom = clamp(Number(options.view.zoom) || 1, 0.5, 3);
      if (typeof options.view.floor === "boolean") state.view.floor = options.view.floor;
      if (typeof options.view.outline === "boolean") state.view.outline = options.view.outline;
    }
    rebuildLayerCaches();
    dom.projectName.value = state.project.name;
    document.title = projectNameSafe(state.project) + " — Stackform";
    updateViewControls();
    refreshStats();
    renderLayerList({ scrollActive: true });
    syncLayerHeader();
    updateHistoryUI();
    fitPainter();
    resizePreviewCanvas();
    renderPreview();
    guardAutoSpin();
    updateTimeline();
    if (options.persist !== false) {
      if (options.saveNow) saveDraftNow();
      else scheduleAutosave(500);
    }
    return true;
  }

  /* =========================================================
     3D preview renderer
     ========================================================= */

  function ensurePreviewCanvases(artWidth, artHeight) {
    if (preview.art.width !== artWidth || preview.art.height !== artHeight) {
      preview.art.width = artWidth;
      preview.art.height = artHeight;
      preview.out.width = artWidth;
      preview.out.height = artHeight;
    }
    preview.artCtx.imageSmoothingEnabled = false;
    preview.outCtx.imageSmoothingEnabled = false;
  }

  function outlineArt(artWidth, artHeight) {
    const source = preview.artCtx.getImageData(0, 0, artWidth, artHeight);
    const output = preview.outCtx.createImageData(artWidth, artHeight);
    const src = source.data;
    const dst = output.data;
    dst.set(src);
    if (!state.view.outline) {
      preview.outCtx.putImageData(output, 0, 0);
      return;
    }
    const outline = [8, 11, 15, 255];
    for (let y = 0; y < artHeight; y++) {
      for (let x = 0; x < artWidth; x++) {
        const i = (y * artWidth + x) * 4;
        if (src[i + 3] > 10) continue;
        let touches = false;
        for (let oy = -1; oy <= 1 && !touches; oy++) {
          const ny = y + oy;
          if (ny < 0 || ny >= artHeight) continue;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = x + ox;
            if (nx < 0 || nx >= artWidth) continue;
            if (src[(ny * artWidth + nx) * 4 + 3] > 10) {
              touches = true;
              break;
            }
          }
        }
        if (!touches) continue;
        dst[i] = outline[0];
        dst[i + 1] = outline[1];
        dst[i + 2] = outline[2];
        dst[i + 3] = outline[3];
      }
    }
    preview.outCtx.putImageData(output, 0, 0);
  }

  function getLayerBounds(data, width, height) {
    const cached = layerBoundsCache.get(data);
    if (cached) return cached;
    let minX = width;
    let maxX = -1;
    let minY = height;
    let maxY = -1;
    for (let y = 0; y < height; y++) {
      const row = y * width * 4;
      for (let x = 0; x < width; x++) {
        if (data[row + x * 4 + 3] === 0) continue;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
    const bounds =
      maxX < 0
        ? { empty: true }
        : { empty: false, minX, maxX, minY, maxY };
    layerBoundsCache.set(data, bounds);
    return bounds;
  }

  function drawStudioFloor(ctx, groundX, groundY, scale, yaw, pitch, W, H) {
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const radius = Math.max(W, H) * 1.32 + 5;
    const radiusPx = radius * scale;
    const ellipseY = radiusPx * Math.max(0.12, pitch);
    if (radiusPx < 8 || ellipseY < 4) return;

    // Ambient floor shadow.
    ctx.save();
    ctx.translate(groundX, groundY + Math.max(1, scale));
    ctx.scale(1, Math.max(0.12, pitch));
    let gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radiusPx * 1.04);
    gradient.addColorStop(0, "rgba(3, 5, 8, 0.42)");
    gradient.addColorStop(0.58, "rgba(3, 5, 8, 0.2)");
    gradient.addColorStop(1, "rgba(3, 5, 8, 0)");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(0, 0, radiusPx * 1.04, 0, TAU);
    ctx.fill();
    ctx.restore();

    // A pool of light under the object.
    ctx.save();
    ctx.translate(groundX, groundY);
    ctx.scale(1, Math.max(0.12, pitch));
    gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radiusPx);
    gradient.addColorStop(0, "rgba(215, 255, 91, 0.055)");
    gradient.addColorStop(0.58, "rgba(215, 255, 91, 0.018)");
    gradient.addColorStop(1, "rgba(215, 255, 91, 0)");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(0, 0, radiusPx, 0, TAU);
    ctx.fill();
    ctx.restore();

    const project = (x, y) => [
      groundX + (x * cos - y * sin) * scale,
      groundY + (x * sin + y * cos) * pitch * scale,
    ];

    // Camera-aligned studio grid.
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(groundX, groundY, radiusPx, ellipseY, 0, 0, TAU);
    ctx.clip();
    ctx.lineWidth = 1;
    const step = Math.max(2, Math.ceil(11 / Math.max(scale, 0.25) / 2) * 2);
    const limit = Math.ceil(radius / step) * step;
    ctx.beginPath();
    for (let v = -limit; v <= limit; v += step) {
      const a = project(v, -limit);
      const b = project(v, limit);
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      const c = project(-limit, v);
      const d = project(limit, v);
      ctx.moveTo(c[0], c[1]);
      ctx.lineTo(d[0], d[1]);
    }
    ctx.strokeStyle = "rgba(164, 188, 196, 0.075)";
    ctx.stroke();

    ctx.beginPath();
    for (let v = -limit; v <= limit; v += step * 4) {
      const a = project(v, -limit);
      const b = project(v, limit);
      ctx.moveTo(a[0], a[1]);
      ctx.lineTo(b[0], b[1]);
      const c = project(-limit, v);
      const d = project(limit, v);
      ctx.moveTo(c[0], c[1]);
      ctx.lineTo(d[0], d[1]);
    }
    ctx.strokeStyle = "rgba(184, 207, 212, 0.12)";
    ctx.stroke();
    ctx.restore();

    // Soft contact shadow beneath the stack.
    const contactR = Math.max(W, H) * 0.35 * scale;
    ctx.save();
    ctx.translate(groundX, groundY + Math.max(1, scale * 0.6));
    ctx.scale(1, Math.max(0.12, pitch));
    const contact = ctx.createRadialGradient(0, 0, 0, 0, 0, contactR);
    contact.addColorStop(0, "rgba(2, 4, 7, 0.3)");
    contact.addColorStop(0.62, "rgba(2, 4, 7, 0.13)");
    contact.addColorStop(1, "rgba(2, 4, 7, 0)");
    ctx.fillStyle = contact;
    ctx.beginPath();
    ctx.arc(0, 0, contactR, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Deliberate stage rim and inner guide.
    ctx.save();
    ctx.strokeStyle = "rgba(215, 255, 91, 0.1)";
    ctx.beginPath();
    ctx.ellipse(groundX, groundY, radiusPx, ellipseY, 0, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = "rgba(201, 220, 226, 0.055)";
    ctx.beginPath();
    ctx.ellipse(groundX, groundY, radiusPx * 0.55, ellipseY * 0.55, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }

  function rasterizeStack(project, artW, artH, centerX, baseY, yaw, pitch, spacing) {
    const { width: W, height: H, layers } = project;
    const image = preview.artCtx.createImageData(artW, artH);
    const buffer = image.data;
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const sourceCenterX = (W - 1) * 0.5;
    const sourceCenterY = (H - 1) * 0.5;
    const artArea = artW * artH;

    for (let z = 0; z < layers.length; z++) {
      const data = layers[z];
      const bounds = getLayerBounds(data, W, H);
      if (bounds.empty) continue;
      const layerY = baseY - Math.round(z * spacing);
      const x0 = bounds.minX - sourceCenterX - 0.5;
      const x1 = bounds.maxX - sourceCenterX + 0.5;
      const y0 = bounds.minY - sourceCenterY - 0.5;
      const y1 = bounds.maxY - sourceCenterY + 0.5;
      const corners = [
        [x0, y0],
        [x1, y0],
        [x0, y1],
        [x1, y1],
      ];
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const [lx, ly] of corners) {
        const sx = centerX + lx * cos - ly * sin;
        const sy = layerY + (lx * sin + ly * cos) * pitch;
        if (sx < minX) minX = sx;
        if (sx > maxX) maxX = sx;
        if (sy < minY) minY = sy;
        if (sy > maxY) maxY = sy;
      }
      const left = Math.max(0, Math.floor(minX) - 1);
      const right = Math.min(artW - 1, Math.ceil(maxX) + 1);
      const top = Math.max(0, Math.floor(minY) - 1);
      const bottom = Math.min(artH - 1, Math.ceil(maxY) + 1);
      if (left > right || top > bottom) continue;

      for (let sy = top; sy <= bottom; sy++) {
        const v = ((sy + 0.5) - layerY) / pitch;
        const row = sy * artW;
        for (let sx = left; sx <= right; sx++) {
          const u = (sx + 0.5) - centerX;
          const localX = u * cos + v * sin;
          const localY = -u * sin + v * cos;
          const srcX = Math.round(localX + sourceCenterX);
          const srcY = Math.round(localY + sourceCenterY);
          if (srcX < bounds.minX || srcX > bounds.maxX || srcY < bounds.minY || srcY > bounds.maxY) continue;
          const si = (srcY * W + srcX) * 4;
          const sa = data[si + 3];
          if (sa === 0) continue;
          const di = (row + sx) * 4;
          if (sa === 255) {
            buffer[di] = data[si];
            buffer[di + 1] = data[si + 1];
            buffer[di + 2] = data[si + 2];
            buffer[di + 3] = 255;
            continue;
          }
          const da = buffer[di + 3];
          if (da === 0) {
            buffer[di] = data[si];
            buffer[di + 1] = data[si + 1];
            buffer[di + 2] = data[si + 2];
            buffer[di + 3] = sa;
            continue;
          }
          const keep = (da * (255 - sa)) / 255;
          const outA = sa + keep;
          if (outA <= 0) continue;
          buffer[di] = (data[si] * sa + buffer[di] * keep) / outA;
          buffer[di + 1] = (data[si + 1] * sa + buffer[di + 1] * keep) / outA;
          buffer[di + 2] = (data[si + 2] * sa + buffer[di + 2] * keep) / outA;
          buffer[di + 3] = outA;
        }
      }
    }
    preview.artCtx.putImageData(image, 0, 0);
  }

  function renderPreview() {
    if (!state.project) return;
    const { previewIndex, frames } = state.animation;
    const playbackFrame = previewIndex === null ? null : frames[previewIndex];
    const project = playbackFrame ? { ...state.project, layers: playbackFrame.layers } : state.project;
    const canvas = dom.previewCanvas;
    const cw = canvas.width;
    const ch = canvas.height;
    if (!cw || !ch) return;
    const ctx = preview.ctx;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.imageSmoothingEnabled = false;

    const { width: W, height: H, layers } = project;
    const count = layers.length;
    const yaw = state.view.yaw;
    const pitch = clamp(state.view.pitch, 0.35, 1);
    const spacing = clamp(state.view.spread, 0.3, 2.2);
    const absCos = Math.abs(Math.cos(yaw));
    const absSin = Math.abs(Math.sin(yaw));
    const footprintW = W * absCos + H * absSin;
    const footprintH = (H * absCos + W * absSin) * pitch;
    // Keep the floor fixed if frames have different numbers of slices.
    const maxCount = Math.max(count, state.project.layers.length, ...frames.map(frame => frame?.layers.length || 0));
    const stackLift = (maxCount - 1) * spacing;
    const pad = 6;
    const artW = Math.max(24, Math.ceil(footprintW) + pad * 2);
    const artH = Math.max(24, Math.ceil(footprintH + stackLift) + pad * 2);

    ensurePreviewCanvases(artW, artH);
    const centerX = artW / 2;
    const baseY = artH / 2 + stackLift / 2;

    rasterizeStack(project, artW, artH, centerX, baseY, yaw, pitch, spacing);
    outlineArt(artW, artH);

    const safeW = Math.max(40, cw - 56);
    const safeH = Math.max(40, ch - 56);
    const narrowBoost = cw < 500 ? 1.35 : 1;
    const fitScale = Math.min(safeW / artW, safeH / artH);
    let scale = Math.max(1, Math.floor(fitScale * state.view.zoom * narrowBoost));
    scale = Math.min(scale, 56);
    const drawW = artW * scale;
    const drawH = artH * scale;
    const dx = Math.round((cw - drawW) / 2);
    const dy = Math.round((ch - drawH) / 2);

    if (state.view.floor) {
      const groundX = dx + centerX * scale;
      const groundY = dy + baseY * scale;
      drawStudioFloor(ctx, groundX, groundY, scale, yaw, pitch, W, H);
    }

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(preview.out, 0, 0, artW, artH, dx, dy, drawW, drawH);

    state.lastRenderedScale = scale;
    const degrees = Math.round(((yaw * 180) / Math.PI) % 360 + 360) % 360;
    dom.stageReadout.textContent = "YAW " + String(degrees).padStart(3, "0") + "° · S" + scale + "×";
    state.previewNeedsRender = false;
  }

  function requestPreviewRender() {
    state.previewNeedsRender = true;
  }

  function resizePreviewCanvas() {
    const body = dom.stageBody;
    if (!body) return;
    const width = Math.floor(body.clientWidth);
    const height = Math.floor(body.clientHeight);
    if (width <= 0 || height <= 0) return;
    if (dom.previewCanvas.width !== width || dom.previewCanvas.height !== height) {
      dom.previewCanvas.width = width;
      dom.previewCanvas.height = height;
    }
    state.previewNeedsRender = true;
    renderPreview();
  }

  function startPreviewLoop() {
    if (frameStarted) return;
    frameStarted = true;
    frameLast = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.08, Math.max(0, (now - frameLast) / 1000));
      frameLast = now;
      if (!document.hidden && state.view.autoSpin && !state.previewDragging && state.animation.previewIndex === null) {
        state.view.yaw += dt * 0.55;
        if (state.view.yaw > Math.PI * 2) state.view.yaw -= Math.PI * 2;
        state.previewNeedsRender = true;
      }
      const timeline = state.animation;
      if (!document.hidden && timeline.previewIndex !== null) {
        const elapsedFrames = Math.max(0, Math.floor((now - timeline.started) * timeline.fps / 1000));
        const index = (timeline.selected + elapsedFrames) % timeline.frames.length;
        if (index !== timeline.previewIndex) {
          timeline.previewIndex = index;
          syncTimelinePosition();
          state.previewNeedsRender = true;
        }
      }
      if (state.previewNeedsRender && !document.hidden) renderPreview();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  function eventCanvasPixel(event, allowOutside = false) {
    const project = state.project;
    if (!project) return null;
    const rect = dom.paintCanvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return null;
    let x = Math.floor(((event.clientX - rect.left) / rect.width) * project.width);
    let y = Math.floor(((event.clientY - rect.top) / rect.height) * project.height);
    const inside = x >= 0 && y >= 0 && x < project.width && y < project.height;
    if (!inside && !allowOutside) return null;
    x = clamp(x, 0, project.width - 1);
    y = clamp(y, 0, project.height - 1);
    return { x, y, inside };
  }

  /* =========================================================
     Slice painter renderer
     ========================================================= */

  function requestPainterRender() {
    state.paintNeedsRender = true;
    if (paintRaf) return;
    paintRaf = requestAnimationFrame(() => {
      paintRaf = 0;
      if (state.paintNeedsRender) renderPainter();
    });
  }

  function fitPainter() {
    if (!state.project) return;
    const rect = dom.painterScroll.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return;
    const availW = Math.max(40, rect.width - 66);
    const availH = Math.max(40, rect.height - 72);
    const base = clamp(
      Math.floor(Math.min(availW / state.project.width, availH / state.project.height)),
      2,
      30
    );
    state.painterBaseCell = base;
    applyPainterCell();
  }

  function applyPainterCell() {
    const project = state.project;
    if (!project) return;
    const maxCellForCanvas = Math.floor(2048 / Math.max(project.width, project.height));
    const cap = clamp(maxCellForCanvas, 2, 48);
    state.painterCell = clamp(Math.round(state.painterBaseCell * state.painterZoom), 2, cap);
    dom.paintZoomValue.textContent = state.painterZoom <= 1 ? "Fit" : state.painterZoom + "×";
    dom.paintZoomOut.disabled = state.painterZoom <= 1;
    dom.paintZoomIn.disabled = state.painterZoom >= 3;
    state.paintNeedsRender = true;
    renderPainter();
  }

  function updatePainterZoom(direction) {
    const next = clamp(state.painterZoom + direction, 1, 3);
    if (next === state.painterZoom) return;
    state.painterZoom = next;
    applyPainterCell();
    requestAnimationFrame(() => {
      const scroller = dom.painterScroll;
      scroller.scrollLeft = Math.max(0, (scroller.scrollWidth - scroller.clientWidth) / 2);
      scroller.scrollTop = Math.max(0, (scroller.scrollHeight - scroller.clientHeight) / 2);
    });
  }

  function drawPainterGrid(ctx, width, height, cell) {
    if (!state.grid) return;
    ctx.save();
    const minor = "rgba(228, 236, 244, 0.045)";
    const major = "rgba(228, 236, 244, 0.085)";
    for (let x = 1; x < width; x++) {
      ctx.fillStyle = x % 4 === 0 ? major : minor;
      ctx.fillRect(x * cell, 0, 1, height * cell);
    }
    for (let y = 1; y < height; y++) {
      ctx.fillStyle = y % 4 === 0 ? major : minor;
      ctx.fillRect(0, y * cell, width * cell, 1);
    }
    ctx.restore();
  }

  function drawSymmetryGuides(ctx, width, height, cell) {
    if (!state.mirrorX && !state.mirrorY) return;
    ctx.save();
    ctx.fillStyle = "rgba(215, 255, 91, 0.32)";
    if (state.mirrorX) {
      const axis = Math.floor(width / 2) * cell - 0.5;
      for (let y = 0; y < height * cell; y += 8) ctx.fillRect(axis, y, 1, 4);
    }
    if (state.mirrorY) {
      const axis = Math.floor(height / 2) * cell - 0.5;
      for (let x = 0; x < width * cell; x += 8) ctx.fillRect(x, axis, 4, 1);
    }
    ctx.restore();
  }

  function drawHover(ctx, cell) {
    const hover = state.hover;
    if (!hover) return;
    const project = state.project;
    if (!project) return;
    let x0 = hover.x;
    let y0 = hover.y;
    let x1 = hover.x;
    let y1 = hover.y;
    if (state.tool === "pencil" || state.tool === "eraser") {
      const half = Math.floor((state.brush - 1) / 2);
      x0 = hover.x - half;
      y0 = hover.y - half;
      x1 = hover.x - half + state.brush - 1;
      y1 = hover.y - half + state.brush - 1;
    }
    x0 = clamp(x0, 0, project.width - 1);
    y0 = clamp(y0, 0, project.height - 1);
    x1 = clamp(x1, 0, project.width - 1);
    y1 = clamp(y1, 0, project.height - 1);
    const px = x0 * cell;
    const py = y0 * cell;
    const pw = (x1 - x0 + 1) * cell;
    const ph = (y1 - y0 + 1) * cell;
    ctx.save();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(6, 9, 12, 0.9)";
    ctx.strokeRect(px - 0.5, py - 0.5, pw + 1, ph + 1);
    ctx.strokeStyle = "rgba(244, 241, 232, 0.9)";
    ctx.strokeRect(px + 0.5, py + 0.5, Math.max(0, pw - 1), Math.max(0, ph - 1));
    ctx.restore();
  }

  function drawShapePreview(ctx, cell) {
    const pointer = state.pointer;
    if (!pointer || !pointer.preview || pointer.mode !== "shape") return;
    const color = parseColor(state.color);
    ctx.save();
    ctx.fillStyle =
      "rgba(" + color[0] + "," + color[1] + "," + color[2] + ",0.78)";
    for (const [x, y] of pointer.preview) {
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
    ctx.restore();
  }

  function renderPainter() {
    const project = state.project;
    if (!project) return;
    const canvas = dom.paintCanvas;
    const cell = state.painterCell;
    const cssW = project.width * cell;
    const cssH = project.height * cell;
    if (canvas.width !== cssW || canvas.height !== cssH) {
      canvas.width = cssW;
      canvas.height = cssH;
    }
    canvas.style.width = cssW + "px";
    canvas.style.height = cssH + "px";

    const ctx = canvas.getContext("2d");
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.imageSmoothingEnabled = false;

    if (state.onion && project.layers.length > 1) {
      for (const [offset, alpha] of [[-1, 0.14], [1, 0.1]]) {
        const z = state.activeLayer + offset;
        if (z < 0 || z >= project.layers.length) continue;
        if (state.layerCounts[z] === 0) continue;
        ctx.globalAlpha = alpha;
        ctx.drawImage(getLayerCanvas(z), 0, 0, cssW, cssH);
      }
      ctx.globalAlpha = 1;
    }

    const active = getLayerCanvas(state.activeLayer);
    if (active) ctx.drawImage(active, 0, 0, cssW, cssH);

    drawShapePreview(ctx, cell);
    drawPainterGrid(ctx, project.width, project.height, cell);
    drawSymmetryGuides(ctx, project.width, project.height, cell);
    drawHover(ctx, cell);

    state.paintNeedsRender = false;
  }

  /* =========================================================
     Save / autosave
     ========================================================= */

  function buildSheetCanvas(project = state.project) {
    if (!project) return null;
    const count = project.layers.length;
    const canvas = document.createElement("canvas");
    canvas.width = project.width * count;
    canvas.height = project.height;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    for (let z = 0; z < count; z++) {
      if (project === state.project) {
        const layerCanvas = getLayerCanvas(z);
        if (layerCanvas) ctx.drawImage(layerCanvas, z * project.width, 0);
      } else {
        ctx.putImageData(new ImageData(project.layers[z], project.width, project.height), z * project.width, 0);
      }
    }
    return canvas;
  }

  function serializeProject() {
    const project = state.project;
    if (!project) return null;
    const sheet = buildSheetCanvas();
    if (!sheet) return null;
    const { frames, selected, fps } = state.animation;
    const animation = frames.length > 1 || fps !== DEFAULT_FPS ? {
      selected,
      fps,
      frames: frames.map(frame => frame ? {
        count: frame.layers.length,
        activeLayer: frame.activeLayer,
        sheet: buildSheetCanvas({ width: project.width, height: project.height, layers: frame.layers })
          .toDataURL("image/png"),
      } : null),
    } : undefined;
    return {
      format: FORMAT,
      ...(animation ? { animation } : {}),
      ...(project.ss ? { ss: project.ss } : {}),
      version: VERSION,
      name: projectNameSafe(project),
      width: project.width,
      height: project.height,
      count: project.layers.length,
      sheet: sheet.toDataURL("image/png"),
      savedAt: new Date().toISOString(),
      editor: {
        activeLayer: state.activeLayer,
        color: state.color,
        recent: state.recent.slice(),
        view: {
          yaw: Number(state.view.yaw.toFixed(4)),
          pitch: Number(state.view.pitch.toFixed(3)),
          spread: Number(state.view.spread.toFixed(3)),
          zoom: Number(state.view.zoom.toFixed(3)),
          floor: state.view.floor,
          outline: state.view.outline,
        },
      },
    };
  }

  function scheduleAutosave(delay = 800) {
    if (!state.project || state.unreadableDraft !== null) return;
    if (state.saveTimer) clearTimeout(state.saveTimer);
    setSaveState("pending", "Unsaved changes");
    state.saveTimer = setTimeout(() => {
      state.saveTimer = null;
      saveDraftNow();
    }, delay);
  }

  function showDraftRecovery(message) {
    dom.draftRecoveryMessage.textContent = message;
    dom.draftRecovery.hidden = false;
  }

  function saveDraftNow({ replaceUnreadable = false } = {}) {
    if (!state.project || (state.unreadableDraft !== null && !replaceUnreadable)) return;
    if (state.saveTimer) {
      clearTimeout(state.saveTimer);
      state.saveTimer = null;
    }
    setSaveState("saving", "Saving locally…");
    try {
      const raw = JSON.stringify(serializeProject());
      // Compare with the draft loaded or last saved by this tab. Do not
      // overwrite a different draft after editing a stale copy.
      if (localStorage.getItem(STORAGE_KEY) !== state.lastDraftRaw) {
        setSaveState("error", "Local draft changed");
        showDraftRecovery("The local draft changed in another tab. Download your edits before reloading.");
        return;
      }
      localStorage.setItem(STORAGE_KEY, raw);
      state.lastDraftRaw = raw;
      state.unreadableDraft = null;
      if (dom.unreadableRecovery) dom.unreadableRecovery.hidden = true;
      if (dom.draftRecovery) dom.draftRecovery.hidden = true;
      setSaveState("saved", "Saved " + humanTime());
    } catch (error) {
      console.error("Stackform autosave failed", error);
      setSaveState("error", "Local save unavailable");
      showDraftRecovery("Latest edits aren’t saved in this browser.");
      toast("Could not save locally. Download the project to keep it.", "error", 5000);
    }
  }

  function flushAutosave() {
    if (state.saveTimer) saveDraftNow();
  }

  /* =========================================================
     Layer operations
     ========================================================= */

  function addSlice() {
    const project = state.project;
    if (!project) return;
    if (project.layers.length >= MAX_LAYERS) {
      toast("The stack is at the 128 slice limit.", "error");
      return;
    }
    pushHistory();
    const index = state.activeLayer + 1;
    project.layers.splice(index, 0, makeEmptyLayer(project.width, project.height));
    state.layerCanvases.splice(index, 0, null);
    state.activeLayer = index;
    refreshStats();
    renderLayerList({ scrollActive: true });
    syncLayerHeader();
    invalidateLayer(index);
    state.paintNeedsRender = true;
    requestPainterRender();
    markChanged();
    toast("Empty slice added");
  }

  function duplicateSlice() {
    const project = state.project;
    if (!project) return;
    if (project.layers.length >= MAX_LAYERS) {
      toast("The stack is at the 128 slice limit.", "error");
      return;
    }
    pushHistory();
    const index = state.activeLayer + 1;
    project.layers.splice(index, 0, new Uint8ClampedArray(project.layers[state.activeLayer]));
    state.layerCanvases.splice(index, 0, null);
    state.activeLayer = index;
    refreshStats();
    renderLayerList({ scrollActive: true });
    syncLayerHeader();
    state.paintNeedsRender = true;
    requestPainterRender();
    markChanged();
    toast("Slice duplicated");
  }

  function deleteSlice() {
    const project = state.project;
    if (!project || project.layers.length <= 1) return;
    pushHistory();
    project.layers.splice(state.activeLayer, 1);
    state.layerCanvases.splice(state.activeLayer, 1);
    state.activeLayer = clamp(state.activeLayer - 1, 0, project.layers.length - 1);
    refreshStats();
    renderLayerList({ scrollActive: true });
    syncLayerHeader();
    state.paintNeedsRender = true;
    requestPainterRender();
    markChanged();
    toast("Slice deleted");
  }

  function clearSlice() {
    const project = state.project;
    if (!project) return;
    if ((state.layerCounts[state.activeLayer] || 0) === 0) return;
    pushHistory();
    project.layers[state.activeLayer].fill(0);
    invalidateLayer(state.activeLayer);
    refreshStats();
    updateLayerThumb(state.activeLayer);
    state.paintNeedsRender = true;
    requestPainterRender();
    markChanged();
    toast("Slice cleared");
  }

  function moveSlice(direction) {
    const project = state.project;
    if (!project) return;
    const from = state.activeLayer;
    const to = from + direction;
    if (to < 0 || to >= project.layers.length) return;
    pushHistory();
    const layer = project.layers[from];
    project.layers[from] = project.layers[to];
    project.layers[to] = layer;
    state.layerCanvases[from] = null;
    state.layerCanvases[to] = null;
    state.activeLayer = to;
    refreshStats();
    renderLayerList({ scrollActive: true });
    syncLayerHeader();
    state.paintNeedsRender = true;
    requestPainterRender();
    markChanged();
  }

  function nudgeCurrentLayer(dx, dy) {
    const project = state.project;
    if (!project) return;
    pushHistory();
    const { width, height } = project;
    const src = new Uint8ClampedArray(project.layers[state.activeLayer]);
    const out = project.layers[state.activeLayer];
    out.fill(0);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const tx = x + dx;
        const ty = y + dy;
        if (tx < 0 || tx >= width || ty < 0 || ty >= height) continue;
        const si = (y * width + x) * 4;
        if (src[si + 3] === 0) continue;
        const di = (ty * width + tx) * 4;
        out[di] = src[si];
        out[di + 1] = src[si + 1];
        out[di + 2] = src[si + 2];
        out[di + 3] = src[si + 3];
      }
    }
    invalidateLayer(state.activeLayer);
    refreshStats();
    updateLayerThumb(state.activeLayer);
    state.paintNeedsRender = true;
    requestPainterRender();
    markChanged();
  }

  /* =========================================================
     Painting primitives
     ========================================================= */

  function mirrorPositions(x, y) {
    const project = state.project;
    const positions = [[x, y]];
    if (state.mirrorX) positions.push([project.width - 1 - x, y]);
    if (state.mirrorY) positions.push([x, project.height - 1 - y]);
    if (state.mirrorX && state.mirrorY) positions.push([project.width - 1 - x, project.height - 1 - y]);
    return positions;
  }

  function writePixel(data, width, height, x, y, rgba, erase = false) {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const i = (y * width + x) * 4;
    if (erase) {
      if (data[i + 3] === 0) return false;
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 0;
      return true;
    }
    if (data[i] === rgba[0] && data[i + 1] === rgba[1] && data[i + 2] === rgba[2] && data[i + 3] === 255) {
      return false;
    }
    data[i] = rgba[0];
    data[i + 1] = rgba[1];
    data[i + 2] = rgba[2];
    data[i + 3] = 255;
    return true;
  }

  function stampBrush(x, y, erase = false) {
    const project = state.project;
    if (!project) return false;
    const data = project.layers[state.activeLayer];
    const rgba = parseColor(state.color);
    const size = state.brush;
    const start = -Math.floor((size - 1) / 2);
    let changed = false;
    for (let by = 0; by < size; by++) {
      for (let bx = 0; bx < size; bx++) {
        const px = x + start + bx;
        const py = y + start + by;
        for (const [mx, my] of mirrorPositions(px, py)) {
          if (writePixel(data, project.width, project.height, mx, my, rgba, erase)) changed = true;
        }
      }
    }
    if (changed) {
      invalidateLayer(state.activeLayer);
    }
    return changed;
  }

  function bresenham(x0, y0, x1, y1) {
    const points = [];
    let x = x0;
    let y = y0;
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    for (let guard = 0; guard < 10000; guard++) {
      points.push([x, y]);
      if (x === x1 && y === y1) break;
      const e2 = err * 2;
      if (e2 > -dy) {
        err -= dy;
        x += sx;
      }
      if (e2 < dx) {
        err += dx;
        y += sy;
      }
    }
    return points;
  }

  function shapeConstraint(tool, start, end, shiftKey) {
    let ex = end.x;
    let ey = end.y;
    if (!shiftKey) return { x: ex, y: ey };
    const dx = ex - start.x;
    const dy = ey - start.y;
    if (tool === "line") {
      if (Math.abs(dx) > Math.abs(dy) * 2) ey = start.y;
      else if (Math.abs(dy) > Math.abs(dx) * 2) ex = start.x;
      else {
        const d = Math.min(Math.abs(dx), Math.abs(dy));
        ex = start.x + Math.sign(dx) * d;
        ey = start.y + Math.sign(dy) * d;
      }
    } else {
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      ex = start.x + Math.sign(dx || 1) * d;
      ey = start.y + Math.sign(dy || 1) * d;
    }
    return { x: ex, y: ey };
  }

  function shapePixels(tool, start, end, shiftKey) {
    const project = state.project;
    if (!project) return [];
    const W = project.width;
    const H = project.height;
    const constrained = shapeConstraint(tool, start, end, shiftKey);
    const ex = clamp(constrained.x, 0, W - 1);
    const ey = clamp(constrained.y, 0, H - 1);
    const points = [];
    if (tool === "line") {
      const line = bresenham(start.x, start.y, ex, ey);
      const size = state.brush;
      const begin = -Math.floor((size - 1) / 2);
      const seen = new Set();
      for (const [lx, ly] of line) {
        for (let by = 0; by < size; by++) {
          for (let bx = 0; bx < size; bx++) {
            const x = lx + begin + bx;
            const y = ly + begin + by;
            if (x < 0 || y < 0 || x >= W || y >= H) continue;
            for (const [mx, my] of mirrorPositions(x, y)) {
              const key = mx + "," + my;
              if (!seen.has(key)) {
                seen.add(key);
                points.push([mx, my]);
              }
            }
          }
        }
      }
    } else if (tool === "rect") {
      const x0 = Math.min(start.x, ex);
      const x1 = Math.max(start.x, ex);
      const y0 = Math.min(start.y, ey);
      const y1 = Math.max(start.y, ey);
      const seen = new Set();
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          for (const [mx, my] of mirrorPositions(x, y)) {
            const key = mx + "," + my;
            if (!seen.has(key)) {
              seen.add(key);
              points.push([mx, my]);
            }
          }
        }
      }
    } else if (tool === "ellipse") {
      const x0 = Math.min(start.x, ex);
      const x1 = Math.max(start.x, ex);
      const y0 = Math.min(start.y, ey);
      const y1 = Math.max(start.y, ey);
      const rx = Math.max(0.5, (x1 - x0) / 2);
      const ry = Math.max(0.5, (y1 - y0) / 2);
      const ccx = (x0 + x1) / 2;
      const ccy = (y0 + y1) / 2;
      const seen = new Set();
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const nx = (x - ccx) / rx;
          const ny = (y - ccy) / ry;
          if (nx * nx + ny * ny > 1) continue;
          for (const [mx, my] of mirrorPositions(x, y)) {
            const key = mx + "," + my;
            if (!seen.has(key)) {
              seen.add(key);
              points.push([mx, my]);
            }
          }
        }
      }
    }
    return points;
  }

  function floodFill(x, y) {
    const project = state.project;
    if (!project) return false;
    const { width, height } = project;
    const data = project.layers[state.activeLayer];
    const targetIndex = (y * width + x) * 4;
    const target = [data[targetIndex], data[targetIndex + 1], data[targetIndex + 2], data[targetIndex + 3]];
    const fill = parseColor(state.color);
    const fillRgba = [fill[0], fill[1], fill[2], 255];
    if (
      target[0] === fillRgba[0] &&
      target[1] === fillRgba[1] &&
      target[2] === fillRgba[2] &&
      target[3] === 255
    ) {
      return false;
    }
    const stack = [x, y];
    const seen = new Uint8Array(width * height);
    let changed = false;
    while (stack.length) {
      const py = stack.pop();
      const px = stack.pop();
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const flat = py * width + px;
      if (seen[flat]) continue;
      seen[flat] = 1;
      const i = flat * 4;
      if (data[i] !== target[0] || data[i + 1] !== target[1] || data[i + 2] !== target[2] || data[i + 3] !== target[3]) {
        continue;
      }
      if (writePixel(data, width, height, px, py, fillRgba, false)) changed = true;
      stack.push(px + 1, py, px - 1, py, px, py + 1, px, py - 1);
    }
    if (changed) invalidateLayer(state.activeLayer);
    return changed;
  }

  function samplePixel(x, y) {
    const project = state.project;
    if (!project) return null;
    for (let z = project.layers.length - 1; z >= 0; z--) {
      const i = (y * project.width + x) * 4;
      const data = project.layers[z];
      if (data[i + 3] > 0) return rgbToHex(data[i], data[i + 1], data[i + 2]);
    }
    return null;
  }

  function sampleColor(x, y, announce = true) {
    const color = samplePixel(x, y);
    if (!color) {
      if (announce) toast("No ink at that pixel", "error", 1600);
      return;
    }
    setActiveColor(color, { remember: true, fromEyedropper: true });
    if (announce) toast("Picked " + color, "ok", 1600);
  }

  /* =========================================================
     Pointer painting
     ========================================================= */

  function updateCoordsDisplay(pixel) {
    if (!pixel) {
      dom.statusCoords.textContent = "X — · Y —";
      dom.paintCoords.textContent = "X — · Y —";
      return;
    }
    dom.statusCoords.textContent = "X " + pad2(pixel.x + 1) + " · Y " + pad2(pixel.y + 1);
    dom.paintCoords.textContent = "X " + pixel.x + " · Y " + pixel.y;
  }

  function updatePreviewForPointer() {
    if (!state.pointer) return;
    const pointer = state.pointer;
    if (!pointer.start) return;
    const end = pointer.end || pointer.start;
    pointer.preview = shapePixels(pointer.effectiveTool || pointer.tool, pointer.start, end, pointer.shift);
    state.paintNeedsRender = true;
    requestPainterRender();
  }

  function beginShape(pointer) {
    pointer.mode = "shape";
    pointer.start = { x: pointer.x, y: pointer.y };
    pointer.end = { x: pointer.x, y: pointer.y };
    pointer.shift = false;
    updatePreviewForPointer();
  }

  function pointerDown(event) {
    if (!state.project || state.pointer) return;
    if (event.pointerType === "mouse" && event.button !== 0 && event.button !== 2) return;
    const pixel = eventCanvasPixel(event);
    if (!pixel) return;
    event.preventDefault();
    dom.paintCanvas.focus({ preventScroll: true });
    state.hover = pixel;
    updateCoordsDisplay(pixel);

    if (event.altKey) {
      sampleColor(pixel.x, pixel.y, true);
      return;
    }

    try {
      dom.paintCanvas.setPointerCapture(event.pointerId);
    } catch (_) {
      /* synthetic pointer or browser without capture */
    }
    let tool = state.tool;
    let erase = false;
    if (event.button === 2) {
      tool = "eraser";
      erase = true;
    } else if (tool === "eyedropper") {
      sampleColor(pixel.x, pixel.y, true);
      state.pointer = null;
      return;
    }

    // Show the pose the painter actually changes, not a playing pose.
    stopAnimation();
    const pointer = {
      pointerId: event.pointerId,
      tool,
      effectiveTool: tool,
      erase,
      x: pixel.x,
      y: pixel.y,
      last: { x: pixel.x, y: pixel.y },
      start: null,
      end: null,
      shift: event.shiftKey,
      mode: "brush",
      preview: [],
      changed: false,
    };

    if (tool === "bucket") {
      const before = pushHistory();
      if (floodFill(pixel.x, pixel.y)) {
        state.pointer = null;
        finalizePaintChange();
      } else {
        if (before) {
          state.undo.pop();
          state.undoBytes -= before.bytes || 0;
          updateHistoryUI();
        }
        state.pointer = null;
      }
      return;
    }

    if (tool === "line" || tool === "rect" || tool === "ellipse") {
      state.pointer = pointer;
      beginShape(pointer);
      return;
    }

    pushHistory();
    state.pointer = pointer;
    const changed = stampBrush(pixel.x, pixel.y, erase);
    pointer.changed = pointer.changed || changed;
    state.paintNeedsRender = true;
    requestPainterRender();
    state.previewNeedsRender = true;
  }

  function pointerMove(event) {
    if (!state.project) return;
    const pointer = state.pointer;
    if (pointer && pointer.pointerId === event.pointerId) {
      const pixel = eventCanvasPixel(event, true);
      if (!pixel) return;
      pointer.x = pixel.x;
      pointer.y = pixel.y;
      pointer.shift = event.shiftKey || event.buttons === 2;
      if (pointer.mode === "shape") {
        pointer.end = { x: pixel.x, y: pixel.y };
        updatePreviewForPointer();
      } else {
        if (pixel.x !== pointer.last.x || pixel.y !== pointer.last.y) {
          const points = bresenham(pointer.last.x, pointer.last.y, pixel.x, pixel.y);
          for (const [x, y] of points) {
            if (stampBrush(x, y, pointer.erase)) pointer.changed = true;
          }
          pointer.last = { x: pixel.x, y: pixel.y };
          state.paintNeedsRender = true;
          requestPainterRender();
          state.previewNeedsRender = true;
        }
      }
      state.hover = pixel.inside ? pixel : null;
      updateCoordsDisplay(pixel);
      return;
    }

    const hover = eventCanvasPixel(event);
    state.hover = hover;
    updateCoordsDisplay(hover);
    state.paintNeedsRender = true;
    requestPainterRender();
  }

  function pointerUp(event) {
    const pointer = state.pointer;
    if (!pointer || pointer.pointerId !== event.pointerId) return;
    try {
      dom.paintCanvas.releasePointerCapture(event.pointerId);
    } catch (_) {
      /* pointer already released */
    }

    if (pointer.mode === "shape") {
      const points = pointer.preview || [];
      if (points.length) {
        pushHistory();
        const project = state.project;
        const data = project.layers[state.activeLayer];
        const rgba = parseColor(state.color);
        for (const [x, y] of points) {
          writePixel(data, project.width, project.height, x, y, rgba, pointer.erase);
        }
        invalidateLayer(state.activeLayer);
        pointer.changed = true;
      }
    }

    const changed = pointer.changed;
    state.pointer = null;
    state.hover = eventCanvasPixel(event);
    if (changed) finalizePaintChange();
  }

  function pointerCancel(event) {
    const pointer = state.pointer;
    if (!pointer || pointer.pointerId !== event.pointerId) return;

    // Brush pixels are written as the contact moves. Keep them as a single
    // undoable stroke, but discard uncommitted shape previews.
    state.pointer = null;
    state.hover = null;
    updateCoordsDisplay(null);
    if (pointer.mode === "brush" && pointer.changed) finalizePaintChange();
    else {
      state.paintNeedsRender = true;
      requestPainterRender();
    }
  }

  function finalizePaintChange() {
    const project = state.project;
    if (!project) return;
    refreshStats();
    updateLayerThumb(state.activeLayer);
    state.paintNeedsRender = true;
    requestPainterRender();
    state.previewNeedsRender = true;
    markChanged();
  }

  function pointerLeave(event) {
    if (state.pointer) return;
    if (event.relatedTarget && dom.paintCanvas.contains(event.relatedTarget)) return;
    state.hover = null;
    updateCoordsDisplay(null);
    state.paintNeedsRender = true;
    requestPainterRender();
  }

  /* =========================================================
     Layer list events and new project + menus live below
     ========================================================= */

  /* =========================================================
     Menus, dialogs and inspector
     ========================================================= */

  function closeMenus(restoreFocus = false) {
    if (!state.openMenu) return;
    const { trigger, menu } = state.openMenu;
    menu.hidden = true;
    trigger.setAttribute("aria-expanded", "false");
    state.openMenu = null;
    if (restoreFocus) trigger.focus({ preventScroll: true });
  }

  function openMenu(trigger, menu) {
    if (!trigger || !menu) return;
    closeMenus(false);
    closeInspector(false);
    menu.hidden = false;
    trigger.setAttribute("aria-expanded", "true");
    state.openMenu = { trigger, menu };
    requestAnimationFrame(() => {
      const first = menu.querySelector(".menu-item");
      if (first) first.focus({ preventScroll: true });
    });
  }

  function toggleMenu(trigger, menu) {
    if (state.openMenu && state.openMenu.menu === menu) closeMenus(true);
    else openMenu(trigger, menu);
  }

  function setupMenu(trigger, menu) {
    trigger.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleMenu(trigger, menu);
    });
    menu.addEventListener("keydown", (event) => {
      const items = Array.from(menu.querySelectorAll(".menu-item:not(:disabled)"));
      if (!items.length) return;
      const index = items.indexOf(document.activeElement);
      if (event.key === "ArrowDown") {
        event.preventDefault();
        event.stopPropagation();
        items[(index + 1 + items.length) % items.length].focus();
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        items[(index - 1 + items.length) % items.length].focus();
      } else if (event.key === "Home") {
        event.preventDefault();
        items[0].focus();
      } else if (event.key === "End") {
        event.preventDefault();
        items[items.length - 1].focus();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeMenus(true);
      } else if (event.key === "Tab") {
        closeMenus(false);
      }
    });
  }

  function setupMenus() {
    setupMenu(dom.samplesBtn, dom.samplesMenu);
    setupMenu(dom.exportBtn, dom.exportMenu);
    setupMenu(dom.overflowBtn, dom.overflowMenu);

    document.addEventListener(
      "pointerdown",
      (event) => {
        if (!state.openMenu) return;
        const { trigger, menu } = state.openMenu;
        if (menu.contains(event.target) || trigger.contains(event.target)) return;
        closeMenus(false);
      },
      true
    );

    document.querySelectorAll("[data-sample]").forEach((button) => {
      button.addEventListener("click", () => {
        closeMenus();
        loadSampleById(button.dataset.sample);
      });
    });

    document.querySelectorAll("[data-export]").forEach((button) => {
      button.addEventListener("click", () => {
        const kind = button.dataset.export;
        closeMenus();
        if (kind === "png") exportSliceStrip();
        else if (kind === "viewer") exportViewer();
        else if (kind === "ss") exportSs();
        else if (kind === "json") saveProjectFile();
      });
    });

    document.querySelectorAll("[data-overflow]").forEach((button) => {
      button.addEventListener("click", () => {
        const action = button.dataset.overflow;
        closeMenus();
        if (action === "new") openNewDialog();
        else if (action === "import") openFilePicker();
        else if (action === "save") saveProjectFile();
        else if (action === "help") openDialog(dom.helpDialog);
      });
    });
  }

  function openDialog(dialog) {
    if (!dialog) return;
    closeMenus();
    if (dialog.open) return;
    dialog.showModal();
  }

  function setupDialogs() {
    document.querySelectorAll("dialog").forEach((dialog) => {
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog) dialog.close();
      });
    });

    document.addEventListener("click", (event) => {
      const closer = event.target.closest("[data-close]");
      if (!closer) return;
      const dialog = closer.closest("dialog");
      if (dialog) dialog.close();
    });

    dom.confirmOkBtn.addEventListener("click", () => {
      const resolve = state.pendingConfirmResolve;
      state.pendingConfirmResolve = null;
      dom.confirmDialog.close();
      if (resolve) resolve(true);
    });

    dom.confirmDialog.addEventListener("close", () => {
      const resolve = state.pendingConfirmResolve;
      state.pendingConfirmResolve = null;
      if (resolve) resolve(false);
    });

    dom.newForm.addEventListener("submit", submitNewProject);
    document.querySelectorAll(".preset-chip").forEach((button) => {
      button.addEventListener("click", () => {
        const values = button.dataset.preset.split(",").map(Number);
        dom.newWidth.value = values[0];
        dom.newDepth.value = values[1];
        dom.newSlices.value = values[2];
        syncPresetSelection();
      });
    });
    [dom.newWidth, dom.newDepth, dom.newSlices].forEach((input) => {
      input.addEventListener("input", syncPresetSelection);
    });

    setupVolumeDialog();
    setupImportDialog();
  }

  function syncPresetSelection() {
    document.querySelectorAll(".preset-chip").forEach((button) => {
      const [w, d, s] = button.dataset.preset.split(",");
      const match =
        Number(dom.newWidth.value) === Number(w) &&
        Number(dom.newDepth.value) === Number(d) &&
        Number(dom.newSlices.value) === Number(s);
      button.classList.toggle("is-selected", match);
    });
  }

  function askConfirm(options = {}) {
    if (state.pendingConfirmResolve) {
      const previous = state.pendingConfirmResolve;
      state.pendingConfirmResolve = null;
      previous(false);
    }
    dom.confirmTitle.textContent = options.title || "Replace this object?";
    dom.confirmCopy.textContent =
      options.message ||
      "Your current slices will be replaced. Download the project first if you want to keep a copy.";
    dom.confirmOkBtn.textContent = options.okLabel || "Replace object";
    dom.confirmCancelBtn.textContent = options.cancelLabel || "Cancel";
    openDialog(dom.confirmDialog);
    setTimeout(() => dom.confirmCancelBtn.focus({ preventScroll: true }), 0);
    return new Promise((resolve) => {
      state.pendingConfirmResolve = resolve;
    });
  }

  function confirmProjectReplacement(title, okLabel) {
    if (!state.project || state.pristine) return Promise.resolve(true);
    return askConfirm({
      title,
      message: "This replaces “" + projectNameSafe(state.project) +
        "” and its undo history. Cancel and download the current project if you want to keep it.",
      okLabel,
    });
  }

  function openNewDialog() {
    closeMenus();
    if (dom.newDialog.open) return;
    dom.newName.value = "Untitled Object";
    dom.newWidth.value = "32";
    dom.newDepth.value = "32";
    dom.newSlices.value = "32";
    syncPresetSelection();
    openDialog(dom.newDialog);
    setTimeout(() => {
      dom.newName.focus({ preventScroll: true });
      dom.newName.select();
    }, 30);
  }

  async function submitNewProject(event) {
    event.preventDefault();
    if (dom.confirmDialog.open) return;
    const name = dom.newName.value.trim() || "Untitled Object";
    const width = clampInt(dom.newWidth.value, 8, MAX_DIM, 32);
    const depth = clampInt(dom.newDepth.value, 8, MAX_DIM, 32);
    const slices = clampInt(dom.newSlices.value, 1, MAX_LAYERS, 24);
    if (!(await confirmProjectReplacement("Start a new project?", "Create new project"))) return;
    if (!dom.newDialog.open) return;
    const project = createBlankProject(name, width, depth, slices);
    dom.newDialog.close();
    setProject(project, {
      activeLayer: 0,
      pristine: true,
      resetView: true,
      persist: true,
      saveNow: true,
    });
    if (isSmallViewport()) setMobileView("paint", { focus: false });
    toast("New " + width + " × " + depth + " × " + slices + " stack ready");
  }

  function openVolumeDialog() {
    if (!state.project) return;
    closeMenus();
    if (dom.volumeDialog.open) return;
    closeInspector(false);
    const maxW = Math.min(64, state.project.width);
    const maxD = Math.min(64, state.project.height);
    dom.volWidth.max = String(maxW);
    dom.volDepth.max = String(maxD);
    dom.volWidth.value = String(clamp(14, 1, maxW));
    dom.volDepth.value = String(clamp(14, 1, maxD));
    dom.volHeight.value = "10";
    dom.volumeCurrentLabel.textContent = "z" + (state.activeLayer + 1);
    dom.volumeForm.querySelectorAll('input[name="shape"]').forEach((input) => {
      input.checked = input.value === "cube";
    });
    dom.volumeForm.querySelectorAll('input[name="placement"]').forEach((input) => {
      input.checked = input.value === "ground";
    });
    dom.volumePreserve.checked = true;
    document.querySelectorAll(".shape-card").forEach((card) => {
      card.classList.toggle("is-selected", card.querySelector("input").value === "cube");
    });
    updateVolumePreview();
    openDialog(dom.volumeDialog);
  }

  function setupVolumeDialog() {
    const syncOutputs = () => updateVolumePreview();
    [dom.volWidth, dom.volDepth, dom.volHeight].forEach((input) => {
      input.addEventListener("input", syncOutputs);
    });
    dom.volumePreserve.addEventListener("change", syncOutputs);
    dom.volumeForm.querySelectorAll('input[name="shape"]').forEach((input) => {
      input.addEventListener("change", () => {
        document.querySelectorAll(".shape-card").forEach((card) => {
          card.classList.toggle("is-selected", card.querySelector("input").checked);
        });
        syncOutputs();
      });
    });
    dom.volumeForm.querySelectorAll('input[name="placement"]').forEach((input) => {
      input.addEventListener("change", syncOutputs);
    });
    dom.volumeForm.addEventListener("submit", submitVolume);
  }

  function updateVolumePreview() {
    if (!state.project) return;
    const width = clampInt(dom.volWidth.value, 1, Number(dom.volWidth.max), 14);
    const depth = clampInt(dom.volDepth.value, 1, Number(dom.volDepth.max), 14);
    const height = clampInt(dom.volHeight.value, 1, 64, 10);
    dom.volWidthOut.textContent = String(width);
    dom.volDepthOut.textContent = String(depth);
    dom.volHeightOut.textContent = String(height);
    const shapeInput = dom.volumeForm.querySelector('input[name="shape"]:checked');
    const shape = shapeInput ? shapeInput.value : "cube";
    const labels = { cube: "cube", sphere: "sphere", cylinder: "cylinder", cone: "cone" };
    const placement = dom.volumeForm.querySelector('input[name="placement"]:checked');
    const atCurrent = placement && placement.value === "current";
    const preserve = dom.volumePreserve.checked;
    dom.volumeCurrentLabel.textContent = "z" + (state.activeLayer + 1);
    dom.volumeNote.textContent =
      width + " × " + depth + " × " + height + " " + labels[shape] +
      (atCurrent ? " from slice z" + (state.activeLayer + 1) : " at the ground") +
      ". " +
      (preserve ? "Empty pixels only; preserve is on." : "Existing pixels in the path will be overwritten.");
  }

  function generatePrimitive(shape, width, depth, height, color) {
    const volume = new VoxelVolume(width, depth, height);
    const cx = width / 2;
    const cy = depth / 2;
    const cz = height / 2;
    const rx = Math.max(0.5, width / 2);
    const ry = Math.max(0.5, depth / 2);
    const rz = Math.max(0.5, height / 2);
    for (let z = 0; z < height; z++) {
      for (let y = 0; y < depth; y++) {
        for (let x = 0; x < width; x++) {
          const nx = (x + 0.5 - cx) / rx;
          const ny = (y + 0.5 - cy) / ry;
          const nz = (z + 0.5 - cz) / rz;
          let solid = false;
          if (shape === "cube") {
            solid = true;
          } else if (shape === "sphere") {
            solid = nx * nx + ny * ny + nz * nz <= 1.02;
          } else if (shape === "cylinder") {
            solid = nx * nx + ny * ny <= 1.02;
          } else if (shape === "cone") {
            const factor = height <= 1 ? 1 : 1 - z / height;
            solid = nx * nx + ny * ny <= factor * factor * 1.02 && factor > 0.02;
          }
          if (solid) volume.set(x, y, z, color);
        }
      }
    }
    volume.shade({ x: -0.55, y: -0.64, z: 0.82 }, 0.44);

    // The top layer of a generated solid is what the eye reads first. Give the
    // exposed top a soft domed key light so spheres and cylinders don't flatten
    // into single-colour silhouettes.
    const ccx = width / 2;
    const ccy = depth / 2;
    const denom = Math.max(width, depth) / 2;
    for (let z = 0; z < height; z++) {
      for (let y = 0; y < depth; y++) {
        for (let x = 0; x < width; x++) {
          if (!volume.solid(x, y, z)) continue;
          if (volume.solid(x, y, z + 1)) continue;
          const nx = (x + 0.5 - ccx) / denom;
          const ny = (y + 0.5 - ccy) / denom;
          const hx = nx + 0.23;
          const hy = ny + 0.27;
          const distance = Math.min(1.35, Math.hypot(hx, hy * 1.08) / 1.35);
          const amount = 0.24 * (1 - distance * distance) - 0.035;
          const i = volume.index(x, y, z);
          const tone = parseColor(shadeColor(rgbToHex(volume.data[i], volume.data[i + 1], volume.data[i + 2]), clamp(amount, -0.4, 0.26)));
          volume.data[i] = tone[0];
          volume.data[i + 1] = tone[1];
          volume.data[i + 2] = tone[2];
        }
      }
    }
    return volume;
  }

  function submitVolume(event) {
    event.preventDefault();
    const project = state.project;
    if (!project) return;
    const shapeInput = dom.volumeForm.querySelector('input[name="shape"]:checked');
    const shape = shapeInput ? shapeInput.value : "cube";
    const width = clampInt(dom.volWidth.value, 1, Math.min(64, project.width), 14);
    const depth = clampInt(dom.volDepth.value, 1, Math.min(64, project.height), 14);
    const height = clampInt(dom.volHeight.value, 1, 64, 10);
    const placement = dom.volumeForm.querySelector('input[name="placement"]:checked');
    const base = placement && placement.value === "current" ? state.activeLayer : 0;
    if (base + height > MAX_LAYERS) {
      toast("Not enough headroom above this slice. Lower the volume height or move down the stack.", "error", 4200);
      return;
    }

    const volume = generatePrimitive(shape, width, depth, height, state.color);
    const offsetX = Math.floor((project.width - width) / 2);
    const offsetY = Math.floor((project.height - depth) / 2);
    const preserve = dom.volumePreserve.checked;

    let willChange = false;
    outer: for (let z = 0; z < height; z++) {
      for (let y = 0; y < depth; y++) {
        for (let x = 0; x < width; x++) {
          const vi = volume.index(x, y, z);
          if (volume.data[vi + 3] === 0) continue;
          const dz = base + z;
          const dx = offsetX + x;
          const dy = offsetY + y;
          if (dx < 0 || dy < 0 || dx >= project.width || dy >= project.height) continue;
          if (preserve && dz < project.layers.length) {
            const di = (dy * project.width + dx) * 4;
            if (project.layers[dz][di + 3] > 0) continue;
          }
          willChange = true;
          break outer;
        }
      }
    }
    if (!willChange) {
      toast("That volume would not change any pixels.", "error", 2600);
      return;
    }

    pushHistory();
    while (project.layers.length < base + height) {
      project.layers.push(makeEmptyLayer(project.width, project.height));
      state.layerCanvases.push(null);
    }
    for (let z = 0; z < height; z++) {
      const dest = project.layers[base + z];
      for (let y = 0; y < depth; y++) {
        for (let x = 0; x < width; x++) {
          const vi = volume.index(x, y, z);
          if (volume.data[vi + 3] === 0) continue;
          const dx = offsetX + x;
          const dy = offsetY + y;
          if (dx < 0 || dy < 0 || dx >= project.width || dy >= project.height) continue;
          const di = (dy * project.width + dx) * 4;
          if (preserve && dest[di + 3] > 0) continue;
          dest[di] = volume.data[vi];
          dest[di + 1] = volume.data[vi + 1];
          dest[di + 2] = volume.data[vi + 2];
          dest[di + 3] = volume.data[vi + 3];
        }
      }
    }

    state.activeLayer = clamp(base + height - 1, 0, project.layers.length - 1);
    invalidateLayer(state.activeLayer);
    rebuildLayerCaches();
    dom.volumeDialog.close();
    refreshStats();
    renderLayerList({ scrollActive: true });
    syncLayerHeader();
    state.paintNeedsRender = true;
    requestPainterRender();
    state.previewNeedsRender = true;
    guardAutoSpin();
    markChanged({ saveDelay: 900 });
    toast(shape.charAt(0).toUpperCase() + shape.slice(1) + " volume added");
  }

  function openInspector() {
    if (!isDrawerBreakpoint()) return;
    closeMenus(false);
    state.inspectorOpen = true;
    dom.inspector.classList.add("is-open");
    dom.inspectorBackdrop.hidden = false;
    dom.inspectorToggle.setAttribute("aria-expanded", "true");
    requestAnimationFrame(() => {
      scrollActiveLayerIntoView();
      dom.inspectorClose.focus({ preventScroll: true });
    });
  }

  function closeInspector(restoreFocus = true) {
    if (!state.inspectorOpen) {
      dom.inspector.classList.remove("is-open");
      dom.inspectorBackdrop.hidden = true;
      dom.inspectorToggle.setAttribute("aria-expanded", "false");
      return;
    }
    state.inspectorOpen = false;
    dom.inspector.classList.remove("is-open");
    dom.inspectorBackdrop.hidden = true;
    dom.inspectorToggle.setAttribute("aria-expanded", "false");
    if (restoreFocus) dom.inspectorToggle.focus({ preventScroll: true });
  }

  function setMobileView(view, options = {}) {
    if (view !== "paint") view = "preview";
    state.mobileView = view;
    dom.stage.dataset.mobileView = view;
    const previewActive = view === "preview";
    dom.mobilePreviewBtn.classList.toggle("is-active", previewActive);
    dom.mobilePaintBtn.classList.toggle("is-active", !previewActive);
    dom.mobilePreviewBtn.setAttribute("aria-selected", previewActive ? "true" : "false");
    dom.mobilePaintBtn.setAttribute("aria-selected", previewActive ? "false" : "true");
    requestAnimationFrame(() => {
      if (view === "paint") fitPainter();
      else resizePreviewCanvas();
      if (options.focus) dom.paintCanvas.focus({ preventScroll: true });
    });
  }

  /* =========================================================
     Samples
     ========================================================= */

  async function loadSampleById(id, force = false) {
    const sample = SAMPLES[id];
    if (!sample) return;
    if (!force && !(await confirmProjectReplacement("Load " + sample.label + "?", "Load sample"))) return;
    try {
      const project = sample.build();
      setProject(project, {
        activeLayer: clamp(SAMPLE_ACTIVE[id] ?? Math.floor(project.layers.length / 2), 0, project.layers.length - 1),
        pristine: true,
        view: SAMPLE_VIEW[id],
        persist: true,
      });
      if (isSmallViewport()) setMobileView("preview", { focus: false });
      toast("Loaded “" + projectNameSafe(project) + "”");
    } catch (error) {
      console.error(error);
      toast("Could not build that sample.", "error");
    }
  }

  /* =========================================================
     Import / export
     ========================================================= */

  function loadImageUri(uri) {
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.decoding = "async";
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("Image could not be decoded"));
      image.src = uri;
    });
  }

  function loadImageFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const image = new Image();
      image.decoding = "async";
      image.onload = () => resolve({ image, url });
      image.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Image could not be decoded"));
      };
      image.src = url;
    });
  }

  function openFilePicker() {
    closeMenus();
    dom.fileInput.value = "";
    dom.fileInput.click();
  }

  async function handlePickedFile(file) {
    if (!file) return;
    const name = file.name.toLowerCase();
    if (name.endsWith(".ss")) {
      await importSs(file);
      return;
    }
    if (name.endsWith(".json") || name.endsWith(".stack")) {
      await importProjectFile(file);
      return;
    }
    if (file.type === "image/png" || name.endsWith(".png")) {
      await beginPngImport(file);
      return;
    }
    toast("Choose a PNG slice strip, a .stack JSON project, or an SS asset.", "error", 3600);
  }

  function guessSliceCount(width, height) {
    if (!width || !height) return 1;
    const preferred = clamp(Math.round(width / height), 1, 128);
    if (width % preferred === 0) return preferred;
    let best = 1;
    let bestDistance = Infinity;
    const limit = Math.min(128, width);
    for (let count = 1; count <= limit; count++) {
      if (width % count !== 0) continue;
      const sliceWidth = width / count;
      const distance = Math.abs(sliceWidth - height);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = count;
      }
    }
    return best;
  }

  function clearPendingImport() {
    if (state.pendingImport && state.pendingImport.url) {
      URL.revokeObjectURL(state.pendingImport.url);
    }
    state.pendingImport = null;
    dom.importConfirmBtn.disabled = true;
    dom.importConfirmBtn.innerHTML = '<svg class="icon"><use href="#i-import"></use></svg>Import slices';
  }

  async function beginPngImport(file) {
    if (file.size > 40 * 1024 * 1024) {
      toast("That PNG is too large to import here.", "error", 3800);
      return;
    }
    try {
      clearPendingImport();
      const loaded = await loadImageFile(file);
      const image = loaded.image;
      if (image.width < 1 || image.height < 1) throw new Error("Empty image");
      if (image.width > 16384 || image.height > 1024 || image.width * image.height > 32_000_000) {
        throw new Error("The strip dimensions are too large for this editor");
      }
      const guess = guessSliceCount(image.width, image.height);
      state.pendingImport = {
        image,
        url: loaded.url,
        filename: file.name,
        width: image.width,
        height: image.height,
      };
      dom.importFilename.textContent = file.name;
      dom.importPixels.textContent = image.width + " × " + image.height;
      dom.importSlots.textContent = String(guess);
      dom.importCount.value = String(guess);
      dom.importRemoveBg.checked = false;
      updateImportValidation();
      openDialog(dom.importDialog);
      setTimeout(() => {
        dom.importCount.focus({ preventScroll: true });
        dom.importCount.select();
      }, 40);
    } catch (error) {
      console.error(error);
      toast(error.message || "Could not read that PNG.", "error", 3800);
    }
  }

  function drawImportPreview() {
    const pending = state.pendingImport;
    if (!pending) return;
    const image = pending.image;
    const canvas = dom.importPreviewCanvas;
    const scale = Math.max(0.01, Math.min(1.6, 620 / image.width, 250 / image.height));
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);

    const count = clampInt(dom.importCount.value, 1, 128, 1);
    if (image.width % count === 0) {
      const sliceW = image.width / count;
      const step = (sliceW / image.width) * canvas.width;
      if (step >= 3) {
        ctx.fillStyle = "rgba(215, 255, 91, 0.34)";
        for (let z = 1; z < count; z++) {
          ctx.fillRect(Math.round(step * z), 0, 1, canvas.height);
        }
      }
    }
  }

  function updateImportValidation() {
    const pending = state.pendingImport;
    if (!pending) {
      dom.importConfirmBtn.disabled = true;
      return;
    }
    const count = clampInt(dom.importCount.value, 1, 128, 1);
    const sliceWidth = pending.width / count;
    const validWidth = pending.width % count === 0;
    const validDims =
      validWidth &&
      sliceWidth >= 1 &&
      sliceWidth <= MAX_DIM &&
      pending.height <= MAX_DIM;
    dom.importWarning.hidden = validDims;
    if (!validDims) {
      const message = dom.importWarning.querySelector("span");
      if (!validWidth) message.textContent = "The sheet width must divide evenly by the slice count.";
      else message.textContent = "Each slice must fit inside the 128 px width and height limits.";
    }
    dom.importReadout.textContent = validWidth
      ? sliceWidth + " × " + pending.height + " px per slice · " + (count === 1 ? "1 layer" : count + " layers")
      : "Invalid slice count for this sheet";
    dom.importConfirmBtn.disabled = !validDims;
    drawImportPreview();
  }

  function setupImportDialog() {
    dom.importCount.addEventListener("input", updateImportValidation);
    dom.importRemoveBg.addEventListener("change", updateImportValidation);
    dom.importForm.addEventListener("submit", submitPngImport);
    dom.importDialog.addEventListener("close", () => {
      if (state.pendingImport) clearPendingImport();
    });
  }

  async function submitPngImport(event) {
    event.preventDefault();
    const pending = state.pendingImport;
    if (!pending || dom.confirmDialog.open || dom.importConfirmBtn.disabled) return;
    const count = clampInt(dom.importCount.value, 1, 128, 1);
    const sliceWidth = pending.width / count;
    if (
      pending.width % count !== 0 ||
      sliceWidth < 1 ||
      sliceWidth > MAX_DIM ||
      pending.height > MAX_DIM
    ) {
      updateImportValidation();
      return;
    }

    dom.importConfirmBtn.disabled = true;
    dom.importConfirmBtn.textContent = "Importing…";
    try {
      const sheet = document.createElement("canvas");
      sheet.width = pending.width;
      sheet.height = pending.height;
      const ctx = sheet.getContext("2d", { willReadFrequently: true });
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(pending.image, 0, 0);

      const layers = [];
      const stripWhite = dom.importRemoveBg.checked;
      for (let z = 0; z < count; z++) {
        const region = ctx.getImageData(z * sliceWidth, 0, sliceWidth, pending.height);
        if (stripWhite) {
          const data = region.data;
          for (let i = 0; i < data.length; i += 4) {
            if (data[i + 3] === 0) continue;
            const r = data[i];
            const g = data[i + 1];
            const b = data[i + 2];
            if (r >= 236 && g >= 236 && b >= 236 && Math.max(r, g, b) - Math.min(r, g, b) <= 14) {
              data[i + 3] = 0;
            }
          }
        }
        layers.push(region.data);
      }

      const rawName = pending.filename.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").trim();
      const name = rawName
        ? rawName.replace(/\b\w/g, (letter) => letter.toUpperCase())
        : "Imported Stack";
      const project = {
        name,
        width: sliceWidth,
        height: pending.height,
        layers,
      };

      if (!(await confirmProjectReplacement("Import this PNG strip?", "Replace with PNG"))) {
        updateImportValidation();
        dom.importConfirmBtn.innerHTML = '<svg class="icon"><use href="#i-import"></use></svg>Import slices';
        return;
      }
      if (!dom.importDialog.open || state.pendingImport !== pending) return;
      clearPendingImport();
      dom.importDialog.close();
      setProject(project, {
        activeLayer: Math.floor((count - 1) * 0.5),
        pristine: false,
        resetView: true,
        persist: true,
      });
      if (isSmallViewport()) setMobileView("preview", { focus: false });
      toast("Imported " + count + " slices · " + sliceWidth + " × " + pending.height + " px");
    } catch (error) {
      console.error(error);
      toast("Could not import that strip.", "error");
      dom.importConfirmBtn.disabled = false;
      dom.importConfirmBtn.innerHTML = '<svg class="icon"><use href="#i-import"></use></svg>Import slices';
    }
  }

  async function decodeProjectLayers(source, width, height, count) {
    const image = await loadImageUri(source);
    if (image.naturalWidth !== width * count || image.naturalHeight !== height) {
      throw new Error("The embedded strip does not match the project dimensions");
    }
    const sheet = document.createElement("canvas");
    sheet.width = width * count;
    sheet.height = height;
    const ctx = sheet.getContext("2d", { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, 0, 0);
    const layers = [];
    for (let z = 0; z < count; z++) {
      layers.push(ctx.getImageData(z * width, 0, width, height).data);
    }
    return layers;
  }

  function validSsMetadata(value) {
    const positiveF32 = n => typeof n === "number" && Number.isFinite(Math.fround(n)) && Math.fround(n) > 0;
    if (!value || !positiveF32(value.layerSpacing) || !positiveF32(value.pixelsPerUnit) ||
        !Array.isArray(value.pivot) || value.pivot.length !== 3 ||
        !value.pivot.every(n => typeof n === "number" && Number.isFinite(Math.fround(n)))) return null;
    return { layerSpacing: value.layerSpacing, pivot: value.pivot.slice(), pixelsPerUnit: value.pixelsPerUnit };
  }

  async function importSs(file) {
    const ss = window.StackformSS;
    if (file.size > ss.MAX_FILE_BYTES) {
      toast("That SS asset is too large.", "error");
      return;
    }
    try {
      const asset = ss.decode(await file.arrayBuffer());
      if (!(await confirmProjectReplacement("Import this SS asset?", "Import asset"))) return;
      const { frameCounts, fps, selected, layerWidth, layerHeight, layerSpacing, pivot, pixelsPerUnit } = asset;
      const poses = frameCounts.map((count, frame) => ({
        layers: Array.from({ length: count }, (_, z) => new Uint8ClampedArray(asset.layer(frame, z))),
        activeLayer: 0,
      }));
      const active = poses[selected];
      poses[selected] = null;
      setProject({
        name: file.name.slice(0, -3) || "Imported asset", width: layerWidth, height: layerHeight,
        layers: active.layers, ss: { layerSpacing, pivot, pixelsPerUnit },
      }, {
        activeLayer: 0, animation: { frames: poses, selected, fps },
        view: { spread: clamp(layerSpacing, 0.3, 2.2) }, pristine: false,
      });
      toast("SS asset imported · " + frameCounts.length + " frame(s)");
    } catch (error) {
      console.error(error);
      toast("Could not import that SS asset.", "error", 4200);
    }
  }

  function exportSs() {
    const project = state.project;
    if (!project) return;
    try {
      const { frames, selected, fps } = state.animation;
      const meta = project.ss || {
        layerSpacing: state.view.spread, pivot: [project.width / 2, project.height / 2, 0], pixelsPerUnit: 1,
      };
      const bytes = window.StackformSS.encode({
        ...meta, layerWidth: project.width, layerHeight: project.height,
        frames: frames.map(frame => (frame || project).layers), selected, fps,
      });
      downloadBlob(new Blob([bytes], { type: "application/octet-stream" }), fileBase() + ".ss");
      toast("SS asset exported · " + frames.length + " frame(s)");
    } catch (error) {
      console.error(error);
      toast("Could not export the SS asset.", "error", 4200);
    }
  }

  async function projectFromStoredData(data) {
    if (!data || typeof data !== "object") throw new Error("This is not a Stackform project");
    if (!data.sheet || typeof data.sheet !== "string") throw new Error("Project has no slice strip");
    const width = clampInt(data.width, 1, MAX_DIM, 0);
    const height = clampInt(data.height, 1, MAX_DIM, 0);
    const count = clampInt(data.count, 1, MAX_LAYERS, 0);
    if (!width || !height || !count) throw new Error("Project dimensions are invalid");
    let animation;
    if (data.animation !== undefined) {
      const clip = data.animation;
      if (!clip || !Array.isArray(clip.frames) || clip.frames.length < 1 || clip.frames.length > MAX_FRAMES ||
          !Number.isInteger(clip.selected) || clip.selected < 0 || clip.selected >= clip.frames.length ||
          clip.frames[clip.selected] !== null) {
        throw new Error("Invalid animation timeline");
      }
      const frames = [];
      for (let index = 0; index < clip.frames.length; index++) {
        if (index === clip.selected) {
          frames.push(null);
          continue;
        }
        const frame = clip.frames[index];
        if (!frame || !Number.isInteger(frame.count) || frame.count < 1 || frame.count > MAX_LAYERS ||
            typeof frame.sheet !== "string" || !frame.sheet.startsWith("data:image/png;base64,")) {
          throw new Error("Invalid animation frame");
        }
        frames.push({
          layers: await decodeProjectLayers(frame.sheet, width, height, frame.count),
          activeLayer: clampInt(frame.activeLayer, 0, frame.count - 1, 0),
        });
      }
      animation = { selected: clip.selected, frames, fps: clampInt(clip.fps, 1, MAX_FPS, DEFAULT_FPS) };
    }
    const layers = await decodeProjectLayers(data.sheet, width, height, count);
    const editor = data.editor && typeof data.editor === "object" ? data.editor : {};
    const view = editor.view && typeof editor.view === "object" ? editor.view : null;
    return {
      animation,
      project: {
        ss: validSsMetadata(data.ss),
        name: String(data.name || "Imported Object").slice(0, 42),
        width,
        height,
        layers,
      },
      editor: {
        activeLayer: clampInt(editor.activeLayer, 0, count - 1, Math.floor((count - 1) / 2)),
        color: normalizeHex(editor.color) || null,
        recent: Array.isArray(editor.recent)
          ? editor.recent.map(normalizeHex).filter(Boolean).slice(0, 9)
          : null,
        view: view
          ? {
              yaw: Number(view.yaw),
              pitch: clamp(Number(view.pitch) || 0.75, 0.35, 1),
              spread: clamp(Number(view.spread) || 1, 0.3, 2.2),
              zoom: clamp(Number(view.zoom) || 1, 0.5, 3),
              floor: view.floor !== false,
              outline: view.outline !== false,
            }
          : null,
      },
    };
  }

  async function importProjectFile(file) {
    if (file.size > MAX_PROJECT_FILE_BYTES) {
      toast("That project file is too large.", "error");
      return;
    }
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const loaded = await projectFromStoredData(data);
      if (!(await confirmProjectReplacement("Import this project?", "Import project"))) return;
      const ok = setProject(loaded.project, {
        activeLayer: loaded.editor.activeLayer,
        animation: loaded.animation,
        view: loaded.editor.view || undefined,
        resetView: !loaded.editor.view,
        pristine: false,
        persist: true,
      });
      if (!ok) throw new Error("Project could not be loaded");
      if (loaded.editor.color) setActiveColor(loaded.editor.color);
      if (loaded.editor.recent) {
        state.recent = loaded.editor.recent.slice();
        renderRecent();
      }
      toast("Project imported · " + loaded.project.layers.length + " slices");
    } catch (error) {
      console.error(error);
      toast("Could not import that project file.", "error", 4200);
    }
  }

  function saveProjectFile() {
    const data = serializeProject();
    if (!data) return;
    closeMenus();
    downloadText(JSON.stringify(data, null, 2), fileBase() + ".stack.json", "application/json");
    toast("Project file downloaded");
  }

  function exportSliceStrip() {
    closeMenus();
    const canvas = buildSheetCanvas();
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) {
        toast("Could not encode the slice strip.", "error");
        return;
      }
      downloadBlob(blob, fileBase() + "-slices.png");
      toast("Slice strip exported · " + state.project.layers.length + " × " + state.project.width + " × " + state.project.height + " px");
    }, "image/png");
  }

  function exportViewer() {
    closeMenus();
    const html = buildViewerHtml();
    if (!html) {
      toast("Could not build the viewer.", "error");
      return;
    }
    downloadText(html, fileBase() + "-viewer.html", "text/html");
    toast("Standalone viewer exported");
  }

  function buildViewerHtml() {
    const project = state.project;
    if (!project) return "";
    const sheet = buildSheetCanvas();
    if (!sheet) return "";
    const title = escapeHtml(projectNameSafe(project));
    const config = {
      sheet: sheet.toDataURL("image/png"),
      width: project.width,
      height: project.height,
      count: project.layers.length,
      view: {
        yaw: Number(state.view.yaw.toFixed(4)),
        pitch: Number(state.view.pitch.toFixed(3)),
        spread: Number(state.view.spread.toFixed(3)),
      },
    };
    if (state.animation.frames.length > 1) {
      config.fps = state.animation.fps;
      config.frames = state.animation.frames.map(frame => frame ? {
        count: frame.layers.length,
        sheet: buildSheetCanvas({ width: project.width, height: project.height, layers: frame.layers }).toDataURL("image/png"),
      } : { count: config.count, sheet: config.sheet });
      delete config.sheet;
    }
    const configJson = JSON.stringify(config).replace(/</g, "\\u003c");
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#090c10">
<meta name="description" content="${title} — a sprite-stacking object made with Stackform.">
<title>${title} — Stackform viewer</title>
<style>
:root{--ink:#f4f1e8;--muted:#93a0ae;--dim:#687482;--accent:#d7ff5b;--line:rgba(255,255,255,.1)}
*{box-sizing:border-box}
html,body{height:100%}
body{margin:0;overflow:hidden;background:#090c10;color:var(--ink);font-family:"Space Grotesk",ui-sans-serif,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.scene{position:relative;height:100dvh;overflow:hidden;isolation:isolate;background:radial-gradient(circle at 50% 38%,rgba(215,255,91,.09),transparent 44%),radial-gradient(circle at 50% 116%,rgba(255,122,92,.06),transparent 55%),#151b23}
.scene::before{content:"";position:absolute;inset:0;z-index:0;background-image:radial-gradient(rgba(255,255,255,.14) .7px,transparent .8px);background-size:15px 15px;opacity:.45;mask-image:radial-gradient(circle at 50% 50%,#000 0%,rgba(0,0,0,.55) 48%,transparent 82%);pointer-events:none}
.scene::after{content:"";position:absolute;inset:0;z-index:1;background:radial-gradient(circle at 50% 50%,transparent 36%,rgba(4,6,9,.32) 100%);pointer-events:none}
#viewer{position:absolute;inset:0;z-index:2;display:block;width:100%;height:100%;image-rendering:pixelated;cursor:grab;touch-action:none}
#viewer.is-dragging{cursor:grabbing}
header{position:absolute;z-index:3;top:27px;left:30px;max-width:calc(100% - 60px);pointer-events:none}
.brand{display:flex;align-items:center;gap:8px;color:var(--accent);font:600 9px/1 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:.16em;text-transform:uppercase}
.brand svg{width:22px;height:22px;display:block;filter:drop-shadow(0 2px 10px rgba(215,255,91,.17))}
h1{margin:14px 0 5px;font-size:clamp(25px,4vw,47px);font-weight:600;letter-spacing:-.045em;line-height:1;color:var(--ink)}
.sub{margin:0;color:var(--dim);font:9px/1.5 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:.08em;text-transform:uppercase}
.credit{position:absolute;z-index:3;top:31px;right:30px;color:#5d6875;font:8px/1 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:.14em;text-transform:uppercase;pointer-events:none}
.hint{position:absolute;z-index:3;left:30px;bottom:27px;display:flex;align-items:center;gap:8px;color:#6a7684;font:8px/1.3 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:.08em;text-transform:uppercase;pointer-events:none}
.hint::before{content:"";width:5px;height:5px;border-radius:50%;background:var(--accent);box-shadow:0 0 9px rgba(215,255,91,.5)}
.controls{position:absolute;z-index:4;right:24px;bottom:23px;display:flex;align-items:center;gap:3px;padding:5px;border:1px solid var(--line);border-radius:9px;background:rgba(9,13,18,.7);backdrop-filter:blur(12px);box-shadow:0 18px 45px rgba(0,0,0,.28)}
button{appearance:none;height:30px;padding:0 10px;border:1px solid transparent;border-radius:5px;background:transparent;color:#9ba7b4;font:500 8px/1 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:.06em;text-transform:uppercase;cursor:pointer;transition:background .15s,color .15s,border-color .15s}
button:hover{background:rgba(255,255,255,.055);color:var(--ink)}
button[aria-pressed="true"]{border-color:rgba(215,255,91,.23);background:rgba(215,255,91,.08);color:var(--accent)}
.rule{width:1px;height:16px;margin:0 4px;background:var(--line)}
.zoom-control{display:flex;align-items:center}
.zoom-control button{width:27px;padding:0;font-size:13px}
.zoom-control span{min-width:33px;text-align:center;color:#8a96a5;font:8px/1 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:.02em}
#loading{position:absolute;z-index:5;inset:0;display:grid;place-items:center;color:var(--dim);font:9px/1 ui-monospace,SFMono-Regular,Consolas,monospace;letter-spacing:.16em;text-transform:uppercase;pointer-events:none}
@media(max-width:640px){
 header{top:18px;left:17px;max-width:calc(100% - 34px)}
 h1{font-size:clamp(23px,8vw,38px);margin-top:11px}
 .credit{display:none}
 .hint{left:17px;bottom:75px;font-size:7px}
 .controls{right:10px;left:10px;bottom:13px;justify-content:space-between}
 button{padding:0 7px;font-size:7px}
 .zoom-control button{width:23px}
 .zoom-control span{min-width:26px}
}
</style>
</head>
<body>
<main class="scene">
  <canvas id="viewer" aria-label="Interactive three-dimensional preview of ${title}. Drag to orbit and scroll to zoom."></canvas>
  <header>
    <div class="brand">
      <svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 3 29 9.2 16 15.4 3 9.2 16 3Z" fill="#d7ff5b"/><path d="M16 10.5 29 16.7 16 22.9 3 16.7 16 10.5Z" fill="#f4f1e8"/><path d="M16 18 29 24.2 16 30.4 3 24.2 16 18Z" fill="#6f7c8e"/></svg>
      <span>Stackform</span>
    </div>
    <h1>${title}</h1>
    <p class="sub">${project.width} × ${project.height} footprint · ${config.frames ? `${config.frames.length} frames · ${config.fps} FPS` : `${project.layers.length} slices`}</p>
  </header>
  <div class="credit">Sprite stack viewer</div>
  <div class="hint">Drag to orbit · Scroll to zoom</div>
  <div class="controls">
    ${config.frames ? '<button id="playBtn" type="button">Play animation</button>' : ''}
    <button id="spinBtn" type="button" aria-pressed="true">Pause spin</button>
    <span class="rule" aria-hidden="true"></span>
    <div class="zoom-control">
      <button id="zoomOut" type="button" aria-label="Zoom out">−</button>
      <span id="zoomLabel">1×</span>
      <button id="zoomIn" type="button" aria-label="Zoom in">+</button>
    </div>
    <span class="rule" aria-hidden="true"></span>
    <button id="resetBtn" type="button">Reset</button>
  </div>
  <div id="loading">Unpacking stack</div>
</main>
<script>
(${viewerRuntime.toString()})(${configJson});
</script>
</body>
</html>`;
  }

  function viewerRuntime(config) {
    var canvas = document.getElementById("viewer");
    var ctx = canvas.getContext("2d");
    var out = document.createElement("canvas");
    var outCtx = out.getContext("2d");
    var sheet = document.createElement("canvas");
    var sheetCtx = null;
    var pixels = null;
    var W = Math.max(1, config.width || 1);
    var H = Math.max(1, config.height || 1);
    var COUNT = Math.max(1, config.count || 1);
    var frames = config.frames || [{ count: COUNT, sheet: config.sheet }];
    var frameData = [];
    var frameIndex = -1;
    var clipStart = null;
    var playing = false;
    var maxCount = frames.reduce(function (max, frame) { return Math.max(max, frame.count); }, 1);
    var playBtn = document.getElementById("playBtn");
    var initialView = config.view || {};
    var yaw = Number.isFinite(Number(initialView.yaw)) ? Number(initialView.yaw) : -0.68;
    var pitch = Math.max(0.35, Math.min(1, Number(initialView.pitch) || 0.7));
    var spacing = Math.max(0.3, Math.min(2.2, Number(initialView.spread) || 1.3));
    var zoom = 1;
    var startYaw = yaw;
    var startPitch = pitch;
    var motionPreference = window.matchMedia("(prefers-reduced-motion: reduce)");
    var spin = !motionPreference.matches;
    var loaded = false;
    var dragging = false;
    var drag = null;
    var needs = true;
    var lastFrame = 0;
    var layerBounds = [];
    var spinBtn = document.getElementById("spinBtn");
    var zoomLabel = document.getElementById("zoomLabel");
    var loading = document.getElementById("loading");
    var TAU = Math.PI * 2;

    function clamp(value, min, max) {
      return Math.max(min, Math.min(max, value));
    }

    function setSpin(on) {
      spin = on;
      spinBtn.textContent = on ? "Pause spin" : "Spin";
      spinBtn.setAttribute("aria-pressed", on ? "true" : "false");
      needs = true;
    }

    function resizeCanvas() {
      var rect = canvas.getBoundingClientRect();
      var nextW = Math.max(1, Math.floor(rect.width));
      var nextH = Math.max(1, Math.floor(rect.height));
      if (canvas.width !== nextW || canvas.height !== nextH) {
        canvas.width = nextW;
        canvas.height = nextH;
      }
      needs = true;
    }

    function computeLayerBounds() {
      var image = sheetCtx.getImageData(0, 0, sheet.width, sheet.height);
      pixels = image.data;
      layerBounds = [];
      var sheetWidth = W * COUNT;
      for (var z = 0; z < COUNT; z++) {
        var minX = W;
        var maxX = -1;
        var minY = H;
        var maxY = -1;
        for (var y = 0; y < H; y++) {
          var row = y * sheetWidth + z * W;
          for (var x = 0; x < W; x++) {
            if (pixels[(row + x) * 4 + 3] === 0) continue;
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
        layerBounds.push(maxX < 0 ? null : { minX: minX, maxX: maxX, minY: minY, maxY: maxY });
      }
    }

    function rasterize(artWidth, artHeight, centerX, baseY) {
      var image = outCtx.createImageData(artWidth, artHeight);
      var buffer = image.data;
      var cos = Math.cos(yaw);
      var sin = Math.sin(yaw);
      var sourceCenterX = (W - 1) * 0.5;
      var sourceCenterY = (H - 1) * 0.5;
      var sheetWidth = W * COUNT;

      for (var z = 0; z < COUNT; z++) {
        var bounds = layerBounds[z];
        if (!bounds) continue;
        var layerY = baseY - Math.round(z * spacing);
        var x0 = bounds.minX - sourceCenterX - 0.5;
        var x1 = bounds.maxX - sourceCenterX + 0.5;
        var y0 = bounds.minY - sourceCenterY - 0.5;
        var y1 = bounds.maxY - sourceCenterY + 0.5;
        var corners = [
          [x0, y0],
          [x1, y0],
          [x0, y1],
          [x1, y1],
        ];
        var minX = Infinity;
        var maxX = -Infinity;
        var minY = Infinity;
        var maxY = -Infinity;
        for (var c = 0; c < 4; c++) {
          var lx = corners[c][0];
          var ly = corners[c][1];
          var screenX = centerX + lx * cos - ly * sin;
          var screenY = layerY + (lx * sin + ly * cos) * pitch;
          if (screenX < minX) minX = screenX;
          if (screenX > maxX) maxX = screenX;
          if (screenY < minY) minY = screenY;
          if (screenY > maxY) maxY = screenY;
        }
        var left = Math.max(0, Math.floor(minX) - 1);
        var right = Math.min(artWidth - 1, Math.ceil(maxX) + 1);
        var top = Math.max(0, Math.floor(minY) - 1);
        var bottom = Math.min(artHeight - 1, Math.ceil(maxY) + 1);
        if (left > right || top > bottom) continue;

        for (var sy = top; sy <= bottom; sy++) {
          var v = (sy + 0.5 - layerY) / pitch;
          var row = sy * artWidth;
          for (var sx = left; sx <= right; sx++) {
            var u = sx + 0.5 - centerX;
            var localX = u * cos + v * sin;
            var localY = -u * sin + v * cos;
            var srcX = Math.round(localX + sourceCenterX);
            var srcY = Math.round(localY + sourceCenterY);
            if (srcX < bounds.minX || srcX > bounds.maxX || srcY < bounds.minY || srcY > bounds.maxY) {
              continue;
            }
            var si = (srcY * sheetWidth + z * W + srcX) * 4;
            var sa = pixels[si + 3];
            if (sa === 0) continue;
            var di = (row + sx) * 4;
            if (sa === 255) {
              buffer[di] = pixels[si];
              buffer[di + 1] = pixels[si + 1];
              buffer[di + 2] = pixels[si + 2];
              buffer[di + 3] = 255;
              continue;
            }
            var da = buffer[di + 3];
            if (da === 0) {
              buffer[di] = pixels[si];
              buffer[di + 1] = pixels[si + 1];
              buffer[di + 2] = pixels[si + 2];
              buffer[di + 3] = sa;
              continue;
            }
            var keep = (da * (255 - sa)) / 255;
            var outA = sa + keep;
            if (outA <= 0) continue;
            buffer[di] = (pixels[si] * sa + buffer[di] * keep) / outA;
            buffer[di + 1] = (pixels[si + 1] * sa + buffer[di + 1] * keep) / outA;
            buffer[di + 2] = (pixels[si + 2] * sa + buffer[di + 2] * keep) / outA;
            buffer[di + 3] = outA;
          }
        }
      }

      var outlined = outCtx.createImageData(artWidth, artHeight);
      var dst = outlined.data;
      dst.set(buffer);
      for (var oy = 0; oy < artHeight; oy++) {
        for (var ox = 0; ox < artWidth; ox++) {
          var oi = (oy * artWidth + ox) * 4;
          if (buffer[oi + 3] > 10) continue;
          var touches = false;
          for (var ny = -1; ny <= 1 && !touches; ny++) {
            var yy = oy + ny;
            if (yy < 0 || yy >= artHeight) continue;
            for (var nx = -1; nx <= 1; nx++) {
              var xx = ox + nx;
              if (xx < 0 || xx >= artWidth) continue;
              if (buffer[(yy * artWidth + xx) * 4 + 3] > 10) {
                touches = true;
                break;
              }
            }
          }
          if (!touches) continue;
          dst[oi] = 8;
          dst[oi + 1] = 11;
          dst[oi + 2] = 15;
          dst[oi + 3] = 255;
        }
      }
      outCtx.putImageData(outlined, 0, 0);
    }

    function drawFloor(groundX, groundY, scale) {
      var cos = Math.cos(yaw);
      var sin = Math.sin(yaw);
      var radiusWorld = Math.max(W, H) * 1.32 + 5;
      var radiusPx = radiusWorld * scale;
      var radiusY = radiusPx * Math.max(0.12, pitch);
      if (radiusPx < 8 || radiusY < 4) return;

      ctx.save();
      ctx.translate(groundX, groundY + Math.max(1, scale));
      ctx.scale(1, Math.max(0.12, pitch));
      var gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radiusPx * 1.04);
      gradient.addColorStop(0, "rgba(3, 5, 8, 0.42)");
      gradient.addColorStop(0.58, "rgba(3, 5, 8, 0.2)");
      gradient.addColorStop(1, "rgba(3, 5, 8, 0)");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(0, 0, radiusPx * 1.04, 0, TAU);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.translate(groundX, groundY);
      ctx.scale(1, Math.max(0.12, pitch));
      gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, radiusPx);
      gradient.addColorStop(0, "rgba(215, 255, 91, 0.055)");
      gradient.addColorStop(0.58, "rgba(215, 255, 91, 0.018)");
      gradient.addColorStop(1, "rgba(215, 255, 91, 0)");
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(0, 0, radiusPx, 0, TAU);
      ctx.fill();
      ctx.restore();

      function project(x, y) {
        return [
          groundX + (x * cos - y * sin) * scale,
          groundY + (x * sin + y * cos) * pitch * scale,
        ];
      }

      ctx.save();
      ctx.beginPath();
      ctx.ellipse(groundX, groundY, radiusPx, radiusY, 0, 0, TAU);
      ctx.clip();
      ctx.lineWidth = 1;
      var step = Math.max(2, Math.ceil(11 / Math.max(scale, 0.25) / 2) * 2);
      var limit = Math.ceil(radiusWorld / step) * step;
      ctx.beginPath();
      for (var v = -limit; v <= limit; v += step) {
        var a = project(v, -limit);
        var b = project(v, limit);
        ctx.moveTo(a[0], a[1]);
        ctx.lineTo(b[0], b[1]);
        var c = project(-limit, v);
        var d = project(limit, v);
        ctx.moveTo(c[0], c[1]);
        ctx.lineTo(d[0], d[1]);
      }
      ctx.strokeStyle = "rgba(164, 188, 196, 0.075)";
      ctx.stroke();
      ctx.beginPath();
      for (var vMajor = -limit; vMajor <= limit; vMajor += step * 4) {
        var aa = project(vMajor, -limit);
        var bb = project(vMajor, limit);
        ctx.moveTo(aa[0], aa[1]);
        ctx.lineTo(bb[0], bb[1]);
        var cc = project(-limit, vMajor);
        var dd = project(limit, vMajor);
        ctx.moveTo(cc[0], cc[1]);
        ctx.lineTo(dd[0], dd[1]);
      }
      ctx.strokeStyle = "rgba(184, 207, 212, 0.12)";
      ctx.stroke();
      ctx.restore();

      var contactR = Math.max(W, H) * 0.35 * scale;
      ctx.save();
      ctx.translate(groundX, groundY + Math.max(1, scale * 0.6));
      ctx.scale(1, Math.max(0.12, pitch));
      var contact = ctx.createRadialGradient(0, 0, 0, 0, 0, contactR);
      contact.addColorStop(0, "rgba(2, 4, 7, 0.3)");
      contact.addColorStop(0.62, "rgba(2, 4, 7, 0.13)");
      contact.addColorStop(1, "rgba(2, 4, 7, 0)");
      ctx.fillStyle = contact;
      ctx.beginPath();
      ctx.arc(0, 0, contactR, 0, TAU);
      ctx.fill();
      ctx.restore();

      ctx.save();
      ctx.strokeStyle = "rgba(215, 255, 91, 0.1)";
      ctx.beginPath();
      ctx.ellipse(groundX, groundY, radiusPx, radiusY, 0, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = "rgba(201, 220, 226, 0.055)";
      ctx.beginPath();
      ctx.ellipse(groundX, groundY, radiusPx * 0.55, radiusY * 0.55, 0, 0, TAU);
      ctx.stroke();
      ctx.restore();
    }

    function draw() {
      if (!loaded) return;
      var cw = canvas.width;
      var ch = canvas.height;
      if (!cw || !ch) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      ctx.imageSmoothingEnabled = false;

      var absCos = Math.abs(Math.cos(yaw));
      var absSin = Math.abs(Math.sin(yaw));
      var footprintW = W * absCos + H * absSin;
      var footprintH = (H * absCos + W * absSin) * pitch;
      var stackLift = (maxCount - 1) * spacing;
      var pad = 7;
      var artW = Math.max(24, Math.ceil(footprintW) + pad * 2);
      var artH = Math.max(24, Math.ceil(footprintH + stackLift) + pad * 2);
      if (out.width !== artW || out.height !== artH) {
        out.width = artW;
        out.height = artH;
      }
      var centerX = artW / 2;
      var baseY = artH / 2 + stackLift / 2;
      rasterize(artW, artH, centerX, baseY);

      var fit = Math.min((cw - 74) / artW, (ch - 74) / artH) * zoom;
      var scale = Math.max(1, Math.min(60, Math.floor(fit)));
      var drawW = artW * scale;
      var drawH = artH * scale;
      var dx = Math.round((cw - drawW) / 2);
      var dy = Math.round((ch - drawH) / 2);
      drawFloor(dx + centerX * scale, dy + baseY * scale, scale);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(out, 0, 0, artW, artH, dx, dy, drawW, drawH);
      zoomLabel.textContent = scale + "×";
      needs = false;
    }

    function tick(now) {
      var dt = Math.min(0.08, Math.max(0, (now - lastFrame) / 1000));
      lastFrame = now;
      if (spin && !dragging) {
        yaw += dt * 0.55;
        needs = true;
      }
      if (loaded && playing) {
        if (clipStart === null) clipStart = now - frameIndex * 1000 / config.fps;
        var index = Math.floor((now - clipStart) * config.fps / 1000 + 1e-8) % frames.length;
        if (index !== frameIndex) showFrame(index);
      }
      if (needs) draw();
      requestAnimationFrame(tick);
    }

    canvas.addEventListener("pointerdown", function (event) {
      if (event.button !== 0 || drag) return;
      dragging = true;
      drag = { id: event.pointerId, x: event.clientX, y: event.clientY, yaw: yaw, pitch: pitch };
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch (_) {
        /* no-op */
      }
      canvas.classList.add("is-dragging");
    });
    canvas.addEventListener("pointermove", function (event) {
      if (!drag || drag.id !== event.pointerId) return;
      yaw = drag.yaw + (event.clientX - drag.x) * 0.008;
      pitch = clamp(drag.pitch - (event.clientY - drag.y) * 0.004, 0.4, 0.98);
      needs = true;
    });
    function endDrag(event) {
      if (!drag || drag.id !== event.pointerId) return;
      dragging = false;
      drag = null;
      canvas.classList.remove("is-dragging");
      try {
        canvas.releasePointerCapture(event.pointerId);
      } catch (_) {
        /* no-op */
      }
    }
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
    canvas.addEventListener(
      "wheel",
      function (event) {
        event.preventDefault();
        zoom = clamp(zoom * Math.exp(-event.deltaY * 0.0012), 0.5, 4);
        needs = true;
      },
      { passive: false }
    );

    spinBtn.addEventListener("click", function () {
      setSpin(!spin);
    });
    document.getElementById("zoomOut").addEventListener("click", function () {
      zoom = clamp(zoom / 1.25, 0.5, 4);
      needs = true;
    });
    document.getElementById("zoomIn").addEventListener("click", function () {
      zoom = clamp(zoom * 1.25, 0.5, 4);
      needs = true;
    });
    document.getElementById("resetBtn").addEventListener("click", function () {
      yaw = startYaw;
      pitch = startPitch;
      zoom = 1;
      needs = true;
    });

    window.addEventListener("resize", resizeCanvas);
    window.addEventListener("keydown", function (event) {
      var tag = event.target && event.target.tagName;
      if (tag === "INPUT" || tag === "BUTTON" || tag === "TEXTAREA") return;
      if (event.code === "Space") {
        event.preventDefault();
        setSpin(!spin);
      } else if (event.key === "r" || event.key === "R") {
        yaw = startYaw;
        pitch = startPitch;
        zoom = 1;
        needs = true;
      }
    });

    function showFrame(index) {
      frameIndex = index;
      COUNT = frames[index].count;
      pixels = frameData[index].pixels;
      layerBounds = frameData[index].bounds;
      needs = true;
    }

    function setPlaying(on) {
      playing = on;
      clipStart = null;
      if (playBtn) {
        playBtn.textContent = on ? "Pause animation" : "Play animation";
      }
    }

    if (playBtn) playBtn.addEventListener("click", function () { setPlaying(!playing); });

    // Pause on a change to reduced motion, but leave playback opt-in.
    function onMotionChange(event) {
      if (!event.matches) return;
      setSpin(false);
      setPlaying(false);
    }
    if (motionPreference.addEventListener) motionPreference.addEventListener("change", onMotionChange);
    else if (motionPreference.addListener) motionPreference.addListener(onMotionChange);

    function loadFrame(index) {
      var frame = frames[index];
      var image = new Image();
      image.onload = function () {
        try {
          COUNT = frame.count;
          if (image.width !== W * COUNT || image.height !== H) throw new Error("Invalid slice strip");
          sheet.width = image.width;
          sheet.height = image.height;
          sheetCtx = sheet.getContext("2d", { willReadFrequently: true });
          sheetCtx.drawImage(image, 0, 0);
          computeLayerBounds();
          frameData.push({ pixels: pixels, bounds: layerBounds });
        } catch (error) {
          if (loading) loading.textContent = "Could not read the frame buffer";
          return;
        }
        if (index + 1 < frames.length) {
          loadFrame(index + 1);
          return;
        }
        sheet.width = sheet.height = 1;
        showFrame(0);
        loaded = true;
        setPlaying(frames.length > 1 && !motionPreference.matches);
        if (loading) loading.style.display = "none";
        resizeCanvas();
      };
      image.onerror = function () {
        if (loading) loading.textContent = "Could not unpack this slice strip";
      };
      image.src = frame.sheet;
    }
    loadFrame(0);

    resizeCanvas();
    setSpin(spin);
    requestAnimationFrame(tick);
  }

  /* =========================================================
     Event bindings
     ========================================================= */

  function bindTopbar() {
    dom.projectName.addEventListener("input", () => {
      if (!state.project) return;
      state.project.name = dom.projectName.value;
      state.pristine = false;
      document.title = (dom.projectName.value.trim() || "Untitled Object") + " — Stackform";
      scheduleAutosave(700);
    });
    dom.projectName.addEventListener("blur", () => {
      if (!state.project) return;
      if (!dom.projectName.value.trim()) {
        dom.projectName.value = "Untitled Object";
        state.project.name = "Untitled Object";
      } else {
        state.project.name = dom.projectName.value.trim();
      }
      scheduleAutosave(300);
    });
    dom.projectName.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        dom.projectName.blur();
      }
    });

    dom.undoBtn.addEventListener("click", undo);
    dom.redoBtn.addEventListener("click", redo);
    dom.newBtn.addEventListener("click", openNewDialog);
    dom.importBtn.addEventListener("click", openFilePicker);
    dom.saveBtn.addEventListener("click", saveProjectFile);
    dom.downloadDraft?.addEventListener("click", saveProjectFile);
    dom.downloadUnreadableDraft?.addEventListener("click", () => {
      if (state.unreadableDraft !== null) downloadText(state.unreadableDraft, "stackform-unreadable-draft.txt");
    });
    dom.replaceUnreadableDraft?.addEventListener("click", async () => {
      if (state.unreadableDraft === null) return;
      const approved = await askConfirm({
        title: "Replace the unreadable local draft?",
        message: "The open project will replace the unreadable draft. Download the old draft first if you want to keep it.",
        okLabel: "Replace draft",
      });
      if (approved && state.unreadableDraft !== null) saveDraftNow({ replaceUnreadable: true });
    });
    dom.helpBtn.addEventListener("click", () => openDialog(dom.helpDialog));
    dom.railHelpBtn.addEventListener("click", () => openDialog(dom.helpDialog));

    dom.inspectorToggle.addEventListener("click", () => {
      if (state.inspectorOpen) closeInspector();
      else openInspector();
    });
    dom.inspectorClose.addEventListener("click", () => closeInspector());
    dom.inspectorBackdrop.addEventListener("click", () => closeInspector());

    dom.railInk.addEventListener("click", () => {
      if (isDrawerBreakpoint()) {
        if (!state.inspectorOpen) openInspector();
        requestAnimationFrame(() => {
          const ink = document.querySelector(".ink-section");
          if (ink) ink.scrollIntoView({ block: "nearest" });
          dom.hexInput.focus({ preventScroll: true });
          dom.hexInput.select();
        });
      } else {
        dom.hexInput.focus({ preventScroll: true });
        dom.hexInput.select();
      }
    });

    dom.fileInput.addEventListener("change", () => {
      const file = dom.fileInput.files && dom.fileInput.files[0];
      if (file) handlePickedFile(file);
      dom.fileInput.value = "";
    });

    dom.mobilePreviewBtn.addEventListener("click", () => setMobileView("preview", { focus: false }));
    dom.mobilePaintBtn.addEventListener("click", () => setMobileView("paint", { focus: false }));
  }

  function bindStage() {
    const canvas = dom.previewCanvas;
    let drag = null;

    canvas.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || drag) return;
      state.previewDragging = true;
      drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        yaw: state.view.yaw,
        pitch: state.view.pitch,
      };
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch (_) {
        /* synthetic pointer or browser without capture */
      }
      canvas.classList.add("is-dragging");
    });

    canvas.addEventListener("pointermove", (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      state.view.yaw = drag.yaw + (event.clientX - drag.x) * 0.008;
      state.view.pitch = clamp(drag.pitch - (event.clientY - drag.y) * 0.004, 0.35, 1);
      dom.pitchInput.value = String(Math.round(state.view.pitch * 100));
      dom.pitchValue.textContent = state.view.pitch.toFixed(2);
      state.previewNeedsRender = true;
    });

    const endDrag = (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      drag = null;
      state.previewDragging = false;
      canvas.classList.remove("is-dragging");
      try {
        canvas.releasePointerCapture(event.pointerId);
      } catch (_) {
        /* already released */
      }
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);

    canvas.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        const factor = Math.exp(-event.deltaY * 0.0012);
        state.view.zoom = clamp(state.view.zoom * factor, 0.5, 3);
        state.previewNeedsRender = true;
      },
      { passive: false }
    );

    canvas.addEventListener("dblclick", () => resetCamera(false));

    dom.spinToggle.addEventListener("click", () => {
      state.view.autoSpin = !state.view.autoSpin;
      updateViewControls();
    });
    const onMotionChange = (event) => {
      if (!event.matches) return;
      state.view.autoSpin = false;
      stopAnimation();
      updateViewControls();
    };
    if (motionPreference.addEventListener) motionPreference.addEventListener("change", onMotionChange);
    else if (motionPreference.addListener) motionPreference.addListener(onMotionChange);
    dom.floorToggle.addEventListener("click", () => {
      state.view.floor = !state.view.floor;
      updateViewControls();
    });
    dom.outlineToggle.addEventListener("click", () => {
      state.view.outline = !state.view.outline;
      updateViewControls();
    });
    dom.zoomOutBtn.addEventListener("click", () => {
      state.view.zoom = clamp(state.view.zoom / 1.25, 0.5, 3);
      state.previewNeedsRender = true;
    });
    dom.zoomInBtn.addEventListener("click", () => {
      state.view.zoom = clamp(state.view.zoom * 1.25, 0.5, 3);
      state.previewNeedsRender = true;
    });
    dom.resetViewBtn.addEventListener("click", () => resetCamera(true));

    dom.pitchInput.addEventListener("input", () => {
      state.view.pitch = clamp(Number(dom.pitchInput.value) / 100, 0.35, 1);
      dom.pitchValue.textContent = state.view.pitch.toFixed(2);
      state.previewNeedsRender = true;
    });
    dom.spreadInput.addEventListener("input", () => {
      state.view.spread = clamp(Number(dom.spreadInput.value) / 100, 0.3, 2.2);
      dom.spreadValue.textContent = state.view.spread.toFixed(2);
      state.previewNeedsRender = true;
    });

    dom.emptyVolumeBtn.addEventListener("click", openVolumeDialog);
  }

  function bindPainter() {
    const canvas = dom.paintCanvas;
    canvas.addEventListener("pointerdown", pointerDown);
    canvas.addEventListener("pointermove", pointerMove);
    canvas.addEventListener("pointerup", pointerUp);
    canvas.addEventListener("pointercancel", pointerCancel);
    canvas.addEventListener("pointerleave", pointerLeave);
    canvas.addEventListener("contextmenu", (event) => event.preventDefault());

    document.querySelectorAll(".tool-btn[data-tool]").forEach((button) => {
      button.addEventListener("click", () => setTool(button.dataset.tool));
    });

    [dom.volumeRailBtn, dom.volumeBtn, dom.volumeCta].forEach((button) => {
      button.addEventListener("click", openVolumeDialog);
    });

    dom.brushDown.addEventListener("click", () => setBrush(state.brush - 1));
    dom.brushUp.addEventListener("click", () => setBrush(state.brush + 1));
    dom.mirrorXBtn.addEventListener("click", () => setMirror("x", !state.mirrorX));
    dom.mirrorYBtn.addEventListener("click", () => setMirror("y", !state.mirrorY));
    dom.gridBtn.addEventListener("click", () => setGrid(!state.grid));
    dom.onionBtn.addEventListener("click", () => setOnion(!state.onion));
    dom.fitPaintBtn.addEventListener("click", () => {
      state.painterZoom = 1;
      fitPainter();
    });
    dom.paintZoomIn.addEventListener("click", () => updatePainterZoom(1));
    dom.paintZoomOut.addEventListener("click", () => updatePainterZoom(-1));

    dom.layerList.addEventListener("click", (event) => {
      const row = event.target.closest(".layer-row");
      if (!row) return;
      setActiveLayer(Number(row.dataset.layer));
    });
    dom.layerList.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
      event.preventDefault();
      const direction = event.key === "ArrowUp" ? 1 : -1;
      setActiveLayer(state.activeLayer + direction);
      const row = dom.layerList.querySelector('[data-layer="' + state.activeLayer + '"]');
      if (row) row.focus({ preventScroll: true });
    });

    dom.addSliceBtn.addEventListener("click", addSlice);
    dom.layerUpBtn.addEventListener("click", () => moveSlice(1));
    dom.layerDownBtn.addEventListener("click", () => moveSlice(-1));
    dom.duplicateLayerBtn.addEventListener("click", duplicateSlice);
    dom.deleteLayerBtn.addEventListener("click", deleteSlice);
    dom.clearLayerBtn.addEventListener("click", clearSlice);

    dom.undoBtn.addEventListener("dblclick", (event) => event.preventDefault());
  }

  function applyHexInput() {
    const raw = dom.hexInput.value.trim();
    const normalized = normalizeHex(raw);
    if (!normalized) {
      dom.hexInput.value = state.color.slice(1);
      toast("Enter a 6-digit hex color", "error", 1800);
      return;
    }
    setActiveColor(normalized, { remember: true });
  }

  function bindColor() {
    dom.paletteGrid.addEventListener("click", (event) => {
      const swatch = event.target.closest(".swatch");
      if (!swatch) return;
      setActiveColor(swatch.dataset.color, { remember: true });
    });
    dom.recentSwatches.addEventListener("click", (event) => {
      const swatch = event.target.closest(".recent-swatch");
      if (!swatch) return;
      setActiveColor(swatch.dataset.recentColor, { remember: true });
    });

    dom.svArea.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      state.svDragging = true;
      try {
      dom.svArea.setPointerCapture(event.pointerId);
    } catch (_) {
      /* synthetic pointer or browser without capture */
    }
      dom.svArea.focus({ preventScroll: true });
      pickerColorFromPointer(event);
    });
    dom.svArea.addEventListener("pointermove", (event) => {
      if (!state.svDragging) return;
      pickerColorFromPointer(event);
    });
    const endSv = (event) => {
      if (!state.svDragging) return;
      state.svDragging = false;
      addRecent(state.color);
      try {
        dom.svArea.releasePointerCapture(event.pointerId);
      } catch (_) {
        /* noop */
      }
    };
    dom.svArea.addEventListener("pointerup", endSv);
    dom.svArea.addEventListener("pointercancel", endSv);
    dom.svArea.addEventListener("keydown", (event) => {
      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
      event.preventDefault();
      const step = event.shiftKey ? 0.1 : 0.02;
      state.hsv.h = Number(dom.hueInput.value);
      if (event.key === "ArrowLeft") state.hsv.s = clamp(state.hsv.s - step, 0, 1);
      if (event.key === "ArrowRight") state.hsv.s = clamp(state.hsv.s + step, 0, 1);
      if (event.key === "ArrowUp") state.hsv.v = clamp(state.hsv.v + step, 0, 1);
      if (event.key === "ArrowDown") state.hsv.v = clamp(state.hsv.v - step, 0, 1);
      setActiveColor(hsvToHex(state.hsv.h, state.hsv.s, state.hsv.v), { keepHsv: true });
      addRecent(state.color);
    });

    dom.hueInput.addEventListener("input", () => {
      state.hsv.h = Number(dom.hueInput.value);
      setActiveColor(hsvToHex(state.hsv.h, state.hsv.s, state.hsv.v), { keepHsv: true });
    });
    dom.hueInput.addEventListener("change", () => addRecent(state.color));

    dom.hexInput.addEventListener("change", applyHexInput);
    dom.hexInput.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        applyHexInput();
        dom.hexInput.blur();
      }
    });
  }

  function setupTooltips() {
    const tip = document.createElement("div");
    tip.className = "float-tip";
    tip.setAttribute("aria-hidden", "true");
    document.body.appendChild(tip);
    let timer = 0;
    let current = null;

    const hide = () => {
      clearTimeout(timer);
      current = null;
      tip.classList.remove("is-visible");
    };

    const reveal = (target) => {
      const rect = target.getBoundingClientRect();
      const text = target.dataset.tip || target.getAttribute("aria-label") || "";
      if (!text) return;
      tip.textContent = text;
      tip.classList.remove("is-visible");
      const w = tip.offsetWidth;
      const h = tip.offsetHeight;
      let x;
      let y;
      if (target.closest(".toolrail")) {
        x = rect.right + 9;
        y = rect.top + rect.height / 2 - h / 2;
      } else {
        x = rect.left + rect.width / 2 - w / 2;
        y = rect.bottom + 7;
        if (y + h > window.innerHeight - 8) y = rect.top - h - 7;
      }
      x = clamp(x, 8, window.innerWidth - w - 8);
      y = clamp(y, 8, window.innerHeight - h - 8);
      tip.style.left = x + "px";
      tip.style.top = y + "px";
      tip.classList.add("is-visible");
    };

    const schedule = (target, delay = 320) => {
      if (current === target) return;
      current = target;
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (current === target && target.isConnected) reveal(target);
      }, delay);
    };

    document.addEventListener("pointerover", (event) => {
      if (event.pointerType === "touch") return;
      const target = event.target.closest("[data-tip]");
      if (!target) return;
      if (event.relatedTarget && target.contains(event.relatedTarget)) return;
      schedule(target);
    });
    document.addEventListener("pointerout", (event) => {
      const target = event.target.closest("[data-tip]");
      if (!target) return;
      if (event.relatedTarget && target.contains(event.relatedTarget)) return;
      if (current === target) hide();
    });
    document.addEventListener("focusin", (event) => {
      const target = event.target.closest("[data-tip]");
      if (!target) return;
      schedule(target, 80);
    });
    document.addEventListener("focusout", (event) => {
      if (!event.target.closest("[data-tip]")) return;
      hide();
    });
    document.addEventListener("pointerdown", hide, true);
    window.addEventListener("scroll", hide, true);
  }

  function setupDropZone() {
    let depth = 0;
    const hasFiles = (event) =>
      event.dataTransfer && Array.from(event.dataTransfer.types || []).indexOf("Files") !== -1;
    const allow = () => !document.querySelector("dialog[open]");

    window.addEventListener("dragenter", (event) => {
      if (!hasFiles(event) || !allow()) return;
      event.preventDefault();
      depth++;
      dom.dropOverlay.hidden = false;
    });
    window.addEventListener("dragover", (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (allow()) event.dataTransfer.dropEffect = "copy";
    });
    window.addEventListener("dragleave", (event) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) dom.dropOverlay.hidden = true;
    });
    window.addEventListener("drop", (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (!allow()) return;
      depth = 0;
      dom.dropOverlay.hidden = true;
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) handlePickedFile(file);
    });
    window.addEventListener("blur", () => {
      depth = 0;
      dom.dropOverlay.hidden = true;
    });
  }

  function setupResizeObservers() {
    let scheduled = false;
    const observer = new ResizeObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        if (!state.project) return;
        if (dom.painterScroll.clientWidth > 0 && dom.painterScroll.clientHeight > 0) fitPainter();
        if (dom.stageBody.clientWidth > 0 && dom.stageBody.clientHeight > 0) resizePreviewCanvas();
      });
    });
    observer.observe(dom.stageBody);
    observer.observe(dom.painterScroll);

    const drawerQuery = window.matchMedia("(max-width: 1180px)");
    const onDrawerChange = (event) => {
      if (!event.matches) closeInspector(false);
    };
    if (drawerQuery.addEventListener) drawerQuery.addEventListener("change", onDrawerChange);
    else if (drawerQuery.addListener) drawerQuery.addListener(onDrawerChange);
  }

  function bindKeyboard() {
    document.addEventListener("keydown", (event) => {
      if (document.querySelector("dialog[open]")) return;
      const target = event.target;
      const command = event.ctrlKey || event.metaKey;
      // Save is a project-wide shortcut, even when an editor field is focused.
      if (command && !event.altKey && event.key.toLowerCase() === "s" && state.project) {
        event.preventDefault();
        if (event.repeat) return;
        if (target === dom.frameFps) commitFrameFps();
        saveProjectFile();
        return;
      }
      const tag = target && target.tagName;
      const typing =
        target &&
        (target.isContentEditable ||
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT");
      if (typing) return;

      if (command) {
        const key = event.key.toLowerCase();
        if (key === "z") {
          event.preventDefault();
          if (event.shiftKey) redo();
          else undo();
          return;
        }
        if (key === "y") {
          event.preventDefault();
          redo();
          return;
        }
        return;
      }
      if (event.altKey) return;

      if (state.openMenu) {
        if (event.key === "Escape") {
          event.preventDefault();
          closeMenus(true);
        }
        return;
      }

      if (event.key === "Escape") {
        if (state.inspectorOpen) closeInspector();
        return;
      }
      if (!state.project) return;

      const key = event.key;
      const lower = key.toLowerCase();

      if (key === "?") {
        event.preventDefault();
        openDialog(dom.helpDialog);
        return;
      }
      if (lower === "m") {
        event.preventDefault();
        if (event.shiftKey) setMirror("y", !state.mirrorY);
        else setMirror("x", !state.mirrorX);
        return;
      }
      const toolKeys = {
        b: "pencil",
        e: "eraser",
        g: "bucket",
        i: "eyedropper",
        l: "line",
        r: "rect",
        o: "ellipse",
      };
      if (toolKeys[lower]) {
        event.preventDefault();
        setTool(toolKeys[lower]);
        return;
      }
      if (lower === "v") {
        event.preventDefault();
        openVolumeDialog();
        return;
      }
      if (lower === "f") {
        event.preventDefault();
        resetCamera(false);
        return;
      }
      if (key === "[") {
        event.preventDefault();
        setBrush(state.brush - 1);
        return;
      }
      if (key === "]") {
        event.preventDefault();
        setBrush(state.brush + 1);
        return;
      }
      if (key === "," || key === ".") {
        event.preventDefault();
        setActiveLayer(state.activeLayer + (key === "," ? -1 : 1));
        return;
      }
      if (document.activeElement === dom.previewCanvas &&
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)) {
        event.preventDefault();
        if (key === "ArrowLeft") state.view.yaw -= Math.PI / 18;
        if (key === "ArrowRight") state.view.yaw += Math.PI / 18;
        if (key === "ArrowUp") state.view.pitch = clamp(state.view.pitch + 0.05, 0.35, 1);
        if (key === "ArrowDown") state.view.pitch = clamp(state.view.pitch - 0.05, 0.35, 1);
        updateViewControls();
        return;
      }
      if (
        document.activeElement === dom.paintCanvas &&
        ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(key)
      ) {
        event.preventDefault();
        const amount = event.shiftKey ? 5 : 1;
        if (key === "ArrowLeft") nudgeCurrentLayer(-amount, 0);
        else if (key === "ArrowRight") nudgeCurrentLayer(amount, 0);
        else if (key === "ArrowUp") nudgeCurrentLayer(0, -amount);
        else nudgeCurrentLayer(0, amount);
      }
    });
  }

  /* =========================================================
     Boot
     ========================================================= */

  async function loadInitialProject() {
    let restored = false;
    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
      state.lastDraftRaw = raw;
      if (raw !== null) {
        const data = JSON.parse(raw);
        const loaded = await projectFromStoredData(data);
        const ok = setProject(loaded.project, {
          activeLayer: loaded.editor.activeLayer,
          animation: loaded.animation,
          view: loaded.editor.view || undefined,
          resetView: !loaded.editor.view,
          pristine: false,
          persist: false,
        });
        if (ok) {
          if (loaded.editor.color) setActiveColor(loaded.editor.color);
          if (loaded.editor.recent) {
            state.recent = loaded.editor.recent.slice();
            renderRecent();
          }
          restored = true;
          setSaveState("saved", "Draft restored");
        }
      }
    } catch (error) {
      console.warn("Stackform could not restore local draft", error);
    }

    if (!state.project) {
      try {
        const project = SAMPLES.mushroom.build();
        state.project = null;
        setProject(project, {
          activeLayer: clamp(SAMPLE_ACTIVE.mushroom, 0, project.layers.length - 1),
          pristine: true,
          view: SAMPLE_VIEW.mushroom,
          persist: false,
        });
      } catch (error) {
        console.error("Stackform sample failed", error);
        const project = createBlankProject("Untitled Object", 24, 24, 16);
        setProject(project, {
          activeLayer: 0,
          pristine: true,
          resetView: true,
          persist: false,
        });
        toast("Started a blank stack — sample failed to load.", "error", 4600);
      }
      if (state.project && raw !== null) {
        state.unreadableDraft = raw;
        setSaveState("error", "Autosave paused");
        if (dom.unreadableRecovery) dom.unreadableRecovery.hidden = false;
      } else if (state.project) saveDraftNow();
    }

    dom.layerTotal.textContent = state.project ? String(state.project.layers.length) : "0";
    updateDocumentTitle();
    state.booted = true;
    updateHistoryUI();
    updateLayerActions();
    updateColorUI();
    if (state.project) refreshStats();
    requestAnimationFrame(() => {
      fitPainter();
      resizePreviewCanvas();
      renderPreview();
      setMobileView(state.mobileView, { focus: false });
    });
    startPreviewLoop();

    let seen = false;
    try {
      seen = Boolean(localStorage.getItem(SEEN_KEY));
      localStorage.setItem(SEEN_KEY, "1");
    } catch (_) {
      /* storage may be unavailable */
    }
    if (!restored) {
      setTimeout(() => {
        if (raw !== null) return;
        toast("Each slice is a cross-section. Drag the stage to orbit.", "ok", 4400);
      }, 900);
    }
  }

  function updateDocumentTitle() {
    document.title = projectNameSafe(state.project) + " — Stackform";
  }

  function init() {
    buildPalette();
    renderRecent();
    updateColorUI();
    updateBrushUI();
    updateToolUI();
    setMirror("x", false);
    setMirror("y", false);
    setOnion(true);
    setGrid(true);
    updateViewControls();
    setSaveState("saving", "Opening studio…");

    setupMenus();
    setupDialogs();
    bindTopbar();
    bindStage();
    bindTimeline();
    bindPainter();
    bindColor();
    bindKeyboard();
    setupTooltips();
    setupDropZone();
    setupResizeObservers();

    const isMac = /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent || "");
    if (!isMac) {
      document.querySelectorAll("#helpDialog kbd").forEach((key) => {
        key.textContent = key.textContent.replace("⇧⌘", "Ctrl+Shift+").replace("⌘", "Ctrl+");
      });
    } else {
      document.querySelectorAll("[data-tip]").forEach((element) => {
        const text = element.getAttribute("data-tip");
        if (text && text.includes("Ctrl")) {
          element.setAttribute(
            "data-tip",
            text.replace(/Ctrl\+Shift\+/g, "⇧⌘").replace(/Ctrl\+/g, "⌘")
          );
        }
      });
    }

    window.addEventListener("resize", () => {
      if (dom.stageBody.clientWidth > 0) resizePreviewCanvas();
      if (dom.painterScroll.clientWidth > 0) fitPainter();
    });
    window.addEventListener("beforeunload", flushAutosave);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) flushAutosave();
      else {
        state.previewNeedsRender = true;
        if (state.project) {
          resizePreviewCanvas();
          fitPainter();
        }
      }
    });

    loadInitialProject().catch((error) => {
      console.error("Stackform boot failed", error);
      setSaveState("error", "Could not start");
      toast("Something went wrong while opening the studio.", "error", 5000);
    });

    // A small developer hatch used by the local test harness and curious tinkerers.
    window.Stackform = {
      version: "1.0.0",
      get project() {
        return state.project;
      },
      getState: () => ({
        activeLayer: state.activeLayer,
        tool: state.tool,
        color: state.color,
        view: JSON.parse(JSON.stringify(state.view)),
        pristine: state.pristine,
        animation: {
          count: state.animation.frames.length,
          fps: state.animation.fps,
          selected: state.animation.selected,
          previewIndex: state.animation.previewIndex,
        },
      }),
      buildViewerHtml,
      loadSample: (id) => loadSampleById(id, true),
      setView(patch) {
        if (!patch || typeof patch !== "object") return;
        for (const key of ["yaw", "pitch", "spread", "zoom"]) {
          if (Number.isFinite(Number(patch[key]))) state.view[key] = Number(patch[key]);
        }
        if (typeof patch.autoSpin === "boolean") state.view.autoSpin = patch.autoSpin;
        if (typeof patch.outline === "boolean") state.view.outline = patch.outline;
        updateViewControls();
      },
    };
  }

  init();
})();
