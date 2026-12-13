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
import { breeds } from "./breeds.js";

const STORAGE_KEY = "hoofprints-state-v1";
const defaultState = {
  coins: 1280,
  points: 0,
  bond: 68,
  care: [],
  mood: "Entspannt",
  wishes: [],
  tutorial: { completed: [] },
  rider: { skin: "#f0c9a7", hair: "#55382b", outfit: "#657b61", hairStyle: "short" },
  training: { xp: 0, sessions: 0, discipline: "Dressur", lastTrained: "" }
};

let state = loadState(STORAGE_KEY);
let activeUser = null;
let guestMode = false;
let unsubscribeGame = null;
let authMode = "login";
let draftRider = { ...defaultState.rider };
let selectedDiscipline = "Dressur";
const toast = document.querySelector("#toast");
let toastTimer;
const authScreen = document.querySelector("#auth-screen");
const appShell = document.querySelector("#app-shell");
const authError = document.querySelector("#auth-error");
const nameField = document.querySelector("#name-field");
const passwordReset = document.querySelector("#password-reset");

function loadState(key) {
  try {
    return normalizeState(JSON.parse(localStorage.getItem(key) || "{}"));
  } catch {
    return normalizeState({});
  }
}

function normalizeState(saved = {}) {
  return {
    ...defaultState,
    ...saved,
    care: Array.isArray(saved.care) ? saved.care : [],
    wishes: Array.isArray(saved.wishes) ? saved.wishes : [],
    tutorial: {
      ...defaultState.tutorial,
      ...saved.tutorial,
      completed: Array.isArray(saved.tutorial?.completed) ? saved.tutorial.completed : []
    },
    rider: { ...defaultState.rider, ...saved.rider },
    training: { ...defaultState.training, ...saved.training }
  };
}

const tutorialSteps = [
  { id: "care", title: "Lern Toffee kennen", description: "Schenke Toffee einen kleinen Pflegemoment.", action: "Zur Pflege", view: "care" },
  { id: "horses", title: "Entdecke Toffees Profil", description: "Sieh dir ihre Werte, Persönlichkeit und Geschichte an.", action: "Pferde ansehen", view: "horses" },
  { id: "training", title: "Übt gemeinsam", description: "Wähle eine Disziplin und starte eine sanfte Trainingseinheit.", action: "Training ansehen", view: "training" },
  { id: "farm", title: "Lern deinen Hof kennen", description: "Wirf einen Blick auf Stall, Weide und Ausbau.", action: "Zum Hof", view: "farm" },
  { id: "market", title: "Stöbere auf dem Markt", description: "Entdecke Pferde, Futter und schönes Zubehör.", action: "Zum Markt", view: "market" },
  { id: "rider", title: "Gestalte deinen Reiter", description: "Wähle Hautton, Haarfarbe und Reitjacke.", action: "Reiter gestalten", view: "rider" }
];

const trainingDay = () => new Date().toISOString().slice(0, 10);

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
  document.querySelector("#player-customize-button").textContent = displayName.slice(0, 1).toLocaleUpperCase("de-DE");
  document.querySelector("#coins").textContent = state.coins.toLocaleString("de-DE");
  document.querySelector("#points").textContent = state.points.toLocaleString("de-DE");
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
  updateRiderPreview();
  renderTutorial();
  renderTrainingState();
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
  completeTutorialStep("care");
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
  const activeDestination = destination === "breeds" ? "horses" : destination === "rider" ? "home" : destination;
  document.querySelectorAll(".nav-item").forEach((item) => item.classList.toggle("active", item.dataset.nav === activeDestination));
  if (["horses", "farm", "market"].includes(destination)) completeTutorialStep(destination);
  if (destination === "rider") {
    draftRider = { ...state.rider };
    updateRiderPreview();
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

let activeBreedFilter = "Alle";

function completeTutorialStep(stepId) {
  if (!tutorialSteps.some((step) => step.id === stepId) || state.tutorial.completed.includes(stepId)) return;
  state.tutorial.completed.push(stepId);
  state.points += 20;
  save();
  updateScreen();
  announce(`Tutorial-Schritt geschafft: +20 Hufpunkte ✦`);
}

function renderTutorial() {
  const completeCount = tutorialSteps.filter((step) => state.tutorial.completed.includes(step.id)).length;
  const nextStep = tutorialSteps.find((step) => !state.tutorial.completed.includes(step.id));
  const card = document.querySelector("#tutorial-card");
  document.querySelector("#tutorial-progress-bar").style.width = `${(completeCount / tutorialSteps.length) * 100}%`;
  document.querySelector("#tutorial-count").textContent = nextStep
    ? `Schritt ${completeCount + 1} von ${tutorialSteps.length} · ${completeCount} erledigt`
    : `${tutorialSteps.length} von ${tutorialSteps.length} erledigt`;
  document.querySelector("#tutorial-checklist").innerHTML = tutorialSteps.map((step, index) => `
    <span class="tutorial-step ${state.tutorial.completed.includes(step.id) ? "done" : ""}">
      <i>${state.tutorial.completed.includes(step.id) ? "✓" : index + 1}</i>${step.title}
    </span>
  `).join("");
  if (nextStep) {
    document.querySelector("#tutorial-title").textContent = nextStep.title;
    document.querySelector("#tutorial-description").textContent = nextStep.description;
    document.querySelector("#tutorial-reward").textContent = "+20 Pkt.";
    document.querySelector("#tutorial-next").hidden = false;
    document.querySelector("#tutorial-next").innerHTML = `${nextStep.action} <span>→</span>`;
    document.querySelector("#tutorial-next").dataset.view = nextStep.view;
  } else {
    document.querySelector("#tutorial-title").textContent = "Dein Hofabenteuer kann beginnen!";
    document.querySelector("#tutorial-description").textContent = "Du hast alle Startfunktionen entdeckt und 120 Hufpunkte gesammelt. Spiel einfach in deinem Tempo weiter.";
    document.querySelector("#tutorial-reward").textContent = "FERTIG";
    document.querySelector("#tutorial-next").hidden = true;
  }
  card.classList.toggle("tutorial-complete", !nextStep);
}

function updateRiderPreview() {
  const portrait = document.querySelector("#rider-portrait");
  if (!portrait) return;
  portrait.style.setProperty("--skin", draftRider.skin);
  portrait.style.setProperty("--hair", draftRider.hair);
  portrait.style.setProperty("--outfit", draftRider.outfit);
  portrait.dataset.hairstyle = draftRider.hairStyle;
  const displayName = activeUser?.displayName || activeUser?.email?.split("@")[0] || "Mila";
  document.querySelector("#rider-preview-name").textContent = displayName;
  document.querySelectorAll("[data-rider-field]").forEach((button) => {
    button.classList.toggle("selected", button.dataset.value === draftRider[button.dataset.riderField]);
  });
  document.querySelectorAll("[data-hair-style]").forEach((button) => {
    button.classList.toggle("selected", button.dataset.hairStyle === draftRider.hairStyle);
  });
}

function renderTrainingState() {
  const xp = state.training.xp;
  document.querySelector("#training-xp").textContent = `${xp} XP`;
  document.querySelector("#training-progress").style.width = `${xp % 100}%`;
  document.querySelector("#training-message").textContent = xp >= 100
    ? "Toffee hat heute etwas Neues gelernt."
    : "Ein kleiner Schritt zählt schon.";
  const resting = state.training.lastTrained === trainingDay();
  document.querySelector("#start-training").disabled = resting;
  document.querySelector("#rest-note").textContent = resting
    ? "☼ Toffee hat heute trainiert. Jetzt ist Zeit zum Ausruhen."
    : "☼ Ruhetage gehören zum Training – heute reicht eine kurze Einheit.";
  document.querySelectorAll("[data-discipline]").forEach((button) => {
    button.classList.toggle("active", button.dataset.discipline === selectedDiscipline);
  });
}

function breedPattern(breed) {
  if (breed.pattern === "dots") {
    return `<g fill="#f3e8d4" opacity=".8"><circle cx="293" cy="145" r="7"/><circle cx="315" cy="158" r="5"/><circle cx="340" cy="147" r="6"/><circle cx="288" cy="173" r="4"/></g>`;
  }
  if (breed.pattern === "patch") {
    return `<path d="M288 126c15-10 34-7 45 4l-7 20c-11 5-24 4-36-2Z" fill="#f5eee1" opacity=".9"/>`;
  }
  if (breed.stripe) {
    return `<path d="M170 58c7 18 7 36 2 52" fill="none" stroke="#382c25" stroke-width="4" opacity=".8"/>`;
  }
  return "";
}

function renderBreedGrid() {
  const query = document.querySelector("#breed-search").value.trim().toLocaleLowerCase("de-DE");
  const visibleBreeds = breeds.filter((breed) => {
    const matchesType = activeBreedFilter === "Alle"
      || (activeBreedFilter === "Weitere" && !["Warmblut", "Kaltblut", "Pony"].includes(breed.type))
      || breed.type === activeBreedFilter;
    const matchesQuery = !query || `${breed.name} ${breed.type} ${breed.origin}`.toLocaleLowerCase("de-DE").includes(query);
    return matchesType && matchesQuery;
  });

  document.querySelector("#breed-grid").innerHTML = visibleBreeds.length
    ? visibleBreeds.map((breed) => `
      <button type="button" class="breed-card ${breed.discovered ? "discovered" : ""}" data-breed="${breed.id}">
        ${breed.photos?.length
          ? `<span class="breed-art breed-art-photos">${breed.photos.map((photo) => `
              <span class="breed-photo-option">
                <img src="${photo.src}" alt="${photo.alt}" loading="lazy" />
                <small>${photo.label}</small>
              </span>
            `).join("")}</span>`
          : `<span class="breed-art ${breed.pattern ? `pattern-${breed.pattern}` : ""}" style="--coat:${breed.coat};--mane:${breed.mane}">
              <svg viewBox="0 0 520 330" aria-hidden="true"><use href="#horse-base"></use>${breedPattern(breed)}</svg>
              ${breed.feathering ? '<i class="breed-feathers" aria-hidden="true"></i>' : ""}
            </span>`}
        <span class="breed-card-copy"><strong>${breed.name}</strong><small>${breed.type} · ${breed.origin}</small></span>
        <span class="breed-status">${breed.discovered ? "ENTDECKT" : "?"}</span>
      </button>
    `).join("")
    : '<p class="breed-empty">Keine passende Rasse gefunden. Versuch einen anderen Suchbegriff.</p>';
}

document.querySelectorAll("[data-nav]").forEach((button) => {
  button.addEventListener("click", () => navigate(button.dataset.nav));
});

document.querySelector("#tutorial-next").addEventListener("click", (event) => {
  navigate(event.currentTarget.dataset.view);
});
document.querySelector("#player-customize-button").addEventListener("click", () => navigate("rider"));

document.querySelectorAll("[data-rider-field]").forEach((button) => {
  button.addEventListener("click", () => {
    draftRider[button.dataset.riderField] = button.dataset.value;
    updateRiderPreview();
  });
});
document.querySelectorAll("[data-hair-style]").forEach((button) => {
  button.addEventListener("click", () => {
    draftRider.hairStyle = button.dataset.hairStyle;
    updateRiderPreview();
  });
});
document.querySelector("#save-rider").addEventListener("click", () => {
  state.rider = { ...draftRider };
  save();
  if (state.tutorial.completed.includes("rider")) announce("Dein Reiter-Look wurde gespeichert.");
  completeTutorialStep("rider");
  updateScreen();
});

document.querySelectorAll("[data-discipline]").forEach((button) => {
  button.addEventListener("click", () => {
    selectedDiscipline = button.dataset.discipline;
    renderTrainingState();
  });
});
document.querySelector("#start-training").addEventListener("click", () => {
  if (state.training.lastTrained === trainingDay()) {
    announce("Toffee darf sich heute ausruhen.");
    return;
  }
  state.training.discipline = selectedDiscipline;
  state.training.lastTrained = trainingDay();
  state.training.sessions += 1;
  state.training.xp += 15;
  state.points += 5;
  save();
  completeTutorialStep("training");
  updateScreen();
  announce(`${selectedDiscipline} geschafft: +15 Pferde-XP und +5 Hufpunkte ✦`);
});

document.querySelector("#breed-search").addEventListener("input", renderBreedGrid);
document.querySelectorAll("[data-breed-filter]").forEach((button) => {
  button.addEventListener("click", () => {
    activeBreedFilter = button.dataset.breedFilter;
    document.querySelectorAll("[data-breed-filter]").forEach((filter) => filter.classList.toggle("active", filter === button));
    renderBreedGrid();
  });
});
document.querySelector("#breed-grid").addEventListener("click", (event) => {
  const card = event.target.closest("[data-breed]");
  if (!card) return;
  const breed = breeds.find((entry) => entry.id === card.dataset.breed);
  if (breed?.discovered) announce(`${breed.name} ist schon in deinem Sammelalbum eingetragen.`);
  else announce(`${breed?.name}: Entdecke diese Rasse bei deinen Ausritten und Streifzügen.`);
});

document.querySelectorAll("[data-care]").forEach((button) => {
  button.addEventListener("click", () => completeCare(button.dataset.care));
});

document.querySelector("#train-button").addEventListener("click", () => navigate("training"));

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

renderBreedGrid();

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
  selectedDiscipline = state.training.discipline || "Dressur";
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
      state = normalizeState(savedState);
      selectedDiscipline = state.training.discipline || "Dressur";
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
