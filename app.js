import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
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
const db = getFirestore(app);

let currentUser = null;
let authMode = 'register';
let currentView = 'landing';

function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(window.toastTimeout);
  window.toastTimeout = setTimeout(() => {
    toast.classList.add('hidden');
  }, 3500);
}

function calculateLevel(points) {
  if (points >= 10000) return 'Nivel 3';
  if (points >= 4000) return 'Nivel 2';
  return 'Nivel 1';
}

function navigateTo(view) {
  if ((view === 'dashboard' || view === 'catalog') && !currentUser) {
    openModal('login');
    return;
  }

  currentView = view;
  document.getElementById('view-landing').classList.add('hidden');
  document.getElementById('view-dashboard').classList.add('hidden');
  document.getElementById('view-catalog').classList.add('hidden');

  document.getElementById(`view-${view}`).classList.remove('hidden');
  updateUI();
}

function openModal(mode) {
  authMode = mode;
  const modal = document.getElementById('auth-modal');
  const title = document.getElementById('modal-title');
  const subtitle = document.getElementById('modal-subtitle');
  const submitBtn = document.getElementById('modal-submit');
  const nameField = document.getElementById('field-name');
  const phoneField = document.getElementById('field-phone');

  if (mode === 'login') {
    title.textContent = 'Inicia Sesión';
    subtitle.textContent = 'Ingresa tu correo para cargar tu perfil y puntos.';
    submitBtn.textContent = 'Entrar';
    nameField.classList.add('hidden');
    phoneField.classList.add('hidden');
    document.getElementById('auth-name').required = false;
    document.getElementById('auth-phone').required = false;
  } else {
    title.textContent = 'Regístrate Gratis';
    subtitle.textContent = 'Únete a Nutella Contigo y empieza a acumular puntos.';
    submitBtn.textContent = 'Crear Cuenta';
    nameField.classList.remove('hidden');
    phoneField.classList.remove('hidden');
    document.getElementById('auth-name').required = true;
    document.getElementById('auth-phone').required = true;
  }

  modal.classList.remove('hidden');
}

function closeModal() {
  document.getElementById('auth-modal').classList.add('hidden');
}

async function handleAuth(e) {
  e.preventDefault();
  const email = document.getElementById('auth-email').value.trim().toLowerCase();
  const userId = email.replace(/[^a-zA-Z0-9_-]/g, '_');
  const userRef = doc(db, 'participants', userId);

  try {
    const snap = await getDoc(userRef);

    if (authMode === 'register') {
      const fullName = document.getElementById('auth-name').value.trim();
      const phone = document.getElementById('auth-phone').value.trim();
      const existingPoints = snap.exists() ? (snap.data().points || 0) : 0;

      const userData = {
        id: userId,
        name: fullName,
        phone: phone,
        email: email,
        points: existingPoints,
        level: calculateLevel(existingPoints),
        updatedAt: serverTimestamp(),
        ...(snap.exists() ? {} : { createdAt: serverTimestamp() })
      };

      await setDoc(userRef, userData, { merge: true });
      currentUser = { ...snap.data(), ...userData };
      showToast(`¡Bienvenido a Nutella Contigo, ${fullName.split(' ')[0]}!`);
    } else {
      if (!snap.exists()) {
        showToast('No encontramos ese correo registrado. Crea tu cuenta primero.');
        openModal('register');
        document.getElementById('auth-email').value = email;
        return;
      }
      currentUser = { id: userId, ...snap.data() };
      showToast(`¡Hola de nuevo, ${currentUser.name.split(' ')[0]}!`);
    }

    document.getElementById('nav-guest').classList.add('hidden');
    document.getElementById('nav-user').classList.remove('hidden');
    closeModal();
    await loadHistory();
    navigateTo('dashboard');
  } catch (error) {
    console.error('Error en autenticación/Firestore:', error);
    showToast('Error al conectar con Firestore. Revisa tus reglas o conexión.');
  }
}

function logout() {
  currentUser = null;
  document.getElementById('history-list').innerHTML = '<li class="empty-history">Aún no tienes movimientos registrados.</li>';
  document.getElementById('nav-guest').classList.remove('hidden');
  document.getElementById('nav-user').classList.add('hidden');
  navigateTo('landing');
  showToast('Sesión cerrada.');
}

function updateFileName(input) {
  const label = document.getElementById('file-label');
  if (input.files && input.files[0]) {
    label.textContent = `Ticket listo: ${input.files[0].name}`;
  }
}

async function handleTicketSubmit(e) {
  e.preventDefault();
  if (!currentUser) return;

  const submitBtn = document.getElementById('btn-submit-ticket');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Guardando en Firestore...';

  try {
    const pdv = document.getElementById('pdv-name').value.trim();
    const select = document.getElementById('product-select');
    const ptsPerUnit = parseInt(select.value, 10);
    const productName = select.options[select.selectedIndex].text.split(' (')[0];
    const qty = parseInt(document.getElementById('product-qty').value, 10);
    const fileInput = document.getElementById('ticket-file');
    const fileName = fileInput.files[0] ? fileInput.files[0].name : 'ticket.jpg';

    const earnedPoints = ptsPerUnit * qty;
    const newPoints = (currentUser.points || 0) + earnedPoints;
    const newLevel = calculateLevel(newPoints);

    await addDoc(collection(db, 'tickets'), {
      userId: currentUser.id,
      userEmail: currentUser.email,
      pdv: pdv,
      product: productName,
      quantity: qty,
      pointsEarned: earnedPoints,
      ticketFileName: fileName,
      status: 'registrado',
      createdAt: serverTimestamp()
    });

    await addDoc(collection(db, 'movements'), {
      userId: currentUser.id,
      type: 'ticket',
      title: `${productName} (x${qty})`,
      subtitle: `PDV: ${pdv} • Ticket: ${fileName}`,
      pointsDelta: earnedPoints,
      createdAt: serverTimestamp()
    });

    const userRef = doc(db, 'participants', currentUser.id);
    await updateDoc(userRef, {
      points: newPoints,
      level: newLevel,
      updatedAt: serverTimestamp()
    });

    currentUser.points = newPoints;
    currentUser.level = newLevel;

    e.target.reset();
    document.getElementById('file-label').textContent = 'Haz clic para tomar o subir foto del ticket';
    updateUI();
    await loadHistory();
    showToast(`¡Ticket guardado! Sumaste +${earnedPoints.toLocaleString()} pts.`);
  } catch (error) {
    console.error('Error al registrar ticket:', error);
    showToast('No se pudo guardar el ticket en Firestore.');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Registrar Ticket y Sumar Puntos';
  }
}

async function redeemReward(rewardName, cost) {
  if (!currentUser) {
    openModal('login');
    return;
  }

  const available = currentUser.points || 0;
  if (available < cost) {
    showToast(`Te faltan ${(cost - available).toLocaleString()} pts para "${rewardName}".`);
    return;
  }

  try {
    const newPoints = available - cost;
    const newLevel = calculateLevel(newPoints);

    await addDoc(collection(db, 'redemptions'), {
      userId: currentUser.id,
      userName: currentUser.name,
      userPhone: currentUser.phone || '',
      rewardName: rewardName,
      pointsSpent: cost,
      status: 'solicitado',
      createdAt: serverTimestamp()
    });

    await addDoc(collection(db, 'movements'), {
      userId: currentUser.id,
      type: 'redemption',
      title: `Canje: ${rewardName}`,
      subtitle: 'Solicitud registrada en catálogo',
      pointsDelta: -cost,
      createdAt: serverTimestamp()
    });

    const userRef = doc(db, 'participants', currentUser.id);
    await updateDoc(userRef, {
      points: newPoints,
      level: newLevel,
      updatedAt: serverTimestamp()
    });

    currentUser.points = newPoints;
    currentUser.level = newLevel;

    updateUI();
    await loadHistory();
    showToast(`¡Canje registrado! Solicitaste: ${rewardName}.`);
  } catch (error) {
    console.error('Error en canje:', error);
    showToast('No se pudo procesar el canje en Firestore.');
  }
}

async function loadHistory() {
  if (!currentUser) return;
  const list = document.getElementById('history-list');
  list.innerHTML = '<li class="empty-history">Cargando movimientos...</li>';

  try {
    const q = query(collection(db, 'movements'), where('userId', '==', currentUser.id));
    const snapshot = await getDocs(q);

    const items = [];
    snapshot.forEach((docSnap) => {
      items.push({ id: docSnap.id, ...docSnap.data() });
    });

    items.sort((a, b) => {
      const timeA = a.createdAt?.toMillis ? a.createdAt.toMillis() : 0;
      const timeB = b.createdAt?.toMillis ? b.createdAt.toMillis() : 0;
      return timeB - timeA;
    });

    if (items.length === 0) {
      list.innerHTML = '<li class="empty-history">Aún no tienes movimientos registrados.</li>';
      return;
    }

    list.innerHTML = '';
    items.slice(0, 8).forEach((item) => {
      const li = document.createElement('li');
      const isPositive = item.pointsDelta >= 0;
      const formattedPts = isPositive
        ? `+${item.pointsDelta.toLocaleString()} pts`
        : `${item.pointsDelta.toLocaleString()} pts`;

      li.innerHTML = `
        <div>
          <strong>${item.title}</strong>
          <small>${item.subtitle}</small>
        </div>
        <span class="${isPositive ? 'pts-plus' : 'pts-minus'}">${formattedPts}</span>
      `;
      list.appendChild(li);
    });
  } catch (error) {
    console.error('Error al cargar historial:', error);
    list.innerHTML = '<li class="empty-history">No se pudo cargar el historial.</li>';
  }
}

function updateUI() {
  if (!currentUser) return;
  const firstName = (currentUser.name || 'Participante').split(' ')[0];
  const pts = currentUser.points || 0;
  const lvl = calculateLevel(pts);

  document.getElementById('user-greeting').textContent = `¡Hola, ${firstName}!`;
  document.getElementById('user-status-msg').textContent = `WhatsApp: ${currentUser.phone || 'Sin registrar'} • Puntos sincronizados en Firestore.`;
  document.getElementById('user-points').textContent = pts.toLocaleString();
  document.getElementById('user-level').textContent = lvl;
  document.getElementById('catalog-points').textContent = `${pts.toLocaleString()} pts`;
}

// Exponer funciones necesarias para los atributos onclick del HTML
window.navigateTo = navigateTo;
window.openModal = openModal;
window.closeModal = closeModal;
window.handleAuth = handleAuth;
window.logout = logout;
window.updateFileName = updateFileName;
window.handleTicketSubmit = handleTicketSubmit;
window.redeemReward = redeemReward;