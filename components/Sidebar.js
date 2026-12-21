import Link from "next/link";
import { useRouter } from "next/router";
import Swal from "sweetalert2";
import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import { LocalNotifications } from "@capacitor/local-notifications";
import {
  clearNotificationHistory,
  getLiveBellData,
  getNotificationHistory,
  getNotificationPermission,
  getStoredFcmToken,
  markAllNotificationsRead,
  registerFcmDevice,
  requestNotificationPermission,
  sendSystemNotification,
  unregisterFcmDevice,
} from "../lib/notifications";

function formatNotifTime(iso) {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) +
      " • " +
      d.toLocaleDateString("id-ID", { day: "2-digit", month: "short" });
  } catch {
    return "";
  }
}

export default function Sidebar({ children, loginData }) {
  const router = useRouter();
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isStandalone, setIsStandalone] = useState(true);

  // Notification center states
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifPermission, setNotifPermission] = useState("default");
  const [fcmActive, setFcmActive] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [liveBell, setLiveBell] = useState({ totalPending: 0, pendingItems: [], recentCompleted: [] });
  const notifDropdownRef = useRef(null);

  const roleUpper = String(loginData?.role || "USER").trim().toUpperCase();
  const isAdmin = roleUpper === "ADMINISTRATOR";
  const isViewer = roleUpper === "VIEWER";
  const isMonitorRole = isAdmin || isViewer;

  const menu = [
    { name: "Dashboard", path: "/dashboard", icon: "bi-speedometer2" },
    ...(isAdmin
      ? [{ name: "Settings Master", path: "/settings", icon: "bi-sliders" }]
      : []),
  ];

  // PWA install prompt listener
  useEffect(() => {
    if (typeof window === "undefined") return;

    const standalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      window.navigator?.standalone === true ||
      Boolean(window.Capacitor?.isNativePlatform?.());

    setIsStandalone(standalone);

    const handleBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
      setIsStandalone(false);
    };

    const handleInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    window.addEventListener("appinstalled", handleInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
      window.removeEventListener("appinstalled", handleInstalled);
    };
  }, []);

  // Load notification state + listen for updates & native tap actions
  useEffect(() => {
    if (typeof window === "undefined" || !loginData) return;

    const syncNotifs = async () => {
      setNotifications(getNotificationHistory(loginData));
      setLiveBell(getLiveBellData(loginData));
      const perm = await getNotificationPermission();
      setNotifPermission(perm);
      setFcmActive(Boolean(getStoredFcmToken()));
    };

    const initPushOnce = async () => {
      await syncNotifs();
      const perm = await getNotificationPermission();
      if (perm === "granted") {
        await registerFcmDevice(loginData);
        setFcmActive(Boolean(getStoredFcmToken()));
      } else if (
        Capacitor.isNativePlatform() &&
        (perm === "prompt" || perm === "prompt-with-rationale" || perm === "default")
      ) {
        const newPerm = await requestNotificationPermission();
        setNotifPermission(newPerm);
        if (newPerm === "granted") {
          await registerFcmDevice(loginData);
          setFcmActive(Boolean(getStoredFcmToken()));
        }
      }
    };

    initPushOnce();

    let nativeListenerHandle = null;
    if (Capacitor.isNativePlatform()) {
      LocalNotifications.addListener("localNotificationActionPerformed", (event) => {
        const idpel = event?.notification?.extra?.idpel;
        if (idpel) {
          if (router.pathname === "/dashboard") {
            window.dispatchEvent(new CustomEvent("fomet:focus-idpel", { detail: { idpel } }));
          } else {
            router.push(`/dashboard?search=${encodeURIComponent(idpel)}`);
          }
        }
      })
        .then((handle) => {
          nativeListenerHandle = handle;
        })
        .catch(() => {});
    }

    window.addEventListener("fomet:notif-change", syncNotifs);
    return () => {
      window.removeEventListener("fomet:notif-change", syncNotifs);
      if (nativeListenerHandle?.remove) {
        nativeListenerHandle.remove();
      }
    };
  }, [loginData, router]);

  // Tutup dropdown lonceng saat klik di luar
  useEffect(() => {
    if (!notifOpen) return;
    const onDocClick = (e) => {
      if (notifDropdownRef.current && !notifDropdownRef.current.contains(e.target)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, [notifOpen]);

  // Untuk Admin UP3 & Viewer UP3/UID: badge merah menunjukkan jumlah PO yang masih berstatus "Belum"
  // Untuk User Unit: badge merah menunjukkan jumlah notifikasi status "Sudah" baru yang belum dibaca
  const unreadUserCount = notifications.filter((n) => !n.read).length;
  const badgeCount = isMonitorRole ? liveBell.totalPending : unreadUserCount;

  async function handleEnableNotification() {
    const perm = await requestNotificationPermission();
    setNotifPermission(perm);

    if (perm === "granted") {
      await registerFcmDevice(loginData);
      setFcmActive(Boolean(getStoredFcmToken()));
      await sendSystemNotification({
        title: "🔔 Push Notification FO-MET Aktif!",
        body: isAdmin
          ? "Anda akan menerima notifikasi FCM real-time saat ada Data PO Baru masuk di wilayah UP3 Anda."
          : "Anda akan menerima notifikasi FCM real-time saat status setting meter unit Anda menjadi Sudah.",
      });
    } else if (perm === "denied") {
      Swal.fire(
        "Izin Diblokir",
        "Notifikasi sedang diblokir oleh browser/HP. Silakan aktifkan izin Notifikasi di pengaturan situs atau pengaturan aplikasi Android.",
        "warning"
      );
    }
  }

  function handleClickNotificationItem(item) {
    if (!isMonitorRole) {
      markAllNotificationsRead(loginData);
    }
    setNotifOpen(false);
    if (!item?.idpel) return;

    if (router.pathname === "/dashboard") {
      window.dispatchEvent(new CustomEvent("fomet:focus-idpel", { detail: { idpel: item.idpel } }));
    } else {
      router.push(`/dashboard?search=${encodeURIComponent(item.idpel)}`);
    }
  }

  function handleFilterStatusFromBell(statusValue) {
    setNotifOpen(false);
    if (router.pathname === "/dashboard") {
      window.dispatchEvent(new CustomEvent("fomet:filter-status", { detail: { status: statusValue } }));
    } else {
      router.push(`/dashboard?status=${encodeURIComponent(statusValue)}`);
    }
  }

  async function handleInstallApp() {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice?.outcome === "accepted") {
        setDeferredPrompt(null);
        setIsStandalone(true);
        Swal.fire({
          icon: "success",
          title: "FO-MET Terpasang!",
          text: "Shortcut aplikasi FO-MET sekarang tersedia di Desktop / Start Menu.",
          timer: 2000,
          showConfirmButton: false,
        });
      }
      return;
    }

    Swal.fire({
      title: "Install FO-MET di Laptop / PC",
      icon: "info",
      html: `
        <div style="text-align:left; font-size:13px; line-height:1.6;">
          <p class="mb-2">Pasang <b>FO-MET</b> sebagai aplikasi mandiri di Desktop / Start Menu agar lebih cepat dibuka:</p>
          <ol style="padding-left:18px; margin-bottom:8px;">
            <li>Buka situs ini di <b>Google Chrome</b> atau <b>Microsoft Edge</b>.</li>
            <li>Klik ikon <b>Install (layar panah bawah)</b> di ujung kanan kolom alamat URL, <i>atau</i></li>
            <li>Klik menu <b>⋮</b> &rarr; <b>Cast, save, and share</b> &rarr; <b>Install page as app...</b></li>
          </ol>
          <small class="text-muted">Aplikasi yang terpasang akan otomatis selalu sinkron dengan versi terbaru.</small>
        </div>
      `,
      confirmButtonText: "Mengerti",
      confirmButtonColor: "#2563eb",
    });
  }

  async function handleLogout() {
    if (typeof window !== "undefined") {
      const res = await Swal.fire({
        title: "Yakin ingin Logout?",
        text: "Sesi login Anda pada perangkat ini akan diakhiri.",
        icon: "warning",
        showCancelButton: true,
        confirmButtonColor: "#dc2626",
        cancelButtonColor: "#64748b",
        confirmButtonText: "Ya, Logout",
        cancelButtonText: "Batal",
      });
      if (res.isConfirmed) {
        await unregisterFcmDevice();
        window.localStorage.removeItem("loginData");
        router.replace("/");
      }
    }
  }

  return (
    <div className="layout-wrapper">
      {/* Top Navbar */}
      <nav className="top-navbar">
        <div className="container-fluid d-flex justify-content-between align-items-center h-100 px-3 px-md-4">
          {/* Brand + Desktop Menu */}
          <div className="d-flex align-items-center gap-3 gap-md-4">
            <Link
              href="/dashboard"
              className="d-flex align-items-center text-decoration-none"
              style={{ gap: 2 }}
            >
              <span style={{ fontSize: 22, fontWeight: 900, color: "#1d4ed8", letterSpacing: -0.5 }}>
                FO
              </span>
              <span style={{ fontSize: 21, fontWeight: 900, color: "#f59e0b" }}>⚡</span>
              <span style={{ fontSize: 22, fontWeight: 900, color: "#1d4ed8", letterSpacing: -0.5 }}>
                MET
              </span>
            </Link>

            <div className="d-none d-md-flex align-items-center gap-2">
              {menu.map((m) => {
                const active = router.pathname === m.path;
                return (
                  <Link
                    key={m.path}
                    href={m.path}
                    className={`fomet-nav-link ${active ? "active" : ""}`}
                  >
                    <i className={`bi ${m.icon}`}></i>
                    <span>{m.name}</span>
                  </Link>
                );
              })}
            </div>
          </div>

          {/* Right Area: Notification Bell + Desktop Actions + Mobile Toggle */}
          <div className="d-flex align-items-center gap-2">
            {/* Notification Bell (Desktop & Mobile) */}
            <div className="position-relative" ref={notifDropdownRef}>
              <button
                type="button"
                className="btn btn-light border btn-sm position-relative d-inline-flex align-items-center justify-content-center"
                style={{ width: 36, height: 34 }}
                onClick={() => {
                  setNotifOpen((prev) => !prev);
                  if (!notifOpen && !isMonitorRole && unreadUserCount > 0) {
                    markAllNotificationsRead(loginData);
                  }
                }}
                title="Notifikasi FO-MET"
                aria-label="Buka notifikasi"
              >
                <i
                  className={`bi ${badgeCount > 0 ? "bi-bell-fill text-danger" : notifPermission === "granted" ? "bi-bell-fill text-primary" : "bi-bell text-secondary"}`}
                  style={{ fontSize: 15 }}
                ></i>
                {badgeCount > 0 ? (
                  <span
                    className="position-absolute top-0 start-100 translate-middle badge rounded-pill bg-danger"
                    style={{ fontSize: 9.5, padding: "2px 5px" }}
                  >
                    {badgeCount > 99 ? "99+" : badgeCount}
                  </span>
                ) : notifPermission === "granted" ? (
                  <span
                    className="position-absolute rounded-circle bg-success border border-white"
                    style={{ width: 8, height: 8, top: 4, right: 5 }}
                  ></span>
                ) : null}
              </button>

              {notifOpen && (
                <div className="notif-dropdown shadow-lg">
                  <div className="p-3 border-bottom bg-light d-flex justify-content-between align-items-center">
                    <div>
                      <div className="fw-bold text-dark" style={{ fontSize: 13 }}>
                        <i className="bi bi-bell-fill text-primary me-1"></i>
                        {isMonitorRole
                          ? `PO Belum Disetting (${liveBell.totalPending})`
                          : "Notifikasi Setting Meter"}
                      </div>
                      <small className="text-muted" style={{ fontSize: 11 }}>
                        {isAdmin
                          ? "Tetap tampil sampai ditandai Sudah • klik untuk langsung proses"
                          : isViewer
                          ? "Daftar pantauan PO yang masih berstatus Belum Disetting"
                          : "Notif otomatis saat status meteran unit Anda menjadi Sudah"}
                      </small>
                    </div>
                  </div>

                  {/* Permission Status Bar */}
                  <div className="px-3 py-2 border-bottom bg-white d-flex justify-content-between align-items-center gap-2">
                    {notifPermission === "granted" ? (
                      <span className="badge bg-success-subtle text-success border border-success-subtle w-100 py-2 text-start">
                        <i className="bi bi-check-circle-fill me-1"></i>
                        {fcmActive ? "Notifikasi Push Aktif (24/7)" : "Notifikasi Aktif"}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm w-100"
                        onClick={handleEnableNotification}
                      >
                        <i className="bi bi-bell-fill me-1"></i> Aktifkan Notifikasi HP / Laptop
                      </button>
                    )}
                  </div>

                  {/* List Area */}
                  <div style={{ maxHeight: 320, overflowY: "auto" }}>
                    {isMonitorRole ? (
                      liveBell.pendingItems.length === 0 ? (
                        <div className="p-4 text-center text-muted" style={{ fontSize: 12 }}>
                          <i className="bi bi-check-circle-fill text-success d-block fs-4 mb-1"></i>
                          Semua PO di wilayah UP3 Anda sudah selesai disetting!
                        </div>
                      ) : (
                        liveBell.pendingItems.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            className="notif-item w-100 text-start border-0 border-bottom"
                            onClick={() => handleClickNotificationItem(n)}
                          >
                            <div className="d-flex align-items-start gap-2">
                              <span
                                className={`badge rounded-circle p-2 ${
                                  n.isToday
                                    ? "bg-danger-subtle text-danger"
                                    : "bg-warning-subtle text-warning"
                                }`}
                              >
                                <i className="bi bi-lightning-fill"></i>
                              </span>
                              <div className="flex-grow-1" style={{ minWidth: 0 }}>
                                <div className="d-flex justify-content-between align-items-center gap-1">
                                  <div className="fw-bold text-dark text-truncate" style={{ fontSize: 12 }}>
                                    {n.title}
                                  </div>
                                  {n.isToday && (
                                    <span className="badge bg-danger" style={{ fontSize: 9 }}>
                                      BARU
                                    </span>
                                  )}
                                </div>
                                <div className="d-flex flex-wrap align-items-center gap-1 mt-1">
                                  {n.tarifDaya && (
                                    <span className="badge bg-light text-dark border" style={{ fontSize: 10 }}>
                                      {n.tarifDaya}
                                    </span>
                                  )}
                                  {n.peruntukan && (
                                    <span
                                      className={`badge ${
                                        n.peruntukan === "PBPD"
                                          ? "bg-primary-subtle text-primary"
                                          : "bg-danger-subtle text-danger"
                                      }`}
                                      style={{ fontSize: 10 }}
                                    >
                                      {n.peruntukan}
                                    </span>
                                  )}
                                </div>
                                <div className="text-muted text-truncate mt-1" style={{ fontSize: 11 }}>
                                  {n.body}
                                </div>
                                <div className="d-flex justify-content-between align-items-center mt-1">
                                  <span className="text-muted" style={{ fontSize: 10 }}>
                                    <i className="bi bi-calendar3 me-1"></i>
                                    {n.tanggal || "-"}
                                  </span>
                                  <span className="badge bg-danger-subtle text-danger" style={{ fontSize: 9.5 }}>
                                    Belum Disetting
                                  </span>
                                </div>
                              </div>
                            </div>
                          </button>
                        ))
                      )
                    ) : notifications.length === 0 && liveBell.recentCompleted.length === 0 ? (
                      <div className="p-4 text-center text-muted" style={{ fontSize: 12 }}>
                        <i className="bi bi-bell-slash d-block fs-4 mb-1 opacity-50"></i>
                        Belum ada notifikasi status Sudah.
                      </div>
                    ) : (
                      <>
                        {notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            className="notif-item w-100 text-start border-0 border-bottom"
                            style={{ background: n.read ? "#ffffff" : "#f0fdf4" }}
                            onClick={() => handleClickNotificationItem(n)}
                          >
                            <div className="d-flex align-items-start gap-2">
                              <span className="badge rounded-circle p-2 bg-success-subtle text-success">
                                <i className="bi bi-check-lg"></i>
                              </span>
                              <div className="flex-grow-1" style={{ minWidth: 0 }}>
                                <div className="fw-bold text-dark text-truncate" style={{ fontSize: 12 }}>
                                  {n.title}
                                </div>
                                <div className="text-muted" style={{ fontSize: 11.5, lineHeight: 1.35 }}>
                                  {n.body}
                                </div>
                                <div className="text-muted mt-1" style={{ fontSize: 10 }}>
                                  {formatNotifTime(n.createdAt)}
                                </div>
                              </div>
                            </div>
                          </button>
                        ))}
                        {liveBell.recentCompleted.length > 0 && (
                          <>
                            <div
                              className="px-3 py-1 bg-light border-bottom fw-bold text-muted"
                              style={{ fontSize: 10.5 }}
                            >
                              TERBARU SELESAI DISETTING (STATUS SUDAH)
                            </div>
                            {liveBell.recentCompleted.map((n) => (
                              <button
                                key={n.id}
                                type="button"
                                className="notif-item w-100 text-start border-0 border-bottom"
                                onClick={() => handleClickNotificationItem(n)}
                              >
                                <div className="d-flex align-items-start gap-2">
                                  <span className="badge rounded-circle p-2 bg-success-subtle text-success">
                                    <i className="bi bi-check-circle-fill"></i>
                                  </span>
                                  <div className="flex-grow-1" style={{ minWidth: 0 }}>
                                    <div className="d-flex justify-content-between align-items-center gap-1">
                                      <div className="fw-bold text-dark text-truncate" style={{ fontSize: 12 }}>
                                        {n.title}
                                      </div>
                                      {n.isToday && (
                                        <span className="badge bg-success" style={{ fontSize: 9 }}>
                                          HARI INI
                                        </span>
                                      )}
                                    </div>
                                    <div className="d-flex flex-wrap align-items-center gap-1 mt-1">
                                      {n.tarifDaya && (
                                        <span className="badge bg-light text-dark border" style={{ fontSize: 10 }}>
                                          {n.tarifDaya}
                                        </span>
                                      )}
                                      {n.peruntukan && (
                                        <span
                                          className={`badge ${
                                            n.peruntukan === "PBPD"
                                              ? "bg-primary-subtle text-primary"
                                              : "bg-danger-subtle text-danger"
                                          }`}
                                          style={{ fontSize: 10 }}
                                        >
                                          {n.peruntukan}
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-muted text-truncate mt-1" style={{ fontSize: 11 }}>
                                      {n.body}
                                    </div>
                                    <div className="d-flex justify-content-between align-items-center mt-1">
                                      <span className="text-muted" style={{ fontSize: 10 }}>
                                        <i className="bi bi-calendar3 me-1"></i>
                                        {n.tanggal || "-"}
                                      </span>
                                      <span className="badge bg-success-subtle text-success" style={{ fontSize: 9.5 }}>
                                        Sudah Selesai
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              </button>
                            ))}
                          </>
                        )}
                      </>
                    )}
                  </div>

                  {isMonitorRole ? (
                    liveBell.totalPending > 0 && (
                      <div className="px-3 py-2 bg-light border-top text-center">
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm w-100"
                          style={{ fontSize: 11.5 }}
                          onClick={() => handleFilterStatusFromBell("Belum")}
                        >
                          <i className="bi bi-funnel me-1"></i>
                          Filter Semua Status &quot;Belum&quot; ({liveBell.totalPending})
                        </button>
                      </div>
                    )
                  ) : (
                    notifications.length > 0 && (
                      <div className="px-3 py-2 bg-light border-top d-flex justify-content-between">
                        <button
                          type="button"
                          className="btn btn-link btn-sm p-0 text-decoration-none"
                          style={{ fontSize: 11.5 }}
                          onClick={() => markAllNotificationsRead(loginData)}
                        >
                          Tandai dibaca
                        </button>
                        <button
                          type="button"
                          className="btn btn-link btn-sm p-0 text-danger text-decoration-none"
                          style={{ fontSize: 11.5 }}
                          onClick={() => clearNotificationHistory(loginData)}
                        >
                          Bersihkan
                        </button>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>

            {/* Desktop Controls */}
            <div className="d-none d-md-flex align-items-center gap-2">
              {!isStandalone && (
                <button
                  type="button"
                  className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1"
                  onClick={handleInstallApp}
                  title="Install FO-MET sebagai aplikasi di Laptop / PC"
                >
                  <i className="bi bi-laptop"></i>
                  <span>Install App</span>
                </button>
              )}

              <div className="d-flex align-items-center gap-2 ps-2 pe-2 py-1 rounded-3 bg-light border">
                <div
                  className="d-flex align-items-center justify-content-center rounded-circle text-white fw-bold"
                  style={{
                    width: 30,
                    height: 30,
                    fontSize: 12,
                    background: "linear-gradient(135deg, #2563eb, #0284c7)",
                    flexShrink: 0,
                  }}
                >
                  {(loginData?.nama || loginData?.unit || "U").toString().slice(0, 1).toUpperCase()}
                </div>
                <div className="lh-sm pe-1">
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: "#0f172a" }}>
                    {loginData?.nama || loginData?.unit || "User"}
                  </div>
                  <div style={{ fontSize: 10, fontWeight: 700, color: isViewer ? "#0284c7" : "#2563eb" }}>
                    {isViewer ? "VIEWER (LIHAT SAJA)" : loginData?.role || "USER"}
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-outline-danger btn-sm d-inline-flex align-items-center gap-1"
                onClick={handleLogout}
              >
                <i className="bi bi-box-arrow-right"></i>
                <span>Logout</span>
              </button>
            </div>

            {/* Mobile Menu Toggle */}
            <button
              type="button"
              className="btn btn-light d-md-none border btn-sm"
              onClick={() => setIsMobileOpen(!isMobileOpen)}
              aria-label="Toggle menu navigasi"
            >
              <i className={`bi ${isMobileOpen ? "bi-x-lg" : "bi-list"}`} style={{ fontSize: 20 }}></i>
            </button>
          </div>
        </div>
      </nav>

      {/* Mobile Menu Dropdown */}
      {isMobileOpen && (
        <div className="mobile-menu d-md-none shadow">
          {menu.map((m) => {
            const active = router.pathname === m.path;
            return (
              <Link
                key={m.path}
                href={m.path}
                className={`fomet-mobile-link ${active ? "active" : ""}`}
                onClick={() => setIsMobileOpen(false)}
              >
                <i className={`bi ${m.icon}`}></i>
                <span>{m.name}</span>
              </Link>
            );
          })}
          {!isStandalone && (
            <button
              type="button"
              className="fomet-mobile-link border-0 bg-white w-100 text-start"
              onClick={() => {
                setIsMobileOpen(false);
                handleInstallApp();
              }}
            >
              <i className="bi bi-laptop text-primary"></i>
              <span className="text-primary">Install Aplikasi</span>
            </button>
          )}
          <div className="p-3 border-top bg-light">
            <div className="mb-2 text-center">
              <strong style={{ fontSize: 13, color: "#0f172a", display: "block" }}>
                {loginData?.nama || loginData?.unit || "User"}
              </strong>
              <span className="badge bg-primary-subtle text-primary border" style={{ fontSize: 10 }}>
                {loginData?.role}
              </span>
            </div>
            <button
              type="button"
              className="btn btn-danger w-100 fw-bold btn-sm"
              onClick={handleLogout}
            >
              <i className="bi bi-box-arrow-right me-1"></i> Logout
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="main-content">{children}</main>

      <style jsx>{`
        .layout-wrapper {
          display: flex;
          flex-direction: column;
          min-height: 100vh;
          width: 100%;
          max-width: 100vw;
          overflow-x: hidden;
          background: #f1f5f9;
        }

        .top-navbar {
          background: rgba(255, 255, 255, 0.96);
          backdrop-filter: blur(8px);
          border-bottom: 1px solid #e2e8f0;
          height: 64px;
          position: fixed;
          top: 0;
          left: 0;
          right: 0;
          z-index: 1000;
          box-shadow: 0 1px 4px rgba(15, 23, 42, 0.05);
        }

        .notif-dropdown {
          position: absolute;
          top: 44px;
          right: 0;
          width: 340px;
          max-width: calc(100vw - 24px);
          background: #ffffff;
          border: 1px solid #e2e8f0;
          border-radius: 14px;
          overflow: hidden;
          z-index: 1060;
        }

        .notif-item {
          background: #ffffff;
          padding: 11px 14px;
          transition: background 0.15s ease;
          cursor: pointer;
        }

        .notif-item:hover {
          background: #f8fafc;
        }

        .mobile-menu {
          position: fixed;
          top: 64px;
          left: 0;
          right: 0;
          background: #ffffff;
          z-index: 999;
          border-bottom: 1px solid #e2e8f0;
          display: flex;
          flex-direction: column;
        }

        .main-content {
          margin-top: 64px;
          padding: 20px 16px 32px;
          flex: 1;
          width: 100%;
          max-width: 100%;
        }

        @media (max-width: 768px) {
          .main-content {
            padding: 12px 10px 24px;
          }
          .notif-dropdown {
            right: -46px;
            width: 310px;
          }
        }
      `}</style>
    </div>
  );
}
