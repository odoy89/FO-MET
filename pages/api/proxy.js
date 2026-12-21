import { getFirestoreDb, sendPushToTokens } from "../../lib/firebaseAdmin";
import { getScopeUnitsForAccount } from "../../lib/adminScope";

export const config = {
  api: {
    bodyParser: {
      sizeLimit: "10mb",
    },
  },
};

const ALLOWED_ACTIONS = new Set([
  "login",
  "getPOData",
  "getTarifOptions",
  "getTarifData",
  "getDataKWH",
  "tambahDataPOMulti",
  "hapusDataPO",
  "ubahStatus",
  "uploadFile",
  "getUsers",
  "tambahUser",
  "hapusUser",
  "tambahTarif",
  "hapusTarif",
  "getKWHMaster",
  "tambahKWH",
  "hapusKWH",
]);

async function triggerPushForNewPO(rows, senderToken = "") {
  const newRows = (Array.isArray(rows) ? rows : []).filter((r) => !r?.rowNumber);
  if (!newRows.length) return;

  const db = getFirestoreDb();
  if (!db) return;

  const snap = await db
    .collection("fcm_tokens")
    .where("role", "==", "ADMINISTRATOR")
    .get();

  if (snap.empty) return;

  const adminDocs = snap.docs
    .map((d) => d.data())
    .filter((d) => d?.token && d.token !== senderToken);

  if (!adminDocs.length) return;

  // Group new rows per recipient admin token (each Admin UP3 only gets rows in their UP3 scope)
  const tokenToRows = new Map();
  adminDocs.forEach((doc) => {
    const scope = Array.isArray(doc.scopeUnits) ? doc.scopeUnits : [];
    const matched = newRows.filter((row) => {
      const unit = String(row?.unit || "").trim().replace(/\s/g, "");
      // Admin super (scope kosong) menerima semua; Admin UP3 hanya menerima unit wilayahnya
      return scope.length === 0 || scope.includes(unit);
    });

    if (matched.length > 0) {
      tokenToRows.set(doc.token, matched);
    }
  });

  if (tokenToRows.size === 0) return;

  // Group tokens that share the exact same notification message for efficient multicast
  const buckets = new Map();
  tokenToRows.forEach((matchedRows, token) => {
    let title;
    let body;
    let firstIdpel = String(matchedRows[0]?.idpel || "").trim();
    let firstUnit = String(matchedRows[0]?.unit || "").trim();

    if (matchedRows.length === 1) {
      const r = matchedRows[0];
      const tarif = String(r.tarif || "").trim();
      const daya = String(r.daya || "").trim();
      const td = [tarif, daya ? `${daya} VA` : ""].filter(Boolean).join("/");
      const peruntukan = String(r.peruntukan || "PO").trim();
      title = `⚡ PO Baru • Unit ${firstUnit || "-"} (${peruntukan})`;
      body = `${r.nama || "-"}${td ? ` • ${td}` : ""} • IDPEL ${firstIdpel || "-"}`;
    } else {
      const first = matchedRows[0];
      const tarif = String(first?.tarif || "").trim();
      const daya = String(first?.daya || "").trim();
      const td = [tarif, daya ? `${daya} VA` : ""].filter(Boolean).join("/");
      const peruntukan = String(first?.peruntukan || "PO").trim();
      title = `⚡ ${matchedRows.length} Data PO Baru Masuk`;
      body = `Unit ${firstUnit || "-"} • ${first?.nama || "-"}${td ? ` (${td})` : ""} (${peruntukan}) & ${matchedRows.length - 1} lainnya`;
    }

    const bucketKey = `${title}|||${body}`;
    if (!buckets.has(bucketKey)) {
      buckets.set(bucketKey, {
        title,
        body,
        idpel: firstIdpel,
        unit: firstUnit,
        tokens: [],
      });
    }
    buckets.get(bucketKey).tokens.push(token);
  });

  await Promise.all(
    Array.from(buckets.values()).map((b) =>
      sendPushToTokens(b.tokens, {
        title: b.title,
        body: b.body,
        data: {
          type: "new_po",
          idpel: b.idpel,
          unit: b.unit,
        },
      })
    )
  );
}

async function triggerPushForStatusSudah(notifMeta) {
  const unit = String(notifMeta?.unit || "").trim().replace(/\s/g, "");
  if (!unit) return;

  const db = getFirestoreDb();
  if (!db) return;

  const snap = await db
    .collection("fcm_tokens")
    .where("role", "==", "USER")
    .where("unit", "==", unit)
    .get();

  if (snap.empty) return;

  const tokens = snap.docs.map((d) => d.data()?.token).filter(Boolean);
  if (!tokens.length) return;

  const idpel = String(notifMeta?.idpel || "").trim();
  const nama = String(notifMeta?.nama || "").trim();
  const tarif = String(notifMeta?.tarif || "").trim();
  const daya = String(notifMeta?.daya || "").trim();
  const peruntukan = String(notifMeta?.peruntukan || "PO").trim();
  const sn = String(notifMeta?.sn || "").trim();
  const td = [tarif, daya ? `${daya} VA` : ""].filter(Boolean).join("/");

  await sendPushToTokens(tokens, {
    title: `✅ Selesai (Sudah) • Unit ${unit} (${peruntukan})`,
    body: `${nama || "-"}${td ? ` • ${td}` : ""} • IDPEL ${idpel || "-"}${sn ? ` • SN: ${sn}` : ""}`,
    data: {
      type: "status_sudah",
      idpel,
      unit,
    },
  });
}

const WRITE_ACTIONS = new Set([
  "tambahDataPOMulti",
  "hapusDataPO",
  "ubahStatus",
  "uploadFile",
  "tambahUser",
  "hapusUser",
  "tambahTarif",
  "hapusTarif",
  "tambahKWH",
  "hapusKWH",
]);

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed",
    });
  }

  const action = req.body?.action;
  if (!action || !ALLOWED_ACTIONS.has(action)) {
    return res.status(400).json({
      success: false,
      error: "Action tidak valid",
    });
  }

  // Kunci proteksi sisi server: akun VIEWER (berdasarkan actorRole / roleLogin) tidak boleh melakukan aksi tulis/hapus
  // Note: jangan pakai req.body.role untuk tambahUser karena itu role user baru yang sedang dibuat oleh Admin
  const actorRole = String(
    req.body?.actorRole ||
      req.body?.roleLogin ||
      (action === "tambahUser" ? "" : req.body?.role) ||
      ""
  )
    .trim()
    .toUpperCase();

  if (actorRole === "VIEWER" && WRITE_ACTIONS.has(action)) {
    return res.status(403).json({
      success: false,
      error: "Akun VIEWER hanya memiliki akses lihat saja (read-only).",
    });
  }

  const url = process.env.APPSCRIPT_URL || process.env.NEXT_PUBLIC_APPSCRIPT_URL;

  if (!url) {
    return res.status(500).json({
      success: false,
      error: "ENV APPSCRIPT_URL / NEXT_PUBLIC_APPSCRIPT_URL belum diset",
    });
  }

  // Pisahkan metadata push/viewer agar payload ke Apps Script tetap 100% asli
  const { notifMeta, senderToken, viewerNama, actorRole: _ignoredActorRole, ...gasBody } =
    req.body || {};

  // Untuk VIEWER pada getPOData: minta data lengkap ke Apps Script lalu saring ketat di server sesuai scope UP3/UID
  const reqDataRole = String(gasBody.role || actorRole || "").trim().toUpperCase();
  const isViewerFetch = action === "getPOData" && reqDataRole === "VIEWER";
  const outgoingBody = isViewerFetch
    ? { ...gasBody, role: "ADMINISTRATOR" }
    : gasBody;

  try {
    const gasRes = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(outgoingBody),
    });

    const text = await gasRes.text();

    let json;
    try {
      json = JSON.parse(text);
    } catch (e) {
      return res.status(502).json({
        success: false,
        error: "Response bukan JSON dari Apps Script",
      });
    }

    // Filter ketat data untuk VIEWER UP3 (VIEWER UID -> scope kosong = tampil semua UP3)
    if (isViewerFetch && Array.isArray(json?.data)) {
      const scopeUnits = getScopeUnitsForAccount(viewerNama || gasBody.nama, gasBody.unit);
      if (scopeUnits.length > 0) {
        json.data = json.data.filter((row) => {
          if (!Array.isArray(row)) return false;
          const cleanUnit = String(row[1] || "").trim().replace(/\s/g, "");
          return scopeUnits.includes(cleanUnit);
        });
      }
    }

    // Kirim Push Notification FCM hanya jika operasi Apps Script berhasil
    if (json && json.success !== false) {
      try {
        if (action === "tambahDataPOMulti") {
          await triggerPushForNewPO(gasBody.data, senderToken);
        } else if (action === "ubahStatus" && notifMeta) {
          await triggerPushForStatusSudah(notifMeta);
        }
      } catch (pushErr) {
        console.error("FCM dispatch error (non-blocking):", pushErr?.message || pushErr);
      }
    }

    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json(json);
  } catch (err) {
    console.error("Proxy error:", err?.message || err);
    return res.status(500).json({
      success: false,
      error: "Gagal menghubungi server backend",
    });
  }
}
