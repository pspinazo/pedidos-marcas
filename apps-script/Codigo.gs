/**
 * DOCO 2026 — Backend de toma de pedidos (Google Apps Script).
 *
 * Web App ligada al Sheet "Registro_Pedidos_DOCO".
 * Un único endpoint: POST con cuerpo JSON { action, token, ...params }.
 * Respuesta siempre JSON: { ok:true, data } | { ok:false, error, code }.
 *
 * Acciones: ping, login, bootstrap, enviarPedidos, dashboard.
 * Ver SPEC.md para el contrato completo (combos: sección 7).
 */

// ===========================================================================
// CONFIGURACIÓN
// ===========================================================================

/** Nombres EXACTOS de las hojas del Sheet. */
const HOJAS = {
  CLIENTES: 'Clientes',
  PRODUCTOS: 'Productos',
  VENDEDORES: 'Vendedores',
  USUARIOS: 'Usuarios',
  PEDIDOS: 'Pedidos',
  COMBOS: 'Combos_Detalle',  // opcional: si no existe, no hay combos
  ESCALAS: 'Escalas_Precio', // opcional: precio por cantidad (si no existe, no hay escalas)
  EXHIBIDORES: 'Exhibidores', // opcional: exhibidores sin cargo por compra mínima
  BONIFICACIONES: 'Bonificaciones' // opcional: cada N de un producto, M de otro sin cargo
};

/** Encabezados obligatorios de las hojas maestras (solo lectura). */
const COLUMNAS_MAESTRAS = {
  Clientes: ['Id_Cliente', 'Razon_Social', 'Nombre_Fantasia', 'Id_Vendedor', 'Nombre_Vendedor', 'Id_Canal', 'Canal_Factura'],
  Productos: ['SKU', 'Cod_Barra', 'Marca', 'Descripcion', 'Lista_Precio'],
  Vendedores: ['Id_Vendedor', 'Nombre_Vendedor', 'Id_Canal', 'Canal_Factura', 'Id_Supervisor', 'Supervisor'],
  Usuarios: ['Id_Usuario', 'Nombre_Usuario', 'Password']
};

/** Encabezados de la hoja opcional Combos_Detalle (una fila por componente). */
const COLUMNAS_COMBOS = ['SKU_Combo', 'SKU', 'Cantidad', 'Precio_Unitario'];

/**
 * Encabezados de la hoja opcional Escalas_Precio (una fila por tramo).
 * Desde Cantidad_Minima unidades del MISMO SKU suelto en un pedido, TODAS esas
 * unidades van a Precio_Unitario. Por debajo del primer tramo rige Lista_Precio.
 */
const COLUMNAS_ESCALAS = ['SKU', 'Cantidad_Minima', 'Precio_Unitario']; // Cantidad_Minima = 1 → precio especial

/**
 * Encabezados de la hoja opcional Exhibidores (una fila por exhibidor).
 * SKUs_Requeridos: códigos que cuentan para el mínimo (sueltos o dentro de combos). Puede ir una fila
 * por SKU repitiendo el SKU_Exhibidor (como Combos_Detalle) o varios SKU en una celda separados por coma.
 * Columna opcional Marca: todos los productos sueltos de esa marca cuentan (además de los SKU listados).
 * Cantidad_Minima (unidades) y/o Monto_Minimo (Gs): si se completan las dos, hay que cumplir las dos.
 * El exhibidor va sin cargo, máximo 1 por pedido, y la tablet lo muestra solo cuando se cumple.
 */
const COLUMNAS_EXHIBIDORES = ['SKU_Exhibidor', 'SKUs_Requeridos', 'Cantidad_Minima', 'Monto_Minimo'];

/**
 * Hoja opcional Bonificaciones (una fila por promo): por cada Cantidad_Compra unidades sueltas de
 * SKU_Compra, Cantidad_Bonificada de SKU_Bonificado sin cargo (se multiplica). Columna opcional
 * Nombre_Promo. Se graba como combo: el bonificado a su Lista_Precio y el comprado baja para que el
 * total sea exactamente lo que el cliente paga por lo comprado (el ERP no acepta precio 0).
 */
const COLUMNAS_BONIFICACIONES = ['SKU_Compra', 'Cantidad_Compra', 'SKU_Bonificado', 'Cantidad_Bonificada'];

/** Columnas numéricas de las maestras (se leen con getValues, no como texto). */
const COLUMNAS_NUMERICAS = {
  Productos: ['Lista_Precio'],
  Combos_Detalle: ['Cantidad', 'Precio_Unitario'],
  Escalas_Precio: ['Cantidad_Minima', 'Precio_Unitario'],
  Exhibidores: ['Cantidad_Minima', 'Monto_Minimo'],
  Bonificaciones: ['Cantidad_Compra', 'Cantidad_Bonificada']
};

/** Columnas de Pedidos: A–I existentes + J–T + combos U–V + ubicación del cliente W–X + exhibidor Y (en este orden). */
const COLUMNAS_PEDIDOS = [
  'Id', 'SKU', 'Descripcion', 'Cod_Cliente', 'Razon_Social', 'Id_Vendedor', 'Nombre_Vendedor', 'Id_Canal', 'Canal_Factura',
  'Nro_Pedido', 'Fecha_Hora', 'Dia_Evento', 'Cantidad', 'Precio_Unitario', 'Total_Linea', 'Observaciones', 'Estado',
  'Modificado_Por', 'Fecha_Modificacion', 'Fecha_Sync', 'Combo', 'Cant_Combo', 'Direccion_Cliente', 'Ciudad_Cliente', 'Exhibidor',
  'Sucursal'
];

/**
 * Columna Exhibidor de Pedidos: el exhibidor sin cargo NO se graba como línea (no es un SKU del ERP);
 * figura en esta columna, en todas las filas del pedido. Si la columna falta (no se corrió
 * setupHojaPedidos), se agrega al texto de Observaciones para no perder el dato.
 */
const COLUMNA_PEDIDOS_EXHIBIDOR = 'Exhibidor';

/**
 * Sucursal a la que se registra el pedido (la elige el vendedor al confirmar; por defecto 90).
 * Se graba como texto ("01" conserva el cero) en todas las filas del pedido. Tablets viejas
 * que no mandan sucursal → 90. Si falta la columna, una sucursal distinta de 90 va a Observaciones.
 */
const COLUMNA_PEDIDOS_SUCURSAL = 'Sucursal';
const SUCURSALES = ['90', '01'];
const SUCURSAL_DEFECTO = '90';

/**
 * Columnas opcionales de Clientes (sucursales con el mismo nombre se distinguen por dirección).
 * Si no existen en la hoja, la app funciona igual sin mostrar dirección.
 */
const COLUMNAS_CLIENTES_UBICACION = ['Direccion', 'Ciudad'];

/**
 * Columnas de Pedidos con dirección del cliente. Si faltan (no se corrió setupHojaPedidos),
 * el pedido se graba igual, solo que sin esos datos.
 */
const COLUMNAS_PEDIDOS_UBICACION = ['Direccion_Cliente', 'Ciudad_Cliente'];

/**
 * Columnas de combos en Pedidos. Si todavía no se corrió setupHojaPedidos(),
 * los pedidos SIN combos se siguen grabando; solo los que traen combos fallan con aviso.
 */
const COLUMNAS_PEDIDOS_COMBO = ['Combo', 'Cant_Combo'];

/** Estados posibles de una línea de pedido. */
const ESTADOS = { REGISTRADO: 'Registrado', MODIFICADO: 'Modificado', ANULADO: 'Anulado' };

/** Roles de usuario. */
const ROLES = { VENDEDOR: 'Vendedor', SUPERVISOR: 'Supervisor' };

/**
 * Prefijo del Nro_Pedido: {PREFIJO_PEDIDO}-{Id_Vendedor}-NNNN (ej. DOCO-1027-0001).
 * Tiene que ser IGUAL al prefijoPedido de marca.js en la app; si no, los pedidos se rechazan.
 */
const PREFIJO_PEDIDO = 'DOCO';

/**
 * Días de evento con etiqueta propia (fecha local Asunción → etiqueta), ej. { '2026-11-03': 'Día 1' }.
 * Vacío = sin evento: Dia_Evento lleva la fecha del pedido (dd/MM/yyyy).
 */
const DIAS_EVENTO = {};
const FUERA_DE_EVENTO = 'Fuera de evento';

const ZONA_HORARIA = 'America/Asuncion';
const TOKEN_VIGENCIA_MS = 72 * 60 * 60 * 1000; // 72 horas
const CACHE_SEGUNDOS = 300;                      // ~5 minutos
const CACHE_TROZO = 30000;                       // caracteres por entrada (límite de CacheService: 100 KB; tildes/ñ ocupan 2 bytes)
const LOCK_ESPERA_MS = 20000;
const CANTIDAD_MAXIMA = 100000;
const MAX_PEDIDOS_POR_LOTE = 50;
const MAX_LINEAS_POR_PEDIDO = 300;
const TOP_PRODUCTOS = 10;
const TOP_COMBOS = 10;
const ULTIMOS_PEDIDOS = 15;
const LOGIN_MAX_FALLOS = 8;                       // intentos fallidos antes de bloquear
const LOGIN_BLOQUEO_SEGUNDOS = 600;              // 10 minutos
const MARGEN_FILAS = 200;                        // filas extra que se agregan a Pedidos cuando se llena
const TOLERANCIA_FECHA_MS = 120000;              // reenvío: misma fecha/hora ± 2 min

// ===========================================================================
// ERRORES
// ===========================================================================

/** Error controlado de la API: lleva un código (AUTH | VALIDATION | SERVER). */
class ApiError extends Error {
  constructor(code, mensaje) {
    super(mensaje);
    this.code = code;
  }
}

function errorAuth_(mensaje) { return new ApiError('AUTH', mensaje); }
function errorValidacion_(mensaje) { return new ApiError('VALIDATION', mensaje); }
function errorServidor_(mensaje) { return new ApiError('SERVER', mensaje); }

// ===========================================================================
// PUNTOS DE ENTRADA (Web App)
// ===========================================================================

/** GET: solo sirve para verificar que el despliegue está activo. */
function doGet() {
  return responderJson_({
    ok: true,
    data: { serverTime: new Date().toISOString(), mensaje: 'API DOCO activa. Usá POST con JSON.' }
  });
}

/** POST: enrutador principal de acciones. */
function doPost(e) {
  return responderJson_(procesarSolicitud_(e));
}

/**
 * Procesa la solicitud y devuelve el objeto de respuesta (sin envolver).
 * Separado de doPost para poder probarlo fácilmente.
 */
function procesarSolicitud_(e) {
  try {
    const cuerpo = parsearCuerpo_(e);
    const accion = String(cuerpo.action || '').trim();
    const manejador = ACCIONES_[accion];
    if (!manejador) throw errorValidacion_('Acción desconocida: "' + accion + '".');
    const data = manejador.requiereAuth
      ? manejador.fn(cuerpo, autenticar_(cuerpo.token))
      : manejador.fn(cuerpo);
    return { ok: true, data: data };
  } catch (err) {
    return respuestaError_(err);
  }
}

/** Tabla de acciones disponibles. */
const ACCIONES_ = {
  ping: { requiereAuth: false, fn: accionPing_ },
  login: { requiereAuth: false, fn: accionLogin_ },
  bootstrap: { requiereAuth: true, fn: accionBootstrap_ },
  enviarPedidos: { requiereAuth: true, fn: accionEnviarPedidos_ },
  dashboard: { requiereAuth: true, fn: accionDashboard_ },
  exhibidores: { requiereAuth: true, fn: accionExhibidores_ }
};

/** Lee y parsea el JSON del cuerpo del POST. */
function parsearCuerpo_(e) {
  const texto = e && e.postData && e.postData.contents;
  if (!texto) throw errorValidacion_('La solicitud no tiene cuerpo.');
  try {
    const obj = JSON.parse(texto);
    if (!obj || typeof obj !== 'object') throw new Error('no es objeto');
    return obj;
  } catch (err) {
    throw errorValidacion_('El cuerpo de la solicitud no es un JSON válido.');
  }
}

/** Convierte cualquier error en la respuesta estándar de error. */
function respuestaError_(err) {
  if (err instanceof ApiError) {
    if (err.code === 'SERVER') console.error('[SERVER] ' + err.message);
    return { ok: false, error: err.message, code: err.code };
  }
  console.error('Error inesperado: ' + (err && err.stack ? err.stack : err));
  return { ok: false, error: 'Error interno del servidor. Intentá de nuevo en unos segundos.', code: 'SERVER' };
}

/** Serializa un objeto como respuesta JSON. */
function responderJson_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ===========================================================================
// ACCIONES
// ===========================================================================

/** ping: hora del servidor. */
function accionPing_() {
  return { serverTime: new Date().toISOString() };
}

/** login: valida usuario + PIN, deduce rol y devuelve token firmado. */
function accionLogin_(cuerpo) {
  const usuario = normalizarUsuario_(cuerpo.usuario);
  const pin = texto_(cuerpo.pin);
  if (!usuario || !pin) throw errorValidacion_('Ingresá usuario y PIN.');

  // Freno a la fuerza bruta: el PIN tiene solo 4 dígitos y el endpoint es público.
  const claveFallos = 'LF_' + usuario.slice(0, 100);
  const fallos = parseInt(cacheSimple_('get', claveFallos), 10) || 0;
  if (fallos >= LOGIN_MAX_FALLOS) {
    throw errorAuth_('Demasiados intentos fallidos. Esperá 10 minutos o pedí ayuda al supervisor.');
  }

  const registro = buscarUsuario_(usuario, pin);
  if (!registro) {
    cacheSimple_('put', claveFallos, String(fallos + 1));
    throw errorAuth_('Usuario o PIN incorrecto.');
  }
  if (fallos) cacheSimple_('remove', claveFallos);

  const contexto = resolverContexto_(registro.Id_Usuario);
  if (!contexto) throw errorAuth_('Usuario sin rol asignado.');

  const token = crearToken_({ uid: contexto.id, rol: contexto.rol, exp: Date.now() + TOKEN_VIGENCIA_MS });
  return { token: token, user: usuarioPublico_(contexto) };
}

/**
 * bootstrap: catálogo (con combos), cartera de clientes y último correlativo.
 * Productos, Clientes y Combos_Detalle se leen FRESCOS del Sheet (y se refresca la caché),
 * así un cambio de precio o de combo llega a la tablet sin esperar a que venza la caché.
 */
function accionBootstrap_(cuerpo, ctx) {
  // Productos restringidos (columna Vendedores_Habilitados): el vendedor solo recibe los suyos.
  const todos = listarProductos_(true);
  const indice = {};
  todos.forEach(function (p) { if (!indice[p.sku.toUpperCase()]) indice[p.sku.toUpperCase()] = p; });
  const disp = disponiblesExhibidores_(indice);
  const productos = todos
    .filter(function (p) { return !p.soloBonificacion; }) // solo bonificación: no se ofrecen en la tablet
    .filter(function (p) { return ctx.rol !== ROLES.VENDEDOR || visiblePara_(p, ctx.id); })
    .map(productoParaTablet_)
    .map(function (p) { return conDisponibles_(p, disp); });
  const clientes = clientesDeVendedores_(ctx.idsEquipo, true).map(clientePublico_);
  const ultimoCorrelativo = ctx.rol === ROLES.VENDEDOR ? ultimoCorrelativo_(ctx.id) : 0;
  return {
    productos: productos,
    clientes: clientes,
    ultimoCorrelativo: ultimoCorrelativo,
    version: calcularVersion_(productos, clientes)
  };
}

/** enviarPedidos: valida y graba pedidos del vendedor (idempotente). */
function accionEnviarPedidos_(cuerpo, ctx) {
  if (ctx.rol !== ROLES.VENDEDOR) throw errorAuth_('Solo los vendedores pueden enviar pedidos.');
  const pedidos = cuerpo.pedidos;
  if (!Array.isArray(pedidos) || pedidos.length === 0) throw errorValidacion_('No se recibieron pedidos.');
  if (pedidos.length > MAX_PEDIDOS_POR_LOTE) {
    throw errorValidacion_('Máximo ' + MAX_PEDIDOS_POR_LOTE + ' pedidos por envío.');
  }

  // Datos maestros (fuera del lock: son lecturas cacheadas).
  const catalogo = indexarProductos_();
  const cartera = indexarClientes_(clientesDeVendedores_([ctx.id]));

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(LOCK_ESPERA_MS)) {
    throw errorServidor_('El servidor está ocupado. Se reintentará el envío automáticamente.');
  }
  try {
    return { resultados: grabarPedidos_(pedidos, ctx, catalogo, cartera) };
  } finally {
    lock.releaseLock();
  }
}

/**
 * exhibidores: consulta liviana del stock disponible { disponibles: { SKU: n } } (solo exhibidores
 * con Stock cargado). La tablet la llama cada minuto para ocultar los agotados sin bajar el catálogo.
 */
function accionExhibidores_(cuerpo, ctx) {
  return { disponibles: disponiblesExhibidores_(indexarProductos_()) };
}

/** dashboard: métricas del equipo (supervisor) o propias (vendedor). */
function accionDashboard_(cuerpo, ctx) {
  const lineas = leerLineasPedidos_().filter(function (l) {
    return ctx.idsEquipo.indexOf(l.idVendedor) !== -1 && l.estado.toLowerCase() !== ESTADOS.ANULADO.toLowerCase();
  });
  return {
    generado: new Date().toISOString(),
    alcance: ctx.rol === ROLES.SUPERVISOR ? 'equipo' : 'propio',
    totales: calcularTotales_(lineas),
    porVendedor: agruparPorVendedor_(lineas, ctx.equipo),
    porDia: agruparPorDia_(lineas),
    topProductos: calcularTopProductos_(lineas),
    topCombos: calcularTopCombos_(lineas),
    ultimosPedidos: calcularUltimosPedidos_(lineas)
  };
}

// ===========================================================================
// USUARIOS, ROLES Y TOKEN
// ===========================================================================

/** Busca en Usuarios por Id_Usuario o Nombre_Usuario (normalizados) con PIN exacto. */
function buscarUsuario_(usuarioNormalizado, pin) {
  const usuarios = leerMaestro_(HOJAS.USUARIOS);
  for (let i = 0; i < usuarios.length; i++) {
    const u = usuarios[i];
    const coincide = normalizarUsuario_(u.Id_Usuario) === usuarioNormalizado ||
      normalizarUsuario_(u.Nombre_Usuario) === usuarioNormalizado;
    if (coincide && texto_(u.Password) === pin && texto_(u.Id_Usuario)) return u;
  }
  return null;
}

/**
 * Deduce el rol y el equipo de un usuario cruzando con Vendedores.
 * Devuelve null si no tiene rol.
 */
function resolverContexto_(idUsuario) {
  const id = texto_(idUsuario);
  if (!id) return null;
  const vendedores = leerMaestro_(HOJAS.VENDEDORES);
  const usuario = leerMaestro_(HOJAS.USUARIOS).filter(function (u) { return texto_(u.Id_Usuario) === id; })[0];
  const nombreUsuario = usuario ? texto_(usuario.Nombre_Usuario) : '';

  const equipoSup = vendedores.filter(function (v) { return texto_(v.Id_Supervisor) === id; });
  if (equipoSup.length > 0) {
    return armarContexto_(id, nombreUsuario || texto_(equipoSup[0].Supervisor), ROLES.SUPERVISOR, equipoSup);
  }
  const propio = vendedores.filter(function (v) { return texto_(v.Id_Vendedor) === id; });
  if (propio.length > 0) {
    return armarContexto_(id, texto_(propio[0].Nombre_Vendedor) || nombreUsuario, ROLES.VENDEDOR, [propio[0]]);
  }
  return null;
}

/** Construye el objeto de contexto de sesión. */
function armarContexto_(id, nombre, rol, filasEquipo) {
  const equipo = filasEquipo.map(function (v) {
    return { idVendedor: texto_(v.Id_Vendedor), nombre: texto_(v.Nombre_Vendedor) };
  });
  return {
    id: id,
    nombre: nombre,
    rol: rol,
    idCanal: texto_(filasEquipo[0].Id_Canal),
    canal: texto_(filasEquipo[0].Canal_Factura),
    equipo: equipo,
    idsEquipo: equipo.map(function (m) { return m.idVendedor; })
  };
}

/** Datos del usuario que se devuelven al cliente. */
function usuarioPublico_(ctx) {
  return { id: ctx.id, nombre: ctx.nombre, rol: ctx.rol, idCanal: ctx.idCanal, canal: ctx.canal, equipo: ctx.equipo };
}

/**
 * Valida el token y devuelve el contexto actualizado desde las hojas
 * (si cambió el equipo o el rol en el Sheet, se respeta lo vigente).
 */
function autenticar_(token) {
  const payload = verificarToken_(token);
  const ctx = resolverContexto_(payload.uid);
  if (!ctx) throw errorAuth_('Usuario sin rol asignado.');
  return ctx;
}

/** Crea un token "payload.firma" con HMAC-SHA256 en base64url. */
function crearToken_(payload) {
  const cuerpo = Utilities.base64EncodeWebSafe(JSON.stringify(payload));
  return cuerpo + '.' + firmar_(cuerpo);
}

/** Verifica firma y vencimiento. Devuelve el payload. */
function verificarToken_(token) {
  const partes = texto_(token).split('.');
  if (partes.length !== 2 || !partes[0] || !partes[1]) throw errorAuth_('Sesión inválida. Ingresá de nuevo.');
  if (!compararSeguro_(firmar_(partes[0]), partes[1])) throw errorAuth_('Sesión inválida. Ingresá de nuevo.');
  let payload;
  try {
    payload = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(partes[0])).getDataAsString());
  } catch (err) {
    throw errorAuth_('Sesión inválida. Ingresá de nuevo.');
  }
  if (!payload || !payload.uid || !(Number(payload.exp) > Date.now())) {
    throw errorAuth_('La sesión venció. Ingresá de nuevo.');
  }
  return payload;
}

/** Firma HMAC-SHA256 en base64url. */
function firmar_(texto) {
  const bytes = Utilities.computeHmacSha256Signature(texto, obtenerSecreto_());
  return Utilities.base64EncodeWebSafe(bytes);
}

/** Comparación de strings en tiempo constante (evita ataques de tiempo). */
function compararSeguro_(a, b) {
  if (a.length !== b.length) return false;
  let dif = 0;
  for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return dif === 0;
}

/** Secreto de firma en Script Properties (se crea la primera vez). */
function obtenerSecreto_() {
  const props = PropertiesService.getScriptProperties();
  let secreto = props.getProperty('TOKEN_SECRET');
  if (!secreto) {
    secreto = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('TOKEN_SECRET', secreto);
  }
  return secreto;
}

// ===========================================================================
// DATOS MAESTROS (con caché)
// ===========================================================================

/**
 * Lee una hoja maestra como array de objetos (con caché de ~5 min).
 * fresco = true → ignora la caché, lee la hoja y deja la caché actualizada.
 */
function leerMaestro_(nombreHoja, fresco) {
  const clave = 'M_' + nombreHoja;
  if (!fresco) {
    const enCache = cacheLeer_(clave);
    if (enCache) return enCache;
  }
  const filas = leerTabla_(nombreHoja, COLUMNAS_MAESTRAS[nombreHoja], COLUMNAS_NUMERICAS[nombreHoja] || []).filas;
  cacheGuardar_(clave, filas);
  return filas;
}

/**
 * Filas de Combos_Detalle (misma caché que los maestros).
 * Hoja inexistente → [] (no hay combos). Hoja con encabezados mal → [] y se registra
 * el error (probarConfiguracion lo informa); así un error en combos no frena la app.
 */
function leerCombosDetalle_(fresco) {
  const clave = 'M_' + HOJAS.COMBOS;
  if (!fresco) {
    const enCache = cacheLeer_(clave);
    if (enCache) return enCache;
  }
  let filas = [];
  if (SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJAS.COMBOS)) {
    try {
      filas = leerTabla_(HOJAS.COMBOS, COLUMNAS_COMBOS, COLUMNAS_NUMERICAS[HOJAS.COMBOS]).filas;
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      console.error('Combos_Detalle ignorada: ' + err.message);
    }
  }
  cacheGuardar_(clave, filas);
  return filas;
}

/** Borra la caché de maestros. Ejecutar a mano tras editar Clientes/Productos/Combos/etc. */
function limpiarCache() {
  const claves = [];
  Object.keys(COLUMNAS_MAESTRAS).concat([HOJAS.COMBOS, HOJAS.ESCALAS, HOJAS.EXHIBIDORES, HOJAS.BONIFICACIONES]).forEach(function (h) {
    claves.push('M_' + h + '_n');
  });
  CacheService.getScriptCache().removeAll(claves);
  console.log('Caché de datos maestros borrada.');
}

/** Catálogo de productos para la tablet (combos resueltos y escalas de precio; los inválidos quedan fuera). */
function listarProductos_(fresco) {
  return armarCatalogo_(leerMaestro_(HOJAS.PRODUCTOS, fresco), leerCombosDetalle_(fresco), leerEscalas_(fresco),
    leerExhibidores_(fresco), leerBonificaciones_(fresco)).productos;
}

/**
 * Filas de Escalas_Precio (misma caché que los maestros).
 * Hoja inexistente o con encabezados mal → [] (no hay escalas; el diagnóstico lo informa).
 */
function leerEscalas_(fresco) {
  const clave = 'M_' + HOJAS.ESCALAS;
  if (!fresco) {
    const enCache = cacheLeer_(clave);
    if (enCache) return enCache;
  }
  let filas = [];
  if (SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJAS.ESCALAS)) {
    try {
      filas = leerTabla_(HOJAS.ESCALAS, COLUMNAS_ESCALAS, COLUMNAS_NUMERICAS[HOJAS.ESCALAS]).filas;
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      console.error('Escalas_Precio ignorada: ' + err.message);
    }
  }
  cacheGuardar_(clave, filas);
  return filas;
}

/**
 * Filas de Exhibidores (misma caché que los maestros).
 * Hoja inexistente o con encabezados mal → [] (no hay exhibidores; el diagnóstico lo informa).
 */
function leerExhibidores_(fresco) {
  const clave = 'M_' + HOJAS.EXHIBIDORES;
  if (!fresco) {
    const enCache = cacheLeer_(clave);
    if (enCache) return enCache;
  }
  let filas = [];
  if (SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJAS.EXHIBIDORES)) {
    try {
      filas = leerTabla_(HOJAS.EXHIBIDORES, COLUMNAS_EXHIBIDORES, COLUMNAS_NUMERICAS[HOJAS.EXHIBIDORES]).filas;
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      console.error('Exhibidores ignorada: ' + err.message);
    }
  }
  cacheGuardar_(clave, filas);
  return filas;
}

/**
 * Valida las filas de Escalas_Precio y las asigna a los productos sueltos como
 * p.escalas = [{ min, precio }] (orden ascendente por min). Filas inválidas se ignoran.
 * Devuelve { errores, avisos, conEscala }.
 */
function aplicarEscalas_(productos, filasEscalas, esCombo) {
  const res = { errores: [], avisos: [], conEscala: 0 };
  const porSku = {};
  productos.forEach(function (p) { porSku[p.sku.toUpperCase()] = p; });
  const tramos = {};
  (filasEscalas || []).forEach(function (f, i) {
    const fila = i + 2;
    const sku = texto_(f.SKU);
    if (!sku && texto_(f.Cantidad_Minima) === '' && texto_(f.Precio_Unitario) === '') return; // fila vacía
    const k = sku.toUpperCase();
    const min = numeroCelda_(f.Cantidad_Minima);
    const precio = numeroCelda_(f.Precio_Unitario);
    const pre = 'Escalas_Precio, fila ' + fila + ': ';
    if (!sku) return res.errores.push(pre + 'falta el SKU.');
    if (esCombo[k]) return res.errores.push(pre + '"' + sku + '" es un combo (las escalas son solo para productos sueltos).');
    if (!porSku[k]) return res.errores.push(pre + 'el producto "' + sku + '" no existe en Productos.');
    if (!Number.isInteger(min) || min < 1) return res.errores.push(pre + 'Cantidad_Minima inválida (entero ≥ 1; 1 = precio especial desde la primera unidad).');
    if (!(precio > 0)) return res.errores.push(pre + 'Precio_Unitario inválido (número en Gs mayor a 0).');
    const t = tramos[k] || (tramos[k] = []);
    if (t.some(function (x) { return x.min === min; })) return res.errores.push(pre + 'tramo repetido para "' + sku + '" desde ' + min + ' u.');
    t.push({ min: min, precio: Math.round(precio) });
  });
  Object.keys(tramos).forEach(function (k) {
    const p = porSku[k];
    const t = tramos[k].sort(function (a, b) { return a.min - b.min; });
    let anterior = p.precio;
    t.forEach(function (x) {
      if (x.precio >= anterior) {
        res.avisos.push('Escala de ' + p.sku + ' (' + p.descripcion + '): desde ' + x.min + ' u el precio ' + formatoGs_(x.precio) +
          ' no es menor que el tramo anterior (' + formatoGs_(anterior) + ').');
      }
      anterior = x.precio;
    });
    p.escalas = t;
    res.conEscala++;
  });
  return res;
}

/** Precio unitario de un producto suelto según la cantidad pedida (tramo más alto alcanzado). */
function precioPorCantidad_(producto, cantidad) {
  if (producto.exhibidor) return 0; // exhibidor: siempre sin cargo
  let precio = producto.precio;
  (producto.escalas || []).forEach(function (t) { if (cantidad >= t.min) precio = t.precio; });
  return precio;
}

// ===========================================================================
// COMBOS (paquetes cerrados que se facturan por sus componentes)
// ===========================================================================

/** Producto suelto en formato API. */
function productoPublico_(p) {
  const producto = {
    sku: texto_(p.SKU),
    codBarra: texto_(p.Cod_Barra),
    marca: texto_(p.Marca),
    descripcion: texto_(p.Descripcion),
    precio: aNumero_(p.Lista_Precio),
    esCombo: false,
    imagen: nombreImagen_(p.Imagen)
  };
  const vendedores = listaVendedores_(p.Vendedores_Habilitados);
  if (vendedores.length) producto.vendedores = vendedores; // uso interno: no se envía a la tablet
  if (esSi_(p.Solo_Bonificacion)) producto.soloBonificacion = true;
  // Columna opcional Destacado: "SI" (o X, 1, VERDADERO) = la tablet lo muestra primero, con etiqueta DESTACADO.
  if (esSi_(p.Destacado)) producto.destacado = true;
  return producto;
}

/**
 * Columna opcional Solo_Bonificacion de Productos: "SI" (o X, 1, VERDADERO) = el producto no se
 * muestra en la tablet ni se vende suelto; solo se entrega como bonificado de una promo.
 */
function esSi_(v) {
  return /^(si|sí|s|x|1|true|verdadero)$/i.test(texto_(v));
}

/**
 * Columna opcional Vendedores_Habilitados de Productos: Id_Vendedor separados por coma
 * (ej. "414, 1031"). Vacía = el producto lo ven todos los vendedores.
 */
function listaVendedores_(v) {
  return texto_(v).split(/[,;\s]+/).map(normalizarId_).filter(Boolean);
}

/** ¿El vendedor puede ver/vender este producto? (sin restricción → todos). */
function visiblePara_(producto, idVendedor) {
  return !producto.vendedores || producto.vendedores.indexOf(texto_(idVendedor)) !== -1;
}

/** Producto tal como lo recibe la tablet (sin la lista interna de vendedores). */
function productoParaTablet_(p) {
  if (!p.vendedores) return p;
  const copia = {};
  Object.keys(p).forEach(function (k) { if (k !== 'vendedores') copia[k] = p[k]; });
  return copia;
}

/**
 * Columna opcional Imagen de Productos: nombre del archivo dentro de la carpeta img/ de la app
 * (ej. "900-000-047.jpg"). Se quitan rutas y caracteres peligrosos; vacío = sin imagen.
 */
function nombreImagen_(v) {
  const s = texto_(v).split(/[\\/]/).pop();
  return /^[\w.\- ()]+\.(jpe?g|png|webp)$/i.test(s) ? s : '';
}

/**
 * Arma el catálogo resolviendo los combos de Combos_Detalle.
 * Devuelve { productos, errores, avisos, combosValidos }:
 *  - errores: combos inválidos (quedan FUERA del catálogo).
 *  - avisos: problemas que no bloquean la venta (ej. Lista_Precio ≠ suma).
 */
function armarCatalogo_(filasProductos, filasDetalle, filasEscalas, filasExhibidores, filasBonificaciones) {
  const base = filasProductos.filter(function (p) { return texto_(p.SKU); }).map(productoPublico_);
  const indice = {};
  const listaPrecio = {};
  base.forEach(function (p) {
    const k = p.sku.toUpperCase();
    if (!indice[k]) { indice[k] = p; listaPrecio[k] = p.precio; }
  });
  const grupos = agruparDetalleCombos_(filasDetalle);
  const res = { productos: [], errores: [], avisos: [], combosValidos: 0 };
  const ctxCombos = { memo: {}, pila: [] }; // kits resueltos una sola vez aunque estén en varios packs

  Object.keys(grupos).forEach(function (k) {
    if (!k) res.errores.push('Combos_Detalle: hay filas sin SKU_Combo (filas ' + grupos[k].filas.map(function (f) { return f.fila; }).join(', ') + ').');
    else if (!indice[k]) res.errores.push('El combo "' + grupos[k].sku + '" de Combos_Detalle no existe en Productos.');
  });

  base.forEach(function (p) {
    const k = p.sku.toUpperCase();
    if (indice[k] !== p) return; // SKU duplicado: gana el primero (igual que al validar pedidos)
    if (!grupos[k]) return res.productos.push(p);
    const combo = ctxCombos.memo[k] || (ctxCombos.memo[k] = resolverCombo_(p, grupos[k].filas, indice, grupos, ctxCombos));
    combo.avisos.forEach(function (e) { res.avisos.push(e); });
    if (combo.errores.length) {
      combo.errores.forEach(function (e) { res.errores.push(e); });
      return; // combo inválido: no se ofrece
    }
    res.combosValidos++;
    if (Math.round(listaPrecio[k]) !== Math.round(combo.producto.precio)) {
      res.avisos.push('El combo ' + p.sku + ' (' + p.descripcion + ') tiene Lista_Precio ' + formatoGs_(listaPrecio[k]) +
        ' pero la suma de sus componentes es ' + formatoGs_(combo.producto.precio) + ' (la app usa la suma).');
    }
    res.productos.push(combo.producto);
  });
  // Escalas de precio por cantidad (solo productos sueltos)
  const esCombo = {};
  Object.keys(grupos).forEach(function (k) { if (k) esCombo[k] = true; });
  const esc = aplicarEscalas_(res.productos.filter(function (p) { return !p.esCombo; }), filasEscalas, esCombo);
  res.erroresEscalas = esc.errores;
  res.avisosEscalas = esc.avisos;
  res.conEscala = esc.conEscala;
  // Exhibidores sin cargo por compra mínima
  const exh = aplicarExhibidores_(res.productos, filasExhibidores);
  res.erroresExhibidores = exh.errores;
  res.avisosExhibidores = exh.avisos;
  res.conExhibidor = exh.validos;
  // Bonificaciones (cada N de un producto, M de otro sin cargo)
  const bon = aplicarBonificacionesCatalogo_(res.productos, filasBonificaciones);
  res.erroresBonificaciones = bon.errores;
  res.conBonificacion = bon.validos;
  return res;
}

// ===========================================================================
// EXHIBIDORES (sin cargo, se habilitan con una compra mínima de ciertos SKU)
// ===========================================================================

/**
 * Valida las filas de Exhibidores y marca cada exhibidor válido como
 * p.exhibidor = { skus: [...], minCantidad, minMonto }. Filas inválidas se ignoran
 * (el exhibidor queda como producto común… salvo que no se ofrece: ver abajo).
 * Devuelve { errores, avisos, validos }.
 */
function aplicarExhibidores_(productos, filas) {
  const res = { errores: [], avisos: [], validos: 0 };
  const porSku = {};
  productos.forEach(function (p) { porSku[p.sku.toUpperCase()] = p; });
  const enCombos = {};
  productos.forEach(function (p) {
    (p.componentes || []).forEach(function (c) { enCombos[c.sku.toUpperCase()] = p.sku; });
  });
  // Un exhibidor puede ocupar VARIAS filas (una por SKU requerido, como Combos_Detalle)
  // o una sola fila con los SKU separados por coma. Se agrupan por SKU_Exhibidor.
  const grupos = {};
  const orden = [];
  (filas || []).forEach(function (f, i) {
    const fila = i + 2;
    const sku = texto_(f.SKU_Exhibidor);
    const lista = texto_(f.SKUs_Requeridos);
    if (!sku && !lista && texto_(f.Cantidad_Minima) === '' && texto_(f.Monto_Minimo) === '') return; // fila vacía
    if (!sku) return res.errores.push('Exhibidores, fila ' + fila + ': falta el SKU_Exhibidor.');
    const k = sku.toUpperCase();
    if (!grupos[k]) { grupos[k] = { sku: sku, filas: [] }; orden.push(k); }
    grupos[k].filas.push({ fila: fila, f: f });
  });
  orden.forEach(function (k) {
    const g = grupos[k];
    const pre = 'Exhibidores, ' + (g.filas.length === 1 ? 'fila ' : 'filas ') + g.filas.map(function (x) { return x.fila; }).join(', ') + ' ("' + g.sku + '"): ';
    const p = porSku[k];
    if (!p) return res.errores.push(pre + 'el exhibidor no existe en Productos (o es un combo con errores).');
    if (p.esCombo) return res.errores.push(pre + 'es un combo; el exhibidor tiene que ser un producto suelto.');
    if (enCombos[k]) return res.errores.push(pre + 'está dentro del combo ' + enCombos[k] + '; un exhibidor no puede ser parte de un combo.');
    const skus = [];
    const malos = [];
    const cants = [];
    const montos = [];
    const marcas = [];
    const listados = [];
    const stocks = [];
    let numerosMal = '';
    g.filas.forEach(function (x) {
      // Columna opcional Marca: todos los productos sueltos de esa(s) marca(s) cuentan para el mínimo.
      texto_(x.f.Marca).split(/[,;]+/).map(texto_).filter(Boolean).forEach(function (m) {
        const mk = m.toUpperCase();
        const deMarca = productos.filter(function (q) {
          return !q.esCombo && !q.soloBonificacion && texto_(q.marca).toUpperCase() === mk && !grupos[q.sku.toUpperCase()];
        });
        if (!deMarca.length) return malos.push('no hay productos de la marca "' + m + '" (fila ' + x.fila + ')');
        if (marcas.indexOf(texto_(deMarca[0].marca)) === -1) marcas.push(texto_(deMarca[0].marca));
        deMarca.forEach(function (q) { if (skus.indexOf(q.sku) === -1) skus.push(q.sku); });
      });
      texto_(x.f.SKUs_Requeridos).split(/[,;\n]+/).map(texto_).filter(Boolean).forEach(function (s) {
        const r = porSku[s.toUpperCase()];
        if (!r) malos.push('"' + s + '" no existe (fila ' + x.fila + ')');
        else if (r.esCombo) malos.push('"' + s + '" es un combo, poné los productos que lo forman (fila ' + x.fila + ')');
        else if (s.toUpperCase() === k) malos.push('"' + s + '" es el mismo exhibidor (fila ' + x.fila + ')');
        else {
          if (skus.indexOf(r.sku) === -1) skus.push(r.sku);
          if (listados.indexOf(r.sku) === -1) listados.push(r.sku);
        }
      });
      if (texto_(x.f.Cantidad_Minima) !== '') {
        const c = numeroCelda_(x.f.Cantidad_Minima);
        if (!(Number.isInteger(c) && c >= 0)) numerosMal = 'Cantidad_Minima inválida en la fila ' + x.fila + ' (entero en unidades, o vacío).';
        else if (cants.indexOf(c) === -1) cants.push(c);
      }
      if (texto_(x.f.Stock) !== '') {
        const st = numeroCelda_(x.f.Stock);
        if (!(Number.isInteger(st) && st >= 0)) numerosMal = 'Stock inválido en la fila ' + x.fila + ' (entero en unidades, o vacío = sin límite).';
        else if (stocks.indexOf(st) === -1) stocks.push(st);
      }
      if (texto_(x.f.Monto_Minimo) !== '') {
        const m = numeroCelda_(x.f.Monto_Minimo);
        if (!(m >= 0)) numerosMal = 'Monto_Minimo inválido en la fila ' + x.fila + ' (número en Gs, o vacío).';
        else if (montos.indexOf(Math.round(m)) === -1) montos.push(Math.round(m));
      }
    });
    if (numerosMal) return res.errores.push(pre + numerosMal);
    if (cants.length > 1) return res.errores.push(pre + 'tiene Cantidad_Minima distinta entre sus filas (' + cants.join(' / ') + '); poné el mismo valor en todas.');
    if (stocks.length > 1) return res.errores.push(pre + 'tiene Stock distinto entre sus filas (' + stocks.join(' / ') + '); poné el mismo valor en todas.');
    if (montos.length > 1) return res.errores.push(pre + 'tiene Monto_Minimo distinto entre sus filas (' + montos.map(formatoGs_).join(' / ') + '); poné el mismo valor en todas.');
    // SKU con problemas: se informan y se ignoran; el exhibidor sigue con los SKU válidos.
    if (malos.length) res.errores.push(pre + 'SKUs_Requeridos ignorados: ' + malos.join('; ') + '.');
    if (!skus.length) return res.errores.push(pre + 'no tiene SKUs_Requeridos ni Marca válidos.');
    const minCant = cants[0] || 0;
    const minMonto = montos[0] || 0;
    if (!minCant && !minMonto) return res.errores.push(pre + 'completá Cantidad_Minima o Monto_Minimo (al menos uno).');
    if (p.escalas) {
      res.avisos.push(pre + 'tiene escalas de precio; se ignoran (va sin cargo).');
      delete p.escalas;
    }
    // Grupo: exhibidores alternativos (el cliente recibe uno solo, el de nivel más alto que alcanza).
    // Columna opcional Grupo; si está vacía, son alternativos los que tienen la MISMA lista de SKU.
    const grupo = g.filas.map(function (x) { return texto_(x.f.Grupo); }).filter(Boolean)[0];
    p.exhibidor = {
      skus: skus, minCantidad: minCant, minMonto: minMonto,
      grupo: grupo ? 'G:' + grupo.toUpperCase() : 'L:' + skus.map(function (x) { return x.toUpperCase(); }).sort().join('|')
    };
    if (marcas.length) { p.exhibidor.marcas = marcas; p.exhibidor.listados = listados; }
    if (stocks.length) p.exhibidor.stock = stocks[0]; // sin columna/valor = sin límite
    res.validos++;
  });
  return res;
}

/** Filas de Bonificaciones (misma caché que los maestros). Hoja inexistente o mal armada → []. */
function leerBonificaciones_(fresco) {
  const clave = 'M_' + HOJAS.BONIFICACIONES;
  if (!fresco) {
    const enCache = cacheLeer_(clave);
    if (enCache) return enCache;
  }
  let filas = [];
  if (SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJAS.BONIFICACIONES)) {
    try {
      filas = leerTabla_(HOJAS.BONIFICACIONES, COLUMNAS_BONIFICACIONES, COLUMNAS_NUMERICAS[HOJAS.BONIFICACIONES]).filas;
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      console.error('Bonificaciones ignorada: ' + err.message);
    }
  }
  cacheGuardar_(clave, filas);
  return filas;
}

/**
 * Valida Bonificaciones y marca el producto comprado con
 * p.bonificacion = { cada, sku, cantidad, descripcion, precio, nombre }. Devuelve { errores, validos }.
 */
function aplicarBonificacionesCatalogo_(productos, filas) {
  const res = { errores: [], validos: 0 };
  const porSku = {};
  productos.forEach(function (p) { porSku[p.sku.toUpperCase()] = p; });
  (filas || []).forEach(function (f, i) {
    const pre = 'Bonificaciones, fila ' + (i + 2) + ': ';
    const skuA = texto_(f.SKU_Compra);
    const skuB = texto_(f.SKU_Bonificado);
    if (!skuA && !skuB && texto_(f.Cantidad_Compra) === '' && texto_(f.Cantidad_Bonificada) === '') return; // fila vacía
    const a = porSku[skuA.toUpperCase()];
    const b = porSku[skuB.toUpperCase()];
    const cada = numeroCelda_(f.Cantidad_Compra);
    const cant = numeroCelda_(f.Cantidad_Bonificada);
    if (!skuA || !a) return res.errores.push(pre + 'el SKU_Compra "' + skuA + '" no existe en Productos.');
    if (!skuB || !b) return res.errores.push(pre + 'el SKU_Bonificado "' + skuB + '" no existe en Productos.');
    if (a.esCombo || b.esCombo) return res.errores.push(pre + 'los productos de una bonificación no pueden ser combos.');
    if (a.exhibidor || b.exhibidor) return res.errores.push(pre + 'los productos de una bonificación no pueden ser exhibidores.');
    if (a === b) return res.errores.push(pre + 'el producto bonificado tiene que ser otro producto (no el mismo SKU_Compra).');
    if (a.soloBonificacion) return res.errores.push(pre + 'el SKU_Compra "' + a.sku + '" está marcado Solo_Bonificacion (no se vende): no puede ganar una bonificación.');
    if (a.bonificacion) return res.errores.push(pre + 'el producto "' + a.sku + '" ya tiene otra bonificación (una por producto).');
    if (!(Number.isInteger(cada) && cada >= 1)) return res.errores.push(pre + 'Cantidad_Compra inválida (entero ≥ 1).');
    if (!(Number.isInteger(cant) && cant >= 1)) return res.errores.push(pre + 'Cantidad_Bonificada inválida (entero ≥ 1).');
    if (!(b.precio > 0)) return res.errores.push(pre + 'el producto bonificado "' + b.sku + '" no tiene Lista_Precio (hace falta un precio para el ERP).');
    if (!(cada * a.precio > cant * b.precio)) {
      return res.errores.push(pre + 'lo comprado (' + cada + ' × ' + formatoGs_(a.precio) + ') tiene que valer más que lo bonificado (' + cant + ' × ' + formatoGs_(b.precio) + ').');
    }
    a.bonificacion = {
      cada: cada, sku: b.sku, cantidad: cant, descripcion: b.descripcion, precio: b.precio,
      nombre: texto_(f.Nombre_Promo) || ('PROMO ' + a.sku + ' ' + cada + '+' + cant + ' ' + b.sku)
    };
    res.validos++;
  });
  return res;
}

/**
 * Aplica las bonificaciones a un pedido ya consolidado: por cada `cada` unidades sueltas del SKU
 * comprado se agregan `cantidad` del bonificado. Las unidades en promo y el bonificado se graban
 * como combo (Combo = nombre de la promo, Cant_Combo = veces). El bonificado va a su Lista_Precio y
 * el comprado baja para que el total sea exacto (sin precios 0 ni decimales); el resto queda suelto.
 */
function aplicarBonificaciones_(lineas, catalogo) {
  const salida = [];
  lineas.forEach(function (l) {
    const p = catalogo[l.sku.toUpperCase()];
    const b = p && p.bonificacion;
    if (l.combo || !b) return salida.push(l);
    const veces = Math.floor(l.cantidad / b.cada);
    if (!veces) return salida.push(l);
    const n = veces * b.cada;              // unidades compradas que entran en la promo
    const qB = veces * b.cantidad;         // unidades bonificadas
    const total = n * l.precio;            // lo que paga el cliente por esas unidades
    const pB0 = Math.max(1, Math.min(b.precio, Math.floor((total - n) / qB))); // A nunca por debajo de 1
    let pA = Math.floor((total - qB * pB0) / n);
    let resto = total - n * pA - qB * pB0; // 0 ≤ resto < n
    let pB = pB0;
    if (resto && resto % qB === 0) { pB += resto / qB; resto = 0; }
    const comun = { combo: b.nombre, cantCombo: veces };
    if (l.cantidad > n) salida.push({ sku: l.sku, descripcion: l.descripcion, precio: l.precio, cantidad: l.cantidad - n, combo: '', cantCombo: '' });
    if (resto) {
      // El resto no se puede poner en el bonificado: se reparte 1 Gs más en `resto` unidades compradas.
      salida.push(Object.assign({ sku: l.sku, descripcion: l.descripcion, precio: pA, cantidad: n - resto }, comun));
      salida.push(Object.assign({ sku: l.sku, descripcion: l.descripcion, precio: pA + 1, cantidad: resto }, comun));
    } else {
      salida.push(Object.assign({ sku: l.sku, descripcion: l.descripcion, precio: pA, cantidad: n }, comun));
    }
    salida.push(Object.assign({ sku: b.sku, descripcion: b.descripcion, precio: pB, cantidad: qB }, comun));
  });
  return salida;
}

/**
 * Exhibidores ya entregados: pedidos distintos (no anulados) que tienen el SKU en la columna
 * Exhibidor de Pedidos ("SKU - Descripción", varios separados por " | "). Devuelve { SKU: cantidad }.
 */
function contarExhibidoresEntregados_(hoja, mapa) {
  hoja = hoja || obtenerHoja_(HOJAS.PEDIDOS);
  mapa = mapa || mapaEncabezados_(hoja);
  const usados = {};
  const n = hoja.getLastRow() - 1;
  if (n <= 0 || mapa.idx[COLUMNA_PEDIDOS_EXHIBIDOR] === undefined) return usados;
  const nros = leerColumnaTexto_(hoja, mapa.idx.Nro_Pedido, n);
  const estados = leerColumnaTexto_(hoja, mapa.idx.Estado, n);
  const exh = leerColumnaTexto_(hoja, mapa.idx[COLUMNA_PEDIDOS_EXHIBIDOR], n);
  const visto = {};
  for (let i = 0; i < n; i++) {
    if (!exh[i] || estados[i] === ESTADOS.ANULADO) continue;
    exh[i].replace(/^'/, '').split(' | ').forEach(function (parte) {
      const sku = texto_(parte.split(' - ')[0]).toUpperCase();
      const clave = nros[i].toUpperCase() + '|' + sku;
      if (!sku || visto[clave]) return;
      visto[clave] = true;
      usados[sku] = (usados[sku] || 0) + 1;
    });
  }
  return usados;
}

/** Disponibles por exhibidor con stock: { SKU: stock − entregados (mínimo 0) }. */
function disponiblesExhibidores_(catalogo, hoja, mapa) {
  const conStock = Object.keys(catalogo).filter(function (k) { return catalogo[k].exhibidor && catalogo[k].exhibidor.stock !== undefined; });
  const disp = {};
  if (!conStock.length) return disp;
  const usados = contarExhibidoresEntregados_(hoja, mapa);
  conStock.forEach(function (k) { disp[k] = Math.max(0, catalogo[k].exhibidor.stock - (usados[k] || 0)); });
  return disp;
}

/** Copia del producto con exhibidor.disponibles actualizado (para la tablet). */
function conDisponibles_(p, disp) {
  if (!p.exhibidor || p.exhibidor.stock === undefined) return p;
  const copia = Object.assign({}, p);
  copia.exhibidor = Object.assign({}, p.exhibidor, { disponibles: disp[p.sku.toUpperCase()] || 0 });
  return copia;
}

/** Orden de nivel entre exhibidores alternativos: mayor Monto_Minimo, luego mayor Cantidad_Minima. */
function nivelExhibidor_(a, b) {
  return (b.exhibidor.minMonto - a.exhibidor.minMonto) || (b.exhibidor.minCantidad - a.exhibidor.minCantidad);
}

/**
 * Avance de un pedido hacia el mínimo de un exhibidor: suma unidades y monto (precio final)
 * de las líneas cuyos SKU están en la lista (sueltas o dentro de combos).
 */
function avanceExhibidor_(exhibidor, lineas) {
  const lista = {};
  exhibidor.skus.forEach(function (s) { lista[s.toUpperCase()] = true; });
  let unidades = 0;
  let monto = 0;
  lineas.forEach(function (l) {
    if (!lista[l.sku.toUpperCase()]) return;
    unidades += l.cantidad;
    monto += l.cantidad * l.precio;
  });
  const cumple = (!exhibidor.minCantidad || unidades >= exhibidor.minCantidad) && (!exhibidor.minMonto || monto >= exhibidor.minMonto);
  return { unidades: unidades, monto: monto, cumple: cumple };
}

/**
 * Exhibidores dentro de un pedido ya consolidado: van sin cargo y como máximo 1.
 * Si el pedido no cumple el mínimo, el exhibidor se QUITA (el resto del pedido se graba)
 * y se devuelve un aviso para la tablet. Devuelve { lineas, avisos }.
 */
function aplicarReglaExhibidores_(lineas, catalogo, disponibles) {
  const avisos = [];
  const comunes = lineas.filter(function (l) { const p = catalogo[l.sku.toUpperCase()]; return l.combo || !p.exhibidor; });
  // Un solo exhibidor por grupo de alternativos: se procesan de mayor a menor nivel.
  const exhLineas = lineas.filter(function (l) { return !l.combo && catalogo[l.sku.toUpperCase()].exhibidor; })
    .sort(function (a, b) { return nivelExhibidor_(catalogo[a.sku.toUpperCase()], catalogo[b.sku.toUpperCase()]); });
  const aceptado = {};   // sku → true
  const grupoUsado = {}; // grupo → descripción del exhibidor aceptado
  exhLineas.forEach(function (l) {
    const p = catalogo[l.sku.toUpperCase()];
    if (!avanceExhibidor_(p.exhibidor, comunes).cumple) {
      avisos.push('No se incluyó el exhibidor "' + p.descripcion + '": el pedido no llega a la compra mínima.');
    } else if (grupoUsado[p.exhibidor.grupo]) {
      avisos.push('No se incluyó el exhibidor "' + p.descripcion + '": es alternativo de "' + grupoUsado[p.exhibidor.grupo] + '" (solo uno por pedido).');
    } else if (p.exhibidor.stock !== undefined && disponibles && !(disponibles[l.sku.toUpperCase()] > 0)) {
      // Sin stock: el pedido se graba sin el exhibidor (y sin reemplazarlo por un alternativo).
      avisos.push('No se incluyó el exhibidor "' + p.descripcion + '": se agotó el stock (el pedido se grabó sin exhibidor).');
      grupoUsado[p.exhibidor.grupo] = p.descripcion;
    } else {
      aceptado[l.sku.toUpperCase()] = true;
      grupoUsado[p.exhibidor.grupo] = p.descripcion;
      if (p.exhibidor.stock !== undefined && disponibles) disponibles[l.sku.toUpperCase()]--;
    }
  });
  const salida = [];
  lineas.forEach(function (l) {
    const p = catalogo[l.sku.toUpperCase()];
    if (l.combo || !p.exhibidor) return salida.push(l);
    if (!aceptado[l.sku.toUpperCase()]) return;
    if (l.cantidad > 1) avisos.push('Exhibidor "' + p.descripcion + '": se registró 1 unidad (máximo 1 por pedido).');
    l.cantidad = 1;
    l.precio = 0;
    salida.push(l);
  });
  return { lineas: salida, avisos: avisos };
}

/** Agrupa Combos_Detalle por SKU_Combo (mayúsculas), respetando el orden de la hoja. */
function agruparDetalleCombos_(filasDetalle) {
  const grupos = {};
  (filasDetalle || []).forEach(function (f, i) {
    const skuCombo = texto_(f.SKU_Combo);
    if (!skuCombo && !texto_(f.SKU)) return; // fila vacía
    const k = skuCombo.toUpperCase();
    const g = grupos[k] || (grupos[k] = { sku: skuCombo, filas: [] });
    g.filas.push({ fila: i + 2, sku: texto_(f.SKU), cantidad: f.Cantidad, precio: f.Precio_Unitario });
  });
  return grupos;
}

/** Profundidad máxima de combos dentro de combos (pack → kit → producto = 2). */
const MAX_NIVELES_COMBO = 3;

/**
 * Valida los componentes de un combo y devuelve { producto, errores, avisos }.
 * precio del combo = Σ(Cantidad × Precio_Unitario).
 *
 * Un componente puede ser OTRO combo (kit dentro de un pack). En ese caso su fila indica cuánto
 * vale UN kit dentro del pack (Precio_Unitario; vacío = el precio propio del kit) y ese valor se
 * reparte entre los productos del kit en proporción a sus precios, redondeando a Gs enteros y
 * ajustando la diferencia de redondeo en un producto, para que el total dé exacto.
 * El combo queda "aplanado": componentes = productos reales (lo que factura el ERP) y
 * estructura = lo que se cargó (kits y productos) para mostrar en la tablet.
 */
function resolverCombo_(p, filas, indice, grupos, ctx) {
  ctx = ctx || { memo: {}, pila: [] };
  const errores = [];
  const avisos = [];
  const componentes = [];
  const estructura = [];
  let tieneKits = false;
  const vistos = {};
  const pre = 'Combo ' + p.sku + ', fila ';
  ctx.pila.push(p.sku.toUpperCase());
  filas.forEach(function (f) {
    const k = f.sku.toUpperCase();
    const comp = indice[k];
    const cantidad = numeroCelda_(f.cantidad);
    const precioVacio = texto_(f.precio) === '';
    const precio = numeroCelda_(f.precio);
    if (!f.sku) errores.push(pre + f.fila + ': falta el SKU del componente.');
    else if (!comp) errores.push(pre + f.fila + ': el componente "' + f.sku + '" no existe en Productos.');
    else if (vistos[k]) errores.push(pre + f.fila + ': el componente "' + f.sku + '" está repetido.');
    else if (!Number.isInteger(cantidad) || cantidad < 1) errores.push(pre + f.fila + ': Cantidad inválida (entero ≥ 1).');
    else if (grupos[k]) {
      // Kit (combo) dentro del combo
      if (ctx.pila.indexOf(k) !== -1) errores.push(pre + f.fila + ': "' + f.sku + '" se contiene a sí mismo (ciclo de combos).');
      else if (ctx.pila.length >= MAX_NIVELES_COMBO) errores.push(pre + f.fila + ': demasiados niveles de combos dentro de combos (máximo ' + MAX_NIVELES_COMBO + ').');
      else if (!precioVacio && !(precio >= 0)) errores.push(pre + f.fila + ': Precio_Unitario inválido (número en Gs, o vacío para usar el precio del kit).');
      else {
        const sub = ctx.memo[k] || (ctx.memo[k] = resolverCombo_(comp, grupos[k].filas, indice, grupos, ctx));
        if (sub.errores.length) errores.push(pre + f.fila + ': el kit "' + f.sku + '" tiene errores (revisalo en Combos_Detalle).');
        else {
          const objetivo = precioVacio ? sub.producto.precio : Math.round(precio);
          const rep = repartirPrecioKit_(sub.producto.componentes, objetivo);
          if (rep.error) errores.push(pre + f.fila + ': ' + rep.error.replace('{kit}', f.sku));
          else {
            if (rep.aviso) avisos.push(pre + f.fila + ': ' + rep.aviso.replace('{kit}', f.sku));
            rep.items.forEach(function (it) {
              componentes.push({ sku: it.sku, descripcion: it.descripcion, cantidad: it.cantidad * cantidad, precio: it.precio });
            });
            estructura.push({ sku: comp.sku, descripcion: comp.descripcion, cantidad: cantidad, precio: rep.total, esCombo: true });
            tieneKits = true;
          }
        }
      }
    }
    else if (!(precio >= 0)) errores.push(pre + f.fila + ': Precio_Unitario inválido (número en Gs).');
    // Gs no tiene decimales: un precio calculado con fórmula (ej. =Lista*0,9) se redondea por unidad,
    // así el precio de la app, Precio_Unitario y Total_Linea coinciden con lo que factura el ERP.
    else {
      componentes.push({ sku: comp.sku, descripcion: comp.descripcion, cantidad: cantidad, precio: Math.round(precio) });
      estructura.push({ sku: comp.sku, descripcion: comp.descripcion, cantidad: cantidad, precio: Math.round(precio), esCombo: false });
    }
    vistos[k] = true;
  });
  ctx.pila.pop();
  const finales = errores.length ? [] : unirComponentes_(componentes, p.sku, errores);
  const total = finales.reduce(function (a, c) { return a + c.cantidad * c.precio; }, 0);
  const producto = {
    sku: p.sku, codBarra: p.codBarra, marca: p.marca, descripcion: p.descripcion,
    precio: total, esCombo: true, componentes: finales, imagen: p.imagen || ''
  };
  if (p.destacado) producto.destacado = true;
  if (tieneKits) producto.estructura = estructura;
  if (p.vendedores) producto.vendedores = p.vendedores;
  return { producto: producto, errores: errores, avisos: avisos };
}

/**
 * Reparte `objetivo` Gs (precio de UN kit dentro del pack) entre los productos del kit en
 * proporción a sus precios. Redondea cada precio unitario a Gs y ajusta la diferencia en el
 * producto de mayor importe cuya cantidad la divida exacto. Devuelve { items, total, aviso?, error? }.
 */
function repartirPrecioKit_(comps, objetivo) {
  const base = comps.reduce(function (a, c) { return a + c.cantidad * c.precio; }, 0);
  if (base === objetivo) return { items: comps.map(function (c) { return Object.assign({}, c); }), total: base };
  if (base <= 0) return { error: 'el kit "{kit}" vale Gs 0 y no se le puede asignar ' + formatoGs_(objetivo) + '.' };
  const items = comps.map(function (c) {
    return { sku: c.sku, descripcion: c.descripcion, cantidad: c.cantidad, precio: Math.round(c.precio * objetivo / base) };
  });
  const suma = function () { return items.reduce(function (a, c) { return a + c.cantidad * c.precio; }, 0); };
  const dif = objetivo - suma();
  if (dif !== 0) {
    const candidatos = items
      .filter(function (c) { return dif % c.cantidad === 0 && c.precio + dif / c.cantidad >= 0; })
      .sort(function (a, b) { return b.cantidad * b.precio - a.cantidad * a.precio; });
    if (candidatos.length) candidatos[0].precio += dif / candidatos[0].cantidad;
  }
  const total = suma();
  const r = { items: items, total: total };
  if (total !== objetivo) {
    r.aviso = 'el kit "{kit}" no se pudo repartir exacto en Gs enteros: quedó en ' + formatoGs_(total) +
      ' en vez de ' + formatoGs_(objetivo) + '.';
  }
  return r;
}

/**
 * Une productos repetidos en el combo aplanado (el mismo SKU en dos kits).
 * Mismo precio → suma cantidades. Distinto precio → un solo precio unitario si el total
 * se divide exacto; si no, error (el ERP necesita un precio por SKU).
 */
function unirComponentes_(componentes, skuCombo, errores) {
  const porSku = {};
  const orden = [];
  componentes.forEach(function (c) {
    const k = c.sku.toUpperCase();
    const acc = porSku[k];
    if (!acc) { porSku[k] = Object.assign({}, c, { _total: c.cantidad * c.precio }); orden.push(k); return; }
    acc.cantidad += c.cantidad;
    acc._total += c.cantidad * c.precio;
  });
  return orden.map(function (k) {
    const c = porSku[k];
    if (c._total % c.cantidad !== 0) {
      errores.push('Combo ' + skuCombo + ': el producto "' + c.sku + '" aparece en varios kits con precios que no dan un precio unitario entero.');
    }
    return { sku: c.sku, descripcion: c.descripcion, cantidad: c.cantidad, precio: Math.round(c._total / c.cantidad) };
  });
}

/**
 * Número de una celda leída con getValues: number tal cual; texto con dígitos
 * ("12.500", "Gs 12.500") se convierte; vacío o sin dígitos → NaN.
 */
function numeroCelda_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : NaN;
  const s = texto_(v).replace(/^gs\.?\s*/i, '');
  return /^-?[\d.,]+$/.test(s) && /\d/.test(s) ? aNumero_(s) : NaN;
}

/** "Gs 1.250.000" (para mensajes del diagnóstico). */
function formatoGs_(n) {
  return 'Gs ' + String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/**
 * Desarma N packs de un combo en líneas de componentes
 * [{ sku, descripcion, precio, cantidad, combo, cantCombo }].
 */
function explotarCombo_(combo, packs) {
  return combo.componentes.map(function (c) {
    return {
      sku: c.sku, descripcion: c.descripcion, precio: c.precio,
      cantidad: c.cantidad * packs, combo: combo.sku, cantCombo: packs
    };
  });
}

/** Índice de productos por SKU normalizado (mayúsculas). */
function indexarProductos_() {
  const indice = {};
  listarProductos_().forEach(function (p) {
    const clave = p.sku.toUpperCase();
    if (!indice[clave]) indice[clave] = p; // si hay SKU duplicado, gana el primero
  });
  return indice;
}

/** Clientes cuyo Id_Vendedor está en la lista dada (fresco = sin caché). */
function clientesDeVendedores_(idsVendedor, fresco) {
  return leerMaestro_(HOJAS.CLIENTES, fresco).filter(function (c) {
    return texto_(c.Id_Cliente) && idsVendedor.indexOf(texto_(c.Id_Vendedor)) !== -1;
  });
}

/** Índice de clientes por Id_Cliente (mayúsculas). */
function indexarClientes_(clientes) {
  const indice = {};
  clientes.forEach(function (c) { indice[texto_(c.Id_Cliente).toUpperCase()] = c; });
  return indice;
}

/** Cliente en formato API. */
function clientePublico_(c) {
  return {
    id: texto_(c.Id_Cliente),
    razonSocial: texto_(c.Razon_Social),
    nombreFantasia: texto_(c.Nombre_Fantasia),
    idVendedor: texto_(c.Id_Vendedor),
    nombreVendedor: texto_(c.Nombre_Vendedor),
    idCanal: texto_(c.Id_Canal),
    canal: texto_(c.Canal_Factura),
    direccion: texto_(c.Direccion),
    ciudad: texto_(c.Ciudad)
  };
}

/** Huella MD5 de los datos maestros: cambia solo si cambian los datos. */
function calcularVersion_(productos, clientes) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify([productos, clientes]));
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

// ===========================================================================
// PEDIDOS: ESCRITURA
// ===========================================================================

/**
 * Valida y graba un lote de pedidos (se llama DENTRO del lock).
 * Todas las filas nuevas se escriben con un único setValues.
 */
function grabarPedidos_(pedidos, ctx, catalogo, cartera) {
  const hoja = obtenerHoja_(HOJAS.PEDIDOS);
  const mapa = mapaEncabezados_(hoja);
  verificarColumnasPedidos_(mapa);
  const existentes = idsExistentes_(hoja, mapa);
  const vendedor = datosVendedor_(ctx.id);
  const ahora = new Date();
  const filaInicial = hoja.getLastRow() + 1;
  const nuevasFilas = [];
  const resultados = [];
  let disponibles = null;

  pedidos.forEach(function (pedido) {
    const nro = texto_(pedido && pedido.nroPedido);
    try {
      validarNroPedido_(nro, ctx.id);
      // Idempotencia ANTES de validar el resto: un reenvío de algo ya grabado
      // siempre es "duplicado" aunque luego haya cambiado la cartera o el catálogo.
      const previo = yaRegistrado_(nro, existentes);
      if (previo) {
        if (esMismoPedido_(previo, pedido)) {
          resultados.push({ nroPedido: nro, estado: 'duplicado', mensaje: 'El pedido ya estaba registrado.' });
        } else {
          // Mismo número pero OTRO pedido (p. ej. el vendedor usa dos equipos):
          // NO es un reenvío. Se rechaza indicando el correlativo libre para que la tablet lo renumere.
          resultados.push({
            nroPedido: nro, estado: 'error', conflicto: true,
            ultimoCorrelativo: maxCorrelativo_(existentes, ctx.id),
            mensaje: 'El número ' + nro + ' ya lo usa otro pedido (¿la app se usa en más de un equipo?). Se le asignará un número nuevo.'
          });
        }
        return;
      }
      // Stock de exhibidores: se cuenta una vez por lote (dentro del lock) y se descuenta al aceptar.
      if (!disponibles) disponibles = disponiblesExhibidores_(catalogo, hoja, mapa);
      const validado = validarPedido_(pedido, ctx, catalogo, cartera, disponibles);
      // Exhibidores: fuera de las líneas, a la columna Exhibidor (o a Observaciones si falta).
      const esExh = function (l) { return !l.combo && catalogo[l.sku.toUpperCase()].exhibidor; };
      const exhibidor = validado.lineas.filter(esExh).map(function (l) { return l.sku + ' - ' + l.descripcion; }).join(' | ');
      const lineas = validado.lineas.filter(function (l) { return !esExh(l); });
      let observaciones = texto_(pedido.observaciones);
      const sucursal = sucursalPedido_(pedido);
      if (sucursal !== SUCURSAL_DEFECTO && mapa.idx[COLUMNA_PEDIDOS_SUCURSAL] === undefined) {
        observaciones = (observaciones ? observaciones + ' | ' : '') + 'SUCURSAL ' + sucursal;
      }
      if (exhibidor && mapa.idx[COLUMNA_PEDIDOS_EXHIBIDOR] === undefined) {
        observaciones = (observaciones ? observaciones + ' | ' : '') + 'EXHIBIDOR SIN CARGO: ' + exhibidor;
      }
      verificarColumnasCombo_(mapa, lineas);
      const cliente = cartera[texto_(pedido.codCliente).toUpperCase()];
      const ids = lineas.map(function (l, i) { return idLinea_(nro, i + 1); });
      const fecha = new Date(pedido.fechaHora);
      lineas.forEach(function (l, i) {
        const fila = filaInicial + nuevasFilas.length;
        nuevasFilas.push(armarFilaPedido_(mapa, {
          id: ids[i], nro: nro, linea: l, cliente: cliente, vendedor: vendedor,
          fecha: fecha, observaciones: observaciones, ahora: ahora, fila: fila, exhibidor: exhibidor,
          sucursal: sucursal
        }));
      });
      existentes.nros[nro.toUpperCase()] = { codCliente: texto_(cliente.Id_Cliente).toUpperCase(), fecha: fecha };
      ids.forEach(function (id) { existentes.ids[id.toUpperCase()] = true; });
      const r = { nroPedido: nro, estado: 'guardado', mensaje: 'Pedido guardado (' + lineas.length + ' líneas).' };
      if (validado.avisos.length) r.aviso = validado.avisos.join(' ');
      resultados.push(r);
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
      resultados.push({ nroPedido: nro, estado: 'error', mensaje: err.message });
    }
  });

  if (nuevasFilas.length > 0) {
    prepararFilasNuevas_(hoja, mapa, filaInicial, nuevasFilas.length);
    hoja.getRange(filaInicial, 1, nuevasFilas.length, mapa.total).setValues(nuevasFilas);
    SpreadsheetApp.flush();
  }
  return resultados;
}

/**
 * Valida un pedido y devuelve { lineas, avisos }: líneas normalizadas
 * [{ sku, descripcion, cantidad, precio, combo, cantCombo }] (combos desarmados en
 * componentes; líneas repetidas se suman; exhibidores sin cargo) y avisos para la tablet.
 */
function validarPedido_(pedido, ctx, catalogo, cartera, disponibles) {
  if (!pedido || typeof pedido !== 'object') throw errorValidacion_('Pedido con formato inválido.');
  if (!cartera[texto_(pedido.codCliente).toUpperCase()]) {
    throw errorValidacion_('El cliente "' + texto_(pedido.codCliente) + '" no pertenece a tu cartera.');
  }
  const fecha = new Date(pedido.fechaHora);
  if (!pedido.fechaHora || isNaN(fecha.getTime())) throw errorValidacion_('Fecha/hora del pedido inválida.');
  sucursalPedido_(pedido); // valida antes de grabar

  const lineas = pedido.lineas;
  if (!Array.isArray(lineas) || lineas.length === 0) throw errorValidacion_('El pedido no tiene productos.');
  if (lineas.length > MAX_LINEAS_POR_PEDIDO) throw errorValidacion_('El pedido tiene demasiadas líneas.');
  lineas.forEach(function (l) {
    const producto = catalogo[texto_(l && l.sku).toUpperCase()];
    if (producto && !visiblePara_(producto, ctx.id)) {
      throw errorValidacion_('El producto "' + producto.sku + '" (' + producto.descripcion + ') no está habilitado para tu usuario.');
    }
    if (producto && producto.soloBonificacion) {
      throw errorValidacion_('El producto "' + producto.sku + '" (' + producto.descripcion + ') solo se entrega como bonificación, no se vende suelto.');
    }
  });
  const res = aplicarReglaExhibidores_(consolidarLineas_(lineas, catalogo), catalogo, disponibles);
  res.lineas = aplicarBonificaciones_(res.lineas, catalogo);
  if (!res.lineas.length) throw errorValidacion_('El pedido no tiene productos (el exhibidor solo no alcanza).');
  return res;
}

/** El Nro_Pedido debe ser {PREFIJO_PEDIDO}-{id del vendedor del token}-NNNN. */
function validarNroPedido_(nro, idVendedor) {
  const patron = new RegExp('^' + escaparRegex_(PREFIJO_PEDIDO) + '-' + escaparRegex_(idVendedor) + '-\\d{4,}$', 'i');
  if (!patron.test(nro)) throw errorValidacion_('Número de pedido inválido: "' + nro + '".');
}

/**
 * ¿El pedido ya existe? (por Nro_Pedido o por el Id de su primera línea).
 * Devuelve { codCliente, fecha } del registro previo, o null.
 */
function yaRegistrado_(nro, existentes) {
  const clave = nro.toUpperCase();
  if (existentes.nros[clave]) return existentes.nros[clave];
  if (existentes.ids[idLinea_(clave, 1)]) return { codCliente: '', fecha: null };
  return null;
}

/** ¿El pedido recibido es el MISMO que el ya grabado (reenvío) y no otro con el mismo número? */
function esMismoPedido_(previo, pedido) {
  const cod = texto_(pedido && pedido.codCliente).toUpperCase();
  if (previo.codCliente && cod && previo.codCliente !== cod) return false;
  const f = new Date(pedido && pedido.fechaHora);
  if (previo.fecha && !isNaN(f.getTime()) && Math.abs(previo.fecha.getTime() - f.getTime()) > TOLERANCIA_FECHA_MS) return false;
  return true;
}

/** Mayor correlativo conocido para el vendedor dentro de `existentes`. */
function maxCorrelativo_(existentes, idVendedor) {
  const patron = new RegExp('^' + escaparRegex_(PREFIJO_PEDIDO) + '-' + escaparRegex_(idVendedor) + '-(\\d+)$', 'i');
  return Object.keys(existentes.nros).reduce(function (max, nro) {
    const m = patron.exec(nro);
    return m ? Math.max(max, parseInt(m[1], 10)) : max;
  }, 0);
}

/**
 * Antes de escribir: agrega filas si la hoja se queda corta (getRange fuera de
 * la hoja lanza excepción) y aplica formato texto/Gs/fecha a las filas nuevas
 * para que "000270-2" o SKU con ceros a la izquierda no se conviertan en números.
 */
function prepararFilasNuevas_(hoja, mapa, fila, n) {
  const ultimaNecesaria = fila + n - 1;
  const max = hoja.getMaxRows();
  if (max < ultimaNecesaria) hoja.insertRowsAfter(max, ultimaNecesaria - max + MARGEN_FILAS);
  ['Id', 'SKU', 'Cod_Cliente', 'Id_Vendedor', 'Id_Canal', 'Nro_Pedido', 'Combo', 'Sucursal'].forEach(function (c) {
    if (mapa.idx[c] !== undefined) hoja.getRange(fila, mapa.idx[c] + 1, n, 1).setNumberFormat('@');
  });
  ['Precio_Unitario', 'Total_Linea'].forEach(function (c) {
    hoja.getRange(fila, mapa.idx[c] + 1, n, 1).setNumberFormat('#,##0');
  });
  ['Fecha_Hora', 'Fecha_Sync'].forEach(function (c) {
    hoja.getRange(fila, mapa.idx[c] + 1, n, 1).setNumberFormat('dd/MM/yyyy HH:mm');
  });
}

/** Sucursal del pedido normalizada a 2 dígitos ("1" → "01"); vacía → 90. Error si no es válida. */
function sucursalPedido_(pedido) {
  const s = texto_(pedido && pedido.sucursal);
  if (!s) return SUCURSAL_DEFECTO;
  const n = /^\d{1,2}$/.test(s) ? ('0' + s).slice(-2) : s;
  if (SUCURSALES.indexOf(n) === -1) throw errorValidacion_('Sucursal "' + s + '" inválida (válidas: ' + SUCURSALES.join(', ') + ').');
  return n;
}

/** Evita que un texto libre se interprete como fórmula o número (=, +, -, @). */
function textoSeguro_(v) {
  const s = texto_(v);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

/**
 * Valida cada línea contra el catálogo, desarma los combos y consolida por
 * clave (Combo || '') + SKU: el mismo SKU suelto y dentro de un combo quedan en
 * líneas separadas (precios distintos); el mismo combo repetido se suma.
 */
function consolidarLineas_(lineas, catalogo) {
  const porClave = {};
  const orden = [];
  lineas.forEach(function (l) {
    const sku = texto_(l && l.sku);
    const producto = catalogo[sku.toUpperCase()];
    if (!producto) throw errorValidacion_('El producto "' + sku + '" no existe en el catálogo.');
    const cantidad = validarCantidad_(l.cantidad, sku);
    const items = producto.esCombo ? explotarCombo_(producto, cantidad) : [lineaSuelta_(producto, cantidad)];
    items.forEach(function (it) {
      const clave = it.combo.toUpperCase() + '|' + it.sku.toUpperCase();
      const acc = porClave[clave];
      if (!acc) {
        porClave[clave] = it;
        orden.push(clave);
      } else {
        acc.cantidad += it.cantidad;
        if (acc.combo) acc.cantCombo += it.cantCombo;
      }
      if (porClave[clave].cantidad > CANTIDAD_MAXIMA || (porClave[clave].cantCombo || 0) > CANTIDAD_MAXIMA) {
        throw errorValidacion_('Cantidad máxima superada para "' + sku + '".');
      }
    });
  });
  if (orden.length > MAX_LINEAS_POR_PEDIDO) {
    throw errorValidacion_('El pedido tiene demasiadas líneas (máximo ' + MAX_LINEAS_POR_PEDIDO + ' contando los componentes de los combos).');
  }
  return orden.map(function (k) {
    const l = porClave[k];
    // Escala de precio: se aplica sobre la cantidad TOTAL del SKU suelto en el pedido (no a combos).
    if (!l.combo) l.precio = precioPorCantidad_(catalogo[l.sku.toUpperCase()], l.cantidad);
    return l;
  });
}

/** Línea de un producto suelto (sin combo). */
function lineaSuelta_(producto, cantidad) {
  return {
    sku: producto.sku, descripcion: producto.descripcion, precio: producto.precio,
    cantidad: cantidad, combo: '', cantCombo: ''
  };
}

/** Cantidad: entero > 0 y ≤ CANTIDAD_MAXIMA. */
function validarCantidad_(valor, sku) {
  const n = Number(valor);
  if (valor === null || valor === '' || typeof valor === 'boolean' || !Number.isInteger(n) || n <= 0 || n > CANTIDAD_MAXIMA) {
    throw errorValidacion_('Cantidad inválida para "' + sku + '" (debe ser un entero entre 1 y ' + CANTIDAD_MAXIMA + ').');
  }
  return n;
}

/** Arma una fila de Pedidos respetando la posición de cada encabezado. */
function armarFilaPedido_(mapa, d) {
  const fila = new Array(mapa.total).fill('');
  const colCant = letraColumna_(mapa.idx.Cantidad + 1);
  const colPrecio = letraColumna_(mapa.idx.Precio_Unitario + 1);
  const valores = {
    Id: d.id,
    SKU: d.linea.sku,
    Descripcion: d.linea.descripcion,
    Cod_Cliente: texto_(d.cliente.Id_Cliente),
    Razon_Social: texto_(d.cliente.Razon_Social),
    Id_Vendedor: d.vendedor.id,
    Nombre_Vendedor: d.vendedor.nombre,
    Id_Canal: d.vendedor.idCanal,
    Canal_Factura: d.vendedor.canal,
    Nro_Pedido: d.nro,
    Fecha_Hora: d.fecha,
    Dia_Evento: diaEvento_(d.fecha),
    Cantidad: d.linea.cantidad,
    Precio_Unitario: d.linea.precio,
    Total_Linea: '=' + colCant + d.fila + '*' + colPrecio + d.fila,
    Observaciones: textoSeguro_(d.observaciones),
    Estado: ESTADOS.REGISTRADO,
    Modificado_Por: '',
    Fecha_Modificacion: '',
    Fecha_Sync: d.ahora,
    Combo: d.linea.combo || '',
    Cant_Combo: d.linea.combo ? d.linea.cantCombo : '',
    Direccion_Cliente: texto_(d.cliente.Direccion),
    Ciudad_Cliente: texto_(d.cliente.Ciudad),
    Exhibidor: textoSeguro_(d.exhibidor || ''),
    Sucursal: d.sucursal || SUCURSAL_DEFECTO
  };
  // Las columnas de combo y de ubicación pueden faltar si no se corrió setupHojaPedidos.
  Object.keys(valores).forEach(function (col) {
    if (mapa.idx[col] !== undefined) fila[mapa.idx[col]] = valores[col];
  });
  return fila;
}

/** Datos del vendedor desde la hoja Vendedores. */
function datosVendedor_(idVendedor) {
  const v = leerMaestro_(HOJAS.VENDEDORES).filter(function (r) { return texto_(r.Id_Vendedor) === idVendedor; })[0];
  if (!v) throw errorAuth_('Vendedor no encontrado.');
  return { id: idVendedor, nombre: texto_(v.Nombre_Vendedor), idCanal: texto_(v.Id_Canal), canal: texto_(v.Canal_Factura) };
}

/**
 * Id de línea y Nro_Pedido ya grabados (en mayúsculas).
 * nros[NRO] = { codCliente, fecha } para distinguir un reenvío de un número repetido.
 */
function idsExistentes_(hoja, mapa) {
  const res = { ids: {}, nros: {} };
  const n = hoja.getLastRow() - 1;
  if (n <= 0) return res;
  leerColumnaTexto_(hoja, mapa.idx.Id, n).forEach(function (v) { if (v) res.ids[v.toUpperCase()] = true; });
  const nros = leerColumnaTexto_(hoja, mapa.idx.Nro_Pedido, n);
  const clientes = leerColumnaTexto_(hoja, mapa.idx.Cod_Cliente, n);
  const fechas = hoja.getRange(2, mapa.idx.Fecha_Hora + 1, n, 1).getValues();
  nros.forEach(function (v, i) {
    const k = v.toUpperCase();
    if (v && !res.nros[k]) res.nros[k] = { codCliente: clientes[i].toUpperCase(), fecha: aFecha_(fechas[i][0]) };
  });
  return res;
}

/** Id de línea: {Nro_Pedido}-{nn}. */
function idLinea_(nro, n) {
  return nro + '-' + (n < 10 ? '0' + n : String(n));
}

/**
 * Etiqueta del día según la fecha local de Asunción: la de DIAS_EVENTO si hay evento cargado
 * ("Día 1", "Fuera de evento"); sin evento (DIAS_EVENTO vacío), la fecha dd/MM/yyyy.
 */
function diaEvento_(fecha) {
  if (!Object.keys(DIAS_EVENTO).length) return Utilities.formatDate(fecha, ZONA_HORARIA, 'dd/MM/yyyy');
  const clave = Utilities.formatDate(fecha, ZONA_HORARIA, 'yyyy-MM-dd');
  return DIAS_EVENTO[clave] || FUERA_DE_EVENTO;
}

/** Mayor correlativo guardado para un vendedor (patrón {PREFIJO_PEDIDO}-{id}-NNNN). */
function ultimoCorrelativo_(idVendedor) {
  const hoja = obtenerHoja_(HOJAS.PEDIDOS);
  const mapa = mapaEncabezados_(hoja);
  const n = hoja.getLastRow() - 1;
  if (n <= 0 || mapa.idx.Nro_Pedido === undefined) return 0;
  const patron = new RegExp('^' + escaparRegex_(PREFIJO_PEDIDO) + '-' + escaparRegex_(idVendedor) + '-(\\d+)$', 'i');
  return leerColumnaTexto_(hoja, mapa.idx.Nro_Pedido, n).reduce(function (max, v) {
    const m = patron.exec(v);
    return m ? Math.max(max, parseInt(m[1], 10)) : max;
  }, 0);
}

// ===========================================================================
// PEDIDOS: LECTURA Y DASHBOARD
// ===========================================================================

/** Lee todas las líneas de Pedidos como objetos tipados. */
function leerLineasPedidos_() {
  const hoja = obtenerHoja_(HOJAS.PEDIDOS);
  const mapa = mapaEncabezados_(hoja);
  verificarColumnasPedidos_(mapa);
  const n = hoja.getLastRow() - 1;
  if (n <= 0) return [];
  const rango = hoja.getRange(2, 1, n, mapa.total);
  const crudos = rango.getValues();
  const textos = rango.getDisplayValues();
  const lineas = [];
  for (let i = 0; i < n; i++) {
    const linea = construirLinea_(mapa.idx, crudos[i], textos[i]);
    if (linea.id || linea.nroPedido) lineas.push(linea);
  }
  return lineas;
}

/** Convierte una fila de Pedidos en un objeto de línea. */
function construirLinea_(idx, crudo, txt) {
  const cantidad = aNumero_(crudo[idx.Cantidad]);
  const precio = aNumero_(crudo[idx.Precio_Unitario]);
  const totalCrudo = crudo[idx.Total_Linea];
  const total = (totalCrudo === '' || totalCrudo === null || isNaN(aNumero_(totalCrudo)))
    ? cantidad * precio
    : aNumero_(totalCrudo);
  const fecha = aFecha_(crudo[idx.Fecha_Hora]);
  return {
    id: texto_(txt[idx.Id]),
    nroPedido: texto_(txt[idx.Nro_Pedido]),
    sku: texto_(txt[idx.SKU]),
    descripcion: texto_(txt[idx.Descripcion]),
    codCliente: texto_(txt[idx.Cod_Cliente]),
    razonSocial: texto_(txt[idx.Razon_Social]),
    idVendedor: texto_(txt[idx.Id_Vendedor]),
    nombreVendedor: texto_(txt[idx.Nombre_Vendedor]),
    fecha: fecha,
    dia: texto_(txt[idx.Dia_Evento]) || (fecha ? diaEvento_(fecha) : FUERA_DE_EVENTO),
    cantidad: cantidad,
    total: total,
    estado: texto_(txt[idx.Estado]),
    combo: idx.Combo === undefined ? '' : texto_(txt[idx.Combo]),
    cantCombo: idx.Cant_Combo === undefined ? 0 : aNumero_(crudo[idx.Cant_Combo])
  };
}

/** KPIs generales. */
function calcularTotales_(lineas) {
  const pedidos = {};
  const clientes = {};
  let venta = 0;
  lineas.forEach(function (l) {
    venta += l.total;
    pedidos[l.nroPedido] = true;
    if (l.codCliente) clientes[l.codCliente.toUpperCase()] = true;
  });
  return {
    ventaGs: Math.round(venta),
    pedidos: Object.keys(pedidos).length,
    lineas: lineas.length,
    clientesAtendidos: Object.keys(clientes).length
  };
}

/** Venta y pedidos por vendedor (incluye a los del equipo con 0). */
function agruparPorVendedor_(lineas, equipo) {
  const grupos = {};
  equipo.forEach(function (m) { grupos[m.idVendedor] = { idVendedor: m.idVendedor, nombre: m.nombre, ventaGs: 0, nros: {} }; });
  lineas.forEach(function (l) {
    const g = grupos[l.idVendedor] ||
      (grupos[l.idVendedor] = { idVendedor: l.idVendedor, nombre: l.nombreVendedor, ventaGs: 0, nros: {} });
    g.ventaGs += l.total;
    g.nros[l.nroPedido] = true;
  });
  return Object.keys(grupos).map(function (k) {
    const g = grupos[k];
    return { idVendedor: g.idVendedor, nombre: g.nombre, ventaGs: Math.round(g.ventaGs), pedidos: Object.keys(g.nros).length };
  }).sort(function (a, b) { return b.ventaGs - a.ventaGs; });
}

/** Venta y pedidos por día (con evento: siempre sus días; sin evento: una fila por fecha con pedidos). */
function agruparPorDia_(lineas) {
  const grupos = {};
  Object.keys(DIAS_EVENTO).forEach(function (k) { grupos[DIAS_EVENTO[k]] = { ventaGs: 0, nros: {} }; });
  lineas.forEach(function (l) {
    const g = grupos[l.dia] || (grupos[l.dia] = { ventaGs: 0, nros: {} });
    g.ventaGs += l.total;
    g.nros[l.nroPedido] = true;
  });
  return Object.keys(grupos).map(function (dia) {
    return { dia: dia, ventaGs: Math.round(grupos[dia].ventaGs), pedidos: Object.keys(grupos[dia].nros).length };
  });
}

/** Top de productos por venta en Gs. */
function calcularTopProductos_(lineas) {
  const grupos = {};
  lineas.forEach(function (l) {
    const g = grupos[l.sku] || (grupos[l.sku] = { sku: l.sku, descripcion: l.descripcion, cantidad: 0, ventaGs: 0 });
    g.cantidad += l.cantidad;
    g.ventaGs += l.total;
  });
  return Object.keys(grupos).map(function (k) {
    const g = grupos[k];
    return { sku: g.sku, descripcion: g.descripcion, cantidad: g.cantidad, ventaGs: Math.round(g.ventaGs) };
  }).sort(function (a, b) { return b.ventaGs - a.ventaGs; }).slice(0, TOP_PRODUCTOS);
}

/**
 * Top de combos por venta en Gs.
 * cantidad = packs: Cant_Combo de la PRIMERA línea (no anulada) de cada (Nro_Pedido, Combo).
 * ventaGs = suma de Total_Linea de sus componentes no anulados.
 */
function calcularTopCombos_(lineas) {
  const grupos = {};
  const contados = {};
  lineas.forEach(function (l) {
    if (!l.combo) return;
    const k = l.combo.toUpperCase();
    const g = grupos[k] || (grupos[k] = { sku: l.combo, cantidad: 0, ventaGs: 0 });
    g.ventaGs += l.total;
    const kPedido = l.nroPedido.toUpperCase() + '|' + k;
    if (!contados[kPedido]) {
      contados[kPedido] = true;
      g.cantidad += l.cantCombo;
    }
  });
  const claves = Object.keys(grupos);
  if (!claves.length) return [];
  const descripciones = descripcionesProductos_();
  return claves.map(function (k) {
    const g = grupos[k];
    return { sku: g.sku, descripcion: descripciones[k] || g.sku, cantidad: g.cantidad, ventaGs: Math.round(g.ventaGs) };
  }).sort(function (a, b) { return b.ventaGs - a.ventaGs; }).slice(0, TOP_COMBOS);
}

/** Descripción de Productos por SKU (mayúsculas). */
function descripcionesProductos_() {
  const res = {};
  leerMaestro_(HOJAS.PRODUCTOS).forEach(function (p) {
    const k = texto_(p.SKU).toUpperCase();
    if (k && !res[k]) res[k] = texto_(p.Descripcion);
  });
  return res;
}

/** Últimos pedidos por Fecha_Hora (más recientes primero). */
function calcularUltimosPedidos_(lineas) {
  const grupos = {};
  lineas.forEach(function (l) {
    const g = grupos[l.nroPedido] || (grupos[l.nroPedido] = {
      nroPedido: l.nroPedido, fecha: l.fecha, cliente: l.razonSocial, vendedor: l.nombreVendedor, ventaGs: 0
    });
    g.ventaGs += l.total;
  });
  return Object.keys(grupos).map(function (k) { return grupos[k]; })
    .sort(function (a, b) { return (b.fecha ? b.fecha.getTime() : 0) - (a.fecha ? a.fecha.getTime() : 0); })
    .slice(0, ULTIMOS_PEDIDOS)
    .map(function (g) {
      return {
        nroPedido: g.nroPedido,
        fechaHora: g.fecha ? g.fecha.toISOString() : '',
        cliente: g.cliente,
        vendedor: g.vendedor,
        ventaGs: Math.round(g.ventaGs)
      };
    });
}

// ===========================================================================
// ACCESO A HOJAS
// ===========================================================================

/** Devuelve la hoja o lanza error de servidor si no existe. */
function obtenerHoja_(nombre) {
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
  if (!hoja) throw errorServidor_('No existe la hoja "' + nombre + '" en el Sheet.');
  return hoja;
}

/** Mapa encabezado (recortado) → índice 0-based, buscando por NOMBRE. */
function mapaEncabezados_(hoja) {
  const total = Math.max(hoja.getLastColumn(), 1);
  const encabezados = hoja.getRange(1, 1, 1, total).getDisplayValues()[0];
  const idx = {};
  encabezados.forEach(function (h, i) {
    const nombre = texto_(h);
    if (nombre && idx[nombre] === undefined) idx[nombre] = i;
  });
  return { idx: idx, total: total, encabezados: encabezados.map(texto_) };
}

/**
 * Lanza error si faltan columnas en Pedidos (hay que correr setupHojaPedidos).
 * Las columnas de combos (Combo, Cant_Combo) se exigen solo al grabar combos.
 */
function verificarColumnasPedidos_(mapa) {
  const faltan = COLUMNAS_PEDIDOS.filter(function (c) {
    return mapa.idx[c] === undefined && COLUMNAS_PEDIDOS_COMBO.indexOf(c) === -1 &&
      COLUMNAS_PEDIDOS_UBICACION.indexOf(c) === -1 && c !== COLUMNA_PEDIDOS_EXHIBIDOR &&
      c !== COLUMNA_PEDIDOS_SUCURSAL;
  });
  if (faltan.length) {
    throw errorServidor_('La hoja Pedidos no está configurada (faltan: ' + faltan.join(', ') + '). Ejecutá setupHojaPedidos().');
  }
}

/** Si el pedido trae combos, Pedidos debe tener las columnas Combo y Cant_Combo. */
function verificarColumnasCombo_(mapa, lineas) {
  const tieneCombos = lineas.some(function (l) { return l.combo; });
  const faltan = COLUMNAS_PEDIDOS_COMBO.filter(function (c) { return mapa.idx[c] === undefined; });
  if (tieneCombos && faltan.length) {
    throw errorServidor_('La hoja Pedidos no tiene las columnas de combos (' + faltan.join(', ') + '). Avisá al supervisor: hay que ejecutar setupHojaPedidos().');
  }
}

/**
 * Lee una hoja como array de objetos {encabezado: valor}.
 * Texto vía getDisplayValues (IDs como "000270-2" no se deforman);
 * las columnas numéricas indicadas vía getValues.
 */
function leerTabla_(nombreHoja, requeridas, numericas) {
  const hoja = obtenerHoja_(nombreHoja);
  const mapa = mapaEncabezados_(hoja);
  const faltan = (requeridas || []).filter(function (c) { return mapa.idx[c] === undefined; });
  if (faltan.length) {
    throw errorServidor_('A la hoja "' + nombreHoja + '" le faltan columnas: ' + faltan.join(', ') + '.');
  }
  const n = hoja.getLastRow() - 1;
  if (n <= 0) return { mapa: mapa, filas: [] };
  const rango = hoja.getRange(2, 1, n, mapa.total);
  const textos = rango.getDisplayValues();
  const crudos = (numericas && numericas.length) ? rango.getValues() : null;
  const columnas = Object.keys(mapa.idx);
  const filas = textos.map(function (fila, i) {
    const obj = {};
    columnas.forEach(function (c) {
      const j = mapa.idx[c];
      if (crudos && numericas.indexOf(c) !== -1) obj[c] = crudos[i][j];
      else obj[c] = c.indexOf('Id_') === 0 ? normalizarId_(fila[j]) : texto_(fila[j]);
    });
    return obj;
  });
  return { mapa: mapa, filas: filas };
}

/** Lee una columna (índice 0-based) como texto desde la fila 2. */
function leerColumnaTexto_(hoja, indice, n) {
  return hoja.getRange(2, indice + 1, n, 1).getDisplayValues().map(function (r) { return texto_(r[0]); });
}

// ===========================================================================
// CACHÉ (con particionado para superar el límite de 100 KB por entrada)
// ===========================================================================

/** get/put/remove de un valor chico en la caché; nunca lanza (la caché es opcional). */
function cacheSimple_(op, clave, valor) {
  try {
    const cache = CacheService.getScriptCache();
    if (op === 'get') return cache.get(clave);
    if (op === 'put') return cache.put(clave, valor, LOGIN_BLOQUEO_SEGUNDOS);
    return cache.remove(clave);
  } catch (err) {
    return null;
  }
}

/** Guarda un valor JSON en la caché, partido en trozos. */
function cacheGuardar_(clave, valor) {
  try {
    const json = JSON.stringify(valor);
    const trozos = {};
    let n = 0;
    for (let i = 0; i < json.length; i += CACHE_TROZO) {
      trozos[clave + '_' + n] = json.substring(i, i + CACHE_TROZO);
      n++;
    }
    trozos[clave + '_n'] = String(n);
    CacheService.getScriptCache().putAll(trozos, CACHE_SEGUNDOS);
  } catch (err) {
    console.error('No se pudo guardar en caché ' + clave + ': ' + err); // la caché es opcional
  }
}

/** Lee un valor de la caché; null si no está completo. */
function cacheLeer_(clave) {
  try {
    const cache = CacheService.getScriptCache();
    const n = parseInt(cache.get(clave + '_n'), 10);
    if (!(n > 0)) return null;
    const claves = [];
    for (let i = 0; i < n; i++) claves.push(clave + '_' + i);
    const partes = cache.getAll(claves);
    let json = '';
    for (let i = 0; i < n; i++) {
      if (partes[claves[i]] === undefined || partes[claves[i]] === null) return null;
      json += partes[claves[i]];
    }
    return JSON.parse(json);
  } catch (err) {
    return null;
  }
}

// ===========================================================================
// UTILIDADES
// ===========================================================================

/** Convierte a texto recortado ('' para null/undefined). */
function texto_(v) {
  return v === null || v === undefined ? '' : String(v).trim();
}

/**
 * Id numérico mostrado con separador de miles ("1.031" o "1,031" si la columna
 * tiene formato #,##0) → "1031". Ids de texto como "000270-2" no se tocan.
 */
function normalizarId_(v) {
  const s = texto_(v);
  return /^\d{1,3}([.,]\d{3})+$/.test(s) ? s.replace(/[.,]/g, '') : s;
}

/** Normaliza un usuario para comparar: sin espacios y en minúsculas. */
function normalizarUsuario_(v) {
  return texto_(v).replace(/\s+/g, '').toLowerCase();
}

/**
 * Convierte a número. Acepta números o textos con formato es-PY
 * ("1.250.000" o "Gs 1.250.000"). Devuelve 0 si está vacío o no es válido.
 */
function aNumero_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  const s = texto_(v).replace(/[^\d,.\-]/g, '');
  if (!s) return 0;
  const n = Number(s.replace(/\./g, '').replace(',', '.'));
  return isFinite(n) ? n : 0;
}

/** Convierte a Date (o null). */
function aFecha_(v) {
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (v === '' || v === null || v === undefined) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

/** Escapa caracteres especiales para usar un texto dentro de una RegExp. */
function escaparRegex_(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Número de columna (1-based) → letra(s) de columna ("A", "M", "AA"...). */
function letraColumna_(n) {
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
