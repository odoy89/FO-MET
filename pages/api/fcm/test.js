import { sendPushToTokens } from "../../../lib/firebaseAdmin";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  const token = String(req.body?.token || "").trim();
  const title = String(req.body?.title || "🔔 Uji Push Notification FO-MET").trim();
  const body = String(
    req.body?.body || "Push Notification Firebase (FCM) berhasil terhubung ke perangkat ini."
  ).trim();

  if (!token) {
    return res.status(400).json({ success: false, error: "Token perangkat belum tersedia" });
  }

  try {
    const result = await sendPushToTokens([token], {
      title,
      body,
      data: { type: "test" },
    });

    if (result.skipped) {
      return res.status(200).json({
        success: false,
        fcmConfigured: false,
        error: "Server Firebase Admin belum dikonfigurasi",
      });
    }

    return res.status(200).json({ success: result.sent > 0, fcmConfigured: true, result });
  } catch (err) {
    console.error("FCM test push error:", err?.message || err);
    return res.status(500).json({ success: false, error: "Gagal mengirim test push" });
  }
}
