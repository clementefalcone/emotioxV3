self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys()
            .then((keys) => Promise.all(
                keys.filter((key) => key.startsWith('app-shell-') || key.startsWith('runtime-')).map((key) => caches.delete(key)),
            ))
            .then(() => self.registration.unregister()),
    );
});
