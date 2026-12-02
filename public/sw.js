/**
 * Service worker FSA.
 *
 * Le worker ne met PAS en cache les pages : les attestations et les espaces
 * candidat/admin sont privés et doivent toujours venir du réseau. Il fournit
 * seulement le socle nécessaire au mode standalone (installabilité) et gère
 * les notifications push déjà utilisées par l'application.
 *
 * Un ancien worker uniquement « push » n'exposait aucun handler `fetch` :
 * Chrome ne proposait donc pas l'installation. Le handler ci-dessous répond
 * uniquement aux navigations, sans jamais intercepter les API ni les PDF.
 */

self.addEventListener("install", () => {
  // Active la nouvelle version sans attendre la fermeture de tous les onglets.
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  if (event.request.mode !== "navigate") return;
  // Réseau d'abord, sans cache : une page privée ne doit pas être servie
  // depuis un cache local après déconnexion ou changement de compte.
  event.respondWith(fetch(event.request));
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "Notification";
  const options = {
    body: data.body || data.message || "",
    icon: "/logo-fsa.png",
    badge: "/logo-fsa.png",
    data: { url: data.url || "/" },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(clients.openWindow(url));
});
