/* =========================================================
   Smart Image Compressor — vanilla JS
   ========================================================= */

const state = {
  items: [],
  activeId: null,
  level: "medium",
  format: "image/webp",
  isCompressing: false,
};

const LEVEL_CONFIG = {
  low:    { quality: 0.92, maxDim: 2560 },
  medium: { quality: 0.78, maxDim: 1920 },
  high:   { quality: 0.60, maxDim: 1440 },
};

/* ---------- Helpers ---------- */
function formatBytes(bytes) {
  if (!bytes || bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return (bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 1) + " " + units[i];
}
function mimeFromFile(file) { return file.type || "image/jpeg"; }
function extFromMime(mime) {
  if (mime.includes("jpeg")) return "jpg";
  if (mime.includes("png"))  return "png";
  if (mime.includes("webp")) return "webp";
  return "jpg";
}
function uid(file) {
  return `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(36).slice(2, 9)}`;
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}
const $ = (id) => document.getElementById(id);

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload  = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function compressImage(file, opts) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const ow = img.naturalWidth;
    const oh = img.naturalHeight;
    let tw = ow, th = oh;
    const maxDim = opts.maxDim;
    if (Math.max(ow, oh) > maxDim) {
      const r = maxDim / Math.max(ow, oh);
      tw = Math.round(ow * r);
      th = Math.round(oh * r);
    }

    const canvas = document.createElement("canvas");
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext("2d", { alpha: true });
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, tw, th);

    const mime = opts.format === "original" ? mimeFromFile(file) : opts.format;

    if ((mime === "image/jpeg" || mime === "image/webp") &&
        (file.type === "image/png" || file.type === "image/webp")) {
      const bg = document.createElement("canvas");
      bg.width = tw; bg.height = th;
      const bgCtx = bg.getContext("2d");
      bgCtx.fillStyle = "#ffffff";
      bgCtx.fillRect(0, 0, tw, th);
      bgCtx.drawImage(canvas, 0, 0);
      canvas.width = tw; canvas.height = th;
      ctx.drawImage(bg, 0, 0);
    }

    const quality = mime === "image/png" ? undefined : opts.quality;
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob(b => b ? resolve(b) : reject(new Error("Compression failed")), mime, quality);
    });
    return { blob, width: tw, height: th };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ---------- DOM refs ---------- */
const dropzone       = $("dropzone");
const fileInput      = $("fileInput");
const browseBtn      = $("browseBtn");
const themeToggle    = $("themeToggle");
const levelGroup     = $("levelGroup");
const formatGroup    = $("formatGroup");
const compressAllBtn = $("compressAllBtn");
const downloadAllBtn = $("downloadAllBtn");
const clearAllBtn    = $("clearAllBtn");
const emptyState     = $("emptyState");
const comparePanel   = $("comparePanel");
const itemsList      = $("itemsList");
const themeFlash     = $("themeFlash");
const cursorGlow     = $("cursorGlow");

/* ---------- Theme (with flash transition) ---------- */
themeToggle.addEventListener("click", () => {
  const isDark = document.body.classList.contains("theme-dark");
  themeFlash.classList.remove("active");
  void themeFlash.offsetWidth;
  themeFlash.classList.add("active");
  setTimeout(() => themeFlash.classList.remove("active"), 650);
  document.body.classList.toggle("theme-dark", !isDark);
  document.body.classList.toggle("theme-light", isDark);
});

/* ---------- File handling ---------- */
browseBtn.addEventListener("click", () => fileInput.click());
dropzone.addEventListener("click", (e) => {
  if (e.target === dropzone || e.target.classList.contains("dropzone-content")) fileInput.click();
});
fileInput.addEventListener("change", (e) => {
  if (e.target.files) addFiles(e.target.files);
  e.target.value = "";
});

["dragenter", "dragover"].forEach(ev =>
  dropzone.addEventListener(ev, (e) => {
    e.preventDefault(); e.stopPropagation();
    dropzone.classList.add("dragging");
  })
);
["dragleave", "drop"].forEach(ev =>
  dropzone.addEventListener(ev, (e) => {
    e.preventDefault(); e.stopPropagation();
    dropzone.classList.remove("dragging");
  })
);
dropzone.addEventListener("drop", (e) => {
  if (e.dataTransfer.files) addFiles(e.dataTransfer.files);
});
["dragover", "drop"].forEach(ev =>
  window.addEventListener(ev, (e) => { e.preventDefault(); })
);

function addFiles(fileList) {
  const arr = Array.from(fileList).filter(f => f.type.startsWith("image/"));
  if (arr.length === 0) return;

  // Drop bounce
  dropzone.classList.remove("drop-success");
  void dropzone.offsetWidth;
  dropzone.classList.add("drop-success");
  setTimeout(() => dropzone.classList.remove("drop-success"), 600);

  const newItems = arr.map((file, idx) => {
    const url = URL.createObjectURL(file);
    return {
      id: uid(file),
      file,
      originalUrl: url,
      originalSize: file.size,
      originalWidth: null,
      originalHeight: null,
      compressedBlob: null,
      compressedUrl: null,
      compressedSize: null,
      compressedWidth: null,
      compressedHeight: null,
      status: "queued",
      progress: 0,
      error: null,
      _staggerDelay: idx * 0.06,
    };
  });

  state.items = state.items.concat(newItems);
  if (!state.activeId && state.items.length) state.activeId = state.items[0].id;

  newItems.forEach(item => {
    const img = new Image();
    img.onload = () => {
      item.originalWidth  = img.naturalWidth;
      item.originalHeight = img.naturalHeight;
      render();
    };
    img.src = item.originalUrl;
  });

  render();
  processQueue();
}

/* ---------- Compression pipeline ---------- */
async function compressItem(item) {
  const cfg = LEVEL_CONFIG[state.level];
  item.status = "compressing";
  item.progress = 10;
  render();

  const progressTimer = setInterval(() => {
    if (item.status === "compressing" && item.progress < 90) {
      item.progress = Math.min(90, item.progress + Math.random() * 15);
      render();
    }
  }, 120);

  try {
    const { blob, width, height } = await compressImage(item.file, {
      quality: cfg.quality,
      maxDim: cfg.maxDim,
      format: state.format,
    });
    clearInterval(progressTimer);
    if (item.compressedUrl) URL.revokeObjectURL(item.compressedUrl);
    item.compressedBlob   = blob;
    item.compressedUrl    = URL.createObjectURL(blob);
    item.compressedSize   = blob.size;
    item.compressedWidth  = width;
    item.compressedHeight = height;
    item.status  = "done";
    item.progress = 100;
  } catch (err) {
    clearInterval(progressTimer);
    item.status = "error";
    item.error = err.message || "Failed";
    item.progress = 0;
  }
  render();
}

async function processQueue() {
  if (state.isCompressing) return;
  const hadItems = state.items.length > 0;
  state.isCompressing = true;
  updateButtons();

  while (true) {
    const next = state.items.find(i => i.status === "queued");
    if (!next) break;
    await compressItem(next);
  }

  state.isCompressing = false;

  // Confetti burst if all items compressed successfully
  if (hadItems && state.items.length > 0) {
    const allDone = state.items.every(i => i.status === "done");
    if (allDone) burstConfetti();
  }

  updateButtons();
  render();
}

/* ---------- Settings ---------- */
levelGroup.addEventListener("click", (e) => {
  const btn = e.target.closest(".seg");
  if (!btn) return;
  state.level = btn.dataset.level;
  [...levelGroup.children].forEach(c => c.classList.toggle("active", c === btn));
  recompressAll();
});

formatGroup.addEventListener("click", (e) => {
  const btn = e.target.closest(".format-btn");
  if (!btn) return;
  state.format = btn.dataset.format;
  [...formatGroup.children].forEach(c => c.classList.toggle("active", c === btn));
  recompressAll();
});

function recompressAll() {
  state.items.forEach(it => {
    if (it.compressedUrl) URL.revokeObjectURL(it.compressedUrl);
    it.compressedBlob = null;
    it.compressedUrl = null;
    it.compressedSize = null;
    it.compressedWidth = null;
    it.compressedHeight = null;
    it.status = "queued";
    it.progress = 0;
  });
  render();
  processQueue();
}

/* ---------- Actions ---------- */
compressAllBtn.addEventListener("click", () => processQueue());
downloadAllBtn.addEventListener("click", () => {
  state.items.filter(i => i.status === "done").forEach(downloadItem);
});
clearAllBtn.addEventListener("click", () => {
  state.items.forEach(it => {
    URL.revokeObjectURL(it.originalUrl);
    if (it.compressedUrl) URL.revokeObjectURL(it.compressedUrl);
  });
  state.items = [];
  state.activeId = null;
  render();
});

function downloadItem(item) {
  if (!item.compressedBlob) return;
  const mime = state.format === "original" ? mimeFromFile(item.file) : state.format;
  const ext  = extFromMime(mime);
  const name = item.file.name.replace(/\.[^/.]+$/, "") + `-compressed.${ext}`;
  const a = document.createElement("a");
  a.href = item.compressedUrl;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function removeItem(id) {
  const it = state.items.find(i => i.id === id);
  if (!it) return;
  URL.revokeObjectURL(it.originalUrl);
  if (it.compressedUrl) URL.revokeObjectURL(it.compressedUrl);
  state.items = state.items.filter(i => i.id !== id);
  if (state.activeId === id) state.activeId = state.items[0]?.id || null;
  render();
}

function setActive(id) {
  state.activeId = id;
  renderCompare();
  renderItemsList();
}

/* ---------- Rendering ---------- */
function computeStats() {
  const done = state.items.filter(i => i.status === "done" && i.compressedSize);
  const totalOriginal   = done.reduce((a, b) => a + b.originalSize, 0);
  const totalCompressed = done.reduce((a, b) => a + b.compressedSize, 0);
  const saved = totalOriginal > 0 ? Math.round((1 - totalCompressed / totalOriginal) * 100) : 0;
  return { count: state.items.length, done: done.length, saved, totalOriginal, totalCompressed };
}

const animatedEls = {
  count: $("statCount"),
  done:  $("statDone"),
  saved: $("statSaved"),
  size:  $("statSize"),
};
let prevStats = { count: 0, done: 0, saved: 0, size: "0 B" };

function animateNumber(el, fromVal, toVal, suffix = "") {
  const from = typeof fromVal === "number" ? fromVal : parseInt(fromVal) || 0;
  const to   = typeof toVal   === "number" ? toVal   : parseInt(toVal)   || 0;
  if (from === to) { el.textContent = to + suffix; return; }
  const duration = 500;
  const startTime = performance.now();
  el.classList.add("counting");
  function tick(now) {
    const t = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - t, 3);
    const cur = Math.round(from + (to - from) * eased);
    el.textContent = cur + suffix;
    if (t < 1) requestAnimationFrame(tick);
    else setTimeout(() => el.classList.remove("counting"), 100);
  }
  requestAnimationFrame(tick);
}

function animateStats(newStats) {
  if (newStats.count !== prevStats.count) animateNumber(animatedEls.count, prevStats.count, newStats.count);
  if (newStats.done  !== prevStats.done)  animateNumber(animatedEls.done,  prevStats.done,  newStats.done);
  if (newStats.saved !== prevStats.saved) animateNumber(animatedEls.saved, prevStats.saved, newStats.saved, "%");
  if (newStats.sizeText !== prevStats.sizeText) {
    animatedEls.size.textContent = newStats.sizeText;
    animatedEls.size.classList.remove("counting");
    void animatedEls.size.offsetWidth;
    animatedEls.size.classList.add("counting");
    setTimeout(() => animatedEls.size.classList.remove("counting"), 450);
  }
  prevStats = newStats;
}

function renderStats() {
  const s = computeStats();
  animateStats({ count: s.count, done: s.done, saved: s.saved, sizeText: formatBytes(s.totalCompressed || s.totalOriginal) });
}

function updateButtons() {
  compressAllBtn.disabled = state.isCompressing || state.items.length === 0;
  downloadAllBtn.disabled = state.items.filter(i => i.status === "done").length === 0;
  const labelSpan = compressAllBtn.querySelector("span");
  if (labelSpan) labelSpan.textContent = state.isCompressing ? "Compressing…" : "Compress all";
}

function renderCompare() {
  const active = state.items.find(i => i.id === state.activeId) || state.items[0];
  if (!active) {
    comparePanel.hidden = true;
    emptyState.hidden   = false;
    return;
  }
  emptyState.hidden   = true;
  comparePanel.hidden = false;

  $("compareTitle").textContent = active.file.name;

  $("beforeImg").src = active.originalUrl;
  $("beforeSize").textContent = formatBytes(active.originalSize);
  $("beforeDims").textContent = active.originalWidth && active.originalHeight
    ? `${active.originalWidth}×${active.originalHeight}` : "—";

  const afterFrame = $("afterFrame");

  if (active.status === "done" && active.compressedUrl) {
    afterFrame.classList.remove("empty");
    afterFrame.innerHTML = `<img id="afterImg" alt="compressed" src="${active.compressedUrl}" />`;
    $("afterSize").textContent = formatBytes(active.compressedSize);
    $("afterDims").textContent = active.compressedWidth && active.compressedHeight
      ? `${active.compressedWidth}×${active.compressedHeight}` : "—";
  } else if (active.status === "compressing") {
    const pct = Math.round(active.progress);
    // Circumference of circle with r=36: 2*π*36 ≈ 226
    const circumference = 226;
    const offset = circumference - (active.progress / 100) * circumference;
    afterFrame.innerHTML = `
      <div class="after-progress">
        <div class="progress-ring-wrap">
          <svg class="progress-ring" viewBox="0 0 80 80">
            <defs>
              <linearGradient id="ringGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stop-color="#8b5cf6"/>
                <stop offset="100%" stop-color="#d946ef"/>
              </linearGradient>
            </defs>
            <circle class="progress-ring-bg" cx="40" cy="40" r="36"/>
            <circle class="progress-ring-fg" cx="40" cy="40" r="36" style="stroke-dashoffset:${offset}"/>
          </svg>
          <div class="progress-ring-percent">${pct}%</div>
        </div>
      </div>`;
  } else {
    afterFrame.classList.add("empty");
    afterFrame.innerHTML = "";
  }
}

function renderItemsList() {
  if (state.items.length === 0) {
    itemsList.innerHTML = "";
    return;
  }

  itemsList.innerHTML = state.items.map(it => {
    const saved = it.compressedSize
      ? Math.round((1 - it.compressedSize / it.originalSize) * 100)
      : 0;
    const isActive = it.id === state.activeId;

    const statusIcon =
      it.status === "done"
        ? `<svg class="item-status done check-draw" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>`
        : it.status === "compressing"
        ? `<svg class="item-status compressing" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="2" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="22"/><line x1="4.93" y1="4.93" x2="7.76" y2="7.76"/><line x1="16.24" y1="16.24" x2="19.07" y2="19.07"/><line x1="2" y1="12" x2="6" y2="12"/><line x1="18" y1="12" x2="22" y2="12"/><line x1="4.93" y1="19.07" x2="7.76" y2="16.24"/><line x1="16.24" y1="7.76" x2="19.07" y2="4.93"/></svg>`
        : "";

    const progress = it.status === "compressing"
      ? `<div class="item-progress"><div class="item-progress-bar" style="width:${it.progress}%"></div></div>`
      : "";

    const badge = it.compressedSize ? `<span class="item-badge">-${saved}%</span>` : "";
    const delay = Math.min(it._staggerDelay || 0, 0.4).toFixed(2);

    return `
      <div class="item ${isActive ? "active" : ""}" data-id="${it.id}" style="--delay:${delay}s">
        <div class="item-inner">
          <div class="item-thumb"><img src="${it.originalUrl}" alt="" /></div>
          <div class="item-info">
            <div class="item-name-row">
              <div class="item-name">${escapeHtml(it.file.name)}</div>
              ${statusIcon}
            </div>
            <div class="item-meta">
              <span>${formatBytes(it.originalSize)}</span>
              <span class="arrow">→</span>
              <span class="after ${it.compressedSize ? "" : "pending"}">${it.compressedSize ? formatBytes(it.compressedSize) : "—"}</span>
              ${badge}
            </div>
            ${progress}
          </div>
          <div class="item-actions">
            <button class="item-btn" data-action="download" ${it.status !== "done" ? "disabled" : ""} title="Download">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            </button>
            <button class="item-btn danger" data-action="remove" title="Remove">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </div>
      </div>
    `;
  }).join("");
}

itemsList.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-action]");
  if (btn) {
    e.stopPropagation();
    const id = btn.closest(".item").dataset.id;
    const item = state.items.find(i => i.id === id);
    if (!item) return;
    if (btn.dataset.action === "download") downloadItem(item);
    else if (btn.dataset.action === "remove") removeItem(id);
    return;
  }
  const itemEl = e.target.closest(".item");
  if (itemEl) setActive(itemEl.dataset.id);
});

function render() {
  renderStats();
  renderCompare();
  renderItemsList();
  updateButtons();
}

/* =================================================================
   ANIMATIONS & INTERACTIVE FX
   ================================================================= */

/* ---------- Ripple effect ---------- */
function addRipple(e, el) {
  const rect = el.getBoundingClientRect();
  const size = Math.max(rect.width, rect.height);
  const x = e.clientX - rect.left - size / 2;
  const y = e.clientY - rect.top - size / 2;
  const ripple = document.createElement("span");
  ripple.className = "ripple";
  ripple.style.width = ripple.style.height = size + "px";
  ripple.style.left = x + "px";
  ripple.style.top  = y + "px";
  el.appendChild(ripple);
  setTimeout(() => ripple.remove(), 650);
}
document.addEventListener("click", (e) => {
  const btn = e.target.closest(".btn, .seg, .icon-btn, .item-btn, .clear-btn");
  if (btn) addRipple(e, btn);
});

/* ---------- 3D tilt on stat cards + spotlight ---------- */
document.querySelectorAll(".stat-card").forEach(card => {
  card.addEventListener("mousemove", (e) => {
    const rect = card.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top)  / rect.height;
    const rx = -(y - 0.5) * 8;
    const ry = (x - 0.5) * 10;
    card.style.transform = `translateY(-4px) perspective(800px) rotateX(${rx}deg) rotateY(${ry}deg)`;
    card.style.setProperty("--mx", `${x * 100}%`);
    card.style.setProperty("--my", `${y * 100}%`);
  });
  card.addEventListener("mouseleave", () => {
    card.style.transform = "";
    card.style.setProperty("--mx", "50%");
    card.style.setProperty("--my", "50%");
  });
});

/* ---------- 3D tilt on panels ---------- */
document.querySelectorAll(".panel.tilt-card").forEach(panel => {
  panel.addEventListener("mousemove", (e) => {
    const rect = panel.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width;
    const y = (e.clientY - rect.top)  / rect.height;
    const rx = -(y - 0.5) * 3;
    const ry = (x - 0.5) * 4;
    panel.style.transform = `translateY(-2px) perspective(1200px) rotateX(${rx}deg) rotateY(${ry}deg)`;
    const inner = panel.querySelector(".panel-inner");
    if (inner) {
      inner.style.setProperty("--mx", `${x * 100}%`);
      inner.style.setProperty("--my", `${y * 100}%`);
    }
  });
  panel.addEventListener("mouseleave", () => {
    panel.style.transform = "";
    const inner = panel.querySelector(".panel-inner");
    if (inner) { inner.style.setProperty("--mx", "50%"); inner.style.setProperty("--my", "50%"); }
  });
});

/* ---------- Spotlight on segment buttons ---------- */
document.querySelectorAll(".seg").forEach(seg => {
  seg.addEventListener("mousemove", (e) => {
    const rect = seg.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top)  / rect.height) * 100;
    seg.style.setProperty("--mx", `${x}%`);
    seg.style.setProperty("--my", `${y}%`);
  });
});

/* ---------- Spotlight on items ---------- */
itemsList.addEventListener("mousemove", (e) => {
  const item = e.target.closest(".item");
  if (!item) return;
  const rect = item.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * 100;
  const y = ((e.clientY - rect.top)  / rect.height) * 100;
  item.style.setProperty("--mx", `${x}%`);
  item.style.setProperty("--my", `${y}%`);
});

/* ---------- Parallax blobs following cursor ---------- */
const blob1 = document.querySelector(".blob-1");
const blob2 = document.querySelector(".blob-2");
let mouseX = 0, mouseY = 0;
let curX = 0, curY = 0;
window.addEventListener("mousemove", (e) => {
  mouseX = (e.clientX / window.innerWidth - 0.5) * 2;
  mouseY = (e.clientY / window.innerHeight - 0.5) * 2;

  // Cursor glow follow
  if (cursorGlow) {
    cursorGlow.style.left = e.clientX + "px";
    cursorGlow.style.top  = e.clientY + "px";
  }
});
function animateBlobs() {
  curX += (mouseX - curX) * 0.04;
  curY += (mouseY - curY) * 0.04;
  if (blob1) blob1.style.translate = `${curX * 30}px ${curY * 20}px`;
  if (blob2) blob2.style.translate = `${curX * -50}px ${curY * -30}px`;
  requestAnimationFrame(animateBlobs);
}
requestAnimationFrame(animateBlobs);

/* ---------- Hide cursor glow when mouse leaves window ---------- */
document.addEventListener("mouseleave", () => {
  if (cursorGlow) cursorGlow.style.opacity = "0";
});
document.addEventListener("mouseenter", () => {
  if (cursorGlow) cursorGlow.style.opacity = "1";
});

/* ---------- Magnetic buttons ---------- */
document.querySelectorAll(".magnetic").forEach(btn => {
  btn.addEventListener("mousemove", (e) => {
    const rect = btn.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2;
    const y = e.clientY - rect.top  - rect.height / 2;
    btn.style.transform = `translate(${x * 0.15}px, ${y * 0.25}px) translateY(-2px) scale(1.03)`;
  });
  btn.addEventListener("mouseleave", () => {
    btn.style.transform = "";
  });
});

/* ---------- Confetti burst on complete ---------- */
function burstConfetti(count = 80) {
  const colors = ["#8b5cf6", "#d946ef", "#34d399", "#fbbf24", "#f472b6", "#60a5fa"];
  const originX = window.innerWidth / 2;
  const originY = window.innerHeight / 3;

  for (let i = 0; i < count; i++) {
    const piece = document.createElement("div");
    piece.className = "confetti-piece";
    piece.style.left = originX + "px";
    piece.style.top  = originY + "px";
    piece.style.background = colors[Math.floor(Math.random() * colors.length)];
    piece.style.borderRadius = Math.random() > 0.5 ? "2px" : "50%";
    piece.style.width  = (Math.random() * 8 + 6) + "px";
    piece.style.height = (Math.random() * 12 + 8) + "px";

    // Random trajectory
    const angle = Math.random() * Math.PI * 2;
    const velocity = Math.random() * 400 + 200;
    const vx = Math.cos(angle) * velocity;
    const vy = Math.sin(angle) * velocity - 200;

    piece.animate([
      { transform: "translate(0, 0) rotate(0deg)", opacity: 1 },
      { transform: `translate(${vx}px, ${vy + 800}px) rotate(${Math.random() * 720}deg)`, opacity: 0 }
    ], {
      duration: 2000 + Math.random() * 1500,
      easing: "cubic-bezier(0.1, 0.7, 0.3, 1)",
      fill: "forwards",
    });

    document.body.appendChild(piece);
    setTimeout(() => piece.remove(), 3500);
  }
}

/* ================================================================= */

// Initial render
render();
