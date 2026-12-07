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
  }, 3800);
}

function setTopProgress(percent) {
  const bar = document.getElementById("top-progress-bar");
  if (bar) bar.style.width = `${Math.max(0, Math.min(100, percent))}%`;
}

function normalizePhone(phone) {
  return (phone || "").replace(/\D/g, "");
}

function getUserDocId(email) {
  return email.trim().toLowerCase().replace(/[^a-zA-Z0-9_-]/g, "_");
}

function updateAuthProgress() {
  const isRecoveryOpen = !document.getElementById("recovery-form").classList.contains("hidden");
  const email = document.getElementById("input-email").value.trim();
  const password = document.getElementById("input-password").value;
  const name = document.getElementById("input-name").value.trim();
  const whatsapp = document.getElementById("input-whatsapp").value.trim();

  let pct = 35;
  let stepText = "Paso 1 de 2 • Credenciales de acceso";
  let helperText =
    authMode === "register"
      ? "Completa nombre, correo, contraseña y WhatsApp para registrarte."
      : "Ingresa tu correo y contraseña para entrar.";

  if (isRecoveryOpen) {
    pct = 50;
    stepText = "Recuperación • Verificar cuenta";
    helperText = "Confirma tu correo y el WhatsApp registrado para fijar una nueva contraseña.";
  } else if (authMode === "register") {
    if (email && password.length >= 6) pct = 65;
    if (name && email && password.length >= 6 && whatsapp) {
      pct = 100;
      stepText = "Paso 2 de 2 • Listo para registrar";
      helperText = "Datos completos y número de WhatsApp listo para guardarse.";
    }
  } else if (email && password.length >= 6) {
    pct = 100;
    stepText = "Paso 2 de 2 • Listo para entrar";
    helperText = "Credenciales listas para iniciar sesión.";
  }

  document.getElementById("auth-step-progress").style.width = `${pct}%`;
  document.getElementById("step-percent-text").textContent = `${pct}%`;
  document.getElementById("step-indicator-text").textContent = stepText;
  document.getElementById("step-helper-text").textContent = helperText;
  setTopProgress(currentUser ? 100 : pct);
}

function toggleRecoveryPanel(showRecovery) {
  const isRegister = authMode === "register";
  document.getElementById("auth-form").classList.toggle("hidden", showRecovery);
  document.getElementById("recovery-form").classList.toggle("hidden", !showRecovery);
  // El botón "¿Olvidaste tu contraseña?" solo se muestra en Iniciar Sesión y cuando no está abierto el panel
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

  updateAuthProgress();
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
  updateAuthProgress();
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

async function enterSessionWithData(existingData, payload) {
  currentUser = { ...existingData, ...payload };
  await loadMovements();
  showView("dashboard");
}

async function handleAuthFormSubmit(e) {
  e.preventDefault();
  const name = document.getElementById("input-name").value.trim();
  const email = document.getElementById("input-email").value.trim().toLowerCase();
  const password = document.getElementById("input-password").value;
  const whatsapp = document.getElementById("input-whatsapp").value.trim();

  if (!email) {
    showToast("Ingresa tu correo electrónico.");
    return;
  }
  if (!password || password.length < 6) {
    showToast("Ingresa una contraseña de al menos 6 caracteres.");
    return;
  }

  const userId = getUserDocId(email);
  const userRef = doc(db, "participants", userId);
  const submitBtn = document.getElementById("btn-submit-auth");
  submitBtn.disabled = true;

  try {
    const snap = await getDoc(userRef);
    const existingData = snap.exists() ? snap.data() : {};

    if (authMode === "register") {
      if (!name) {
        showToast("Ingresa tu nombre completo para registrarte.");
        return;
      }
      if (!whatsapp || normalizePhone(whatsapp).length < 8) {
        showToast("Ingresa un número de WhatsApp válido para registrarte.");
        return;
      }

      const existingPoints = existingData.points || 0;
      const payload = {
        id: userId,
        name,
        email,
        whatsapp,
        password,
        profile: selectedProfile,
        provider: "email_password",
        points: existingPoints,
        level: calculateLevel(existingPoints),
        updatedAt: serverTimestamp(),
        ...(snap.exists() ? {} : { createdAt: serverTimestamp() })
      };

      await setDoc(userRef, payload, { merge: true });
      await enterSessionWithData(existingData, payload);
      showToast(`Registro completado. WhatsApp guardado para ${email}.`);
      return;
    }

    // INICIAR SESIÓN: no pide WhatsApp
    if (snap.exists() && existingData.password && existingData.password !== password) {
      showToast("Contraseña incorrecta. Usa '¿Olvidaste tu contraseña?' para cambiarla.");
      return;
    }

    const existingPoints = existingData.points || 0;
    const resolvedName = existingData.name || email.split("@")[0];
    const resolvedWhatsapp = existingData.whatsapp || "";

    const payload = {
      id: userId,
      name: resolvedName,
      email,
      whatsapp: resolvedWhatsapp,
      password: existingData.password || password,
      profile: selectedProfile,
      provider: existingData.provider || "email_password",
      points: existingPoints,
      level: calculateLevel(existingPoints),
      updatedAt: serverTimestamp(),
      ...(snap.exists() ? {} : { createdAt: serverTimestamp() })
    };

    await setDoc(userRef, payload, { merge: true });
    await enterSessionWithData(existingData, payload);
    showToast(`Sesión iniciada como ${PROFILE_LABELS[selectedProfile]} (${email}).`);
  } catch (err) {
    console.error("Error en autenticación:", err);
    showToast("Error al conectar con Firestore.");
  } finally {
    submitBtn.disabled = false;
  }
}

async function handleRecoverySubmit(e) {
  e.preventDefault();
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
  const userRef = doc(db, "participants", userId);
  const btn = document.getElementById("btn-submit-recovery");
  btn.disabled = true;

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      showToast("No se encontró ninguna cuenta registrada con ese correo.");
      return;
    }

    const existingData = snap.data();
    if (existingData.whatsapp && normalizePhone(existingData.whatsapp) !== normalizePhone(whatsapp)) {
      showToast("El número de WhatsApp no coincide con el guardado en esta cuenta.");
      return;
    }

    const updatedPayload = {
      ...existingData,
      whatsapp: existingData.whatsapp || whatsapp,
      password: newPassword,
      profile: selectedProfile,
      updatedAt: serverTimestamp()
    };

    await setDoc(userRef, updatedPayload, { merge: true });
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
  const googleBtn = document.getElementById("btn-google-auth");
  googleBtn.disabled = true;
  try {
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: "select_account" });
    const result = await signInWithPopup(auth, provider);
    const fbUser = result.user;
    const cleanEmail = (fbUser.email || "").toLowerCase();
    const userId = getUserDocId(cleanEmail);
    const userRef = doc(db, "participants", userId);

    const snap = await getDoc(userRef);
    const existingData = snap.exists() ? snap.data() : {};
    const existingPoints = existingData.points || 0;
    const inputWa = document.getElementById("input-whatsapp").value.trim();

    const payload = {
      id: userId,
      name: document.getElementById("input-name").value.trim() || existingData.name || fbUser.displayName || cleanEmail.split("@")[0],
      email: cleanEmail,
      whatsapp: existingData.whatsapp || inputWa || fbUser.phoneNumber || "",
      profile: selectedProfile,
      provider: "google",
      points: existingPoints,
      level: calculateLevel(existingPoints),
      updatedAt: serverTimestamp(),
      ...(snap.exists() ? {} : { createdAt: serverTimestamp() })
    };

    await setDoc(userRef, payload, { merge: true });
    await enterSessionWithData(existingData, payload);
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
  currentUser = null;
  document.getElementById("input-password").value = "";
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
      whatsapp: currentUser.whatsapp || "",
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
      whatsapp: currentUser.whatsapp || "",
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
  document.getElementById("dash-contact-info").textContent = currentUser.whatsapp
    ? `${currentUser.email} • WhatsApp: ${currentUser.whatsapp}`
    : currentUser.email;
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

  document.getElementById("btn-open-recovery").addEventListener("click", () => toggleRecoveryPanel(true));
  document.getElementById("btn-back-to-login").addEventListener("click", () => toggleRecoveryPanel(false));

  document.getElementById("auth-form").addEventListener("submit", handleAuthFormSubmit);
  document.getElementById("recovery-form").addEventListener("submit", handleRecoverySubmit);

  ["input-name", "input-email", "input-password", "input-whatsapp"].forEach((id) => {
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
