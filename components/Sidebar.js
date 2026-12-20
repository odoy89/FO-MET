import Link from "next/link";
import { useRouter } from "next/router";
import Swal from "sweetalert2";
import { useEffect, useState } from "react";

export default function Sidebar({ children, loginData }) {
  const router = useRouter();
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [isStandalone, setIsStandalone] = useState(true);

  const isAdmin =
    String(loginData?.role || "")
      .trim()
      .toUpperCase() === "ADMINISTRATOR";

  const menu = [
    { name: "Dashboard", path: "/dashboard", icon: "bi-speedometer2" },
    ...(isAdmin
      ? [{ name: "Settings Master", path: "/settings", icon: "bi-sliders" }]
      : []),
  ];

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

          {/* Right User & Actions (Desktop) */}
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
                <div style={{ fontSize: 10, fontWeight: 700, color: "#2563eb" }}>
                  {loginData?.role || "USER"}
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
            className="btn btn-light d-md-none border"
            onClick={() => setIsMobileOpen(!isMobileOpen)}
            aria-label="Toggle menu navigasi"
          >
            <i className={`bi ${isMobileOpen ? "bi-x-lg" : "bi-list"}`} style={{ fontSize: 20 }}></i>
          </button>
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
        }
      `}</style>
    </div>
  );
}
