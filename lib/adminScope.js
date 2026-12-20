export const ADMIN_UNIT_SCOPE = {
  "ADMIN UP3 TANJUNG KARANG": ["17100", "17110", "17120", "17130", "17131", "17150", "17180"],
  "ADMIN UP3 PRINGSEWU": ["17400", "17410", "17420", "17430", "17440"],
  "ADMIN UP3 KOTABUMI": ["17300", "17330", "17340", "17350", "17360", "17370"],
  "ADMIN UP3 METRO": ["17200", "17210", "17220", "17270", "17280"],
};

export function normalizeNamaAdmin(rawNama, fallbackUnit = "User") {
  return String(rawNama || fallbackUnit || "User")
    .toUpperCase()
    .replace("(ADMINISTRATOR)", "")
    .replace(/\s+/g, " ")
    .trim();
}

export function getAdminScopeUnits(rawNama, fallbackUnit = "") {
  const key = normalizeNamaAdmin(rawNama, fallbackUnit);
  return ADMIN_UNIT_SCOPE[key] || [];
}
