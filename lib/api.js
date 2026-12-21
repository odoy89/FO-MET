export async function apiPost(action, body = {}) {
  let actorRole = "";
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem("loginData");
      if (raw) {
        const parsed = JSON.parse(raw);
        actorRole = String(parsed?.role || "").trim().toUpperCase();
      }
    } catch {
      // Ignore parse error
    }
  }

  const payload = { action, ...body, ...(actorRole ? { actorRole } : {}) };

  const res = await fetch("/api/proxy", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const text = await res.text();

  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error("Response dari server tidak valid.");
  }

  if (!res.ok || json?.error) {
    throw new Error(json?.error || `Request gagal (HTTP ${res.status})`);
  }

  return json;
}
