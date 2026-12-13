import { auth, db, googleProvider } from "./firebase.js";
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile
} from "firebase/auth";
import { doc, onSnapshot, serverTimestamp, setDoc } from "firebase/firestore";

const STORAGE_KEY = "hoofprints-state-v1";
const defaultState = {
  coins: 1280,
  bond: 68,
  care: [],
  mood: "Entspannt",
  wishes: []
};

let state = loadState(STORAGE_KEY);
let activeUser = null;
let guestMode = false;
let unsubscribeGame = null;
let authMode = "login";
const toast = document.querySelector("#toast");
let toastTimer;
const authScreen = document.querySelector("#auth-screen");
const appShell = document.querySelector("#app-shell");
const authError = document.querySelector("#auth-error");
const nameField = document.querySelector("#name-field");
const passwordReset = document.querySelector("#password-reset");

function loadState(key) {
  try {
    return { ...defaultState, ...JSON.parse(localStorage.getItem(key) || "{}") };
  } catch {
    return { ...defaultState };
  }
}

document.querySelector("#date-label").textContent = new Intl.DateTimeFormat("de-DE", {
  weekday: "long",
  day: "numeric",
  month: "long"
}).format(new Date()).toLocaleUpperCase("de-DE");

function save() {
  const storageKey = activeUser ? `${STORAGE_KEY}:${activeUser.uid}` : STORAGE_KEY;
  localStorage.setItem(storageKey, JSON.stringify(state));
  if (!activeUser) return;
  setDoc(doc(db, "users", activeUser.uid, "game", "state"), {
    ...state,
    updatedAt: serverTimestamp()
  }, { merge: true }).catch((error) => {
    console.error("Could not sync game state to Firestore:", error);
    announce("Cloud-Speicherung nicht verfügbar. Dein Spielstand bleibt lokal gesichert.");
  });
}

function announce(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2400);
}

function updateScreen() {
  const displayName = activeUser?.displayName || activeUser?.email?.split("@")[0] || "Mila";
  document.querySelector("#player-name").textContent = `${displayName}.`;
  document.querySelector("#signout-button").textContent = displayName.slice(0, 1).toLocaleUpperCase("de-DE");
  document.querySelector("#coins").textContent = state.coins.toLocaleString("de-DE");
  document.querySelector("#bond-value").textContent = `${state.bond}%`;
  document.querySelector("#bond-progress").style.width = `${state.bond}%`;
  document.querySelector("#daily-count").textContent = `${Math.min(state.care.length, 3)} / 3`;
  document.querySelector("#mood-text").textContent = state.mood;
  document.querySelector("#mood-face").textContent = state.mood === "Glücklich" ? "☺" : "☻";
  for (const action of state.care) {
    document.querySelectorAll(`[data-check="${action}"]`).forEach((el) => {
      el.classList.add("done");
      el.textContent = "✓";
    });
    document.querySelectorAll(".care-card").forEach((el) => {
      if (el.dataset.care === action) {
        el.classList.add("complete");
        const note = el.querySelector(".care-note");
        if (note) note.textContent = "Schon erledigt ✓";
      }
    });
  }
  document.querySelectorAll(".wishlist").forEach((button, index) => {
    const saved = state.wishes.includes(index);
    button.classList.toggle("saved", saved);
    button.textContent = saved ? "♥" : "♡";
  });
}

function completeCare(action) {
  if (state.care.includes(action)) {
    announce("Das habt ihr heute schon zusammen gemacht ♡");
    return;
  }
  state.care.push(action);
  state.bond = Math.min(100, state.bond + 3);
  state.mood = state.bond > 75 ? "Glücklich" : "Entspannt";
  save();
  updateScreen();
  const messages = {
    Füttern: "Toffee knabbert zufrieden am frischen Heu ♡",
    Putzen: "Toffees Fell glänzt – sie genießt eure Zeit ♡",
    Spielen: "Was für ein schöner gemeinsamer Moment ♡",
    Hufe: "Alle Hufe sind sauber und gesund ♡",
    Ausritt: "Ein frischer Wind, ein glückliches Pferd ♡"
  };
  announce(messages[action] || "Toffee freut sich über eure gemeinsame Zeit ♡");
}

function navigate(destination) {
  document.querySelectorAll(".view").forEach((view) => view.classList.remove("active"));
  document.querySelector(`#view-${destination}`)?.classList.add("active");
  document.querySelectorAll(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.nav === destination));
  window.scrollTo({ top: 0, behavior: "smooth" });
}

document.querySelectorAll("[data-nav]").forEach((button) => {
  button.addEventListener("click", () => navigate(button.dataset.nav));
});

document.querySelectorAll("[data-care]").forEach((button) => {
  button.addEventListener("click", () => completeCare(button.dataset.care));
});

document.querySelector("#train-button").addEventListener("click", () => {
  announce("Toffee hat heute schon genug erlebt – morgen klappt's noch besser.");
});

document.querySelector("#ride-button").addEventListener("click", () => completeCare("Ausritt"));

document.querySelector("#upgrade-button").addEventListener("click", () => {
  announce("Der Reitplatz wird auf Hofstufe 3 freigeschaltet.");
});

document.querySelectorAll(".wishlist").forEach((button, index) => {
  button.addEventListener("click", () => {
    const saved = state.wishes.includes(index);
    state.wishes = saved ? state.wishes.filter((item) => item !== index) : [...state.wishes, index];
    button.classList.toggle("saved", !saved);
    button.textContent = saved ? "♡" : "♥";
    save();
    announce(saved ? "Aus deiner Wunschliste entfernt." : "Auf deine Wunschliste gesetzt ♡");
  });
});

document.querySelectorAll(".market-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".market-tab").forEach((item) => item.classList.remove("active"));
    tab.classList.add("active");
    announce(tab.textContent.includes("Auktionen") ? "Die nächste Auktion startet bald." : "Hier findest du schöne Dinge für euren Hof.");
  });
});

function showAuthError(message) {
  authError.textContent = message;
  authError.classList.remove("success");
  authError.hidden = false;
}

function firebaseErrorMessage(error) {
  const messages = {
    "auth/email-already-in-use": "Für diese E-Mail-Adresse gibt es bereits ein Konto. Melde dich stattdessen an.",
    "auth/invalid-email": "Bitte gib eine gültige E-Mail-Adresse ein.",
    "auth/invalid-credential": "E-Mail-Adresse oder Passwort stimmen nicht.",
    "auth/user-not-found": "Für diese E-Mail-Adresse wurde kein Konto gefunden.",
    "auth/wrong-password": "Das Passwort stimmt nicht.",
    "auth/weak-password": "Dein Passwort muss mindestens 6 Zeichen lang sein.",
    "auth/operation-not-allowed": "Diese Anmeldemethode ist in Firebase noch nicht aktiviert.",
    "auth/unauthorized-domain": "Diese Adresse ist in Firebase nicht als Anmeldedomain freigegeben.",
    "auth/popup-closed-by-user": "Die Google-Anmeldung wurde geschlossen."
  };
  return messages[error.code] || "Das hat leider nicht geklappt. Bitte versuche es noch einmal.";
}

function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === "signup";
  document.querySelector("#login-mode").classList.toggle("active", !signup);
  document.querySelector("#signup-mode").classList.toggle("active", signup);
  document.querySelector("#login-mode").setAttribute("aria-selected", String(!signup));
  document.querySelector("#signup-mode").setAttribute("aria-selected", String(signup));
  document.querySelector("#auth-title").innerHTML = signup ? "Dein Hof<br /><span>beginnt hier.</span>" : "Willkommen<br /><span>zurück.</span>";
  document.querySelector(".auth-intro").textContent = signup
    ? "Erstelle dein kostenloses Konto und gib deinem Hof ein Zuhause."
    : "Melde dich an und entdecke, was es Neues auf deinem Hof gibt.";
  nameField.hidden = !signup;
  passwordReset.hidden = signup;
  document.querySelector("#auth-password").autocomplete = signup ? "new-password" : "current-password";
  document.querySelector("#auth-submit").innerHTML = signup ? "Konto erstellen <span>→</span>" : "Einloggen <span>→</span>";
  authError.hidden = true;
  authError.classList.remove("success");
}

function enterGuestMode() {
  guestMode = true;
  activeUser = null;
  state = loadState(STORAGE_KEY);
  authScreen.hidden = true;
  appShell.hidden = false;
  updateScreen();
}

document.querySelector("#login-mode").addEventListener("click", () => setAuthMode("login"));
document.querySelector("#signup-mode").addEventListener("click", () => setAuthMode("signup"));
document.querySelector("#guest-mode").addEventListener("click", enterGuestMode);

document.querySelector("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  authError.hidden = true;
  const email = document.querySelector("#auth-email").value.trim();
  const password = document.querySelector("#auth-password").value;
  try {
    if (authMode === "signup") {
      const name = document.querySelector("#auth-name").value.trim();
      if (!name) {
        showAuthError("Bitte gib deinen Vornamen ein.");
        return;
      }
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(credential.user, { displayName: name });
      activeUser = credential.user;
      updateScreen();
      await setDoc(doc(db, "users", credential.user.uid), {
        displayName: name,
        email,
        createdAt: serverTimestamp()
      }, { merge: true });
    } else {
      await signInWithEmailAndPassword(auth, email, password);
    }
  } catch (error) {
    showAuthError(firebaseErrorMessage(error));
  }
});

document.querySelector("#google-signin").addEventListener("click", async () => {
  authError.hidden = true;
  try {
    await signInWithPopup(auth, googleProvider);
  } catch (error) {
    showAuthError(firebaseErrorMessage(error));
  }
});

passwordReset.addEventListener("click", async () => {
  const email = document.querySelector("#auth-email").value.trim();
  if (!email) {
    showAuthError("Gib zuerst deine E-Mail-Adresse ein.");
    return;
  }
  try {
    await sendPasswordResetEmail(auth, email);
    authError.hidden = false;
    authError.classList.add("success");
    authError.textContent = "Wir haben dir einen Link zum Zurücksetzen des Passworts geschickt.";
  } catch (error) {
    showAuthError(firebaseErrorMessage(error));
  }
});

document.querySelector("#signout-button").addEventListener("click", async () => {
  if (!activeUser) {
    announce("Du spielst gerade als Gast – es ist kein Konto angemeldet.");
    return;
  }
  try {
    await signOut(auth);
  } catch (error) {
    announce(firebaseErrorMessage(error));
  }
});

onAuthStateChanged(auth, (user) => {
  unsubscribeGame?.();
  unsubscribeGame = null;
  activeUser = user;
  if (!user) {
    if (guestMode) return;
    state = loadState(STORAGE_KEY);
    authScreen.hidden = false;
    appShell.hidden = true;
    updateScreen();
    return;
  }

  guestMode = false;
  const storageKey = `${STORAGE_KEY}:${user.uid}`;
  state = loadState(storageKey);
  authScreen.hidden = true;
  appShell.hidden = false;
  updateScreen();

  setDoc(doc(db, "users", user.uid), {
    displayName: user.displayName || user.email?.split("@")[0] || "Pferdefreund",
    email: user.email || "",
    lastSeenAt: serverTimestamp()
  }, { merge: true }).catch((error) => {
    console.error("Could not update player profile:", error);
    announce("Dein Profil konnte gerade nicht synchronisiert werden.");
  });

  const gameRef = doc(db, "users", user.uid, "game", "state");
  unsubscribeGame = onSnapshot(gameRef, (snapshot) => {
    if (snapshot.exists()) {
      const { updatedAt, ...savedState } = snapshot.data();
      state = {
        ...defaultState,
        ...savedState,
        care: Array.isArray(savedState.care) ? savedState.care : [],
        wishes: Array.isArray(savedState.wishes) ? savedState.wishes : []
      };
      localStorage.setItem(storageKey, JSON.stringify(state));
    } else {
      setDoc(gameRef, { ...state, updatedAt: serverTimestamp() }, { merge: true }).catch((error) => {
        console.error("Could not create player game state:", error);
        announce("Dein Spielstand konnte nicht in der Cloud angelegt werden.");
      });
    }
    updateScreen();
  }, (error) => {
    console.error("Could not listen to player game state:", error);
    announce("Cloud-Spielstand nicht erreichbar. Deine lokale Sicherung bleibt erhalten.");
  });
});

updateScreen();
