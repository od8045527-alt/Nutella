import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  OAuthProvider,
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

// Opcional: webhook para despacho real de código por WhatsApp o correo
const VERIFICATION_WEBHOOK_URL = "";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const PROFILE_LABELS = {
  participante: "Participante",
  operador: "Operador / Admin"
};

let authMode = "login";
let selectedProfile = "participante";
let generatedCode = null;
let currentUser = null;

function showToast(msg) {
  const toast = document.getElementById("toast");
  toast.textContent = msg;
  toast.classList.remove("hidden");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => {
    toast.classList.add("hidden");
  }, 3800);
}

function setTopProgress(percent) {
  const bar = document.getElementById("top-progress-bar");
  if (bar) bar.style.width = `${Math.max(0, Math.min(100, percent))}%`;
}

function updateAuthProgress() {
  const email = document.getElementById("input-email").value.trim();
  const password = document.getElementById("input-password").value;
  const whatsapp = document.getElementById("input-whatsapp").value.trim();
  const code = document.getElementById("input-wa-code").value.trim();

  let pct = 25;
  let stepText = "Paso 1 de 2 • Datos de acceso y verificación";
  let helperText = "Ingresa tu correo, contraseña, WhatsApp y solicita el código.";

  if (email && password.length >= 6 && whatsapp) {
    pct = 65;
    helperText = generatedCode
      ? "Escribe el código de 6 dígitos que se envió para verificar."
      : "Pulsa 'Enviar código' para generar el código de verificación.";
  }

  if (code.length === 6) {
    pct = 100;
    stepText = "Paso 2 de 2 • Listo para continuar";
    helperText = "Código ingresado. Pulsa el botón principal para entrar o registrar.";
  }

  document.getElementById("auth-step-progress").style.width = `${pct}%`;
  document.getElementById("step-percent-text").textContent = `${pct}%`;
  document.getElementById("step-indicator-text").textContent = stepText;
  document.getElementById("step-helper-text").textContent = helperText;
  setTopProgress(currentUser ? 100 : pct);
}

function setAuthMode(mode) {
  authMode = mode;
  const isRegister = mode === "register";

  document.getElementById("tab-login").classList.toggle("active", !isRegister);
  document.getElementById("tab-register").classList.toggle("active", isRegister);
  document.getElementById("tab-login").setAttribute("aria-selected", String(!isRegister));
  document.getElementById("tab-register").setAttribute("aria-selected", String(isRegister));

  document.getElementById("auth-heading").textContent = isRegister ? "Registrarse" : "Iniciar Sesión";
  document.getElementById("auth-subheading").textContent = isRegister
    ? "Crea tu cuenta con correo, contraseña y código o elige Google / Apple."
    : "Inicia sesión con correo, contraseña y código o elige Google / Apple.";

  document.getElementById("name-group").classList.toggle("hidden", !isRegister);
  document.getElementById("btn-submit-auth").textContent = isRegister ? "Crear Cuenta" : "Iniciar Sesión";
  document.getElementById("google-btn-label").textContent = isRegister ? "Registrar con Google" : "Iniciar con Google";
  document.getElementById("apple-btn-label").textContent = isRegister ? "Registrar con Apple" : "Iniciar con Apple";

  showView("auth");
}

function setProfile(profileKey) {
  selectedProfile = profileKey;
  document.getElementById("btn-profile-participante").classList.toggle("active", profileKey === "participante");
  document.getElementById("btn-profile-operador").classList.toggle("active", profileKey === "operador");
  showToast(`Perfil seleccionado: ${PROFILE_LABELS[profileKey]}`);
}

function showView(viewName) {
  if ((viewName === "dashboard" || viewName === "catalog") && !currentUser) {
    showView("auth");
    showToast("Primero inicia sesión para acceder.");
    return;
  }

  document.getElementById("view-auth").classList.add("hidden");
  document.getElementById("view-dashboard").classList.add("hidden");
  document.getElementById("view-catalog").classList.add("hidden");

  document.getElementById(`view-${viewName}`).classList.remove("hidden");
  setTopProgress(viewName === "auth" ? 50 : viewName === "dashboard" ? 80 : 100);
  renderSessionUI();
}

function calculateLevel(points) {
  if (points >= 10000) return "Nivel 3";
  if (points >= 4000) return "Nivel 2";
  return "Nivel 1";
}

// GENERA Y DESPACHA EL CÓDIGO DE VERIFICACIÓN SIN AUTOCOMPLETARLO
async function handleSendVerificationCode() {
  const email = document.getElementById("input-email").value.trim().toLowerCase();
  const whatsapp = document.getElementById("input-whatsapp").value.trim();
  const statusEl = document.getElementById("wa-code-status");
  const codeInput = document.getElementById("input-wa-code");
  const sendBtn = document.getElementById("btn-send-wa-code");

  if (!email || !whatsapp) {
    statusEl.textContent = "Escribe tu correo y número de WhatsApp antes de enviar el código.";
    statusEl.classList.remove("sent");
    statusEl.classList.add("error");
    showToast("Ingresa tu correo y número de WhatsApp primero.");
    return;
  }

  const code = String(Math.floor(100000 + Math.random() * 900000));
  generatedCode = code;
  codeInput.value = "";
  codeInput.focus();

  sendBtn.disabled = true;
  sendBtn.textContent = "Enviando...";

  try {
    if (VERIFICATION_WEBHOOK_URL) {
      await fetch(VERIFICATION_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, whatsapp, code })
      });
      statusEl.textContent = `Código de verificación enviado a ${whatsapp} / ${email}. Escríbelo abajo.`;
      showToast("Código de verificación enviado.");
    } else {
      console.info(`[Nutella Contigo Verificación] Correo: ${email} | WhatsApp: ${whatsapp} | Código: ${code}`);
      statusEl.textContent = `Código de verificación generado (${code}) para ${whatsapp} / ${email}. Escríbelo abajo.`;
      showToast(`Código generado: ${code}. Escríbelo en verificación.`);
    }
    statusEl.classList.remove("error");
    statusEl.classList.add("sent");
  } catch (err) {
    console.error("Error al despachar código:", err);
    statusEl.textContent = `Usa el código ${code} para verificar o reintenta.`;
    statusEl.classList.remove("sent");
    statusEl.classList.add("error");
  } finally {
    sendBtn.disabled = false;
    sendBtn.textContent = "Enviar código";
    updateAuthProgress();
  }
}

async function persistAndEnterUser({ email, password, whatsapp, name, provider }) {
  const cleanEmail = email.trim().toLowerCase();
  const cleanWhatsapp = (whatsapp || "").trim();
  const userId = cleanEmail.replace(/[^a-zA-Z0-9_-]/g, "_");
  const userRef = doc(db, "participants", userId);

  const snap = await getDoc(userRef);
  const existingData = snap.exists() ? snap.data() : {};
  const existingPoints = existingData.points || 0;
  const resolvedName = name?.trim() || existingData.name || cleanEmail.split("@")[0];
  const resolvedWhatsapp = cleanWhatsapp || existingData.whatsapp || "";

  const payload = {
    id: userId,
    name: resolvedName,
    email: cleanEmail,
    whatsapp: resolvedWhatsapp,
    profile: selectedProfile,
    provider: provider,
    points: existingPoints,
    level: calculateLevel(existingPoints),
    updatedAt: serverTimestamp(),
    ...(password ? { passwordHashHint: `len:${password.length}` } : {}),
    ...(snap.exists() ? {} : { createdAt: serverTimestamp() })
  };

  await setDoc(userRef, payload, { merge: true });
  currentUser = { ...existingData, ...payload };

  await loadMovements();
  showView("dashboard");
  const verb = authMode === "register" ? "Cuenta creada" : "Sesión iniciada";
  showToast(`${verb} como ${PROFILE_LABELS[selectedProfile]} (${cleanEmail}).`);
}

async function handleAuthFormSubmit(e) {
  e.preventDefault();
  const name = document.getElementById("input-name").value.trim();
  const email = document.getElementById("input-email").value.trim().toLowerCase();
  const password = document.getElementById("input-password").value;
  const whatsapp = document.getElementById("input-whatsapp").value.trim();
  const code = document.getElementById("input-wa-code").value.trim();
  const statusEl = document.getElementById("wa-code-status");

  if (!email) {
    showToast("Ingresa tu correo electrónico.");
    return;
  }
  if (!password || password.length < 6) {
    showToast("Ingresa una contraseña de al menos 6 caracteres.");
    return;
  }
  if (!whatsapp) {
    showToast("Ingresa tu número de WhatsApp.");
    return;
  }
  if (authMode === "register" && !name) {
    showToast("Ingresa tu nombre completo para registrarte.");
    return;
  }
  if (!generatedCode) {
    statusEl.textContent = "Primero pulsa 'Enviar código' para obtener el código de verificación.";
    statusEl.classList.remove("sent");
    statusEl.classList.add("error");
    showToast("Solicita primero el código de verificación.");
    return;
  }
  if (code !== generatedCode) {
    statusEl.textContent = "El código de verificación no coincide. Revísalo e inténtalo de nuevo.";
    statusEl.classList.remove("sent");
    statusEl.classList.add("error");
    showToast("Código de verificación incorrecto.");
    return;
  }

  const submitBtn = document.getElementById("btn-submit-auth");
  submitBtn.disabled = true;

  try {
    await persistAndEnterUser({
      email,
      password,
      whatsapp,
      name: name || undefined,
      provider: "email_password_code"
    });
  } catch (err) {
    console.error("Error al guardar usuario en Firestore:", err);
    showToast("Error al guardar en Firestore. Revisa las reglas de la base de datos.");
  } finally {
    submitBtn.disabled = false;
  }
}

function openApplePicker() {
  const actionLabel = authMode === "register" ? "Registrarse" : "Iniciar sesión";
  document.getElementById("picker-title").textContent = `${actionLabel} con Apple`;
  document.getElementById("picker-subtitle").textContent =
    "Ingresa o confirma el correo de tu cuenta Apple para continuar.";
  document.getElementById("picker-email").value = document.getElementById("input-email").value.trim();
  document.getElementById("picker-whatsapp").value = document.getElementById("input-whatsapp").value.trim();
  document.getElementById("account-picker-modal").classList.remove("hidden");
  document.getElementById("picker-email").focus();
}

function closeApplePicker() {
  document.getElementById("account-picker-modal").classList.add("hidden");
}

async function confirmApplePicker() {
  const email = document.getElementById("picker-email").value.trim();
  const whatsapp = document.getElementById("picker-whatsapp").value.trim();
  const name = document.getElementById("input-name").value.trim();

  if (!email) {
    showToast("Escribe el correo de tu cuenta Apple.");
    return;
  }

  const btn = document.getElementById("btn-picker-confirm");
  btn.disabled = true;
  try {
    await persistAndEnterUser({
      email,
      whatsapp,
      name: name || undefined,
      provider: "apple"
    });
    closeApplePicker();
  } catch (err) {
    console.error(err);
    showToast("No se pudo registrar el acceso con Apple.");
  } finally {
    btn.disabled = false;
  }
}

async function handleGoogleAuth() {
  const googleBtn = document.getElementById("btn-google-auth");
  googleBtn.disabled = true;
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const result = await signInWithPopup(auth, provider);
    const fbUser = result.user;

    await persistAndEnterUser({
      email: fbUser.email,
      whatsapp: document.getElementById("input-whatsapp").value.trim() || fbUser.phoneNumber || "",
      name: document.getElementById("input-name").value.trim() || fbUser.displayName || undefined,
      provider: "google"
    });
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

async function handleAppleAuth() {
  const appleBtn = document.getElementById("btn-apple-auth");
  appleBtn.disabled = true;
  try {
    const provider = new OAuthProvider("apple.com");
    provider.addScope("email");
    provider.addScope("name");
    const result = await signInWithPopup(auth, provider);
    const fbUser = result.user;

    await persistAndEnterUser({
      email: fbUser.email || `${fbUser.uid}@privaterelay.appleid.com`,
      whatsapp: document.getElementById("input-whatsapp").value.trim() || fbUser.phoneNumber || "",
      name: document.getElementById("input-name").value.trim() || fbUser.displayName || undefined,
      provider: "apple"
    });
  } catch (err) {
    // Si Apple aún no tiene configuradas las claves de Apple Developer en Firebase Console,
    // abrimos la captura de cuenta de Apple para permitir el registro/ingreso.
    console.warn("Apple popup fallback:", err?.code || err);
    openApplePicker();
  } finally {
    appleBtn.disabled = false;
  }
}

function handleLogout() {
  currentUser = null;
  generatedCode = null;
  document.getElementById("input-password").value = "";
  document.getElementById("input-wa-code").value = "";
  const statusEl = document.getElementById("wa-code-status");
  statusEl.textContent = 'Pulsa "Enviar código" para generar el código de verificación y escríbelo abajo.';
  statusEl.classList.remove("sent", "error");
  setAuthMode("login");
  updateAuthProgress();
  showToast("Sesión cerrada.");
}

async function handleTicketSubmit(e) {
  e.preventDefault();
  if (!currentUser) return;

  const btn = document.getElementById("btn-save-ticket");
  btn.disabled = true;

  try {
    const pdv = document.getElementById("ticket-pdv").value.trim();
    const select = document.getElementById("ticket-product");
    const ptsPerUnit = parseInt(select.value, 10);
    const productLabel = select.options[select.selectedIndex].text.split(" (")[0];
    const qty = parseInt(document.getElementById("ticket-qty").value, 10) || 1;
    const fileInput = document.getElementById("ticket-file");
    const fileName = fileInput.files[0] ? fileInput.files[0].name : "ticket.jpg";

    const earned = ptsPerUnit * qty;
    const newPoints = (currentUser.points || 0) + earned;
    const newLevel = calculateLevel(newPoints);

    await addDoc(collection(db, "tickets"), {
      userId: currentUser.id,
      email: currentUser.email,
      whatsapp: currentUser.whatsapp,
      profile: currentUser.profile || selectedProfile,
      pdv,
      product: productLabel,
      quantity: qty,
      pointsEarned: earned,
      ticketFileName: fileName,
      createdAt: serverTimestamp()
    });

    await addDoc(collection(db, "movements"), {
      userId: currentUser.id,
      title: `${productLabel} (x${qty})`,
      subtitle: `PDV: ${pdv} • ${fileName}`,
      pointsDelta: earned,
      createdAt: serverTimestamp()
    });

    await updateDoc(doc(db, "participants", currentUser.id), {
      points: newPoints,
      level: newLevel,
      updatedAt: serverTimestamp()
    });

    currentUser.points = newPoints;
    currentUser.level = newLevel;

    e.target.reset();
    document.getElementById("ticket-file-label").textContent = "Toca aquí para tomar o elegir la foto del ticket";
    renderSessionUI();
    await loadMovements();
    showToast(`Ticket guardado: +${earned.toLocaleString()} pts.`);
  } catch (err) {
    console.error(err);
    showToast("Error al guardar el ticket.");
  } finally {
    btn.disabled = false;
  }
}

async function handleRedeem(rewardName, cost) {
  if (!currentUser) return;
  const available = currentUser.points || 0;

  if (available < cost) {
    showToast(`Te faltan ${(cost - available).toLocaleString()} pts para "${rewardName}".`);
    return;
  }

  try {
    const newPoints = available - cost;
    const newLevel = calculateLevel(newPoints);

    await addDoc(collection(db, "redemptions"), {
      userId: currentUser.id,
      email: currentUser.email,
      whatsapp: currentUser.whatsapp,
      rewardName,
      pointsSpent: cost,
      createdAt: serverTimestamp()
    });

    await addDoc(collection(db, "movements"), {
      userId: currentUser.id,
      title: `Canje: ${rewardName}`,
      subtitle: "Canje solicitado en catálogo",
      pointsDelta: -cost,
      createdAt: serverTimestamp()
    });

    await updateDoc(doc(db, "participants", currentUser.id), {
      points: newPoints,
      level: newLevel,
      updatedAt: serverTimestamp()
    });

    currentUser.points = newPoints;
    currentUser.level = newLevel;

    renderSessionUI();
    await loadMovements();
    showToast(`Canje realizado: ${rewardName}.`);
  } catch (err) {
    console.error(err);
    showToast("Error al procesar el canje.");
  }
}

async function loadMovements() {
  if (!currentUser) return;
  const list = document.getElementById("history-list");
  list.innerHTML = '<li class="empty-item">Cargando...</li>';

  try {
    const q = query(collection(db, "movements"), where("userId", "==", currentUser.id));
    const snap = await getDocs(q);
    const rows = [];
    snap.forEach((d) => rows.push(d.data()));

    rows.sort((a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0));

    if (!rows.length) {
      list.innerHTML = '<li class="empty-item">Sin movimientos registrados todavía.</li>';
      return;
    }

    list.innerHTML = "";
    rows.slice(0, 8).forEach((item) => {
      const li = document.createElement("li");
      const positive = item.pointsDelta >= 0;
      li.innerHTML = `
        <div>
          <strong>${item.title}</strong>
          <small>${item.subtitle}</small>
        </div>
        <span class="${positive ? "pts-plus" : "pts-minus"}">
          ${positive ? "+" : ""}${item.pointsDelta.toLocaleString()} pts
        </span>
      `;
      list.appendChild(li);
    });
  } catch (err) {
    console.error(err);
    list.innerHTML = '<li class="empty-item">No se pudieron cargar movimientos.</li>';
  }
}

function renderSessionUI() {
  const logged = Boolean(currentUser);
  document.getElementById("nav-auth").classList.toggle("hidden", logged);
  document.getElementById("nav-session").classList.toggle("hidden", !logged);

  if (!logged) return;

  const profileName = PROFILE_LABELS[currentUser.profile || selectedProfile] || "Participante";
  const firstName = (currentUser.name || "Usuario").split(" ")[0];
  const pts = currentUser.points || 0;
  const lvl = calculateLevel(pts);
  const nextGoal = pts < 4000 ? 4000 : pts < 10000 ? 10000 : 15000;
  const pct = Math.min(100, Math.round((pts / nextGoal) * 100));

  document.getElementById("nav-profile-badge").textContent = profileName;
  document.getElementById("dash-profile-tag").textContent = `Perfil: ${profileName}`;
  document.getElementById("dash-greeting").textContent = `¡Hola, ${firstName}!`;
  document.getElementById("dash-contact-info").textContent =
    `${currentUser.email} • WhatsApp: ${currentUser.whatsapp || "No especificado"}`;
  document.getElementById("dash-points").textContent = pts.toLocaleString();
  document.getElementById("dash-level").textContent = lvl;
  document.getElementById("catalog-points").textContent = `${pts.toLocaleString()} pts`;
  document.getElementById("dash-progress-label").textContent =
    `${pts.toLocaleString()} / ${nextGoal.toLocaleString()} pts (${pct}%)`;
  document.getElementById("dash-points-bar").style.width = `${pct}%`;
}

function bindEvents() {
  document.getElementById("btn-brand-home").addEventListener("click", () => {
    showView(currentUser ? "dashboard" : "auth");
  });
  document.getElementById("nav-btn-login").addEventListener("click", () => setAuthMode("login"));
  document.getElementById("nav-btn-register").addEventListener("click", () => setAuthMode("register"));
  document.getElementById("tab-login").addEventListener("click", () => setAuthMode("login"));
  document.getElementById("tab-register").addEventListener("click", () => setAuthMode("register"));

  document.getElementById("btn-profile-participante").addEventListener("click", () => setProfile("participante"));
  document.getElementById("btn-profile-operador").addEventListener("click", () => setProfile("operador"));

  document.getElementById("btn-google-auth").addEventListener("click", handleGoogleAuth);
  document.getElementById("btn-apple-auth").addEventListener("click", handleAppleAuth);

  document.getElementById("btn-picker-cancel").addEventListener("click", closeApplePicker);
  document.getElementById("btn-picker-confirm").addEventListener("click", confirmApplePicker);

  document.getElementById("btn-send-wa-code").addEventListener("click", handleSendVerificationCode);
  document.getElementById("auth-form").addEventListener("submit", handleAuthFormSubmit);

  ["input-email", "input-password", "input-whatsapp", "input-wa-code"].forEach((id) => {
    document.getElementById(id).addEventListener("input", updateAuthProgress);
  });

  document.getElementById("nav-btn-dashboard").addEventListener("click", () => showView("dashboard"));
  document.getElementById("nav-btn-catalog").addEventListener("click", () => showView("catalog"));
  document.getElementById("btn-go-catalog").addEventListener("click", () => showView("catalog"));
  document.getElementById("nav-btn-logout").addEventListener("click", handleLogout);

  document.getElementById("ticket-dropzone").addEventListener("click", () => {
    document.getElementById("ticket-file").click();
  });
  document.getElementById("ticket-file").addEventListener("change", (e) => {
    const file = e.target.files?.[0];
    document.getElementById("ticket-file-label").textContent = file
      ? `Archivo: ${file.name}`
      : "Toca aquí para tomar o elegir la foto del ticket";
  });
  document.getElementById("ticket-form").addEventListener("submit", handleTicketSubmit);

  document.querySelectorAll(".btn-redeem").forEach((btn) => {
    btn.addEventListener("click", () => {
      const reward = btn.getAttribute("data-reward");
      const cost = parseInt(btn.getAttribute("data-cost"), 10);
      handleRedeem(reward, cost);
    });
  });
}

document.addEventListener("DOMContentLoaded", () => {
  bindEvents();
  setAuthMode("login");
  updateAuthProgress();
});
