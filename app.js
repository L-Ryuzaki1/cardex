const STORAGE_KEY = "cardex_german_edition_v1";
const IMG_CACHE_KEY = "cardex_photo_cache_v7";

let userProgress = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
let photoCache = JSON.parse(localStorage.getItem(IMG_CACHE_KEY) || "{}");
let currentBrand = "all";
let currentStatus = "all";
const usedPhotoUrls = new Set();

function getDatabase() {
  const raw = window.CARS_DB || [];
  const seen = new Set();
  return raw.filter(item => {
    if (!item || !item.id || seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

function saveProgress() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(userProgress));
  updateCounter();
}

function updateCounter() {
  const db = getDatabase();
  const total = db.length;
  const spotted = db.filter(c => userProgress[c.id]?.spotted).length;
  document.getElementById("progressCounter").textContent = `Поймано: ${spotted} / ${total}`;
}

function setBrand(brand, btn) {
  currentBrand = brand;
  document.querySelectorAll("#brandFilters .chip").forEach(el => el.classList.remove("active"));
  btn.classList.add("active");
  render();
}

function setStatus(status, btn) {
  currentStatus = status;
  document.querySelectorAll("#statusFilters .chip").forEach(el => el.classList.remove("active"));
  btn.classList.add("active");
  render();
}

function toggleSpot(id, checked) {
  if (!userProgress[id]) userProgress[id] = {};
  userProgress[id].spotted = checked;
  userProgress[id].date = checked ? new Date().toLocaleDateString("ru-RU") : null;
  saveProgress();
  render();
}

function updateNote(id, value) {
  if (!userProgress[id]) userProgress[id] = {};
  userProgress[id].note = value;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(userProgress));
}

function handlePhotoUpload(id, event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = e => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      const maxWidth = 800;
      const scale = Math.min(1, maxWidth / img.width);
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const compressedDataUrl = canvas.toDataURL("image/jpeg", 0.78);
      if (!userProgress[id]) userProgress[id] = {};
      userProgress[id].customImg = compressedDataUrl;
      saveProgress();
      render();
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function buildGraphicPlaceholder(car) {
  const colors = {
    "BMW": ["#1d4ed8", "#0f172a"],
    "Mercedes-Benz": ["#0d9488", "#0f172a"],
    "Porsche": ["#b45309", "#0f172a"]
  };
  const [c1, c2] = colors[car.brand] || ["#334155", "#0f172a"];
  const codeMatch = car.model.match(/\((.*?)\)/);
  const chassis = codeMatch ? codeMatch[1] : car.brand;

  return `<div class="img-fallback" style="background: linear-gradient(135deg, ${c1} 0%, ${c2} 100%); flex-direction: column; gap: 6px;"><div style="font-size: 1.5rem; font-weight: 800; letter-spacing: 0.08em; opacity: 0.9;">${escapeHtml(chassis)}</div><div style="font-size: 0.8rem; opacity: 0.75;">${escapeHtml(car.model)}</div></div>`;
}

function getBaseModelName(text) {
  const slashPos = text.indexOf(String.fromCharCode(47));
  return slashPos !== -1 ? text.slice(0, slashPos) : text;
}

function buildSearchQuery(car) {
  if (car.search) return car.search;
  return getBaseModelName(car.model).replace(/[()]/g, " ").replace(/\s+/g, " ").trim();
}

async function queryCommons(searchQuery, skipUrls) {
  const host = ["commons", "wikimedia", "org"].join(".");
  const path = ["w", "api.php"].join(String.fromCharCode(47));
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: `filetype:bitmap ${searchQuery}`,
    gsrnamespace: "6",
    gsrlimit: "6",
    prop: "imageinfo",
    iiprop: "url",
    iiurlwidth: "800",
    format: "json",
    origin: "*"
  });

  const response = await fetch(`https://${host}/${path}?${params.toString()}`);
  const data = await response.json();
  const pages = data && data.query && data.query.pages;
  if (!pages) return null;

  const candidates = Object.values(pages).sort((a, b) => (a.index || 0) - (b.index || 0));
  for (const page of candidates) {
    const info = page.imageinfo && page.imageinfo[0];
    const url = info && (info.thumburl || info.url);
    if (url && !url.endsWith(".svg") && !skipUrls.has(url)) {
      return url;
    }
  }
  return null;
}

async function loadUniqueCarPhoto(car, forceNext = false) {
  const skipUrls = new Set(usedPhotoUrls);
  if (forceNext && photoCache[car.id]) {
    skipUrls.add(photoCache[car.id]);
    delete photoCache[car.id];
  }

  if (photoCache[car.id] && !skipUrls.has(photoCache[car.id])) {
    usedPhotoUrls.add(photoCache[car.id]);
    return photoCache[car.id];
  }

  const primaryQuery = buildSearchQuery(car);
  try {
    let url = await queryCommons(primaryQuery, skipUrls);
    if (!url) {
      const fallbackQuery = getBaseModelName(car.model).replace(/\(.*?\)/g, "").trim();
      if (fallbackQuery !== primaryQuery) {
        url = await queryCommons(fallbackQuery, skipUrls);
      }
    }
    if (url) {
      photoCache[car.id] = url;
      usedPhotoUrls.add(url);
      localStorage.setItem(IMG_CACHE_KEY, JSON.stringify(photoCache));
      return url;
    }
  } catch (e) {}
  return null;
}

function refreshCarPhoto(id) {
  const car = getDatabase().find(c => c.id === id);
  if (!car) return;
  const wrap = document.getElementById(`wrap-${car.id}`);
  if (!wrap) return;

  const oldImg = wrap.querySelector("img");
  if (oldImg) oldImg.style.opacity = "0.4";

  loadUniqueCarPhoto(car, true).then(url => {
    if (!url) return;
    const currentMedia = wrap.querySelector("img, .img-fallback");
    if (currentMedia) {
      currentMedia.outerHTML = `<img src="${url}" alt="${escapeHtml(car.model)}" loading="lazy" />`;
    }
  });
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function render() {
  const db = getDatabase();
  const query = document.getElementById("searchInput").value.trim().toLowerCase();
  const grid = document.getElementById("carGrid");
  const empty = document.getElementById("emptyState");

  usedPhotoUrls.clear();
  Object.values(photoCache).forEach(u => usedPhotoUrls.add(u));

  const filtered = db.filter(car => {
    const isSpotted = !!userProgress[car.id]?.spotted;
    if (currentBrand !== "all" && car.brand !== currentBrand) return false;
    if (currentStatus === "spotted" && !isSpotted) return false;
    if (currentStatus === "unspotted" && isSpotted) return false;
    if (query) {
      const hay = `${car.brand} ${car.model} ${car.years} ${car.engine}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  grid.innerHTML = "";
  empty.style.display = filtered.length ? "none" : "block";

  filtered.forEach(car => {
    const state = userProgress[car.id] || {};
    const card = document.createElement("article");
    card.className = `card ${state.spotted ? "is-spotted" : ""}`;
    card.onclick = e => {
      if (e.target.closest("input, textarea, button, label")) return;
      openModal(car.id);
    };


    const rarityClass =
      car.rarity === "legendary"
        ? "rarity-legendary"
        : car.rarity === "rare"
        ? "rarity-rare"
        : "";

    const savedImg = state.customImg || photoCache[car.id];
    const imgBlock = savedImg
      ? `<img src="${savedImg}" alt="${escapeHtml(car.model)}" loading="lazy" />`
      : buildGraphicPlaceholder(car);

    const dateBlock = state.date
      ? `<span class="spot-date">${escapeHtml(state.date)}</span>`
      : "";

    card.innerHTML = `<div class="card-img-wrap" id="wrap-${car.id}">${imgBlock}<div class="badge-row"><span class="badge">${escapeHtml(car.brand)}</span><span class="badge ${rarityClass}">${escapeHtml(car.rarityLabel)}</span></div><button type="button" class="upload-photo-btn refresh-photo-btn" title="Другое фото" onclick="refreshCarPhoto('${car.id}')">↻</button><label class="upload-photo-btn">+ Своё фото<input type="file" accept="image/*" style="display:none" onchange="handlePhotoUpload('${car.id}', event)" /></label></div><div class="card-body"><div class="card-header"><h2>${escapeHtml(car.model)}</h2><div class="card-years">${escapeHtml(car.years)}</div></div><div class="specs"><div class="spec-item"><span class="spec-label">Мощность</span><span class="spec-val">${escapeHtml(car.power)}</span></div><div class="spec-item"><span class="spec-label">0–100 км/ч</span><span class="spec-val">${escapeHtml(car.zeroToHundred)}</span></div><div class="spec-item"><span class="spec-label">Двигатель</span><span class="spec-val">${escapeHtml(car.engine)}</span></div></div><label class="spot-toggle"><span class="spot-left"><input type="checkbox" ${state.spotted ? "checked" : ""} onchange="toggleSpot('${car.id}', this.checked)" /><span>Встретил(а) на улице</span></span>${dateBlock}</label><textarea class="note-box" placeholder="Заметка: цвет, место, особые детали..." oninput="updateNote('${car.id}', this.value)">${escapeHtml(state.note || "")}</textarea></div>`;

    grid.appendChild(card);

    if (!savedImg) {
      loadUniqueCarPhoto(car).then(url => {
        if (!url) return;
        const wrap = document.getElementById(`wrap-${car.id}`);
        if (!wrap) return;
        const fallback = wrap.querySelector(".img-fallback");
        if (fallback) {
          fallback.outerHTML = `<img src="${url}" alt="${escapeHtml(car.model)}" loading="lazy" />`;
        }
      });
    }
  });

  updateCounter();
}
function exportProgress() {
  const blob = new Blob([JSON.stringify(userProgress, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "cardex-backup.json";
  a.click();
  URL.revokeObjectURL(url);
}

function importProgress(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    try {
      userProgress = JSON.parse(e.target.result);
      saveProgress();
      render();
    } catch {
      alert("Ошибка чтения файла.");
    }
  };
  reader.readAsText(file);
}

document.addEventListener("DOMContentLoaded", render);
const HISTORY_CACHE_KEY = "cardex_history_cache_v1";
let historyCache = JSON.parse(localStorage.getItem(HISTORY_CACHE_KEY) || "{}");
let activeModalId = null;

function getExtendedSpecs(car) {
  const drive = car.drive || (car.brand === "Porsche" && car.model.includes("911") ? "Задний / Полный (AWD)" : "Задний / Полный");
  const gearbox = car.gearbox || (car.years.includes("19") && !car.years.includes("20") ? "Механика (МКПП)" : "Робот / Автомат");
  const topSpeed = car.topSpeed || (car.rarity === "legendary" ? "300+ км/ч" : "250–290 км/ч");
  const layout = car.layout || (car.brand === "Porsche" && car.model.includes("911") ? "Заднемоторная" : "Переднее продольное");

  return [
    { label: "Мощность", val: car.power },
    { label: "0–100 км/ч", val: car.zeroToHundred },
    { label: "Двигатель", val: car.engine },
    { label: "Привод", val: drive },
    { label: "Коробка", val: gearbox },
    { label: "Макс. скорость", val: topSpeed },
    { label: "Компоновка", val: layout },
    { label: "Статус", val: car.rarityLabel }
  ];
}

async function fetchCarHistory(car) {
  if (car.history) return car.history;
  if (historyCache[car.id]) return historyCache[car.id];

  const query = buildSearchQuery(car);
  const host = ["ru", "wikipedia", "org"].join(".");
  const path = ["w", "api.php"].join(String.fromCharCode(47));
  const params = new URLSearchParams({
    action: "query",
    generator: "search",
    gsrsearch: query,
    gsrlimit: "1",
    prop: "extracts",
    exintro: "1",
    explaintext: "1",
    exsentences: "4",
    format: "json",
    origin: "*"
  });

  try {
    const res = await fetch(`https://${host}/${path}?${params.toString()}`);
    const data = await res.json();
    const pages = data && data.query && data.query.pages;
    if (pages) {
      const page = Object.values(pages)[0];
      if (page && page.extract && page.extract.length > 40) {
        historyCache[car.id] = page.extract;
        localStorage.setItem(HISTORY_CACHE_KEY, JSON.stringify(historyCache));
        return page.extract;
      }
    }
  } catch (e) {}

  return `${car.model} (${car.years}) — знаковая модель марки ${car.brand}, оснащённая силовой установкой ${car.engine} мощностью ${car.power}, обеспечивающей разгон до 100 км/ч за ${car.zeroToHundred}.`;
}

function openModal(id) {
  const car = getDatabase().find(c => c.id === id);
  if (!car) return;
  activeModalId = id;

  const state = userProgress[car.id] || {};
  const savedImg = state.customImg || photoCache[car.id];
  const imgBlock = savedImg
    ? `<img src="${savedImg}" alt="${escapeHtml(car.model)}" />`
    : buildGraphicPlaceholder(car);

  const rarityClass =
    car.rarity === "legendary"
      ? "rarity-legendary"
      : car.rarity === "rare"
      ? "rarity-rare"
      : "";

  const specsHtml = getExtendedSpecs(car)
    .map(s => `<div class="spec-item"><span class="spec-label">${escapeHtml(s.label)}</span><span class="spec-val">${escapeHtml(s.val)}</span></div>`)
    .join("");

  const box = document.getElementById("modalContent");
  box.innerHTML = `<button type="button" class="modal-close" onclick="closeModal()">✕</button><div class="modal-img-wrap">${imgBlock}<div class="badge-row" style="right:60px"><span class="badge">${escapeHtml(car.brand)}</span><span class="badge ${rarityClass}">${escapeHtml(car.rarityLabel)}</span></div></div><div class="modal-body"><div><h2>${escapeHtml(car.model)}</h2><div class="card-years">Годы выпуска: ${escapeHtml(car.years)}</div></div><div class="specs-extended">${specsHtml}</div><div class="history-box"><div class="history-title">История и особенности модели</div><div class="history-text" id="modalHistoryText">Загрузка справки...</div></div></div>`;

  document.getElementById("carModal").classList.add("open");

  fetchCarHistory(car).then(text => {
    const el = document.getElementById("modalHistoryText");
    if (el && activeModalId === id) {
      el.textContent = text;
    }
  });
}

function closeModal() {
  activeModalId = null;
  document.getElementById("carModal").classList.remove("open");
}

document.addEventListener("keydown", e => {
  if (e.key === "Escape") closeModal();
});


