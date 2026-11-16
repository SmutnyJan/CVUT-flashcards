/*
 * ČVUT kartičky – čistě lokální verze.
 * Každá podsložka images/ je jeden předmět (images/MPI/, images/HCM/, images/MPL/ …).
 * Soubor images.js (generuje ho update_images.py) obsahuje pro každý předmět jen názvy úplných obrázků.
 * Prohlížeč si vytváří cestu k zamazané verzi *_flipped se stejnou příponou.
 * Žádný GitHub API, žádné požadavky na server, žádné nahrávání souborů.
 *
 * Hodnocení: kartička přetažená doprava („vím“, šipka →) se vyřadí, doleva („nevím“, šipka ←)
 * se zařadí do seznamu „nevím“. Další kartička se se šancí 20 % vybere náhodně ze seznamu „nevím“,
 * jinak přijde následující nová. Když nové dojdou, opakují se už jen kartičky ze seznamu „nevím“.
 */
const $ = (id) => document.getElementById(id);
const elements = {
  sourceLabel: $("sourceLabel"), sourceInfo: document.querySelector(".source-info"),
  counterLabel: $("counterLabel"), flashcard: $("flashcard"), emptyState: $("emptyState"),
  emptyTitle: $("emptyTitle"), emptyText: $("emptyText"), cardNumber: $("cardNumber"),
  cardTitle: $("cardTitle"), sideBadge: $("sideBadge"), cardImage: $("cardImage"),
  previewButton: $("previewButton"), cardHelp: $("cardHelp"), studyControls: $("studyControls"),
  flipButton: $("flipButton"), flipButtonText: $("flipButtonText"),
  knownButton: $("knownButton"), unknownButton: $("unknownButton"),
  progressSection: $("progressSection"), knownCount: $("knownCount"), unknownCount: $("unknownCount"),
  restCount: $("restCount"), progressKnown: $("progressKnown"), progressUnknown: $("progressUnknown"),
  doneState: $("doneState"), restartButton: $("restartButton"),
  subjectTabs: $("subjectTabs"), subjectKicker: $("subjectKicker"),
  viewer: $("viewer"), viewerImage: $("viewerImage"), viewerTitle: $("viewerTitle"),
  viewerCanvas: $("viewerCanvas"), viewerClose: $("viewerClose"), zoomIn: $("zoomIn"),
  zoomOut: $("zoomOut"), zoomReset: $("zoomReset"), zoomLevel: $("zoomLevel"), toast: $("toast"),
};

let subjects = [];       // předměty z images.js: [{ id, cards }]
let subjectId = null;    // právě procvičovaný předmět
const sessions = {};     // rozpracované procvičování ostatních předmětů (drží se, dokud je stránka otevřená)
let cards = [];          // kartičky aktuálního předmětu
let deck = [];           // nové (ještě nezobrazené) kartičky v zamíchaném pořadí
let unknown = [];        // seznam „nevím“
let knownCount = 0;      // počet vyřazených kartiček („vím“)
let cardIndex = -1;
let lastIndex = -1;
let fromUnknown = false; // aktuální kartička pochází ze seznamu „nevím“
let reviewOnly = false;  // nové kartičky došly, opakují se jen „nevím“
let isRevealed = false;
let busy = false;        // karta právě odlétá, další vstup se ignoruje
let toastTimeout = 0;
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|svg)$/i;
const UNKNOWN_CHANCE = 0.2;
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
// Popisky předmětů v hlavičce; předmět bez popisku ukáže jen název své složky.
const SUBJECT_TITLES = { MPI: "NI-MPI · Matematika pro informatiku" };
const SUBJECT_STORAGE_KEY = "cvut-flashcards:subject";

function shuffled(count, avoidFirst = -1) {
  const result = Array.from({ length: count }, (_, i) => i);
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  if (result.length > 1 && result[0] === avoidFirst) {
    [result[0], result[1]] = [result[1], result[0]];
  }
  return result;
}

function showEmpty(title, description) {
  elements.doneState.hidden = true;
  elements.flashcard.hidden = true;
  elements.studyControls.hidden = true;
  elements.progressSection.hidden = true;
  elements.emptyState.hidden = false;
  elements.emptyTitle.textContent = title;
  elements.emptyText.textContent = description;
  elements.counterLabel.textContent = "0 / 0";
}

function showToast(message) {
  clearTimeout(toastTimeout);
  elements.toast.textContent = message;
  elements.toast.hidden = false;
  toastTimeout = setTimeout(() => { elements.toast.hidden = true; }, 3700);
}

function cardsLabel(count) {
  const word = count === 1 ? "kartička" : count >= 2 && count <= 4 ? "kartičky" : "kartiček";
  return `${count} ${word}`;
}

function loadManifest() {
  // images.js je obyčejný JS soubor, takže funguje i při otevření index.html přes file://.
  const manifest = window.FLASHCARD_IMAGES && typeof window.FLASHCARD_IMAGES === "object" ? window.FLASHCARD_IMAGES : {};
  subjects = Object.entries(manifest).map(([id, names]) => ({ id, cards: buildCards(id, Array.isArray(names) ? names : []) }));
  renderSubjectTabs();
  if (!subjects.length) {
    showEmpty("Zatím žádné předměty", "Ve složce images/ vytvoř pro každý předmět podsložku (např. images/MPI/), vlož do ní obrázky a spusť update_images.py.");
    elements.sourceLabel.textContent = `Lokální obrázky · ${cardsLabel(0)}`;
    return;
  }
  const wanted = subjectFromHash() || storedSubject();
  const initial = subjects.find((subject) => subject.id === wanted) || subjects.find((subject) => subject.cards.length) || subjects[0];
  selectSubject(initial.id);
}

function buildCards(subject, names) {
  const unique = [...new Set(names.filter((name) => typeof name === "string" && IMAGE_EXT.test(name) && !/_flipped\.[^.]+$/i.test(name)))];
  const fileUrl = (filename) => `images/${encodeURIComponent(subject)}/${encodeURIComponent(filename)}`;
  return unique.map((fullName) => {
    const dot = fullName.lastIndexOf(".");
    const stem = fullName.slice(0, dot);
    const ext = fullName.slice(dot);
    return {
      displayName: stem,
      full: fileUrl(fullName),
      blurred: fileUrl(`${stem}_flipped${ext}`),
    };
  });
}

function renderSubjectTabs() {
  elements.subjectTabs.hidden = subjects.length < 2;
  elements.subjectTabs.replaceChildren(...subjects.map(({ id, cards: subjectCards }) => {
    const tab = document.createElement("button");
    tab.type = "button";
    tab.className = "subject-tab";
    tab.dataset.subject = id;
    tab.setAttribute("aria-pressed", "false");
    tab.setAttribute("aria-label", `${id} – ${cardsLabel(subjectCards.length)}`);
    const count = document.createElement("span");
    count.className = "subject-count";
    count.textContent = subjectCards.length;
    tab.append(id, count);
    tab.addEventListener("click", () => selectSubject(id));
    return tab;
  }));
}

function selectSubject(id) {
  const next = subjects.find((subject) => subject.id === id);
  if (!next || busy || next.id === subjectId) return;
  // Rozpracované procvičování předmětu, ze kterého odcházíme, si schováme na později.
  if (subjectId && cards.length) sessions[subjectId] = { deck, unknown, knownCount, cardIndex, lastIndex, fromUnknown, reviewOnly, isRevealed };
  subjectId = next.id;
  cards = next.cards;
  resetCardMotion();
  rememberSubject();
  for (const tab of elements.subjectTabs.querySelectorAll(".subject-tab")) tab.setAttribute("aria-pressed", String(tab.dataset.subject === subjectId));
  elements.subjectKicker.textContent = SUBJECT_TITLES[subjectId] || subjectId;
  document.title = `${subjectId} kartičky – procvičování definic`;
  elements.sourceLabel.textContent = `Lokální obrázky · ${cardsLabel(cards.length)}`;
  elements.sourceInfo.classList.toggle("ready", cards.length > 0);
  if (!cards.length) {
    showEmpty("Zatím žádné kartičky", `Vlož obrázky do složky images/${subjectId}/ a spusť update_images.py, který je zapíše do images.js.`);
    return;
  }
  elements.emptyState.hidden = true;
  const saved = sessions[subjectId];
  if (!saved) { lastIndex = -1; startSession(); return; }
  ({ deck, unknown, knownCount, cardIndex, lastIndex, fromUnknown, reviewOnly, isRevealed } = saved);
  if (cardIndex < 0) { showDone(); return; }
  showStudyView();
  renderCard();
}

function subjectFromHash() {
  let wanted = "";
  try { wanted = decodeURIComponent(location.hash.slice(1)).toLowerCase(); } catch { /* neplatný hash */ }
  return subjects.find((subject) => subject.id.toLowerCase() === wanted)?.id;
}
function storedSubject() {
  try { return localStorage.getItem(SUBJECT_STORAGE_KEY); } catch { return null; }
}
function rememberSubject() {
  try { localStorage.setItem(SUBJECT_STORAGE_KEY, subjectId); } catch { /* úložiště není dostupné */ }
  try {
    // URL se skládá z aktuální adresy, aby ji nerozhodila případná značka <base>.
    const url = new URL(location.href);
    url.hash = subjectId;
    history.replaceState(null, "", url);
  } catch { /* např. omezení u file:// */ }
}

function showStudyView() {
  elements.doneState.hidden = true;
  elements.flashcard.hidden = false;
  elements.studyControls.hidden = false;
  elements.progressSection.hidden = false;
}

function startSession() {
  deck = shuffled(cards.length, lastIndex);
  unknown = [];
  knownCount = 0;
  reviewOnly = false;
  cardIndex = -1;
  showStudyView();
  nextCard();
}

function pickNext() {
  // Právě zobrazenou kartičku vynecháme, aby se hned nezopakovala (pokud je z čeho vybírat).
  const pool = unknown.filter((index) => index !== cardIndex);
  const randomFrom = (list) => list[Math.floor(Math.random() * list.length)];
  if (deck.length) {
    if (pool.length && Math.random() < UNKNOWN_CHANCE) return { index: randomFrom(pool), fromUnknown: true };
    return { index: deck.shift(), fromUnknown: false };
  }
  if (unknown.length) return { index: randomFrom(pool.length ? pool : unknown), fromUnknown: true };
  return null;
}

function nextCard() {
  if (!deck.length && unknown.length && !reviewOnly) {
    reviewOnly = true;
    showToast("Nové kartičky došly – teď se opakují jen ty z „nevím“.");
  }
  const next = pickNext();
  if (!next) { showDone(); return; }
  cardIndex = lastIndex = next.index;
  fromUnknown = next.fromUnknown;
  isRevealed = false;
  renderCard();
}

function renderCard() {
  const card = cards[cardIndex];
  const display = card.displayName.replace(/[_-]+/g, " ");
  elements.cardNumber.textContent = fromUnknown ? "OPAKOVÁNÍ · NEVÍM" : `KARTIČKA ${cards.length - deck.length} Z ${cards.length}`;
  elements.cardNumber.classList.toggle("is-repeat", fromUnknown);
  elements.cardTitle.textContent = display;
  elements.cardImage.src = isRevealed ? card.full : card.blurred;
  elements.cardImage.alt = `${display} – ${isRevealed ? "úplné znění" : "zamazaná verze"}`;
  elements.sideBadge.textContent = isRevealed ? "ŘEŠENÍ" : "ZADÁNÍ";
  elements.flipButtonText.textContent = isRevealed ? "Zpět na zadání" : "Otočit kartu";
  elements.cardHelp.textContent = isRevealed ? "Umíš ji? Přetáhni kartu doprava, jinak doleva." : "Zkus si definici vybavit, potom otoč kartu.";
  elements.flashcard.classList.toggle("is-revealed", isRevealed);
  renderProgress();
}

function renderProgress() {
  const total = cards.length;
  elements.counterLabel.textContent = `${total - deck.length} / ${total}`;
  elements.knownCount.textContent = knownCount;
  elements.unknownCount.textContent = unknown.length;
  elements.restCount.textContent = total - knownCount - unknown.length;
  elements.progressKnown.style.width = `${100 * knownCount / total}%`;
  elements.progressUnknown.style.width = `${100 * unknown.length / total}%`;
}

function showDone() {
  const hadFocus = elements.studyControls.contains(document.activeElement);
  cardIndex = -1;
  elements.flashcard.hidden = true;
  elements.studyControls.hidden = true;
  elements.doneState.hidden = false;
  elements.progressSection.hidden = false;
  renderProgress();
  if (hadFocus) elements.restartButton.focus();
}

function flipCard() {
  if (busy || cardIndex < 0) return;
  isRevealed = !isRevealed;
  renderCard();
}

// „Vím“ kartičku vyřadí (i ze seznamu „nevím“), „nevím“ ji do seznamu přidá – pokud už tam je, zůstane.
async function answer(known) {
  if (busy || cardIndex < 0) return;
  busy = true;
  const position = unknown.indexOf(cardIndex);
  if (known) {
    knownCount++;
    if (position !== -1) unknown.splice(position, 1);
  } else if (position === -1) {
    unknown.push(cardIndex);
  }
  renderProgress();
  await flyOut(known ? 1 : -1);
  nextCard();
  // Na obrázek má smysl čekat jen tehdy, když je karta mezitím odlétnutá (neviditelná).
  if (cardIndex >= 0 && !animationsOff()) await imageReady(elements.cardImage);
  resetCardMotion();
  if (cardIndex >= 0) flyIn();
  busy = false;
}

// --- Animace karty (Web Animations API; při zapnutém „omezit pohyb“ se přeskočí) ---
let cardAnimation = null;

function animationsOff() { return reduceMotion.matches || typeof elements.flashcard.animate !== "function"; }
function animateCard(keyframes, options) {
  if (cardAnimation) cardAnimation.cancel();
  cardAnimation = null;
  if (animationsOff()) return Promise.resolve();
  const animation = elements.flashcard.animate(keyframes, options);
  cardAnimation = animation;
  return new Promise((resolve) => { animation.onfinish = resolve; animation.oncancel = resolve; });
}
function resetCardMotion() {
  if (cardAnimation) cardAnimation.cancel();
  cardAnimation = null;
  elements.flashcard.classList.remove("is-dragging", "swipe-know", "swipe-unknown");
  elements.flashcard.style.transform = "";
  elements.flashcard.style.removeProperty("--swipe");
}
function showSwipeHint(direction, strength) {
  elements.flashcard.classList.toggle("swipe-know", direction > 0);
  elements.flashcard.classList.toggle("swipe-unknown", direction < 0);
  elements.flashcard.style.setProperty("--swipe", strength.toFixed(2));
}
function flyOut(direction) {
  const card = elements.flashcard;
  const from = card.style.transform || "none";
  const distance = Math.min(window.innerWidth, card.offsetWidth * 1.2);
  showSwipeHint(direction, 1);
  return animateCard([
    { transform: from, opacity: 1 },
    { transform: `translateX(${direction * distance}px) rotate(${direction * 14}deg)`, opacity: 0 },
  ], { duration: 280, easing: from === "none" ? "ease-in" : "ease-out", fill: "forwards" });
}
function flyIn() {
  animateCard([
    { transform: "translateY(14px) scale(.97)", opacity: 0 },
    { transform: "none", opacity: 1 },
  ], { duration: 240, easing: "cubic-bezier(.2, .8, .3, 1)" });
}
function snapBack() {
  const from = elements.flashcard.style.transform || "none";
  resetCardMotion();
  animateCard([{ transform: from }, { transform: "none" }], { duration: 220, easing: "cubic-bezier(.2, .8, .3, 1)" });
}
// Počká na obrázek další kartičky (nejvýš 600 ms), aby nepřiletěla se starým obrázkem.
function imageReady(image) {
  if (image.complete || typeof image.decode !== "function") return Promise.resolve();
  return Promise.race([image.decode().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 600))]);
}

// --- Swipe: přetažení karty doprava = vím, doleva = nevím (myš i dotyk) ---
const SWIPE_START = 10; // px, od kdy se vodorovný pohyb bere jako přetahování
const swipe = { pointerId: null, active: false, startX: 0, startY: 0, dx: 0, lastX: 0, lastTime: 0, velocity: 0 };
let suppressClick = false;

function swipeThreshold() { return Math.min(120, elements.flashcard.offsetWidth * 0.3); }

elements.flashcard.addEventListener("pointerdown", (event) => {
  if (busy || cardIndex < 0 || swipe.pointerId !== null) return;
  if (event.pointerType === "mouse" && event.button !== 0) return;
  Object.assign(swipe, {
    pointerId: event.pointerId, active: false, startX: event.clientX, startY: event.clientY,
    dx: 0, lastX: event.clientX, lastTime: event.timeStamp, velocity: 0,
  });
});
document.addEventListener("pointermove", (event) => {
  if (event.pointerId !== swipe.pointerId) return;
  const dx = event.clientX - swipe.startX;
  const dy = event.clientY - swipe.startY;
  if (!swipe.active) {
    // Převážně svislý pohyb není swipe – stránka se normálně posouvá.
    if (Math.abs(dy) > SWIPE_START && Math.abs(dy) > Math.abs(dx)) { swipe.pointerId = null; return; }
    if (Math.abs(dx) < SWIPE_START) return;
    swipe.active = true;
    resetCardMotion();
    elements.flashcard.classList.add("is-dragging");
    try { elements.flashcard.setPointerCapture(event.pointerId); } catch { /* ukazatel už není aktivní */ }
  }
  const dt = event.timeStamp - swipe.lastTime;
  if (dt > 0) swipe.velocity = (event.clientX - swipe.lastX) / dt;
  swipe.lastX = event.clientX;
  swipe.lastTime = event.timeStamp;
  swipe.dx = dx;
  elements.flashcard.style.transform = `translateX(${dx}px) rotate(${clamp(dx * 0.03, -10, 10)}deg)`;
  showSwipeHint(dx, Math.min(1, Math.abs(dx) / swipeThreshold()));
});
function endSwipe(event) {
  if (event.pointerId !== swipe.pointerId) return;
  const { active, dx, velocity, lastTime } = swipe;
  swipe.pointerId = null;
  swipe.active = false;
  if (!active) return;
  elements.flashcard.classList.remove("is-dragging");
  // Kliknutí, které po přetažení myší následuje, nesmí otevřít zvětšený obrázek.
  suppressClick = true;
  setTimeout(() => { suppressClick = false; });
  const recentVelocity = event.timeStamp - lastTime < 100 ? velocity : 0;
  const flick = Math.abs(dx) > 40 && Math.abs(recentVelocity) > 0.5 && Math.sign(recentVelocity) === Math.sign(dx);
  if (event.type === "pointerup" && (Math.abs(dx) >= swipeThreshold() || flick)) answer(dx > 0);
  else snapBack();
}
document.addEventListener("pointerup", endSwipe);
document.addEventListener("pointercancel", endSwipe);
elements.flashcard.addEventListener("lostpointercapture", endSwipe);
elements.flashcard.addEventListener("click", (event) => {
  if (!suppressClick) return;
  event.preventDefault();
  event.stopPropagation();
}, true);

// --- Zvětšovací prohlížeč: myš, kolečko, dvojklik, dotykové tažení a pinch-to-zoom ---
let zoom = 1;
let offsetX = 0;
let offsetY = 0;
const fingers = new Map();
let dragStart = null;
let pinchStart = null;
let priorFocus = null;

function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
function renderZoom() {
  elements.viewerImage.style.transform = `translate(${offsetX}px, ${offsetY}px) scale(${zoom})`;
  elements.zoomLevel.textContent = `${Math.round(zoom * 100)} %`;
}
function setZoom(nextZoom) {
  zoom = clamp(nextZoom, 1, 6);
  if (zoom === 1) { offsetX = 0; offsetY = 0; }
  renderZoom();
}
function resetZoom() { offsetX = 0; offsetY = 0; setZoom(1); }
function openViewer() {
  if (cardIndex < 0 || busy) return;
  priorFocus = document.activeElement;
  elements.viewerImage.src = elements.cardImage.src;
  elements.viewerImage.alt = elements.cardImage.alt;
  elements.viewerTitle.textContent = elements.cardTitle.textContent;
  elements.viewer.hidden = false;
  document.body.style.overflow = "hidden";
  resetZoom();
  elements.viewerClose.focus();
}
function closeViewer() {
  if (elements.viewer.hidden) return;
  elements.viewer.hidden = true;
  document.body.style.overflow = "";
  fingers.clear();
  dragStart = null;
  pinchStart = null;
  if (priorFocus && typeof priorFocus.focus === "function") priorFocus.focus();
}
function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
function midpoint(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }
function resetGesture() {
  const points = [...fingers.values()];
  if (points.length === 1) dragStart = { x: points[0].x, y: points[0].y, offsetX, offsetY };
  if (points.length === 2) {
    const mid = midpoint(points[0], points[1]);
    pinchStart = { dist: distance(points[0], points[1]), zoom, x: mid.x, y: mid.y, offsetX, offsetY };
  }
}

elements.viewerCanvas.addEventListener("pointerdown", (event) => {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  elements.viewerCanvas.setPointerCapture(event.pointerId);
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  resetGesture();
});
elements.viewerCanvas.addEventListener("pointermove", (event) => {
  if (!fingers.has(event.pointerId)) return;
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  const points = [...fingers.values()];
  if (points.length === 1 && dragStart && zoom > 1) {
    offsetX = dragStart.offsetX + points[0].x - dragStart.x;
    offsetY = dragStart.offsetY + points[0].y - dragStart.y;
    renderZoom();
  } else if (points.length === 2 && pinchStart) {
    const mid = midpoint(points[0], points[1]);
    zoom = clamp(pinchStart.zoom * distance(points[0], points[1]) / Math.max(pinchStart.dist, 1), 1, 6);
    offsetX = zoom === 1 ? 0 : pinchStart.offsetX + mid.x - pinchStart.x;
    offsetY = zoom === 1 ? 0 : pinchStart.offsetY + mid.y - pinchStart.y;
    renderZoom();
  }
});
for (const eventType of ["pointerup", "pointercancel", "lostpointercapture"]) {
  elements.viewerCanvas.addEventListener(eventType, (event) => {
    fingers.delete(event.pointerId);
    dragStart = null;
    pinchStart = null;
    resetGesture();
  });
}
elements.viewerCanvas.addEventListener("wheel", (event) => {
  event.preventDefault();
  setZoom(zoom * (event.deltaY < 0 ? 1.15 : 1 / 1.15));
}, { passive: false });
elements.viewerCanvas.addEventListener("dblclick", () => setZoom(zoom < 2 ? 2.5 : 1));
elements.zoomIn.addEventListener("click", () => setZoom(zoom * 1.35));
elements.zoomOut.addEventListener("click", () => setZoom(zoom / 1.35));
elements.zoomReset.addEventListener("click", resetZoom);
elements.viewerClose.addEventListener("click", closeViewer);
elements.viewer.addEventListener("click", (event) => { if (event.target === elements.viewer) closeViewer(); });

elements.flipButton.addEventListener("click", flipCard);
elements.knownButton.addEventListener("click", () => answer(true));
elements.unknownButton.addEventListener("click", () => answer(false));
elements.restartButton.addEventListener("click", () => { startSession(); flyIn(); elements.flipButton.focus(); });
elements.previewButton.addEventListener("click", openViewer);
window.addEventListener("hashchange", () => { const id = subjectFromHash(); if (id) selectSubject(id); });
elements.cardImage.addEventListener("error", () => showToast("Obrázek chybí. Zkontroluj názvy souborů v images/ a images.js."));
document.addEventListener("keydown", (event) => {
  if (!elements.viewer.hidden) {
    if (event.key === "Escape") { event.preventDefault(); closeViewer(); }
    if (event.key === "+" || event.key === "=") { event.preventDefault(); setZoom(zoom * 1.35); }
    if (event.key === "-") { event.preventDefault(); setZoom(zoom / 1.35); }
    // Focus stays inside modal for keyboard users.
    if (event.key === "Tab") {
      const controls = [...elements.viewer.querySelectorAll("button")];
      const current = controls.indexOf(document.activeElement);
      if (event.shiftKey && current === 0) { event.preventDefault(); controls[controls.length - 1].focus(); }
      if (!event.shiftKey && current === controls.length - 1) { event.preventDefault(); controls[0].focus(); }
    }
    return;
  }
  if (event.target.matches("input, textarea, select") || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.code === "Space" && !event.target.matches("button")) { event.preventDefault(); flipCard(); }
  if ((event.key === "ArrowRight" || event.key === "ArrowLeft") && cardIndex >= 0) {
    event.preventDefault();
    if (!event.repeat) answer(event.key === "ArrowRight");
  }
});

loadManifest();
