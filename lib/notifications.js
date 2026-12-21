import Swal from "sweetalert2";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import { PushNotifications } from "@capacitor/push-notifications";
import { getToken, onMessage } from "firebase/messaging";
import { FIREBASE_VAPID_KEY, getFirebaseWebMessaging } from "./firebaseClient";

const CHANNEL_ID = "fomet_alerts";
const FCM_TOKEN_KEY = "fomet_fcm_token";

let channelReady = false;
let nativePushListenersAttached = false;
let webForegroundListenerAttached = false;
let lastRegisteredSessionKey = "";

function getAccountKey(loginData) {
  const unit = String(loginData?.unit || "guest").trim().toLowerCase();
  const role = String(loginData?.role || "user").trim().toLowerCase();
  return `${role}_${unit}`;
}

function getSnapshotStorageKey(loginData) {
  return `fomet_po_snapshot_${getAccountKey(loginData)}`;
}

function getHistoryStorageKey(loginData) {
  return `fomet_notif_history_${getAccountKey(loginData)}`;
}

function getLiveBellStorageKey(loginData) {
  return `fomet_live_bell_${getAccountKey(loginData)}`;
}

export function getStoredFcmToken() {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(FCM_TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

function setStoredFcmToken(token) {
  if (typeof window === "undefined") return;
  try {
    if (token) window.localStorage.setItem(FCM_TOKEN_KEY, token);
    else window.localStorage.removeItem(FCM_TOKEN_KEY);
  } catch {
    // Ignore storage error
  }
}

export function emitNotifChange() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("fomet:notif-change"));
  }
}

export function playNotifSound() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1174.66, ctx.currentTime + 0.12);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // Autoplay blocked or unsupported
  }
}

async function ensureAndroidChannel() {
  if (channelReady || typeof window === "undefined" || !Capacitor.isNativePlatform()) {
    return;
  }
  try {
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: "Notifikasi FO-MET",
      description: "Pemberitahuan data PO baru (Admin UP3) dan status Sudah selesai (User)",
      importance: 5,
      visibility: 1,
      vibration: true,
      lights: true,
    });
    channelReady = true;
  } catch {
    // Ignore
  }
}

export async function getNotificationPermission() {
  if (typeof window === "undefined") return "unsupported";

  if (Capacitor.isNativePlatform()) {
    try {
      const res = await PushNotifications.checkPermissions();
      return res?.receive || "prompt";
    } catch {
      try {
        const localRes = await LocalNotifications.checkPermissions();
        return localRes?.display || "prompt";
      } catch {
        return "unsupported";
      }
    }
  }

  if (!("Notification" in window)) return "unsupported";
  return Notification.permission;
}

export async function requestNotificationPermission() {
  if (typeof window === "undefined") return "unsupported";

  if (Capacitor.isNativePlatform()) {
    try {
      await ensureAndroidChannel();
      const pushRes = await PushNotifications.requestPermissions();
      await LocalNotifications.requestPermissions().catch(() => {});
      emitNotifChange();
      return pushRes?.receive || "denied";
    } catch {
      return "denied";
    }
  }

  if (!("Notification" in window)) return "unsupported";
  try {
    const perm = await Notification.requestPermission();
    emitNotifChange();
    return perm;
  } catch {
    return "denied";
  }
}

async function postTokenToServer(token, loginData, platform) {
  if (!token || !loginData) return false;
  setStoredFcmToken(token);

  const sessionKey = `${token}|${loginData.unit}|${loginData.role}|${platform}`;
  if (lastRegisteredSessionKey === sessionKey) {
    return true;
  }
  lastRegisteredSessionKey = sessionKey;

  try {
    const res = await fetch("/api/fcm/register", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        token,
        unit: loginData.unit,
        role: loginData.role,
        nama: loginData.nama || loginData.unit,
        platform,
      }),
    });
    const json = await res.json();
    emitNotifChange();
    return Boolean(json?.success);
  } catch {
    lastRegisteredSessionKey = "";
    return false;
  }
}

export async function registerFcmDevice(loginData) {
  if (typeof window === "undefined" || !loginData) return null;

  // 1. Android Native APK (Capacitor PushNotifications -> Firebase FCM)
  if (Capacitor.isNativePlatform()) {
    try {
      await ensureAndroidChannel();
      const perm = await PushNotifications.checkPermissions();
      if (perm?.receive !== "granted") {
        return null;
      }

      if (!nativePushListenersAttached) {
        nativePushListenersAttached = true;

        await PushNotifications.addListener("registration", async (tokenObj) => {
          const token = tokenObj?.value;
          if (!token) return;
          let latestLogin = loginData;
          try {
            const raw = window.localStorage.getItem("loginData");
            if (raw) latestLogin = JSON.parse(raw);
          } catch {
            // Keep closure loginData
          }
          await postTokenToServer(token, latestLogin, "android");
        });

        await PushNotifications.addListener("pushNotificationReceived", async (notification) => {
          const title = notification?.title || notification?.data?.title || "Notifikasi FO-MET";
          const body = notification?.body || notification?.data?.body || "";
          const idpel = notification?.data?.idpel || "";
          const type = notification?.data?.type || "new_po";

          let latestLogin = loginData;
          try {
            const raw = window.localStorage.getItem("loginData");
            if (raw) latestLogin = JSON.parse(raw);
          } catch {
            // Keep
          }

          appendNotificationHistory(latestLogin, [
            {
              id: `${Date.now()}-fcm`,
              type,
              title,
              body,
              idpel,
              unit: notification?.data?.unit || "",
              createdAt: new Date().toISOString(),
              read: false,
            },
          ]);

          await sendSystemNotification({ title, body, idpel });
          window.dispatchEvent(new CustomEvent("fomet:po-push-received"));
        });

        await PushNotifications.addListener("pushNotificationActionPerformed", (action) => {
          const idpel = action?.notification?.data?.idpel;
          if (idpel) {
            window.dispatchEvent(new CustomEvent("fomet:focus-idpel", { detail: { idpel } }));
          }
        });
      }

      await PushNotifications.register();
      return getStoredFcmToken() || "registered";
    } catch {
      return null;
    }
  }

  // 2. Web / Installed Laptop PWA (Firebase Web Messaging)
  if (!("Notification" in window) || Notification.permission !== "granted") {
    return null;
  }

  try {
    const messaging = await getFirebaseWebMessaging();
    if (!messaging) return null;

    let swReg = null;
    if ("serviceWorker" in navigator) {
      swReg = await navigator.serviceWorker.register("/firebase-messaging-sw.js");
      await navigator.serviceWorker.ready;
    }

    const token = await getToken(messaging, {
      vapidKey: FIREBASE_VAPID_KEY,
      serviceWorkerRegistration: swReg || undefined,
    });

    if (token) {
      await postTokenToServer(token, loginData, "web");
    }

    if (!webForegroundListenerAttached) {
      webForegroundListenerAttached = true;
      onMessage(messaging, (payload) => {
        const title = payload?.notification?.title || payload?.data?.title || "Notifikasi FO-MET";
        const body = payload?.notification?.body || payload?.data?.body || "";
        const idpel = payload?.data?.idpel || "";
        const type = payload?.data?.type || "new_po";

        let latestLogin = loginData;
        try {
          const raw = window.localStorage.getItem("loginData");
          if (raw) latestLogin = JSON.parse(raw);
        } catch {
          // Keep
        }

        appendNotificationHistory(latestLogin, [
          {
            id: `${Date.now()}-fcm`,
            type,
            title,
            body,
            idpel,
            unit: payload?.data?.unit || "",
            createdAt: new Date().toISOString(),
            read: false,
          },
        ]);

        sendSystemNotification({ title, body, idpel });
        window.dispatchEvent(new CustomEvent("fomet:po-push-received"));
      });
    }

    return token || null;
  } catch {
    return null;
  }
}

export async function unregisterFcmDevice() {
  const token = getStoredFcmToken();
  lastRegisteredSessionKey = "";
  setStoredFcmToken("");
  if (!token) return;
  try {
    await fetch("/api/fcm/register", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    });
  } catch {
    // Ignore
  }
  emitNotifChange();
}

export async function sendServerTestPush({ title, body }) {
  const token = getStoredFcmToken();
  if (token) {
    try {
      const res = await fetch("/api/fcm/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, title, body }),
      });
      const json = await res.json();
      if (json?.success) {
        return { via: "fcm", success: true };
      }
    } catch {
      // Fallback below
    }
  }

  await sendSystemNotification({ title, body });
  return { via: "local", success: true };
}

export async function sendSystemNotification({ title, body, idpel = "", silentToast = false }) {
  if (typeof window === "undefined") return;

  playNotifSound();

  if (!silentToast) {
    Swal.fire({
      toast: true,
      position: "top-end",
      icon: "info",
      title,
      text: body,
      showConfirmButton: false,
      timer: 5000,
      timerProgressBar: true,
    });
  }

  if (Capacitor.isNativePlatform()) {
    try {
      await ensureAndroidChannel();
      const perm = await LocalNotifications.checkPermissions();
      if (perm?.display === "granted") {
        const notifId = Math.floor(Date.now() % 2000000000);
        await LocalNotifications.schedule({
          notifications: [
            {
              id: notifId,
              title,
              body,
              channelId: CHANNEL_ID,
              extra: { idpel },
              schedule: { at: new Date(Date.now() + 200) },
            },
          ],
        });
      }
    } catch {
      // Ignore
    }
    return;
  }

  if ("Notification" in window && Notification.permission === "granted") {
    const targetUrl = idpel
      ? `/dashboard?search=${encodeURIComponent(idpel)}`
      : "/dashboard";

    try {
      if ("serviceWorker" in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && reg.showNotification) {
          await reg.showNotification(title, {
            body,
            icon: "/fomet.png",
            badge: "/icons/icon-96.webp",
            tag: `fomet-${idpel || Date.now()}`,
            renotify: true,
            data: { url: targetUrl },
          });
          return;
        }
      }
    } catch {
      // Fallback
    }

    try {
      const notif = new Notification(title, {
        body,
        icon: "/fomet.png",
      });
      notif.onclick = () => {
        window.focus();
        if (idpel) {
          window.dispatchEvent(new CustomEvent("fomet:focus-idpel", { detail: { idpel } }));
        }
        notif.close();
      };
    } catch {
      // Ignore
    }
  }
}

// ====== NOTIFICATION HISTORY (BELL DROPDOWN) ======
export function getNotificationHistory(loginData) {
  if (typeof window === "undefined" || !loginData) return [];
  try {
    const raw = window.localStorage.getItem(getHistoryStorageKey(loginData));
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function appendNotificationHistory(loginData, items) {
  if (typeof window === "undefined" || !loginData || !items.length) return;
  const current = getNotificationHistory(loginData);
  const existingKeys = new Set(
    current.map((c) => `${c.type}|${c.idpel || ""}|${c.title || ""}`)
  );
  const uniqueNew = items.filter(
    (item) => !existingKeys.has(`${item.type}|${item.idpel || ""}|${item.title || ""}`)
  );
  if (!uniqueNew.length) return;
  const next = [...uniqueNew, ...current].slice(0, 30);
  try {
    window.localStorage.setItem(getHistoryStorageKey(loginData), JSON.stringify(next));
  } catch {
    // Ignore
  }
  emitNotifChange();
}

export function getLiveBellData(loginData) {
  if (typeof window === "undefined" || !loginData) {
    return { totalPending: 0, pendingItems: [], recentCompleted: [] };
  }
  try {
    const raw = window.localStorage.getItem(getLiveBellStorageKey(loginData));
    const parsed = JSON.parse(raw || "null");
    if (parsed && typeof parsed === "object") {
      return {
        totalPending: Number(parsed.totalPending || 0),
        pendingItems: Array.isArray(parsed.pendingItems) ? parsed.pendingItems : [],
        recentCompleted: Array.isArray(parsed.recentCompleted) ? parsed.recentCompleted : [],
      };
    }
  } catch {
    // Ignore
  }
  return { totalPending: 0, pendingItems: [], recentCompleted: [] };
}

export function syncLiveBellData(scopedRows, loginData) {
  if (typeof window === "undefined" || !loginData || !Array.isArray(scopedRows)) {
    return;
  }

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
    now.getDate()
  ).padStart(2, "0")}`;

  const role = String(loginData?.role || "USER").trim().toUpperCase();
  const isMonitoringRole = role === "ADMINISTRATOR" || role === "VIEWER";

  let payload;

  if (isMonitoringRole) {
    const pendingRows = scopedRows.filter(
      (r) => Array.isArray(r) && r.length >= 13 && String(r[12] || "").trim().toLowerCase() !== "sudah"
    );

    const pendingItems = pendingRows.slice(0, 50).map((r, idx) => {
      const tanggal = String(r[0] || "").trim();
      const unit = String(r[1] || "").trim();
      const pemohon = String(r[2] || "").trim();
      const idpel = String(r[3] || "").trim();
      const nama = String(r[4] || "").trim();
      const tarif = String(r[5] || "").trim();
      const daya = String(r[6] || "").trim();
      const peruntukan = String(r[11] || "").trim();
      const tarifDaya = [tarif, daya ? `${daya} VA` : ""].filter(Boolean).join(" / ");

      return {
        id: `pending-${tanggal}-${unit}-${idpel}-${idx}`,
        type: "pending_po",
        title: `Unit ${unit} • ${nama || "Tanpa Nama"}`,
        tarifDaya: tarifDaya || "-",
        peruntukan: peruntukan || "-",
        body: `IDPEL ${idpel || "-"}${pemohon ? ` • ${pemohon}` : ""}`,
        idpel,
        unit,
        tanggal,
        isToday: tanggal === todayStr,
        read: false,
      };
    });

    payload = {
      totalPending: pendingRows.length,
      pendingItems,
      recentCompleted: [],
    };
  } else {
    const completedRows = scopedRows.filter(
      (r) => Array.isArray(r) && r.length >= 13 && String(r[12] || "").trim().toLowerCase() === "sudah"
    );

    const recentCompleted = completedRows.slice(0, 15).map((r, idx) => {
      const tanggal = String(r[0] || "").trim();
      const unit = String(r[1] || "").trim();
      const idpel = String(r[3] || "").trim();
      const nama = String(r[4] || "").trim();
      const tarif = String(r[5] || "").trim();
      const daya = String(r[6] || "").trim();
      const sn = String(r[9] || "").trim();
      const peruntukan = String(r[11] || "").trim();
      const tarifDaya = [tarif, daya ? `${daya} VA` : ""].filter(Boolean).join(" / ");

      return {
        id: `done-${tanggal}-${unit}-${idpel}-${idx}`,
        type: "status_sudah",
        title: `Unit ${unit} • ${nama || "Tanpa Nama"}`,
        tarifDaya: tarifDaya || "-",
        peruntukan: peruntukan || "-",
        body: `IDPEL ${idpel || "-"}${sn ? ` • SN: ${sn}` : ""}`,
        idpel,
        unit,
        tanggal,
        isToday: tanggal === todayStr,
        read: true,
      };
    });

    const pendingCount = scopedRows.filter(
      (r) => Array.isArray(r) && r.length >= 13 && String(r[12] || "").trim().toLowerCase() !== "sudah"
    ).length;

    payload = {
      totalPending: pendingCount,
      pendingItems: [],
      recentCompleted,
    };
  }

  try {
    window.localStorage.setItem(getLiveBellStorageKey(loginData), JSON.stringify(payload));
  } catch {
    // Ignore
  }
  emitNotifChange();
}

export function markAllNotificationsRead(loginData) {
  if (typeof window === "undefined" || !loginData) return;
  const current = getNotificationHistory(loginData);
  const next = current.map((n) => ({ ...n, read: true }));
  try {
    window.localStorage.setItem(getHistoryStorageKey(loginData), JSON.stringify(next));
  } catch {
    // Ignore
  }
  emitNotifChange();
}

export function clearNotificationHistory(loginData) {
  if (typeof window === "undefined" || !loginData) return;
  try {
    window.localStorage.removeItem(getHistoryStorageKey(loginData));
  } catch {
    // Ignore
  }
  emitNotifChange();
}

// ====== SNAPSHOT DIFFING (FALLBACK POLLING) ======
function buildSnapshotMap(scopedRows) {
  const map = {};
  const counts = {};

  (scopedRows || []).forEach((r) => {
    if (!Array.isArray(r) || r.length < 13) return;
    const tanggal = String(r[0] || "").trim();
    const unit = String(r[1] || "").trim().replace(/\s/g, "");
    const idpel = String(r[3] || "").trim();
    const nama = String(r[4] || "").trim();
    const peruntukan = String(r[11] || "").trim();
    const status = String(r[12] || "").trim();

    const baseKey = `${tanggal}|${unit}|${idpel}|${nama}|${peruntukan}`;
    counts[baseKey] = (counts[baseKey] || 0) + 1;
    const key = counts[baseKey] > 1 ? `${baseKey}#${counts[baseKey]}` : baseKey;

    map[key] = {
      status,
      unit,
      idpel,
      nama,
      tarif: String(r[5] || "").trim(),
      daya: String(r[6] || "").trim(),
      peruntukan,
      sn: String(r[9] || "").trim(),
      tanggal,
    };
  });

  return map;
}

export function saveSnapshotSilently(scopedRows, loginData) {
  if (typeof window === "undefined" || !loginData || !Array.isArray(scopedRows)) {
    return;
  }
  try {
    const nextMap = buildSnapshotMap(scopedRows);
    window.localStorage.setItem(getSnapshotStorageKey(loginData), JSON.stringify(nextMap));
  } catch {
    // Ignore
  }
  syncLiveBellData(scopedRows, loginData);
}

export async function checkAndNotifyPOChanges(scopedRows, loginData) {
  if (typeof window === "undefined" || !loginData || !Array.isArray(scopedRows)) {
    return;
  }

  // Selalu sinkronkan daftar aktif lonceng (Admin = status Belum, User = terbaru Sudah)
  syncLiveBellData(scopedRows, loginData);

  const storageKey = getSnapshotStorageKey(loginData);
  const nextMap = buildSnapshotMap(scopedRows);

  let prevMap = null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw) prevMap = JSON.parse(raw);
  } catch {
    prevMap = null;
  }

  try {
    window.localStorage.setItem(storageKey, JSON.stringify(nextMap));
  } catch {
    // Ignore
  }

  if (!prevMap || typeof prevMap !== "object") {
    return;
  }

  // Jika FCM token aktif, kita tetap simpan riwayat (agar saat buka app setelah background push tetap muncul),
  // tapi tidak perlu kirim OS popup lokal ganda.
  const hasFcm = Boolean(getStoredFcmToken());

  const role = String(loginData?.role || "USER").trim().toUpperCase();
  const isMonitoringRole = role === "ADMINISTRATOR" || role === "VIEWER";
  const nowIso = new Date().toISOString();

  if (isMonitoringRole) {
    const newEntries = [];
    Object.keys(nextMap).forEach((key) => {
      if (!prevMap[key]) newEntries.push(nextMap[key]);
    });

    if (newEntries.length === 0) return;

    const historyItems = newEntries.slice(0, 10).map((item, idx) => {
      const td = [item.tarif, item.daya ? `${item.daya} VA` : ""].filter(Boolean).join("/");
      return {
        id: `${Date.now()}-${idx}`,
        type: "new_po",
        title: `Unit ${item.unit} • ${item.nama || "Tanpa Nama"}`,
        body: `${td ? `${td} • ` : ""}${item.peruntukan || "PO"} • IDPEL ${item.idpel || "-"}`,
        idpel: item.idpel,
        unit: item.unit,
        createdAt: nowIso,
        read: false,
      };
    });

    appendNotificationHistory(loginData, historyItems);

    if (hasFcm) return;

    if (newEntries.length === 1) {
      const item = newEntries[0];
      const td = [item.tarif, item.daya ? `${item.daya} VA` : ""].filter(Boolean).join("/");
      await sendSystemNotification({
        title: `⚡ PO Baru • Unit ${item.unit} (${item.peruntukan || "PO"})`,
        body: `${item.nama || "-"}${td ? ` • ${td}` : ""} • IDPEL ${item.idpel || "-"}`,
        idpel: item.idpel,
      });
    } else {
      const first = newEntries[0];
      const td = [first?.tarif, first?.daya ? `${first.daya} VA` : ""].filter(Boolean).join("/");
      await sendSystemNotification({
        title: `⚡ ${newEntries.length} Data PO Baru Masuk`,
        body: `Unit ${first?.unit || "-"} • ${first?.nama || "-"}${td ? ` (${td})` : ""} (${first?.peruntukan || "PO"}) & ${newEntries.length - 1} lainnya`,
        idpel: first?.idpel || "",
      });
    }
  } else {
    const completedEntries = [];
    Object.keys(nextMap).forEach((key) => {
      const prev = prevMap[key];
      const curr = nextMap[key];
      const prevStatus = String(prev?.status || "").trim().toLowerCase();
      const currStatus = String(curr?.status || "").trim().toLowerCase();

      if (prev && prevStatus !== "sudah" && currStatus === "sudah") {
        completedEntries.push(curr);
      }
    });

    if (completedEntries.length === 0) return;

    const historyItems = completedEntries.slice(0, 10).map((item, idx) => {
      const td = [item.tarif, item.daya ? `${item.daya} VA` : ""].filter(Boolean).join("/");
      return {
        id: `${Date.now()}-${idx}`,
        type: "status_sudah",
        title: `Unit ${item.unit} • ${item.nama || "Tanpa Nama"}`,
        body: `${td ? `${td} • ` : ""}${item.peruntukan || "PO"} • IDPEL ${item.idpel || "-"}${item.sn ? ` • SN: ${item.sn}` : ""}`,
        idpel: item.idpel,
        unit: item.unit,
        createdAt: nowIso,
        read: false,
      };
    });

    appendNotificationHistory(loginData, historyItems);

    if (hasFcm) return;

    if (completedEntries.length === 1) {
      const item = completedEntries[0];
      const td = [item.tarif, item.daya ? `${item.daya} VA` : ""].filter(Boolean).join("/");
      await sendSystemNotification({
        title: `✅ Selesai (Sudah) • Unit ${item.unit} (${item.peruntukan || "PO"})`,
        body: `${item.nama || "-"}${td ? ` • ${td}` : ""}${item.sn ? ` • SN: ${item.sn}` : ""}`,
        idpel: item.idpel,
      });
    } else {
      const first = completedEntries[0];
      const td = [first?.tarif, first?.daya ? `${first.daya} VA` : ""].filter(Boolean).join("/");
      await sendSystemNotification({
        title: `✅ ${completedEntries.length} Setting Meter Selesai`,
        body: `${first?.nama || "-"}${td ? ` (${td})` : ""} & ${completedEntries.length - 1} lainnya`,
        idpel: first?.idpel || "",
      });
    }
  }
}
