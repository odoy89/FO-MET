// pages/dashboard.js

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import Swal from "sweetalert2";
import Sidebar from "../components/Sidebar";
import { ADMIN_UNIT_SCOPE, getScopeUnitsForAccount, normalizeNamaAdmin } from "../lib/adminScope";

import { Bar, Line } from "react-chartjs-2";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from "chart.js";

import { apiPost } from "../lib/api";
import { checkAndNotifyPOChanges, getStoredFcmToken, saveSnapshotSilently } from "../lib/notifications";
import { Camera, CameraResultType, CameraSource } from "@capacitor/camera";
import { Capacitor } from "@capacitor/core";

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

function normalizePORows(rawRows) {
  if (!Array.isArray(rawRows)) return [];
  return [...rawRows].reverse().map((r) => {
    if (!Array.isArray(r)) return r;
    const copy = [...r];
    copy[1] = String(copy[1] || "").trim().replace(/\s/g, "");
    return copy;
  });
}

function getRowNumber(r) {
  if (!Array.isArray(r)) return null;
  if (r.length >= 18 && r[17] != null && r[17] !== "") return Number(r[17]);
  if (typeof r[15] === "number") return r[15];
  return null;
}

function filterRowsByScope(rows, roleLogin, namaUser, userUnit) {
  const isAdminOrViewer = roleLogin === "ADMINISTRATOR" || roleLogin === "VIEWER";
  const allowedUnits = isAdminOrViewer ? getScopeUnitsForAccount(namaUser, userUnit) : [];
  return (rows || []).filter((row) => {
    if (!Array.isArray(row) || row.length < 13) return false;
    const cleanUnit = String(row[1] || "").trim().replace(/\s/g, "");
    if (!isAdminOrViewer) {
      return userUnit ? cleanUnit === userUnit : true;
    }
    if (allowedUnits.length && !allowedUnits.includes(cleanUnit)) {
      return false;
    }
    return true;
  });
}

export default function DashboardPage() {
  const router = useRouter();

  // ====== STATE UTAMA ======
  const [loginData, setLoginData] = useState(null);
  const [isNative, setIsNative] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && window.Capacitor?.isNativePlatform?.()) {
      setIsNative(true);
    }
  }, []);

  const [allData, setAllData] = useState([]);
  const [units, setUnits] = useState([]);
  const [tarifData, setTarifData] = useState([]);
  const [dataKWH, setDataKWH] = useState([]);

  const [filters, setFilters] = useState({
    tanggalMulai: "",
    tanggalSelesai: "",
    search: "",
    unit: "",
    peruntukan: "",
    status: "",
  });

  const [chartUnitFilter, setChartUnitFilter] = useState("");
  const [loadingData, setLoadingData] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // PAGINATION
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // FORM multi row
  const [formRows, setFormRows] = useState([]);
  const [savingForm, setSavingForm] = useState(false);
  const [showModalForm, setShowModalForm] = useState(false);

  // ====== 1. BACA LOGIN DARI LOCALSTORAGE ======
  useEffect(() => {
    if (typeof window === "undefined") return;

    const stored = window.localStorage.getItem("loginData");
    if (!stored) {
      router.replace("/");
      return;
    }

    try {
      const parsed = JSON.parse(stored);
      setLoginData(parsed);
    } catch (err) {
      router.replace("/");
    }
  }, [router]);

  const roleLogin = (loginData?.role || "USER").toString().trim().toUpperCase();
  const isAdmin = roleLogin === "ADMINISTRATOR";
  const isViewer = roleLogin === "VIEWER";
  const isAdminOrViewer = isAdmin || isViewer;
  const userUnit = (loginData?.unit || "").toString().trim().replace(/\s/g, "");
  const rawNama = loginData?.nama || loginData?.unit || "User";

  const namaUser = normalizeNamaAdmin(rawNama, userUnit);

  // Opsi unik Tarif & Daya (tanpa duplikat dan tanpa string kosong)
  const tarifOptions = useMemo(() => {
    return Array.from(
      new Set(
        (tarifData || [])
          .map((r) => String(r?.[1] ?? "").trim())
          .filter(Boolean)
      )
    );
  }, [tarifData]);

  const dayaOptions = useMemo(() => {
    return Array.from(
      new Set(
        (tarifData || [])
          .map((r) => String(r?.[2] ?? "").trim())
          .filter(Boolean)
      )
    );
  }, [tarifData]);

  const createEmptyRow = useCallback(() => {
    const today = new Date().toISOString().slice(0, 10);
    return {
      tanggal: today,
      unit: isAdmin ? "" : userUnit,
      pemohon: "",
      idpel: "",
      nama: "",
      tarif: tarifOptions[0] || "",
      daya: dayaOptions[0] || "",
      merk: "",
      type: "",
      sn: "",
      peruntukan: "",
      file: null,
      fileUrl: "",
      foto: null,
      fotoUrl: "",
      fotoSegelKiri: null,
      fotoSegelKiriUrl: "",
      fotoSegelKanan: null,
      fotoSegelKananUrl: "",
      status: "Belum",
      errorMeter: "",
      rowNumber: null,
    };
  }, [isAdmin, userUnit, tarifOptions, dayaOptions]);

  // ====== 2. LOAD & REFRESH DATA PO + TARIF + KWH ======
  const reloadPOOnly = useCallback(
    async ({ notify = false } = {}) => {
      if (!loginData) return;
      const poRes = await apiPost("getPOData", {
        unit: loginData.unit,
        role: loginData.role,
        viewerNama: loginData.nama || loginData.unit,
      });
      const normalized = normalizePORows(poRes?.data);
      setAllData(normalized);

      const scoped = filterRowsByScope(normalized, roleLogin, namaUser, userUnit);
      if (notify) {
        await checkAndNotifyPOChanges(scoped, loginData);
      } else {
        saveSnapshotSilently(scoped, loginData);
      }
    },
    [loginData, roleLogin, namaUser, userUnit]
  );

  useEffect(() => {
    if (!loginData) return;

    let active = true;
    (async () => {
      try {
        setLoadingData(true);

        const [poRes, optRes, tarifRes, kwhRes] = await Promise.all([
          apiPost("getPOData", {
            unit: loginData.unit,
            role: loginData.role,
            viewerNama: loginData.nama || loginData.unit,
          }),
          apiPost("getTarifOptions"),
          apiPost("getTarifData"),
          apiPost("getDataKWH"),
        ]);

        if (!active) return;

        const normalized = normalizePORows(poRes?.data);
        setAllData(normalized);

        const scoped = filterRowsByScope(normalized, roleLogin, namaUser, userUnit);
        await checkAndNotifyPOChanges(scoped, loginData);

        const rawUnits = Array.isArray(optRes?.data?.units) ? optRes.data.units : [];
        const cleanUnits = Array.from(
          new Set(rawUnits.map((x) => String(x || "").trim().replace(/\s/g, "")).filter(Boolean))
        );
        setUnits(cleanUnits);

        setTarifData(Array.isArray(tarifRes?.data) ? tarifRes.data : []);
        setDataKWH(Array.isArray(kwhRes?.data) ? kwhRes.data : []);
      } catch (err) {
        if (active) {
          Swal.fire("Error", err.message || "Gagal memuat data dari server", "error");
        }
      } finally {
        if (active) setLoadingData(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [loginData, roleLogin, namaUser, userUnit]);

  // ====== AUTO-POLLING NOTIFIKASI SETIAP 30 DETIK ======
  useEffect(() => {
    if (!loginData) return;

    const timer = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) {
        // Tetap cek di background agar notif masuk saat tab/app ter-minimize
      }
      reloadPOOnly({ notify: true }).catch(() => {});
    }, 30000);

    return () => clearInterval(timer);
  }, [loginData, reloadPOOnly]);

  // ====== FOKUS IDPEL / FILTER STATUS SAAT KLIK NOTIFIKASI ======
  useEffect(() => {
    if (typeof window === "undefined") return;

    const querySearch = router.query?.search;
    if (typeof querySearch === "string" && querySearch.trim()) {
      setFilters((f) => ({ ...f, search: querySearch.trim() }));
    }

    const queryStatus = router.query?.status;
    if (typeof queryStatus === "string" && queryStatus.trim()) {
      setFilters((f) => ({ ...f, status: queryStatus.trim(), search: "" }));
    }

    const onFocusIdpel = (e) => {
      const idpel = e?.detail?.idpel;
      if (idpel) {
        setFilters((f) => ({ ...f, search: String(idpel).trim(), status: "" }));
        const tableEl = document.getElementById("table-area");
        if (tableEl) tableEl.scrollIntoView({ behavior: "smooth" });
      }
    };

    const onFilterStatus = (e) => {
      const status = e?.detail?.status;
      if (status) {
        setFilters((f) => ({ ...f, status: String(status).trim(), search: "" }));
        const tableEl = document.getElementById("table-area");
        if (tableEl) tableEl.scrollIntoView({ behavior: "smooth" });
      }
    };

    window.addEventListener("fomet:focus-idpel", onFocusIdpel);
    window.addEventListener("fomet:filter-status", onFilterStatus);
    const onPushReceived = () => {
      reloadPOOnly({ notify: false }).catch(() => {});
    };
    window.addEventListener("fomet:po-push-received", onPushReceived);
    return () => {
      window.removeEventListener("fomet:focus-idpel", onFocusIdpel);
      window.removeEventListener("fomet:filter-status", onFilterStatus);
      window.removeEventListener("fomet:po-push-received", onPushReceived);
    };
  }, [router.query?.search, router.query?.status, reloadPOOnly]);

  async function handleRefresh() {
    if (!loginData || refreshing) return;
    try {
      setRefreshing(true);
      await reloadPOOnly({ notify: true });
    } catch (err) {
      Swal.fire("Error", err.message || "Gagal memuat ulang data", "error");
    } finally {
      setRefreshing(false);
    }
  }

  // Tutup modal dengan tombol Escape
  useEffect(() => {
    if (!showModalForm) return;
    const handleKeyDown = (e) => {
      if (e.key === "Escape" && !savingForm) {
        setShowModalForm(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showModalForm, savingForm]);

  // Reset halaman ke 1 saat filter atau pageSize berubah
  useEffect(() => {
    setCurrentPage(1);
  }, [filters, pageSize]);

  // ====== 3. DATA DALAM SCOPE USER/ADMIN/VIEWER ======
  const scopedData = useMemo(() => {
    return filterRowsByScope(allData, roleLogin, namaUser, userUnit);
  }, [allData, roleLogin, namaUser, userUnit]);

  // ====== 4. FILTER TABEL ======
  const filteredTableData = useMemo(() => {
    const query = filters.search.trim().toLowerCase();

    return scopedData.filter((row) => {
      const tanggalStr = String(row[0] || "").trim();
      const unit = String(row[1] || "").trim();
      const pemohon = String(row[2] || "").trim();
      const idpel = String(row[3] || "").trim();
      const nama = String(row[4] || "").trim();
      const merk = String(row[7] || "").trim();
      const type = String(row[8] || "").trim();
      const sn = String(row[9] || "").trim();
      const peruntukan = String(row[11] || "").trim();
      const status = String(row[12] || "").trim();

      if (filters.tanggalMulai || filters.tanggalSelesai) {
        const rowDate = new Date(tanggalStr);
        if (!isNaN(rowDate.getTime())) {
          if (filters.tanggalMulai) {
            const dMulai = new Date(filters.tanggalMulai);
            dMulai.setHours(0, 0, 0, 0);
            if (rowDate < dMulai) return false;
          }
          if (filters.tanggalSelesai) {
            const dSelesai = new Date(filters.tanggalSelesai);
            dSelesai.setHours(23, 59, 59, 999);
            if (rowDate > dSelesai) return false;
          }
        }
      }

      if (filters.unit) {
        if (filters.unit.startsWith("UP3 ")) {
          const groupUnits = ADMIN_UNIT_SCOPE["ADMIN " + filters.unit] || [];
          if (!groupUnits.includes(unit)) return false;
        } else if (unit !== filters.unit) {
          return false;
        }
      }

      if (query) {
        const haystack = `${idpel} ${nama} ${pemohon} ${sn} ${merk} ${type}`.toLowerCase();
        if (!haystack.includes(query)) return false;
      }

      if (filters.peruntukan && peruntukan.toLowerCase() !== filters.peruntukan.toLowerCase()) {
        return false;
      }

      if (filters.status && status.toLowerCase() !== filters.status.toLowerCase()) {
        return false;
      }

      return true;
    });
  }, [scopedData, filters]);

  // ====== PAGINATED ROWS ======
  const totalPages = Math.max(1, Math.ceil(filteredTableData.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);

  const paginatedRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredTableData.slice(start, start + pageSize);
  }, [filteredTableData, safePage, pageSize]);

  const renderUnitOptions = () => {
    if (!isAdminOrViewer) {
      return userUnit ? <option value={userUnit}>{userUnit}</option> : null;
    }
    const allowedUnits = getScopeUnitsForAccount(namaUser, userUnit);
    if (allowedUnits.length > 0) {
      return allowedUnits.map((u) => (
        <option key={u} value={u}>
          {u}
        </option>
      ));
    }
    return (
      <>
        <optgroup label="UP3">
          {Object.keys(ADMIN_UNIT_SCOPE).map((key) => {
            const up3Name = key.replace("ADMIN ", "");
            return (
              <option key={up3Name} value={up3Name}>
                {up3Name}
              </option>
            );
          })}
        </optgroup>
        <optgroup label="Unit">
          {units.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </optgroup>
      </>
    );
  };

  // ====== RINGKASAN KPI ======
  const countSummary = useMemo(() => {
    let sudah = 0;
    let belum = 0;
    filteredTableData.forEach((row) => {
      const st = String(row[12] || "").trim();
      if (st === "Sudah") sudah++;
      else belum++;
    });
    const total = sudah + belum;
    const pct = total > 0 ? Math.round((sudah / total) * 100) : 0;
    return { total, sudah, belum, pct };
  }, [filteredTableData]);

  // ====== 5. DATA GRAFIK ======
  const chartData = useMemo(() => {
    let sumber = scopedData;

    if (chartUnitFilter) {
      sumber = sumber.filter((r) => {
        const rUnit = String(r[1] || "").trim();
        if (chartUnitFilter.startsWith("UP3 ")) {
          const gUnits = ADMIN_UNIT_SCOPE["ADMIN " + chartUnitFilter] || [];
          return gUnits.includes(rUnit);
        }
        return rUnit === chartUnitFilter;
      });
    }

    const perUnitPBPD = {};
    const perUnitHAR = {};
    const perBulan = {};
    let totalPBPD = 0;
    let totalHAR = 0;

    sumber.forEach((row) => {
      const unit = String(row[1] || "").trim();
      const tanggal = String(row[0] || "").trim();
      const peruntukan = String(row[11] || "").trim();

      if (!unit || !tanggal) return;

      if (peruntukan === "PBPD") {
        perUnitPBPD[unit] = (perUnitPBPD[unit] || 0) + 1;
        totalPBPD++;
      } else if (peruntukan === "HAR") {
        perUnitHAR[unit] = (perUnitHAR[unit] || 0) + 1;
        totalHAR++;
      }

      const bulan = tanggal.substring(0, 7);
      if (bulan) {
        perBulan[bulan] = (perBulan[bulan] || 0) + 1;
      }
    });

    const unitList = Array.from(
      new Set([...Object.keys(perUnitPBPD), ...Object.keys(perUnitHAR)])
    ).sort();

    const pbpdArr = unitList.map((u) => perUnitPBPD[u] || 0);
    const harArr = unitList.map((u) => perUnitHAR[u] || 0);

    const bulanLabels = Object.keys(perBulan).sort();
    const bulanValues = bulanLabels.map((b) => perBulan[b]);

    return {
      unitList,
      pbpdArr,
      harArr,
      bulanLabels,
      bulanValues,
      totalPBPD,
      totalHAR,
    };
  }, [scopedData, chartUnitFilter]);

  // ====== 6. OPSI FORM ======
  const unitOptions = useMemo(() => {
    const allUnits = Array.from(
      new Set(
        (tarifData || [])
          .map((r) => String(r?.[0] || "").trim().replace(/\s/g, ""))
          .filter(Boolean)
      )
    );
    const allowedUnits = ADMIN_UNIT_SCOPE[namaUser] || [];
    if (!allowedUnits.length) return allUnits;
    return allUnits.filter((u) => allowedUnits.includes(u));
  }, [tarifData, namaUser]);

  const merkList = useMemo(() => {
    return Array.from(
      new Set((dataKWH || []).map((k) => String(k?.merk || "").trim()).filter(Boolean))
    );
  }, [dataKWH]);

  // ====== UPLOAD & CAMERA HELPERS ======
  async function handleFotoUpload(idx, field) {
    if (typeof window !== "undefined" && !Capacitor.isNativePlatform()) {
      return new Promise((resolve) => {
        const input = document.createElement("input");
        input.type = "file";
        input.accept = "image/*";
        input.onchange = (e) => {
          handleFormChange(idx, field, e.target.files?.[0] || null);
          resolve();
        };
        input.click();
      });
    }

    try {
      const result = await Swal.fire({
        title: "Pilih Sumber Foto",
        showDenyButton: true,
        showCancelButton: true,
        confirmButtonText: "📸 Kamera",
        denyButtonText: "📁 Galeri",
        cancelButtonText: "Batal",
        reverseButtons: true,
      });

      let source;
      if (result.isConfirmed) source = CameraSource.Camera;
      else if (result.isDenied) source = CameraSource.Photos;
      else return;

      let image;
      try {
        image = await Camera.getPhoto({
          quality: 75,
          allowEditing: false,
          resultType: CameraResultType.Uri,
          source,
        });
      } catch {
        return new Promise((resolve) => {
          const input = document.createElement("input");
          input.type = "file";
          input.accept = "image/*";
          if (source === CameraSource.Camera) input.capture = "environment";
          input.onchange = (e) => {
            handleFormChange(idx, field, e.target.files?.[0] || null);
            resolve();
          };
          input.click();
        });
      }

      if (image?.webPath) {
        const response = await fetch(image.webPath);
        const blob = await response.blob();
        const file = new File([blob], `foto_${Date.now()}.${image.format || "jpg"}`, {
          type: `image/${image.format || "jpeg"}`,
        });
        handleFormChange(idx, field, file);
      }
    } catch {
      // Kamera dibatalkan
    }
  }

  function handleFormChange(idx, field, value) {
    setFormRows((prev) => {
      const clone = [...prev];
      clone[idx] = { ...clone[idx], [field]: value };
      return clone;
    });
  }

  function addFormRow() {
    setFormRows((prev) => [...prev, createEmptyRow()]);
  }

  function removeFormRow(idx) {
    setFormRows((prev) => {
      if (prev.length <= 1) return prev;
      return prev.filter((_, i) => i !== idx);
    });
  }

  function fileToBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function compressImage(file, maxWidth = 1000, maxHeight = 1000, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = (event) => {
        const img = new Image();
        img.src = event.target.result;
        img.onload = () => {
          let { width, height } = img;
          if (width > height) {
            if (width > maxWidth) {
              height = Math.round((height * maxWidth) / width);
              width = maxWidth;
            }
          } else if (height > maxHeight) {
            width = Math.round((width * maxHeight) / height);
            height = maxHeight;
          }

          const canvas = document.createElement("canvas");
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL("image/jpeg", quality));
        };
        img.onerror = reject;
      };
      reader.onerror = reject;
    });
  }

  async function uploadImageOrFile(file, label, allowCompress = true) {
    const maxBytes = allowCompress ? 10 * 1024 * 1024 : 5 * 1024 * 1024;
    if (file.size > maxBytes) {
      throw new Error(`Ukuran ${label} terlalu besar (maksimal ${allowCompress ? "10MB" : "5MB"}).`);
    }

    let base64Data = "";
    let mimeType = file.type || "application/octet-stream";

    if (allowCompress && file.type && file.type.startsWith("image/")) {
      const compressed = await compressImage(file);
      base64Data = String(compressed).split(",")[1] || compressed;
      mimeType = "image/jpeg";
    } else {
      const raw = await fileToBase64(file);
      base64Data = String(raw).split(",")[1] || raw;
    }

    const upRes = await apiPost("uploadFile", {
      data: base64Data,
      mimeType,
      filename: file.name,
    });

    return upRes.data?.data || upRes.data || "";
  }

  // ====== SIMPAN MULTI-ROW / EDIT ======
  async function handleSubmitMulti(e) {
    e.preventDefault();
    if (!formRows.length) return;

    try {
      setSavingForm(true);
      const payloadArray = [];

      for (const row of formRows) {
        if (!row.idpel?.trim() && !row.nama?.trim()) {
          continue;
        }

        let fileUrl = row.fileUrl || "";
        let fotoUrl = row.fotoUrl || "";
        let fotoSegelKiriUrl = row.fotoSegelKiriUrl || "";
        let fotoSegelKananUrl = row.fotoSegelKananUrl || "";

        if (row.file) {
          fileUrl = await uploadImageOrFile(row.file, "File PK", false);
        }
        if (row.foto) {
          fotoUrl = await uploadImageOrFile(row.foto, "Foto KWh", true);
        }
        if (row.fotoSegelKiri) {
          fotoSegelKiriUrl = await uploadImageOrFile(row.fotoSegelKiri, "Foto Segel Kiri", true);
        }
        if (row.fotoSegelKanan) {
          fotoSegelKananUrl = await uploadImageOrFile(row.fotoSegelKanan, "Foto Segel Kanan", true);
        }

        payloadArray.push({
          tanggal: row.tanggal || "",
          unit: isAdmin ? row.unit || "" : userUnit,
          pemohon: row.pemohon || "",
          idpel: row.idpel || "",
          nama: row.nama || "",
          tarif: row.tarif || "",
          daya: row.daya || "",
          merk: row.merk || "",
          type: row.type || "",
          sn: row.sn || "",
          fileUrl,
          fotoUrl,
          fotoSegelKiriUrl,
          fotoSegelKananUrl,
          peruntukan: row.peruntukan || "",
          status: row.status || "Belum",
          errorMeter: row.errorMeter || "",
          rowNumber: row.rowNumber || undefined,
        });
      }

      if (!payloadArray.length) {
        Swal.fire("Info", "Mohon isi minimal IDPEL atau Nama pada baris input.", "info");
        return;
      }

      await apiPost("tambahDataPOMulti", {
        data: payloadArray,
        senderToken: getStoredFcmToken(),
      });

      setShowModalForm(false);
      setFormRows([createEmptyRow()]);

      Swal.fire({
        icon: "success",
        title: "Berhasil!",
        text: "Data berhasil disimpan.",
        timer: 1400,
        showConfirmButton: false,
      });

      await reloadPOOnly();
    } catch (err) {
      Swal.fire("Error", err.message || "Gagal menyimpan data", "error");
    } finally {
      setSavingForm(false);
    }
  }

  // ====== EDIT ======
  function handleEditRow(row) {
    const obj = {
      tanggal: row[0] || "",
      unit: row[1] || "",
      pemohon: row[2] || "",
      idpel: row[3] || "",
      nama: row[4] || "",
      tarif: row[5] || "",
      daya: row[6] || "",
      merk: row[7] || "",
      type: row[8] || "",
      sn: row[9] || "",
      file: null,
      fileUrl: row[10] || "",
      fotoUrl: row[14] || "",
      fotoSegelKiriUrl: row[15] || "",
      fotoSegelKananUrl: row[16] || "",
      foto: null,
      fotoSegelKiri: null,
      fotoSegelKanan: null,
      peruntukan: row[11] || "",
      status: row[12] || "Belum",
      errorMeter: row[13] || "",
      rowNumber: getRowNumber(row),
    };
    setFormRows([obj]);
    setShowModalForm(true);
  }

  // ====== HAPUS ======
  async function handleDeleteRow(rowNumber) {
    if (!rowNumber) {
      Swal.fire("Gagal", "Nomor baris data tidak ditemukan.", "warning");
      return;
    }

    const res = await Swal.fire({
      title: "Hapus Data PO?",
      text: "Data yang sudah dihapus tidak dapat dikembalikan.",
      icon: "warning",
      showCancelButton: true,
      confirmButtonColor: "#dc2626",
      cancelButtonColor: "#64748b",
      confirmButtonText: "Ya, Hapus",
      cancelButtonText: "Batal",
    });

    if (!res.isConfirmed) return;

    try {
      await apiPost("hapusDataPO", {
        rowIndex: Number(rowNumber),
        roleLogin,
      });

      Swal.fire({
        icon: "success",
        title: "Terhapus",
        text: "Data PO berhasil dihapus.",
        timer: 1400,
        showConfirmButton: false,
      });

      await reloadPOOnly();
    } catch (err) {
      Swal.fire("Error", err.message || "Gagal menghapus data", "error");
    }
  }

  // ====== PREVIEW FILE / FOTO ======
  function handleShowImage(url, title = "Pratinjau Dokumen / Foto") {
    let iframeUrl = url;
    if (url.includes("drive.google.com")) {
      const match = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
      const idMatch = url.match(/id=([a-zA-Z0-9_-]+)/);
      const id = match ? match[1] : idMatch ? idMatch[1] : null;
      if (id) {
        iframeUrl = `https://drive.google.com/file/d/${id}/preview`;
      }
    }

    Swal.fire({
      title,
      html: `
        <iframe src="${iframeUrl}" style="width:100%; height:70vh; max-height:720px; border:1px solid #e2e8f0; border-radius:10px;"></iframe>
        <div class="mt-2 text-end">
          <a href="${url}" target="_blank" rel="noreferrer" class="btn btn-sm btn-outline-primary">
            <i class="bi bi-box-arrow-up-right"></i> Buka di Tab Baru
          </a>
        </div>
      `,
      showConfirmButton: false,
      showCloseButton: true,
      width: "760px",
      padding: "1em",
    });
  }

  // ====== TANDAI SUDAH ======
  async function handleMarkSudah(r) {
    const rowNumber = getRowNumber(r);
    const sn = String(r[9] || "").trim();
    const fotoUrl = String(r[14] || "").trim();

    if (!sn || !fotoUrl) {
      Swal.fire(
        "Belum Lengkap",
        "SN dan Foto KWh wajib diisi oleh Admin sebelum menandai status Sudah.",
        "warning"
      );
      return;
    }
    if (!rowNumber) return;

    const res = await Swal.fire({
      title: "Tandai sebagai Sudah?",
      text: "Pastikan data SN, Error, dan Foto sudah sesuai.",
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "Ya, Tandai Sudah",
      cancelButtonText: "Batal",
      confirmButtonColor: "#059669",
    });
    if (!res.isConfirmed) return;

    try {
      await apiPost("ubahStatus", {
        rowNumber: Number(rowNumber),
        notifMeta: {
          unit: String(r[1] || "").trim().replace(/\s/g, ""),
          idpel: String(r[3] || "").trim(),
          nama: String(r[4] || "").trim(),
          tarif: String(r[5] || "").trim(),
          daya: String(r[6] || "").trim(),
          peruntukan: String(r[11] || "").trim(),
          sn: String(r[9] || "").trim(),
        },
      });
      Swal.fire({
        icon: "success",
        title: "Berhasil",
        text: "Data telah ditandai sebagai Sudah.",
        timer: 1400,
        showConfirmButton: false,
      });
      await reloadPOOnly();
    } catch (err) {
      Swal.fire("Error", err.message || "Gagal mengubah status", "error");
    }
  }

  // ====== DOWNLOAD CSV FILTER ======
  function handleDownloadFilter() {
    if (!filteredTableData.length) {
      Swal.fire("Info", "Tidak ada data hasil filter untuk diunduh.", "info");
      return;
    }

    let csv =
      [
        "No",
        "Tanggal",
        "Unit",
        "Pemohon",
        "IDPEL",
        "Nama",
        "Tarif",
        "Daya",
        "Merk",
        "Type",
        "SN",
        "Error (%)",
        "Peruntukan",
        "File PK",
        "Foto KWh",
        "Foto Segel Kiri",
        "Foto Segel Kanan",
        "Status",
      ].join(";") + "\n";

    filteredTableData.forEach((r, idx) => {
      const rowArr = [
        idx + 1,
        r[0],
        r[1],
        r[2],
        r[3],
        r[4],
        r[5],
        r[6],
        r[7] || "",
        r[8] || "",
        r[9] || "",
        r[13] || "",
        r[11] || "",
        r[10] || "",
        r[14] || "",
        r[15] || "",
        r[16] || "",
        r[12] || "",
      ].map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`);
      csv += rowArr.join(";") + "\n";
    });

    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Data_PO_KWH_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // ====== LOADING AWAL ======
  if (!loginData) {
    return (
      <div
        style={{
          background: "linear-gradient(135deg, #0f172a, #1d4ed8)",
          height: "100vh",
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "center",
          color: "#fff",
          gap: 12,
        }}
      >
        <div className="spinner-border text-light" role="status"></div>
        <h5 className="mb-0 fw-semibold">Memuat Dashboard FO-MET...</h5>
      </div>
    );
  }

  const isEditingExisting = formRows.length === 1 && Boolean(formRows[0]?.rowNumber);
  const startEntry = filteredTableData.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endEntry = Math.min(safePage * pageSize, filteredTableData.length);

  return (
    <Sidebar loginData={loginData}>
      <div className="container-xxl px-1 px-md-3">
        {/* TOP PAGE HEADER */}
        <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
          <div>
            <div className="d-flex align-items-center flex-wrap gap-2">
              <h4 className="mb-0 fw-bold text-dark" style={{ letterSpacing: -0.3 }}>
                Dashboard Monitoring PO Setting Meter
              </h4>
              {isViewer && (
                <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle px-2 py-1">
                  <i className="bi bi-eye-fill me-1"></i> Mode Lihat Saja (Viewer)
                </span>
              )}
            </div>
            <small className="text-muted">
              Ringkasan progres PBPD & HAR, grafik tren, serta pengelolaan data KWh meter
            </small>
          </div>
          <div className="d-flex align-items-center gap-2">
            <button
              type="button"
              className="btn btn-outline-secondary d-inline-flex align-items-center gap-1"
              onClick={handleRefresh}
              disabled={refreshing || loadingData}
            >
              <i className={`bi bi-arrow-clockwise ${refreshing ? "spin-icon" : ""}`}></i>
              <span>{refreshing ? "Memuat..." : "Refresh"}</span>
            </button>
            {!isViewer && (
              <button
                type="button"
                className="btn btn-primary d-inline-flex align-items-center gap-1 shadow-sm"
                onClick={() => {
                  setFormRows([createEmptyRow()]);
                  setShowModalForm(true);
                }}
              >
                <i className="bi bi-plus-lg"></i>
                <span>Tambah Data</span>
              </button>
            )}
          </div>
        </div>

        {/* KPI SUMMARY CARDS */}
        <div className="kpi-grid">
          <div className="kpi-card">
            <div>
              <div className="kpi-label">Total Data (Filter)</div>
              <div className="kpi-value">{countSummary.total.toLocaleString("id-ID")}</div>
            </div>
            <div className="kpi-icon" style={{ background: "#eff6ff", color: "#2563eb" }}>
              <i className="bi bi-file-earmark-text"></i>
            </div>
          </div>

          <div className="kpi-card">
            <div>
              <div className="kpi-label">Sudah Selesai</div>
              <div className="kpi-value" style={{ color: "#059669" }}>
                {countSummary.sudah.toLocaleString("id-ID")}
              </div>
            </div>
            <div className="kpi-icon" style={{ background: "#ecfdf5", color: "#059669" }}>
              <i className="bi bi-check-circle-fill"></i>
            </div>
          </div>

          <div className="kpi-card">
            <div>
              <div className="kpi-label">Belum Selesai</div>
              <div className="kpi-value" style={{ color: "#dc2626" }}>
                {countSummary.belum.toLocaleString("id-ID")}
              </div>
            </div>
            <div className="kpi-icon" style={{ background: "#fef2f2", color: "#dc2626" }}>
              <i className="bi bi-hourglass-split"></i>
            </div>
          </div>

          <div className="kpi-card">
            <div>
              <div className="kpi-label">Penyelesaian</div>
              <div className="kpi-value" style={{ color: "#0284c7" }}>
                {countSummary.pct}%
              </div>
            </div>
            <div className="kpi-icon" style={{ background: "#e0f2fe", color: "#0284c7" }}>
              <i className="bi bi-graph-up-arrow"></i>
            </div>
          </div>
        </div>

        {/* MODAL INPUT / EDIT DATA */}
        {showModalForm && (
          <div
            className="fomet-modal-overlay"
            onClick={(e) => {
              if (e.target === e.currentTarget && !savingForm) {
                setShowModalForm(false);
              }
            }}
          >
            <div className="fomet-modal-container" role="dialog" aria-modal="true" aria-labelledby="modal-po-title">
              <div className="fomet-modal-header">
                <h5 id="modal-po-title" className="m-0 fw-bold text-dark d-flex align-items-center gap-2">
                  <i className={`bi ${isEditingExisting ? "bi-pencil-square text-primary" : "bi-plus-circle text-primary"}`}></i>
                  <span>{isEditingExisting ? "Edit Data PO Setting Meter" : "Input Data PO Baru"}</span>
                </h5>
                <button
                  type="button"
                  className="btn-close"
                  aria-label="Tutup modal"
                  disabled={savingForm}
                  onClick={() => setShowModalForm(false)}
                ></button>
              </div>

              <form onSubmit={handleSubmitMulti} className="d-flex flex-column" style={{ minHeight: 0, flex: 1 }}>
                <div className="fomet-modal-body">
                  {formRows.map((row, idx) => (
                    <div
                      key={idx}
                      className="p-3 mb-3 rounded-3 border bg-light bg-opacity-50"
                    >
                      {formRows.length > 1 && (
                        <div className="d-flex justify-content-between align-items-center mb-2 pb-2 border-bottom">
                          <span className="fw-bold text-primary" style={{ fontSize: 12 }}>
                            Baris #{idx + 1}
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-danger py-0 px-2"
                            onClick={() => removeFormRow(idx)}
                          >
                            <i className="bi bi-x-lg"></i> Hapus Baris
                          </button>
                        </div>
                      )}

                      <div className="row g-3">
                        <div className="col-sm-6 col-md-3">
                          <label htmlFor={`f-tgl-${idx}`}>Tanggal</label>
                          <input
                            id={`f-tgl-${idx}`}
                            type="date"
                            className="form-control form-control-sm"
                            value={row.tanggal}
                            onChange={(e) => handleFormChange(idx, "tanggal", e.target.value)}
                            required
                          />
                        </div>

                        <div className="col-sm-6 col-md-3">
                          <label htmlFor={`f-unit-${idx}`}>Unit</label>
                          <select
                            id={`f-unit-${idx}`}
                            className="form-select form-select-sm"
                            value={row.unit}
                            onChange={(e) => handleFormChange(idx, "unit", e.target.value)}
                            disabled={!isAdmin}
                            required
                          >
                            <option value="">-- Pilih Unit --</option>
                            {isAdmin
                              ? unitOptions.map((u) => (
                                  <option key={u} value={u}>
                                    {u}
                                  </option>
                                ))
                              : userUnit && <option value={userUnit}>{userUnit}</option>}
                          </select>
                        </div>

                        <div className="col-sm-6 col-md-3">
                          <label htmlFor={`f-pemohon-${idx}`}>Pemohon</label>
                          <input
                            id={`f-pemohon-${idx}`}
                            type="text"
                            className="form-control form-control-sm"
                            placeholder="Nama pemohon"
                            value={row.pemohon}
                            onChange={(e) => handleFormChange(idx, "pemohon", e.target.value)}
                          />
                        </div>

                        <div className="col-sm-6 col-md-3">
                          <label htmlFor={`f-peruntukan-${idx}`}>Peruntukan</label>
                          <select
                            id={`f-peruntukan-${idx}`}
                            className="form-select form-select-sm"
                            value={row.peruntukan}
                            onChange={(e) => handleFormChange(idx, "peruntukan", e.target.value)}
                          >
                            <option value="">-- Pilih --</option>
                            <option value="PBPD">PBPD</option>
                            <option value="HAR">HAR</option>
                          </select>
                        </div>

                        <div className="col-sm-6 col-md-3">
                          <label htmlFor={`f-idpel-${idx}`}>IDPEL</label>
                          <input
                            id={`f-idpel-${idx}`}
                            type="text"
                            className="form-control form-control-sm"
                            placeholder="Nomor IDPEL"
                            value={row.idpel}
                            onChange={(e) => handleFormChange(idx, "idpel", e.target.value)}
                          />
                        </div>

                        <div className="col-sm-6 col-md-5">
                          <label htmlFor={`f-nama-${idx}`}>Nama Pelanggan</label>
                          <input
                            id={`f-nama-${idx}`}
                            type="text"
                            className="form-control form-control-sm"
                            placeholder="Nama pelanggan"
                            value={row.nama}
                            onChange={(e) => handleFormChange(idx, "nama", e.target.value)}
                          />
                        </div>

                        <div className="col-6 col-md-2">
                          <label htmlFor={`f-tarif-${idx}`}>Tarif</label>
                          <select
                            id={`f-tarif-${idx}`}
                            className="form-select form-select-sm"
                            value={row.tarif}
                            onChange={(e) => handleFormChange(idx, "tarif", e.target.value)}
                          >
                            <option value="">-- Pilih --</option>
                            {tarifOptions.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="col-6 col-md-2">
                          <label htmlFor={`f-daya-${idx}`}>Daya</label>
                          <select
                            id={`f-daya-${idx}`}
                            className="form-select form-select-sm"
                            value={row.daya}
                            onChange={(e) => handleFormChange(idx, "daya", e.target.value)}
                          >
                            <option value="">-- Pilih --</option>
                            {dayaOptions.map((d) => (
                              <option key={d} value={d}>
                                {d}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* Field Teknis Admin */}
                        {isAdmin && (
                          <>
                            <div className="col-sm-6 col-md-3">
                              <label htmlFor={`f-merk-${idx}`}>Merk KWh</label>
                              <select
                                id={`f-merk-${idx}`}
                                className="form-select form-select-sm"
                                value={row.merk}
                                onChange={(e) => {
                                  handleFormChange(idx, "merk", e.target.value);
                                  handleFormChange(idx, "type", "");
                                }}
                              >
                                <option value="">-- Pilih Merk --</option>
                                {merkList.map((m) => (
                                  <option key={m} value={m}>
                                    {m}
                                  </option>
                                ))}
                              </select>
                            </div>

                            <div className="col-sm-6 col-md-3">
                              <label htmlFor={`f-type-${idx}`}>Type KWh</label>
                              <select
                                id={`f-type-${idx}`}
                                className="form-select form-select-sm"
                                value={row.type}
                                onChange={(e) => handleFormChange(idx, "type", e.target.value)}
                              >
                                <option value="">-- Pilih Type --</option>
                                {dataKWH
                                  .filter((k) => k.merk === row.merk)
                                  .map((k, i) => (
                                    <option key={`${k.type}-${i}`} value={k.type}>
                                      {k.type}
                                    </option>
                                  ))}
                              </select>
                            </div>

                            <div className="col-sm-6 col-md-4">
                              <label htmlFor={`f-sn-${idx}`}>Serial Number (SN)</label>
                              <input
                                id={`f-sn-${idx}`}
                                type="text"
                                className="form-control form-control-sm"
                                placeholder="Nomor seri meter"
                                value={row.sn}
                                onChange={(e) => handleFormChange(idx, "sn", e.target.value)}
                              />
                            </div>

                            <div className="col-sm-6 col-md-2">
                              <label htmlFor={`f-error-${idx}`}>Error (%)</label>
                              <input
                                id={`f-error-${idx}`}
                                type="number"
                                step="any"
                                className="form-control form-control-sm"
                                placeholder="0.00"
                                value={row.errorMeter}
                                onChange={(e) => handleFormChange(idx, "errorMeter", e.target.value)}
                              />
                            </div>

                            {/* Upload Foto Admin */}
                            <div className="col-sm-6 col-md-4">
                              <label htmlFor={`f-foto-${idx}`}>Upload Foto KWh</label>
                              {isNative ? (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline-primary w-100"
                                  onClick={() => handleFotoUpload(idx, "foto")}
                                >
                                  <i className="bi bi-camera me-1"></i> Kamera / Galeri
                                </button>
                              ) : (
                                <input
                                  id={`f-foto-${idx}`}
                                  type="file"
                                  accept="image/*"
                                  className="form-control form-control-sm"
                                  onChange={(e) =>
                                    handleFormChange(idx, "foto", e.target.files?.[0] || null)
                                  }
                                />
                              )}
                              {row.foto && (
                                <small className="text-success d-block mt-1 fw-semibold">
                                  ✔ {row.foto.name || "Foto siap diunggah"}
                                </small>
                              )}
                              {row.fotoUrl && (
                                <a
                                  href={row.fotoUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="small d-inline-block text-primary mt-1"
                                >
                                  <i className="bi bi-image"></i> Lihat Foto Lama
                                </a>
                              )}
                            </div>

                            <div className="col-sm-6 col-md-4">
                              <label htmlFor={`f-segel-kiri-${idx}`}>Foto Segel Kiri</label>
                              {isNative ? (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline-primary w-100"
                                  onClick={() => handleFotoUpload(idx, "fotoSegelKiri")}
                                >
                                  <i className="bi bi-camera me-1"></i> Kamera / Galeri
                                </button>
                              ) : (
                                <input
                                  id={`f-segel-kiri-${idx}`}
                                  type="file"
                                  accept="image/*"
                                  className="form-control form-control-sm"
                                  onChange={(e) =>
                                    handleFormChange(idx, "fotoSegelKiri", e.target.files?.[0] || null)
                                  }
                                />
                              )}
                              {row.fotoSegelKiri && (
                                <small className="text-success d-block mt-1 fw-semibold">
                                  ✔ {row.fotoSegelKiri.name || "Foto siap diunggah"}
                                </small>
                              )}
                              {row.fotoSegelKiriUrl && (
                                <a
                                  href={row.fotoSegelKiriUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="small d-inline-block text-primary mt-1"
                                >
                                  <i className="bi bi-image"></i> Lihat Foto Lama
                                </a>
                              )}
                            </div>

                            <div className="col-sm-6 col-md-4">
                              <label htmlFor={`f-segel-kanan-${idx}`}>Foto Segel Kanan</label>
                              {isNative ? (
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline-primary w-100"
                                  onClick={() => handleFotoUpload(idx, "fotoSegelKanan")}
                                >
                                  <i className="bi bi-camera me-1"></i> Kamera / Galeri
                                </button>
                              ) : (
                                <input
                                  id={`f-segel-kanan-${idx}`}
                                  type="file"
                                  accept="image/*"
                                  className="form-control form-control-sm"
                                  onChange={(e) =>
                                    handleFormChange(idx, "fotoSegelKanan", e.target.files?.[0] || null)
                                  }
                                />
                              )}
                              {row.fotoSegelKanan && (
                                <small className="text-success d-block mt-1 fw-semibold">
                                  ✔ {row.fotoSegelKanan.name || "Foto siap diunggah"}
                                </small>
                              )}
                              {row.fotoSegelKananUrl && (
                                <a
                                  href={row.fotoSegelKananUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="small d-inline-block text-primary mt-1"
                                >
                                  <i className="bi bi-image"></i> Lihat Foto Lama
                                </a>
                              )}
                            </div>
                          </>
                        )}

                        <div className="col-sm-6 col-md-6">
                          <label htmlFor={`f-pk-${idx}`}>Upload File PK (PDF / Gambar)</label>
                          <input
                            id={`f-pk-${idx}`}
                            type="file"
                            className="form-control form-control-sm"
                            onChange={(e) =>
                              handleFormChange(idx, "file", e.target.files?.[0] || null)
                            }
                          />
                          {row.fileUrl && (
                            <a
                              href={row.fileUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="small d-inline-block text-primary mt-1"
                            >
                              <i className="bi bi-file-earmark-check"></i> Lihat File PK Lama
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="fomet-modal-footer">
                  <div className="d-flex flex-wrap gap-2">
                    {!isEditingExisting && (
                      <button
                        type="button"
                        className="btn btn-outline-primary btn-sm"
                        onClick={addFormRow}
                        disabled={savingForm}
                      >
                        <i className="bi bi-plus-circle me-1"></i> Tambah Baris
                      </button>
                    )}
                  </div>

                  <div className="d-flex gap-2">
                    <button
                      type="button"
                      className="btn btn-light border"
                      onClick={() => setShowModalForm(false)}
                      disabled={savingForm}
                    >
                      Batal
                    </button>
                    <button type="submit" className="btn btn-success px-4" disabled={savingForm}>
                      {savingForm ? (
                        <>
                          <span className="spinner-border spinner-border-sm me-2"></span>
                          Menyimpan...
                        </>
                      ) : (
                        <>
                          <i className="bi bi-check2-circle me-1"></i>
                          {isEditingExisting ? "Simpan Perubahan" : "Simpan Semua"}
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* PANEL GRAFIK */}
        <div className="fomet-card p-3 mb-3">
          <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
            <h6 className="mb-0 fw-bold text-dark d-flex align-items-center gap-2">
              <i className="bi bi-bar-chart-line text-primary"></i>
              <span>Analitik & Tren PO</span>
            </h6>
            <div className="d-flex align-items-center gap-2">
              <label htmlFor="chartUnitFilter" className="mb-0 text-nowrap">
                Filter Grafik:
              </label>
              <select
                id="chartUnitFilter"
                className="form-select form-select-sm"
                style={{ width: 190 }}
                value={chartUnitFilter}
                onChange={(e) => setChartUnitFilter(e.target.value)}
              >
                <option value="">-- Semua Unit --</option>
                {renderUnitOptions()}
              </select>
            </div>
          </div>

          <div className="chart-container mb-0" id="charts">
            <div className="chart-card">
              <h6>
                <i className="bi bi-building text-primary"></i> PO per Unit (PBPD & HAR)
              </h6>
              <div className="chart-card-body">
                <Bar
                  data={{
                    labels: chartData.unitList,
                    datasets: [
                      {
                        label: "PBPD",
                        data: chartData.pbpdArr,
                        backgroundColor: "rgba(37, 99, 235, 0.78)",
                        borderRadius: 4,
                      },
                      {
                        label: "HAR",
                        data: chartData.harArr,
                        backgroundColor: "rgba(244, 63, 94, 0.78)",
                        borderRadius: 4,
                      },
                    ],
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { position: "bottom", labels: { boxWidth: 12 } } },
                    scales: {
                      x: { stacked: true, grid: { display: false } },
                      y: { stacked: true, beginAtZero: true },
                    },
                  }}
                />
              </div>
            </div>

            <div className="chart-card">
              <h6>
                <i className="bi bi-pie-chart text-success"></i> Total PBPD vs HAR
              </h6>
              <div className="chart-card-body">
                <Bar
                  data={{
                    labels: ["PBPD", "HAR"],
                    datasets: [
                      {
                        label: "Total",
                        data: [chartData.totalPBPD, chartData.totalHAR],
                        backgroundColor: [
                          "rgba(37, 99, 235, 0.82)",
                          "rgba(244, 63, 94, 0.82)",
                        ],
                        borderRadius: 6,
                        maxBarThickness: 72,
                      },
                    ],
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                      x: { grid: { display: false } },
                      y: { beginAtZero: true },
                    },
                  }}
                />
              </div>
            </div>

            <div className="chart-card">
              <h6>
                <i className="bi bi-activity text-info"></i> Trend Bulanan
              </h6>
              <div className="chart-card-body">
                <Line
                  data={{
                    labels: chartData.bulanLabels,
                    datasets: [
                      {
                        label: "Jumlah PO",
                        data: chartData.bulanValues,
                        borderColor: "#2563eb",
                        backgroundColor: "rgba(37, 99, 235, 0.14)",
                        fill: true,
                        tension: 0.3,
                        pointRadius: 3,
                      },
                    ],
                  }}
                  options={{
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: { legend: { display: false } },
                    scales: {
                      x: { grid: { display: false } },
                      y: { beginAtZero: true },
                    },
                  }}
                />
              </div>
            </div>
          </div>
        </div>

        {/* PANEL TABEL DATA */}
        <div className="table-area" id="table-area">
          {/* ACTION BAR ATAS TABEL */}
          <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-3">
            <div className="d-flex flex-wrap align-items-center gap-2">
              <button
                type="button"
                className="btn btn-success btn-sm d-inline-flex align-items-center gap-1"
                onClick={handleDownloadFilter}
              >
                <i className="bi bi-file-earmark-spreadsheet"></i>
                <span>Export CSV</span>
              </button>
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
                onClick={() =>
                  setFilters({
                    tanggalMulai: "",
                    tanggalSelesai: "",
                    search: "",
                    unit: "",
                    peruntukan: "",
                    status: "",
                  })
                }
              >
                <i className="bi bi-x-circle"></i>
                <span>Reset Filter</span>
              </button>
            </div>

            <div className="d-flex align-items-center gap-2">
              <label htmlFor="page-size-select" className="mb-0 text-nowrap">
                Tampilkan:
              </label>
              <select
                id="page-size-select"
                className="form-select form-select-sm"
                style={{ width: 95 }}
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
              >
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
                <option value={500}>500</option>
              </select>
            </div>
          </div>

          {/* FILTER INPUT TABEL */}
          <div className="row g-2 mb-3">
            <div className="col-6 col-md-2">
              <label htmlFor="flt-dari">Dari Tanggal</label>
              <input
                id="flt-dari"
                type="date"
                className="form-control form-control-sm"
                value={filters.tanggalMulai}
                onChange={(e) => setFilters((f) => ({ ...f, tanggalMulai: e.target.value }))}
              />
            </div>

            <div className="col-6 col-md-2">
              <label htmlFor="flt-sampai">Sampai Tanggal</label>
              <input
                id="flt-sampai"
                type="date"
                className="form-control form-control-sm"
                value={filters.tanggalSelesai}
                onChange={(e) => setFilters((f) => ({ ...f, tanggalSelesai: e.target.value }))}
              />
            </div>

            <div className="col-12 col-md-3">
              <label htmlFor="flt-search">Cari (IDPEL / Nama / SN / Pemohon)</label>
              <div className="input-group input-group-sm">
                <span className="input-group-text bg-light text-muted">
                  <i className="bi bi-search"></i>
                </span>
                <input
                  id="flt-search"
                  type="text"
                  className="form-control"
                  placeholder="Ketik IDPEL, Nama, SN..."
                  value={filters.search}
                  onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
                />
              </div>
            </div>

            <div className="col-4 col-md-2">
              <label htmlFor="flt-unit">Unit</label>
              <select
                id="flt-unit"
                className="form-select form-select-sm"
                value={filters.unit}
                onChange={(e) => setFilters((f) => ({ ...f, unit: e.target.value }))}
                disabled={!isAdminOrViewer}
              >
                <option value="">Semua Unit</option>
                {renderUnitOptions()}
              </select>
            </div>

            <div className="col-4 col-md-1">
              <label htmlFor="flt-peruntukan">Jenis</label>
              <select
                id="flt-peruntukan"
                className="form-select form-select-sm"
                value={filters.peruntukan}
                onChange={(e) => setFilters((f) => ({ ...f, peruntukan: e.target.value }))}
              >
                <option value="">Semua</option>
                <option value="PBPD">PBPD</option>
                <option value="HAR">HAR</option>
              </select>
            </div>

            <div className="col-4 col-md-2">
              <label htmlFor="flt-status">Status</label>
              <select
                id="flt-status"
                className="form-select form-select-sm"
                value={filters.status}
                onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}
              >
                <option value="">Semua Status</option>
                <option value="Sudah">Sudah</option>
                <option value="Belum">Belum</option>
              </select>
            </div>
          </div>

          {/* TABEL DATA */}
          <div className="fomet-table-wrap">
            <table className="table fomet-table align-middle">
              <thead>
                <tr>
                  <th>No</th>
                  <th>Tanggal</th>
                  <th>Unit</th>
                  <th>Pemohon</th>
                  <th>IDPEL</th>
                  <th>Nama</th>
                  <th>Tarif</th>
                  <th>Daya</th>
                  <th>Merk</th>
                  <th>Type</th>
                  <th>SN</th>
                  <th>Error (%)</th>
                  <th>Peruntukan</th>
                  <th>File PK</th>
                  <th>Foto KWh</th>
                  <th>Segel Kiri</th>
                  <th>Segel Kanan</th>
                  <th>Status</th>
                  {!isViewer && <th className="sticky-col-right text-center">Aksi</th>}
                </tr>
              </thead>
              <tbody>
                {loadingData ? (
                  <tr>
                    <td colSpan={isViewer ? 18 : 19} className="text-center py-4 text-muted">
                      <span className="spinner-border spinner-border-sm me-2 text-primary"></span>
                      Memuat data PO dari server...
                    </td>
                  </tr>
                ) : paginatedRows.length === 0 ? (
                  <tr>
                    <td colSpan={isViewer ? 18 : 19} className="text-center py-4 text-muted">
                      <i className="bi bi-inbox fs-4 d-block mb-1"></i>
                      Tidak ada data yang cocok dengan filter.
                    </td>
                  </tr>
                ) : (
                  paginatedRows.map((r, idx) => {
                    const status = String(r[12] || "").trim();
                    const rowNumber = getRowNumber(r);
                    const isSudah = status === "Sudah";
                    const globalNo = (safePage - 1) * pageSize + idx + 1;

                    return (
                      <tr
                        key={`${rowNumber || globalNo}-${idx}`}
                        className={isSudah ? "row-sudah" : "row-belum"}
                        onClick={(e) => {
                          const isInteractive =
                            e.target.closest("a") || e.target.closest("button");
                          if (!isInteractive && isAdmin) {
                            handleEditRow(r);
                          }
                        }}
                        style={{ cursor: isAdmin ? "pointer" : "default" }}
                      >
                        <td className="text-muted fw-semibold">{globalNo}</td>
                        <td>{r[0]}</td>
                        <td className="fw-semibold">{r[1]}</td>
                        <td>{r[2]}</td>
                        <td className="font-monospace">{r[3]}</td>
                        <td className="fw-medium">{r[4]}</td>
                        <td>{r[5]}</td>
                        <td>{r[6]}</td>
                        <td>{r[7] || "-"}</td>
                        <td>{r[8] || "-"}</td>
                        <td className="font-monospace">{r[9] || "-"}</td>
                        <td>{r[13] || "-"}</td>
                        <td>
                          {r[11] ? (
                            <span
                              className={`badge ${
                                r[11] === "PBPD"
                                  ? "bg-primary-subtle text-primary"
                                  : "bg-danger-subtle text-danger"
                              }`}
                            >
                              {r[11]}
                            </span>
                          ) : (
                            "-"
                          )}
                        </td>
                        <td>
                          {typeof r[10] === "string" && r[10].startsWith("http") ? (
                            <button
                              type="button"
                              className="fomet-link-btn"
                              onClick={() => handleShowImage(r[10], "File PK")}
                            >
                              <i className="bi bi-file-earmark-text"></i> Lihat
                            </button>
                          ) : (
                            <span className="text-muted">-</span>
                          )}
                        </td>
                        <td>
                          {typeof r[14] === "string" && r[14].startsWith("http") ? (
                            <button
                              type="button"
                              className="fomet-link-btn"
                              onClick={() => handleShowImage(r[14], "Foto KWh Meter")}
                            >
                              <i className="bi bi-image"></i> Lihat
                            </button>
                          ) : (
                            <span className="text-muted">-</span>
                          )}
                        </td>
                        <td>
                          {typeof r[15] === "string" && r[15].startsWith("http") ? (
                            <button
                              type="button"
                              className="fomet-link-btn"
                              onClick={() => handleShowImage(r[15], "Foto Segel Kiri")}
                            >
                              <i className="bi bi-image"></i> Lihat
                            </button>
                          ) : (
                            <span className="text-muted">-</span>
                          )}
                        </td>
                        <td>
                          {typeof r[16] === "string" && r[16].startsWith("http") ? (
                            <button
                              type="button"
                              className="fomet-link-btn"
                              onClick={() => handleShowImage(r[16], "Foto Segel Kanan")}
                            >
                              <i className="bi bi-image"></i> Lihat
                            </button>
                          ) : (
                            <span className="text-muted">-</span>
                          )}
                        </td>
                        <td>
                          {isSudah ? (
                            <span className="badge rounded-pill bg-success px-2 py-1">
                              ✔ Sudah
                            </span>
                          ) : (
                            <span className="badge rounded-pill bg-danger px-2 py-1">
                              ⏱ Belum
                            </span>
                          )}
                        </td>
                        {!isViewer && (
                          <td className="sticky-col-right text-center">
                            {isAdmin ? (
                              <div className="d-flex flex-row gap-1 justify-content-center">
                                <button
                                  type="button"
                                  className="btn btn-sm btn-primary text-white border-0"
                                  onClick={() => handleEditRow(r)}
                                  title="Edit Data"
                                  aria-label="Edit Data"
                                >
                                  <i className="bi bi-pencil"></i>
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-danger text-white border-0"
                                  onClick={() => handleDeleteRow(rowNumber)}
                                  title="Hapus Data"
                                  aria-label="Hapus Data"
                                >
                                  <i className="bi bi-trash"></i>
                                </button>
                                {!isSudah && (
                                  <button
                                    type="button"
                                    className="btn btn-sm btn-success text-white border-0"
                                    onClick={() => handleMarkSudah(r)}
                                    title="Tandai Sudah Selesai"
                                    aria-label="Tandai Sudah Selesai"
                                  >
                                    <i className="bi bi-check-lg"></i>
                                  </button>
                                )}
                              </div>
                            ) : (
                              <span className="text-muted">-</span>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* PAGINATION BAR */}
          <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-3">
            <small className="text-muted">
              Menampilkan <strong>{startEntry}</strong>–<strong>{endEntry}</strong> dari{" "}
              <strong>{filteredTableData.length.toLocaleString("id-ID")}</strong> data
            </small>

            {totalPages > 1 && (
              <div className="d-flex align-items-center gap-1">
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage(1)}
                  title="Halaman Pertama"
                >
                  <i className="bi bi-chevron-double-left"></i>
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                >
                  Prev
                </button>
                <span className="px-2 small fw-semibold text-dark">
                  Hal {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage(totalPages)}
                  title="Halaman Terakhir"
                >
                  <i className="bi bi-chevron-double-right"></i>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      <style jsx>{`
        .spin-icon {
          display: inline-block;
          animation: fometSpin 0.8s linear infinite;
        }
        @keyframes fometSpin {
          from {
            transform: rotate(0deg);
          }
          to {
            transform: rotate(360deg);
          }
        }
      `}</style>
    </Sidebar>
  );
}
