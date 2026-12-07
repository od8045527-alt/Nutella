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
const PROFILE_LABEL = "Participante";
const LOCAL_USERS_KEY = "nutella_contigo_users_v1";
const LOCAL_MOVES_KEY = "nutella_contigo_moves_v1";

let authMode = "login";
let currentUser = null;

function showToast(msg) {
  const toast = document.getElementById("toast");
  if (!toast) return;
  toast.textContent = msg;
  toast.classList.remove("hidden");
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => {
    toast.classList.add("hidden");
  }, 4200);
}

function normalizePhone(phone) {
  return (phone || "").replace(/\D/g, "");
}

function getUserDocId(email) {
  return email.trim().toLowerCase().replace(/[^a-zA-Z0-9_-]/g, "_");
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
      ts: Date.now()
    });
    all[userId] = list.slice(0, 20);
    localStorage.setItem(LOCAL_MOVES_KEY, JSON.stringify(all));
  } catch (e) {
    console.warn("No se pudo guardar movimiento local:", e);
  }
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

async function enterSessionWithData(existingData, payload) {
  currentUser = { ...existingData, ...payload };
  saveLocalUser(currentUser);
  showView("dashboard");
  await loadMovements();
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
        const userRef = doc(db, "participants", userId);
        const snap = await getDoc(userRef);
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
          const userRef = doc(db, "participants", userId);
          await setDoc(
            userRef,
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
        const userRef = doc(db, "participants", userId);
        await setDoc(
          userRef,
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
  currentUser = null;
  document.getElementById("input-password").value = "";
  setAuthMode("login");
  showToast("Sesión cerrada.");
}

async function handleTicketSubmit(e) {
  e.preventDefault();
  e.stopPropagation();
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
    const newPoints = Number(currentUser.points || 0) + earned;
    const newLevel = calculateLevel(newPoints);

    const movementRecord = {
      userId: currentUser.id,
      title: `${productLabel} (x${qty})`,
      subtitle: `PDV: ${pdv} • ${fileName}`,
      pointsDelta: earned
    };

    saveLocalMovement(currentUser.id, movementRecord);
    currentUser.points = newPoints;
    currentUser.level = newLevel;
    saveLocalUser(currentUser);

    if (db) {
      try {
        await addDoc(collection(db, "tickets"), {
          userId: currentUser.id,
          email: currentUser.email,
          whatsapp: currentUser.whatsapp || "",
          profile: DEFAULT_PROFILE,
          pdv,
          product: productLabel,
          quantity: qty,
          pointsEarned: earned,
          ticketFileName: fileName,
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
        console.warn("Ticket guardado localmente, pendiente en nube:", cloudErr?.code || cloudErr);
      }
    }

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
  const available = Number(currentUser.points || 0);

  if (available < cost) {
    showToast(`Te faltan ${(cost - available).toLocaleString()} pts para "${rewardName}".`);
    return;
  }

  try {
    const newPoints = available - cost;
    const newLevel = calculateLevel(newPoints);

    const movementRecord = {
      userId: currentUser.id,
      title: `Canje: ${rewardName}`,
      subtitle: "Canje solicitado en catálogo",
      pointsDelta: -cost
    };

    saveLocalMovement(currentUser.id, movementRecord);
    currentUser.points = newPoints;
    currentUser.level = newLevel;
    saveLocalUser(currentUser);

    if (db) {
      try {
        await addDoc(collection(db, "redemptions"), {
          userId: currentUser.id,
          email: currentUser.email,
          whatsapp: currentUser.whatsapp || "",
          rewardName,
          pointsSpent: cost,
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

  let rows = readLocalMovements(currentUser.id);

  if (db) {
    try {
      const q = query(collection(db, "movements"), where("userId", "==", currentUser.id));
      const snap = await getDocs(q);
      const cloudRows = [];
      snap.forEach((d) => {
        const data = d.data();
        cloudRows.push({
          ...data,
          ts: data.createdAt?.toMillis?.() || 0
        });
      });

      if (cloudRows.length > 0) {
        rows = cloudRows;
      }
    } catch (err) {
      console.warn("Usando movimientos locales:", err?.code || err);
    }
  }

  rows.sort((a, b) => (b.ts || 0) - (a.ts || 0));

  if (!rows.length) {
    list.innerHTML = '<li class="empty-item">Sin movimientos registrados todavía.</li>';
    return;
  }

  list.innerHTML = "";
  rows.slice(0, 8).forEach((item) => {
    const li = document.createElement("li");
    const delta = Number(item.pointsDelta || 0);
    const positive = delta >= 0;
    li.innerHTML = `
      <div>
        <strong>${item.title}</strong>
        <small>${item.subtitle}</small>
      </div>
      <span class="${positive ? "pts-plus" : "pts-minus"}">
        ${positive ? "+" : ""}${delta.toLocaleString()} pts
      </span>
    `;
    list.appendChild(li);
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

  document.getElementById("nav-profile-badge").textContent = PROFILE_LABEL;
  document.getElementById("dash-profile-tag").textContent = `Perfil: ${PROFILE_LABEL}`;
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

function initApp() {
  bindEvents();
  setAuthMode("login");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initApp);
} else {
  initApp();
}
