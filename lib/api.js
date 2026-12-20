export async function apiPost(action, body = {}) {
  const payload = { action, ...body };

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
