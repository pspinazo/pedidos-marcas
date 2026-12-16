/**
 * ============================================================
 *  CONFIGURACIÓN DE LA MARCA  ·  DOCO
 *  Es el ÚNICO archivo de código que se edita por marca.
 *  (Además: manifest.webmanifest, index.html (3 textos) e íconos — ver README.md)
 * ============================================================
 */
self.MARCA = {
  // Identificador interno: igual al nombre de la carpeta. Solo minúsculas, números y guiones.
  // ¡No lo cambies una vez que la app está en uso! (los pedidos guardados en el celular dependen de él)
  id: 'doco',

  // Textos que ve el usuario en la pantalla de ingreso.
  nombre: 'Pedidos DOCO',
  subtitulo: 'Agrofield · DOCO',
    prefijoPedido: 'DOCO',

  // URL del Web App de Apps Script del Sheet de ESTA marca (termina en /exec).
  apiUrl: 'https://script.google.com/macros/s/AKfycby3oeWRZwcNzF9SiLpmlnNX2Pdpm3JmTdBWQcW_f1_4yUUSEu2qLIQlWwRzvqm67YTC/exec',

  // Versión de la marca: subila (1.0.0 → 1.0.1) cada vez que cambies algo en esta carpeta.
  version: '1.0.1',

  // Sucursales donde se registra el pedido (el servidor valida la misma lista).
  sucursales: ['90', '01'],
  sucursalDefecto: '90',

  // Funciones opcionales. Combos, escalas y bonificaciones se activan solas si el Sheet las tiene.
  funciones: {
    exhibidores: false,
  },
};
