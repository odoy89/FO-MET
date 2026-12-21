import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import Swal from "sweetalert2";
import Sidebar from "../components/Sidebar";
import { apiPost } from "../lib/api";
import {
  ADMIN_UNIT_SCOPE,
  UP3_VIEWER_PRESETS,
  getScopeUnitsForAccount,
  normalizeNamaAdmin,
} from "../lib/adminScope";

export default function SettingsPage() {
  const router = useRouter();
  const [loginData, setLoginData] = useState(null);
  const [activeTab, setActiveTab] = useState("users");

  // Data States
  const [users, setUsers] = useState([]);
  const [tarifs, setTarifs] = useState([]);
  const [kwhs, setKwhs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  // UI Helpers
  const [visiblePasswords, setVisiblePasswords] = useState({});
  const [searchText, setSearchText] = useState("");

  // Form States
  const [formUser, setFormUser] = useState({ unit: "", password: "", role: "USER", nama: "" });
  const [formTarif, setFormTarif] = useState({ unit: "", tarif: "", daya: "" });
  const [formKwh, setFormKwh] = useState({ merk: "", type: "" });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const stored = window.localStorage.getItem("loginData");
    if (!stored) {
      router.replace("/");
      return;
    }
    try {
      const parsed = JSON.parse(stored);
      if (String(parsed.role || "").trim().toUpperCase() !== "ADMINISTRATOR") {
        router.replace("/dashboard");
        return;
      }
      setLoginData(parsed);
    } catch {
      router.replace("/");
    }
  }, [router]);

  useEffect(() => {
    if (!loginData) return;
    fetchData();
  }, [loginData]);

  async function fetchData() {
    try {
      setLoading(true);
      const [uRes, tRes, kRes] = await Promise.all([
        apiPost("getUsers"),
        apiPost("getTarifData"),
        apiPost("getKWHMaster"),
      ]);
      setUsers(Array.isArray(uRes?.data) ? uRes.data : []);

      if (Array.isArray(tRes?.data)) {
        setTarifs(
          tRes.data.map((r, i) => ({
            unit: r[0],
            tarif: r[1],
            daya: r[2],
            row: i + 2,
          }))
        );
      }
      setKwhs(Array.isArray(kRes?.data) ? kRes.data : []);
    } catch (err) {
      Swal.fire("Error", err.message || "Gagal memuat data master", "error");
    } finally {
      setLoading(false);
    }
  }

  // ==== HANDLERS ====
  async function handleAddUser(e) {
    e.preventDefault();
    try {
      setSubmitting(true);
      await apiPost("tambahUser", formUser);
      setFormUser({ unit: "", password: "", role: "USER", nama: "" });
      await fetchData();
      Swal.fire({ icon: "success", title: "User berhasil ditambah", timer: 1400, showConfirmButton: false });
    } catch (err) {
      Swal.fire("Error", err.message || "Gagal menambah user", "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteUser(u) {
    const res = await Swal.fire({
      title: `Hapus User "${u.unit}"?`,
      text: "Akun ini tidak akan bisa login lagi.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#dc2626",
      cancelButtonColor: "#64748b",
      confirmButtonText: "Ya, Hapus",
      cancelButtonText: "Batal",
    });
    if (!res.isConfirmed) return;

    try {
      await apiPost("hapusUser", { rowIndex: u.row });
      await fetchData();
      Swal.fire({ icon: "success", title: "User dihapus", timer: 1200, showConfirmButton: false });
    } catch (err) {
      Swal.fire("Error", err.message || "Gagal menghapus user", "error");
    }
  }

  async function handleAddTarif(e) {
    e.preventDefault();
    try {
      setSubmitting(true);
      await apiPost("tambahTarif", formTarif);
      setFormTarif({ unit: "", tarif: "", daya: "" });
      await fetchData();
      Swal.fire({ icon: "success", title: "Tarif berhasil ditambah", timer: 1400, showConfirmButton: false });
    } catch (err) {
      Swal.fire("Error", err.message || "Gagal menambah tarif", "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteTarif(t) {
    const res = await Swal.fire({
      title: "Hapus Data Tarif?",
      text: `Unit ${t.unit} — ${t.tarif} / ${t.daya} VA`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#dc2626",
      cancelButtonColor: "#64748b",
      confirmButtonText: "Ya, Hapus",
      cancelButtonText: "Batal",
    });
    if (!res.isConfirmed) return;

    try {
      await apiPost("hapusTarif", { rowIndex: t.row });
      await fetchData();
      Swal.fire({ icon: "success", title: "Tarif dihapus", timer: 1200, showConfirmButton: false });
    } catch (err) {
      Swal.fire("Error", err.message || "Gagal menghapus tarif", "error");
    }
  }

  async function handleAddKwh(e) {
    e.preventDefault();
    try {
      setSubmitting(true);
      await apiPost("tambahKWH", formKwh);
      setFormKwh({ merk: "", type: "" });
      await fetchData();
      Swal.fire({ icon: "success", title: "KWH berhasil ditambah", timer: 1400, showConfirmButton: false });
    } catch (err) {
      Swal.fire("Error", err.message || "Gagal menambah KWH", "error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDeleteKwh(k) {
    const res = await Swal.fire({
      title: "Hapus Merk & Type KWH?",
      text: `${k.merk} — ${k.type}`,
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#dc2626",
      cancelButtonColor: "#64748b",
      confirmButtonText: "Ya, Hapus",
      cancelButtonText: "Batal",
    });
    if (!res.isConfirmed) return;

    try {
      await apiPost("hapusKWH", { rowIndex: k.row });
      await fetchData();
      Swal.fire({ icon: "success", title: "Data KWH dihapus", timer: 1200, showConfirmButton: false });
    } catch (err) {
      Swal.fire("Error", err.message || "Gagal menghapus data KWH", "error");
    }
  }

  if (!loginData) return null;

  const userUnit = String(loginData?.unit || "").trim();
  const rawNama = loginData?.nama || userUnit;
  const namaUser = normalizeNamaAdmin(rawNama, userUnit);
  const isAdminSuper = userUnit === "admin" || userUnit === "uid";
  const allowedUnits = getScopeUnitsForAccount(namaUser, userUnit);
  const up3ViewerPreset = UP3_VIEWER_PRESETS[namaUser] || null;

  const q = searchText.trim().toLowerCase();

  const displayedUsers = users.filter((u) => {
    const unitStr = String(u.unit || "").trim().replace(/\s/g, "");
    const userUnitStr = String(userUnit).trim().replace(/\s/g, "");
    const uRole = String(u.role || "").trim().toUpperCase();
    const uViewerScope = uRole === "VIEWER" ? getScopeUnitsForAccount(u.nama, u.unit) : [];
    const isSameUp3Viewer =
      uRole === "VIEWER" &&
      allowedUnits.length > 0 &&
      uViewerScope.length > 0 &&
      uViewerScope.every((x) => allowedUnits.includes(x));
    const inScope =
      isAdminSuper ||
      unitStr === userUnitStr ||
      allowedUnits.includes(unitStr) ||
      isSameUp3Viewer;
    if (!inScope) return false;
    if (!q) return true;
    return `${u.unit} ${u.nama} ${u.role}`.toLowerCase().includes(q);
  });

  const displayedTarifs = tarifs.filter((t) =>
    !q ? true : `${t.unit} ${t.tarif} ${t.daya}`.toLowerCase().includes(q)
  );

  const displayedKwhs = kwhs.filter((k) =>
    !q ? true : `${k.merk} ${k.type}`.toLowerCase().includes(q)
  );

  return (
    <Sidebar loginData={loginData}>
      <div className="container-xxl px-1 px-md-3">
        <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
          <div>
            <h4 className="mb-0 fw-bold text-dark">
              <i className="bi bi-sliders text-primary me-2"></i>Settings Master
            </h4>
            <small className="text-muted">
              Kelola data akun pengguna, referensi tarif/daya, serta master merk & type KWh
            </small>
          </div>
          <div style={{ minWidth: 240 }}>
            <div className="input-group input-group-sm">
              <span className="input-group-text bg-white text-muted">
                <i className="bi bi-search"></i>
              </span>
              <input
                id="settings-search"
                type="text"
                className="form-control"
                placeholder="Cari data di tab aktif..."
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
              />
            </div>
          </div>
        </div>

        <ul className="nav nav-pills mb-3 gap-2">
          <li className="nav-item">
            <button
              type="button"
              className={`nav-link fw-semibold ${activeTab === "users" ? "active" : "bg-white border text-dark"}`}
              onClick={() => {
                setActiveTab("users");
                setSearchText("");
              }}
            >
              <i className="bi bi-people me-1"></i> Users ({displayedUsers.length})
            </button>
          </li>
          {isAdminSuper && (
            <>
              <li className="nav-item">
                <button
                  type="button"
                  className={`nav-link fw-semibold ${activeTab === "tarif" ? "active" : "bg-white border text-dark"}`}
                  onClick={() => {
                    setActiveTab("tarif");
                    setSearchText("");
                  }}
                >
                  <i className="bi bi-lightning-charge me-1"></i> Tarif & Daya ({displayedTarifs.length})
                </button>
              </li>
              <li className="nav-item">
                <button
                  type="button"
                  className={`nav-link fw-semibold ${activeTab === "kwh" ? "active" : "bg-white border text-dark"}`}
                  onClick={() => {
                    setActiveTab("kwh");
                    setSearchText("");
                  }}
                >
                  <i className="bi bi-cpu me-1"></i> Merk & Type KWH ({displayedKwhs.length})
                </button>
              </li>
            </>
          )}
        </ul>

        {loading ? (
          <div className="fomet-card p-4 text-center text-muted">
            <span className="spinner-border spinner-border-sm me-2 text-primary"></span>
            Memuat data master...
          </div>
        ) : (
          <div className="fomet-card p-3 p-md-4">
            {/* TAB USERS */}
            {activeTab === "users" && (
              <div>
                <h6 className="fw-bold mb-3">Tambah User Baru</h6>
                <form onSubmit={handleAddUser} className="row g-2 align-items-end mb-4 pb-3 border-bottom">
                  <div className="col-md-3">
                    <label htmlFor="u-unit">Unit / Username</label>
                    {isAdminSuper || formUser.role === "VIEWER" ? (
                      <input
                        id="u-unit"
                        required
                        className="form-control"
                        placeholder={
                          formUser.role === "VIEWER"
                            ? up3ViewerPreset?.unit || "Contoh: viewuid / viewtgk"
                            : "Kode unit / username"
                        }
                        value={formUser.unit}
                        onChange={(e) => setFormUser({ ...formUser, unit: e.target.value })}
                      />
                    ) : (
                      <select
                        id="u-unit"
                        required
                        className="form-select"
                        value={formUser.unit}
                        onChange={(e) => setFormUser({ ...formUser, unit: e.target.value })}
                      >
                        <option value="">-- Pilih Unit --</option>
                        {allowedUnits.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  <div className="col-md-2">
                    <label htmlFor="u-pass">Password</label>
                    <input
                      id="u-pass"
                      required
                      type="password"
                      className="form-control"
                      placeholder="Password"
                      value={formUser.password}
                      onChange={(e) => setFormUser({ ...formUser, password: e.target.value })}
                    />
                  </div>
                  <div className="col-md-3">
                    <label htmlFor="u-nama">Nama / Jabatan</label>
                    <input
                      id="u-nama"
                      required
                      className="form-control"
                      placeholder="Nama tampilan"
                      value={formUser.nama}
                      onChange={(e) => setFormUser({ ...formUser, nama: e.target.value })}
                    />
                  </div>
                  <div className="col-md-2">
                    <label htmlFor="u-role">Role</label>
                    <select
                      id="u-role"
                      className="form-select"
                      value={formUser.role}
                      onChange={(e) => {
                        const nextRole = e.target.value;
                        if (nextRole === "VIEWER" && !isAdminSuper && up3ViewerPreset) {
                          setFormUser({
                            ...formUser,
                            role: nextRole,
                            unit: formUser.unit || up3ViewerPreset.unit,
                            nama: formUser.nama || up3ViewerPreset.nama,
                          });
                        } else {
                          setFormUser({ ...formUser, role: nextRole });
                        }
                      }}
                    >
                      <option value="USER">USER</option>
                      <option value="VIEWER">VIEWER (Lihat Saja)</option>
                      <option value="ADMINISTRATOR">ADMINISTRATOR</option>
                    </select>
                  </div>
                  <div className="col-md-2">
                    <button type="submit" className="btn btn-primary w-100" disabled={submitting}>
                      <i className="bi bi-plus-lg me-1"></i> Tambah
                    </button>
                  </div>
                </form>

                <div className="fomet-table-wrap">
                  <table className="table fomet-table table-hover align-middle">
                    <thead>
                      <tr>
                        <th>Unit / User</th>
                        <th>Password</th>
                        <th>Role</th>
                        <th>Nama</th>
                        <th className="text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedUsers.map((u) => {
                        const isShown = Boolean(visiblePasswords[u.row]);
                        return (
                          <tr key={u.row}>
                            <td className="fw-semibold">{u.unit}</td>
                            <td>
                              <div className="d-inline-flex align-items-center gap-2">
                                <span className="font-monospace">
                                  {isShown ? u.password : "••••••••"}
                                </span>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-light border py-0 px-1"
                                  onClick={() =>
                                    setVisiblePasswords((prev) => ({
                                      ...prev,
                                      [u.row]: !prev[u.row],
                                    }))
                                  }
                                  title={isShown ? "Sembunyikan password" : "Lihat password"}
                                  aria-label="Toggle visibilitas password"
                                >
                                  <i className={`bi ${isShown ? "bi-eye-slash" : "bi-eye"}`}></i>
                                </button>
                              </div>
                            </td>
                            <td>
                              <span
                                className={`badge ${
                                  u.role === "ADMINISTRATOR"
                                    ? "bg-primary-subtle text-primary"
                                    : u.role === "VIEWER"
                                    ? "bg-info-subtle text-info-emphasis"
                                    : "bg-secondary-subtle text-secondary"
                                }`}
                              >
                                {u.role}
                              </span>
                            </td>
                            <td>{u.nama}</td>
                            <td className="text-center">
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-danger"
                                onClick={() => handleDeleteUser(u)}
                                title="Hapus User"
                              >
                                <i className="bi bi-trash"></i>
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB TARIF */}
            {activeTab === "tarif" && (
              <div>
                <h6 className="fw-bold mb-3">Tambah Tarif & Daya</h6>
                <form onSubmit={handleAddTarif} className="row g-2 align-items-end mb-4 pb-3 border-bottom">
                  <div className="col-md-4">
                    <label htmlFor="t-unit">Unit</label>
                    <input
                      id="t-unit"
                      required
                      className="form-control"
                      value={formTarif.unit}
                      onChange={(e) => setFormTarif({ ...formTarif, unit: e.target.value })}
                    />
                  </div>
                  <div className="col-md-3">
                    <label htmlFor="t-tarif">Tarif</label>
                    <input
                      id="t-tarif"
                      required
                      className="form-control"
                      value={formTarif.tarif}
                      onChange={(e) => setFormTarif({ ...formTarif, tarif: e.target.value })}
                    />
                  </div>
                  <div className="col-md-3">
                    <label htmlFor="t-daya">Daya</label>
                    <input
                      id="t-daya"
                      required
                      type="number"
                      className="form-control"
                      value={formTarif.daya}
                      onChange={(e) => setFormTarif({ ...formTarif, daya: e.target.value })}
                    />
                  </div>
                  <div className="col-md-2">
                    <button type="submit" className="btn btn-primary w-100" disabled={submitting}>
                      <i className="bi bi-plus-lg me-1"></i> Tambah
                    </button>
                  </div>
                </form>

                <div className="fomet-table-wrap">
                  <table className="table fomet-table table-hover align-middle">
                    <thead>
                      <tr>
                        <th>Unit</th>
                        <th>Tarif</th>
                        <th>Daya</th>
                        <th className="text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedTarifs.map((t) => (
                        <tr key={t.row}>
                          <td className="fw-semibold">{t.unit}</td>
                          <td>{t.tarif}</td>
                          <td>{t.daya}</td>
                          <td className="text-center">
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger"
                              onClick={() => handleDeleteTarif(t)}
                              title="Hapus Tarif"
                            >
                              <i className="bi bi-trash"></i>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* TAB KWH */}
            {activeTab === "kwh" && (
              <div>
                <h6 className="fw-bold mb-3">Tambah Merk & Type KWH</h6>
                <form onSubmit={handleAddKwh} className="row g-2 align-items-end mb-4 pb-3 border-bottom">
                  <div className="col-md-5">
                    <label htmlFor="k-merk">Merk</label>
                    <input
                      id="k-merk"
                      required
                      className="form-control"
                      value={formKwh.merk}
                      onChange={(e) => setFormKwh({ ...formKwh, merk: e.target.value })}
                    />
                  </div>
                  <div className="col-md-5">
                    <label htmlFor="k-type">Type</label>
                    <input
                      id="k-type"
                      required
                      className="form-control"
                      value={formKwh.type}
                      onChange={(e) => setFormKwh({ ...formKwh, type: e.target.value })}
                    />
                  </div>
                  <div className="col-md-2">
                    <button type="submit" className="btn btn-primary w-100" disabled={submitting}>
                      <i className="bi bi-plus-lg me-1"></i> Tambah
                    </button>
                  </div>
                </form>

                <div className="fomet-table-wrap">
                  <table className="table fomet-table table-hover align-middle">
                    <thead>
                      <tr>
                        <th>Merk</th>
                        <th>Type</th>
                        <th className="text-center">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedKwhs.map((k) => (
                        <tr key={k.row}>
                          <td className="fw-semibold">{k.merk}</td>
                          <td>{k.type}</td>
                          <td className="text-center">
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger"
                              onClick={() => handleDeleteKwh(k)}
                              title="Hapus KWH"
                            >
                              <i className="bi bi-trash"></i>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Sidebar>
  );
}
