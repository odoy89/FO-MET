import { initializeApp, getApps, getApp } from "firebase/app";
import { getMessaging, isSupported } from "firebase/messaging";

export const FIREBASE_WEB_CONFIG = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY || "AIzaSyDpIvH8028E1DVksL6Cq3qm7Xo2v8t9yqo",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN || "fo-met-app.firebaseapp.com",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "fo-met-app",
  storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "fo-met-app.firebasestorage.app",
  messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "914410222855",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID || "1:914410222855:web:398df072aab8cb00da01a2",
};

export const FIREBASE_VAPID_KEY =
  process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY ||
  "BPxt0RR4isuwOFq8cOqDmjhDrfwamup8K7UwxO34KZkLEMUP0uN9AluingZB1ZwSMn0YDqDMm16RK_k9qDxQwe4";

export function getFirebaseClientApp() {
  if (typeof window === "undefined") return null;
  return getApps().length > 0 ? getApp() : initializeApp(FIREBASE_WEB_CONFIG);
}

export async function getFirebaseWebMessaging() {
  if (typeof window === "undefined") return null;
  try {
    const supported = await isSupported();
    if (!supported) return null;
    const app = getFirebaseClientApp();
    return app ? getMessaging(app) : null;
  } catch {
    return null;
  }
}
