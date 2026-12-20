import "bootstrap/dist/css/bootstrap.min.css";
import "../styles/globals.css";
import Head from "next/head";
import { useEffect } from "react";

export default function MyApp({ Component, pageProps }) {
  useEffect(() => {
    if (
      typeof window !== "undefined" &&
      "serviceWorker" in navigator &&
      window.location.protocol === "https:"
    ) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  return (
    <>
      <Head>
        <title>FO-MET — Form Setting Meter</title>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="description" content="FO-MET — Sistem Monitoring & Form Setting Meter KWh PLN" />
        <meta name="theme-color" content="#0d6efd" />
        <link rel="icon" href="/fomet.png" type="image/png" />
        <link rel="apple-touch-icon" href="/fomet.png" />
        <link rel="manifest" href="/manifest.json" />

        {/* Google Fonts - Inter */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap"
          rel="stylesheet"
        />

        {/* CDN Bootstrap Icons */}
        <link
          rel="stylesheet"
          href="https://cdnjs.cloudflare.com/ajax/libs/bootstrap-icons/1.10.5/font/bootstrap-icons.min.css"
        />
      </Head>

      <Component {...pageProps} />
    </>
  );
}
