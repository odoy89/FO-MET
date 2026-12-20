import admin from "firebase-admin";
import crypto from "crypto";

function parseServiceAccount() {
  const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_B64;
  if (b64) {
    try {
      const decoded = Buffer.from(b64, "base64").toString("utf8");
      return JSON.parse(decoded);
    } catch (e) {
      console.error("Failed to parse FIREBASE_SERVICE_ACCOUNT_B64:", e?.message);
    }
  }

  const rawJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  if (rawJson) {
    try {
      return JSON.parse(rawJson);
    } catch (e) {
      console.error("Failed to parse FIREBASE_SERVICE_ACCOUNT_JSON:", e?.message);
    }
  }

  return null;
}

export function getFirebaseAdmin() {
  if (admin.apps.length > 0) {
    return admin.apps[0];
  }

  const serviceAccount = parseServiceAccount();
  if (!serviceAccount) {
    return null;
  }

  try {
    return admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
      projectId: serviceAccount.project_id || "fo-met-app",
    });
  } catch (err) {
    console.error("Firebase Admin init error:", err?.message || err);
    return null;
  }
}

export function getFirestoreDb() {
  const app = getFirebaseAdmin();
  return app ? admin.firestore(app) : null;
}

export function getAdminMessaging() {
  const app = getFirebaseAdmin();
  return app ? admin.messaging(app) : null;
}

export function hashToken(token) {
  return crypto.createHash("sha256").update(String(token)).digest("hex").slice(0, 40);
}

export async function sendPushToTokens(tokens, { title, body, data = {} }) {
  const uniqueTokens = Array.from(new Set((tokens || []).filter(Boolean)));
  if (!uniqueTokens.length) return { sent: 0, failed: 0 };

  const messaging = getAdminMessaging();
  const db = getFirestoreDb();
  if (!messaging) return { sent: 0, failed: 0, skipped: true };

  const stringData = {};
  Object.entries(data || {}).forEach(([k, v]) => {
    stringData[k] = String(v ?? "");
  });
  stringData.title = title;
  stringData.body = body;

  const targetLink = stringData.idpel
    ? `https://fo-met.vercel.app/dashboard?search=${encodeURIComponent(stringData.idpel)}`
    : "https://fo-met.vercel.app/dashboard";

  const response = await messaging.sendEachForMulticast({
    tokens: uniqueTokens,
    notification: {
      title,
      body,
    },
    data: stringData,
    android: {
      priority: "high",
      notification: {
        channelId: "fomet_alerts",
        priority: "max",
        defaultSound: true,
        defaultVibrateTimings: true,
      },
    },
    webpush: {
      headers: {
        Urgency: "high",
      },
      notification: {
        title,
        body,
        icon: "https://fo-met.vercel.app/fomet.png",
        badge: "https://fo-met.vercel.app/icons/icon-96.webp",
      },
      fcmOptions: {
        link: targetLink,
      },
    },
  });

  // Hapus otomatis token yang sudah expired / uninstall dari Firestore
  if (db && response.failureCount > 0) {
    const removals = [];
    response.responses.forEach((resp, idx) => {
      if (!resp.success) {
        const code = resp.error?.code || "";
        if (
          code === "messaging/registration-token-not-registered" ||
          code === "messaging/invalid-registration-token"
        ) {
          const badToken = uniqueTokens[idx];
          removals.push(
            db.collection("fcm_tokens").doc(hashToken(badToken)).delete().catch(() => {})
          );
        }
      }
    });
    if (removals.length) {
      await Promise.all(removals);
    }
  }

  return {
    sent: response.successCount,
    failed: response.failureCount,
  };
}
