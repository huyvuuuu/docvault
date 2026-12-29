// A browser cannot read the real computer name, so every browser profile is its own "computer":
// it gets a random id once, and the person gives it a name the first time they link a folder.
const storageKey = "docvault.device";

export type Device = { id: string; name: string; named: boolean };

function readSystem(): { browser: string; os: string } {
  const ua = navigator.userAgent;
  const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return { browser, os };
}

export function computerSystem(): "windows" | "mac" | "other" {
  const { os } = readSystem();
  return os === "Windows" ? "windows" : os === "macOS" ? "mac" : "other";
}

// Trình duyệt không biết CLI trên máy mình là máy nào, nên nhớ lại sau khi nối xong
const appDeviceKey = "stargate.app-device";
export const saveAppDevice = (id: string) => localStorage.setItem(appDeviceKey, id);
export const getAppDevice = () => localStorage.getItem(appDeviceKey);

export function describeBrowser(): string {
  const { browser, os } = readSystem();
  return os ? `${browser} on ${os}` : browser;
}

export function defaultDeviceName(): string {
  const { os } = readSystem();
  return os ? `${os} computer` : "My computer";
}

export function getDevice(): Device {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "null") as { id?: string; name?: string } | null;
    if (stored?.id && stored.id.length >= 8) {
      const name = stored.name?.trim();
      return { id: stored.id, name: name || defaultDeviceName(), named: Boolean(name) };
    }
  } catch {
    // A damaged value is replaced below.
  }
  const id = crypto.randomUUID();
  localStorage.setItem(storageKey, JSON.stringify({ id }));
  return { id, name: defaultDeviceName(), named: false };
}

export function saveDeviceName(name: string): Device {
  const device = getDevice();
  const trimmed = name.trim().slice(0, 60) || defaultDeviceName();
  localStorage.setItem(storageKey, JSON.stringify({ id: device.id, name: trimmed }));
  return { id: device.id, name: trimmed, named: true };
}
