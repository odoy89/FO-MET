import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import Swal from "sweetalert2";
import { apiPost } from "../lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [unit, setUnit] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState(null);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const loginData = window.localStorage.getItem("loginData");
    if (loginData) {
      router.replace("/dashboard");
      return;
    }

    const handleBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    return () => window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
  }, [router]);

  async function handleLogin(e) {
    e.preventDefault();

    if (!unit.trim() || !password) {
      Swal.fire("Perhatian", "Unit / Username dan password wajib diisi.", "warning");
      return;
    }

    try {
      setLoading(true);

      const res = await apiPost("login", {
        username: unit.trim(),
        password: password,
      });

      const result = res?.data ?? res?.result ?? res;

      if (!result?.success) {
        Swal.fire("Login Gagal", "Unit atau password salah.", "error");
        return;
      }

      window.localStorage.setItem("loginData", JSON.stringify(result));

      Swal.fire({
        icon: "success",
        title: "Login Berhasil",
        text: `Selamat datang, ${result.nama || result.unit}`,
        timer: 1000,
        showConfirmButton: false,
      });

      router.push("/dashboard");
    } catch (err) {
      Swal.fire("Error", err.message || "Tidak dapat terhubung ke server", "error");
    } finally {
      setLoading(false);
    }
  }

  async function handleInstallPwa() {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice?.outcome === "accepted") {
      setDeferredPrompt(null);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        {/* Logo FO⚡MET */}
        <div className="text-center mb-4">
          <div className="brand-badge mb-2">
            <span style={{ color: "#1d4ed8" }}>FO</span>
            <span style={{ color: "#f59e0b", margin: "0 2px" }}>⚡</span>
            <span style={{ color: "#1d4ed8" }}>MET</span>
          </div>
          <div className="brand-subtitle">Form Setting Meter</div>
          <p className="text-muted mb-0 mt-1" style={{ fontSize: 12 }}>
            Silakan masuk menggunakan akun Unit atau Admin
          </p>
        </div>

        {/* Form Login */}
        <form onSubmit={handleLogin}>
          <div className="mb-3">
            <label htmlFor="login-unit" className="form-label">
              Unit / Username
            </label>
            <div className="input-group">
              <span className="input-group-text bg-light text-muted">
                <i className="bi bi-person"></i>
              </span>
              <input
                id="login-unit"
                name="username"
                type="text"
                autoComplete="username"
                placeholder="Contoh: 17110 atau admintgk"
                className="form-control"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                disabled={loading}
              />
            </div>
          </div>

          <div className="mb-4">
            <label htmlFor="login-password" className="form-label">
              Password
            </label>
            <div className="input-group">
              <span className="input-group-text bg-light text-muted">
                <i className="bi bi-lock"></i>
              </span>
              <input
                id="login-password"
                name="password"
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Masukkan password"
                className="form-control"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
              />
              <button
                type="button"
                className="btn btn-outline-secondary"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label="Tampilkan atau sembunyikan password"
                tabIndex={-1}
              >
                <i className={`bi ${showPassword ? "bi-eye-slash" : "bi-eye"}`}></i>
              </button>
            </div>
          </div>

          <button
            className="btn btn-primary w-100 py-2 fw-bold"
            type="submit"
            disabled={loading}
            style={{ fontSize: 14 }}
          >
            {loading ? (
              <>
                <span className="spinner-border spinner-border-sm me-2" role="status"></span>
                Memproses...
              </>
            ) : (
              <>
                <i className="bi bi-box-arrow-in-right me-1"></i> Masuk
              </>
            )}
          </button>
        </form>

        {deferredPrompt && (
          <div className="mt-3 pt-3 border-top text-center">
            <button
              type="button"
              className="btn btn-outline-primary btn-sm w-100"
              onClick={handleInstallPwa}
            >
              <i className="bi bi-laptop me-1"></i> Install FO-MET di Laptop / HP
            </button>
          </div>
        )}
      </div>

      <style jsx>{`
        .login-page {
          min-height: 100vh;
          width: 100%;
          padding: 20px;
          background: linear-gradient(135deg, #0f172a 0%, #1d4ed8 55%, #0284c7 100%);
          display: flex;
          justify-content: center;
          align-items: center;
        }

        .login-card {
          max-width: 400px;
          width: 100%;
          background: #ffffff;
          padding: 32px 28px;
          border-radius: 20px;
          box-shadow: 0 24px 60px rgba(15, 23, 42, 0.32);
        }

        .brand-badge {
          display: inline-flex;
          justify-content: center;
          align-items: center;
          font-weight: 900;
          font-size: 38px;
          letter-spacing: -1px;
          line-height: 1;
        }

        .brand-subtitle {
          font-size: 14px;
          font-weight: 700;
          color: #1e293b;
        }
      `}</style>
    </div>
  );
}
