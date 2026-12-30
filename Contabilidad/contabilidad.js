// ============================================================
// Contabilidad personal — Marvin Matias
// Cuenta real (Firebase Authentication + Firestore) para que los
// datos se sincronicen entre varios dispositivos. La clave numérica
// de 8 dígitos se mantiene como un "bloqueo rápido" de conveniencia
// una vez que el dispositivo ya inició sesión con la cuenta real;
// la seguridad de verdad la dan el login con correo/contraseña y
// las reglas de Firestore, que solo permiten leer y escribir a la
// cuenta autorizada de Marvin.
// ============================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/12.18.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  setPersistence,
  browserLocalPersistence,
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  deleteDoc,
  onSnapshot,
  getDoc,
  getDocs,
  setDoc,
  writeBatch,
  query,
  limit,
} from "https://www.gstatic.com/firebasejs/12.18.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBuJhhM5TbFAHCFaG9nHWBqNnxfb-TtUT8",
  authDomain: "contabilidad-marvin.firebaseapp.com",
  projectId: "contabilidad-marvin",
  storageBucket: "contabilidad-marvin.firebasestorage.app",
  messagingSenderId: "308646534936",
  appId: "1:308646534936:web:bc053731c6b5967582086d",
};

const appFirebase = initializeApp(firebaseConfig);
const auth = getAuth(appFirebase);
const db = getFirestore(appFirebase);
const COLECCION_MOVS = "movimientos";
const COLECCION_CATS = "categorias";
const COLECCION_CUENTAS = "cuentas";

setPersistence(auth, browserLocalPersistence).catch((err) => {
  console.error("No se pudo configurar la persistencia de sesión:", err);
});

const CLAVE_CORRECTA = "41051997";
const CLAVE_MAXIMA_LONGITUD = 8;
const LLAVE_SESION = "contabilidad_unlocked";

const pantallaCarga = document.getElementById("pantalla-carga");
const pantallaLogin = document.getElementById("pantalla-login");
const pantallaAcceso = document.getElementById("pantalla-acceso");
const appContabilidad = document.getElementById("app-contabilidad");
const formAcceso = document.getElementById("form-acceso");
const inputClave = document.getElementById("input-clave");
const accesoError = document.getElementById("acceso-error");
const accesoCaja = document.querySelector("#pantalla-acceso .acceso-caja");
const btnBloquear = document.getElementById("btn-bloquear");
const btnCerrarSesion = document.getElementById("btn-cerrar-sesion");
const spanSesionUsuario = document.getElementById("sesion-usuario");

// ============================================================
// Login / crear cuenta (Firebase Authentication)
// ============================================================

const formLogin = document.getElementById("form-login");
const loginEmail = document.getElementById("login-email");
const loginPassword = document.getElementById("login-password");
const loginError = document.getElementById("login-error");
const loginSubmitBtn = document.getElementById("login-submit-btn");
const loginToggleBtn = document.getElementById("login-toggle-btn");
const loginToggleTexto = document.getElementById("login-toggle-texto");
const loginTitulo = document.getElementById("login-titulo");

let modoCrearCuenta = false;

function traducirErrorAuth(err) {
  const codigo = err && err.code;
  const mapa = {
    "auth/invalid-email": "Ese correo no es válido.",
    "auth/user-not-found": "No existe una cuenta con ese correo.",
    "auth/wrong-password": "Contraseña incorrecta.",
    "auth/invalid-credential": "Correo o contraseña incorrectos.",
    "auth/email-already-in-use": "Ya existe una cuenta con ese correo. Intenta iniciar sesión.",
    "auth/weak-password": "La contraseña debe tener al menos 6 caracteres.",
    "auth/too-many-requests": "Demasiados intentos. Espera un momento e intenta de nuevo.",
    "auth/network-request-failed": "Sin conexión. Revisa tu internet e intenta de nuevo.",
  };
  return mapa[codigo] || "No se pudo completar la acción. Intenta de nuevo.";
}

if (loginToggleBtn) {
  loginToggleBtn.addEventListener("click", () => {
    modoCrearCuenta = !modoCrearCuenta;
    loginError.hidden = true;
    if (modoCrearCuenta) {
      loginTitulo.textContent = "Crear cuenta";
      loginSubmitBtn.textContent = "Crear cuenta";
      loginToggleTexto.textContent = "¿Ya tienes cuenta?";
      loginToggleBtn.textContent = "Iniciar sesión";
    } else {
      loginTitulo.textContent = "Iniciar sesión";
      loginSubmitBtn.textContent = "Entrar";
      loginToggleTexto.textContent = "¿No tienes cuenta todavía?";
      loginToggleBtn.textContent = "Crear cuenta";
    }
  });
}

if (formLogin) {
  formLogin.addEventListener("submit", (e) => {
    e.preventDefault();
    loginError.hidden = true;
    const email = loginEmail.value.trim();
    const password = loginPassword.value;
    loginSubmitBtn.disabled = true;

    const accion = modoCrearCuenta
      ? createUserWithEmailAndPassword(auth, email, password)
      : signInWithEmailAndPassword(auth, email, password);

    accion
      .catch((err) => {
        loginError.textContent = traducirErrorAuth(err);
        loginError.hidden = false;
      })
      .finally(() => {
        loginSubmitBtn.disabled = false;
      });
  });
}

if (btnCerrarSesion) {
  btnCerrarSesion.addEventListener("click", () => {
    desuscribirMovimientos();
    desuscribirCategorias();
    desuscribirCuentas();
    sessionStorage.removeItem(LLAVE_SESION);
    signOut(auth);
  });
}

onAuthStateChanged(auth, (user) => {
  pantallaCarga.hidden = true;
  if (user) {
    pantallaLogin.hidden = true;
    formLogin.reset();
    if (spanSesionUsuario) spanSesionUsuario.textContent = user.email || "";
    if (sessionStorage.getItem(LLAVE_SESION) === "1") {
      desbloquear();
    } else {
      appContabilidad.hidden = true;
      pantallaAcceso.hidden = false;
      inputClave.focus();
    }
  } else {
    desuscribirMovimientos();
    desuscribirCategorias();
    desuscribirCuentas();
    appContabilidad.hidden = true;
    pantallaAcceso.hidden = true;
    sessionStorage.removeItem(LLAVE_SESION);
    pantallaLogin.hidden = false;
  }
});

// ============================================================
// Bloqueo rápido con clave numérica (solo disponible ya con
// sesión real iniciada)
// ============================================================

// ---------- Solo permitir dígitos en el campo de clave ----------
inputClave.addEventListener("input", () => {
  inputClave.value = inputClave.value
    .replace(/[^0-9]/g, "")
    .slice(0, CLAVE_MAXIMA_LONGITUD);
});

// Bloquea cualquier tecla que no sea dígito, backspace, tab, flechas, etc.
inputClave.addEventListener("keydown", (e) => {
  const permitidas = [
    "Backspace", "Delete", "Tab", "ArrowLeft", "ArrowRight",
    "ArrowUp", "ArrowDown", "Home", "End", "Enter",
  ];
  if (permitidas.includes(e.key) || e.ctrlKey || e.metaKey) return;
  if (!/^[0-9]$/.test(e.key)) {
    e.preventDefault();
  }
});

function desbloquear() {
  pantallaAcceso.hidden = true;
  appContabilidad.hidden = false;
  sessionStorage.setItem(LLAVE_SESION, "1");
  sembrarDatosHistoricosSiHaceFalta()
    .then(() => migrarCategoriasLegacySiHaceFalta())
    .then(() => migrarCuentasLegacySiHaceFalta())
    .then(() => importarDatosPrecisosSiHaceFalta());
  suscribirMovimientos();
  suscribirCategorias();
  suscribirCuentas();
}

function bloquear() {
  sessionStorage.removeItem(LLAVE_SESION);
  desuscribirMovimientos();
  desuscribirCategorias();
  desuscribirCuentas();
  appContabilidad.hidden = true;
  pantallaAcceso.hidden = false;
  inputClave.value = "";
  inputClave.focus();
}

formAcceso.addEventListener("submit", (e) => {
  e.preventDefault();
  if (inputClave.value === CLAVE_CORRECTA) {
    accesoError.hidden = true;
    desbloquear();
  } else {
    accesoError.hidden = false;
    inputClave.value = "";
    accesoCaja.classList.remove("shake");
    void accesoCaja.offsetWidth; // reinicia la animación
    accesoCaja.classList.add("shake");
    inputClave.focus();
  }
});

btnBloquear.addEventListener("click", bloquear);

// ============================================================
// Categorías (predefinidas + personalizadas, con ícono)
// ============================================================

const GASTO_CATEGORIAS = [
  { id: "Alimentación", icono: "🧺", color: "#27ae60" },
  { id: "Café", icono: "☕", color: "#9b59b6" },
  { id: "Casa", icono: "🏠", color: "#e67e22" },
  { id: "Salud", icono: "❤️", color: "#e74c3c" },
  { id: "Ocio", icono: "🎉", color: "#1abc9c" },
  { id: "Educación", icono: "🎓", color: "#2980b9" },
  { id: "Regalos", icono: "🎁", color: "#e91e63" },
  { id: "Familia", icono: "👨‍👩‍👧", color: "#f39c12" },
  { id: "Rutina", icono: "💪", color: "#d35400" },
  { id: "Transporte", icono: "🚌", color: "#34495e" },
  { id: "Oaca", icono: "🎮", color: "#c2185b" },
  { id: "Servicio Claro", icono: "🌐", color: "#c0392b" },
  { id: "Luz", icono: "💡", color: "#f1c40f" },
  { id: "Ropa", icono: "👕", color: "#2c3e50" },
  { id: "Plataforma", icono: "🎬", color: "#8e44ad" },
  { id: "Despensa", icono: "🧾", color: "#16a085" },
  { id: "Préstamo", icono: "🔄", color: "#7f8c8d" },
  { id: "Tecnología", icono: "💻", color: "#2ecc71" },
  { id: "Discos", icono: "🎵", color: "#8e44ad" },
  { id: "Pokémon", icono: "🎴", iconoImg: "data:image/webp;base64,UklGRpoKAABXRUJQVlA4TI4KAAAvd8AdEJUGg7ZtBCX8Ybe9u38EETEBvPSWPtgFMIGx7+CRTRvoMMmQUHBS/SElbP8MSdI/ElNZT2XXdE1nZ6VmTrO2bdt7s71327Z3T7Zte8e2bRvx/0dEZt/Wu7HK7HweObdtG9sreb6IbdtJhc62bVZOKtupbFRO9dm2bcR5QpZta2siDbdG0Dobe+7Vr8bijwKluMRwkkISLJ78B4LbRo4kquty2N0L03s3L5BdbZsiKQ9OBkRADgThdkk6ROGBkAu3GoDr/NVVf9VeYSu1bhGSaNs27ejEtm3btm3btm07KduuVlUvtm3btt914DaSIjk6Zr6Z3Rf8/pN86KjykiBbuZd++H6qbG9nkwraNQEL11OdDqDF7OvwnDOmkSFk6amp2ZAJdcwQjImYYruzOUdeUh8OEhGmoKRMCkU8EuSibEKJ2ZWNaphzyHAIJXcq/WAIzC3NDlnc7g8X+K0lg/A76zU2BnbNYc/WeNOaZFhjWsbgF9ZnyLrZIAXIBX7h7IyPCy0Gcta/76xoNm6azdhJ3HpLAoiS/zIo3XrvXt3jij2rw7oGAHEuePWEzMe5GES2zkLhfXiLfyRJgFTRT/yktH45sCdboACI8n6jG+KLn1kIXStzFe9jL/lXJwHSxQFRC0EZfpasnw+MEbbwZ5lYJ0xdLp2/tvNP3BKVasW/CCsJysi9j2mXOQ4oBW/FuAse7hb21S/q8Z8iCVAu/k9YT1BGnrcnlM48C9Sayh33DkSW7zeInWUibruXqRQ2s1qee58zc5SjqWAS08mdxcyRT0G5X6ZV1Ea+tq53jhCJNNVpMmGTAhL3iJL8l2V6Re1wy0+v7SmWphKbihushPWaBDmLMtXiVrgVlNJydgNywhHXRPTdlDbWyJe4LUkCUi5qJudqe3+HyIn6YEzSEHJe2jiL/yf/6jL1ojr41R5Tsp5rjXNGMOt3z2jpY+AeU8sMSv4RVMMvP7s2Bsw1zgjiHF7NAnevXmZS/IegHH41s6UxyNM4z1NwKW3cw0qZUXEbvNzPkqzfXOM4JcDspMBZppSZFdaClp9as+gec4ypHfhJjDn0KflbZSf+y99oeZ8zCCUAFPjWjAaQGOvmhq2XJCDDohaQvPX+EV+N/+g0gm8MD8j8NLvMUvKfoAq8nOUWsa1H0EbUxNxDSpltUQdYMw/WY6tRwpsgshEZ/Xprfk9l+yisBC/vQwIqxDrCFgILxwX5qyQg6zqx3FljaRT/BvDMR84ikQRkLvlPWAHmZ0t8NLYIvx73uIFQGDWFUvJ/l3Du8Y1GcaunPXIPKGUHkPyBEBTCuu0QrdVwwwIIRXHHvSMowzqI1XJug3934K0lK+5WV4jUjnj/pfSB82YuEL5oPhmV4FiIfxCCiiAFQeW+ft60p7VYdxvCe1B3QmTPetj2dLN+yQyr9vK3RlAOsaqbPcQcnDpU4q41ySyVeZ+H1sgncv8FamtMx/s+Un+2PanEF5NCHZlR42FbVVDqG8NeAcLMYU+SX5ioFUJujHARaXU0BxC6xT9SRV2vtSF00RJBKGrcMKXEv6G0nNwhGqsgdh3YUw3FcQ+YWi4g5Q4jQQWE9pQK1LxtJDXozaBxw1RT26YCpKvtEzKiWqhHxkBPr0anhuxI7b0bj16AJDG3/0md3Z63ZI7+lOo6D5FVw6+ARVdKE1QcIBxqhAn3JF71tkCyEsV88YvedqUwF3xJIHwIqwKxuANK6/0Q8bOG0cCeZiixJrbxt9HOxEznAjVNuC0NL3uKpvSGzZQa76QrwHUVuEeFCj/FRd+WIL+dXpBdwwAlD1R+tiM+FlJy1nUfBrS7EgeFGXR79KjCmtIC8G6gFYIupWs+e7paCguqoJijXGg1nGIMIj/DVRD/yCAU8zajFcLWZ6K/f8S/U6GwBkplnh3QE+MU3zJxZ6yg8eQF7YHGC8RG89G9zrZXj0JhPZTawWXAXoxfAHJ7tqoQ6z3hbURfCYnWY/JY75Hwglbm9ZxFFpE50gn4iomeed3CkHEVTaeXSDHpifrwZHzLTtGemJJE00UyJgtTtCmmMNFovowJ9ilSICYl0UdGMj43TZFkMRGJziZkXEBJkTAxXsHm2pd7VmhdjzxPV4bvlbeBjvCCXmV1jZCoDHiKsQuO0VwJhd4z0nzvG4p9YqR5n5kWoiZhJHB91Tpgs4x6sClNxXLSsOe5pkuUIkuVrhHPtFtBCo0H4XUxRnUZhqChq6I4gKL5NqcIrthKchuK5h1BiC/nGBDussfQg+UcrjK8K5noxMSab1P6IhllsXxLquYx12kioeUYCcLpHMQBqKBrrjbUQmkdTABQDvcJz9EznqssjRxDFEKLQFnXFNFZw4fgepqShbIaC0A8cbPlce/Lic0nvbebL88DcK7xYrnYXBCGw3BGvKshJtieUFL04jGxlo65DrAsxKaD8K4MgIiuQTqosNQUz+iCWBZzf0W3kDABhAstMVI14MbFur1Yiutl/b8ln37L4LDCCowCobsZ/kdx3YDQ3+BYDUXFYKuGvoy6YV+LosZCEPO9GlR4+9w2t++YqSqWqo6jMmcRJjyVukwld/lmgHCxtUaE1MEbxyBfGRbKzRafQa1YUhzzc6lzxYVk40HwWXjPiKtxWmVTokijofyLGbtR19Vu0/f01tf+5zLGcH4h3VIQ84pEI1paZ81ANs6u6BDNAmFbM4xvLVRxqHKU/2lTfv4bJSgQ16hBbX7GN+hU+yy0fDnvY4Yf+w6qUY73bDeNjmAqsPfloMSogfq0xEFDP1b2lmEUsHXN8GhoWmAV71sPZvZmAM9jQo21zbjrjHfuWqK35RgNpC9pCzDdoAmTiIlerYyyu4OpxhiAtgqrL1zp+/LQ1VLg199tT4w/oBFO4gSG6/VDXMsHMuaCgRgXaA18xWCPmrIoHQF7kVUbjYEPCSs7mSwsb/5ANzMrMBa8oejOJsYYgoy1Jwr/ZJjzJ4ZZmQZ+hmEjM2Jcl/7fpCxU0fmnhtmYBzRbmWgCH5CTrzPGHD43yMISjAZnCDY1ocZHkASFqRkDt/spHb6pxoGbH9QBhxrjeSvMYLdamuB90PINy76GieA3zA6fGhu4MtfMcTSJrra/P8jdvEbcXMcn/1LrkCjIjJILTXR290VP5uYN+rWvl3ozFn32R/aqfoyL44K9a01v99M2a+9oj8AdDpYDfWoQQ5AdRfuz1Jnjh/UfrtM51k/AmnldknAEp9pRA/kRtTaLXVq8jrJEnsKOas3d7Ldl25sAqUlWCIMe4TA2y5k2J/szW6i6bx2FkXjcfV2O4KlpGFuvFRi9mQuB6zqaD2oscVf4LTURHyhOtahZaVFedFyFk5vzuTgU2pRyJTGEJ2W2y+Mmx7NazbUwZ5zXe0ZI/6zItOlJP0LjGsp7uhMFi105K+UzhL1MH2aeprGNZos+KAES6SWw3je4Qh1BtYGCiUwrZg9uCqeMgge4oHto1XiE0oP5hBEMEWX/95L3+UdxfZhI7nvIc7RJHgwVUTX2klZCVk0YDBc8+vsuW7nZ5IBgfcxQsdw2Vv0W2zOiigUKMHQY2cv23aCLMucGfJPJFj1YI2EjTZ0xBwH7R5tzF+v67/nWAQ==", color: "#ffcb05" },
  { id: "Otros", icono: "❓", color: "#95a5a6" },
];

const INGRESO_CATEGORIAS = [
  { id: "Salario", icono: "💰", color: "#3498db" },
  { id: "Regalo", icono: "🎁", color: "#e91e63" },
  { id: "Interés", icono: "🏛️", color: "#27ae60" },
  { id: "Ventas", icono: "🧾", color: "#9b59b6" },
  { id: "Préstamo", icono: "🔄", color: "#2ecc71" },
  { id: "Otros", icono: "❓", color: "#16a085" },
];

let categoriasPersonalizadas = { gasto: [], ingreso: [] };
let unsubscribeCategorias = null;
let categoriaSeleccionada = "";

function obtenerCategorias(tipo) {
  const base = tipo === "ingreso" ? INGRESO_CATEGORIAS : GASTO_CATEGORIAS;
  const personalizadas = categoriasPersonalizadas[tipo] || [];
  return [...base, ...personalizadas];
}

const PALETA_RESPALDO = ["#607d8b", "#795548", "#009688", "#3f51b5", "#ff5722", "#8bc34a"];

function colorParaCategoria(tipo, nombre) {
  const cat = obtenerCategorias(tipo).find((c) => c.id === nombre);
  if (cat) return cat.color;
  let hash = 0;
  for (let i = 0; i < nombre.length; i++) hash = (hash * 31 + nombre.charCodeAt(i)) >>> 0;
  return PALETA_RESPALDO[hash % PALETA_RESPALDO.length];
}

function suscribirCategorias() {
  if (unsubscribeCategorias) return;
  unsubscribeCategorias = onSnapshot(
    collection(db, COLECCION_CATS),
    (snapshot) => {
      const nuevas = { gasto: [], ingreso: [] };
      snapshot.docs.forEach((docSnap) => {
        const d = docSnap.data();
        if (d && (d.tipo === "gasto" || d.tipo === "ingreso") && d.nombre) {
          nuevas[d.tipo].push({ id: d.nombre, icono: d.icono || "⭐", color: d.color || "#607d8b" });
        }
      });
      categoriasPersonalizadas = nuevas;
      renderGridCategorias();
      renderGraficaCategorias();
      poblarFiltroCategoria();
    },
    (error) => {
      console.error("Error leyendo categorías:", error);
    }
  );
}

function desuscribirCategorias() {
  if (unsubscribeCategorias) {
    unsubscribeCategorias();
    unsubscribeCategorias = null;
  }
  categoriasPersonalizadas = { gasto: [], ingreso: [] };
}

function renderGridCategorias() {
  const grid = document.getElementById("grid-categorias");
  const panelCategorias = document.getElementById("panel-categorias");
  if (!grid || !panelCategorias) return;

  if (tipoActivo === "prestamo") {
    panelCategorias.hidden = true;
    categoriaSeleccionada = "Préstamo";
    return;
  }
  if (tipoActivo === "transferencia") {
    panelCategorias.hidden = true;
    categoriaSeleccionada = "";
    return;
  }
  panelCategorias.hidden = false;

  const cats = obtenerCategorias(tipoActivo);
  grid.innerHTML = "";
  cats.forEach((cat) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "cat-boton" + (cat.id === categoriaSeleccionada ? " activo" : "");
    btn.style.setProperty("--cat-color", cat.color);
    btn.dataset.categoria = cat.id;
    btn.innerHTML = `<span class="cat-icono">${iconoHtml(cat)}</span><span class="cat-nombre">${escaparHtml(cat.id)}</span>`;
    btn.addEventListener("click", () => {
      categoriaSeleccionada = cat.id;
      renderGridCategorias();
    });
    grid.appendChild(btn);
  });

  const btnCrear = document.createElement("button");
  btnCrear.type = "button";
  btnCrear.className = "cat-boton cat-crear";
  btnCrear.innerHTML = `<span class="cat-icono">➕</span><span class="cat-nombre">Crear</span>`;
  btnCrear.addEventListener("click", () => {
    const formNueva = document.getElementById("form-nueva-categoria");
    const inputNombre = document.getElementById("nueva-categoria-nombre");
    if (formNueva) {
      formNueva.hidden = false;
      if (inputNombre) inputNombre.focus();
    }
  });
  grid.appendChild(btnCrear);
}

const formNuevaCategoria = document.getElementById("form-nueva-categoria");
const nuevaCategoriaNombre = document.getElementById("nueva-categoria-nombre");
const btnCancelarNuevaCategoria = document.getElementById("btn-cancelar-nueva-categoria");
const PALETA_NUEVAS_CATEGORIAS = ["#3498db", "#e67e22", "#9b59b6", "#1abc9c", "#e74c3c", "#f1c40f", "#2ecc71", "#e91e63"];

if (formNuevaCategoria) {
  formNuevaCategoria.addEventListener("submit", (e) => {
    e.preventDefault();
    const nombre = nuevaCategoriaNombre.value.trim();
    if (!nombre) return;
    const tipo = tipoActivo === "ingreso" ? "ingreso" : "gasto";
    const existe = obtenerCategorias(tipo).some((c) => c.id.toLowerCase() === nombre.toLowerCase());
    if (existe) {
      categoriaSeleccionada = nombre;
      nuevaCategoriaNombre.value = "";
      formNuevaCategoria.hidden = true;
      renderGridCategorias();
      return;
    }
    const color = PALETA_NUEVAS_CATEGORIAS[Math.floor(Math.random() * PALETA_NUEVAS_CATEGORIAS.length)];
    const btnGuardar = formNuevaCategoria.querySelector('button[type="submit"]');
    if (btnGuardar) btnGuardar.disabled = true;
    addDoc(collection(db, COLECCION_CATS), { tipo, nombre, icono: "⭐", color })
      .then(() => {
        categoriaSeleccionada = nombre;
        nuevaCategoriaNombre.value = "";
        formNuevaCategoria.hidden = true;
      })
      .catch((err) => {
        console.error("Error creando categoría:", err);
        alert("No se pudo crear la categoría. Revisa tu conexión e intenta de nuevo.");
      })
      .finally(() => {
        if (btnGuardar) btnGuardar.disabled = false;
      });
  });
}

if (btnCancelarNuevaCategoria) {
  btnCancelarNuevaCategoria.addEventListener("click", () => {
    nuevaCategoriaNombre.value = "";
    formNuevaCategoria.hidden = true;
  });
}

// ============================================================
// Cuentas (para saber en qué cuenta entra/sale cada movimiento y
// poder hacer transferencias entre ellas). El saldo de cada cuenta
// se calcula automáticamente sumando sus ingresos y restando sus
// gastos y transferencias, más un "ajuste manual" que se puede
// editar en cualquier momento desde la pestaña Cuentas (por ejemplo
// para cuadrarla con el saldo real del banco). Al editar el total a
// mano, ese ajuste se recalcula para que el saldo mostrado quede
// exactamente en el número que escribiste, y de ahí en adelante los
// movimientos nuevos lo siguen moviendo con normalidad.
// ============================================================

const PALETA_CUENTAS = ["#3498db", "#e67e22", "#9b59b6", "#1abc9c", "#e74c3c", "#f1c40f", "#2ecc71", "#e91e63", "#784e91", "#607d8b"];

let cuentasCache = [];
let unsubscribeCuentas = null;
let editandoCuentaId = null;

function suscribirCuentas() {
  if (unsubscribeCuentas) return;
  unsubscribeCuentas = onSnapshot(
    collection(db, COLECCION_CUENTAS),
    (snapshot) => {
      cuentasCache = snapshot.docs
        .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }))
        .sort((a, b) => (a.orden || 0) - (b.orden || 0));
      renderSelectoresCuenta();
      renderGridCuentas();
      // Las cuentas y los movimientos se suscriben por separado y pueden
      // llegar en cualquier orden: si los movimientos ya se pintaron antes
      // de que llegaran las cuentas, la columna Cuenta (y el origen/destino
      // de las transferencias) se quedaba mostrando "(cuenta eliminada)"
      // aunque la cuenta sí existiera. Volver a pintar la tabla aquí
      // corrige ese caso en cuanto llegan las cuentas.
      if (typeof renderTabla === "function") renderTabla();
    },
    (error) => {
      console.error("Error leyendo cuentas:", error);
    }
  );
}

function desuscribirCuentas() {
  if (unsubscribeCuentas) {
    unsubscribeCuentas();
    unsubscribeCuentas = null;
  }
  cuentasCache = [];
  editandoCuentaId = null;
}

function calcularSaldoCuenta(cuentaId) {
  const cuenta = cuentasCache.find((c) => c.id === cuentaId);
  const ajuste = cuenta ? Number(cuenta.ajusteManual) || 0 : 0;
  let neto = 0;
  movimientosCache.forEach((m) => {
    if (m.tipo === "ingreso" && m.cuentaId === cuentaId) neto += Number(m.monto) || 0;
    else if ((m.tipo === "gasto" || m.tipo === "prestamo") && m.cuentaId === cuentaId) neto -= Number(m.monto) || 0;
    else if (m.tipo === "transferencia") {
      if (m.cuentaOrigenId === cuentaId) neto -= Number(m.monto) || 0;
      if (m.cuentaDestinoId === cuentaId) neto += Number(m.monto) || 0;
    }
  });
  return ajuste + neto;
}

function nombreCuenta(cuentaId) {
  const cuenta = cuentasCache.find((c) => c.id === cuentaId);
  return cuenta ? cuenta.nombre : "(cuenta eliminada)";
}

function renderSelectoresCuenta() {
  const selects = [
    document.getElementById("mov-cuenta"),
    document.getElementById("mov-cuenta-origen"),
    document.getElementById("mov-cuenta-destino"),
  ];
  selects.forEach((select) => {
    if (!select) return;
    const anterior = select.value;
    select.innerHTML = "";
    if (cuentasCache.length === 0) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "Agrega una cuenta primero";
      select.appendChild(opt);
      select.disabled = true;
      return;
    }
    select.disabled = false;
    cuentasCache.forEach((cuenta) => {
      const opt = document.createElement("option");
      opt.value = cuenta.id;
      opt.textContent = cuenta.nombre;
      select.appendChild(opt);
    });
    if (cuentasCache.some((c) => c.id === anterior)) select.value = anterior;
  });
}

function actualizarPanelesCuentaPorTipo() {
  const panelSimple = document.getElementById("panel-cuenta-simple");
  const panelTransferencia = document.getElementById("panel-cuenta-transferencia");
  if (!panelSimple || !panelTransferencia) return;
  if (tipoActivo === "transferencia") {
    panelSimple.hidden = true;
    panelTransferencia.hidden = false;
  } else {
    panelSimple.hidden = false;
    panelTransferencia.hidden = true;
  }
}

function renderGridCuentas() {
  const grid = document.getElementById("grid-cuentas");
  const vacio = document.getElementById("cuentas-vacio");
  if (!grid || !vacio) return;

  const elPatrimonioTotal = document.getElementById("patrimonio-total-cuentas");
  if (elPatrimonioTotal) {
    const totalCuentas = cuentasCache.reduce((acc, c) => acc + calcularSaldoCuenta(c.id), 0);
    elPatrimonioTotal.textContent = formatoQ(totalCuentas);
  }

  vacio.hidden = cuentasCache.length > 0;
  grid.innerHTML = "";

  cuentasCache.forEach((cuenta) => {
    const card = document.createElement("div");
    card.className = "cuenta-card";
    card.style.setProperty("--cat-color", cuenta.color || "#784e91");

    if (editandoCuentaId === cuenta.id) {
      card.innerHTML = `
        <div class="cuenta-card-editar">
          <input type="text" class="controls campo-editar-nombre" value="${escaparHtml(cuenta.nombre)}" maxlength="30">
          <input type="number" class="controls campo-editar-saldo" value="${calcularSaldoCuenta(cuenta.id).toFixed(2)}" step="0.01">
          <div class="cuenta-card-editar-botones">
            <button type="button" class="botons btn-guardar-cuenta" data-id="${cuenta.id}">Guardar</button>
            <button type="button" class="btn-cancelar-chico btn-cancelar-edicion-cuenta">Cancelar</button>
          </div>
        </div>
      `;
    } else {
      card.innerHTML = `
        <div class="cuenta-card-info">
          <span class="cuenta-nombre">${escaparHtml(cuenta.nombre)}</span>
          <span class="cuenta-saldo">${formatoQ(calcularSaldoCuenta(cuenta.id))}</span>
        </div>
        <div class="cuenta-card-acciones">
          <button type="button" class="btn-cancelar-chico btn-editar-cuenta" data-id="${cuenta.id}">Editar</button>
          <button type="button" class="btn-eliminar btn-eliminar-cuenta" data-id="${cuenta.id}" title="Eliminar">&times;</button>
        </div>
      `;
    }
    grid.appendChild(card);
  });

  grid.querySelectorAll(".btn-editar-cuenta").forEach((btn) => {
    btn.addEventListener("click", () => {
      editandoCuentaId = btn.dataset.id;
      renderGridCuentas();
    });
  });

  grid.querySelectorAll(".btn-cancelar-edicion-cuenta").forEach((btn) => {
    btn.addEventListener("click", () => {
      editandoCuentaId = null;
      renderGridCuentas();
    });
  });

  grid.querySelectorAll(".btn-guardar-cuenta").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.id;
      const card = btn.closest(".cuenta-card");
      const nombre = card.querySelector(".campo-editar-nombre").value.trim();
      const nuevoSaldo = parseFloat(card.querySelector(".campo-editar-saldo").value);
      if (!nombre || isNaN(nuevoSaldo)) return;
      const cuenta = cuentasCache.find((c) => c.id === id);
      if (!cuenta) return;
      // El saldo calculado sin el ajuste actual (solo movimientos), para
      // recalcular el ajuste manual necesario y que el saldo quede
      // exactamente en el número que escribió.
      const saldoSoloMovimientos = calcularSaldoCuenta(id) - (Number(cuenta.ajusteManual) || 0);
      const nuevoAjuste = nuevoSaldo - saldoSoloMovimientos;
      btn.disabled = true;
      setDoc(doc(db, COLECCION_CUENTAS, id), { nombre, ajusteManual: nuevoAjuste }, { merge: true })
        .then(() => {
          editandoCuentaId = null;
        })
        .catch((err) => {
          console.error("Error actualizando cuenta:", err);
          alert("No se pudo actualizar la cuenta. Revisa tu conexión e intenta de nuevo.");
        })
        .finally(() => {
          btn.disabled = false;
        });
    });
  });

  grid.querySelectorAll(".btn-eliminar-cuenta").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.id;
      const enUso = movimientosCache.some(
        (m) => m.cuentaId === id || m.cuentaOrigenId === id || m.cuentaDestinoId === id
      );
      if (enUso) {
        alert("Esta cuenta tiene movimientos registrados. Elimina o reasigna esos movimientos antes de borrar la cuenta.");
        return;
      }
      if (!confirm("¿Eliminar esta cuenta?")) return;
      btn.disabled = true;
      deleteDoc(doc(db, COLECCION_CUENTAS, id)).catch((err) => {
        console.error("Error eliminando cuenta:", err);
        alert("No se pudo eliminar la cuenta. Revisa tu conexión e intenta de nuevo.");
        btn.disabled = false;
      });
    });
  });
}

const btnNuevaCuenta = document.getElementById("btn-nueva-cuenta");
const formNuevaCuenta = document.getElementById("form-nueva-cuenta");
const nuevaCuentaNombre = document.getElementById("nueva-cuenta-nombre");
const nuevaCuentaSaldo = document.getElementById("nueva-cuenta-saldo");
const btnCancelarNuevaCuenta = document.getElementById("btn-cancelar-nueva-cuenta");

if (btnNuevaCuenta) {
  btnNuevaCuenta.addEventListener("click", () => {
    formNuevaCuenta.hidden = false;
    nuevaCuentaNombre.focus();
  });
}

if (btnCancelarNuevaCuenta) {
  btnCancelarNuevaCuenta.addEventListener("click", () => {
    formNuevaCuenta.reset();
    formNuevaCuenta.hidden = true;
  });
}

if (formNuevaCuenta) {
  formNuevaCuenta.addEventListener("submit", (e) => {
    e.preventDefault();
    const nombre = nuevaCuentaNombre.value.trim();
    if (!nombre) return;
    const saldoInicial = parseFloat(nuevaCuentaSaldo.value);
    const color = PALETA_CUENTAS[cuentasCache.length % PALETA_CUENTAS.length];
    const btnGuardar = formNuevaCuenta.querySelector('button[type="submit"]');
    if (btnGuardar) btnGuardar.disabled = true;
    addDoc(collection(db, COLECCION_CUENTAS), {
      nombre,
      color,
      ajusteManual: isNaN(saldoInicial) ? 0 : saldoInicial,
      orden: cuentasCache.length,
    })
      .then(() => {
        formNuevaCuenta.reset();
        formNuevaCuenta.hidden = true;
      })
      .catch((err) => {
        console.error("Error creando cuenta:", err);
        alert("No se pudo crear la cuenta. Revisa tu conexión e intenta de nuevo.");
      })
      .finally(() => {
        if (btnGuardar) btnGuardar.disabled = false;
      });
  });
}

// ---------- Nav de vistas (Movimientos / Cuentas) ----------
const tabsVista = document.querySelectorAll(".tab-vista");
const vistaMovimientos = document.getElementById("vista-movimientos");
const vistaCuentas = document.getElementById("vista-cuentas");

tabsVista.forEach((btn) => {
  btn.addEventListener("click", () => {
    tabsVista.forEach((b) => b.classList.remove("activo"));
    btn.classList.add("activo");
    const vista = btn.dataset.vista;
    if (vistaMovimientos) vistaMovimientos.hidden = vista !== "movimientos";
    if (vistaCuentas) vistaCuentas.hidden = vista !== "cuentas";
    if (vista === "cuentas") renderGridCuentas();
  });
});

// ============================================================
// Migración de datos antiguos: los movimientos sembrados antes de
// que existiera este sistema de categorías con ícono usaban
// "Fijo/Variable/Ahorro/Otro" en el campo categoria. Esta función
// corre UNA sola vez y los ajusta a los nombres de categoría reales
// (que ya vivían en el campo "concepto" para los gastos históricos).
// ============================================================

const MAPEO_MIGRACION_CATEGORIAS = {
  "Salud/Seguros": "Salud",
  "Ingresos del mes": "Otros",
  "Interés Letty (pago 1 sep)": "Interés",
  "Préstamo a Letty (saldo activo, 1.5%/mes)": "Préstamo",
};

async function migrarCategoriasLegacySiHaceFalta() {
  try {
    const metaRef = doc(db, "meta", "estado");
    const metaSnap = await getDoc(metaRef);
    if (metaSnap.exists() && metaSnap.data().categoriasMigradas) return;

    const nombresGastoValidos = new Set(GASTO_CATEGORIAS.map((c) => c.id));
    const todos = await getDocs(collection(db, COLECCION_MOVS));
    const lote = writeBatch(db);
    let cambios = 0;

    todos.forEach((docSnap) => {
      const m = docSnap.data();
      let nuevaCategoria = null;
      if (Object.prototype.hasOwnProperty.call(MAPEO_MIGRACION_CATEGORIAS, m.concepto)) {
        nuevaCategoria = MAPEO_MIGRACION_CATEGORIAS[m.concepto];
      } else if (
        ["Fijo", "Variable", "Ahorro", "Otro"].includes(m.categoria) &&
        nombresGastoValidos.has(m.concepto)
      ) {
        nuevaCategoria = m.concepto;
      }
      if (nuevaCategoria && nuevaCategoria !== m.categoria) {
        lote.update(doc(db, COLECCION_MOVS, docSnap.id), { categoria: nuevaCategoria });
        cambios++;
      }
    });

    if (cambios > 0) await lote.commit();
    await setDoc(metaRef, { categoriasMigradas: true }, { merge: true });
  } catch (err) {
    console.error("Error migrando categorías antiguas:", err);
  }
}

// ============================================================
// Migración de cuentas: los movimientos de ingreso/gasto guardados
// antes de que existiera el sistema de cuentas no tienen cuentaId.
// Esta función corre UNA sola vez, crea una cuenta "General" (si
// todavía no existe ninguna cuenta) y le asigna esos movimientos
// antiguos, para que no queden huérfanos.
// ============================================================

async function migrarCuentasLegacySiHaceFalta() {
  try {
    const metaRef = doc(db, "meta", "estado");
    const metaSnap = await getDoc(metaRef);
    if (metaSnap.exists() && metaSnap.data().cuentasMigradas) return;

    const todosMovs = await getDocs(collection(db, COLECCION_MOVS));
    const sinCuenta = todosMovs.docs.filter((docSnap) => {
      const m = docSnap.data();
      return (m.tipo === "ingreso" || m.tipo === "gasto") && !m.cuentaId;
    });

    if (sinCuenta.length > 0) {
      const cuentasExistentes = await getDocs(query(collection(db, COLECCION_CUENTAS), limit(1)));
      let cuentaGeneralId;
      if (!cuentasExistentes.empty) {
        cuentaGeneralId = cuentasExistentes.docs[0].id;
      } else {
        const nuevaRef = doc(collection(db, COLECCION_CUENTAS));
        await setDoc(nuevaRef, { nombre: "General", color: "#784e91", ajusteManual: 0, orden: 0 });
        cuentaGeneralId = nuevaRef.id;
      }
      const lote = writeBatch(db);
      sinCuenta.forEach((docSnap) => {
        lote.update(doc(db, COLECCION_MOVS, docSnap.id), { cuentaId: cuentaGeneralId });
      });
      await lote.commit();
    }

    await setDoc(metaRef, { cuentasMigradas: true }, { merge: true });
  } catch (err) {
    console.error("Error migrando cuentas antiguas:", err);
  }
}

// ============================================================
// Datos históricos (ene–sep 2026) tomados del resumen financiero
// previo. Se cargan UNA sola vez en Firestore, solo si todavía no
// hay ningún movimiento guardado — así no pisa nada que Marvin ya
// haya capturado a mano, ni se repite en cada dispositivo nuevo.
// Nota: como el resumen original solo traía totales por mes y
// categoría (no el día exacto de cada gasto), cada movimiento se
// fecha el día 1 de su mes correspondiente — es una aproximación,
// no la fecha real de la transacción.
// ============================================================
function construirSemillaHistorica() {
  const fechasMes = [
    "2026-01-01", "2026-02-01", "2026-03-01", "2026-04-01", "2026-05-01",
    "2026-06-01", "2026-07-01", "2026-08-01", "2026-09-01",
  ];

  // Gasto total por categoría y mes (ene–sep), igual que en el
  // resumen financiero: cada valor es el total de esa categoría
  // en ese mes.
  const categoriasHist = [
    { nombre: "Regalos",        data: [425, 40, 500, 1300, 8041, 450, 2280, 290, 0] },
    { nombre: "Tecnología",     data: [110, 110, 0, 0, 0, 4000, 0, 2500, 0] },
    { nombre: "Alimentación",   data: [155, 335, 210, 0, 103, 971.5, 748, 817, 0] },
    { nombre: "Oaca",           data: [50, 0, 720, 250, 0, 258, 314, 1359, 0] },
    { nombre: "Servicio Claro", data: [316, 0, 250, 0, 0, 415, 318, 641, 0] },
    { nombre: "Salud",          data: [205, 205, 205, 205, 205, 205, 205, 205, 0] },
    { nombre: "Plataforma",     data: [0, 0, 60, 0, 0, 497, 335, 154, 52] },
    { nombre: "Ocio",           data: [0, 825, 0, 0, 0, 0, 0, 0, 0] },
    { nombre: "Luz",            data: [0, 0, 0, 200, 0, 200, 200, 200, 0] },
    { nombre: "Otros",          data: [600, 0, 0, 0, 0, 0, 0, 100, 0] },
    { nombre: "Educación",      data: [400, 0, 150, 0, 0, 100, 0, 0, 0] },
    { nombre: "Ropa",           data: [0, 0, 0, 0, 0, 130, 350, 0, 0] },
    { nombre: "Discos",         data: [175, 0, 0, 0, 0, 0, 0, 175, 0] },
    { nombre: "Despensa",       data: [0, 0, 0, 0, 0, 91, 0, 143, 0] },
    { nombre: "Transporte",     data: [0, 0, 0, 0, 0, 55, 82, 85, 0] },
  ];

  // Ingresos totales del mes (abril no estaba registrado en el
  // resumen original, así que no se incluye).
  const ingresosMes = [5613, 7166, 2983, null, 4870, 6134, 10544, 6340, null];

  const semilla = [];

  categoriasHist.forEach((cat) => {
    cat.data.forEach((valor, i) => {
      if (valor > 0) {
        semilla.push({
          tipo: "gasto",
          concepto: cat.nombre,
          monto: valor,
          fecha: fechasMes[i],
          categoria: cat.nombre,
        });
      }
    });
  });

  ingresosMes.forEach((valor, i) => {
    if (valor) {
      semilla.push({
        tipo: "ingreso",
        concepto: "Ingresos del mes",
        monto: valor,
        fecha: fechasMes[i],
        categoria: "Otros",
      });
    }
  });

  // Pago de Letty del 1 de septiembre: Q225 de interés es ingreso
  // real; el capital (Q5,000) no se cuenta como ingreso porque es
  // solo el retorno de dinero ya prestado, no ganancia.
  semilla.push({
    tipo: "ingreso",
    concepto: "Interés Letty (pago 1 sep)",
    monto: 225,
    fecha: "2026-09-01",
    categoria: "Interés",
  });

  // Saldo activo del préstamo a Letty después del pago del 1 de
  // septiembre (bajó de Q15,000 a Q10,000).
  semilla.push({
    tipo: "prestamo",
    concepto: "Préstamo a Letty (saldo activo, 1.5%/mes)",
    monto: 10000,
    fecha: "2026-09-01",
    categoria: "Préstamo",
  });

  return semilla;
}

async function sembrarDatosHistoricosSiHaceFalta() {
  try {
    const metaRef = doc(db, "meta", "estado");
    const metaSnap = await getDoc(metaRef);
    if (metaSnap.exists() && metaSnap.data().sembrado) return;

    const primerDoc = await getDocs(query(collection(db, COLECCION_MOVS), limit(1)));
    if (!primerDoc.empty) {
      await setDoc(metaRef, { sembrado: true }, { merge: true });
      return;
    }

    const semilla = construirSemillaHistorica();
    const lote = writeBatch(db);
    semilla.forEach((mov) => {
      const ref = doc(collection(db, COLECCION_MOVS));
      lote.set(ref, mov);
    });
    lote.set(metaRef, { sembrado: true }, { merge: true });
    await lote.commit();
  } catch (err) {
    console.error("Error sembrando datos históricos:", err);
  }
}

// ============================================================
// Importación de datos precisos (Excel real de Marvin): 186 gastos,
// 33 ingresos y 11 transferencias entre el 1 de enero y el 2 de
// septiembre de 2026, con cuenta y fecha exactas. Reemplaza los
// datos históricos aproximados (que se estimaban por mes, sin cuenta)
// y crea las cuentas reales (Banrural, BI, Nexa, Efectivo) con el
// saldo que tenían antes del 1 de enero de 2026 como ajuste manual,
// para que el saldo final de cada una quede exacto. Corre UNA sola vez.
// ============================================================

const CUENTAS_INICIALES_2026 = [
  { clave: "banrural", nombre: "Banrural", color: "#2ecc71", ajusteManual: 4092, orden: 0 },
  { clave: "bi", nombre: "BI", color: "#3498db", ajusteManual: 3342.5, orden: 1 },
  { clave: "nexa", nombre: "Nexa", color: "#9b59b6", ajusteManual: 408, orden: 2 },
  { clave: "efectivo", nombre: "Efectivo", color: "#1abc9c", ajusteManual: 191, orden: 3 },
];

// Cada fila: [categoría, monto, fecha, concepto, claveCuenta]
const GASTOS_INICIALES_2026 = [
  ["Alimentación",10,"2026-09-02","Alimentación","efectivo"],
  ["Alimentación",30,"2026-09-02","Alimentación","efectivo"],
  ["Servicio Claro",35,"2026-09-02","Servicio Claro","efectivo"],
  ["Alimentación",76,"2026-09-02","Mcdonald's","banrural"],
  ["Alimentación",45,"2026-09-01","Mcdonald's","banrural"],
  ["Tecnología",265,"2026-09-01","Mouse","bi"],
  ["Plataforma",52,"2026-09-01","Prime Video","banrural"],
  ["Servicio Claro",250,"2026-08-31","Servicio Claro","bi"],
  ["Alimentación",77,"2026-08-28","Alimentación","bi"],
  ["Alimentación",30,"2026-08-28","Alimentación","banrural"],
  ["Alimentación",43,"2026-08-28","Subway","banrural"],
  ["Tecnología",160,"2026-08-28","Claude","bi"],
  ["Tecnología",1500,"2026-08-27","Tecnología","banrural"],
  ["Salud",205,"2026-08-27","Seguro","bi"],
  ["Transporte",25,"2026-08-24","Transporte","efectivo"],
  ["Tecnología",100,"2026-08-24","Tecnología","banrural"],
  ["Alimentación",57,"2026-08-24","Alimentación","banrural"],
  ["Transporte",60,"2026-08-22","Transporte","efectivo"],
  ["Oaca",800,"2026-08-21","POKÉMON primer pago segundo pago es igusl a 800","bi"],
  ["Alimentación",115,"2026-08-20","Alimentación","banrural"],
  ["Tecnología",47,"2026-08-20","Tecnología","banrural"],
  ["Despensa",93,"2026-08-20","Despensa","banrural"],
  ["Servicio Claro",65,"2026-08-20","Servicio Claro","bi"],
  ["Despensa",50,"2026-08-20","Dolar","banrural"],
  ["Préstamo",100,"2026-08-20","Abner","banrural"],
  ["Regalos",290,"2026-08-20","Daniela","banrural"],
  ["Tecnología",446,"2026-08-20","Mouse","banrural"],
  ["Alimentación",55,"2026-08-19","Alimentación","banrural"],
  ["Luz",200,"2026-08-19","Luz","banrural"],
  ["Discos",175,"2026-08-15","Discos","bi"],
  ["Préstamo",200,"2026-08-14","Abner","banrural"],
  ["Alimentación",109,"2026-08-14","Alimentación","banrural"],
  ["Tecnología",47,"2026-08-14","Tecnología","banrural"],
  ["Alimentación",110,"2026-08-14","Gogreen","banrural"],
  ["Otros",100,"2026-08-09","Otros","efectivo"],
  ["Servicio Claro",10,"2026-08-09","Servicio Claro","bi"],
  ["Oaca",85,"2026-08-09","Fornite","bi"],
  ["Plataforma",107,"2026-08-09","Netflix","bi"],
  ["Alimentación",77,"2026-08-09","Burger","bi"],
  ["Servicio Claro",65,"2026-08-09","Servicio Claro","banrural"],
  ["Oaca",195,"2026-08-09","Pokémon","banrural"],
  ["Oaca",46,"2026-08-09","Cine","banrural"],
  ["Alimentación",69,"2026-08-09","Alimentación","banrural"],
  ["Plataforma",47,"2026-08-09","Paramount","banrural"],
  ["Alimentación",30,"2026-08-09","Alimentación","banrural"],
  ["Tecnología",200,"2026-08-09","Medidor Wats","banrural"],
  ["Oaca",193,"2026-08-09","Cine","banrural"],
  ["Servicio Claro",251,"2026-08-03","Servicio Claro","bi"],
  ["Oaca",40,"2026-08-01","Oaca","banrural"],
  ["Alimentación",45,"2026-08-01","Subway","banrural"],
  ["Alimentación",15,"2026-07-31","Alimentación","efectivo"],
  ["Alimentación",41,"2026-07-29","Alimentación","bi"],
  ["Plataforma",15,"2026-07-29","Plataforma","nexa"],
  ["Transporte",5,"2026-07-29","Transporte","banrural"],
  ["Plataforma",90,"2026-07-29","Disney","banrural"],
  ["Oaca",108,"2026-07-29","Cine","banrural"],
  ["Transporte",41,"2026-07-29","Uber","banrural"],
  ["Plataforma",50,"2026-07-29","Prime Video","banrural"],
  ["Alimentación",40,"2026-07-29","Alimentación","bi"],
  ["Alimentación",30,"2026-07-29","Mcdonald's","efectivo"],
  ["Regalos",950,"2026-07-27","Compras TEMU","banrural"],
  ["Salud",205,"2026-07-27","Seguro","bi"],
  ["Transporte",6,"2026-07-25","Transporte","banrural"],
  ["Alimentación",84,"2026-07-25","Alimentación","bi"],
  ["Alimentación",67,"2026-07-25","Alimentación","bi"],
  ["Alimentación",10,"2026-07-25","TiendaDeBarrio","efectivo"],
  ["Alimentación",45,"2026-07-25","Alimentación","efectivo"],
  ["Regalos",30,"2026-07-25","EnvíoCD","efectivo"],
  ["Luz",200,"2026-07-25","Luz","efectivo"],
  ["Alimentación",20,"2026-07-23","Café","efectivo"],
  ["Ropa",350,"2026-07-23","Playeras","efectivo"],
  ["Regalos",250,"2026-07-23","TecladoRegaloParaMarleny","bi"],
  ["Regalos",330,"2026-07-23","DiscoDaftPunk","bi"],
  ["Regalos",400,"2026-07-21","Mio","bi"],
  ["Regalos",110,"2026-07-21","Regalos","banrural"],
  ["Alimentación",23,"2026-07-20","Alimentación","banrural"],
  ["Transporte",5,"2026-07-18","Transporte","banrural"],
  ["Oaca",45,"2026-07-18","POKÉMON","efectivo"],
  ["Alimentación",20,"2026-07-18","Comida","efectivo"],
  ["Alimentación",15,"2026-07-17","Tienda","efectivo"],
  ["Alimentación",10,"2026-07-17","Granizada","efectivo"],
  ["Alimentación",25,"2026-07-17","Pupusas","efectivo"],
  ["Servicio Claro",65,"2026-07-17","Servicio Claro","banrural"],
  ["Alimentación",35,"2026-07-15","Mcdonald's","banrural"],
  ["Regalos",210,"2026-07-15","Daniela Regalo","banrural"],
  ["Alimentación",15,"2026-07-11","Alimentación","efectivo"],
  ["Alimentación",45,"2026-07-11","Pollo granjero","efectivo"],
  ["Alimentación",25,"2026-07-11","Pupusas","efectivo"],
  ["Plataforma",80,"2026-07-09","Fornite","bi"],
  ["Plataforma",100,"2026-07-09","Netflix","bi"],
  ["Alimentación",33,"2026-07-09","Cafee","bi"],
  ["Oaca",121,"2026-07-09","Cine","bi"],
  ["Alimentación",45,"2026-07-09","Pizza","banrural"],
  ["Servicio Claro",253,"2026-07-05","Servicio Claro","bi"],
  ["Préstamo",40,"2026-07-04","Relojes","efectivo"],
  ["Oaca",40,"2026-07-04","Juego steam","banrural"],
  ["Alimentación",20,"2026-07-04","Alimentación","efectivo"],
  ["Transporte",25,"2026-07-04","Transporte","efectivo"],
  ["Alimentación",60,"2026-07-04","Mcdonald's","banrural"],
  ["Alimentación",25,"2026-07-02","Alimentación","efectivo"],
  ["Oaca",7,"2026-06-30","Vpn","banrural"],
  ["Servicio Claro",65,"2026-06-30","Servicio Claro","banrural"],
  ["Alimentación",25,"2026-06-30","Alimentación","efectivo"],
  ["Transporte",30,"2026-06-30","Transporte","banrural"],
  ["Oaca",201,"2026-06-29","Videojuego Mitad","nexa"],
  ["Plataforma",165,"2026-06-29","Claude","bi"],
  ["Alimentación",75,"2026-06-29","Café frío","banrural"],
  ["Tecnología",4000,"2026-06-29","Laptop","bi"],
  ["Salud",205,"2026-06-27","Seguro","bi"],
  ["Alimentación",35,"2026-06-25","Taco Bell","banrural"],
  ["Alimentación",40,"2026-06-25","Pizza","banrural"],
  ["Préstamo",70,"2026-06-25","Documentos Mynor","banrural"],
  ["Alimentación",64,"2026-06-23","Alimentación","banrural"],
  ["Transporte",20,"2026-06-23","Transporte","banrural"],
  ["Despensa",91,"2026-06-23","Despensa","banrural"],
  ["Alimentación",30,"2026-06-23","Alimentación","efectivo"],
  ["Transporte",5,"2026-06-20","Transporte","efectivo"],
  ["Alimentación",20,"2026-06-20","Alimentación","efectivo"],
  ["Alimentación",30,"2026-06-20","Pollo granjero","efectivo"],
  ["Alimentación",30,"2026-06-19","Alimentación","efectivo"],
  ["Alimentación",50,"2026-06-19","Alimentación","efectivo"],
  ["Alimentación",45,"2026-06-19","Alimentación","bi"],
  ["Préstamo",64,"2026-06-17","Baterías Mynor","banrural"],
  ["Alimentación",56,"2026-06-17","Alimentación","banrural"],
  ["Préstamo",100,"2026-06-17","Jacky","banrural"],
  ["Alimentación",42,"2026-06-16","Granjero","efectivo"],
  ["Oaca",50,"2026-06-16","Mangateca Disco abono","bi"],
  ["Plataforma",285,"2026-06-16","Office 365","bi"],
  ["Luz",200,"2026-06-15","Luz","efectivo"],
  ["Plataforma",47,"2026-06-15","Paramount","banrural"],
  ["Préstamo",1123,"2026-06-15","Relojes","bi"],
  ["Servicio Claro",65,"2026-06-13","Saldo","banrural"],
  ["Alimentación",72,"2026-06-13","Gauchitos","banrural"],
  ["Alimentación",44,"2026-06-13","Alimentación","banrural"],
  ["Ropa",130,"2026-06-13","Ropa","banrural"],
  ["Alimentación",38.5,"2026-06-11","Alimentación","bi"],
  ["Servicio Claro",285,"2026-06-09","Servicio Claro","bi"],
  ["Préstamo",100,"2026-06-06","Ale","bi"],
  ["Préstamo",335,"2026-06-05","Préstamo","efectivo"],
  ["Alimentación",75,"2026-06-05","Alimentación","bi"],
  ["Alimentación",200,"2026-06-02","Comida","efectivo"],
  ["Educación",100,"2026-06-02","Ahorro","efectivo"],
  ["Regalos",450,"2026-06-02","Álbum","efectivo"],
  ["Salud",205,"2026-05-27","Seguro","bi"],
  ["Regalos",8000,"2026-05-26","Celular","bi"],
  ["Alimentación",103,"2026-05-18","Alimentación","nexa"],
  ["Regalos",41,"2026-05-18","Regalos","nexa"],
  ["Salud",205,"2026-04-27","Seguro","bi"],
  ["Oaca",250,"2026-04-25","poke","bi"],
  ["Regalos",300,"2026-04-18","VOLANTE","efectivo"],
  ["Luz",200,"2026-04-18","Luz","efectivo"],
  ["Regalos",1000,"2026-04-03","Regalos","efectivo"],
  ["Salud",205,"2026-03-27","Seguro","bi"],
  ["Alimentación",60,"2026-03-21","Alimentación","efectivo"],
  ["Regalos",120,"2026-03-21","Regalos","bi"],
  ["Alimentación",60,"2026-03-21","Alimentación","bi"],
  ["Regalos",380,"2026-03-21","Regalos","bi"],
  ["Educación",150,"2026-03-14","Educación","bi"],
  ["Alimentación",90,"2026-03-08","Alimentación","bi"],
  ["Servicio Claro",250,"2026-03-05","Servicio Claro","bi"],
  ["Oaca",720,"2026-03-02","Oaca","bi"],
  ["Plataforma",60,"2026-03-01","Plataforma","bi"],
  ["Ocio",75,"2026-02-27","Ocio","bi"],
  ["Ocio",250,"2026-02-27","Ocio","bi"],
  ["Salud",205,"2026-02-27","Seguro","bi"],
  ["Alimentación",255,"2026-02-21","Alimentación","bi"],
  ["Ocio",500,"2026-02-19","Ocio","bi"],
  ["Tecnología",50,"2026-02-17","Tecnología","bi"],
  ["Regalos",40,"2026-02-14","Regalos","efectivo"],
  ["Tecnología",60,"2026-02-14","Tecnología","efectivo"],
  ["Alimentación",80,"2026-02-13","Alimentación","bi"],
  ["Salud",205,"2026-01-27","Seguro","bi"],
  ["Préstamo",3000,"2026-01-24","Marleny","bi"],
  ["Alimentación",40,"2026-01-18","Alimentación","bi"],
  ["Otros",500,"2026-01-17","Arturo","bi"],
  ["Servicio Claro",60,"2026-01-14","Servicio Claro","bi"],
  ["Tecnología",110,"2026-01-13","Tintas","bi"],
  ["Discos",175,"2026-01-13","Discos","bi"],
  ["Regalos",150,"2026-01-11","Regalos","efectivo"],
  ["Alimentación",50,"2026-01-11","Alimentación","efectivo"],
  ["Otros",100,"2026-01-08","Otros","efectivo"],
  ["Educación",400,"2026-01-08","Educación","bi"],
  ["Servicio Claro",256,"2026-01-07","Servicio Claro","bi"],
  ["Oaca",50,"2026-01-03","Oaca","efectivo"],
  ["Regalos",275,"2026-01-03","Discos","efectivo"],
  ["Alimentación",65,"2026-01-01","Alimentación","efectivo"],
];

const INGRESOS_INICIALES_2026 = [
  ["Préstamo",5000,"2026-09-01","Letty","banrural"],
  ["Interés",225,"2026-09-01","Interés","banrural"],
  ["Salario",2870,"2026-08-31","Salario","bi"],
  ["Salario",600,"2026-08-28","Salario","bi"],
  ["Salario",2870,"2026-08-14","Salario","bi"],
  ["Salario",2870,"2026-07-30","Salario","bi"],
  ["Ventas",225,"2026-07-25","Ventas","banrural"],
  ["Ventas",220,"2026-07-23","Ventas","banrural"],
  ["Interés",225,"2026-07-19","Préstamo Letty","banrural"],
  ["Ventas",150,"2026-07-15","VentasPersonales","banrural"],
  ["Salario",2870,"2026-07-15","Salario","bi"],
  ["Salario",662,"2026-07-14","Artes","bi"],
  ["Salario",3322,"2026-07-11","Bono 14","bi"],
  ["Préstamo",100,"2026-07-09","Devolución de cine","banrural"],
  ["Salario",2867,"2026-06-28","Salario","bi"],
  ["Préstamo",100,"2026-06-23","Préstamo","efectivo"],
  ["Préstamo",20000,"2026-06-17","Letty","banrural"],
  ["Regalo",100,"2026-06-14","Ale","bi"],
  ["Interés",300,"2026-06-13","Lety","banrural"],
  ["Salario",2867,"2026-06-13","Salario","bi"],
  ["Regalo",2000,"2026-05-26","Regalo","efectivo"],
  ["Salario",2870,"2026-05-16","Salario","bi"],
  ["Salario",2383,"2026-03-14","Salario","bi"],
  ["Salario",600,"2026-03-05","Salario","bi"],
  ["Salario",2383,"2026-02-28","Salario","bi"],
  ["Salario",1000,"2026-02-27","Salario","bi"],
  ["Interés",800,"2026-02-19","Interés","bi"],
  ["Salario",2383,"2026-02-14","Salario","bi"],
  ["Salario",600,"2026-02-03","Salario","bi"],
  ["Salario",2330,"2026-01-31","Salario","bi"],
  ["Salario",2383,"2026-01-17","Salario","bi"],
  ["Salario",600,"2026-01-06","Salario","bi"],
  ["Ventas",300,"2026-01-03","Pokémon","bi"],
];

// Cada fila: [monto, fecha, concepto, claveCuentaOrigen, claveCuentaDestino]
const TRANSFERENCIAS_INICIALES_2026 = [
  [200,"2026-09-02","Transferencia","banrural","efectivo"],
  [90,"2026-08-21","Little","banrural","efectivo"],
  [200,"2026-08-14","Transferencia","banrural","efectivo"],
  [200,"2026-08-09","Otros","bi","efectivo"],
  [400,"2026-07-25","Transferencia","banrural","efectivo"],
  [646,"2026-07-14","Transferencia","bi","efectivo"],
  [500,"2026-06-30","Mio","banrural","efectivo"],
  [2000,"2026-06-30","Relojes ya devuelto","banrural","bi"],
  [100,"2026-06-16","Mio","efectivo","banrural"],
  [2000,"2026-06-16","Mynor","bi","banrural"],
  [850,"2026-02-13","Transferencia","bi","efectivo"],
];

async function importarDatosPrecisosSiHaceFalta() {
  try {
    const metaRef = doc(db, "meta", "estado");
    const metaSnap = await getDoc(metaRef);
    if (metaSnap.exists() && metaSnap.data().datosPrecisos2026Importados) return;

    // 1. Borra los movimientos y cuentas existentes (los aproximados /
    // migrados automáticamente), para reemplazarlos por los datos reales.
    const movsViejos = await getDocs(collection(db, COLECCION_MOVS));
    const cuentasViejas = await getDocs(collection(db, COLECCION_CUENTAS));
    const paraBorrar = [
      ...movsViejos.docs.map((d) => doc(db, COLECCION_MOVS, d.id)),
      ...cuentasViejas.docs.map((d) => doc(db, COLECCION_CUENTAS, d.id)),
    ];
    for (let i = 0; i < paraBorrar.length; i += 400) {
      const lote = writeBatch(db);
      paraBorrar.slice(i, i + 400).forEach((ref) => lote.delete(ref));
      await lote.commit();
    }

    // 2. Crea las cuentas reales con su saldo inicial (antes del 1 de enero
    // de 2026) como ajuste manual.
    const idPorClave = {};
    for (const cuenta of CUENTAS_INICIALES_2026) {
      const ref = doc(collection(db, COLECCION_CUENTAS));
      await setDoc(ref, {
        nombre: cuenta.nombre,
        color: cuenta.color,
        ajusteManual: cuenta.ajusteManual,
        orden: cuenta.orden,
      });
      idPorClave[cuenta.clave] = ref.id;
    }

    // 3. Arma los 230 movimientos reales con el id de cuenta ya creado.
    const nuevosMovs = [];
    GASTOS_INICIALES_2026.forEach(([categoria, monto, fecha, concepto, claveCuenta]) => {
      nuevosMovs.push({ tipo: "gasto", categoria, monto, fecha, concepto, cuentaId: idPorClave[claveCuenta] });
    });
    INGRESOS_INICIALES_2026.forEach(([categoria, monto, fecha, concepto, claveCuenta]) => {
      nuevosMovs.push({ tipo: "ingreso", categoria, monto, fecha, concepto, cuentaId: idPorClave[claveCuenta] });
    });
    TRANSFERENCIAS_INICIALES_2026.forEach(([monto, fecha, concepto, claveOrigen, claveDestino]) => {
      nuevosMovs.push({
        tipo: "transferencia",
        monto,
        fecha,
        concepto,
        cuentaOrigenId: idPorClave[claveOrigen],
        cuentaDestinoId: idPorClave[claveDestino],
      });
    });

    for (let i = 0; i < nuevosMovs.length; i += 400) {
      const lote = writeBatch(db);
      nuevosMovs.slice(i, i + 400).forEach((mov) => {
        const ref = doc(collection(db, COLECCION_MOVS));
        lote.set(ref, mov);
      });
      await lote.commit();
    }

    await setDoc(metaRef, { datosPrecisos2026Importados: true, sembrado: true, cuentasMigradas: true }, { merge: true });
  } catch (err) {
    console.error("Error importando datos precisos:", err);
  }
}

// ============================================================
// App de movimientos (ingresos / gastos / préstamos)
// ============================================================

// Fecha/mes de "hoy" usando la hora LOCAL (no UTC). new Date().toISOString()
// siempre convierte a UTC, y Guatemala está en UTC-6: cualquier hora después
// de las 6:00 p.m. local ya cae en el día (o mes, a fin de mes) siguiente en
// UTC, lo que adelantaba las fechas por defecto. Estas dos funciones arman
// el string "YYYY-MM-DD" / "YYYY-MM" a partir de los componentes locales del
// Date, para que "hoy" sea siempre el día real del usuario.
function fechaLocalISO(d = new Date()) {
  const anio = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  const dia = String(d.getDate()).padStart(2, "0");
  return `${anio}-${mes}-${dia}`;
}

function mesLocalISO(d = new Date()) {
  const anio = d.getFullYear();
  const mes = String(d.getMonth() + 1).padStart(2, "0");
  return `${anio}-${mes}`;
}

const tabsTipo = document.querySelectorAll(".tab-tipo");
const formMovimiento = document.getElementById("form-movimiento");
const movConcepto = document.getElementById("mov-concepto");
const movMonto = document.getElementById("mov-monto");
const movFecha = document.getElementById("mov-fecha");
const tablaCuerpo = document.getElementById("tabla-cuerpo");
const tablaVacio = document.getElementById("tabla-vacio");
const btnGuardarMovimiento = document.getElementById("btn-guardar-movimiento");
const btnCancelarEdicionMov = document.getElementById("btn-cancelar-edicion-mov");
const tabsFiltroTipo = document.querySelectorAll(".tab-filtro-tipo");
const tabsFiltroFecha = document.querySelectorAll(".tab-filtro-fecha");
const filtroFechaInputContainer = document.getElementById("filtro-fecha-input-container");

let tipoActivo = "ingreso";
let movimientosCache = [];
let unsubscribeMovs = null;
let editandoMovId = null;
let tipoFiltroTabla = "todos";
let periodoFiltroTabla = "todo";
let busquedaMovimientos = "";

// fecha de hoy por defecto
movFecha.value = fechaLocalISO();

tabsTipo.forEach((btn) => {
  btn.addEventListener("click", () => {
    tabsTipo.forEach((b) => b.classList.remove("activo"));
    btn.classList.add("activo");
    tipoActivo = btn.dataset.tipo;
    categoriaSeleccionada = tipoActivo === "prestamo" ? "Préstamo" : "";
    renderGridCategorias();
    actualizarPanelesCuentaPorTipo();
  });
});

// ============================================================
// Filtros de la tabla de movimientos: por tipo (todos / ingresos /
// gastos / préstamos / transferencias) y por un rango de fecha
// general (día / semana / mes / año), compartido entre esas
// categorías. Solo afectan lo que se ve en la tabla de abajo; los
// totales, gráficas y proyección de arriba siguen mostrando todos
// los movimientos.
// ============================================================

function crearInputFiltroFecha(tipo) {
  if (!filtroFechaInputContainer) return;
  if (tipo === "todo") {
    filtroFechaInputContainer.innerHTML = "";
    return;
  }
  const hoy = new Date();
  if (tipo === "dia") {
    filtroFechaInputContainer.innerHTML = '<input type="date" id="filtro-fecha-valor" class="controls">';
  } else if (tipo === "semana") {
    filtroFechaInputContainer.innerHTML = '<input type="week" id="filtro-fecha-valor" class="controls">';
  } else if (tipo === "mes") {
    filtroFechaInputContainer.innerHTML = '<input type="month" id="filtro-fecha-valor" class="controls">';
  } else {
    filtroFechaInputContainer.innerHTML = '<input type="number" id="filtro-fecha-valor" class="controls" min="2000" max="2100" step="1">';
  }
  const input = document.getElementById("filtro-fecha-valor");
  if (!input) return;
  if (tipo === "dia") {
    input.value = fechaLocalISO(hoy);
  } else if (tipo === "semana") {
    const primerEnero = new Date(hoy.getFullYear(), 0, 1);
    const dias = Math.floor((hoy - primerEnero) / 86400000);
    const semanaIso = Math.ceil((dias + primerEnero.getDay() + 1) / 7);
    input.value = hoy.getFullYear() + "-W" + String(semanaIso).padStart(2, "0");
  } else if (tipo === "mes") {
    input.value = mesLocalISO(hoy);
  } else {
    input.value = String(hoy.getFullYear());
  }
  input.addEventListener("change", () => {
    renderTabla();
    renderCategorias();
  });
}

function coincideBusqueda(mov) {
  const termino = busquedaMovimientos.trim().toLowerCase();
  if (!termino) return true;
  const concepto = (mov.concepto || "").toLowerCase();
  if (concepto.includes(termino)) return true;
  const montoCrudo = String(mov.monto ?? "");
  if (montoCrudo.includes(termino)) return true;
  const montoFormateado = formatoQ(mov.monto).toLowerCase().replace(/,/g, "");
  if (montoFormateado.includes(termino)) return true;
  return false;
}

function obtenerMovimientosPorTipoYCategoria() {
  let lista = movimientosCache;
  if (tipoFiltroTabla !== "todos") {
    lista = lista.filter((m) => m.tipo === tipoFiltroTabla);
  }
  if (categoriaFiltroTabla) {
    lista = lista.filter((m) => m.categoria === categoriaFiltroTabla);
  }
  if (busquedaMovimientos) {
    lista = lista.filter((m) => coincideBusqueda(m));
  }
  return lista;
}

function obtenerMovimientosFiltrados() {
  let lista = obtenerMovimientosPorTipoYCategoria();
  if (periodoFiltroTabla !== "todo") {
    const inputValor = document.getElementById("filtro-fecha-valor");
    const valor = inputValor ? inputValor.value : "";
    const rango = calcularRangoFechas(periodoFiltroTabla, valor);
    if (rango) {
      lista = lista.filter((m) => m.fecha >= rango.inicio && m.fecha <= rango.fin);
    }
  }
  return lista;
}

tabsFiltroTipo.forEach((btn) => {
  btn.addEventListener("click", () => {
    tabsFiltroTipo.forEach((b) => b.classList.remove("activo"));
    btn.classList.add("activo");
    tipoFiltroTabla = btn.dataset.tipoFiltro;
    poblarFiltroCategoria();
    renderTabla();
    renderCalendario();
    renderCategorias();
  });
});

tabsFiltroFecha.forEach((btn) => {
  btn.addEventListener("click", () => {
    tabsFiltroFecha.forEach((b) => b.classList.remove("activo"));
    btn.classList.add("activo");
    periodoFiltroTabla = btn.dataset.filtroPeriodo;
    crearInputFiltroFecha(periodoFiltroTabla);
    renderTabla();
    renderCategorias();
  });
});

// ============================================================
// Filtro de categoría para la tabla y el calendario de
// movimientos. Las opciones dependen del tipo activo (todos /
// ingresos / gastos / etc.), porque cada tipo tiene su propio
// catálogo de categorías.
// ============================================================

const selectFiltroCategoria = document.getElementById("filtro-categoria");
let categoriaFiltroTabla = "";

function categoriasParaFiltro() {
  if (tipoFiltroTabla === "ingreso") return obtenerCategorias("ingreso");
  if (tipoFiltroTabla === "gasto") return obtenerCategorias("gasto");
  if (tipoFiltroTabla === "prestamo") return [{ id: "Préstamo", icono: "🔄" }];
  if (tipoFiltroTabla === "transferencia") return [];
  const vistas = new Map();
  [...obtenerCategorias("gasto"), ...obtenerCategorias("ingreso")].forEach((c) => {
    if (!vistas.has(c.id)) vistas.set(c.id, c);
  });
  return [...vistas.values()];
}

function poblarFiltroCategoria() {
  if (!selectFiltroCategoria) return;
  const categorias = categoriasParaFiltro();
  const valorPrevio = categoriaFiltroTabla;
  selectFiltroCategoria.innerHTML = '<option value="">Todas</option>';
  categorias.forEach((cat) => {
    const opt = document.createElement("option");
    opt.value = cat.id;
    opt.textContent = `${cat.icono} ${cat.id}`;
    selectFiltroCategoria.appendChild(opt);
  });
  selectFiltroCategoria.disabled = categorias.length === 0;
  // Si la categoría elegida ya no aplica a este tipo, la reseteamos a "Todas".
  const sigueExistiendo = categorias.some((c) => c.id === valorPrevio);
  categoriaFiltroTabla = sigueExistiendo ? valorPrevio : "";
  selectFiltroCategoria.value = categoriaFiltroTabla;
}

if (selectFiltroCategoria) {
  selectFiltroCategoria.addEventListener("change", () => {
    categoriaFiltroTabla = selectFiltroCategoria.value;
    renderTabla();
    renderCalendario();
    renderCategorias();
  });
}

poblarFiltroCategoria();

// ============================================================
// Buscador de movimientos por concepto o monto. Aplica junto con
// los filtros de tipo/periodo/categoría de arriba, tanto en Lista
// como en Calendario y en la pestaña Categorías.
// ============================================================

const inputBusquedaMov = document.getElementById("filtro-busqueda-input");
if (inputBusquedaMov) {
  inputBusquedaMov.addEventListener("input", () => {
    busquedaMovimientos = inputBusquedaMov.value;
    renderTabla();
    renderCalendario();
    renderCategorias();
  });
}

// ============================================================
// Vista Lista / Calendario de la tabla de movimientos. El
// calendario reutiliza los filtros de tipo y categoría de arriba;
// en vez del filtro de periodo (día/semana/mes/año) usa su propia
// navegación mes a mes.
// ============================================================

const tabsVistaMov = document.querySelectorAll(".tab-vista-mov");
const movsTablaContenedor = document.getElementById("movs-tabla-contenedor");
const filaFiltroFecha = document.getElementById("fila-filtro-fecha");
const vistaCalendarioMov = document.getElementById("vista-calendario-mov");
const vistaCategoriasMov = document.getElementById("vista-categorias-mov");
let vistaMovActiva = "lista";

function actualizarVistaMovimientos() {
  const esCalendario = vistaMovActiva === "calendario";
  const esCategorias = vistaMovActiva === "categorias";
  if (movsTablaContenedor) movsTablaContenedor.hidden = esCalendario || esCategorias;
  if (filaFiltroFecha) filaFiltroFecha.hidden = esCalendario;
  if (vistaCalendarioMov) vistaCalendarioMov.hidden = !esCalendario;
  if (vistaCategoriasMov) vistaCategoriasMov.hidden = !esCategorias;
  if (esCalendario) renderCalendario();
  if (esCategorias) renderCategorias();
}

tabsVistaMov.forEach((btn) => {
  btn.addEventListener("click", () => {
    tabsVistaMov.forEach((b) => b.classList.remove("activo"));
    btn.classList.add("activo");
    vistaMovActiva = btn.dataset.vistaMov;
    actualizarVistaMovimientos();
  });
});

let calendarioFechaVista = new Date();

function cambiarMesCalendario(delta) {
  calendarioFechaVista = new Date(calendarioFechaVista.getFullYear(), calendarioFechaVista.getMonth() + delta, 1);
  renderCalendario();
}

const btnMesAnterior = document.getElementById("btn-mes-anterior");
const btnMesSiguiente = document.getElementById("btn-mes-siguiente");
if (btnMesAnterior) btnMesAnterior.addEventListener("click", () => cambiarMesCalendario(-1));
if (btnMesSiguiente) btnMesSiguiente.addEventListener("click", () => cambiarMesCalendario(1));

function calcularNetoMovimiento(mov) {
  if (mov.tipo === "ingreso") return Number(mov.monto) || 0;
  if (mov.tipo === "gasto" || mov.tipo === "prestamo") return -(Number(mov.monto) || 0);
  return 0; // una transferencia no cambia el patrimonio total, solo mueve dinero entre tus propias cuentas
}

function renderCalendario() {
  const grid = document.getElementById("calendario-grid");
  const tituloMes = document.getElementById("calendario-titulo-mes");
  if (!grid || !tituloMes) return;

  const anio = calendarioFechaVista.getFullYear();
  const mes = calendarioFechaVista.getMonth(); // 0-11
  tituloMes.textContent = `${NOMBRES_MES[mes]} ${anio}`;

  const movsBase = obtenerMovimientosPorTipoYCategoria();
  const movsPorDia = new Map();
  let totalMes = 0;
  let ingresosMes = 0;
  let egresosMes = 0;
  movsBase.forEach((m) => {
    if (!m.fecha) return;
    const partes = m.fecha.split("-");
    const a = parseInt(partes[0], 10);
    const me = parseInt(partes[1], 10);
    if (a !== anio || me !== mes + 1) return;
    if (!movsPorDia.has(m.fecha)) movsPorDia.set(m.fecha, []);
    movsPorDia.get(m.fecha).push(m);
    const netoMovMes = calcularNetoMovimiento(m);
    if (netoMovMes > 0) ingresosMes += netoMovMes;
    else if (netoMovMes < 0) egresosMes += -netoMovMes;
    totalMes += netoMovMes;
  });

  const primerDiaSemana = new Date(anio, mes, 1).getDay(); // 0 = domingo
  const diasEnMes = new Date(anio, mes + 1, 0).getDate();
  const hoyIso = fechaLocalISO();

  grid.innerHTML = "";

  for (let i = 0; i < primerDiaSemana; i++) {
    const vacia = document.createElement("div");
    vacia.className = "calendario-celda vacia";
    grid.appendChild(vacia);
  }

  for (let dia = 1; dia <= diasEnMes; dia++) {
    const fechaIso = `${anio}-${String(mes + 1).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
    const movsDia = movsPorDia.get(fechaIso) || [];
    const celda = document.createElement("div");
    celda.className = "calendario-celda";
    if (fechaIso === hoyIso) celda.classList.add("hoy");

    const numero = document.createElement("div");
    numero.className = "calendario-celda-numero";
    numero.textContent = String(dia);
    celda.appendChild(numero);

    if (movsDia.length) {
      celda.classList.add("con-movs");

      const gruposDelDia = new Map();
      movsDia.forEach((m) => {
        const clave = m.tipo === "transferencia" ? "transferencia" : (m.categoria || m.tipo);
        if (!gruposDelDia.has(clave)) {
          const esTransferencia = m.tipo === "transferencia";
          const color = esTransferencia
            ? "#4aa8ff"
            : colorParaCategoria(m.tipo === "ingreso" ? "ingreso" : "gasto", m.categoria || etiquetaTipo(m.tipo));
          const nombre = esTransferencia ? "Transferencia" : (m.categoria || etiquetaTipo(m.tipo));
          gruposDelDia.set(clave, { color, nombre, total: 0, esTransferencia });
        }
        const grupo = gruposDelDia.get(clave);
        grupo.total += grupo.esTransferencia ? (Number(m.monto) || 0) : calcularNetoMovimiento(m);
      });

      const categoriasEl = document.createElement("div");
      categoriasEl.className = "calendario-celda-categorias";
      const gruposOrdenados = [...gruposDelDia.values()];
      gruposOrdenados.slice(0, 3).forEach((grupo) => {
        const linea = document.createElement("div");
        linea.className = "calendario-cat-linea";
        linea.style.setProperty("--cat-color", grupo.color);
        const claseMonto = grupo.esTransferencia ? "neutro" : (grupo.total > 0 ? "positivo" : grupo.total < 0 ? "negativo" : "neutro");
        const signo = grupo.esTransferencia ? "" : (grupo.total > 0 ? "+" : grupo.total < 0 ? "-" : "");
        linea.innerHTML = `
          <span class="calendario-cat-nombre">${escaparHtml(grupo.nombre)}</span>
          <span class="calendario-cat-monto ${claseMonto}">${signo}${formatoQ(Math.abs(grupo.total))}</span>
        `;
        categoriasEl.appendChild(linea);
      });
      if (gruposOrdenados.length > 3) {
        const mas = document.createElement("div");
        mas.className = "calendario-cat-mas";
        mas.textContent = `+${gruposOrdenados.length - 3} más`;
        categoriasEl.appendChild(mas);
      }
      celda.appendChild(categoriasEl);

      const neto = movsDia.reduce((acc, m) => acc + calcularNetoMovimiento(m), 0);
      const montoEl = document.createElement("div");
      montoEl.className = "calendario-celda-monto " + (neto > 0 ? "positivo" : neto < 0 ? "negativo" : "neutro");
      montoEl.textContent = (neto > 0 ? "+" : neto < 0 ? "-" : "") + formatoQ(Math.abs(neto));
      celda.appendChild(montoEl);

      celda.addEventListener("click", () => abrirPopupDia(fechaIso, movsDia));
    }

    grid.appendChild(celda);
  }

  const resumenMes = document.getElementById("calendario-resumen-mes");
  if (resumenMes) {
    const claseTotal = totalMes > 0 ? "positivo" : totalMes < 0 ? "negativo" : "neutro";
    resumenMes.innerHTML = `
      <div class="resumen-mini-item">
        <span class="resumen-mini-label">Ingresos</span>
        <span class="resumen-mini-monto positivo">+${formatoQ(ingresosMes)}</span>
      </div>
      <div class="resumen-mini-item">
        <span class="resumen-mini-label">Egresos</span>
        <span class="resumen-mini-monto negativo">-${formatoQ(egresosMes)}</span>
      </div>
      <div class="resumen-mini-item">
        <span class="resumen-mini-label">Balance</span>
        <span class="resumen-mini-monto ${claseTotal}">${totalMes >= 0 ? "+" : "-"}${formatoQ(Math.abs(totalMes))}</span>
      </div>
    `;
  }
}

// ============================================================
// Vista "Categorías" de Movimientos: resumen gráfico (dona +
// barras) de todas las categorías del tipo/periodo activos, y un
// detalle con los conceptos de una categoría al hacer clic en
// ella (o al elegirla en el selector de categoría de arriba).
// ============================================================

function obtenerMovimientosPorTipoYPeriodo() {
  let lista = movimientosCache;
  if (tipoFiltroTabla !== "todos") {
    lista = lista.filter((m) => m.tipo === tipoFiltroTabla);
  }
  if (periodoFiltroTabla !== "todo") {
    const inputValor = document.getElementById("filtro-fecha-valor");
    const valor = inputValor ? inputValor.value : "";
    const rango = calcularRangoFechas(periodoFiltroTabla, valor);
    if (rango) {
      lista = lista.filter((m) => m.fecha >= rango.inicio && m.fecha <= rango.fin);
    }
  }
  if (busquedaMovimientos) {
    lista = lista.filter((m) => coincideBusqueda(m));
  }
  return lista;
}

function construirGruposCategoria(lista) {
  const grupos = new Map();
  lista.forEach((m) => {
    const esTransferencia = m.tipo === "transferencia";
    const clave = esTransferencia ? "transferencia" : (m.categoria || m.tipo);
    if (!grupos.has(clave)) {
      const tipoCat = m.tipo === "ingreso" ? "ingreso" : "gasto";
      const color = esTransferencia ? "#4aa8ff" : colorParaCategoria(tipoCat, m.categoria || etiquetaTipo(m.tipo));
      const catInfo = esTransferencia ? null : obtenerCategorias(tipoCat).find((c) => c.id === (m.categoria || m.tipo));
      const icono = esTransferencia ? "\u21c6" : (catInfo ? catInfo.icono : "");
      const nombre = esTransferencia ? "Transferencia" : (m.categoria || etiquetaTipo(m.tipo));
      grupos.set(clave, { clave, nombre, icono, color, esTransferencia, total: 0, cantidad: 0 });
    }
    const g = grupos.get(clave);
    g.cantidad += 1;
    g.total += esTransferencia ? (Number(m.monto) || 0) : Math.abs(calcularNetoMovimiento(m));
  });
  return [...grupos.values()].sort((a, b) => b.total - a.total);
}

let gruposCategoriasActuales = [];

function seleccionarCategoriaDesdeGrafica(grupo) {
  if (!grupo || grupo.esTransferencia) return; // las transferencias no tienen categoría propia que filtrar
  categoriaFiltroTabla = grupo.nombre;
  if (selectFiltroCategoria) selectFiltroCategoria.value = categoriaFiltroTabla;
  renderTabla();
  renderCalendario();
  renderCategorias();
}

function renderCategoriaGeneral() {
  const lista = obtenerMovimientosPorTipoYPeriodo();
  const grupos = construirGruposCategoria(lista);
  gruposCategoriasActuales = grupos;

  const vacio = document.getElementById("categorias-vacio");
  const cajaDona = document.getElementById("categorias-dona-caja");
  const cajaBarras = document.getElementById("categorias-barras-caja");
  if (vacio) vacio.hidden = grupos.length > 0;
  if (cajaDona) cajaDona.hidden = grupos.length === 0;
  if (cajaBarras) cajaBarras.hidden = grupos.length === 0;
  if (grupos.length === 0) {
    if (chartMovCategoriasDona) { chartMovCategoriasDona.destroy(); chartMovCategoriasDona = null; }
    if (chartMovCategoriasBarras) { chartMovCategoriasBarras.destroy(); chartMovCategoriasBarras = null; }
    return;
  }
  if (typeof Chart === "undefined") return;

  const labels = grupos.map((g) => `${g.icono} ${g.nombre}`.trim());
  const datos = grupos.map((g) => g.total);
  const colores = grupos.map((g) => g.color);

  const onClickGrupo = (evt, elements) => {
    if (!elements.length) return;
    seleccionarCategoriaDesdeGrafica(gruposCategoriasActuales[elements[0].index]);
  };

  const canvasDona = document.getElementById("chart-mov-categorias-dona");
  if (canvasDona) {
    if (chartMovCategoriasDona) chartMovCategoriasDona.destroy();
    chartMovCategoriasDona = new Chart(canvasDona, {
      type: "doughnut",
      data: { labels, datasets: [{ data: datos, backgroundColor: colores, borderWidth: 0 }] },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        onClick: onClickGrupo,
        plugins: {
          legend: { position: "bottom", labels: { color: "#cdd3f0", boxWidth: 12, font: { size: 11 } } },
          tooltip: { callbacks: { label: (ctx) => ` ${ctx.label}: ${formatoQ(ctx.parsed)}` } },
        },
      },
    });
  }

  const canvasBarras = document.getElementById("chart-mov-categorias-barras");
  if (canvasBarras) {
    if (chartMovCategoriasBarras) chartMovCategoriasBarras.destroy();
    chartMovCategoriasBarras = new Chart(canvasBarras, {
      type: "bar",
      data: { labels, datasets: [{ data: datos, backgroundColor: colores, borderRadius: 4 }] },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        onClick: onClickGrupo,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (ctx) => " " + formatoQ(ctx.parsed.x) } },
        },
        scales: {
          x: { ticks: { color: "#9aa1c9", callback: (v) => "Q" + v }, grid: { color: "rgba(255,255,255,0.06)" } },
          y: { ticks: { color: "#cdd3f0" }, grid: { display: false } },
        },
      },
    });
  }
}

function renderCategoriaDetalle() {
  const nombre = categoriaFiltroTabla;
  const lista = obtenerMovimientosFiltrados();
  const ordenados = [...lista].sort((a, b) => (a.fecha < b.fecha ? 1 : -1));

  const catInfo =
    obtenerCategorias("gasto").find((c) => c.id === nombre) ||
    obtenerCategorias("ingreso").find((c) => c.id === nombre);
  const icono = iconoHtml(catInfo);
  const total = ordenados.reduce((acc, m) => acc + calcularNetoMovimiento(m), 0);

  const elIcono = document.getElementById("categorias-detalle-icono");
  const elNombre = document.getElementById("categorias-detalle-nombre");
  const elTotal = document.getElementById("categorias-detalle-total");
  if (elIcono) elIcono.innerHTML = icono;
  if (elNombre) elNombre.textContent = nombre;
  if (elTotal) {
    const claseTotal = total > 0 ? "positivo" : total < 0 ? "negativo" : "neutro";
    elTotal.className = "categorias-detalle-total " + claseTotal;
    elTotal.textContent = (total >= 0 ? "+" : "-") + formatoQ(Math.abs(total));
  }

  const contenedorLista = document.getElementById("categorias-detalle-lista");
  const vacio = document.getElementById("categorias-detalle-vacio");
  if (!contenedorLista) return;
  contenedorLista.innerHTML = "";
  if (vacio) vacio.hidden = ordenados.length > 0;

  ordenados.forEach((mov) => {
    const fila = document.createElement("div");
    fila.className = "categorias-detalle-item";
    const cuenta = mov.tipo === "transferencia"
      ? `${escaparHtml(nombreCuenta(mov.cuentaOrigenId))} &rarr; ${escaparHtml(nombreCuenta(mov.cuentaDestinoId))}`
      : (mov.cuentaId ? escaparHtml(nombreCuenta(mov.cuentaId)) : "—");
    const signo = (mov.tipo === "gasto" || mov.tipo === "prestamo") ? "-" : "+";
    const claseMonto = mov.tipo === "ingreso" ? "positivo" : "negativo";
    fila.innerHTML = `
      <div class="categorias-detalle-item-info">
        <span class="categorias-detalle-item-concepto">${escaparHtml(mov.concepto)}</span>
        <span class="categorias-detalle-item-meta">${mov.fecha} &middot; ${cuenta}</span>
      </div>
      <div class="categorias-detalle-item-derecha">
        <span class="categorias-detalle-item-monto ${claseMonto}">${signo}${formatoQ(mov.monto)}</span>
        <div class="tabla-acciones">
          <button class="btn-editar-mov" data-id="${mov.id}" title="Editar">&#9998;</button>
          <button class="btn-eliminar" data-id="${mov.id}" title="Eliminar">&times;</button>
        </div>
      </div>
    `;
    contenedorLista.appendChild(fila);
  });

  contenedorLista.querySelectorAll(".btn-editar-mov").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.id;
      const mov = movimientosCache.find((m) => m.id === id);
      if (mov) iniciarEdicionMovimiento(mov);
    });
  });

  contenedorLista.querySelectorAll(".btn-eliminar").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.id;
      btn.disabled = true;
      deleteDoc(doc(db, COLECCION_MOVS, id)).catch((err) => {
        console.error("Error eliminando movimiento:", err);
        alert("No se pudo eliminar el movimiento. Revisa tu conexión e intenta de nuevo.");
        btn.disabled = false;
      });
    });
  });
}

function renderCategorias() {
  if (vistaMovActiva !== "categorias") return; // evita crear gráficas con el contenedor oculto
  const contenedorGeneral = document.getElementById("categorias-general");
  const contenedorDetalle = document.getElementById("categorias-detalle");
  if (!contenedorGeneral || !contenedorDetalle) return;
  const enDetalle = !!categoriaFiltroTabla;
  contenedorGeneral.hidden = enDetalle;
  contenedorDetalle.hidden = !enDetalle;
  if (enDetalle) {
    renderCategoriaDetalle();
  } else {
    renderCategoriaGeneral();
  }
}

const btnCategoriasVolver = document.getElementById("btn-categorias-volver");
if (btnCategoriasVolver) {
  btnCategoriasVolver.addEventListener("click", () => {
    categoriaFiltroTabla = "";
    if (selectFiltroCategoria) selectFiltroCategoria.value = "";
    renderTabla();
    renderCalendario();
    renderCategorias();
  });
}

// ============================================================
// Popup con el detalle de movimientos de un día del calendario.
// ============================================================

const panelDiaMovs = document.getElementById("panel-dia-movs");
const diaMovsTitulo = document.getElementById("dia-movs-titulo");
const diaMovsNeto = document.getElementById("dia-movs-neto");
const diaMovsLista = document.getElementById("dia-movs-lista");
const btnCerrarDiaMovs = document.getElementById("btn-cerrar-dia-movs");

function abrirPopupDia(fechaIso, movsDia) {
  if (!panelDiaMovs) return;
  const partes = fechaIso.split("-");
  const anio = parseInt(partes[0], 10);
  const mes = parseInt(partes[1], 10);
  const dia = parseInt(partes[2], 10);
  const fechaObj = new Date(anio, mes - 1, dia);
  diaMovsTitulo.textContent = `${NOMBRES_DIA_SEMANA[fechaObj.getDay()]} ${dia} de ${NOMBRES_MES[mes - 1].toLowerCase()}, ${anio}`;

  let ingresosDia = 0;
  let egresosDia = 0;
  movsDia.forEach((m) => {
    const netoMovDia = calcularNetoMovimiento(m);
    if (netoMovDia > 0) ingresosDia += netoMovDia;
    else if (netoMovDia < 0) egresosDia += -netoMovDia;
  });
  const neto = ingresosDia - egresosDia;
  const claseNeto = neto > 0 ? "positivo" : neto < 0 ? "negativo" : "neutro";
  diaMovsNeto.innerHTML = `
    <div class="resumen-mini-item">
      <span class="resumen-mini-label">Ingresos</span>
      <span class="resumen-mini-monto positivo">+${formatoQ(ingresosDia)}</span>
    </div>
    <div class="resumen-mini-item">
      <span class="resumen-mini-label">Egresos</span>
      <span class="resumen-mini-monto negativo">-${formatoQ(egresosDia)}</span>
    </div>
    <div class="resumen-mini-item">
      <span class="resumen-mini-label">Balance</span>
      <span class="resumen-mini-monto ${claseNeto}">${neto >= 0 ? "+" : "-"}${formatoQ(Math.abs(neto))}</span>
    </div>
  `;
  diaMovsNeto.className = "dia-movs-neto resumen-mini";

  diaMovsLista.innerHTML = "";
  [...movsDia]
    .sort((a, b) => (a.concepto || "").localeCompare(b.concepto || ""))
    .forEach((mov) => {
      const item = document.createElement("div");
      item.className = "dia-mov-item";
      let colorBorde = "#4aa8ff";
      let categoriaTexto;
      let montoTexto;
      let claseMonto = "";
      if (mov.tipo === "transferencia") {
        categoriaTexto = escaparHtml(`${nombreCuenta(mov.cuentaOrigenId)} → ${nombreCuenta(mov.cuentaDestinoId)}`);
        montoTexto = formatoQ(mov.monto);
      } else {
        colorBorde = colorParaCategoria(mov.tipo === "ingreso" ? "ingreso" : "gasto", mov.categoria || etiquetaTipo(mov.tipo));
        const icono = mov.tipo === "prestamo" ? "🔄" : colorIconoParaTabla(mov);
        categoriaTexto = `${icono} ${escaparHtml(mov.categoria || etiquetaTipo(mov.tipo))}`;
        montoTexto = `${(mov.tipo === "gasto" || mov.tipo === "prestamo") ? "-" : "+"}${formatoQ(mov.monto)}`;
        claseMonto = (mov.tipo === "gasto" || mov.tipo === "prestamo") ? "negativo" : "positivo";
      }
      item.style.setProperty("--cat-color", colorBorde);
      item.innerHTML = `
        <div class="dia-mov-info">
          <span class="dia-mov-concepto">${escaparHtml(mov.concepto)}</span>
          <span class="dia-mov-categoria">${categoriaTexto}</span>
        </div>
        <span class="dia-mov-monto ${claseMonto}">${montoTexto}</span>
      `;
      diaMovsLista.appendChild(item);
    });

  panelDiaMovs.hidden = false;
}

if (btnCerrarDiaMovs) {
  btnCerrarDiaMovs.addEventListener("click", () => {
    panelDiaMovs.hidden = true;
  });
}


function suscribirMovimientos() {
  if (unsubscribeMovs) return; // ya suscrito
  unsubscribeMovs = onSnapshot(
    collection(db, COLECCION_MOVS),
    (snapshot) => {
      movimientosCache = snapshot.docs.map((docSnap) => ({ id: docSnap.id, ...docSnap.data() }));
      renderTodo();
    },
    (error) => {
      console.error("Error leyendo movimientos:", error);
    }
  );
}

function desuscribirMovimientos() {
  if (unsubscribeMovs) {
    unsubscribeMovs();
    unsubscribeMovs = null;
  }
  movimientosCache = [];
  if (editandoMovId) {
    editandoMovId = null;
    formMovimiento.reset();
    movFecha.value = fechaLocalISO();
    actualizarModoFormulario();
  }
}

function formatoQ(numero) {
  const n = Number(numero) || 0;
  return "Q" + n.toLocaleString("es-GT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function etiquetaTipo(tipo) {
  return { ingreso: "Ingreso", gasto: "Gasto", prestamo: "Préstamo", transferencia: "Transferencia" }[tipo] || tipo;
}

function renderTabla() {
  const filtrados = obtenerMovimientosFiltrados();
  const ordenados = [...filtrados].sort((a, b) => (a.fecha < b.fecha ? 1 : -1));

  tablaCuerpo.innerHTML = "";
  tablaVacio.hidden = ordenados.length > 0;
  tablaVacio.textContent = movimientosCache.length === 0
    ? "Todavía no hay movimientos registrados."
    : "No hay movimientos que coincidan con el filtro.";

  ordenados.forEach((mov) => {
    const tr = document.createElement("tr");
    tr.className = "fila-" + mov.tipo;

    let columnaCategoria;
    let columnaCuenta;
    let columnaMonto;
    if (mov.tipo === "transferencia") {
      columnaCategoria = `&#8646; ${escaparHtml(nombreCuenta(mov.cuentaOrigenId))} &rarr; ${escaparHtml(nombreCuenta(mov.cuentaDestinoId))}`;
      columnaCuenta = "—";
      columnaMonto = `&#8646; ${formatoQ(mov.monto)}`;
    } else {
      const icono = mov.tipo === "prestamo" ? "🔄" : colorIconoParaTabla(mov);
      columnaCategoria = `${icono} ${escaparHtml(mov.categoria || etiquetaTipo(mov.tipo))}`;
      columnaCuenta = mov.cuentaId ? escaparHtml(nombreCuenta(mov.cuentaId)) : "—";
      columnaMonto = `${(mov.tipo === "gasto" || mov.tipo === "prestamo") ? "-" : "+"}${formatoQ(mov.monto)}`;
    }

    tr.innerHTML = `
      <td>${mov.fecha}</td>
      <td>${escaparHtml(mov.concepto)}</td>
      <td>${columnaCategoria}</td>
      <td class="columna-cuenta">${columnaCuenta}</td>
      <td>${columnaMonto}</td>
      <td>
        <div class="tabla-acciones">
          <button class="btn-editar-mov" data-id="${mov.id}" title="Editar">&#9998;</button>
          <button class="btn-eliminar" data-id="${mov.id}" title="Eliminar">&times;</button>
        </div>
      </td>
    `;
    tablaCuerpo.appendChild(tr);
  });

  tablaCuerpo.querySelectorAll(".btn-editar-mov").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.id;
      const mov = movimientosCache.find((m) => m.id === id);
      if (mov) iniciarEdicionMovimiento(mov);
    });
  });

  tablaCuerpo.querySelectorAll(".btn-eliminar").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.id;
      btn.disabled = true;
      deleteDoc(doc(db, COLECCION_MOVS, id)).catch((err) => {
        console.error("Error eliminando movimiento:", err);
        alert("No se pudo eliminar el movimiento. Revisa tu conexión e intenta de nuevo.");
        btn.disabled = false;
      });
    });
  });
}

function colorIconoParaTabla(mov) {
  const tipo = mov.tipo === "ingreso" ? "ingreso" : "gasto";
  const cat = obtenerCategorias(tipo).find((c) => c.id === mov.categoria);
  return cat ? iconoHtml(cat) : "";
}

function escaparHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function iconoHtml(cat) {
  if (cat && cat.iconoImg) return `<img src="${cat.iconoImg}" class="icono-img" alt="">`;
  return (cat && cat.icono) || "";
}

function renderTotales() {
  const suma = (tipo) =>
    movimientosCache.filter((m) => m.tipo === tipo).reduce((acc, m) => acc + Number(m.monto), 0);

  const totalIngresos = suma("ingreso");
  const totalGastos = suma("gasto");
  const totalPrestamos = suma("prestamo");
  const balance = totalIngresos - totalGastos;

  document.getElementById("total-ingresos").textContent = formatoQ(totalIngresos);
  document.getElementById("total-gastos").textContent = formatoQ(totalGastos);
  document.getElementById("total-prestamos").textContent = formatoQ(totalPrestamos);
  document.getElementById("total-balance").textContent = formatoQ(balance);
}

function renderTodo() {
  renderTabla();
  renderTotales();
  renderGraficas();
  renderProyeccion();
  renderGridCuentas();
  renderCalendario();
  renderCategorias();
}

// ============================================================
// Edición de movimientos existentes: reutiliza el formulario de
// arriba (mismo panel de categorías y de cuentas) precargado con
// los datos del movimiento elegido. Al guardar, se sobrescribe el
// documento completo en Firestore, así que el saldo de la cuenta y
// el patrimonio se recalculan solos, porque ya se calculan en vivo
// a partir de movimientosCache.
// ============================================================

function actualizarModoFormulario() {
  if (editandoMovId) {
    if (btnGuardarMovimiento) btnGuardarMovimiento.textContent = "Guardar cambios";
    if (btnCancelarEdicionMov) btnCancelarEdicionMov.hidden = false;
  } else {
    if (btnGuardarMovimiento) btnGuardarMovimiento.textContent = "Agregar";
    if (btnCancelarEdicionMov) btnCancelarEdicionMov.hidden = true;
  }
}

function cancelarEdicionMovimiento() {
  editandoMovId = null;
  formMovimiento.reset();
  movFecha.value = fechaLocalISO();
  categoriaSeleccionada = tipoActivo === "prestamo" ? "Préstamo" : "";
  renderGridCategorias();
  actualizarModoFormulario();
}

if (btnCancelarEdicionMov) {
  btnCancelarEdicionMov.addEventListener("click", cancelarEdicionMovimiento);
}

function iniciarEdicionMovimiento(mov) {
  editandoMovId = mov.id;

  tabsTipo.forEach((b) => b.classList.toggle("activo", b.dataset.tipo === mov.tipo));
  tipoActivo = mov.tipo;
  categoriaSeleccionada = mov.tipo === "transferencia" ? "" : (mov.categoria || "");

  movConcepto.value = mov.concepto || "";
  movMonto.value = mov.monto != null ? mov.monto : "";
  movFecha.value = mov.fecha || "";

  renderGridCategorias();
  actualizarPanelesCuentaPorTipo();
  renderSelectoresCuenta();

  if (mov.tipo === "transferencia") {
    const selectOrigen = document.getElementById("mov-cuenta-origen");
    const selectDestino = document.getElementById("mov-cuenta-destino");
    if (selectOrigen && mov.cuentaOrigenId) selectOrigen.value = mov.cuentaOrigenId;
    if (selectDestino && mov.cuentaDestinoId) selectDestino.value = mov.cuentaDestinoId;
  } else {
    const selectCuenta = document.getElementById("mov-cuenta");
    if (selectCuenta && mov.cuentaId) selectCuenta.value = mov.cuentaId;
  }

  actualizarModoFormulario();
  formMovimiento.scrollIntoView({ behavior: "smooth", block: "center" });
}

formMovimiento.addEventListener("submit", (e) => {
  e.preventDefault();

  let nuevo;

  if (tipoActivo === "transferencia") {
    const selectOrigen = document.getElementById("mov-cuenta-origen");
    const selectDestino = document.getElementById("mov-cuenta-destino");
    const cuentaOrigenId = selectOrigen ? selectOrigen.value : "";
    const cuentaDestinoId = selectDestino ? selectDestino.value : "";
    if (!cuentaOrigenId || !cuentaDestinoId) {
      alert("Agrega al menos una cuenta antes de hacer una transferencia.");
      return;
    }
    if (cuentaOrigenId === cuentaDestinoId) {
      alert("Elige dos cuentas distintas para la transferencia.");
      return;
    }
    nuevo = {
      tipo: "transferencia",
      concepto: movConcepto.value.trim(),
      monto: parseFloat(movMonto.value),
      fecha: movFecha.value,
      cuentaOrigenId,
      cuentaDestinoId,
    };
  } else {
    if (tipoActivo !== "prestamo" && !categoriaSeleccionada) {
      alert("Elige una categoría para este movimiento.");
      return;
    }
    const selectCuenta = document.getElementById("mov-cuenta");
    const cuentaId = selectCuenta ? selectCuenta.value : "";
    if (!cuentaId) {
      alert("Agrega al menos una cuenta antes de registrar este movimiento.");
      return;
    }
    nuevo = {
      tipo: tipoActivo,
      concepto: movConcepto.value.trim(),
      monto: parseFloat(movMonto.value),
      fecha: movFecha.value,
      categoria: tipoActivo === "prestamo" ? "Préstamo" : categoriaSeleccionada,
      cuentaId,
    };
  }

  if (!nuevo.concepto || isNaN(nuevo.monto) || !nuevo.fecha) return;

  const btnEnviar = formMovimiento.querySelector('button[type="submit"]');
  if (btnEnviar) btnEnviar.disabled = true;

  // Al editar, se sobrescribe el documento completo (sin merge) para que
  // no queden campos viejos de otro tipo de movimiento (por ejemplo,
  // cuentaOrigenId/cuentaDestinoId si antes era una transferencia).
  const promesaGuardar = editandoMovId
    ? setDoc(doc(db, COLECCION_MOVS, editandoMovId), nuevo)
    : addDoc(collection(db, COLECCION_MOVS), nuevo);

  promesaGuardar
    .then(() => {
      editandoMovId = null;
      formMovimiento.reset();
      movFecha.value = fechaLocalISO();
      categoriaSeleccionada = tipoActivo === "prestamo" ? "Préstamo" : "";
      renderGridCategorias();
      actualizarModoFormulario();
    })
    .catch((err) => {
      console.error("Error guardando movimiento:", err);
      alert("No se pudo guardar el movimiento. Revisa tu conexión e intenta de nuevo.");
    })
    .finally(() => {
      if (btnEnviar) btnEnviar.disabled = false;
    });
});

// ============================================================
// Gráficas (Chart.js): histórico mensual + gasto por categoría
// ============================================================

const NOMBRES_MES_CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const NOMBRES_MES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const NOMBRES_DIA_SEMANA = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
let chartHistorial = null;
let chartCategorias = null;
let periodoGraficaCategorias = "mes"; // "mes" | "todo"
let chartMovCategoriasDona = null;
let chartMovCategoriasBarras = null;

function agruparPorMes(movs) {
  const mapa = {};
  movs.forEach((m) => {
    if (!m.fecha) return;
    const clave = m.fecha.slice(0, 7); // "2026-01"
    if (!mapa[clave]) mapa[clave] = { ingreso: 0, gasto: 0 };
    if (m.tipo === "ingreso") mapa[clave].ingreso += Number(m.monto) || 0;
    if (m.tipo === "gasto") mapa[clave].gasto += Number(m.monto) || 0;
  });
  return mapa;
}

function renderGraficaHistorial() {
  const canvas = document.getElementById("chart-historial");
  if (!canvas || typeof Chart === "undefined") return;
  const mapa = agruparPorMes(movimientosCache);
  const claves = Object.keys(mapa).sort();
  const labels = claves.map((c) => {
    const [anio, mes] = c.split("-");
    return NOMBRES_MES_CORTOS[parseInt(mes, 10) - 1] + " " + anio.slice(2);
  });
  const datosIngresos = claves.map((c) => mapa[c].ingreso);
  const datosGastos = claves.map((c) => mapa[c].gasto);

  if (chartHistorial) chartHistorial.destroy();
  chartHistorial = new Chart(canvas, {
    type: "bar",
    data: {
      labels,
      datasets: [
        { label: "Ingresos", data: datosIngresos, backgroundColor: "rgba(126,217,87,0.8)", borderRadius: 4 },
        { label: "Gastos", data: datosGastos, backgroundColor: "rgba(255,107,107,0.8)", borderRadius: 4 },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { position: "bottom", labels: { color: "#cdd3f0" } },
        tooltip: { callbacks: { label: (ctx) => " " + ctx.dataset.label + ": " + formatoQ(ctx.parsed.y) } },
      },
      scales: {
        x: { ticks: { color: "#9aa1c9" }, grid: { color: "rgba(255,255,255,0.06)" } },
        y: { ticks: { color: "#9aa1c9", callback: (v) => "Q" + v }, grid: { color: "rgba(255,255,255,0.06)" } },
      },
    },
  });
}

function renderGraficaCategorias() {
  const canvas = document.getElementById("chart-categorias");
  if (!canvas || typeof Chart === "undefined") return;
  const mesActualClave = mesLocalISO();
  const gastos = movimientosCache.filter((m) => {
    if (m.tipo !== "gasto") return false;
    if (periodoGraficaCategorias === "mes") return (m.fecha || "").slice(0, 7) === mesActualClave;
    return true;
  });
  const totalesPorCat = {};
  gastos.forEach((m) => {
    const cat = m.categoria || "Otros";
    totalesPorCat[cat] = (totalesPorCat[cat] || 0) + (Number(m.monto) || 0);
  });
  const entradas = Object.entries(totalesPorCat).sort((a, b) => b[1] - a[1]);
  const labels = entradas.map((e) => e[0]);
  const datos = entradas.map((e) => e[1]);
  const colores = entradas.map((e) => colorParaCategoria("gasto", e[0]));

  if (chartCategorias) chartCategorias.destroy();
  chartCategorias = new Chart(canvas, {
    type: "bar",
    data: { labels, datasets: [{ data: datos, backgroundColor: colores, borderRadius: 4 }] },
    options: {
      indexAxis: "y",
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { callbacks: { label: (ctx) => " " + formatoQ(ctx.parsed.x) } },
      },
      scales: {
        x: { ticks: { color: "#9aa1c9", callback: (v) => "Q" + v }, grid: { color: "rgba(255,255,255,0.06)" } },
        y: { ticks: { color: "#cdd3f0" }, grid: { display: false } },
      },
    },
  });
}

function renderGraficas() {
  renderGraficaHistorial();
  renderGraficaCategorias();
}

const btnCatMes = document.getElementById("toggle-cat-mes");
const btnCatTodo = document.getElementById("toggle-cat-todo");

function actualizarTogglePeriodoCat() {
  if (btnCatMes) btnCatMes.classList.toggle("activo", periodoGraficaCategorias === "mes");
  if (btnCatTodo) btnCatTodo.classList.toggle("activo", periodoGraficaCategorias === "todo");
}
if (btnCatMes) {
  btnCatMes.addEventListener("click", () => {
    periodoGraficaCategorias = "mes";
    actualizarTogglePeriodoCat();
    renderGraficaCategorias();
  });
}
if (btnCatTodo) {
  btnCatTodo.addEventListener("click", () => {
    periodoGraficaCategorias = "todo";
    actualizarTogglePeriodoCat();
    renderGraficaCategorias();
  });
}
actualizarTogglePeriodoCat();

// ============================================================
// Proyección (calculada en vivo con los movimientos registrados)
// ============================================================

function renderProyeccion() {
  const elGastoMes = document.getElementById("proy-gasto-mes");
  const elAhorroProm = document.getElementById("proy-ahorro-promedio");
  const elPatrimonioDic = document.getElementById("proy-patrimonio-dic");
  const elPatrimonioActual = document.getElementById("proy-patrimonio-actual");
  if (!elGastoMes || !elAhorroProm || !elPatrimonioDic) return;

  const hoy = new Date();
  const anioActual = hoy.getFullYear();
  const mesActualIdx = hoy.getMonth(); // 0-11
  const diaActual = hoy.getDate();
  const diasEnMes = new Date(anioActual, mesActualIdx + 1, 0).getDate();
  const mesActualClave = mesLocalISO(hoy);

  // 1. Gasto proyectado del mes actual
  const gastoMesActual = movimientosCache
    .filter((m) => m.tipo === "gasto" && (m.fecha || "").slice(0, 7) === mesActualClave)
    .reduce((acc, m) => acc + (Number(m.monto) || 0), 0);
  const gastoProyectado = diaActual > 0 ? (gastoMesActual / diaActual) * diasEnMes : 0;

  // 2. Ahorro mensual promedio (meses con al menos un ingreso registrado, sin contar el mes en curso)
  const mapaMeses = agruparPorMes(movimientosCache);
  const clavesCompletas = Object.keys(mapaMeses).filter((c) => c !== mesActualClave && mapaMeses[c].ingreso > 0);
  let ahorroPromedio = 0;
  if (clavesCompletas.length > 0) {
    const sumaAhorros = clavesCompletas.reduce((acc, c) => acc + (mapaMeses[c].ingreso - mapaMeses[c].gasto), 0);
    ahorroPromedio = sumaAhorros / clavesCompletas.length;
  }

  // 3. Patrimonio proyectado a diciembre
  const totalIngresos = movimientosCache.filter((m) => m.tipo === "ingreso").reduce((a, m) => a + (Number(m.monto) || 0), 0);
  const totalGastos = movimientosCache.filter((m) => m.tipo === "gasto").reduce((a, m) => a + (Number(m.monto) || 0), 0);
  const totalPrestamos = movimientosCache.filter((m) => m.tipo === "prestamo").reduce((a, m) => a + (Number(m.monto) || 0), 0);
  const patrimonioActual = totalIngresos - totalGastos + totalPrestamos;
  const mesesRestantes = Math.max(0, 11 - mesActualIdx);
  const patrimonioDic = patrimonioActual + ahorroPromedio * mesesRestantes;

  elGastoMes.textContent = formatoQ(gastoProyectado);
  elAhorroProm.textContent = formatoQ(ahorroPromedio);
  elPatrimonioDic.textContent = formatoQ(patrimonioDic);
  if (elPatrimonioActual) elPatrimonioActual.textContent = formatoQ(patrimonioActual);
}

// ============================================================
// Exportar a Excel por periodo (día / semana / mes / año)
// ============================================================

const btnExportarExcel = document.getElementById("btn-exportar-excel");
const panelExportar = document.getElementById("panel-exportar");
const btnCancelarExportar = document.getElementById("btn-cancelar-exportar");
const btnConfirmarExportar = document.getElementById("btn-confirmar-exportar");
const tabsPeriodo = document.querySelectorAll(".tab-periodo");
const exportInputContainer = document.getElementById("export-input-container");

let periodoExportActivo = "mes";

function crearInputPeriodo(tipo) {
  if (!exportInputContainer) return;
  const hoy = new Date();
  if (tipo === "dia") {
    exportInputContainer.innerHTML = '<input type="date" id="export-valor" class="controls">';
  } else if (tipo === "semana") {
    exportInputContainer.innerHTML = '<input type="week" id="export-valor" class="controls">';
  } else if (tipo === "mes") {
    exportInputContainer.innerHTML = '<input type="month" id="export-valor" class="controls">';
  } else {
    exportInputContainer.innerHTML = '<input type="number" id="export-valor" class="controls" min="2000" max="2100" step="1">';
  }
  const input = document.getElementById("export-valor");
  if (!input) return;
  if (tipo === "dia") {
    input.value = fechaLocalISO(hoy);
  } else if (tipo === "semana") {
    const primerEnero = new Date(hoy.getFullYear(), 0, 1);
    const dias = Math.floor((hoy - primerEnero) / 86400000);
    const semanaIso = Math.ceil((dias + primerEnero.getDay() + 1) / 7);
    input.value = hoy.getFullYear() + "-W" + String(semanaIso).padStart(2, "0");
  } else if (tipo === "mes") {
    input.value = mesLocalISO(hoy);
  } else {
    input.value = String(hoy.getFullYear());
  }
}

if (tabsPeriodo.length) {
  tabsPeriodo.forEach((btn) => {
    btn.addEventListener("click", () => {
      tabsPeriodo.forEach((b) => b.classList.remove("activo"));
      btn.classList.add("activo");
      periodoExportActivo = btn.dataset.periodo;
      crearInputPeriodo(periodoExportActivo);
    });
  });
}

if (btnExportarExcel) {
  btnExportarExcel.addEventListener("click", () => {
    panelExportar.hidden = false;
    crearInputPeriodo(periodoExportActivo);
    const resumenCopiadoMsgEl = document.getElementById("resumen-copiado-msg");
    if (resumenCopiadoMsgEl) resumenCopiadoMsgEl.hidden = true;
  });
}
if (btnCancelarExportar) {
  btnCancelarExportar.addEventListener("click", () => {
    panelExportar.hidden = true;
  });
}

function calcularRangoFechas(tipo, valor) {
  if (!valor) return null;
  if (tipo === "dia") {
    return { inicio: valor, fin: valor, etiqueta: valor };
  }
  if (tipo === "mes") {
    const [anio, mes] = valor.split("-");
    const ultimoDia = new Date(parseInt(anio, 10), parseInt(mes, 10), 0).getDate();
    return {
      inicio: `${anio}-${mes}-01`,
      fin: `${anio}-${mes}-${String(ultimoDia).padStart(2, "0")}`,
      etiqueta: `${NOMBRES_MES_CORTOS[parseInt(mes, 10) - 1]} ${anio}`,
    };
  }
  if (tipo === "anio") {
    const anio = String(parseInt(valor, 10));
    return { inicio: `${anio}-01-01`, fin: `${anio}-12-31`, etiqueta: anio };
  }
  if (tipo === "semana") {
    const [anioStr, semanaStr] = valor.split("-W");
    const anio = parseInt(anioStr, 10);
    const semana = parseInt(semanaStr, 10);
    const enero4 = new Date(anio, 0, 4);
    const diaSemanaEnero4 = (enero4.getDay() + 6) % 7; // lunes=0
    const lunesSemana1 = new Date(enero4);
    lunesSemana1.setDate(enero4.getDate() - diaSemanaEnero4);
    const inicioSemana = new Date(lunesSemana1);
    inicioSemana.setDate(lunesSemana1.getDate() + (semana - 1) * 7);
    const finSemana = new Date(inicioSemana);
    finSemana.setDate(inicioSemana.getDate() + 6);
    const fmt = (d) => d.toISOString().slice(0, 10);
    return { inicio: fmt(inicioSemana), fin: fmt(finSemana), etiqueta: `Semana ${semana}, ${anio}` };
  }
  return null;
}

if (btnConfirmarExportar) {
  btnConfirmarExportar.addEventListener("click", () => {
    const inputValor = document.getElementById("export-valor");
    const valor = inputValor ? inputValor.value : "";
    const rango = calcularRangoFechas(periodoExportActivo, valor);
    if (!rango) {
      alert("Elige un periodo válido.");
      return;
    }
    if (typeof XLSX === "undefined") {
      alert("No se pudo cargar la herramienta de exportación. Revisa tu conexión e intenta de nuevo.");
      return;
    }

    const filtrados = movimientosCache.filter((m) => m.fecha >= rango.inicio && m.fecha <= rango.fin);
    const ingresos = filtrados.filter((m) => m.tipo === "ingreso").reduce((a, m) => a + (Number(m.monto) || 0), 0);
    const gastos = filtrados.filter((m) => m.tipo === "gasto").reduce((a, m) => a + (Number(m.monto) || 0), 0);
    const prestamos = filtrados.filter((m) => m.tipo === "prestamo").reduce((a, m) => a + (Number(m.monto) || 0), 0);

    const filasResumen = [
      ["Contabilidad Personal — Marvin Matias"],
      ["Periodo", rango.etiqueta],
      [],
      ["Concepto", "Monto (Q)"],
      ["Ingresos", ingresos],
      ["Gastos", gastos],
      ["Préstamos", prestamos],
      ["Balance", ingresos - gastos],
    ];
    if (cuentasCache.length > 0) {
      filasResumen.push([], ["Cuentas (saldo actual)", ""]);
      cuentasCache.forEach((cuenta) => {
        filasResumen.push([cuenta.nombre, calcularSaldoCuenta(cuenta.id)]);
      });
    }
    const hojaResumen = XLSX.utils.aoa_to_sheet(filasResumen);

    const filasDetalle = [...filtrados]
      .sort((a, b) => (a.fecha < b.fecha ? -1 : 1))
      .map((m) => ({
        Fecha: m.fecha,
        Tipo: etiquetaTipo(m.tipo),
        Concepto: m.concepto,
        Categoría: m.tipo === "transferencia"
          ? `${nombreCuenta(m.cuentaOrigenId)} → ${nombreCuenta(m.cuentaDestinoId)}`
          : (m.categoria || ""),
        Cuenta: m.tipo === "transferencia" ? "" : (m.cuentaId ? nombreCuenta(m.cuentaId) : ""),
        "Monto (Q)": Number(m.monto) || 0,
      }));
    const hojaDetalle = XLSX.utils.json_to_sheet(filasDetalle);

    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hojaResumen, "Resumen");
    XLSX.utils.book_append_sheet(libro, hojaDetalle, "Movimientos");

    const nombreArchivo = "contabilidad-" + periodoExportActivo + "-" + String(valor).replace(/\s+/g, "") + ".xlsx";
    XLSX.writeFile(libro, nombreArchivo);
    panelExportar.hidden = true;
  });
}

// ============================================================
// Copiar resumen en texto (para pegarlo y que cualquier IA, incluyendo
// Claude, lo pueda leer y analizar): mismo selector de periodo que la
// exportación a Excel, pero en vez de generar un archivo arma un texto
// plano con el resumen del periodo, el saldo de las cuentas, el gasto
// por categoría y el detalle de cada movimiento, y lo copia al
// portapapeles.
// ============================================================

const btnCopiarResumen = document.getElementById("btn-copiar-resumen");
const resumenCopiadoMsg = document.getElementById("resumen-copiado-msg");

function generarResumenTexto(rango) {
  const filtrados = movimientosCache.filter((m) => m.fecha >= rango.inicio && m.fecha <= rango.fin);
  const ingresos = filtrados.filter((m) => m.tipo === "ingreso").reduce((a, m) => a + (Number(m.monto) || 0), 0);
  const gastos = filtrados.filter((m) => m.tipo === "gasto").reduce((a, m) => a + (Number(m.monto) || 0), 0);
  const prestamos = filtrados.filter((m) => m.tipo === "prestamo").reduce((a, m) => a + (Number(m.monto) || 0), 0);
  const balance = ingresos - gastos;

  const q = (n) => "Q" + (Number(n) || 0).toFixed(2);
  const lineas = [];

  lineas.push("=== Resumen financiero de Marvin Matias ===");
  lineas.push(`Periodo: ${rango.etiqueta} (${rango.inicio} a ${rango.fin})`);
  lineas.push(`Generado: ${fechaLocalISO()}`);
  lineas.push("Montos en quetzales guatemaltecos (Q).");
  lineas.push("");

  lineas.push("RESUMEN DEL PERIODO");
  lineas.push(`Ingresos: ${q(ingresos)}`);
  lineas.push(`Gastos: ${q(gastos)}`);
  lineas.push(`Préstamos (movimientos tipo préstamo, no se suman al balance): ${q(prestamos)}`);
  lineas.push(`Balance (ingresos - gastos): ${q(balance)}`);
  lineas.push("");

  if (cuentasCache.length > 0) {
    lineas.push("SALDO ACTUAL DE CUENTAS (a hoy, no limitado al periodo elegido)");
    let totalCuentas = 0;
    cuentasCache.forEach((cuenta) => {
      const saldo = calcularSaldoCuenta(cuenta.id);
      totalCuentas += saldo;
      lineas.push(`${cuenta.nombre}: ${q(saldo)}`);
    });
    lineas.push(`Total: ${q(totalCuentas)}`);
    lineas.push("");
  }

  const gastosPorCat = {};
  filtrados
    .filter((m) => m.tipo === "gasto")
    .forEach((m) => {
      const cat = m.categoria || "Otros";
      gastosPorCat[cat] = (gastosPorCat[cat] || 0) + (Number(m.monto) || 0);
    });
  const entradasCat = Object.entries(gastosPorCat).sort((a, b) => b[1] - a[1]);
  if (entradasCat.length > 0) {
    lineas.push("GASTOS POR CATEGORÍA (dentro del periodo)");
    entradasCat.forEach(([cat, monto]) => {
      lineas.push(`${cat}: ${q(monto)}`);
    });
    lineas.push("");
  }

  const ordenados = [...filtrados].sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
  lineas.push(`MOVIMIENTOS DEL PERIODO (${ordenados.length})`);
  lineas.push("Fecha | Tipo | Categoría/Cuentas | Concepto | Cuenta | Monto");
  if (ordenados.length === 0) {
    lineas.push("(sin movimientos en este periodo)");
  } else {
    ordenados.forEach((m) => {
      const categoriaTxt = m.tipo === "transferencia"
        ? `${nombreCuenta(m.cuentaOrigenId)} → ${nombreCuenta(m.cuentaDestinoId)}`
        : (m.categoria || "");
      const cuentaTxt = m.tipo === "transferencia" ? "" : (m.cuentaId ? nombreCuenta(m.cuentaId) : "");
      const signo = (m.tipo === "gasto" || m.tipo === "prestamo") ? "-" : m.tipo === "ingreso" ? "+" : "";
      lineas.push(`${m.fecha} | ${etiquetaTipo(m.tipo)} | ${categoriaTxt} | ${m.concepto} | ${cuentaTxt} | ${signo}${q(m.monto)}`);
    });
  }

  return lineas.join("\n");
}

function copiarTextoAlPortapapeles(texto) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(texto);
  }
  // Alternativa para navegadores sin la API moderna del portapapeles.
  return new Promise((resolve, reject) => {
    const textarea = document.createElement("textarea");
    textarea.value = texto;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    try {
      const ok = document.execCommand("copy");
      document.body.removeChild(textarea);
      if (ok) resolve();
      else reject(new Error("No se pudo copiar"));
    } catch (err) {
      document.body.removeChild(textarea);
      reject(err);
    }
  });
}

if (btnCopiarResumen) {
  btnCopiarResumen.addEventListener("click", () => {
    const inputValor = document.getElementById("export-valor");
    const valor = inputValor ? inputValor.value : "";
    const rango = calcularRangoFechas(periodoExportActivo, valor);
    if (!rango) {
      alert("Elige un periodo válido.");
      return;
    }
    const texto = generarResumenTexto(rango);
    btnCopiarResumen.disabled = true;
    copiarTextoAlPortapapeles(texto)
      .then(() => {
        if (resumenCopiadoMsg) {
          resumenCopiadoMsg.hidden = false;
          setTimeout(() => {
            resumenCopiadoMsg.hidden = true;
          }, 3500);
        }
      })
      .catch((err) => {
        console.error("Error copiando resumen:", err);
        alert("No se pudo copiar el resumen. Revisa los permisos del portapapeles e intenta de nuevo.");
      })
      .finally(() => {
        btnCopiarResumen.disabled = false;
      });
  });
}

// ============ PWA: instalacion y service worker ============
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch((err) => {
      console.error("Error registrando service worker:", err);
    });
  });
}

let eventoInstalacionPWA = null;
const btnInstalarApp = document.getElementById("btn-instalar-app");

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  eventoInstalacionPWA = e;
  if (btnInstalarApp) btnInstalarApp.hidden = false;
});

if (btnInstalarApp) {
  btnInstalarApp.addEventListener("click", async () => {
    if (!eventoInstalacionPWA) return;
    btnInstalarApp.hidden = true;
    eventoInstalacionPWA.prompt();
    try {
      await eventoInstalacionPWA.userChoice;
    } catch (err) {
      console.error("Error en instalacion PWA:", err);
    }
    eventoInstalacionPWA = null;
  });
}

window.addEventListener("appinstalled", () => {
  if (btnInstalarApp) btnInstalarApp.hidden = true;
  eventoInstalacionPWA = null;
});
