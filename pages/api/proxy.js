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

  const url = process.env.APPSCRIPT_URL || process.env.NEXT_PUBLIC_APPSCRIPT_URL;

  if (!url) {
    return res.status(500).json({
      success: false,
      error: "ENV APPSCRIPT_URL / NEXT_PUBLIC_APPSCRIPT_URL belum diset",
    });
  }

  try {
    const gasRes = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(req.body),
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
