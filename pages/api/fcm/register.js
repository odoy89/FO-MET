import { getFirestoreDb, hashToken } from "../../../lib/firebaseAdmin";
import { getAdminScopeUnits, normalizeNamaAdmin } from "../../../lib/adminScope";

export default async function handler(req, res) {
  const db = getFirestoreDb();

  if (req.method === "DELETE") {
    const token = String(req.body?.token || "").trim();
    if (!token) {
      return res.status(400).json({ success: false, error: "Token wajib diisi" });
    }
    if (!db) {
      return res.status(200).json({ success: true, fcmConfigured: false });
    }
    try {
      await db.collection("fcm_tokens").doc(hashToken(token)).delete();
      return res.status(200).json({ success: true, fcmConfigured: true });
    } catch (err) {
      console.error("FCM unregister error:", err?.message || err);
      return res.status(500).json({ success: false, error: "Gagal menghapus token" });
    }
  }

  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  const token = String(req.body?.token || "").trim();
  const unit = String(req.body?.unit || "").trim().replace(/\s/g, "");
  const role = String(req.body?.role || "USER").trim().toUpperCase();
  const nama = String(req.body?.nama || unit || "User").trim();
  const platform = String(req.body?.platform || "web").trim().toLowerCase();

  if (!token || !unit) {
    return res.status(400).json({ success: false, error: "Token dan unit wajib diisi" });
  }

  if (!db) {
    return res.status(200).json({
      success: true,
      fcmConfigured: false,
      message: "Firebase Admin belum dikonfigurasi di server.",
    });
  }

  try {
    const scopeUnits =
      role === "ADMINISTRATOR" || role === "VIEWER"
        ? getAdminScopeUnits(nama, unit)
        : [unit];

    await db
      .collection("fcm_tokens")
      .doc(hashToken(token))
      .set(
        {
          token,
          unit,
          role,
          nama: normalizeNamaAdmin(nama, unit),
          scopeUnits,
          platform,
          updatedAt: new Date().toISOString(),
        },
        { merge: true }
      );

    return res.status(200).json({ success: true, fcmConfigured: true });
  } catch (err) {
    console.error("FCM register error:", err?.message || err);
    return res.status(500).json({ success: false, error: "Gagal menyimpan token FCM" });
  }
}
