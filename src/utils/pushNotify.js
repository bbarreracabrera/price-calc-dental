/**
 * pushNotify
 * ==========
 * Notificaciones NATIVAS del navegador (Notification API) para los eventos
 * realtime de la app (cita nueva, orden de lab, enlace clínica↔lab, reseña).
 *
 * Límites claros de esta implementación (documentados en el README):
 *   · Es una notificación LOCAL: solo se dispara mientras la app está abierta
 *     en alguna pestaña del navegador. NO es push de service worker con el
 *     navegador cerrado.
 *   · Solo se muestra cuando la pestaña NO tiene foco (document.hidden): si
 *     el usuario está mirando la app, basta el toast/badge in-app.
 *   · El permiso NUNCA se pide en el primer load: se pide con el botón
 *     discreto en la campana de notificaciones (NotificationBell).
 *   · Si el navegador no soporta la API o no hay permiso, todo es no-op sin
 *     errores: esta librería jamás debe tirar una excepción.
 */

let logoHref = null; // cacheado en el primer uso

/** true solo si el navegador soporta la Notification API. */
export function notificationsSupported() {
  return typeof window !== 'undefined' && 'Notification' in window;
}

/** 'default' | 'granted' | 'denied' | 'unsupported' */
export function getPermissionState() {
  if (!notificationsSupported()) return 'unsupported';
  try {
    return Notification.permission;
  } catch {
    return 'unsupported';
  }
}

/**
 * Pide permiso al navegador. Debe llamarse SOLO desde una interacción del
 * usuario (el botón de la campana), nunca al cargar la página.
 * Devuelve el estado resultante ('granted' | 'denied' | 'default' | 'unsupported').
 */
export async function requestNotifyPermission() {
  if (!notificationsSupported()) return 'unsupported';
  try {
    return await Notification.requestPermission();
  } catch {
    return 'denied';
  }
}

/**
 * Permite fijar el ícono (URL absoluta o /ruta pública, p.ej. /logo192.png).
 * Opcional: si no se llama, el helper resuelve el favicon del sitio.
 */
export function setNotifyIcon(href) {
  logoHref = href;
}

function absoluteUrl(u) {
  try {
    return u ? new URL(u, window.location.href).href : undefined;
  } catch {
    return undefined;
  }
}

function resolveIcon() {
  if (logoHref) return absoluteUrl(logoHref);
  try {
    const link =
      document.querySelector('link[rel="icon"]') ||
      document.querySelector('link[rel="apple-touch-icon"]') ||
      document.querySelector('link[rel="shortcut icon"]');
    const href = link?.href;
    // Los navegadores no rasterizan SVG como ícono de notificación: si el
    // favicon es SVG usamos el PNG de 192px que ya empaqueta la app.
    logoHref = href && !href.endsWith('.svg') ? href : '/logo192.png';
  } catch {
    logoHref = '/logo192.png';
  }
  return absoluteUrl(logoHref);
}

/**
 * Muestra una notificación nativa.
 *
 * @param {string} titulo
 * @param {object} [opciones]
 *   body   — texto secundario.
 *   tag    — clave lógica del evento (p.ej. 'appointment_new'): se usa como
 *            tag de la notificación para que el navegador REEMPLACE la
 *            anterior del mismo tipo en vez de apilar duplicados.
 *   resto  — cualquier otra opción estándar de Notification (icon, silent…).
 * @returns {Notification|false} la notificación, o false si no corresponde
 *   mostrarla (sin soporte, sin permiso, pestaña con foco, o error del
 *   navegador). Nunca lanza.
 */
export function showNotification(titulo, opciones = {}) {
  try {
    if (!notificationsSupported()) return false;
    if (Notification.permission !== 'granted') return false;
    // Regla central: solo interrumpe cuando el usuario NO está mirando la app.
    if (!document.hidden) return false;

    const { tag, ...resto } = opciones;
    const n = new Notification(titulo, {
      icon: resolveIcon(),
      badge: resolveIcon(),
      ...(tag ? { tag: `shiningcloud-${tag}` } : {}),
      ...resto,
    });

    // Clic: traer la app al frente y cerrar la notificación.
    n.onclick = () => {
      try {
        window.focus();
        n.close();
      } catch {
        /* noop */
      }
    };
    return n;
  } catch {
    // Safari antiguo, permisos en estados raros, modo incógnito, etc.:
    // la app sigue funcionando igual sin notificaciones.
    return false;
  }
}
