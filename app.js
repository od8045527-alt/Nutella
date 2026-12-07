import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  OAuthProvider,
  signInWithPopup,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  onAuthStateChanged,
  signOut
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

// Opcional: coloca aquí tu webhook de Make/n8n/WhatsApp Cloud API si quieres despachar también por WhatsApp.
const WHATSAPP_WEBHOOK_URL = "";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const PROFILE_LABELS = {
  participante: "Participante",
  operador: "Operador / Admin"
};

let authMode = "login";
let selectedProfile = "participante";
let currentUser = null;

function showToast(msg) {
  const toast = document.getElementById("toast");
  toast.textContent = msg;
  toast.classList.remove("hidden");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => {
    toast.classList.add("hidden");
  }, 4200);
}

function setTopProgress(percent) {
  const bar = document.getElementById("top-progress-bar");
  if (bar) bar.style.width = `${Math.max(0, Math.min(100, percent))}%`;
}

function updateAuthProgress() {
  const email = document.getElementById("input-email").value.trim();
  const whatsapp = document.getElementById("input-whatsapp").value.trim();
  const code = document.getElementById("input-wa-code").value.trim();

  let pct = 25;
  let stepText = "Paso 1 de 2 • Correo y WhatsApp";
  let helperText = "Ingresa tu correo y WhatsApp, o elige tu cuenta de Google / Apple.";

  if (email && whatsapp) {
    pct = 60;
    helperText = "Pulsa 'Enviar código' para recibir el enlace/código en tu correo real.";
  }

  if (code.length >= 6) {
    pct = 100;
    stepText = "Paso 2 de 2 • Verificación lista";
    helperText = "Listo para entrar a tu cuenta.";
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
    ? "Regístrate eligiendo tu cuenta de Google / Apple o verificando tu correo y WhatsApp."
    : "Inicia sesión eligiendo tu cuenta de Google / Apple o verificando tu correo y WhatsApp.";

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

// ENVÍO REAL AL CORREO MEDIANTE FIREBASE AUTH EMAIL LINK (+ WEBHOOK WHATSAPP SI SE CONFIGURA)
async function handleSendVerification() {
  const email = document.getElementById("input-email").value.trim().toLowerCase();
  const whatsapp = document.getElementById("input-whatsapp").value.trim();
  const name = document.getElementById("input-name").value.trim();
  const statusEl = document.getElementById("wa-code-status");
  const sendBtn = document.getElementById("btn-send-wa-code");

  if (!email || !whatsapp) {
    statusEl.textContent = "Escribe tu correo electrónico y número de WhatsApp primero.";
    statusEl.classList.remove("sent");
    statusEl.classList.add("error");
    showToast("Ingresa tu correo y número de WhatsApp.");
    return;
  }

  sendBtn.disabled = true;
  sendBtn.textContent = "Enviando...";

  try {
    const actionCodeSettings = {
      url: window.location.origin + window.location.pathname,
      handleCodeInApp: true
    };

    await sendSignInLinkToEmail(auth, email, actionCodeSettings);

    window.localStorage.setItem("nutella_pending_email", email);
    window.localStorage.setItem("nutella_pending_whatsapp", whatsapp);
    window.localStorage.setItem("nutella_pending_profile", selectedProfile);
    if (name) window.localStorage.setItem("nutella_pending_name", name);

    if (WHATSAPP_WEBHOOK_URL) {
      await fetch(WHATSAPP_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, whatsapp, profile: selectedProfile })
      });
    }

    document.getElementById("input-wa-code").value = "";
    statusEl.textContent =
      `Enlace/código enviado a ${email} (vinculado a WhatsApp ${whatsapp}). Revisa tu bandeja de entrada o spam.`;
    statusEl.classList.remove("error");
    statusEl.classList.add("sent");
    showToast(`Revisa tu correo (${email}) para completar el acceso.`);
    updateAuthProgress();
  } catch (err) {
    console.error("Error enviando verificación por correo:", err);
    statusEl.textContent = `No se pudo enviar el correo (${err.code || "revisa configuración en Firebase"}).`;
    statusEl.classList.remove("sent");
    statusEl.classList.add("error");
    showToast("Error al enviar el correo de verificación.");
  } finally {
    sendBtn.disabled = false;
    sendBtn.textContent = "Enviar código";
  }
}

async function persistAndEnterUser({ uid, email, whatsapp, name, provider }) {
  const cleanEmail = email.trim().toLowerCase();
  const cleanWhatsapp = (whatsapp || "").trim();
  const userId = uid || cleanEmail.replace(/[^a-zA-Z0-9_-]/g, "_");
  const userRef = doc(db, "participants", userId);

  const snap = await getDoc(userRef);
  const existingData = snap.exists() ? snap.data() : {};
  const existingPoints = existingData.points || 0;
  const resolvedName = name?.trim() || existingData.name || cleanEmail.split("@")[0];
  const resolvedWhatsapp = cleanWhatsapp || existingData.whatsapp || "";

  const payload = {
    id: userId,
    uid: uid || userId,
    name: resolvedName,
    email: cleanEmail,
    whatsapp: resolvedWhatsapp,
    profile: selectedProfile,
    provider: provider,
    points: existingPoints,
    level: calculateLevel(existingPoints),
    updatedAt: serverTimestamp(),
    ...(snap.exists() ? {} : { createdAt: serverTimestamp() })
  };

  await setDoc(userRef, payload, { merge: true });
  currentUser = { ...existingData, ...payload };

  await loadMovements();
  showView("dashboard");
  showToast(`Bienvenido, ${resolvedName} (${PROFILE_LABELS[selectedProfile]})`);
}

// COMPLETAR ACCESO SI EL USUARIO ABRE EL ENLACE QUE LLEGÓ A SU CORREO
async function checkEmailLinkSignIn() {
  if (!isSignInWithEmailLink(auth, window.location.href)) return;

  let email = window.localStorage.getItem("nutella_pending_email");
  if (!email) {
    email = window.prompt("Confirma el correo electrónico al que llegó el enlace:");
  }
  if (!email) return;

  try {
    const result = await signInWithEmailLink(auth, email, window.location.href);
    const savedWhatsapp = window.localStorage.getItem("nutella_pending_whatsapp") || "";
    const savedName = window.localStorage.getItem("nutella_pending_name") || "";
    const savedProfile = window.localStorage.getItem("nutella_pending_profile");
    if (savedProfile && PROFILE_LABELS[savedProfile]) {
      selectedProfile = savedProfile;
    }

    window.localStorage.removeItem("nutella_pending_email");
    window.localStorage.removeItem("nutella_pending_whatsapp");
    window.localStorage.removeItem("nutella_pending_name");
    window.localStorage.removeItem("nutella_pending_profile");

    window.history.replaceState({}, document.title, window.location.pathname);

    await persistAndEnterUser({
      uid: result.user.uid,
      email: result.user.email || email,
      whatsapp: savedWhatsapp,
      name: savedName || result.user.displayName || undefined,
      provider: "email_link"
    });
  } catch (err) {
    console.error("Error validando enlace de correo:", err);
    showToast("El enlace de verificación expiró o ya fue usado. Solicita uno nuevo.");
  }
}

async function handleAuthFormSubmit(e) {
  e.preventDefault();
  const statusEl = document.getElementById("wa-code-status");
  statusEl.textContent =
    "Para verificar tu correo real, pulsa 'Enviar código' y abre el enlace de confirmación que llega a tu bandeja de entrada.";
  statusEl.classList.remove("sent");
  statusEl.classList.add("error");
  showToast("Abre el enlace enviado a tu correo o inicia con Google / Apple.");
}

// INICIO / REGISTRO REAL CON SELECTOR DE CUENTA DE GOOGLE O APPLE
async function handleSocialAuth(providerName) {
  const googleBtn = document.getElementById("btn-google-auth");
  const appleBtn = document.getElementById("btn-apple-auth");
  googleBtn.disabled = true;
  appleBtn.disabled = true;

  try {
    let provider;
    if (providerName === "Google") {
      provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
    } else {
      provider = new OAuthProvider("apple.com");
      provider.addScope("email");
      provider.addScope("name");
    }

    const result = await signInWithPopup(auth, provider);
    const fbUser = result.user;
    const whatsappInput = document.getElementById("input-whatsapp").value.trim();
    const nameInput = document.getElementById("input-name").value.trim();

    await persistAndEnterUser({
      uid: fbUser.uid,
      email: fbUser.email || `${fbUser.uid}@privaterelay.appleid.com`,
      whatsapp: whatsappInput || fbUser.phoneNumber || "",
      name: nameInput || fbUser.displayName || undefined,
      provider: providerName.toLowerCase()
    });
  } catch (err) {
    console.error(`Error con ${providerName}:`, err);
    if (err?.code === "auth/popup-closed-by-user") {
      showToast(`Cerraste la ventana de ${providerName} antes de elegir cuenta.`);
    } else if (err?.code === "auth/unauthorized-domain") {
      showToast(`Autoriza el dominio (${window.location.hostname}) en Firebase Console.`);
    } else if (providerName === "Apple") {
      showToast("Verifica en Firebase Console que Apple tenga configurado tu Service ID de Apple Developer.");
    } else {
      showToast(`No se pudo iniciar con ${providerName}: ${err.code || err.message}`);
    }
  } finally {
    googleBtn.disabled = false;
    appleBtn.disabled = false;
  }
}

async function handleLogout() {
  try {
    await signOut(auth);
  } catch (err) {
    console.error(err);
  }
  currentUser = null;
  document.getElementById("input-wa-code").value = "";
  const statusEl = document.getElementById("wa-code-status");
  statusEl.textContent = 'Al pulsar "Enviar código", recibirás la verificación en tu correo real.';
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

  document.getElementById("btn-google-auth").addEventListener("click", () => handleSocialAuth("Google"));
  document.getElementById("btn-apple-auth").addEventListener("click", () => handleSocialAuth("Apple"));

  document.getElementById("btn-send-wa-code").addEventListener("click", handleSendVerification);
  document.getElementById("auth-form").addEventListener("submit", handleAuthFormSubmit);

  ["input-email", "input-whatsapp", "input-wa-code"].forEach((id) => {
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

document.addEventListener("DOMContentLoaded", async () => {
  bindEvents();
  setAuthMode("login");
  updateAuthProgress();
  await checkEmailLinkSignIn();

  onAuthStateChanged(auth, async (fbUser) => {
    if (fbUser && !currentUser) {
      await persistAndEnterUser({
        uid: fbUser.uid,
        email: fbUser.email || `${fbUser.uid}@nutellacontigo.app`,
        whatsapp: fbUser.phoneNumber || "",
        name: fbUser.displayName || undefined,
        provider: fbUser.providerData?.[0]?.providerId || "firebase"
      });
    }
  });
});
