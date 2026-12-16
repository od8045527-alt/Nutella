import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  getDocs,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBLeGTPvLCmpJhyx2Hhjfj2Ke7I9eEgmAQ",
  authDomain: "nutella-3b402.firebaseapp.com",
  projectId: "nutella-3b402",
  storageBucket: "nutella-3b402.firebasestorage.app",
  messagingSenderId: "865807841795",
  appId: "1:865807841795:web:7d4c5ff711e67af21e6c36",
  measurementId: "G-0L2JYZSTP1"
};

let app = null;
let auth = null;
let db = null;

try {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
} catch (err) {
  console.error("Error inicializando Firebase:", err);
}

const DEFAULT_PROFILE = "participante";
const LOCAL_USERS_KEY = "nutella_contigo_users_v1";
const LOCAL_MOVES_KEY = "nutella_contigo_moves_v1";
const LOCAL_TICKETS_KEY = "nutella_contigo_tickets_v1";
const LOCAL_REDEEMS_KEY = "nutella_contigo_redeems_v1";
const LOCAL_REWARDS_KEY = "nutella_contigo_rewards_v1";
const LOCAL_PRODUCTS_KEY = "nutella_contigo_products_v1";
const SESSION_USER_KEY = "nutella_contigo_active_user_v1";

const REJECTION_CHIPS = [
  "Foto borrosa o ilegible",
  "Falta folio o PDV visible",
  "Fecha fuera de vigencia",
  "Producto o cantidad no coincide"
];

const DEFAULT_PRODUCTS = [
  { id: "default_pr_1", name: "Cubeta de 3 kg", points: 900, ts: 1000 },
  { id: "default_pr_2", name: "Manga pastelera 1 kg", points: 350, ts: 2000 },
  { id: "default_pr_3", name: "Dispensador térmico + Cartucho 1 kg", points: 450, ts: 3000 }
];

const DEFAULT_REWARDS = [
  {
    id: "default_rw_1",
    title: "Kit Desayuno Nutella",
    tier: "1 a 3 Meses • Promocionales",
    description: "Espátula oficial y taza de edición especial Nutella Contigo.",
    cost: 2500,
    imageUrl: "",
    ts: 1000
  },
  {
    id: "default_rw_2",
    title: "Tarjeta de Regalo $500 MXN",
    tier: "4 a 9 Meses • Producto / Incentivos",
    description: "Tarjeta de incentivo o monedero electrónico en tiendas participantes.",
    cost: 5500,
    imageUrl: "",
    ts: 2000
  },
  {
    id: "default_rw_3",
    title: "Escapada Familiar 4D / 3N",
    tier: "10 a 12 Meses • Premios Top",
    description: "Paquete de viaje 4 días y 3 noches o experiencia familiar.",
    cost: 15000,
    imageUrl: "",
    ts: 3000
  }
];

let authMode = "login";
let movementFilter = "all";
let adminTicketStatusFilter = "all";
let adminRedeemStatusFilter = "all";
let currentUser = null;
let pendingRedeem = null;
let previewObjectUrl = null;
let compressedPhotoDataUrl = "";
let confettiTimer = null;
let realtimeUnsubs = [];

function stopRealtimeSync() {
  realtimeUnsubs.forEach((unsub) => {
    try {
      if (typeof unsub === "function") unsub();
    } catch (e) {
      console.warn("Error cerrando suscripción:", e);
    }
  });
  realtimeUnsubs = [];
}

function isAdminUser(user) {
  return String(user?.profile || "").trim().toLowerCase() === "admin";
}

function showToast(msg) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.remove("hidden");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => {
    toast.classList.add("hidden");
  }, 4500);
}

function triggerConfetti() {
  const layer = document.getElementById("confetti-layer");
  if (!layer) return;

  layer.innerHTML = "";
  layer.classList.remove("hidden");

  const colors = ["#E30613", "#FFB703", "#FB8500", "#16A34A", "#FFFFFF", "#4A2511"];
  const totalPieces = 54;

  for (let i = 0; i < totalPieces; i++) {
    const piece = document.createElement("span");
    piece.className = "confetti-piece";
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.backgroundColor = colors[i % colors.length];
    piece.style.width = `${7 + Math.random() * 7}px`;
    piece.style.height = `${10 + Math.random() * 10}px`;
    piece.style.animationDuration = `${1.6 + Math.random() * 1.4}s`;
    piece.style.animationDelay = `${Math.random() * 0.45}s`;
    layer.appendChild(piece);
  }

  clearTimeout(confettiTimer);
  confettiTimer = setTimeout(() => {
    layer.classList.add("hidden");
    layer.innerHTML = "";
  }, 3400);
}

function normalizePhone(phone) {
  return (phone || "").replace(/\D/g, "");
}

function getUserDocId(email) {
  return email.trim().toLowerCase().replace(/[^a-zA-Z0-9_-]/g, "_");
}

function formatDateShort(ts) {
  const d = ts ? new Date(ts) : new Date();
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" });
}

function formatMoneyMXN(val) {
  return `$${Number(val || 0).toLocaleString("es-MX", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })} MXN`;
}

function exportRowsToCSV(filename, headers, rows) {
  const escapeCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const csvContent = [
    headers.map(escapeCell).join(","),
    ...rows.map((r) => r.map(escapeCell).join(","))
  ].join("\n");

  const blob = new Blob(["\uFEFF" + csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(`Reporte "${filename}" descargado.`);
}

function readLocalUsers() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_USERS_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveLocalUser(userObj) {
  try {
    const users = readLocalUsers();
    users[userObj.id] = {
      id: userObj.id,
      name: userObj.name,
      email: userObj.email,
      whatsapp: userObj.whatsapp || "",
      address: userObj.address || "",
      password: userObj.password || "",
      profile: userObj.profile || DEFAULT_PROFILE,
      provider: userObj.provider || "email_password",
      points: Number(userObj.points || 0),
      level: userObj.level || "Nivel 1"
    };
    localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));
  } catch (e) {
    console.warn("No se pudo guardar en localStorage:", e);
  }
}

function removeLocalUserRecord(targetUserId) {
  try {
    const users = readLocalUsers();
    delete users[targetUserId];
    localStorage.setItem(LOCAL_USERS_KEY, JSON.stringify(users));

    const tks = JSON.parse(localStorage.getItem(LOCAL_TICKETS_KEY) || "{}");
    delete tks[targetUserId];
    localStorage.setItem(LOCAL_TICKETS_KEY, JSON.stringify(tks));

    const mvs = JSON.parse(localStorage.getItem(LOCAL_MOVES_KEY) || "{}");
    delete mvs[targetUserId];
    localStorage.setItem(LOCAL_MOVES_KEY, JSON.stringify(mvs));

    const rds = JSON.parse(localStorage.getItem(LOCAL_REDEEMS_KEY) || "{}");
    delete rds[targetUserId];
    localStorage.setItem(LOCAL_REDEEMS_KEY, JSON.stringify(rds));
  } catch (e) {
    console.warn("No se pudo limpiar usuario local:", e);
  }
}

function persistActiveSession(userObj) {
  try {
    if (userObj) {
      localStorage.setItem(SESSION_USER_KEY, userObj.id);
    } else {
      localStorage.removeItem(SESSION_USER_KEY);
    }
  } catch (e) {
    console.warn("No se pudo actualizar sesión activa:", e);
  }
}

function readLocalProducts() {
  try {
    const raw = localStorage.getItem(LOCAL_PRODUCTS_KEY);
    if (!raw) {
      localStorage.setItem(LOCAL_PRODUCTS_KEY, JSON.stringify(DEFAULT_PRODUCTS));
      return [...DEFAULT_PRODUCTS];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? parsed : [...DEFAULT_PRODUCTS];
  } catch {
    return [...DEFAULT_PRODUCTS];
  }
}

function writeLocalProducts(list) {
  try {
    localStorage.setItem(LOCAL_PRODUCTS_KEY, JSON.stringify(list));
  } catch (e) {
    console.warn("No se pudo guardar productos locales:", e);
  }
}

function getActiveProducts() {
  const list = window.__catalogProducts && window.__catalogProducts.length
    ? window.__catalogProducts
    : readLocalProducts();
  return [...list].sort((a, b) => Number(a.ts || 0) - Number(b.ts || 0));
}

function buildProductOptionsHTML(selectedName = "") {
  const products = getActiveProducts();
  return products.map((pr, idx) => {
    const pts = Number(pr.points || 0);
    const safeName = String(pr.name || "Producto").replace(/"/g, "&quot;");
    const isSelected = selectedName ? pr.name === selectedName : idx === 0;
    return `<option value="${pts}" data-name="${safeName}" ${isSelected ? "selected" : ""}>${pr.name} (+${pts.toLocaleString()} pts)</option>`;
  }).join("");
}

function refreshTicketProductSelects() {
  const selects = Array.from(document.querySelectorAll("#ticket-items-container .js-item-product"));
  selects.forEach((sel) => {
    const prevName = sel.options?.[sel.selectedIndex]?.getAttribute("data-name") || "";
    sel.innerHTML = buildProductOptionsHTML(prevName);
  });
  updateTicketAutoTotals();
}

function readLocalRewards() {
  try {
    const raw = localStorage.getItem(LOCAL_REWARDS_KEY);
    if (!raw) {
      localStorage.setItem(LOCAL_REWARDS_KEY, JSON.stringify(DEFAULT_REWARDS));
      return [...DEFAULT_REWARDS];
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? parsed : [...DEFAULT_REWARDS];
  } catch {
    return [...DEFAULT_REWARDS];
  }
}

function writeLocalRewards(list) {
  try {
    localStorage.setItem(LOCAL_REWARDS_KEY, JSON.stringify(list));
  } catch (e) {
    console.warn("No se pudo guardar regalos locales:", e);
  }
}

function getActiveRewards() {
  const list = window.__catalogRewards && window.__catalogRewards.length
    ? window.__catalogRewards
    : readLocalRewards();
  return [...list].sort((a, b) => Number(a.cost || 0) - Number(b.cost || 0));
}

function readLocalMovements(userId) {
  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_MOVES_KEY) || "{}");
    return Array.isArray(all[userId]) ? all[userId] : [];
  } catch {
    return [];
  }
}

function writeLocalMovements(userId, list) {
  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_MOVES_KEY) || "{}");
    all[userId] = list.slice(0, 60);
    localStorage.setItem(LOCAL_MOVES_KEY, JSON.stringify(all));
  } catch (e) {
    console.warn("No se pudo actualizar movimientos locales:", e);
  }
}

function saveLocalMovement(userId, movement) {
  const list = readLocalMovements(userId);
  list.unshift({
    id: movement.id || `local_mv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    ...movement,
    ts: movement.ts || Date.now()
  });
  writeLocalMovements(userId, list);
}

function readLocalTickets(userId) {
  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_TICKETS_KEY) || "{}");
    return Array.isArray(all[userId]) ? all[userId] : [];
  } catch {
    return [];
  }
}

function writeLocalTickets(userId, list) {
  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_TICKETS_KEY) || "{}");
    all[userId] = list.slice(0, 60);
    localStorage.setItem(LOCAL_TICKETS_KEY, JSON.stringify(all));
  } catch (e) {
    console.warn("No se pudo actualizar tickets locales:", e);
  }
}

function saveLocalTicket(userId, ticketObj) {
  const list = readLocalTickets(userId);
  list.unshift({
    id: ticketObj.id || `local_tk_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    ...ticketObj,
    ts: ticketObj.ts || Date.now()
  });
  writeLocalTickets(userId, list);
}

function readAllLocalTickets() {
  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_TICKETS_KEY) || "{}");
    return Object.entries(all).flatMap(([uid, arr]) =>
      (Array.isArray(arr) ? arr : []).map((t) => ({ ...t, userId: t.userId || uid }))
    );
  } catch {
    return [];
  }
}

function readLocalRedeems(userId) {
  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_REDEEMS_KEY) || "{}");
    return Array.isArray(all[userId]) ? all[userId] : [];
  } catch {
    return [];
  }
}

function writeLocalRedeems(userId, list) {
  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_REDEEMS_KEY) || "{}");
    all[userId] = list.slice(0, 60);
    localStorage.setItem(LOCAL_REDEEMS_KEY, JSON.stringify(all));
  } catch (e) {
    console.warn("No se pudo actualizar canjes locales:", e);
  }
}

function saveLocalRedeem(userId, redeemObj) {
  const list = readLocalRedeems(userId);
  list.unshift({
    id: redeemObj.id || `local_rd_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    ...redeemObj,
    ts: redeemObj.ts || Date.now()
  });
  writeLocalRedeems(userId, list);
}

function readAllLocalRedeems() {
  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_REDEEMS_KEY) || "{}");
    return Object.entries(all).flatMap(([uid, arr]) =>
      (Array.isArray(arr) ? arr : []).map((r) => ({ ...r, userId: r.userId || uid }))
    );
  } catch {
    return [];
  }
}

async function adjustUserPoints(targetUserId, deltaPoints) {
  const delta = Number(deltaPoints || 0);
  if (!targetUserId || delta === 0) return;

  const users = readLocalUsers();
  const localTarget = users[targetUserId];
  let currentPts = Number(
    currentUser && currentUser.id === targetUserId
      ? currentUser.points
      : localTarget?.points || 0
  );

  if (db) {
    try {
      const snap = await getDoc(doc(db, "participants", targetUserId));
      if (snap.exists()) {
        currentPts = Number(snap.data().points ?? currentPts);
      }
    } catch (e) {
      console.warn("No se pudo leer puntaje en Firestore:", e?.code || e);
    }
  }

  const nextPts = Math.max(0, currentPts + delta);
  const nextLvl = calculateLevel(nextPts);

  if (localTarget) {
    localTarget.points = nextPts;
    localTarget.level = nextLvl;
    saveLocalUser(localTarget);
  }

  if (currentUser && currentUser.id === targetUserId) {
    currentUser.points = nextPts;
    currentUser.level = nextLvl;
    saveLocalUser(currentUser);
    renderSessionUI();
  }

  if (db) {
    try {
      await updateDoc(doc(db, "participants", targetUserId), {
        points: nextPts,
        level: nextLvl,
        updatedAt: serverTimestamp()
      });
    } catch (e) {
      console.warn("No se pudo actualizar puntaje en Firestore:", e?.code || e);
    }
  }
}

function compressImageFile(file, maxWidth = 960, quality = 0.8) {
  return new Promise((resolve) => {
    if (!file || !file.type.startsWith("image/")) {
      resolve("");
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / (img.width || maxWidth));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round((img.width || maxWidth) * scale));
        canvas.height = Math.max(1, Math.round((img.height || maxWidth) * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result || ""));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = () => resolve(String(reader.result || ""));
      img.src = String(reader.result || "");
    };
    reader.onerror = () => resolve("");
    reader.readAsDataURL(file);
  });
}

function collectTicketLineItems() {
  const rows = Array.from(document.querySelectorAll("#ticket-items-container .ticket-line-row"));
  let totalAmount = 0;
  let totalPoints = 0;
  let totalQty = 0;
  const items = [];

  rows.forEach((row) => {
    const sel = row.querySelector(".js-item-product");
    const qtyInput = row.querySelector(".js-item-qty");
    const priceInput = row.querySelector(".js-item-price");

    const ptsPerUnit = parseInt(sel?.value || "0", 10) || 0;
    const productName = sel?.options?.[sel.selectedIndex]?.getAttribute("data-name") ||
      sel?.options?.[sel.selectedIndex]?.text?.split(" (")[0] ||
      "Producto";
    const qty = Math.max(0, parseInt(qtyInput?.value || "0", 10) || 0);
    const unitPrice = Math.max(0, parseFloat(priceInput?.value || "0") || 0);
    const subtotal = Number((qty * unitPrice).toFixed(2));
    const points = ptsPerUnit * qty;

    totalAmount += subtotal;
    totalPoints += points;
    totalQty += qty;

    items.push({
      product: productName,
      quantity: qty,
      unitPrice,
      subtotal,
      points
    });
  });

  return {
    items,
    totalAmount: Number(totalAmount.toFixed(2)),
    totalPoints,
    totalQty
  };
}

function updateTicketAutoTotals() {
  const { totalAmount, totalPoints } = collectTicketLineItems();
  const totalEl = document.getElementById("ticket-auto-total");
  const ptsEl = document.getElementById("ticket-auto-points");
  if (totalEl) totalEl.textContent = formatMoneyMXN(totalAmount);
  if (ptsEl) ptsEl.textContent = `+${totalPoints.toLocaleString()} pts al autorizar`;
}

function addProductLineRow() {
  const container = document.getElementById("ticket-items-container");
  if (!container) return;

  const row = document.createElement("div");
  row.className = "ticket-line-row";
  row.innerHTML = `
    <div class="form-group">
      <label>Producto</label>
      <select class="js-item-product">
        ${buildProductOptionsHTML()}
      </select>
    </div>
    <div class="form-group">
      <label>Cantidad</label>
      <input type="number" class="js-item-qty" min="1" max="50" value="1" required />
    </div>
    <div class="form-group">
      <label>Precio unitario ($)</label>
      <input type="number" class="js-item-price" min="0" step="0.01" placeholder="0.00" required />
    </div>
    <button type="button" class="btn-remove-row js-remove-line-row" aria-label="Quitar producto">&times;</button>
  `;

  row.querySelectorAll("select, input").forEach((el) => {
    el.addEventListener("input", updateTicketAutoTotals);
    el.addEventListener("change", updateTicketAutoTotals);
  });

  row.querySelector(".js-remove-line-row")?.addEventListener("click", () => {
    if (container.querySelectorAll(".ticket-line-row").length > 1) {
      row.remove();
      updateTicketAutoTotals();
    } else {
      showToast("Debe quedar al menos un producto en el ticket.");
    }
  });

  container.appendChild(row);
  updateTicketAutoTotals();
}

function resetTicketFormItems() {
  const container = document.getElementById("ticket-items-container");
  if (!container) return;
  container.innerHTML = `
    <div class="ticket-line-row">
      <div class="form-group">
        <label>Producto</label>
        <select class="js-item-product">
          ${buildProductOptionsHTML()}
        </select>
      </div>
      <div class="form-group">
        <label>Cantidad</label>
        <input type="number" class="js-item-qty" min="1" max="50" value="1" required />
      </div>
      <div class="form-group">
        <label>Precio unitario ($)</label>
        <input type="number" class="js-item-price" min="0" step="0.01" placeholder="0.00" required />
      </div>
    </div>
  `;
  container.querySelectorAll("select, input").forEach((el) => {
    el.addEventListener("input", updateTicketAutoTotals);
    el.addEventListener("change", updateTicketAutoTotals);
  });
  updateTicketAutoTotals();
}

function jumpToAuthCard(mode) {
  setAuthMode(mode);
  const card = document.getElementById("auth-card");
  if (!card) return;

  card.classList.remove("card-highlight");
  void card.offsetWidth;
  card.classList.add("card-highlight");

  card.scrollIntoView({ behavior: "smooth", block: "start" });

  setTimeout(() => {
    const targetInput = mode === "register"
      ? document.getElementById("input-name")
      : document.getElementById("input-email");
    targetInput?.focus({ preventScroll: true });
    card.classList.remove("card-highlight");
  }, 650);
}

function toggleRecoveryPanel(showRecovery) {
  const isRegister = authMode === "register";
  document.getElementById("auth-form").classList.toggle("hidden", showRecovery);
  document.getElementById("recovery-form").classList.toggle("hidden", !showRecovery);
  document.getElementById("btn-open-recovery").classList.toggle("hidden", showRecovery || isRegister);

  document.getElementById("auth-heading").textContent = showRecovery
    ? "Recuperar contraseña"
    : isRegister
      ? "Registrarse"
      : "Iniciar Sesión";

  document.getElementById("auth-subheading").textContent = showRecovery
    ? "Valida tu correo y tu WhatsApp guardado para restablecer tu contraseña."
    : isRegister
      ? "Registra tus datos, tu WhatsApp y tu dirección principal."
      : "Ingresa tu correo y contraseña o continúa con Google.";

  if (showRecovery) {
    document.getElementById("rec-email").value = document.getElementById("input-email").value.trim();
    document.getElementById("rec-whatsapp").value = "";
    document.getElementById("rec-new-password").value = "";
    document.getElementById("rec-email").focus();
  }
}

function setAuthMode(mode) {
  authMode = mode;
  const isRegister = mode === "register";

  document.getElementById("tab-login").classList.toggle("active", !isRegister);
  document.getElementById("tab-register").classList.toggle("active", isRegister);
  document.getElementById("tab-login").setAttribute("aria-selected", String(!isRegister));
  document.getElementById("tab-register").setAttribute("aria-selected", String(isRegister));

  document.getElementById("name-group").classList.toggle("hidden", !isRegister);
  document.getElementById("whatsapp-group").classList.toggle("hidden", !isRegister);
  document.getElementById("address-group").classList.toggle("hidden", !isRegister);

  document.getElementById("divider-label").textContent = isRegister
    ? "o registra con correo y WhatsApp"
    : "o entra con correo y contraseña";
  document.getElementById("btn-submit-auth").textContent = isRegister ? "Crear Cuenta" : "Iniciar Sesión";
  document.getElementById("google-btn-label").textContent = isRegister ? "Registrar con Google" : "Iniciar con Google";

  toggleRecoveryPanel(false);
  showView("auth");
}

function showView(viewName) {
  if (viewName === "admin" && (!currentUser || !isAdminUser(currentUser))) {
    showToast("Acceso restringido al perfil admin.");
    viewName = currentUser ? "dashboard" : "auth";
  }

  if (
    (viewName === "dashboard" || viewName === "points" || viewName === "catalog" || viewName === "orders" || viewName === "admin") &&
    !currentUser
  ) {
    showView("auth");
    return;
  }

  ["auth", "dashboard", "points", "catalog", "orders", "admin"].forEach((v) => {
    document.getElementById(`view-${v}`)?.classList.add("hidden");
  });

  document.getElementById(`view-${viewName}`)?.classList.remove("hidden");
  renderSessionUI();

  if (viewName === "admin") {
    renderAdminDashboard();
  } else if (viewName === "points") {
    renderPointsViewTickets();
  } else if (viewName === "orders") {
    renderOrdersView();
  } else if (viewName === "catalog") {
    renderCatalogGrid();
  }

  window.scrollTo({ top: 0, behavior: "smooth" });
}

function calculateLevel(points) {
  if (points >= 10000) return "Nivel 3";
  if (points >= 4000) return "Nivel 2";
  return "Nivel 1";
}

function setTicketDateDefault() {
  const dateInput = document.getElementById("ticket-date");
  if (dateInput && !dateInput.value) {
    const today = new Date().toISOString().split("T")[0];
    dateInput.value = today;
  }
}

function clearTicketPhoto() {
  const fileInput = document.getElementById("ticket-file");
  const label = document.getElementById("ticket-file-label");
  const box = document.getElementById("ticket-preview-box");
  const img = document.getElementById("ticket-preview-img");

  if (fileInput) fileInput.value = "";
  if (label) label.textContent = "Toca aquí para tomar o elegir la foto del ticket";
  if (img) img.removeAttribute("src");
  if (box) box.classList.add("hidden");
  compressedPhotoDataUrl = "";

  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }
}

async function handleTicketFileChange(e) {
  const file = e.target.files?.[0];
  const label = document.getElementById("ticket-file-label");
  const box = document.getElementById("ticket-preview-box");
  const img = document.getElementById("ticket-preview-img");

  if (previewObjectUrl) {
    URL.revokeObjectURL(previewObjectUrl);
    previewObjectUrl = null;
  }

  if (!file) {
    clearTicketPhoto();
    return;
  }

  label.textContent = `Archivo: ${file.name}`;
  if (file.type.startsWith("image/") && img && box) {
    previewObjectUrl = URL.createObjectURL(file);
    img.src = previewObjectUrl;
    box.classList.remove("hidden");
    compressedPhotoDataUrl = await compressImageFile(file);
  }
}

function syncBodyScrollLock() {
  const anyOpen = ["tickets-modal", "photo-modal", "redeem-modal"].some((id) => {
    const el = document.getElementById(id);
    return el && !el.classList.contains("hidden");
  });
  document.body.style.overflow = anyOpen ? "hidden" : "";
}

function openPhotoModal({ title, meta, fileName, photoUrl }) {
  const modal = document.getElementById("photo-modal");
  const titleEl = document.getElementById("photo-modal-title");
  const metaEl = document.getElementById("photo-modal-meta");
  const imgEl = document.getElementById("photo-modal-img");
  const nameEl = document.getElementById("photo-modal-filename");

  if (!modal || !imgEl) return;

  titleEl.textContent = title || "Foto del Ticket";
  metaEl.textContent = meta || "Comprobante de compra";
  nameEl.textContent = fileName ? `Archivo: ${fileName}` : "";

  if (photoUrl) {
    imgEl.src = photoUrl;
    imgEl.classList.remove("hidden");
  } else {
    imgEl.removeAttribute("src");
    imgEl.classList.add("hidden");
    nameEl.textContent = fileName && fileName !== "sin foto"
      ? `Archivo adjunto: ${fileName} (sin vista previa en este dispositivo)`
      : "Este ticket no cuenta con imagen adjunta.";
  }

  modal.classList.remove("hidden");
  syncBodyScrollLock();
}

function closePhotoModal() {
  const modal = document.getElementById("photo-modal");
  if (modal) modal.classList.add("hidden");
  syncBodyScrollLock();
}

function openTicketsModal() {
  if (!currentUser) return;
  renderTicketsModalList(window.__currentUserTickets || readLocalTickets(currentUser.id));
  const modal = document.getElementById("tickets-modal");
  if (modal) {
    modal.classList.remove("hidden");
    syncBodyScrollLock();
  }
}

function closeTicketsModal() {
  const modal = document.getElementById("tickets-modal");
  if (modal) modal.classList.add("hidden");
  syncBodyScrollLock();
}

function openRedeemModal(rewardName, cost) {
  if (!currentUser) {
    showToast("Inicia sesión para realizar un canje.");
    return;
  }

  const available = Number(currentUser.points || 0);
  if (available < cost) {
    showToast(`Te faltan ${(cost - available).toLocaleString()} pts para "${rewardName}".`);
    return;
  }

  pendingRedeem = { rewardName, cost };

  document.getElementById("redeem-modal-title").textContent = "Confirmar Solicitud de Recompensa";
  document.getElementById("redeem-modal-reward-info").textContent =
    `${rewardName} (${cost.toLocaleString()} pts)`;
  document.getElementById("redeem-cost-label").textContent = `${cost.toLocaleString()} pts`;
  document.getElementById("redeem-after-label").textContent =
    `${(available - cost).toLocaleString()} pts`;

  document.getElementById("redeem-address").value = currentUser.address || "";
  document.getElementById("redeem-zip").value = "";
  document.getElementById("redeem-phone").value = currentUser.whatsapp || "";
  document.getElementById("redeem-notes").value = "";
  document.getElementById("redeem-alert-box").classList.add("hidden");
  document.getElementById("redeem-wa-link").classList.add("hidden");

  const confirmBtn = document.getElementById("btn-confirm-redeem");
  confirmBtn.disabled = false;
  confirmBtn.classList.remove("hidden");

  const modal = document.getElementById("redeem-modal");
  if (modal) {
    modal.classList.remove("hidden");
    syncBodyScrollLock();
    setTimeout(() => {
      document.getElementById("redeem-address")?.focus();
    }, 60);
  }
}

function closeRedeemModal() {
  const modal = document.getElementById("redeem-modal");
  if (modal) modal.classList.add("hidden");
  pendingRedeem = null;
  syncBodyScrollLock();
}

function getTicketStatusInfo(tk) {
  if (tk.verified) {
    return {
      label: "Autorizado (puntos sumados)",
      badgeClass: "status-verified",
      ptsText: `+${Number(tk.pointsEarned || 0).toLocaleString()} pts`
    };
  }
  if (tk.status === "rejected") {
    return {
      label: "No autorizado (0 pts sumados)",
      badgeClass: "status-rejected",
      ptsText: "0 pts"
    };
  }
  return {
    label: "Pendiente de autorización",
    badgeClass: "status-pending",
    ptsText: `+${Number(tk.pointsEarned || 0).toLocaleString()} pts pendientes`
  };
}

function applyTicketsSnapshot(rows) {
  if (!currentUser) return;
  rows.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  window.__currentUserTickets = rows;
  writeLocalTickets(currentUser.id, rows);

  const badgeEl = document.getElementById("btn-tickets-badge");
  const ticketsCountEl = document.getElementById("dash-tickets-count");
  if (badgeEl) badgeEl.textContent = String(rows.length);
  if (ticketsCountEl) ticketsCountEl.textContent = String(rows.length);

  renderTicketsModalList(rows);
  renderPointsViewTickets();
}

function applyMovementsSnapshot(rows) {
  if (!currentUser) return;
  rows.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  window.__currentUserMovements = rows;
  writeLocalMovements(currentUser.id, rows);

  const earnedCount = rows.filter((r) => r.type === "earned" || Number(r.pointsDelta || 0) >= 0).length;
  const spentCount = rows.filter((r) => r.type === "spent" || Number(r.pointsDelta || 0) < 0).length;
  const ticketsEl = document.getElementById("dash-tickets-count");
  const redeemsEl = document.getElementById("dash-redeems-count");
  if (ticketsEl && (!window.__currentUserTickets || !window.__currentUserTickets.length)) {
    ticketsEl.textContent = String(earnedCount);
  }
  if (redeemsEl) redeemsEl.textContent = String(spentCount);

  renderFilteredMovements(rows);
}

async function deleteParticipantTicket(ticket) {
  if (!currentUser || !ticket) return;

  const targetUserId = ticket.userId || currentUser.id;
  const pts = Number(ticket.pointsEarned || 0);
  const shouldRevertPts = Boolean(ticket.verified && ticket.pointsCredited && pts > 0);

  if (targetUserId === currentUser.id) {
    const currentTickets = window.__currentUserTickets || readLocalTickets(targetUserId);
    const filteredTickets = currentTickets.filter((item) =>
      !(
        (item.id && ticket.id && item.id === ticket.id) ||
        (item.ts && ticket.ts && item.ts === ticket.ts && item.product === ticket.product)
      )
    );
    applyTicketsSnapshot(filteredTickets);

    const currentMoves = window.__currentUserMovements || readLocalMovements(targetUserId);
    const filteredMoves = currentMoves.filter((mv) =>
      !(
        (mv.refId && ticket.id && mv.refId === ticket.id) ||
        (mv.ts && ticket.ts && Math.abs(Number(mv.ts) - Number(ticket.ts)) < 1500 && mv.title?.includes(ticket.product))
      )
    );
    applyMovementsSnapshot(filteredMoves);
  } else {
    const localList = readLocalTickets(targetUserId);
    writeLocalTickets(
      targetUserId,
      localList.filter((item) =>
        !(
          (item.id && ticket.id && item.id === ticket.id) ||
          (item.ts && ticket.ts && item.ts === ticket.ts && item.product === ticket.product)
        )
      )
    );
  }

  if (shouldRevertPts) {
    await adjustUserPoints(targetUserId, -pts);
  }

  if (db) {
    try {
      if (ticket.id && !String(ticket.id).startsWith("local_")) {
        await deleteDoc(doc(db, "tickets", ticket.id));
        const mvSnap = await getDocs(query(collection(db, "movements"), where("refId", "==", ticket.id)));
        for (const d of mvSnap.docs) {
          await deleteDoc(d.ref);
        }
      }
    } catch (e) {
      console.warn("Error eliminando ticket en Firestore:", e?.code || e);
    }
  }

  showToast(`Ticket "${ticket.product}" eliminado.`);
}

function renderTicketsModalList(tickets) {
  const container = document.getElementById("tickets-modal-list");
  if (!container) return;

  if (!tickets || !tickets.length) {
    container.innerHTML = '<p class="empty-modal-msg">Aún no has registrado tickets.</p>';
    return;
  }

  container.innerHTML = "";
  tickets.forEach((tk, index) => {
    const item = document.createElement("div");
    item.className = "ticket-item-card";
    const folioLabel = tk.folio ? `Folio: ${tk.folio} &bull; ` : "";
    const noteText = tk.note ? `Nota: ${tk.note}` : `Ticket #${tickets.length - index}`;
    const dateText = tk.purchaseDate || formatDateShort(tk.ts);
    const hasPhoto = Boolean(tk.photoDataUrl);
    const statusInfo = getTicketStatusInfo(tk);
    const totalLabel = tk.totalAmount ? ` &bull; Importe: ${formatMoneyMXN(tk.totalAmount)}` : "";

    item.innerHTML = `
      <div class="ticket-item-main">
        <strong>${tk.product} &times; ${tk.quantity}</strong>
        <div class="ticket-item-meta">${folioLabel}PDV: ${tk.pdv} &bull; ${noteText}${totalLabel}</div>
        <div class="ticket-item-meta">${dateText ? `Fecha: ${dateText} &bull; ` : ""}Archivo: ${tk.ticketFileName || "Sin adjunto"}</div>
        <span class="status-badge ${statusInfo.badgeClass}">${statusInfo.label}</span>
        ${tk.adminComment ? `<div class="admin-comment-note"><strong>Comentario Admin:</strong> ${tk.adminComment}</div>` : ""}
      </div>
      <div class="ticket-item-pts">
        <span>${statusInfo.ptsText}</span>
        <div class="ticket-item-actions">
          ${hasPhoto ? '<button type="button" class="btn-view-photo js-open-ticket-photo">Ver foto</button>' : ""}
          <button type="button" class="btn btn-danger-outline btn-sm js-delete-modal-ticket">Eliminar</button>
        </div>
      </div>
    `;

    if (hasPhoto) {
      item.querySelector(".js-open-ticket-photo")?.addEventListener("click", () => {
        openPhotoModal({
          title: `${tk.product} (x${tk.quantity})`,
          meta: `PDV: ${tk.pdv}${dateText ? ` • Fecha: ${dateText}` : ""}`,
          fileName: tk.ticketFileName,
          photoUrl: tk.photoDataUrl
        });
      });
    }

    item.querySelector(".js-delete-modal-ticket")?.addEventListener("click", () => {
      deleteParticipantTicket(tk);
    });

    container.appendChild(item);
  });
}

function renderPointsViewTickets() {
  const container = document.getElementById("points-tickets-list");
  if (!container || !currentUser) return;

  const fromDate = document.getElementById("filter-date-from")?.value || "";
  const toDate = document.getElementById("filter-date-to")?.value || "";
  const allTickets = window.__currentUserTickets || readLocalTickets(currentUser.id);

  const filtered = allTickets.filter((tk) => {
    const tkDate = tk.purchaseDate || new Date(tk.ts || Date.now()).toISOString().split("T")[0];
    if (fromDate && tkDate < fromDate) return false;
    if (toDate && tkDate > toDate) return false;
    return true;
  });

  if (!filtered.length) {
    container.innerHTML = '<p class="empty-modal-msg">No se encontraron tickets en el rango seleccionado.</p>';
    return;
  }

  container.innerHTML = "";
  filtered.forEach((tk) => {
    const dateStr = tk.purchaseDate || formatDateShort(tk.ts);
    const hasPhoto = Boolean(tk.photoDataUrl);
    const statusInfo = getTicketStatusInfo(tk);
    const card = document.createElement("div");
    card.className = "admin-record-card";

    card.innerHTML = `
      <div class="admin-record-main">
        <strong>${tk.product} &times; ${tk.quantity} (${statusInfo.ptsText})</strong>
        <div class="admin-record-meta">${tk.folio ? `Folio: ${tk.folio} &bull; ` : ""}Fecha: ${dateStr} &bull; PDV: ${tk.pdv} &bull; Importe: ${formatMoneyMXN(tk.totalAmount || 0)}</div>
        <div class="admin-record-meta">${tk.note ? `Nota de venta: ${tk.note}` : "Sin nota adicional"}</div>
        <span class="status-badge ${statusInfo.badgeClass}">
          ${statusInfo.label}
        </span>
        ${tk.adminComment ? `<div class="admin-comment-note"><strong>Comentario del administrador:</strong> ${tk.adminComment}</div>` : ""}
      </div>
      <div class="admin-record-actions">
        ${hasPhoto ? '<button type="button" class="btn-view-photo js-pts-tk-photo">Ver foto</button>' : ""}
        <button type="button" class="btn btn-danger-outline btn-sm js-pts-tk-delete">Eliminar</button>
      </div>
    `;

    if (hasPhoto) {
      card.querySelector(".js-pts-tk-photo")?.addEventListener("click", () => {
        openPhotoModal({
          title: `${tk.product} (x${tk.quantity})`,
          meta: `PDV: ${tk.pdv} • Fecha: ${dateStr}`,
          fileName: tk.ticketFileName,
          photoUrl: tk.photoDataUrl
        });
      });
    }

    card.querySelector(".js-pts-tk-delete")?.addEventListener("click", () => deleteParticipantTicket(tk));

    container.appendChild(card);
  });
}

function renderCatalogGrid() {
  const grid = document.getElementById("catalog-grid");
  if (!grid) return;

  const rewards = getActiveRewards();
  const pts = Number(currentUser?.points || 0);

  if (!rewards.length) {
    grid.innerHTML = '<p class="empty-modal-msg">No hay regalos disponibles en el catálogo.</p>';
    return;
  }

  grid.innerHTML = "";
  rewards.forEach((rw, idx) => {
    const cost = Number(rw.cost || 0);
    const canAfford = pts >= cost;
    const tierClass = idx % 3 === 0 ? "tier-1" : idx % 3 === 1 ? "tier-2" : "tier-3";

    const card = document.createElement("article");
    card.className = "reward-card";
    card.setAttribute("data-cost", String(cost));

    card.innerHTML = `
      <div>
        ${rw.imageUrl ? `<img src="${rw.imageUrl}" alt="${rw.title}" class="reward-card-img" />` : ""}
        <span class="tier-tag ${tierClass}">${rw.tier || "Recompensa Oficial"}</span>
        <h3>${rw.title}</h3>
        <p>${rw.description || ""}</p>
      </div>
      <div>
        <p class="reward-status-note ${canAfford ? "can-redeem" : ""}">
          ${canAfford ? "Puntos suficientes • Listo para continuar" : `Te faltan ${(cost - pts).toLocaleString()} pts`}
        </p>
        <div class="reward-footer">
          <span class="cost">${cost.toLocaleString()} pts</span>
          <button type="button" class="btn ${canAfford ? "btn-primary" : "btn-outline"} btn-sm btn-redeem">
            ${canAfford ? "Continuar" : "Ver detalle"}
          </button>
        </div>
      </div>
    `;

    card.querySelector(".btn-redeem")?.addEventListener("click", () => {
      openRedeemModal(rw.title, cost);
    });

    grid.appendChild(card);
  });
}

function renderOrdersView() {
  const container = document.getElementById("orders-list");
  const countEl = document.getElementById("orders-count-total");
  if (!container || !currentUser) return;

  const orders = window.__currentUserRedeems || readLocalRedeems(currentUser.id);
  if (countEl) countEl.textContent = String(orders.length);

  if (!orders.length) {
    container.innerHTML = '<p class="empty-modal-msg">Aún no has solicitado recompensas.</p>';
    return;
  }

  container.innerHTML = "";
  orders.forEach((rd) => {
    const dateStr = formatDateShort(rd.ts);
    const isVer = Boolean(rd.verified);
    const card = document.createElement("div");
    card.className = "admin-record-card";

    card.innerHTML = `
      <div class="admin-record-main">
        <strong>${rd.rewardName} (-${Number(rd.pointsSpent || 0).toLocaleString()} pts)</strong>
        <div class="admin-record-meta">Fecha de solicitud: ${dateStr} &bull; Tel: ${rd.deliveryPhone || rd.whatsapp || "N/A"}</div>
        <div class="admin-record-meta">Dirección de envío: ${rd.shippingAddress || "Dirección principal"}, CP ${rd.postalCode || "N/A"}${rd.notes ? ` &bull; ${rd.notes}` : ""}</div>
      </div>
      <div class="admin-record-actions">
        <span class="status-badge ${isVer ? "status-verified" : "status-pending"}">
          ${isVer ? "Verificado / En envío" : "Solicitado"}
        </span>
      </div>
    `;

    container.appendChild(card);
  });
}

function getFilteredAdminTickets(allTickets) {
  const queryText = (document.getElementById("admin-ticket-search")?.value || "").trim().toLowerCase();

  return allTickets.filter((tk) => {
    const isVer = Boolean(tk.verified);
    const isRej = tk.status === "rejected" && !isVer;
    const isPend = !isVer && !isRej;

    if (adminTicketStatusFilter === "authorized" && !isVer) return false;
    if (adminTicketStatusFilter === "rejected" && !isRej) return false;
    if (adminTicketStatusFilter === "pending" && !isPend) return false;

    if (queryText) {
      const hay = [
        tk.userName,
        tk.email,
        tk.userId,
        tk.pdv,
        tk.folio,
        tk.product,
        tk.note,
        tk.adminComment
      ].filter(Boolean).join(" ").toLowerCase();
      if (!hay.includes(queryText)) return false;
    }

    return true;
  });
}

function getFilteredAdminRedeems(allRedeems) {
  const queryText = (document.getElementById("admin-redeem-search")?.value || "").trim().toLowerCase();

  return allRedeems.filter((rd) => {
    const isVer = Boolean(rd.verified);
    if (adminRedeemStatusFilter === "verified" && !isVer) return false;
    if (adminRedeemStatusFilter === "pending" && isVer) return false;

    if (queryText) {
      const hay = [
        rd.rewardName,
        rd.userName,
        rd.email,
        rd.userId,
        rd.shippingAddress,
        rd.postalCode,
        rd.deliveryPhone,
        rd.notes
      ].filter(Boolean).join(" ").toLowerCase();
      if (!hay.includes(queryText)) return false;
    }

    return true;
  });
}

function renderAdminDashboard() {
  if (!currentUser || !isAdminUser(currentUser)) return;

  const tickets = [...(window.__adminTickets || readAllLocalTickets())].sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const redeems = [...(window.__adminRedeems || readAllLocalRedeems())].sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const users = window.__adminUsers || Object.values(readLocalUsers());
  const rewards = getActiveRewards();
  const products = getActiveProducts();

  document.getElementById("admin-kpi-users").textContent = String(users.length);
  document.getElementById("admin-kpi-tickets").textContent = String(tickets.length);
  document.getElementById("admin-kpi-redeems").textContent = String(redeems.length);

  renderAdminTickets(getFilteredAdminTickets(tickets));
  renderAdminProductsList(products);
  renderAdminRewardsList(rewards);
  renderAdminRedeems(getFilteredAdminRedeems(redeems));
  renderAdminUsers(users);
}

function startRealtimeSync(userId, isAdmin) {
  stopRealtimeSync();
  if (!db || !userId) return;

  const unsubProfile = onSnapshot(
    doc(db, "participants", userId),
    (snap) => {
      if (!snap.exists() || !currentUser || currentUser.id !== userId) return;
      const data = snap.data();
      currentUser = {
        ...currentUser,
        ...data,
        id: userId,
        points: Number(data.points ?? currentUser.points ?? 0),
        level: data.level || calculateLevel(Number(data.points ?? currentUser.points ?? 0))
      };
      saveLocalUser(currentUser);
      renderSessionUI();
    },
    (err) => console.warn("Sync perfil omitido:", err?.code || err)
  );

  const unsubProducts = onSnapshot(
    collection(db, "products"),
    (snap) => {
      if (snap.empty) {
        window.__catalogProducts = readLocalProducts();
      } else {
        const cloudProducts = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        window.__catalogProducts = cloudProducts;
        writeLocalProducts(cloudProducts);
      }
      refreshTicketProductSelects();
      if (currentUser && isAdminUser(currentUser)) {
        renderAdminProductsList(getActiveProducts());
      }
    },
    (err) => console.warn("Sync productos omitido:", err?.code || err)
  );

  const unsubRewards = onSnapshot(
    collection(db, "rewards"),
    (snap) => {
      if (snap.empty) {
        window.__catalogRewards = readLocalRewards();
      } else {
        const cloudRewards = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        window.__catalogRewards = cloudRewards;
        writeLocalRewards(cloudRewards);
      }
      renderCatalogGrid();
      renderSessionUI();
      if (currentUser && isAdminUser(currentUser)) {
        renderAdminRewardsList(getActiveRewards());
      }
    },
    (err) => console.warn("Sync regalos omitido:", err?.code || err)
  );

  const unsubUserTickets = onSnapshot(
    query(collection(db, "tickets"), where("userId", "==", userId)),
    (snap) => {
      if (!currentUser || currentUser.id !== userId) return;
      const localRows = readLocalTickets(userId);
      const localById = new Map(localRows.map((r) => [r.id, r]));
      const localByTs = new Map(localRows.map((r) => [r.ts, r]));

      const cloudRows = snap.docs.map((d) => {
        const data = d.data();
        const ts = data.createdAt?.toMillis?.() || data.ts || 0;
        const matched = localById.get(d.id) || localByTs.get(ts) || localRows.find(
          (lr) => lr.product === data.product && lr.pdv === data.pdv && Number(lr.pointsEarned) === Number(data.pointsEarned)
        );
        return {
          ...matched,
          ...data,
          id: d.id,
          photoDataUrl: data.photoDataUrl || matched?.photoDataUrl || "",
          ts
        };
      });

      const localOnly = localRows.filter((lr) => String(lr.id || "").startsWith("local_"));
      applyTicketsSnapshot([...cloudRows, ...localOnly]);
    },
    (err) => console.warn("Sync tickets usuario omitido:", err?.code || err)
  );

  const unsubUserMovements = onSnapshot(
    query(collection(db, "movements"), where("userId", "==", userId)),
    (snap) => {
      if (!currentUser || currentUser.id !== userId) return;
      const localRows = readLocalMovements(userId);
      const localById = new Map(localRows.map((r) => [r.id, r]));
      const localByTs = new Map(localRows.map((r) => [r.ts, r]));

      const cloudRows = snap.docs.map((d) => {
        const data = d.data();
        const ts = data.createdAt?.toMillis?.() || data.ts || 0;
        const matched = localById.get(d.id) || localByTs.get(ts) || localRows.find(
          (lr) => lr.title === data.title && Number(lr.pointsDelta) === Number(data.pointsDelta)
        );
        return {
          ...matched,
          ...data,
          id: d.id,
          photoDataUrl: data.photoDataUrl || matched?.photoDataUrl || "",
          ticketFileName: data.ticketFileName || matched?.ticketFileName || "",
          ts
        };
      });

      const localOnly = localRows.filter((lr) => String(lr.id || "").startsWith("local_"));
      applyMovementsSnapshot([...cloudRows, ...localOnly]);
    },
    (err) => console.warn("Sync movimientos usuario omitido:", err?.code || err)
  );

  const unsubUserRedeems = onSnapshot(
    query(collection(db, "redemptions"), where("userId", "==", userId)),
    (snap) => {
      if (!currentUser || currentUser.id !== userId) return;
      const localRows = readLocalRedeems(userId);
      const cloudRows = snap.docs.map((d) => {
        const data = d.data();
        return {
          ...data,
          id: d.id,
          ts: data.createdAt?.toMillis?.() || data.ts || 0
        };
      });
      const localOnly = localRows.filter((lr) => String(lr.id || "").startsWith("local_"));
      const merged = [...cloudRows, ...localOnly].sort((a, b) => (b.ts || 0) - (a.ts || 0));
      window.__currentUserRedeems = merged;
      writeLocalRedeems(userId, merged);
      renderOrdersView();
    },
    (err) => console.warn("Sync pedidos usuario omitido:", err?.code || err)
  );

  realtimeUnsubs.push(unsubProfile, unsubProducts, unsubRewards, unsubUserTickets, unsubUserMovements, unsubUserRedeems);

  if (isAdmin) {
    const unsubAllTickets = onSnapshot(
      collection(db, "tickets"),
      (snap) => {
        if (!currentUser || !isAdminUser(currentUser)) return;
        const localAll = readAllLocalTickets();
        const cloudTk = snap.docs.map((d) => {
          const data = d.data();
          const ts = data.createdAt?.toMillis?.() || data.ts || 0;
          const localMatch = localAll.find(
            (lt) => lt.id === d.id || (lt.ts && ts && Math.abs(lt.ts - ts) < 2000 && lt.product === data.product)
          );
          return {
            ...localMatch,
            ...data,
            id: d.id,
            photoDataUrl: data.photoDataUrl || localMatch?.photoDataUrl || "",
            ts
          };
        });
        window.__adminTickets = cloudTk;
        renderAdminDashboard();
      },
      (err) => console.warn("Sync global tickets omitido:", err?.code || err)
    );

    const unsubAllRedeems = onSnapshot(
      collection(db, "redemptions"),
      (snap) => {
        if (!currentUser || !isAdminUser(currentUser)) return;
        const cloudRd = snap.docs.map((d) => {
          const data = d.data();
          return {
            ...data,
            id: d.id,
            ts: data.createdAt?.toMillis?.() || data.ts || 0
          };
        });
        window.__adminRedeems = cloudRd;
        renderAdminDashboard();
      },
      (err) => console.warn("Sync global canjes omitido:", err?.code || err)
    );

    const unsubAllUsers = onSnapshot(
      collection(db, "participants"),
      (snap) => {
        if (!currentUser || !isAdminUser(currentUser)) return;
        const cloudUs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        cloudUs.forEach((u) => saveLocalUser(u));
        window.__adminUsers = cloudUs;
        renderAdminDashboard();
      },
      (err) => console.warn("Sync global participantes omitido:", err?.code || err)
    );

    realtimeUnsubs.push(unsubAllTickets, unsubAllRedeems, unsubAllUsers);
  }
}

async function resolveCloudProfile(userId, fallbackProfile) {
  if (!db || !userId) return fallbackProfile || DEFAULT_PROFILE;
  try {
    const snap = await getDoc(doc(db, "participants", userId));
    if (snap.exists()) {
      return snap.data().profile || fallbackProfile || DEFAULT_PROFILE;
    }
  } catch (err) {
    console.warn("No se pudo verificar profile en Firestore:", err?.code || err);
  }
  return fallbackProfile || DEFAULT_PROFILE;
}

async function enterSessionWithData(existingData, payload) {
  const cloudProfile = await resolveCloudProfile(
    payload.id,
    existingData?.profile || payload.profile || DEFAULT_PROFILE
  );
  currentUser = {
    ...existingData,
    ...payload,
    address: existingData?.address || payload.address || "",
    profile: cloudProfile
  };
  saveLocalUser(currentUser);
  persistActiveSession(currentUser);
  setTicketDateDefault();
  updateTicketAutoTotals();

  window.__catalogProducts = readLocalProducts();
  refreshTicketProductSelects();

  window.__catalogRewards = readLocalRewards();
  renderCatalogGrid();

  applyTicketsSnapshot(readLocalTickets(currentUser.id));
  applyMovementsSnapshot(readLocalMovements(currentUser.id));
  window.__currentUserRedeems = readLocalRedeems(currentUser.id);
  renderOrdersView();

  const adminFlag = isAdminUser(currentUser);
  startRealtimeSync(currentUser.id, adminFlag);

  if (adminFlag) {
    showView("admin");
    await loadAdminData();
  } else {
    showView("dashboard");
    await Promise.all([loadMovements(), loadTickets()]);
  }
}

async function handleAuthFormSubmit(e) {
  e.preventDefault();
  e.stopPropagation();

  const name = document.getElementById("input-name").value.trim();
  const email = document.getElementById("input-email").value.trim().toLowerCase();
  const password = document.getElementById("input-password").value;
  const whatsapp = document.getElementById("input-whatsapp").value.trim();
  const address = document.getElementById("input-address").value.trim();

  if (!email || !email.includes("@")) {
    showToast("Ingresa un correo electrónico válido.");
    return;
  }
  if (!password || password.length < 6) {
    showToast("Ingresa una contraseña de al menos 6 caracteres.");
    return;
  }

  const userId = getUserDocId(email);
  const localUsers = readLocalUsers();
  let existingData = localUsers[userId] || {};

  const submitBtn = document.getElementById("btn-submit-auth");
  submitBtn.disabled = true;

  try {
    if (db) {
      try {
        const snap = await getDoc(doc(db, "participants", userId));
        if (snap.exists()) {
          existingData = { ...existingData, ...snap.data() };
        }
      } catch (readErr) {
        console.warn("Lectura Firestore omitida o restringida:", readErr?.code || readErr);
      }
    }

    const assignedProfile = existingData.profile || DEFAULT_PROFILE;

    if (authMode === "register") {
      if (!name) {
        showToast("Ingresa tu nombre completo para registrarte.");
        return;
      }
      if (!whatsapp || normalizePhone(whatsapp).length < 8) {
        showToast("Ingresa un número de WhatsApp válido (mínimo 8 dígitos).");
        return;
      }

      const existingPoints = Number(existingData.points || 0);
      const sessionPayload = {
        id: userId,
        name,
        email,
        whatsapp,
        address: address || existingData.address || "",
        password,
        profile: assignedProfile,
        provider: "email_password",
        points: existingPoints,
        level: calculateLevel(existingPoints)
      };

      saveLocalUser(sessionPayload);

      let savedCloud = false;
      if (db) {
        try {
          await setDoc(
            doc(db, "participants", userId),
            {
              ...sessionPayload,
              updatedAt: serverTimestamp(),
              createdAt: existingData.createdAt || serverTimestamp()
            },
            { merge: true }
          );
          savedCloud = true;
        } catch (writeErr) {
          console.error("Error guardando en Firestore:", writeErr);
          showToast(`Guardado local (${writeErr?.code || "sin permiso en Firestore"}).`);
        }
      }

      await enterSessionWithData(existingData, sessionPayload);
      if (savedCloud) {
        showToast(`Registro guardado y sesión iniciada (${email}).`);
      }
      return;
    }

    if (existingData.password && existingData.password !== password) {
      showToast("Contraseña incorrecta. Usa '¿Olvidaste tu contraseña?' para cambiarla.");
      return;
    }

    const existingPoints = Number(existingData.points || 0);
    const resolvedName = existingData.name || email.split("@")[0];
    const resolvedWhatsapp = existingData.whatsapp || "";

    const sessionPayload = {
      id: userId,
      name: resolvedName,
      email,
      whatsapp: resolvedWhatsapp,
      address: existingData.address || "",
      password: existingData.password || password,
      profile: assignedProfile,
      provider: existingData.provider || "email_password",
      points: existingPoints,
      level: calculateLevel(existingPoints)
    };

    saveLocalUser(sessionPayload);

    if (db) {
      try {
        await setDoc(
          doc(db, "participants", userId),
          {
            ...sessionPayload,
            updatedAt: serverTimestamp(),
            createdAt: existingData.createdAt || serverTimestamp()
          },
          { merge: true }
        );
      } catch (writeErr) {
        console.warn("Error actualizando en Firestore:", writeErr?.code || writeErr);
      }
    }

    await enterSessionWithData(existingData, sessionPayload);
    showToast(`Sesión iniciada (${email}).`);
  } catch (err) {
    console.error("Error inesperado en autenticación:", err);
    showToast(`Error: ${err?.code || "revisa los datos ingresados"}`);
  } finally {
    submitBtn.disabled = false;
  }
}

async function handleRecoverySubmit(e) {
  e.preventDefault();
  e.stopPropagation();

  const email = document.getElementById("rec-email").value.trim().toLowerCase();
  const whatsapp = document.getElementById("rec-whatsapp").value.trim();
  const newPassword = document.getElementById("rec-new-password").value;

  if (!email) {
    showToast("Ingresa tu correo registrado.");
    return;
  }
  if (!whatsapp || normalizePhone(whatsapp).length < 8) {
    showToast("Ingresa tu número de WhatsApp registrado.");
    return;
  }
  if (!newPassword || newPassword.length < 6) {
    showToast("La nueva contraseña debe tener al menos 6 caracteres.");
    return;
  }

  const userId = getUserDocId(email);
  const localUsers = readLocalUsers();
  let existingData = localUsers[userId] || null;

  const btn = document.getElementById("btn-submit-recovery");
  btn.disabled = true;

  try {
    if (db) {
      try {
        const snap = await getDoc(doc(db, "participants", userId));
        if (snap.exists()) {
          existingData = { ...(existingData || {}), ...snap.data() };
        }
      } catch (readErr) {
        console.warn("Error leyendo cuenta en Firestore:", readErr?.code || readErr);
      }
    }

    if (!existingData) {
      showToast("No se encontró ninguna cuenta registrada con ese correo.");
      return;
    }

    if (existingData.whatsapp && normalizePhone(existingData.whatsapp) !== normalizePhone(whatsapp)) {
      showToast("El número de WhatsApp no coincide con el guardado en esta cuenta.");
      return;
    }

    const updatedPayload = {
      ...existingData,
      id: userId,
      email,
      whatsapp: existingData.whatsapp || whatsapp,
      password: newPassword,
      profile: existingData.profile || DEFAULT_PROFILE
    };

    saveLocalUser(updatedPayload);

    if (db) {
      try {
        await setDoc(
          doc(db, "participants", userId),
          {
            ...updatedPayload,
            updatedAt: serverTimestamp()
          },
          { merge: true }
        );
      } catch (writeErr) {
        console.warn("Error guardando nueva contraseña en Firestore:", writeErr?.code || writeErr);
      }
    }

    document.getElementById("input-email").value = email;
    document.getElementById("input-password").value = newPassword;
    toggleRecoveryPanel(false);
    await enterSessionWithData(existingData, updatedPayload);
    showToast("Contraseña actualizada. Sesión iniciada.");
  } catch (err) {
    console.error("Error al recuperar contraseña:", err);
    showToast("Error al actualizar la contraseña.");
  } finally {
    btn.disabled = false;
  }
}

async function handleGoogleAuth() {
  if (!auth) {
    showToast("Autenticación con Google no disponible en este momento.");
    return;
  }

  const googleBtn = document.getElementById("btn-google-auth");
  googleBtn.disabled = true;
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const result = await signInWithPopup(auth, provider);
    const fbUser = result.user;
    const cleanEmail = (fbUser.email || "").toLowerCase();
    const userId = getUserDocId(cleanEmail);
    const localUsers = readLocalUsers();
    let existingData = localUsers[userId] || {};

    if (db) {
      try {
        const snap = await getDoc(doc(db, "participants", userId));
        if (snap.exists()) {
          existingData = { ...existingData, ...snap.data() };
        }
      } catch (readErr) {
        console.warn("Error leyendo usuario Google:", readErr?.code || readErr);
      }
    }

    const existingPoints = Number(existingData.points || 0);
    const inputWa = document.getElementById("input-whatsapp").value.trim();
    const inputAddr = document.getElementById("input-address").value.trim();

    const sessionPayload = {
      id: userId,
      name: document.getElementById("input-name").value.trim() || existingData.name || fbUser.displayName || cleanEmail.split("@")[0],
      email: cleanEmail,
      whatsapp: existingData.whatsapp || inputWa || fbUser.phoneNumber || "",
      address: existingData.address || inputAddr || "",
      profile: existingData.profile || DEFAULT_PROFILE,
      provider: "google",
      points: existingPoints,
      level: calculateLevel(existingPoints)
    };

    saveLocalUser(sessionPayload);

    if (db) {
      try {
        await setDoc(
          doc(db, "participants", userId),
          {
            ...sessionPayload,
            updatedAt: serverTimestamp(),
            createdAt: existingData.createdAt || serverTimestamp()
          },
          { merge: true }
        );
      } catch (writeErr) {
        console.warn("Error guardando Google en Firestore:", writeErr?.code || writeErr);
      }
    }

    await enterSessionWithData(existingData, sessionPayload);
    showToast(`Sesión iniciada con Google (${cleanEmail}).`);
  } catch (err) {
    console.error("Error con Google:", err);
    if (err?.code === "auth/popup-closed-by-user") {
      showToast("Ventana de Google cerrada antes de seleccionar cuenta.");
    } else {
      showToast(`Error con Google (${err?.code || "revisa dominios autorizados"}).`);
    }
  } finally {
    googleBtn.disabled = false;
  }
}

function handleLogout() {
  stopRealtimeSync();
  closeRedeemModal();
  closePhotoModal();
  closeTicketsModal();
  currentUser = null;
  persistActiveSession(null);
  document.getElementById("input-password").value = "";
  setAuthMode("login");
  showToast("Sesión cerrada.");
}

async function handleTicketSubmit(e) {
  e.preventDefault();
  e.stopPropagation();
  if (!currentUser) return;

  const btn = document.getElementById("btn-save-ticket");
  const folio = document.getElementById("ticket-folio")?.value.trim() || "";
  const pdv = document.getElementById("ticket-pdv").value.trim();
  const note = document.getElementById("ticket-note").value.trim();
  const ticketDate = document.getElementById("ticket-date").value;
  const fileInput = document.getElementById("ticket-file");
  const rawFile = fileInput.files?.[0];
  const fileName = rawFile ? rawFile.name : "sin foto";
  const { items, totalAmount, totalPoints, totalQty } = collectTicketLineItems();

  if (!pdv) {
    showToast("Ingresa el punto de venta (PDV).");
    return;
  }
  if (!ticketDate) {
    showToast("Selecciona la fecha de compra.");
    return;
  }
  if (totalQty < 1 || totalQty > 50 || totalPoints <= 0) {
    showToast("Verifica la cantidad y los productos comprados.");
    return;
  }

  // Detección preventiva de posible duplicado por folio + PDV + fecha
  if (folio) {
    const existingList = window.__currentUserTickets || readLocalTickets(currentUser.id);
    const possibleDup = existingList.find(
      (t) =>
        String(t.folio || "").trim().toLowerCase() === folio.toLowerCase() &&
        String(t.pdv || "").trim().toLowerCase() === pdv.toLowerCase() &&
        String(t.purchaseDate || "") === ticketDate
    );
    if (possibleDup) {
      showToast(`Aviso: ya registraste el folio "${folio}" en ${pdv} (${ticketDate}).`);
    }
  }

  btn.disabled = true;

  try {
    let photoDataUrl = compressedPhotoDataUrl;
    if (!photoDataUrl && rawFile && rawFile.type.startsWith("image/")) {
      photoDataUrl = await compressImageFile(rawFile);
    }

    const summaryTitle = items.length === 1
      ? `${items[0].product} (x${items[0].quantity})`
      : `${items.length} productos (${totalQty} uds)`;
    const mainProductLabel = items.length === 1
      ? items[0].product
      : items.map((i) => `${i.product} x${i.quantity}`).join(", ");

    const nowTs = Date.now();
    const recordId = `tk_${nowTs}_${Math.random().toString(36).slice(2, 7)}`;

    const extraParts = [
      folio ? `Folio: ${folio}` : "",
      `PDV: ${pdv}`,
      `Fecha: ${ticketDate}`,
      `Total: ${formatMoneyMXN(totalAmount)}`,
      "Estatus: Pendiente de autorización",
      note ? `Nota: ${note}` : "",
      fileName !== "sin foto" ? fileName : ""
    ].filter(Boolean);

    const ticketRecord = {
      id: recordId,
      userId: currentUser.id,
      userName: currentUser.name || currentUser.email,
      email: currentUser.email,
      whatsapp: currentUser.whatsapp || "",
      profile: currentUser.profile || DEFAULT_PROFILE,
      folio,
      pdv,
      note,
      product: mainProductLabel,
      quantity: totalQty,
      items,
      totalAmount,
      purchaseDate: ticketDate,
      pointsEarned: totalPoints,
      ticketFileName: fileName,
      photoDataUrl,
      verified: false,
      status: "pending",
      adminComment: "",
      pointsCredited: false,
      ts: nowTs
    };

    const movementRecord = {
      id: `mv_${nowTs}_${Math.random().toString(36).slice(2, 7)}`,
      refId: recordId,
      userId: currentUser.id,
      type: "earned",
      title: summaryTitle,
      subtitle: extraParts.join(" • "),
      pointsDelta: totalPoints,
      credited: false,
      adminComment: "",
      ticketFileName: fileName !== "sin foto" ? fileName : "",
      photoDataUrl,
      ts: nowTs
    };

    saveLocalTicket(currentUser.id, ticketRecord);
    saveLocalMovement(currentUser.id, movementRecord);

    applyTicketsSnapshot([ticketRecord, ...(window.__currentUserTickets || [])]);
    applyMovementsSnapshot([movementRecord, ...(window.__currentUserMovements || [])]);
    renderSessionUI();

    if (document.getElementById("ticket-folio")) document.getElementById("ticket-folio").value = "";
    document.getElementById("ticket-pdv").value = "";
    document.getElementById("ticket-note").value = "";
    clearTicketPhoto();
    resetTicketFormItems();
    setTicketDateDefault();
    showToast(`Ticket enviado (${formatMoneyMXN(totalAmount)}). Pendiente de autorización del admin (+${totalPoints.toLocaleString()} pts).`);

    if (db) {
      try {
        const cloudPhoto = photoDataUrl && photoDataUrl.length < 360000 ? photoDataUrl : "";
        const { photoDataUrl: _dropTicketPhoto, ...cloudTicketBase } = ticketRecord;
        const { photoDataUrl: _dropMovePhoto, ...cloudMoveBase } = movementRecord;

        await setDoc(doc(db, "tickets", recordId), {
          ...cloudTicketBase,
          photoDataUrl: cloudPhoto,
          createdAt: serverTimestamp()
        });

        await setDoc(doc(db, "movements", movementRecord.id), {
          ...cloudMoveBase,
          photoDataUrl: cloudPhoto,
          createdAt: serverTimestamp()
        });
      } catch (cloudErr) {
        console.warn("Ticket guardado localmente, pendiente en nube:", cloudErr?.code || cloudErr);
      }
    }
  } catch (err) {
    console.error(err);
    showToast("Error al guardar el ticket.");
  } finally {
    btn.disabled = false;
  }
}

async function handleRedeemSubmit(e) {
  e.preventDefault();
  e.stopPropagation();
  if (!currentUser || !pendingRedeem) return;

  const { rewardName, cost } = pendingRedeem;
  const available = Number(currentUser.points || 0);
  const address = document.getElementById("redeem-address").value.trim();
  const zip = document.getElementById("redeem-zip").value.trim();
  const phone = document.getElementById("redeem-phone").value.trim();
  const notes = document.getElementById("redeem-notes").value.trim();
  const notifyTarget = document.getElementById("redeem-notify-target").value.trim();

  if (available < cost) {
    showToast(`Te faltan ${(cost - available).toLocaleString()} pts para "${rewardName}".`);
    return;
  }
  if (!address || address.length < 6) {
    showToast("Ingresa la dirección principal de envío.");
    return;
  }
  if (!zip || normalizePhone(zip).length < 4) {
    showToast("Ingresa un código postal válido.");
    return;
  }
  if (!phone || normalizePhone(phone).length < 8) {
    showToast("Ingresa un teléfono o WhatsApp de entrega válido.");
    return;
  }

  const confirmBtn = document.getElementById("btn-confirm-redeem");
  confirmBtn.disabled = true;

  try {
    const newPoints = available - cost;
    const newLevel = calculateLevel(newPoints);
    const nowTs = Date.now();
    const redeemId = `rd_${nowTs}_${Math.random().toString(36).slice(2, 7)}`;
    const shippingSummary = `${address}, CP ${zip} • Tel: ${phone}${notes ? ` • Nota: ${notes}` : ""}`;

    const movementRecord = {
      id: `mv_${nowTs}_${Math.random().toString(36).slice(2, 7)}`,
      refId: redeemId,
      userId: currentUser.id,
      type: "spent",
      title: `Canje: ${rewardName}`,
      subtitle: `Envío: ${shippingSummary}`,
      pointsDelta: -cost,
      credited: true,
      ts: nowTs
    };

    const redemptionRecord = {
      id: redeemId,
      userId: currentUser.id,
      userName: currentUser.name || currentUser.email,
      email: currentUser.email,
      whatsapp: currentUser.whatsapp || "",
      rewardName,
      pointsSpent: cost,
      shippingAddress: address,
      postalCode: zip,
      deliveryPhone: phone,
      notes,
      notifyTarget,
      verified: false,
      pointsDeducted: true,
      notificationStatus: "Solicitado",
      ts: nowTs
    };

    currentUser.address = address;
    saveLocalMovement(currentUser.id, movementRecord);
    saveLocalRedeem(currentUser.id, redemptionRecord);
    currentUser.points = newPoints;
    currentUser.level = newLevel;
    saveLocalUser(currentUser);

    window.__currentUserRedeems = [redemptionRecord, ...(window.__currentUserRedeems || [])];
    applyMovementsSnapshot([movementRecord, ...(window.__currentUserMovements || [])]);
    renderSessionUI();
    renderOrdersView();

    if (db) {
      try {
        await setDoc(doc(db, "redemptions", redeemId), {
          ...redemptionRecord,
          createdAt: serverTimestamp()
        });

        await setDoc(doc(db, "movements", movementRecord.id), {
          ...movementRecord,
          createdAt: serverTimestamp()
        });

        await updateDoc(doc(db, "participants", currentUser.id), {
          address,
          points: newPoints,
          level: newLevel,
          updatedAt: serverTimestamp()
        });
      } catch (cloudErr) {
        console.warn("Canje guardado localmente:", cloudErr?.code || cloudErr);
      }
    }

    const firstName = (currentUser.name || currentUser.email || "Usuario").split(" ")[0];
    const alertBox = document.getElementById("redeem-alert-box");
    const congratsTitle = document.getElementById("redeem-congrats-title");
    const alertText = document.getElementById("redeem-alert-text");
    const waLink = document.getElementById("redeem-wa-link");

    congratsTitle.textContent = `¡Felicidades, ${firstName}! Solicitud confirmada`;
    alertText.textContent =
      `Tu recompensa "${rewardName}" quedó registrada y se descontaron ${cost.toLocaleString()} pts. Dirección de envío: ${address}, CP ${zip}.`;
    alertBox.classList.remove("hidden");
    confirmBtn.classList.add("hidden");

    const cleanTargetPhone = normalizePhone(notifyTarget);
    if (cleanTargetPhone.length >= 8) {
      const msg = [
        `Hola, se registró un nuevo canje en Nutella Contigo:`,
        `• Usuario: ${currentUser.name || currentUser.email} (${currentUser.email})`,
        `• Premio: ${rewardName} (-${cost.toLocaleString()} pts)`,
        `• Dirección: ${address}, CP ${zip}`,
        `• Teléfono entrega: ${phone}`,
        notes ? `• Referencias: ${notes}` : ""
      ].filter(Boolean).join("\n");

      const waDigits = cleanTargetPhone.length === 10 ? `52${cleanTargetPhone}` : cleanTargetPhone;
      waLink.href = `https://wa.me/${waDigits}?text=${encodeURIComponent(msg)}`;
      waLink.classList.remove("hidden");
    } else {
      waLink.classList.add("hidden");
    }

    triggerConfetti();
    showToast(`Solicitud confirmada: ${rewardName}.`);
  } catch (err) {
    console.error(err);
    showToast("Error al procesar el canje.");
    confirmBtn.disabled = false;
  }
}

async function updateTicketAdminDecision(ticket, { approve, comment, customPoints }) {
  if (!currentUser || !isAdminUser(currentUser) || !ticket) return;

  const targetUserId = ticket.userId || currentUser.id;
  const cleanComment = (comment || "").trim();
  const parsedCustomPts = Number.isFinite(Number(customPoints)) && Number(customPoints) >= 0
    ? Math.round(Number(customPoints))
    : Number(ticket.pointsEarned || 0);

  const shouldCreditNow = approve && !ticket.pointsCredited;
  const ptsToCredit = shouldCreditNow ? parsedCustomPts : 0;

  const nextVerified = approve ? true : Boolean(ticket.verified);
  const nextStatus = approve ? "authorized" : (ticket.verified ? "authorized" : "rejected");
  const nextPtsEarned = !ticket.pointsCredited ? parsedCustomPts : Number(ticket.pointsEarned || 0);

  window.__adminTickets = (window.__adminTickets || []).map((item) =>
    (item.id && ticket.id && item.id === ticket.id) || (item.ts && ticket.ts && item.ts === ticket.ts && item.product === ticket.product)
      ? {
          ...item,
          pointsEarned: nextPtsEarned,
          verified: nextVerified,
          status: nextStatus,
          adminComment: cleanComment,
          pointsCredited: approve ? true : Boolean(item.pointsCredited)
        }
      : item
  );
  renderAdminDashboard();

  if (ptsToCredit > 0) {
    await adjustUserPoints(targetUserId, ptsToCredit);
  }

  const localList = readLocalTickets(targetUserId);
  const updatedLocal = localList.map((item) =>
    (item.id && ticket.id && item.id === ticket.id) || (item.ts && ticket.ts && item.ts === ticket.ts && item.product === ticket.product)
      ? {
          ...item,
          pointsEarned: nextPtsEarned,
          verified: nextVerified,
          status: nextStatus,
          adminComment: cleanComment,
          pointsCredited: approve ? true : Boolean(item.pointsCredited)
        }
      : item
  );
  writeLocalTickets(targetUserId, updatedLocal);

  const localMoves = readLocalMovements(targetUserId);
  const updatedMoves = localMoves.map((mv) => {
    if ((mv.refId && ticket.id && mv.refId === ticket.id) || (mv.ts && ticket.ts && Math.abs(Number(mv.ts) - Number(ticket.ts)) < 1500)) {
      const baseSub = String(mv.subtitle || "")
        .replace(/ • Estatus: [^•]+/g, "")
        .replace(/ • Comentario Admin: .+$/g, "");
      const statusSuffix = approve ? " • Estatus: Autorizado" : " • Estatus: No autorizado";
      const commentSuffix = cleanComment ? ` • Comentario Admin: ${cleanComment}` : "";
      return {
        ...mv,
        pointsDelta: nextPtsEarned,
        credited: approve ? true : Boolean(mv.credited),
        adminComment: cleanComment,
        subtitle: `${baseSub}${statusSuffix}${commentSuffix}`
      };
    }
    return mv;
  });
  writeLocalMovements(targetUserId, updatedMoves);

  if (targetUserId === currentUser.id) {
    applyTicketsSnapshot(updatedLocal);
    applyMovementsSnapshot(updatedMoves);
  }

  if (db && ticket.id && !String(ticket.id).startsWith("local_")) {
    try {
      await updateDoc(doc(db, "tickets", ticket.id), {
        pointsEarned: nextPtsEarned,
        verified: nextVerified,
        status: nextStatus,
        adminComment: cleanComment,
        pointsCredited: approve ? true : Boolean(ticket.pointsCredited),
        verifiedBy: currentUser.email,
        verifiedAt: serverTimestamp()
      });

      const mvSnap = await getDocs(query(collection(db, "movements"), where("refId", "==", ticket.id)));
      for (const d of mvSnap.docs) {
        const mvData = d.data();
        const baseSub = String(mvData.subtitle || "")
          .replace(/ • Estatus: [^•]+/g, "")
          .replace(/ • Comentario Admin: .+$/g, "");
        const statusSuffix = approve ? " • Estatus: Autorizado" : " • Estatus: No autorizado";
        const commentSuffix = cleanComment ? ` • Comentario Admin: ${cleanComment}` : "";
        await updateDoc(d.ref, {
          pointsDelta: nextPtsEarned,
          credited: approve ? true : Boolean(mvData.credited),
          adminComment: cleanComment,
          subtitle: `${baseSub}${statusSuffix}${commentSuffix}`
        });
      }
    } catch (e) {
      console.warn("Error actualizando ticket en Firestore:", e?.code || e);
    }
  }

  if (approve) {
    showToast(`Ticket "${ticket.product}" autorizado y +${nextPtsEarned.toLocaleString()} pts acreditados.`);
  } else {
    showToast(`Comentario guardado en "${ticket.product}".`);
  }
}

async function deleteTicketAdmin(ticket) {
  if (!currentUser || !isAdminUser(currentUser) || !ticket) return;

  const targetUserId = ticket.userId || currentUser.id;
  const pts = Number(ticket.pointsEarned || 0);
  const shouldRevertPts = Boolean(ticket.verified && ticket.pointsCredited && pts > 0);

  window.__adminTickets = (window.__adminTickets || []).filter((item) =>
    !(
      (item.id && ticket.id && item.id === ticket.id) ||
      (item.ts && ticket.ts && item.ts === ticket.ts && item.product === ticket.product)
    )
  );
  renderAdminDashboard();

  if (shouldRevertPts) {
    await adjustUserPoints(targetUserId, -pts);
  }

  const localList = readLocalTickets(targetUserId);
  const filteredTickets = localList.filter((item) =>
    !(
      (item.id && ticket.id && item.id === ticket.id) ||
      (item.ts && ticket.ts && item.ts === ticket.ts && item.product === ticket.product)
    )
  );
  writeLocalTickets(targetUserId, filteredTickets);

  const localMoves = readLocalMovements(targetUserId);
  const filteredMoves = localMoves.filter((mv) =>
    !(
      (mv.refId && ticket.id && mv.refId === ticket.id) ||
      (mv.ts && ticket.ts && Math.abs(Number(mv.ts) - Number(ticket.ts)) < 1500 && Number(mv.pointsDelta) === pts)
    )
  );
  writeLocalMovements(targetUserId, filteredMoves);

  if (db) {
    try {
      if (ticket.id && !String(ticket.id).startsWith("local_")) {
        await deleteDoc(doc(db, "tickets", ticket.id));
        const mvSnap = await getDocs(query(collection(db, "movements"), where("refId", "==", ticket.id)));
        for (const d of mvSnap.docs) {
          await deleteDoc(d.ref);
        }
      }
    } catch (e) {
      console.warn("Error eliminando ticket en Firestore:", e?.code || e);
    }
  }

  showToast(`Ticket "${ticket.product}" eliminado.`);
}

async function handleAddProductSubmit(e) {
  e.preventDefault();
  e.stopPropagation();
  if (!currentUser || !isAdminUser(currentUser)) return;

  const name = document.getElementById("product-name-input").value.trim();
  const points = parseInt(document.getElementById("product-points-input").value || "0", 10);

  if (!name) {
    showToast("Ingresa el nombre del producto.");
    return;
  }
  if (!points || points <= 0) {
    showToast("Ingresa una cantidad de puntos mayor a 0.");
    return;
  }

  const btn = document.getElementById("btn-save-new-product");
  btn.disabled = true;

  try {
    const productId = `pr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const newProduct = {
      id: productId,
      name,
      points,
      ts: Date.now()
    };

    const updated = [...getActiveProducts(), newProduct];
    window.__catalogProducts = updated;
    writeLocalProducts(updated);
    refreshTicketProductSelects();
    renderAdminProductsList(updated);

    if (db) {
      try {
        await setDoc(doc(db, "products", productId), {
          ...newProduct,
          createdAt: serverTimestamp()
        });
      } catch (cloudErr) {
        console.warn("Producto guardado localmente:", cloudErr?.code || cloudErr);
      }
    }

    document.getElementById("admin-add-product-form").reset();
    showToast(`Producto "${name}" añadido (+${points.toLocaleString()} pts).`);
  } catch (err) {
    console.error(err);
    showToast("Error al añadir producto.");
  } finally {
    btn.disabled = false;
  }
}

async function updateProductPointsAdmin(product, nextPointsRaw) {
  if (!currentUser || !isAdminUser(currentUser) || !product) return;
  const nextPoints = parseInt(nextPointsRaw || "0", 10);
  if (!nextPoints || nextPoints <= 0) {
    showToast("Ingresa un puntaje válido mayor a 0.");
    return;
  }

  const updated = getActiveProducts().map((p) =>
    p.id === product.id ? { ...p, points: nextPoints } : p
  );
  window.__catalogProducts = updated;
  writeLocalProducts(updated);
  refreshTicketProductSelects();
  renderAdminProductsList(updated);

  if (db && product.id && !String(product.id).startsWith("default_")) {
    try {
      await updateDoc(doc(db, "products", product.id), {
        points: nextPoints,
        updatedAt: serverTimestamp()
      });
    } catch (e) {
      console.warn("Error actualizando puntos del producto en Firestore:", e?.code || e);
    }
  }

  showToast(`Puntos de "${product.name}" actualizados a +${nextPoints.toLocaleString()} pts.`);
}

async function deleteProductAdmin(product) {
  if (!currentUser || !isAdminUser(currentUser) || !product) return;

  const currentList = getActiveProducts();
  if (currentList.length <= 1) {
    showToast("Debe quedar al menos un producto activo.");
    return;
  }

  const updated = currentList.filter((p) => p.id !== product.id);
  window.__catalogProducts = updated;
  writeLocalProducts(updated);
  refreshTicketProductSelects();
  renderAdminProductsList(updated);

  if (db && product.id && !String(product.id).startsWith("default_")) {
    try {
      await deleteDoc(doc(db, "products", product.id));
    } catch (e) {
      console.warn("Error eliminando producto en Firestore:", e?.code || e);
    }
  }

  showToast(`Producto "${product.name}" eliminado.`);
}

async function handleAddRewardSubmit(e) {
  e.preventDefault();
  e.stopPropagation();
  if (!currentUser || !isAdminUser(currentUser)) return;

  const title = document.getElementById("reward-title-input").value.trim();
  const cost = parseInt(document.getElementById("reward-points-input").value || "0", 10);
  const tier = document.getElementById("reward-tier-input").value.trim() || "Recompensa Oficial";
  const description = document.getElementById("reward-desc-input").value.trim();
  const urlInput = document.getElementById("reward-image-url").value.trim();
  const fileInput = document.getElementById("reward-image-file");
  const rawFile = fileInput.files?.[0];

  if (!title) {
    showToast("Ingresa el nombre del regalo.");
    return;
  }
  if (!cost || cost <= 0) {
    showToast("Ingresa un valor de puntos mayor a 0.");
    return;
  }

  const btn = document.getElementById("btn-save-new-reward");
  btn.disabled = true;

  try {
    let imageUrl = urlInput;
    if (rawFile && rawFile.type.startsWith("image/")) {
      imageUrl = await compressImageFile(rawFile, 720, 0.78);
    }

    const rewardId = `rw_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const newReward = {
      id: rewardId,
      title,
      tier,
      description,
      cost,
      imageUrl,
      ts: Date.now()
    };

    const currentList = getActiveRewards();
    const updated = [...currentList, newReward];
    window.__catalogRewards = updated;
    writeLocalRewards(updated);
    renderCatalogGrid();
    renderAdminRewardsList(updated);

    if (db) {
      try {
        await setDoc(doc(db, "rewards", rewardId), {
          ...newReward,
          createdAt: serverTimestamp()
        });
      } catch (cloudErr) {
        console.warn("Regalo guardado localmente:", cloudErr?.code || cloudErr);
      }
    }

    document.getElementById("admin-add-reward-form").reset();
    showToast(`Regalo "${title}" añadido (${cost.toLocaleString()} pts).`);
  } catch (err) {
    console.error(err);
    showToast("Error al añadir regalo.");
  } finally {
    btn.disabled = false;
  }
}

async function deleteRewardAdmin(reward) {
  if (!currentUser || !isAdminUser(currentUser) || !reward) return;

  const updated = getActiveRewards().filter((r) => r.id !== reward.id);
  window.__catalogRewards = updated;
  writeLocalRewards(updated);
  renderCatalogGrid();
  renderAdminRewardsList(updated);

  if (db && reward.id && !String(reward.id).startsWith("default_")) {
    try {
      await deleteDoc(doc(db, "rewards", reward.id));
    } catch (e) {
      console.warn("Error eliminando regalo en Firestore:", e?.code || e);
    }
  }

  showToast(`Regalo "${reward.title}" eliminado.`);
}

async function changeUserRoleAdmin(targetUser, nextRole) {
  if (!currentUser || !isAdminUser(currentUser) || !targetUser) return;
  const cleanRole = nextRole === "admin" ? "admin" : "participante";

  const updatedUser = {
    ...targetUser,
    profile: cleanRole
  };
  saveLocalUser(updatedUser);

  window.__adminUsers = (window.__adminUsers || Object.values(readLocalUsers())).map((u) =>
    u.id === targetUser.id ? updatedUser : u
  );
  renderAdminDashboard();

  if (db) {
    try {
      await updateDoc(doc(db, "participants", targetUser.id), {
        profile: cleanRole,
        updatedAt: serverTimestamp()
      });
    } catch (e) {
      console.warn("Error actualizando rol en Firestore:", e?.code || e);
    }
  }

  showToast(`Rol de ${targetUser.email || targetUser.id} actualizado a ${cleanRole.toUpperCase()}.`);
}

async function deleteUserAdmin(targetUser) {
  if (!currentUser || !isAdminUser(currentUser) || !targetUser) return;
  if (targetUser.id === currentUser.id) {
    showToast("No puedes eliminar tu propia cuenta mientras tienes sesión activa.");
    return;
  }

  removeLocalUserRecord(targetUser.id);

  window.__adminUsers = (window.__adminUsers || []).filter((u) => u.id !== targetUser.id);
  window.__adminTickets = (window.__adminTickets || []).filter((t) => t.userId !== targetUser.id);
  window.__adminRedeems = (window.__adminRedeems || []).filter((r) => r.userId !== targetUser.id);
  renderAdminDashboard();

  if (db) {
    try {
      await deleteDoc(doc(db, "participants", targetUser.id));

      const tkSnap = await getDocs(query(collection(db, "tickets"), where("userId", "==", targetUser.id)));
      for (const d of tkSnap.docs) await deleteDoc(d.ref);

      const mvSnap = await getDocs(query(collection(db, "movements"), where("userId", "==", targetUser.id)));
      for (const d of mvSnap.docs) await deleteDoc(d.ref);

      const rdSnap = await getDocs(query(collection(db, "redemptions"), where("userId", "==", targetUser.id)));
      for (const d of rdSnap.docs) await deleteDoc(d.ref);
    } catch (e) {
      console.warn("Error eliminando usuario en Firestore:", e?.code || e);
    }
  }

  showToast(`Usuario ${targetUser.email || targetUser.id} eliminado.`);
}

async function verifyRedeemAdmin(redeem) {
  if (!currentUser || !isAdminUser(currentUser) || !redeem) return;

  const targetUserId = redeem.userId || currentUser.id;
  window.__adminRedeems = (window.__adminRedeems || []).map((item) =>
    (item.id && redeem.id && item.id === redeem.id) || (item.ts && redeem.ts && item.ts === redeem.ts && item.rewardName === redeem.rewardName)
      ? { ...item, verified: true, notificationStatus: "Verificado / En envío" }
      : item
  );
  renderAdminDashboard();

  const localList = readLocalRedeems(targetUserId);
  const updatedLocal = localList.map((item) =>
    (item.id && redeem.id && item.id === redeem.id) || (item.ts && redeem.ts && item.ts === redeem.ts && item.rewardName === redeem.rewardName)
      ? { ...item, verified: true, notificationStatus: "Verificado / En envío" }
      : item
  );
  writeLocalRedeems(targetUserId, updatedLocal);

  if (db && redeem.id && !String(redeem.id).startsWith("local_")) {
    try {
      await updateDoc(doc(db, "redemptions", redeem.id), {
        verified: true,
        notificationStatus: "Verificado / En envío",
        verifiedBy: currentUser.email,
        verifiedAt: serverTimestamp()
      });
    } catch (e) {
      console.warn("Error verificando canje en Firestore:", e?.code || e);
    }
  }

  showToast(`Canje "${redeem.rewardName}" verificado.`);
}

async function deleteRedeemAdmin(redeem) {
  if (!currentUser || !isAdminUser(currentUser) || !redeem) return;

  const targetUserId = redeem.userId || currentUser.id;
  const spent = Number(redeem.pointsSpent || 0);

  window.__adminRedeems = (window.__adminRedeems || []).filter((item) =>
    !(
      (item.id && redeem.id && item.id === redeem.id) ||
      (item.ts && redeem.ts && item.ts === redeem.ts && item.rewardName === redeem.rewardName)
    )
  );
  renderAdminDashboard();

  if (redeem.pointsDeducted !== false && spent > 0) {
    await adjustUserPoints(targetUserId, spent);
  }

  const localList = readLocalRedeems(targetUserId);
  const filteredRedeems = localList.filter((item) =>
    !(
      (item.id && redeem.id && item.id === redeem.id) ||
      (item.ts && redeem.ts && item.ts === redeem.ts && item.rewardName === redeem.rewardName)
    )
  );
  writeLocalRedeems(targetUserId, filteredRedeems);

  const localMoves = readLocalMovements(targetUserId);
  const filteredMoves = localMoves.filter((mv) =>
    !(
      (mv.refId && redeem.id && mv.refId === redeem.id) ||
      (mv.ts && redeem.ts && Math.abs(Number(mv.ts) - Number(redeem.ts)) < 1500 && Number(mv.pointsDelta) === -spent)
    )
  );
  writeLocalMovements(targetUserId, filteredMoves);

  if (db) {
    try {
      if (redeem.id && !String(redeem.id).startsWith("local_")) {
        await deleteDoc(doc(db, "redemptions", redeem.id));
        const mvSnap = await getDocs(query(collection(db, "movements"), where("refId", "==", redeem.id)));
        for (const d of mvSnap.docs) {
          await deleteDoc(d.ref);
        }
      }
    } catch (e) {
      console.warn("Error eliminando canje en Firestore:", e?.code || e);
    }
  }

  showToast(`Canje "${redeem.rewardName}" eliminado.`);
}

function renderAdminTickets(tickets) {
  const container = document.getElementById("admin-tickets-list");
  if (!container) return;

  if (!tickets.length) {
    container.innerHTML = '<p class="empty-modal-msg">No hay tickets que coincidan con el filtro.</p>';
    return;
  }

  container.innerHTML = "";
  tickets.forEach((tk) => {
    const card = document.createElement("div");
    card.className = "admin-record-card";
    const isVer = Boolean(tk.verified);
    const isRej = tk.status === "rejected" && !isVer;
    const dateStr = tk.purchaseDate || formatDateShort(tk.ts);
    const ptsVal = Number(tk.pointsEarned || 0);

    const chipsHTML = REJECTION_CHIPS.map(
      (txt) => `<button type="button" class="quick-chip js-reason-chip" data-reason="${txt.replace(/"/g, "&quot;")}">${txt}</button>`
    ).join("");

    card.innerHTML = `
      <div class="admin-record-main">
        <strong>${tk.product} &times; ${tk.quantity} (+${ptsVal.toLocaleString()} pts)</strong>
        <div class="admin-record-meta">${tk.folio ? `Folio: ${tk.folio} &bull; ` : ""}Usuario: ${tk.userName || tk.email || tk.userId} &bull; PDV: ${tk.pdv}${dateStr ? ` &bull; ${dateStr}` : ""} &bull; Total: ${formatMoneyMXN(tk.totalAmount || 0)}</div>
        <div class="admin-record-meta">${tk.note ? `Nota: ${tk.note} &bull; ` : ""}Archivo: ${tk.ticketFileName || "Sin foto"}</div>
        <span class="status-badge ${isVer ? "status-verified" : isRej ? "status-rejected" : "status-pending"}">
          ${isVer ? "Autorizado y puntos sumados" : isRej ? "No autorizado" : "Pendiente de autorización"}
        </span>
        <div class="admin-comment-box">
          <input type="number" min="0" step="1" class="admin-pts-input js-admin-tk-pts" title="Puntos a acreditar" value="${ptsVal}" ${tk.pointsCredited ? "disabled" : ""} />
          <input type="text" class="admin-comment-input js-admin-tk-comment" placeholder="Escribe un comentario para el participante..." value="${(tk.adminComment || "").replace(/"/g, "&quot;")}" />
          <button type="button" class="btn btn-outline btn-sm js-admin-tk-save-comment">
            ${isVer ? "Guardar comentario" : "Rechazar / Comentar"}
          </button>
        </div>
        <div class="quick-chips-row">${chipsHTML}</div>
      </div>
      <div class="admin-record-actions">
        <button type="button" class="btn-view-photo js-admin-tk-photo">Ver foto</button>
        <button type="button" class="btn btn-verify btn-sm js-admin-tk-verify" ${isVer ? "disabled" : ""}>
          ${isVer ? "Autorizado" : "Autorizar / Verificar"}
        </button>
        <button type="button" class="btn btn-danger-outline btn-sm js-admin-tk-delete">
          Eliminar
        </button>
      </div>
    `;

    const commentInput = card.querySelector(".js-admin-tk-comment");
    const ptsInput = card.querySelector(".js-admin-tk-pts");

    card.querySelectorAll(".js-reason-chip").forEach((chip) => {
      chip.addEventListener("click", () => {
        if (commentInput) {
          commentInput.value = chip.getAttribute("data-reason") || "";
          commentInput.focus();
        }
      });
    });

    card.querySelector(".js-admin-tk-photo")?.addEventListener("click", () => {
      openPhotoModal({
        title: `${tk.product} (x${tk.quantity})`,
        meta: `${tk.email || tk.userId} • PDV: ${tk.pdv}`,
        fileName: tk.ticketFileName,
        photoUrl: tk.photoDataUrl || ""
      });
    });

    card.querySelector(".js-admin-tk-verify")?.addEventListener("click", () => {
      updateTicketAdminDecision(tk, {
        approve: true,
        comment: commentInput?.value || "",
        customPoints: ptsInput?.value
      });
    });

    card.querySelector(".js-admin-tk-save-comment")?.addEventListener("click", () => {
      updateTicketAdminDecision(tk, {
        approve: false,
        comment: commentInput?.value || "",
        customPoints: ptsInput?.value
      });
    });

    card.querySelector(".js-admin-tk-delete")?.addEventListener("click", () => deleteTicketAdmin(tk));

    container.appendChild(card);
  });
}

function renderAdminProductsList(productsList) {
  const container = document.getElementById("admin-products-list");
  if (!container) return;

  if (!productsList.length) {
    container.innerHTML = '<p class="empty-modal-msg">No hay productos configurados.</p>';
    return;
  }

  container.innerHTML = "";
  productsList.forEach((pr) => {
    const card = document.createElement("div");
    card.className = "admin-record-card";
    const pts = Number(pr.points || 0);

    card.innerHTML = `
      <div class="admin-record-main">
        <strong>${pr.name} &bull; +${pts.toLocaleString()} pts por unidad</strong>
        <div class="admin-record-meta">Disponible en el registro de tickets para los participantes</div>
      </div>
      <div class="admin-record-actions">
        <input type="number" min="1" step="1" class="admin-pts-input js-admin-pr-pts" value="${pts}" aria-label="Puntos del producto" />
        <button type="button" class="btn btn-outline btn-sm js-admin-pr-save">Guardar pts</button>
        <button type="button" class="btn btn-danger-outline btn-sm js-admin-pr-delete">
          Eliminar producto
        </button>
      </div>
    `;

    const ptsInput = card.querySelector(".js-admin-pr-pts");
    card.querySelector(".js-admin-pr-save")?.addEventListener("click", () => {
      updateProductPointsAdmin(pr, ptsInput?.value);
    });
    card.querySelector(".js-admin-pr-delete")?.addEventListener("click", () => deleteProductAdmin(pr));
    container.appendChild(card);
  });
}

function renderAdminRewardsList(rewardsList) {
  const container = document.getElementById("admin-rewards-list");
  if (!container) return;

  if (!rewardsList.length) {
    container.innerHTML = '<p class="empty-modal-msg">No hay regalos configurados en el catálogo.</p>';
    return;
  }

  container.innerHTML = "";
  rewardsList.forEach((rw) => {
    const card = document.createElement("div");
    card.className = "admin-record-card";

    card.innerHTML = `
      ${rw.imageUrl ? `<img src="${rw.imageUrl}" alt="${rw.title}" class="reward-admin-thumb" />` : ""}
      <div class="admin-record-main">
        <strong>${rw.title} &bull; ${Number(rw.cost || 0).toLocaleString()} pts</strong>
        <div class="admin-record-meta">${rw.tier || "Recompensa Oficial"}</div>
        <div class="admin-record-meta">${rw.description || ""}</div>
      </div>
      <div class="admin-record-actions">
        <button type="button" class="btn btn-danger-outline btn-sm js-admin-rw-delete">
          Eliminar regalo
        </button>
      </div>
    `;

    card.querySelector(".js-admin-rw-delete")?.addEventListener("click", () => deleteRewardAdmin(rw));
    container.appendChild(card);
  });
}

function renderAdminRedeems(redeems) {
  const container = document.getElementById("admin-redeems-list");
  if (!container) return;

  if (!redeems.length) {
    container.innerHTML = '<p class="empty-modal-msg">No hay canjes que coincidan con el filtro.</p>';
    return;
  }

  container.innerHTML = "";
  redeems.forEach((rd) => {
    const card = document.createElement("div");
    card.className = "admin-record-card";
    const isVer = Boolean(rd.verified);

    card.innerHTML = `
      <div class="admin-record-main">
        <strong>${rd.rewardName} (-${Number(rd.pointsSpent || 0).toLocaleString()} pts)</strong>
        <div class="admin-record-meta">Usuario: ${rd.userName || rd.email || rd.userId} &bull; Tel: ${rd.deliveryPhone || rd.whatsapp || "N/A"}</div>
        <div class="admin-record-meta">Envío: ${rd.shippingAddress || "Sin dirección"}, CP ${rd.postalCode || "N/A"}${rd.notes ? ` &bull; ${rd.notes}` : ""}</div>
        <span class="status-badge ${isVer ? "status-verified" : "status-pending"}">
          ${isVer ? "Verificado / En envío" : "Solicitado"}
        </span>
      </div>
      <div class="admin-record-actions">
        <button type="button" class="btn btn-verify btn-sm js-admin-rd-verify" ${isVer ? "disabled" : ""}>
          ${isVer ? "Verificado" : "Verificar"}
        </button>
        <button type="button" class="btn btn-danger-outline btn-sm js-admin-rd-delete">
          Eliminar
        </button>
      </div>
    `;

    card.querySelector(".js-admin-rd-verify")?.addEventListener("click", () => verifyRedeemAdmin(rd));
    card.querySelector(".js-admin-rd-delete")?.addEventListener("click", () => deleteRedeemAdmin(rd));

    container.appendChild(card);
  });
}

function renderAdminUsers(usersList) {
  const container = document.getElementById("admin-users-list");
  if (!container) return;

  if (!usersList.length) {
    container.innerHTML = '<p class="empty-modal-msg">No hay usuarios registrados.</p>';
    return;
  }

  container.innerHTML = "";
  usersList.forEach((u) => {
    const card = document.createElement("div");
    card.className = "admin-record-card";
    const currentRole = String(u.profile || DEFAULT_PROFILE).toLowerCase() === "admin" ? "admin" : "participante";
    const isSelf = currentUser && u.id === currentUser.id;

    card.innerHTML = `
      <div class="admin-record-main">
        <strong>${u.name || u.email || u.id} &bull; ${Number(u.points || 0).toLocaleString()} pts (${u.level || calculateLevel(Number(u.points || 0))})</strong>
        <div class="admin-record-meta">Correo: ${u.email || "N/A"} &bull; WhatsApp: ${u.whatsapp || "N/A"}</div>
        <div class="admin-record-meta">Dirección principal: ${u.address || "No registrada"}</div>
        <span class="status-badge ${currentRole === "admin" ? "status-verified" : "status-pending"}">
          Rol actual: ${currentRole.toUpperCase()}
        </span>
      </div>
      <div class="admin-record-actions">
        <select class="admin-role-select js-admin-user-role" aria-label="Cambiar rol">
          <option value="participante" ${currentRole === "participante" ? "selected" : ""}>Participante</option>
          <option value="admin" ${currentRole === "admin" ? "selected" : ""}>Admin</option>
        </select>
        <button type="button" class="btn btn-danger-outline btn-sm js-admin-user-delete" ${isSelf ? "disabled" : ""}>
          Eliminar
        </button>
      </div>
    `;

    card.querySelector(".js-admin-user-role")?.addEventListener("change", (e) => {
      changeUserRoleAdmin(u, e.target.value);
    });

    card.querySelector(".js-admin-user-delete")?.addEventListener("click", () => {
      deleteUserAdmin(u);
    });

    container.appendChild(card);
  });
}

async function loadAdminData() {
  if (!currentUser || !isAdminUser(currentUser)) return;

  let tickets = readAllLocalTickets();
  let redeems = readAllLocalRedeems();
  let users = Object.values(readLocalUsers());
  let rewards = readLocalRewards();
  let products = readLocalProducts();

  if (db) {
    try {
      const tkSnap = await getDocs(collection(db, "tickets"));
      const cloudTk = tkSnap.docs.map((d) => {
        const data = d.data();
        const ts = data.createdAt?.toMillis?.() || data.ts || 0;
        const localMatch = tickets.find(
          (lt) => lt.id === d.id || (lt.ts && ts && Math.abs(lt.ts - ts) < 2000 && lt.product === data.product)
        );
        return {
          ...localMatch,
          ...data,
          id: d.id,
          photoDataUrl: data.photoDataUrl || localMatch?.photoDataUrl || "",
          ts
        };
      });
      if (cloudTk.length) tickets = cloudTk;
    } catch (e) {
      console.warn("Error cargando tickets admin:", e?.code || e);
    }

    try {
      const prSnap = await getDocs(collection(db, "products"));
      const cloudPr = prSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (cloudPr.length) {
        products = cloudPr;
        writeLocalProducts(cloudPr);
      }
    } catch (e) {
      console.warn("Error cargando productos admin:", e?.code || e);
    }

    try {
      const rwSnap = await getDocs(collection(db, "rewards"));
      const cloudRw = rwSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (cloudRw.length) {
        rewards = cloudRw;
        writeLocalRewards(cloudRw);
      }
    } catch (e) {
      console.warn("Error cargando regalos admin:", e?.code || e);
    }

    try {
      const rdSnap = await getDocs(collection(db, "redemptions"));
      const cloudRd = rdSnap.docs.map((d) => {
        const data = d.data();
        return {
          ...data,
          id: d.id,
          ts: data.createdAt?.toMillis?.() || data.ts || 0
        };
      });
      if (cloudRd.length) redeems = cloudRd;
    } catch (e) {
      console.warn("Error cargando canjes admin:", e?.code || e);
    }

    try {
      const usSnap = await getDocs(collection(db, "participants"));
      const cloudUs = usSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (cloudUs.length) users = cloudUs;
    } catch (e) {
      console.warn("Error cargando participantes admin:", e?.code || e);
    }
  }

  window.__adminTickets = tickets;
  window.__catalogProducts = products;
  window.__catalogRewards = rewards;
  window.__adminRedeems = redeems;
  window.__adminUsers = users;
  refreshTicketProductSelects();
  renderAdminDashboard();
}

function renderFilteredMovements(rows) {
  const list = document.getElementById("history-list");
  if (!list) return;

  const filtered = rows.filter((item) => {
    const delta = Number(item.pointsDelta || 0);
    if (movementFilter === "earned") return item.type === "earned" || delta >= 0;
    if (movementFilter === "spent") return item.type === "spent" || delta < 0;
    return true;
  });

  if (!filtered.length) {
    list.innerHTML = '<li class="empty-item">Sin movimientos en este filtro.</li>';
    return;
  }

  list.innerHTML = "";
  filtered.slice(0, 10).forEach((item) => {
    const li = document.createElement("li");
    li.className = "history-item";
    const delta = Number(item.pointsDelta || 0);
    const isSpent = item.type === "spent" || delta < 0;
    const isRejected = !isSpent && item.credited === false && String(item.subtitle || "").includes("No autorizado");
    const isCredited = isSpent || item.credited === true;
    const hasPhoto = Boolean(item.photoDataUrl);

    const ptsClass = isSpent || isRejected ? "pts-minus" : isCredited ? "pts-plus" : "pts-pending";
    const ptsLabel = isSpent
      ? `${delta.toLocaleString()} pts`
      : isRejected
        ? "0 pts (no autorizado)"
        : isCredited
          ? `+${Math.abs(delta).toLocaleString()} pts`
          : `+${Math.abs(delta).toLocaleString()} pts (pendiente)`;

    li.innerHTML = `
      <div class="history-main">
        <strong>${item.title}</strong>
        <small>${item.subtitle || ""}</small>
        ${item.adminComment ? `<div class="history-comment"><strong>Admin:</strong> ${item.adminComment}</div>` : ""}
      </div>
      <div class="history-right">
        <span class="${ptsClass}">
          ${ptsLabel}
        </span>
        ${hasPhoto ? '<button type="button" class="btn-view-photo js-open-move-photo">Ver foto</button>' : ""}
      </div>
    `;

    if (hasPhoto) {
      li.querySelector(".js-open-move-photo")?.addEventListener("click", () => {
        openPhotoModal({
          title: item.title,
          meta: item.subtitle || "Foto del ticket",
          fileName: item.ticketFileName,
          photoUrl: item.photoDataUrl
        });
      });
    }

    list.appendChild(li);
  });
}

async function loadTickets() {
  if (!currentUser) return;
  const localRows = readLocalTickets(currentUser.id);
  const localByTs = new Map(localRows.map((r) => [r.ts, r]));
  let rows = [...localRows];

  if (db) {
    try {
      const q = query(collection(db, "tickets"), where("userId", "==", currentUser.id));
      const snap = await getDocs(q);
      const cloudRows = [];
      snap.forEach((d) => {
        const data = d.data();
        const ts = data.createdAt?.toMillis?.() || data.ts || 0;
        const matchedLocal = localByTs.get(ts) || localRows.find(
          (lr) => lr.product === data.product && lr.pdv === data.pdv && Number(lr.pointsEarned) === Number(data.pointsEarned)
        );
        cloudRows.push({
          ...matchedLocal,
          ...data,
          id: d.id,
          photoDataUrl: data.photoDataUrl || matchedLocal?.photoDataUrl || "",
          ts
        });
      });

      const localOnly = localRows.filter((lr) => String(lr.id || "").startsWith("local_"));
      rows = [...cloudRows, ...localOnly];
    } catch (err) {
      console.warn("Usando tickets locales:", err?.code || err);
    }
  }

  applyTicketsSnapshot(rows);
}

async function loadMovements() {
  if (!currentUser) return;
  const list = document.getElementById("history-list");
  if (!window.__currentUserMovements?.length) {
    list.innerHTML = '<li class="empty-item">Cargando...</li>';
  }

  const localRows = readLocalMovements(currentUser.id);
  const localByTs = new Map(localRows.map((r) => [r.ts, r]));
  let rows = [...localRows];

  if (db) {
    try {
      const q = query(collection(db, "movements"), where("userId", "==", currentUser.id));
      const snap = await getDocs(q);
      const cloudRows = [];
      snap.forEach((d) => {
        const data = d.data();
        const ts = data.createdAt?.toMillis?.() || data.ts || 0;
        const matchedLocal = localByTs.get(ts) || localRows.find(
          (lr) => lr.title === data.title && Number(lr.pointsDelta) === Number(data.pointsDelta)
        );
        cloudRows.push({
          ...matchedLocal,
          ...data,
          id: d.id,
          photoDataUrl: data.photoDataUrl || matchedLocal?.photoDataUrl || "",
          ticketFileName: data.ticketFileName || matchedLocal?.ticketFileName || "",
          ts
        });
      });

      const localOnly = localRows.filter((lr) => String(lr.id || "").startsWith("local_"));
      rows = [...cloudRows, ...localOnly];
    } catch (err) {
      console.warn("Usando movimientos locales:", err?.code || err);
    }
  }

  applyMovementsSnapshot(rows);
}

function renderSessionUI() {
  const logged = Boolean(currentUser);
  const admin = logged && isAdminUser(currentUser);

  document.getElementById("nav-auth").classList.toggle("hidden", logged);
  document.getElementById("nav-user").classList.toggle("hidden", !logged || admin);
  document.getElementById("nav-admin").classList.toggle("hidden", !logged || !admin);

  if (!logged) return;

  const firstName = (currentUser.name || "Usuario").split(" ")[0];
  const pts = Number(currentUser.points || 0);
  const lvl = calculateLevel(pts);
  const rewards = getActiveRewards();
  const nextReward = rewards.find((r) => Number(r.cost || 0) > pts);
  const nextGoal = nextReward ? Number(nextReward.cost || 0) : (rewards.length ? Number(rewards[rewards.length - 1].cost || 2500) : 2500);
  const pct = Math.min(100, Math.round((pts / Math.max(1, nextGoal)) * 100));

  document.getElementById("admin-greeting").textContent = `Centro de Vigilancia • ${firstName}`;
  document.getElementById("admin-subinfo").textContent = `${currentUser.email} • Perfil Admin activo`;

  document.getElementById("dash-status-tag").textContent = "Perfil Participante • Nutella Contigo";
  document.getElementById("dash-greeting").textContent = `¡Hola, ${firstName}!`;
  document.getElementById("dash-contact-info").textContent = currentUser.whatsapp
    ? `${currentUser.email} • WhatsApp: ${currentUser.whatsapp}`
    : currentUser.email;
  document.getElementById("dash-points").textContent = pts.toLocaleString();
  document.getElementById("dash-level").textContent = lvl;
  document.getElementById("catalog-points").textContent = `${pts.toLocaleString()} pts`;
  document.getElementById("dash-progress-label").textContent =
    `${pts.toLocaleString()} / ${nextGoal.toLocaleString()} pts (${pct}%)`;
  document.getElementById("dash-points-bar").style.width = `${pct}%`;

  const ptsViewTotal = document.getElementById("points-view-total");
  const ptsViewLevel = document.getElementById("points-view-level");
  const ptsViewGoal = document.getElementById("points-view-goal-label");
  const ptsViewBar = document.getElementById("points-view-bar");

  if (ptsViewTotal) ptsViewTotal.textContent = `${pts.toLocaleString()} pts`;
  if (ptsViewLevel) ptsViewLevel.textContent = lvl;
  if (ptsViewBar) ptsViewBar.style.width = `${pct}%`;

  if (ptsViewGoal) {
    if (nextReward) {
      const diff = Number(nextReward.cost || 0) - pts;
      ptsViewGoal.textContent = `Te faltan ${diff.toLocaleString()} pts para ${nextReward.title} (${Number(nextReward.cost || 0).toLocaleString()} pts)`;
    } else if (rewards.length) {
      ptsViewGoal.textContent = "¡Ya tienes puntos suficientes para cualquier regalo del catálogo!";
    } else {
      ptsViewGoal.textContent = "Acumula puntos registrando tus tickets.";
    }
  }

  renderCatalogGrid();
}

function bindEvents() {
  document.getElementById("btn-brand-home").addEventListener("click", () => {
    if (!currentUser) {
      showView("auth");
    } else if (isAdminUser(currentUser)) {
      showView("admin");
    } else {
      showView("dashboard");
    }
  });

  document.getElementById("nav-btn-login").addEventListener("click", () => jumpToAuthCard("login"));
  document.getElementById("nav-btn-register").addEventListener("click", () => jumpToAuthCard("register"));
  document.getElementById("tab-login").addEventListener("click", () => setAuthMode("login"));
  document.getElementById("tab-register").addEventListener("click", () => setAuthMode("register"));

  document.getElementById("btn-google-auth").addEventListener("click", handleGoogleAuth);

  document.getElementById("btn-open-recovery").addEventListener("click", () => toggleRecoveryPanel(true));
  document.getElementById("btn-back-to-login").addEventListener("click", () => toggleRecoveryPanel(false));

  document.getElementById("auth-form").addEventListener("submit", handleAuthFormSubmit);
  document.getElementById("recovery-form").addEventListener("submit", handleRecoverySubmit);

  document.getElementById("nav-btn-dashboard").addEventListener("click", () => showView("dashboard"));
  document.getElementById("nav-btn-points").addEventListener("click", () => showView("points"));
  document.getElementById("nav-btn-catalog").addEventListener("click", () => showView("catalog"));
  document.getElementById("nav-btn-orders").addEventListener("click", () => showView("orders"));
  document.getElementById("nav-btn-logout-user").addEventListener("click", handleLogout);

  document.getElementById("btn-go-points-from-dash")?.addEventListener("click", () => showView("points"));
  document.getElementById("btn-points-go-catalog")?.addEventListener("click", () => showView("catalog"));

  document.getElementById("btn-apply-date-filter")?.addEventListener("click", renderPointsViewTickets);
  document.getElementById("btn-clear-date-filter")?.addEventListener("click", () => {
    document.getElementById("filter-date-from").value = "";
    document.getElementById("filter-date-to").value = "";
    renderPointsViewTickets();
  });

  document.getElementById("nav-btn-admin-home").addEventListener("click", () => showView("admin"));
  document.getElementById("nav-btn-admin-preview-user").addEventListener("click", async () => {
    showView("dashboard");
    await Promise.all([loadMovements(), loadTickets()]);
  });
  document.getElementById("nav-btn-logout-admin").addEventListener("click", handleLogout);

  document.getElementById("btn-go-catalog").addEventListener("click", () => showView("catalog"));

  document.querySelectorAll(".admin-tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".admin-tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const tab = btn.getAttribute("data-admin-tab");
      document.getElementById("admin-tickets-panel").classList.toggle("hidden", tab !== "tickets");
      document.getElementById("admin-products-panel").classList.toggle("hidden", tab !== "products");
      document.getElementById("admin-rewards-panel").classList.toggle("hidden", tab !== "rewards");
      document.getElementById("admin-redeems-panel").classList.toggle("hidden", tab !== "redeems");
      document.getElementById("admin-users-panel").classList.toggle("hidden", tab !== "users");
    });
  });

  document.querySelectorAll(".js-admin-tk-filter").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".js-admin-tk-filter").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      adminTicketStatusFilter = btn.getAttribute("data-status") || "all";
      renderAdminDashboard();
    });
  });

  document.querySelectorAll(".js-admin-rd-filter").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".js-admin-rd-filter").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      adminRedeemStatusFilter = btn.getAttribute("data-status") || "all";
      renderAdminDashboard();
    });
  });

  document.getElementById("admin-ticket-search")?.addEventListener("input", renderAdminDashboard);
  document.getElementById("admin-redeem-search")?.addEventListener("input", renderAdminDashboard);

  document.getElementById("btn-export-tickets-csv")?.addEventListener("click", () => {
    const tks = window.__adminTickets || readAllLocalTickets();
    exportRowsToCSV(
      "nutella_tickets.csv",
      ["Fecha", "Folio", "Usuario", "Correo", "PDV", "Producto", "Cantidad", "Importe MXN", "Puntos", "Estatus", "Comentario Admin"],
      tks.map((t) => [
        t.purchaseDate || formatDateShort(t.ts),
        t.folio || "",
        t.userName || "",
        t.email || "",
        t.pdv || "",
        t.product || "",
        t.quantity || 0,
        t.totalAmount || 0,
        t.pointsEarned || 0,
        t.verified ? "Autorizado" : (t.status === "rejected" ? "No autorizado" : "Pendiente"),
        t.adminComment || ""
      ])
    );
  });

  document.getElementById("btn-export-redeems-csv")?.addEventListener("click", () => {
    const rds = window.__adminRedeems || readAllLocalRedeems();
    exportRowsToCSV(
      "nutella_canjes.csv",
      ["Fecha", "Usuario", "Correo", "Premio", "Puntos descontados", "Dirección", "CP", "Teléfono", "Notas", "Estatus"],
      rds.map((r) => [
        formatDateShort(r.ts),
        r.userName || "",
        r.email || "",
        r.rewardName || "",
        r.pointsSpent || 0,
        r.shippingAddress || "",
        r.postalCode || "",
        r.deliveryPhone || r.whatsapp || "",
        r.notes || "",
        r.verified ? "Verificado / En envío" : "Solicitado"
      ])
    );
  });

  document.getElementById("btn-export-users-csv")?.addEventListener("click", () => {
    const us = window.__adminUsers || Object.values(readLocalUsers());
    exportRowsToCSV(
      "nutella_usuarios.csv",
      ["Nombre", "Correo", "WhatsApp", "Rol", "Puntos", "Nivel", "Dirección"],
      us.map((u) => [
        u.name || "",
        u.email || "",
        u.whatsapp || "",
        u.profile || DEFAULT_PROFILE,
        u.points || 0,
        u.level || calculateLevel(Number(u.points || 0)),
        u.address || ""
      ])
    );
  });

  document.getElementById("btn-admin-refresh").addEventListener("click", loadAdminData);
  document.getElementById("admin-add-product-form")?.addEventListener("submit", handleAddProductSubmit);
  document.getElementById("admin-add-reward-form")?.addEventListener("submit", handleAddRewardSubmit);

  document.getElementById("btn-open-tickets-modal").addEventListener("click", openTicketsModal);
  document.getElementById("btn-close-tickets-modal").addEventListener("click", closeTicketsModal);
  document.getElementById("btn-close-tickets-footer").addEventListener("click", closeTicketsModal);
  document.getElementById("tickets-modal").addEventListener("click", (e) => {
    if (e.target.id === "tickets-modal") closeTicketsModal();
  });

  document.getElementById("btn-close-photo-modal").addEventListener("click", closePhotoModal);
  document.getElementById("btn-close-photo-footer").addEventListener("click", closePhotoModal);
  document.getElementById("photo-modal").addEventListener("click", (e) => {
    if (e.target.id === "photo-modal") closePhotoModal();
  });

  document.getElementById("btn-close-redeem-modal").addEventListener("click", closeRedeemModal);
  document.getElementById("btn-cancel-redeem").addEventListener("click", closeRedeemModal);
  document.getElementById("redeem-modal").addEventListener("click", (e) => {
    if (e.target.id === "redeem-modal") closeRedeemModal();
  });
  document.getElementById("redeem-shipping-form").addEventListener("submit", handleRedeemSubmit);

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!document.getElementById("redeem-modal").classList.contains("hidden")) {
        closeRedeemModal();
      } else if (!document.getElementById("photo-modal").classList.contains("hidden")) {
        closePhotoModal();
      } else if (!document.getElementById("tickets-modal").classList.contains("hidden")) {
        closeTicketsModal();
      }
    }
  });

  document.getElementById("ticket-dropzone").addEventListener("click", () => {
    document.getElementById("ticket-file").click();
  });
  document.getElementById("ticket-file").addEventListener("change", handleTicketFileChange);
  document.getElementById("btn-clear-ticket-img").addEventListener("click", clearTicketPhoto);
  document.getElementById("btn-add-product-row")?.addEventListener("click", addProductLineRow);
  document.querySelectorAll("#ticket-items-container select, #ticket-items-container input").forEach((el) => {
    el.addEventListener("input", updateTicketAutoTotals);
    el.addEventListener("change", updateTicketAutoTotals);
  });
  document.getElementById("ticket-form").addEventListener("submit", handleTicketSubmit);

  document.querySelectorAll(".filter-pill:not(.admin-tab-btn):not(.js-admin-tk-filter):not(.js-admin-rd-filter)").forEach((pill) => {
    pill.addEventListener("click", () => {
      document.querySelectorAll(".filter-pill:not(.admin-tab-btn):not(.js-admin-tk-filter):not(.js-admin-rd-filter)").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      movementFilter = pill.getAttribute("data-filter") || "all";
      renderFilteredMovements(window.__currentUserMovements || []);
    });
  });
}

async function restoreSessionIfAny() {
  try {
    const savedId = localStorage.getItem(SESSION_USER_KEY);
    if (!savedId) return false;
    const users = readLocalUsers();
    let userData = users[savedId];
    if (!userData && db) {
      const snap = await getDoc(doc(db, "participants", savedId));
      if (snap.exists()) userData = snap.data();
    }
    if (!userData) return false;
    await enterSessionWithData(userData, userData);
    return true;
  } catch (e) {
    console.warn("No se pudo restaurar sesión:", e);
    return false;
  }
}

async function initApp() {
  bindEvents();
  setTicketDateDefault();
  window.__catalogProducts = readLocalProducts();
  refreshTicketProductSelects();
  updateTicketAutoTotals();
  window.__catalogRewards = readLocalRewards();
  renderCatalogGrid();
  const restored = await restoreSessionIfAny();
  if (!restored) {
    setAuthMode("login");
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initApp);
} else {
  initApp();
}
