import Swal from "sweetalert2";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";

const CHANNEL_ID = "fomet_alerts";
let channelReady = false;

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
    // Ignore on platforms where channels are unsupported
  }
}

export async function getNotificationPermission() {
  if (typeof window === "undefined") return "unsupported";

  if (Capacitor.isNativePlatform()) {
    try {
      const res = await LocalNotifications.checkPermissions();
      return res?.display || "prompt";
    } catch {
      return "unsupported";
    }
  }

  if (!("Notification" in window)) return "unsupported";
  return Notification.permission; // "granted" | "denied" | "default"
}

export async function requestNotificationPermission() {
  if (typeof window === "undefined") return "unsupported";

  if (Capacitor.isNativePlatform()) {
    try {
      await ensureAndroidChannel();
      const res = await LocalNotifications.requestPermissions();
      emitNotifChange();
      return res?.display || "denied";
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

export async function sendSystemNotification({ title, body, idpel = "", silentToast = false }) {
  if (typeof window === "undefined") return;

  playNotifSound();

  // 1. In-app toast (selalu tampil halus di pojok kanan atas saat aplikasi aktif)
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

  // 2. Native Android Local Notification (APK)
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
      // Ignore native scheduling error
    }
    return;
  }

  // 3. Web / Installed PWA Desktop Notification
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
      // Fallback to window.Notification below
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
      // Ignore browser notification failure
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
  const next = [...items, ...current].slice(0, 30);
  try {
    window.localStorage.setItem(getHistoryStorageKey(loginData), JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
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

// ====== SNAPSHOT DIFFING (ADMIN UP3 = DATA BARU, USER = STATUS SUDAH) ======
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
    // Ignore storage quota errors
  }
}

export async function checkAndNotifyPOChanges(scopedRows, loginData) {
  if (typeof window === "undefined" || !loginData || !Array.isArray(scopedRows)) {
    return;
  }

  const storageKey = getSnapshotStorageKey(loginData);
  const nextMap = buildSnapshotMap(scopedRows);

  let prevMap = null;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw) prevMap = JSON.parse(raw);
  } catch {
    prevMap = null;
  }

  // Simpan snapshot terbaru
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(nextMap));
  } catch {
    // Ignore quota errors
  }

  // Load pertama kali pada perangkat: jangan spam notifikasi data lama
  if (!prevMap || typeof prevMap !== "object") {
    return;
  }

  const role = String(loginData?.role || "USER").trim().toUpperCase();
  const isAdmin = role === "ADMINISTRATOR";
  const nowIso = new Date().toISOString();

  if (isAdmin) {
    // ADMIN / ADMIN UP3: deteksi data PO baru masuk sesuai scope unit UP3-nya
    const newEntries = [];
    Object.keys(nextMap).forEach((key) => {
      if (!prevMap[key]) {
        newEntries.push(nextMap[key]);
      }
    });

    if (newEntries.length === 0) return;

    const historyItems = newEntries.slice(0, 10).map((item, idx) => ({
      id: `${Date.now()}-${idx}`,
      type: "new_po",
      title: `Data PO Baru • Unit ${item.unit}`,
      body: `IDPEL ${item.idpel || "-"} — ${item.nama || "Tanpa Nama"} (${item.peruntukan || "PO"})`,
      idpel: item.idpel,
      unit: item.unit,
      createdAt: nowIso,
      read: false,
    }));

    appendNotificationHistory(loginData, historyItems);

    if (newEntries.length === 1) {
      const item = newEntries[0];
      await sendSystemNotification({
        title: `⚡ Data PO Baru Masuk (Unit ${item.unit})`,
        body: `IDPEL ${item.idpel || "-"} — ${item.nama || "-"} (${item.peruntukan || "PO"})`,
        idpel: item.idpel,
      });
    } else {
      const preview = newEntries
        .slice(0, 2)
        .map((x) => `${x.unit}/${x.idpel || x.nama}`)
        .join(", ");
      await sendSystemNotification({
        title: `⚡ ${newEntries.length} Data PO Baru Masuk`,
        body: `${preview}${newEntries.length > 2 ? ` dan ${newEntries.length - 2} lainnya` : ""}`,
        idpel: newEntries[0]?.idpel || "",
      });
    }
  } else {
    // USER (unit masing-masing): deteksi perubahan status menjadi "Sudah"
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

    const historyItems = completedEntries.slice(0, 10).map((item, idx) => ({
      id: `${Date.now()}-${idx}`,
      type: "status_sudah",
      title: "Setting Meter Selesai (Sudah)",
      body: `IDPEL ${item.idpel || "-"} — ${item.nama || "-"}${item.sn ? ` • SN: ${item.sn}` : ""}`,
      idpel: item.idpel,
      unit: item.unit,
      createdAt: nowIso,
      read: false,
    }));

    appendNotificationHistory(loginData, historyItems);

    if (completedEntries.length === 1) {
      const item = completedEntries[0];
      await sendSystemNotification({
        title: "✅ Setting Meter Selesai (Sudah)",
        body: `IDPEL ${item.idpel || "-"} — ${item.nama || "-"}${item.sn ? ` • SN: ${item.sn}` : ""}`,
        idpel: item.idpel,
      });
    } else {
      const preview = completedEntries
        .slice(0, 2)
        .map((x) => x.idpel || x.nama)
        .join(", ");
      await sendSystemNotification({
        title: `✅ ${completedEntries.length} Setting Meter Selesai`,
        body: `IDPEL: ${preview}${completedEntries.length > 2 ? ` dan ${completedEntries.length - 2} lainnya` : ""}`,
        idpel: completedEntries[0]?.idpel || "",
      });
    }
  }
}
