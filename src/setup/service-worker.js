// Registers sw.js, which serves the imported game files.

const BASE = import.meta.env.BASE_URL;

function isLocalDevEnvironment() {
  return (
    window.location.protocol === "file:" ||
    window.location.hostname === "localhost" ||
    window.location.hostname === "127.0.0.1"
  );
}

async function clearDevelopmentServiceWorkers() {
  if (!("serviceWorker" in navigator) || !isLocalDevEnvironment()) {
    return;
  }

  const registrations = await navigator.serviceWorker.getRegistrations();
  await Promise.all(registrations.map((registration) => registration.unregister()));
}

// Returns false when the page is reloading to come under its control.
export async function registerServiceWorker() {
  if (isLocalDevEnvironment()) {
    console.log("[setup] local dev detected, refreshing SW registration");
    await clearDevelopmentServiceWorkers();
  }

  console.log("[setup] registering SW...");
  await navigator.serviceWorker.register(`${BASE}sw.js`, { updateViaCache: "none" });
  await navigator.serviceWorker.ready;
  console.log("[setup] SW ready");

  if (!navigator.serviceWorker.controller) {
    console.log("[setup] SW not yet controlling page — reloading...");
    window.location.reload();
    return false;
  }
  return true;
}
