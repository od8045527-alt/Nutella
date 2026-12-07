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
  collection,
  addDoc,
  query,
  where,
  getDocs,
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
const SESSION_USER_KEY = "nutella_contigo_active_user_v1";

let authMode = "login";
let movementFilter = "all";
let currentUser = null;
let pendingRedeem = null;
let previewObjectUrl = null;
let compressedPhotoDataUrl = "";
let confettiTimer = null;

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
  return d.toLocaleDateString("es-MX", { day: "2-digit", month: "short" });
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

function readLocalMovements(userId) {
  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_MOVES_KEY) || "{}");
    return Array.isArray(all[userId]) ? all[userId] : [];
  } catch {
    return [];
  }
}

function saveLocalMovement(userId, movement) {
  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_MOVES_KEY) || "{}");
    const list = Array.isArray(all[userId]) ? all[userId] : [];
    list.unshift({
      ...movement,
      ts: movement.ts || Date.now()
    });
    all[userId] = list.slice(0, 40);
    localStorage.setItem(LOCAL_MOVES_KEY, JSON.stringify(all));
  } catch (e) {
    console.warn("No se pudo guardar movimiento local:", e);
  }
}

function readLocalTickets(userId) {
  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_TICKETS_KEY) || "{}");
    return Array.isArray(all[userId]) ? all[userId] : [];
  } catch {
    return [];
  }
}

function saveLocalTicket(userId, ticketObj) {
  try {
    const all = JSON.parse(localStorage.getItem(LOCAL_TICKETS_KEY) || "{}");
    const list = Array.isArray(all[userId]) ? all[userId] : [];
    list.unshift({
      ...ticketObj,
      ts: ticketObj.ts || Date.now()
    });
    all[userId] = list.slice(0, 50);
    localStorage.setItem(LOCAL_TICKETS_KEY, JSON.stringify(all));
  } catch (e) {
    console.warn("No se pudo guardar ticket local:", e);
  }
}

function compressImageFile(file, maxWidth = 1080, quality = 0.82) {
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
      ? "Registra tus datos y guarda tu número de WhatsApp."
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

  document.getElementById("divider-label").textContent = isRegister
    ? "o registra con correo y WhatsApp"
    : "o entra con correo y contraseña";
  document.getElementById("btn-submit-auth").textContent = isRegister ? "Crear Cuenta" : "Iniciar Sesión";
  document.getElementById("google-btn-label").textContent = isRegister ? "Registrar con Google" : "Iniciar con Google";

  toggleRecoveryPanel(false);
  showView("auth");
}

function showView(viewName) {
  if ((viewName === "dashboard" || viewName === "catalog") && !currentUser) {
    showView("auth");
    return;
  }

  document.getElementById("view-auth").classList.add("hidden");
  document.getElementById("view-dashboard").classList.add("hidden");
  document.getElementById("view-catalog").classList.add("hidden");

  document.getElementById(`view-${viewName}`).classList.remove("hidden");
  renderSessionUI();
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
    nameEl.textContent = `Archivo: ${fileName || "No disponible en este dispositivo"}`;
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

  document.getElementById("redeem-modal-title").textContent = "Confirmar Canje y Envío";
  document.getElementById("redeem-modal-reward-info").textContent =
    `${rewardName} (${cost.toLocaleString()} pts)`;
  document.getElementById("redeem-cost-label").textContent = `${cost.toLocaleString()} pts`;
  document.getElementById("redeem-after-label").textContent =
    `${(available - cost).toLocaleString()} pts`;

  document.getElementById("redeem-address").value = "";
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
    const folioText = tk.folio ? `Folio: ${tk.folio}` : `Ticket #${tickets.length - index}`;
    const dateText = tk.purchaseDate || formatDateShort(tk.ts);
    const hasPhoto = Boolean(tk.photoDataUrl);

    item.innerHTML = `
      <div class="ticket-item-main">
        <strong>${tk.product} &times; ${tk.quantity}</strong>
        <div class="ticket-item-meta">PDV: ${tk.pdv} &bull; ${folioText}</div>
        <div class="ticket-item-meta">${dateText ? `Fecha: ${dateText} &bull; ` : ""}Archivo: ${tk.ticketFileName || "Sin adjunto"}</div>
      </div>
      <div class="ticket-item-pts">
        <span>+${Number(tk.pointsEarned || 0).toLocaleString()} pts</span>
        ${hasPhoto ? '<button type="button" class="btn-view-photo js-open-ticket-photo">Ver foto</button>' : "<small>Sin foto</small>"}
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

    container.appendChild(item);
  });
}

async function enterSessionWithData(existingData, payload) {
  currentUser = { ...existingData, ...payload };
  saveLocalUser(currentUser);
  persistActiveSession(currentUser);
  setTicketDateDefault();
  showView("dashboard");
  await Promise.all([loadMovements(), loadTickets()]);
}

async function handleAuthFormSubmit(e) {
  e.preventDefault();
  e.stopPropagation();

  const name = document.getElementById("input-name").value.trim();
  const email = document.getElementById("input-email").value.trim().toLowerCase();
  const password = document.getElementById("input-password").value;
  const whatsapp = document.getElementById("input-whatsapp").value.trim();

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
        password,
        profile: DEFAULT_PROFILE,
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
      password: existingData.password || password,
      profile: DEFAULT_PROFILE,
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
      profile: DEFAULT_PROFILE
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

    const sessionPayload = {
      id: userId,
      name: document.getElementById("input-name").value.trim() || existingData.name || fbUser.displayName || cleanEmail.split("@")[0],
      email: cleanEmail,
      whatsapp: existingData.whatsapp || inputWa || fbUser.phoneNumber || "",
      profile: DEFAULT_PROFILE,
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
  const pdv = document.getElementById("ticket-pdv").value.trim();
  const select = document.getElementById("ticket-product");
  const ptsPerUnit = parseInt(select.value, 10);
  const productLabel = select.options[select.selectedIndex].text.split(" (")[0];
  const qty = parseInt(document.getElementById("ticket-qty").value, 10) || 0;
  const folio = document.getElementById("ticket-folio").value.trim();
  const ticketDate = document.getElementById("ticket-date").value;
  const fileInput = document.getElementById("ticket-file");
  const rawFile = fileInput.files?.[0];
  const fileName = rawFile ? rawFile.name : "sin foto";

  if (!pdv) {
    showToast("Ingresa el punto de venta (PDV).");
    return;
  }
  if (qty < 1 || qty > 50) {
    showToast("La cantidad debe ser entre 1 y 50.");
    return;
  }

  btn.disabled = true;

  try {
    let photoDataUrl = compressedPhotoDataUrl;
    if (!photoDataUrl && rawFile && rawFile.type.startsWith("image/")) {
      photoDataUrl = await compressImageFile(rawFile);
    }

    const earned = ptsPerUnit * qty;
    const newPoints = Number(currentUser.points || 0) + earned;
    const newLevel = calculateLevel(newPoints);
    const nowTs = Date.now();
    const extraParts = [
      `PDV: ${pdv}`,
      folio ? `Folio: ${folio}` : "",
      ticketDate ? `Fecha: ${ticketDate}` : formatDateShort(nowTs),
      fileName !== "sin foto" ? fileName : ""
    ].filter(Boolean);

    const ticketRecord = {
      userId: currentUser.id,
      email: currentUser.email,
      whatsapp: currentUser.whatsapp || "",
      profile: DEFAULT_PROFILE,
      pdv,
      product: productLabel,
      quantity: qty,
      folio,
      purchaseDate: ticketDate || "",
      pointsEarned: earned,
      ticketFileName: fileName,
      photoDataUrl,
      ts: nowTs
    };

    const movementRecord = {
      userId: currentUser.id,
      type: "earned",
      title: `${productLabel} (x${qty})`,
      subtitle: extraParts.join(" • "),
      pointsDelta: earned,
      ticketFileName: fileName !== "sin foto" ? fileName : "",
      photoDataUrl,
      ts: nowTs
    };

    saveLocalTicket(currentUser.id, ticketRecord);
    saveLocalMovement(currentUser.id, movementRecord);
    currentUser.points = newPoints;
    currentUser.level = newLevel;
    saveLocalUser(currentUser);

    if (db) {
      try {
        const { photoDataUrl: _dropTicketPhoto, ...cloudTicket } = ticketRecord;
        const { photoDataUrl: _dropMovePhoto, ...cloudMove } = movementRecord;

        await addDoc(collection(db, "tickets"), {
          ...cloudTicket,
          createdAt: serverTimestamp()
        });

        await addDoc(collection(db, "movements"), {
          ...cloudMove,
          createdAt: serverTimestamp()
        });

        await updateDoc(doc(db, "participants", currentUser.id), {
          points: newPoints,
          level: newLevel,
          updatedAt: serverTimestamp()
        });
      } catch (cloudErr) {
        console.warn("Ticket guardado localmente, pendiente en nube:", cloudErr?.code || cloudErr);
      }
    }

    document.getElementById("ticket-pdv").value = "";
    document.getElementById("ticket-qty").value = "1";
    document.getElementById("ticket-folio").value = "";
    clearTicketPhoto();
    setTicketDateDefault();

    renderSessionUI();
    await Promise.all([loadMovements(), loadTickets()]);
    showToast(`Ticket guardado: +${earned.toLocaleString()} pts.`);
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
    showToast("Ingresa la dirección completa de envío.");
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
    const shippingSummary = `${address}, CP ${zip} • Tel: ${phone}${notes ? ` • Nota: ${notes}` : ""}`;

    const movementRecord = {
      userId: currentUser.id,
      type: "spent",
      title: `Canje: ${rewardName}`,
      subtitle: `Envío: ${shippingSummary}`,
      pointsDelta: -cost,
      ts: nowTs
    };

    const redemptionRecord = {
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
      notificationStatus: "Aviso registrado",
      ts: nowTs
    };

    saveLocalMovement(currentUser.id, movementRecord);
    currentUser.points = newPoints;
    currentUser.level = newLevel;
    saveLocalUser(currentUser);

    if (db) {
      try {
        await addDoc(collection(db, "redemptions"), {
          ...redemptionRecord,
          createdAt: serverTimestamp()
        });

        await addDoc(collection(db, "movements"), {
          ...movementRecord,
          createdAt: serverTimestamp()
        });

        await updateDoc(doc(db, "participants", currentUser.id), {
          points: newPoints,
          level: newLevel,
          updatedAt: serverTimestamp()
        });
      } catch (cloudErr) {
        console.warn("Canje guardado localmente:", cloudErr?.code || cloudErr);
      }
    }

    renderSessionUI();
    await loadMovements();

    const firstName = (currentUser.name || currentUser.email || "Usuario").split(" ")[0];
    const alertBox = document.getElementById("redeem-alert-box");
    const congratsTitle = document.getElementById("redeem-congrats-title");
    const alertText = document.getElementById("redeem-alert-text");
    const waLink = document.getElementById("redeem-wa-link");

    congratsTitle.textContent = `¡Felicidades, ${firstName}! Canje completado`;
    alertText.textContent =
      `Tu premio "${rewardName}" quedó registrado con aviso de envío a: ${address}, CP ${zip} (Tel: ${phone}).`;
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
    showToast(`¡Felicidades! Canje confirmado: ${rewardName}.`);
  } catch (err) {
    console.error(err);
    showToast("Error al procesar el canje.");
    confirmBtn.disabled = false;
  }
}

function renderFilteredMovements(rows) {
  const list = document.getElementById("history-list");
  if (!list) return;

  const filtered = rows.filter((item) => {
    const delta = Number(item.pointsDelta || 0);
    if (movementFilter === "earned") return delta >= 0;
    if (movementFilter === "spent") return delta < 0;
    return true;
  });

  if (!filtered.length) {
    list.innerHTML = '<li class="empty-item">Sin movimientos en este filtro.</li>';
    return;
  }

  list.innerHTML = "";
  filtered.slice(0, 10).forEach((item) => {
    const li = document.createElement("li");
    const delta = Number(item.pointsDelta || 0);
    const positive = delta >= 0;
    const hasPhoto = Boolean(item.photoDataUrl);

    li.innerHTML = `
      <div>
        <strong>${item.title}</strong>
        <small>${item.subtitle || ""}</small>
      </div>
      <div class="history-right">
        <span class="${positive ? "pts-plus" : "pts-minus"}">
          ${positive ? "+" : ""}${delta.toLocaleString()} pts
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
          ...data,
          photoDataUrl: data.photoDataUrl || matchedLocal?.photoDataUrl || "",
          ts
        });
      });

      if (cloudRows.length > rows.length) {
        rows = cloudRows;
      }
    } catch (err) {
      console.warn("Usando tickets locales:", err?.code || err);
    }
  }

  rows.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  window.__currentUserTickets = rows;

  const badgeEl = document.getElementById("btn-tickets-badge");
  if (badgeEl) badgeEl.textContent = String(rows.length);

  renderTicketsModalList(rows);
}

async function loadMovements() {
  if (!currentUser) return;
  const list = document.getElementById("history-list");
  list.innerHTML = '<li class="empty-item">Cargando...</li>';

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
          ...data,
          photoDataUrl: data.photoDataUrl || matchedLocal?.photoDataUrl || "",
          ticketFileName: data.ticketFileName || matchedLocal?.ticketFileName || "",
          ts
        });
      });

      if (cloudRows.length > rows.length) {
        rows = cloudRows;
      }
    } catch (err) {
      console.warn("Usando movimientos locales:", err?.code || err);
    }
  }

  rows.sort((a, b) => (b.ts || 0) - (a.ts || 0));
  window.__currentUserMovements = rows;

  const earnedCount = rows.filter((r) => Number(r.pointsDelta || 0) >= 0).length;
  const spentCount = rows.filter((r) => Number(r.pointsDelta || 0) < 0).length;
  const ticketsEl = document.getElementById("dash-tickets-count");
  const redeemsEl = document.getElementById("dash-redeems-count");
  if (ticketsEl) ticketsEl.textContent = String(earnedCount);
  if (redeemsEl) redeemsEl.textContent = String(spentCount);

  renderFilteredMovements(rows);
}

function updateCatalogCards(pts) {
  document.querySelectorAll(".reward-card").forEach((card) => {
    const cost = parseInt(card.getAttribute("data-cost") || "0", 10);
    const btn = card.querySelector(".btn-redeem");
    const note = card.querySelector(".reward-status-note");
    const canAfford = pts >= cost;

    if (btn) {
      btn.disabled = false;
      btn.classList.toggle("btn-outline", !canAfford);
      btn.classList.toggle("btn-primary", canAfford);
      btn.textContent = canAfford ? "Canjear" : "Ver / Canjear";
    }
    if (note) {
      if (canAfford) {
        note.textContent = "Disponible para canjear ahora";
        note.classList.add("can-redeem");
      } else {
        note.textContent = `Te faltan ${(cost - pts).toLocaleString()} pts`;
        note.classList.remove("can-redeem");
      }
    }
  });
}

function renderSessionUI() {
  const logged = Boolean(currentUser);
  document.getElementById("nav-auth").classList.toggle("hidden", logged);
  document.getElementById("nav-session").classList.toggle("hidden", !logged);

  if (!logged) return;

  const firstName = (currentUser.name || "Usuario").split(" ")[0];
  const pts = Number(currentUser.points || 0);
  const lvl = calculateLevel(pts);
  const nextGoal = pts < 4000 ? 4000 : pts < 10000 ? 10000 : 15000;
  const pct = Math.min(100, Math.round((pts / nextGoal) * 100));

  document.getElementById("dash-status-tag").textContent = "Plan Activo • Nutella Contigo";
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

  updateCatalogCards(pts);
}

function bindEvents() {
  document.getElementById("btn-brand-home").addEventListener("click", () => {
    showView(currentUser ? "dashboard" : "auth");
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
  document.getElementById("nav-btn-catalog").addEventListener("click", () => showView("catalog"));
  document.getElementById("btn-go-catalog").addEventListener("click", () => showView("catalog"));
  document.getElementById("nav-btn-logout").addEventListener("click", handleLogout);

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
  document.getElementById("ticket-form").addEventListener("submit", handleTicketSubmit);

  document.querySelectorAll(".filter-pill").forEach((pill) => {
    pill.addEventListener("click", () => {
      document.querySelectorAll(".filter-pill").forEach((p) => p.classList.remove("active"));
      pill.classList.add("active");
      movementFilter = pill.getAttribute("data-filter") || "all";
      renderFilteredMovements(window.__currentUserMovements || []);
    });
  });

  document.querySelectorAll(".btn-redeem").forEach((btn) => {
    btn.addEventListener("click", () => {
      const reward = btn.getAttribute("data-reward");
      const cost = parseInt(btn.getAttribute("data-cost"), 10);
      openRedeemModal(reward, cost);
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
