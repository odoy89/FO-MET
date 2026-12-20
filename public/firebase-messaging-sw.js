importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js");

firebase.initializeApp({
  apiKey: "AIzaSyDpIvH8028E1DVksL6Cq3qm7Xo2v8t9yqo",
  authDomain: "fo-met-app.firebaseapp.com",
  projectId: "fo-met-app",
  storageBucket: "fo-met-app.firebasestorage.app",
  messagingSenderId: "914410222855",
  appId: "1:914410222855:web:398df072aab8cb00da01a2",
});

const messaging = firebase.messaging();

// Background messages with a `notification` payload are displayed automatically by FCM.
// Only show manually when sending a data-only message so there are never duplicate banners.
messaging.onBackgroundMessage((payload) => {
  if (payload?.notification) return;
  const title = payload?.data?.title || "FO-MET Notifikasi";
  const body = payload?.data?.body || "Ada pembaruan data Setting Meter.";
  const idpel = payload?.data?.idpel || "";
  const url = idpel
    ? `/dashboard?search=${encodeURIComponent(idpel)}`
    : "/dashboard";

  self.registration.showNotification(title, {
    body,
    icon: "/fomet.png",
    badge: "/icons/icon-96.webp",
    data: { url },
  });
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl =
    event.notification?.data?.url ||
    event.notification?.data?.FCM_MSG?.fcmOptions?.link ||
    "/dashboard";

  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ("focus" in client) {
          client.focus();
          if ("navigate" in client && targetUrl) {
            client.navigate(targetUrl).catch(() => {});
          }
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
