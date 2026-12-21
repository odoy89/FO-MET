export const ADMIN_UNIT_SCOPE = {
  "ADMIN UP3 TANJUNG KARANG": ["17100", "17110", "17120", "17130", "17131", "17150", "17180"],
  "ADMIN UP3 PRINGSEWU": ["17400", "17410", "17420", "17430", "17440"],
  "ADMIN UP3 KOTABUMI": ["17300", "17330", "17340", "17350", "17360", "17370"],
  "ADMIN UP3 METRO": ["17200", "17210", "17220", "17270", "17280"],
};

export const UP3_VIEWER_PRESETS = {
  "ADMIN UP3 TANJUNG KARANG": { unit: "viewtgk", nama: "VIEWER UP3 TANJUNG KARANG" },
  "ADMIN UP3 PRINGSEWU": { unit: "viewpsw", nama: "VIEWER UP3 PRINGSEWU" },
  "ADMIN UP3 KOTABUMI": { unit: "viewktb", nama: "VIEWER UP3 KOTABUMI" },
  "ADMIN UP3 METRO": { unit: "viewmetro", nama: "VIEWER UP3 METRO" },
};

const UNIT_ALIAS_TO_UP3 = {
  admintgk: "ADMIN UP3 TANJUNG KARANG",
  viewtgk: "ADMIN UP3 TANJUNG KARANG",
  viewertgk: "ADMIN UP3 TANJUNG KARANG",
  adminpsw: "ADMIN UP3 PRINGSEWU",
  viewpsw: "ADMIN UP3 PRINGSEWU",
  viewerpsw: "ADMIN UP3 PRINGSEWU",
  adminktb: "ADMIN UP3 KOTABUMI",
  viewktb: "ADMIN UP3 KOTABUMI",
  viewerktb: "ADMIN UP3 KOTABUMI",
  adminmetro: "ADMIN UP3 METRO",
  viewmetro: "ADMIN UP3 METRO",
  viewermetro: "ADMIN UP3 METRO",
};

export function normalizeNamaAdmin(rawNama, fallbackUnit = "User") {
  return String(rawNama || fallbackUnit || "User")
    .toUpperCase()
    .replace("(ADMINISTRATOR)", "")
    .replace("(VIEWER)", "")
    .replace(/\s+/g, " ")
    .trim();
}

export function getScopeUnitsForAccount(rawNama, fallbackUnit = "") {
  const cleanName = normalizeNamaAdmin(rawNama, fallbackUnit);

  // 1. Cek kecocokan langsung (mis. "ADMIN UP3 TANJUNG KARANG")
  if (ADMIN_UNIT_SCOPE[cleanName]) {
    return ADMIN_UNIT_SCOPE[cleanName];
  }

  // 2. Cek berdasarkan nama UP3 di dalam nama (mis. "VIEWER UP3 TANJUNG KARANG", "UP3 METRO")
  for (const [adminKey, units] of Object.entries(ADMIN_UNIT_SCOPE)) {
    const up3Label = adminKey.replace("ADMIN ", ""); // e.g. "UP3 TANJUNG KARANG"
    if (cleanName.includes(up3Label)) {
      return units;
    }
  }

  // 3. Cek alias username (mis. "viewtgk", "viewmetro", "viewktb", "viewpsw")
  const unitKey = String(fallbackUnit || "")
    .trim()
    .toLowerCase()
    .replace(/\s/g, "");
  const aliasKey = UNIT_ALIAS_TO_UP3[unitKey];
  if (aliasKey && ADMIN_UNIT_SCOPE[aliasKey]) {
    return ADMIN_UNIT_SCOPE[aliasKey];
  }

  // Kosong = akses semua UP3 (Admin Super / UID / VIEWER UID)
  return [];
}

// Alias kompatibilitas dengan pemanggilan lama
export function getAdminScopeUnits(rawNama, fallbackUnit = "") {
  return getScopeUnitsForAccount(rawNama, fallbackUnit);
}
