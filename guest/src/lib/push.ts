// Guest notifications: no account, so no server Web Push subscription.
// Permission + in-app polling shows local notifications while the guest
// PWA/app is alive. King 2026-12-24: mandatory access in installed app.
export function nativeBridge(): any {
  return typeof window !== "undefined" ? (window as any).FirozaNative : null;
}
export function isStandaloneApp(): boolean {
  try {
    return !!nativeBridge()
      || window.matchMedia?.("(display-mode: standalone)").matches
      || (window.navigator as any).standalone === true;
  } catch { return false; }
}
export function notificationGranted(): boolean {
  const bridge = nativeBridge();
  if (bridge) {
    try { return JSON.parse(bridge.getPermissionStatus?.() || "{}").notifications === true; }
    catch { return false; }
  }
  return typeof Notification !== "undefined" && Notification.permission === "granted";
}
export function notificationDenied(): boolean {
  if (nativeBridge()) return false;
  return typeof Notification !== "undefined" && Notification.permission === "denied";
}
export function requestNativePermission() {
  try { nativeBridge()?.requestNotificationPermission?.(); } catch {}
}
export function openNativeNotificationSettings() {
  try { nativeBridge()?.openNotificationSettings?.(); } catch {}
}
export function showNativeNotification(title: string, body = "", url = "/orders", category = "orders"): boolean {
  try {
    const bridge = nativeBridge();
    if (bridge?.showNotification) { bridge.showNotification(title, body, url, category); return true; }
  } catch {}
  return false;
}
export function setAppBadge(count: number) {
  try {
    const nav: any = navigator;
    if (count > 0) nav.setAppBadge?.(count); else nav.clearAppBadge?.();
  } catch {}
}
export async function enableGuestNotifications(): Promise<{ ok: boolean; denied?: boolean }> {
  if (nativeBridge()) {
    requestNativePermission();
    return { ok: notificationGranted() };
  }
  if (typeof Notification === "undefined") return { ok: false };
  const perm = await Notification.requestPermission();
  return { ok: perm === "granted", denied: perm === "denied" };
}

export function requestCameraPermission() { try { nativeBridge()?.requestCameraPermission?.(); } catch {} }
export function openAppSettings() { try { nativeBridge()?.openAppSettings?.(); } catch {} }
export function permissionStatus(): any {
  try { return JSON.parse(nativeBridge()?.getPermissionStatus?.() || "{}"); } catch { return {}; }
}
export function requestLocationPermission() { try { nativeBridge()?.requestLocationPermission?.(); } catch {} }
