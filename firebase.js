import { initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyD_J5sfPWJmue1mlczHfLuW1nu6ONQOzoA",
  authDomain: "hoofprints-c593e.firebaseapp.com",
  projectId: "hoofprints-c593e",
  storageBucket: "hoofprints-c593e.firebasestorage.app",
  messagingSenderId: "174439164013",
  appId: "1:174439164013:web:f426698a2f0d45424f7764"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();
