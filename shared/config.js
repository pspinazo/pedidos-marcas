/**
 * Configuración de la app.
 * NO se edita acá: cada marca tiene su propio archivo marca.js (carpeta de la marca),
 * que el index.html carga antes que este módulo y deja en self.MARCA.
 */

const M = self.MARCA;
if (!M || !/^[a-z0-9-]+$/.test(M.id || '')) {
  throw new Error('Falta marca.js o su "id" no es válido (solo minúsculas, números y guiones).');
}

/** Datos de la marca (nombre, textos, etc.). */
export const MARCA = Object.freeze({
  id: M.id,
  nombre: M.nombre || 'Pedidos',
  subtitulo: M.subtitulo || 'Agrofield',
  // Prefijo del número de pedido (ej. DOCO-1027-0001). Si marca.js no lo define, sale del id en mayúsculas.
  prefijoPedido: String(M.prefijoPedido || M.id).toUpperCase().replace(/[^A-Z0-9]/g, ''),
});

/** Funciones opcionales por marca. Combos, escalas y bonificaciones dependen solo de lo cargado en el Sheet. */
export const FUNCIONES = Object.freeze({
  exhibidores: !!(M.funciones && M.funciones.exhibidores),
});

// Versión mostrada en la app: código compartido + versión de la marca.
export const APP_VERSION = `${self.PEDIDOS_VERSION || '0'}-${M.version || '0'}`;

// Sucursal a la que se registra el pedido (el servidor valida la misma lista).
export const SUCURSALES = Array.isArray(M.sucursales) && M.sucursales.length ? M.sucursales.map(String) : ['90', '01'];
export const SUCURSAL_DEFECTO = SUCURSALES.includes(String(M.sucursalDefecto)) ? String(M.sucursalDefecto) : SUCURSALES[0];

// URL del Web App de Google Apps Script (termina en /exec).
const DEFAULT_API_URL = String(M.apiUrl || '');

// Clave de localStorage para el override de pruebas (?api=http://localhost:8080/api). Una por marca.
const API_OVERRIDE_KEY = `${M.id}.apiOverride`;

/**
 * Permite probar contra otro servidor (ej. el mock local) agregando ?api=URL.
 * El valor queda guardado en localStorage. Para volver al default: ?api=default
 */
const IS_LOCAL_DEV = typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname);

function resolveApiUrl() {
  try {
    const qs = new URLSearchParams(location.search);
    const fromQuery = qs.get('api');
    if (fromQuery === 'default' || fromQuery === '') {
      localStorage.removeItem(API_OVERRIDE_KEY);
    } else if (fromQuery && /^https?:\/\//i.test(fromQuery) && IS_LOCAL_DEV) {
      localStorage.setItem(API_OVERRIDE_KEY, fromQuery);
    }
    // Seguridad: el override solo vale en desarrollo local. En producción un link
    // con ?api=https://otro-sitio podría desviar los PIN y pedidos a un tercero.
    return (IS_LOCAL_DEV && localStorage.getItem(API_OVERRIDE_KEY)) || DEFAULT_API_URL;
  } catch {
    return DEFAULT_API_URL;
  }
}

export const API_URL = resolveApiUrl();

/** true si ya se pegó la URL real del Apps Script en marca.js. */
export const API_CONFIGURED = /^https:\/\/script\.google\.com\/.+\/exec$/i.test(API_URL) || (IS_LOCAL_DEV && /^https?:\/\//i.test(API_URL));
