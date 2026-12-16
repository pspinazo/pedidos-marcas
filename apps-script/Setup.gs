/**
 * DOCO 2026 — Funciones de configuración y diagnóstico.
 *
 * Ejecutar a mano desde el editor de Apps Script (en este orden):
 *   1. setupHojaPedidos()     → agrega columnas J–Y (incluye Combo, Cant_Combo, Direccion_Cliente, Exhibidor
 *                                y Ciudad_Cliente), formatos, validación, y crea las hojas
 *                                Combos_Detalle, Escalas_Precio, Exhibidores y Bonificaciones si no existen.
 *   2. instalarTrigger()      → instala el trigger de edición manual.
 *   3. probarConfiguracion()  → revisa que todo esté en orden (ver "Registro de ejecución").
 */

// ===========================================================================
// CONFIGURACIÓN DE LA HOJA PEDIDOS
// ===========================================================================

const COLOR_ENCABEZADO = '#1F7A3A';      // verde Agrofield
const COLOR_TEXTO_ENCABEZADO = '#FFFFFF';
const COLOR_ENCABEZADO_NUEVO = '#2E9B50'; // verde más claro para columnas J–T
const FORMATO_GS = '#,##0';
const FORMATO_FECHA = 'dd/MM/yyyy HH:mm';

/** Columnas que, editadas a mano, disparan el registro de modificación. */
const COLUMNAS_EDITABLES = ['Cantidad', 'Precio_Unitario', 'Observaciones', 'Estado'];

/**
 * Prepara la hoja Pedidos. Es idempotente: se puede ejecutar varias veces.
 * Mantiene las columnas A–I existentes y agrega al final las que falten.
 */
function setupHojaPedidos() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const hoja = ss.getSheetByName(HOJAS.PEDIDOS) || ss.insertSheet(HOJAS.PEDIDOS);
  const agregadas = agregarColumnasFaltantes_(hoja);
  const mapa = mapaEncabezados_(hoja);

  formatearEncabezado_(hoja, mapa);
  aplicarFormatosNumericos_(hoja, mapa);
  aplicarValidacionEstado_(hoja, mapa);

  console.log(agregadas.length
    ? 'Columnas agregadas a Pedidos: ' + agregadas.join(', ')
    : 'La hoja Pedidos ya tenía todas las columnas.');
  crearHojaCombos_(ss);
  crearHojaEscalas_(ss);
  crearHojaExhibidores_(ss);
  crearHojaBonificaciones_(ss);
  console.log('Configuración de Pedidos terminada.');
}

/**
 * Crea la hoja Combos_Detalle (vacía, con encabezados) si no existe.
 * Si ya existe NO la toca (puede tener combos cargados).
 */
function crearHojaCombos_(ss) {
  if (ss.getSheetByName(HOJAS.COMBOS)) {
    console.log('La hoja ' + HOJAS.COMBOS + ' ya existe (no se modificó).');
    return;
  }
  const hoja = ss.insertSheet(HOJAS.COMBOS);
  asegurarColumnas_(hoja, COLUMNAS_COMBOS.length);
  hoja.getRange(1, 1, 1, COLUMNAS_COMBOS.length).setValues([COLUMNAS_COMBOS])
    .setFontWeight('bold')
    .setBackground(COLOR_ENCABEZADO)
    .setFontColor(COLOR_TEXTO_ENCABEZADO);
  hoja.setFrozenRows(1);
  const filas = Math.max(hoja.getMaxRows() - 1, 1);
  // SKU como texto plano: "000777" no pierde los ceros.
  ['SKU_Combo', 'SKU'].forEach(function (c) {
    hoja.getRange(2, COLUMNAS_COMBOS.indexOf(c) + 1, filas, 1).setNumberFormat('@');
  });
  hoja.getRange(2, COLUMNAS_COMBOS.indexOf('Precio_Unitario') + 1, filas, 1).setNumberFormat(FORMATO_GS);
  console.log('Hoja ' + HOJAS.COMBOS + ' creada. Cargá ahí los componentes de cada combo.');
}

/** Agrega al final las columnas de COLUMNAS_PEDIDOS que no existan. */
function agregarColumnasFaltantes_(hoja) {
  const actuales = hoja.getLastColumn() > 0
    ? hoja.getRange(1, 1, 1, hoja.getLastColumn()).getDisplayValues()[0].map(texto_)
    : [];
  // Ignora columnas vacías al final (encabezado en blanco)
  while (actuales.length && !actuales[actuales.length - 1]) actuales.pop();

  const faltantes = COLUMNAS_PEDIDOS.filter(function (c) { return actuales.indexOf(c) === -1; });
  if (faltantes.length === 0) return [];

  const desde = actuales.length + 1;
  asegurarColumnas_(hoja, desde + faltantes.length - 1);
  hoja.getRange(1, desde, 1, faltantes.length).setValues([faltantes]);
  return faltantes;
}

/** Garantiza que la hoja tenga al menos n columnas físicas. */
function asegurarColumnas_(hoja, n) {
  const max = hoja.getMaxColumns();
  if (max < n) hoja.insertColumnsAfter(max, n - max);
}

/** Encabezado en negrita, con color y fila 1 inmovilizada. */
function formatearEncabezado_(hoja, mapa) {
  const total = mapa.encabezados.length;
  hoja.getRange(1, 1, 1, total)
    .setFontWeight('bold')
    .setBackground(COLOR_ENCABEZADO)
    .setFontColor(COLOR_TEXTO_ENCABEZADO);
  // Columnas nuevas (desde Nro_Pedido) con un tono distinto para identificarlas
  const desdeNuevas = mapa.idx.Nro_Pedido;
  if (desdeNuevas !== undefined && desdeNuevas < total) {
    hoja.getRange(1, desdeNuevas + 1, 1, total - desdeNuevas).setBackground(COLOR_ENCABEZADO_NUEVO);
  }
  hoja.setFrozenRows(1);
}

/** Formato de guaraníes y de fechas en las columnas correspondientes. */
function aplicarFormatosNumericos_(hoja, mapa) {
  const filas = Math.max(hoja.getMaxRows() - 1, 1);
  ['Precio_Unitario', 'Total_Linea'].forEach(function (c) {
    hoja.getRange(2, mapa.idx[c] + 1, filas, 1).setNumberFormat(FORMATO_GS);
  });
  ['Fecha_Hora', 'Fecha_Modificacion', 'Fecha_Sync'].forEach(function (c) {
    hoja.getRange(2, mapa.idx[c] + 1, filas, 1).setNumberFormat(FORMATO_FECHA);
  });
  // Columnas de identificadores como texto plano (evita que "000270-2" se convierta)
  ['Id', 'SKU', 'Cod_Cliente', 'Nro_Pedido', 'Combo', 'Sucursal'].forEach(function (c) {
    if (mapa.idx[c] !== undefined) hoja.getRange(2, mapa.idx[c] + 1, filas, 1).setNumberFormat('@');
  });
  hoja.getRange(2, mapa.idx.Cant_Combo + 1, filas, 1).setNumberFormat('0');
}

/** Lista desplegable en Estado: Registrado / Modificado / Anulado. */
function aplicarValidacionEstado_(hoja, mapa) {
  const filas = Math.max(hoja.getMaxRows() - 1, 1);
  const regla = SpreadsheetApp.newDataValidation()
    .requireValueInList([ESTADOS.REGISTRADO, ESTADOS.MODIFICADO, ESTADOS.ANULADO], true)
    .setAllowInvalid(false)
    .setHelpText('Elegí: Registrado, Modificado o Anulado.')
    .build();
  hoja.getRange(2, mapa.idx.Estado + 1, filas, 1).setDataValidation(regla);
}

// ===========================================================================
// TRIGGER DE EDICIÓN MANUAL
// ===========================================================================

/** Instala (una sola vez) el trigger instalable onEdit → alEditarPedidos. */
function instalarTrigger() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'alEditarPedidos'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('alEditarPedidos').forSpreadsheet(ss).onEdit().create();
  console.log('Trigger "alEditarPedidos" instalado.');
}

/**
 * Se ejecuta cuando alguien edita el Sheet a mano.
 * Si la edición toca Cantidad/Precio_Unitario/Observaciones/Estado en Pedidos
 * (filas > 1), registra quién y cuándo, y pasa Estado de Registrado a Modificado.
 */
function alEditarPedidos(e) {
  try {
    if (!e || !e.range) return;
    const hoja = e.range.getSheet();
    if (hoja.getName() !== HOJAS.PEDIDOS) return;

    const mapa = mapaEncabezados_(hoja);
    const colsEditadas = columnasEditadas_(e.range, mapa);
    if (colsEditadas.length === 0) return;

    const filaIni = Math.max(e.range.getRow(), 2);
    const filaFin = e.range.getLastRow();
    if (filaFin < filaIni) return;

    const soloEstado = colsEditadas.length === 1 && colsEditadas[0] === 'Estado';
    registrarModificacion_(hoja, mapa, filaIni, filaFin - filaIni + 1, !soloEstado);
  } catch (err) {
    console.error('alEditarPedidos: ' + (err && err.stack ? err.stack : err));
  }
}

/** Nombres de las columnas vigiladas que caen dentro del rango editado. */
function columnasEditadas_(rango, mapa) {
  const desde = rango.getColumn();
  const hasta = rango.getLastColumn();
  return COLUMNAS_EDITABLES.filter(function (c) {
    const col = mapa.idx[c] === undefined ? -1 : mapa.idx[c] + 1;
    return col >= desde && col <= hasta;
  });
}

/** Completa Modificado_Por, Fecha_Modificacion y, si corresponde, Estado. */
function registrarModificacion_(hoja, mapa, fila, n, cambiarEstado) {
  const usuario = obtenerEmailUsuario_();
  const ahora = new Date();
  const vacias = hoja.getRange(fila, mapa.idx.Id + 1, n, 1).getDisplayValues();

  // Solo filas con datos (no tocar filas vacías al final)
  const quien = [];
  const cuando = [];
  vacias.forEach(function (r) {
    const tieneDatos = texto_(r[0]) !== '';
    quien.push([tieneDatos ? usuario : '']);
    cuando.push([tieneDatos ? ahora : '']);
  });
  hoja.getRange(fila, mapa.idx.Modificado_Por + 1, n, 1).setValues(quien);
  hoja.getRange(fila, mapa.idx.Fecha_Modificacion + 1, n, 1).setValues(cuando);

  if (cambiarEstado) {
    const rangoEstado = hoja.getRange(fila, mapa.idx.Estado + 1, n, 1);
    const estados = rangoEstado.getDisplayValues().map(function (r) {
      return [texto_(r[0]) === ESTADOS.REGISTRADO ? ESTADOS.MODIFICADO : r[0]];
    });
    rangoEstado.setValues(estados);
  }
}

/** Email del usuario que edita (puede venir vacío por políticas de dominio). */
function obtenerEmailUsuario_() {
  try {
    return texto_(Session.getActiveUser().getEmail()) || 'desconocido';
  } catch (err) {
    return 'desconocido';
  }
}

// ===========================================================================
// DIAGNÓSTICO
// ===========================================================================

/**
 * Revisa las hojas y muestra en el registro: cantidad de filas, rol de cada
 * usuario y problemas detectados. No modifica nada.
 */
function probarConfiguracion() {
  const problemas = [];
  limpiarCache(); // leer siempre datos frescos

  const datos = {};
  Object.keys(COLUMNAS_MAESTRAS).forEach(function (h) {
    datos[h] = diagnosticarHoja_(h, COLUMNAS_MAESTRAS[h], problemas);
  });
  diagnosticarPedidos_(problemas);

  if (datos.Usuarios && datos.Vendedores) diagnosticarUsuarios_(datos.Usuarios, datos.Vendedores, problemas);
  if (datos.Productos) diagnosticarProductos_(datos.Productos, problemas, datos.Vendedores);
  if (datos.Productos) diagnosticarCombos_(datos.Productos, problemas);
  if (datos.Productos) diagnosticarEscalas_(datos.Productos, problemas);
  if (datos.Productos) diagnosticarExhibidores_(datos.Productos, problemas);
  if (datos.Productos) diagnosticarBonificaciones_(datos.Productos, problemas);
  if (datos.Clientes && datos.Vendedores) diagnosticarClientes_(datos.Clientes, datos.Vendedores, problemas);

  console.log('==================== RESULTADO ====================');
  if (problemas.length === 0) {
    console.log('✔ Todo en orden. No se encontraron problemas.');
  } else {
    console.log('✖ Se encontraron ' + problemas.length + ' problema(s):');
    problemas.forEach(function (p, i) { console.log('  ' + (i + 1) + '. ' + p); });
  }
  return problemas;
}

/** Cuenta filas y verifica encabezados de una hoja maestra. */
function diagnosticarHoja_(nombre, requeridas, problemas) {
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(nombre);
  if (!hoja) {
    problemas.push('Falta la hoja "' + nombre + '".');
    return null;
  }
  const mapa = mapaEncabezados_(hoja);
  const faltan = requeridas.filter(function (c) { return mapa.idx[c] === undefined; });
  if (faltan.length) {
    problemas.push('A la hoja "' + nombre + '" le faltan los encabezados: ' + faltan.join(', ') + '.');
    return null;
  }
  const filas = leerTabla_(nombre, requeridas, COLUMNAS_NUMERICAS[nombre] || []).filas;
  console.log('Hoja "' + nombre + '": ' + filas.length + ' fila(s) de datos.');
  return filas;
}

/** Verifica que Pedidos exista y tenga todas sus columnas. */
function diagnosticarPedidos_(problemas) {
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJAS.PEDIDOS);
  if (!hoja) {
    problemas.push('Falta la hoja "Pedidos".');
    return;
  }
  const mapa = mapaEncabezados_(hoja);
  const faltan = COLUMNAS_PEDIDOS.filter(function (c) { return mapa.idx[c] === undefined; });
  if (faltan.length) problemas.push('A "Pedidos" le faltan columnas: ' + faltan.join(', ') + '. Ejecutá setupHojaPedidos().');
  console.log('Hoja "Pedidos": ' + Math.max(hoja.getLastRow() - 1, 0) + ' línea(s) registradas.');
}

/** Muestra el rol deducido de cada usuario. */
function diagnosticarUsuarios_(usuarios, vendedores, problemas) {
  const supervisores = {};
  const idsVendedor = {};
  vendedores.forEach(function (v) {
    if (texto_(v.Id_Supervisor)) supervisores[texto_(v.Id_Supervisor)] = (supervisores[texto_(v.Id_Supervisor)] || 0) + 1;
    if (texto_(v.Id_Vendedor)) idsVendedor[texto_(v.Id_Vendedor)] = true;
  });
  console.log('---- Roles de usuarios ----');
  const vistos = {};
  usuarios.forEach(function (u) {
    const id = texto_(u.Id_Usuario);
    if (!id) return;
    let rol = 'sin rol';
    if (supervisores[id]) rol = 'Supervisor (equipo de ' + supervisores[id] + ' vendedores)';
    else if (idsVendedor[id]) rol = 'Vendedor';
    console.log('  ' + id + ' - ' + texto_(u.Nombre_Usuario) + ': ' + rol);
    if (rol === 'sin rol') problemas.push('El usuario ' + id + ' (' + texto_(u.Nombre_Usuario) + ') no tiene rol: no figura en Vendedores.');
    if (!/^\d{4,8}$/.test(texto_(u.Password))) problemas.push('El PIN del usuario ' + id + ' debe ser numérico de 4 a 8 dígitos.');
    const nombre = normalizarUsuario_(u.Nombre_Usuario);
    if (vistos[id] || (nombre && vistos['n:' + nombre])) problemas.push('Usuario repetido: ' + id + ' / ' + texto_(u.Nombre_Usuario) + '.');
    vistos[id] = true;
    if (nombre) vistos['n:' + nombre] = true;
  });
  Object.keys(idsVendedor).forEach(function (id) {
    const tieneUsuario = usuarios.some(function (u) { return texto_(u.Id_Usuario) === id; });
    if (!tieneUsuario) problemas.push('El vendedor ' + id + ' no tiene usuario en la hoja Usuarios (no podrá ingresar).');
  });
}

/** Productos sin precio y SKU duplicados. */
function diagnosticarProductos_(productos, problemas, vendedores) {
  const idsVendedor = {};
  (vendedores || []).forEach(function (v) { idsVendedor[texto_(v.Id_Vendedor)] = true; });
  let restringidos = 0;
  const vistos = {};
  const exhibidores = {}; // los exhibidores pueden tener Lista_Precio 0 (van sin cargo)
  leerExhibidores_(true).forEach(function (f) { if (texto_(f.SKU_Exhibidor)) exhibidores[texto_(f.SKU_Exhibidor).toUpperCase()] = true; });
  let conImagen = 0;
  productos.forEach(function (p) {
    const sku = texto_(p.SKU);
    if (!sku) return;
    if (!(aNumero_(p.Lista_Precio) > 0) && !exhibidores[sku.toUpperCase()]) problemas.push('El producto ' + sku + ' (' + texto_(p.Descripcion) + ') no tiene precio.');
    const clave = sku.toUpperCase();
    if (vistos[clave]) problemas.push('SKU duplicado: ' + sku + '.');
    vistos[clave] = true;
    const habilitados = listaVendedores_(p.Vendedores_Habilitados);
    if (habilitados.length) {
      restringidos++;
      const desconocidos = vendedores ? habilitados.filter(function (id) { return !idsVendedor[id]; }) : [];
      if (desconocidos.length) problemas.push('El producto ' + sku + ': Vendedores_Habilitados tiene Id que no están en Vendedores: ' + desconocidos.join(', ') + '.');
    }
    if (texto_(p.Imagen)) {
      if (nombreImagen_(p.Imagen)) conImagen++;
      else problemas.push('El producto ' + sku + ': la Imagen "' + texto_(p.Imagen) + '" no es un nombre de archivo válido (ej. 900-000-047.jpg; .jpg, .png o .webp).');
    }
  });
  console.log('Productos con imagen: ' + conImagen + '.');
  console.log('Productos restringidos a ciertos vendedores (Vendedores_Habilitados): ' + restringidos + '.');
  const soloBonif = productos.filter(function (p) { return texto_(p.SKU) && esSi_(p.Solo_Bonificacion); });
  console.log('Productos solo para bonificación (ocultos en la tablet): ' + soloBonif.length +
    (soloBonif.length ? ' → ' + soloBonif.map(function (p) { return texto_(p.SKU); }).join(', ') : '') + '.');
}

/**
 * Combos: hoja opcional. Informa cuántos combos válidos hay y los problemas
 * (combo o componente inexistente, componente que es combo, cantidad/precio
 * inválidos, Lista_Precio distinta de la suma de componentes).
 */
/**
 * Crea la hoja Escalas_Precio (vacía, con encabezados) si no existe.
 * Si ya existe NO la toca (puede tener escalas cargadas).
 */
function crearHojaEscalas_(ss) {
  if (ss.getSheetByName(HOJAS.ESCALAS)) {
    console.log('La hoja ' + HOJAS.ESCALAS + ' ya existe (no se modificó).');
    return;
  }
  const hoja = ss.insertSheet(HOJAS.ESCALAS);
  asegurarColumnas_(hoja, COLUMNAS_ESCALAS.length);
  hoja.getRange(1, 1, 1, COLUMNAS_ESCALAS.length).setValues([COLUMNAS_ESCALAS])
    .setFontWeight('bold')
    .setBackground(COLOR_ENCABEZADO)
    .setFontColor(COLOR_TEXTO_ENCABEZADO);
  hoja.setFrozenRows(1);
  const filas = Math.max(hoja.getMaxRows() - 1, 1);
  hoja.getRange(2, COLUMNAS_ESCALAS.indexOf('SKU') + 1, filas, 1).setNumberFormat('@');
  hoja.getRange(2, COLUMNAS_ESCALAS.indexOf('Cantidad_Minima') + 1, filas, 1).setNumberFormat('0');
  hoja.getRange(2, COLUMNAS_ESCALAS.indexOf('Precio_Unitario') + 1, filas, 1).setNumberFormat(FORMATO_GS);
  console.log('Hoja ' + HOJAS.ESCALAS + ' creada. Cargá ahí los tramos de precio por cantidad.');
}

/** Escalas de precio: tramos válidos por producto y problemas (filas ignoradas, precios que no bajan). */
function diagnosticarEscalas_(productos, problemas) {
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJAS.ESCALAS);
  if (!hoja) {
    console.log('Hoja "' + HOJAS.ESCALAS + '": no existe → no hay precios por cantidad (ejecutá setupHojaPedidos para crearla).');
    return;
  }
  const escalas = diagnosticarHoja_(HOJAS.ESCALAS, COLUMNAS_ESCALAS, problemas);
  if (!escalas) return;
  const res = armarCatalogo_(productos, leerCombosDetalle_(true), escalas);
  console.log('Escalas de precio: ' + res.conEscala + ' producto(s) con precio por cantidad.');
  res.productos.forEach(function (p) {
    if (!p.escalas) return;
    console.log('  ' + p.sku + ' ' + p.descripcion + ': ' + formatoGs_(p.precio) + ' · ' +
      p.escalas.map(function (t) { return t.min + '+ u: ' + formatoGs_(t.precio); }).join(' · '));
  });
  res.erroresEscalas.concat(res.avisosEscalas).forEach(function (p) { problemas.push(p); });
}

function diagnosticarCombos_(productos, problemas) {
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJAS.COMBOS);
  if (!hoja) {
    console.log('Hoja "' + HOJAS.COMBOS + '": no existe → no hay combos (ejecutá setupHojaPedidos para crearla).');
    return;
  }
  const detalle = diagnosticarHoja_(HOJAS.COMBOS, COLUMNAS_COMBOS, problemas);
  if (!detalle) return;
  const res = armarCatalogo_(productos, detalle);
  const total = Object.keys(agruparDetalleCombos_(detalle)).length;
  console.log('Combos: ' + res.combosValidos + ' válido(s) de ' + total + ' cargado(s).');
  res.errores.concat(res.avisos).forEach(function (p) { problemas.push(p); });
}

/**
 * Clientes duplicados o asignados a vendedores inexistentes.
 * Un mismo Id_Cliente puede repetirse en varias filas si cada fila es de un vendedor
 * distinto (cliente compartido entre segmentos): eso NO es un error. Sí lo es la misma
 * combinación cliente + vendedor dos veces, o un cliente compartido con distinta Razon_Social.
 */
function diagnosticarClientes_(clientes, vendedores, problemas) {
  const idsVendedor = {};
  vendedores.forEach(function (v) { idsVendedor[texto_(v.Id_Vendedor)] = true; });
  const vistos = {};       // "CLIENTE|VENDEDOR" → true
  const porCliente = {};   // CLIENTE → { id, vendedores: [], razones: {} }
  const sinVendedor = {};
  clientes.forEach(function (c) {
    const id = texto_(c.Id_Cliente);
    if (!id) return;
    const v = texto_(c.Id_Vendedor);
    const clave = id.toUpperCase() + '|' + v;
    if (vistos[clave]) problemas.push('Cliente duplicado para el mismo vendedor: ' + id + ' (vendedor ' + v + ').');
    vistos[clave] = true;
    const info = porCliente[id.toUpperCase()] || (porCliente[id.toUpperCase()] = { id: id, vendedores: [], razones: {} });
    if (info.vendedores.indexOf(v) === -1) info.vendedores.push(v);
    info.razones[texto_(c.Razon_Social).toUpperCase()] = true;
    if (!idsVendedor[v]) sinVendedor[v] = (sinVendedor[v] || 0) + 1;
  });
  const compartidos = Object.keys(porCliente).map(function (k) { return porCliente[k]; })
    .filter(function (i) { return i.vendedores.length > 1; });
  compartidos.forEach(function (i) {
    if (Object.keys(i.razones).length > 1) {
      problemas.push('Cliente compartido ' + i.id + ' con distinta Razon_Social según la fila: ' +
        Object.keys(i.razones).join(' / ') + '. Debe ser igual en todas sus filas.');
    }
  });
  if (compartidos.length) {
    console.log('Clientes compartidos entre vendedores (correcto, no es error): ' + compartidos.length);
    compartidos.slice(0, 20).forEach(function (i) {
      console.log('  · ' + i.id + ' → vendedores ' + i.vendedores.join(', '));
    });
    if (compartidos.length > 20) console.log('  · … y ' + (compartidos.length - 20) + ' más.');
  }
  Object.keys(sinVendedor).forEach(function (v) {
    problemas.push(sinVendedor[v] + ' cliente(s) asignados al vendedor "' + v + '", que no está en la hoja Vendedores.');
  });
  diagnosticarUbicacionClientes_(clientes, problemas);
}

/**
 * Dirección y ciudad de clientes (columnas opcionales Direccion y Ciudad).
 * Sirven para distinguir sucursales con el mismo nombre en la tablet.
 * Informa clientes sin dirección y sucursales que siguen sin poder distinguirse
 * (mismo vendedor, mismo nombre y misma dirección + ciudad).
 */
function diagnosticarUbicacionClientes_(clientes, problemas) {
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJAS.CLIENTES);
  const mapa = mapaEncabezados_(hoja);
  const faltan = COLUMNAS_CLIENTES_UBICACION.filter(function (c) { return mapa.idx[c] === undefined; });
  if (faltan.length) {
    console.log('Clientes: sin columna(s) ' + faltan.join(', ') + ' → la tablet no muestra dirección (opcional).');
    if (faltan.length === COLUMNAS_CLIENTES_UBICACION.length) return;
  }
  let sinDireccion = 0;
  const grupos = {};
  clientes.forEach(function (c) {
    if (!texto_(c.Id_Cliente)) return;
    const dir = texto_(c.Direccion);
    const ciudad = texto_(c.Ciudad);
    if (!dir) sinDireccion++;
    const nombre = (texto_(c.Nombre_Fantasia) || texto_(c.Razon_Social)).toUpperCase();
    const clave = [texto_(c.Id_Vendedor), nombre, dir.toUpperCase(), ciudad.toUpperCase()].join('|');
    (grupos[clave] = grupos[clave] || []).push(texto_(c.Id_Cliente));
  });
  console.log('Clientes: ' + (clientes.length - sinDireccion) + ' con dirección, ' + sinDireccion + ' sin dirección.');
  Object.keys(grupos).forEach(function (k) {
    if (grupos[k].length < 2) return;
    const nombre = k.split('|')[1];
    problemas.push('Sucursales que no se distinguen (mismo nombre y misma dirección/ciudad): "' + nombre + '" → ' +
      grupos[k].join(', ') + '. Completá o corregí su dirección en Clientes.');
  });
}

/**
 * Crea la hoja Exhibidores (vacía, con encabezados) si no existe.
 * Si ya existe NO la toca (puede tener exhibidores cargados).
 */
function crearHojaExhibidores_(ss) {
  if (ss.getSheetByName(HOJAS.EXHIBIDORES)) {
    console.log('La hoja ' + HOJAS.EXHIBIDORES + ' ya existe (no se modificó).');
    return;
  }
  const hoja = ss.insertSheet(HOJAS.EXHIBIDORES);
  asegurarColumnas_(hoja, COLUMNAS_EXHIBIDORES.length);
  hoja.getRange(1, 1, 1, COLUMNAS_EXHIBIDORES.length).setValues([COLUMNAS_EXHIBIDORES])
    .setFontWeight('bold')
    .setBackground(COLOR_ENCABEZADO)
    .setFontColor(COLOR_TEXTO_ENCABEZADO);
  hoja.setFrozenRows(1);
  const filas = Math.max(hoja.getMaxRows() - 1, 1);
  ['SKU_Exhibidor', 'SKUs_Requeridos'].forEach(function (c) {
    hoja.getRange(2, COLUMNAS_EXHIBIDORES.indexOf(c) + 1, filas, 1).setNumberFormat('@');
  });
  hoja.getRange(2, COLUMNAS_EXHIBIDORES.indexOf('Cantidad_Minima') + 1, filas, 1).setNumberFormat('0');
  hoja.getRange(2, COLUMNAS_EXHIBIDORES.indexOf('Monto_Minimo') + 1, filas, 1).setNumberFormat(FORMATO_GS);
  console.log('Hoja ' + HOJAS.EXHIBIDORES + ' creada. Cargá ahí cada exhibidor y su compra mínima.');
}

/** Exhibidores: cuáles quedaron válidos (con su condición) y filas con problemas. */
function diagnosticarExhibidores_(productos, problemas) {
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJAS.EXHIBIDORES);
  if (!hoja) {
    console.log('Hoja "' + HOJAS.EXHIBIDORES + '": no existe → no hay exhibidores (ejecutá setupHojaPedidos para crearla).');
    return;
  }
  const filas = diagnosticarHoja_(HOJAS.EXHIBIDORES, COLUMNAS_EXHIBIDORES, problemas);
  if (!filas) return;
  const res = armarCatalogo_(productos, leerCombosDetalle_(true), leerEscalas_(true), filas);
  console.log('Exhibidores: ' + res.conExhibidor + ' válido(s).');
  const usados = contarExhibidoresEntregados_();
  res.productos.forEach(function (p) {
    if (!p.exhibidor) return;
    const e = p.exhibidor;
    const cond = [];
    if (e.minCantidad) cond.push(e.minCantidad + ' u');
    if (e.minMonto) cond.push(formatoGs_(e.minMonto));
    const de = e.marcas
      ? 'la marca ' + e.marcas.join(', ') + ' (' + e.skus.length + ' productos)' + (e.listados.length ? ' + ' + e.listados.join(', ') : '')
      : e.skus.join(', ');
    const st = e.stock === undefined ? '' : ' · stock ' + e.stock + ' (entregados ' + (usados[p.sku.toUpperCase()] || 0) + ', quedan ' + Math.max(0, e.stock - (usados[p.sku.toUpperCase()] || 0)) + ')';
    console.log('  ' + p.sku + ' ' + p.descripcion + ': sin cargo desde ' + cond.join(' y ') + ' de ' + de + st);
  });
  const grupos = {};
  res.productos.forEach(function (p) { if (p.exhibidor) (grupos[p.exhibidor.grupo] = grupos[p.exhibidor.grupo] || []).push(p); });
  Object.keys(grupos).forEach(function (k) {
    if (grupos[k].length < 2) return;
    const orden = grupos[k].slice().sort(nivelExhibidor_).reverse();
    console.log('  Alternativos (uno solo por pedido, el de nivel más alto que alcance): ' +
      orden.map(function (p) { return p.sku; }).join(' → '));
  });
  res.erroresExhibidores.concat(res.avisosExhibidores).forEach(function (p) { problemas.push(p); });
}

/**
 * Crea la hoja Bonificaciones (vacía, con encabezados) si no existe.
 * Si ya existe NO la toca.
 */
function crearHojaBonificaciones_(ss) {
  if (ss.getSheetByName(HOJAS.BONIFICACIONES)) {
    console.log('La hoja ' + HOJAS.BONIFICACIONES + ' ya existe (no se modificó).');
    return;
  }
  const cols = COLUMNAS_BONIFICACIONES.concat(['Nombre_Promo']);
  const hoja = ss.insertSheet(HOJAS.BONIFICACIONES);
  asegurarColumnas_(hoja, cols.length);
  hoja.getRange(1, 1, 1, cols.length).setValues([cols])
    .setFontWeight('bold')
    .setBackground(COLOR_ENCABEZADO)
    .setFontColor(COLOR_TEXTO_ENCABEZADO);
  hoja.setFrozenRows(1);
  const filas = Math.max(hoja.getMaxRows() - 1, 1);
  ['SKU_Compra', 'SKU_Bonificado', 'Nombre_Promo'].forEach(function (c) {
    hoja.getRange(2, cols.indexOf(c) + 1, filas, 1).setNumberFormat('@');
  });
  ['Cantidad_Compra', 'Cantidad_Bonificada'].forEach(function (c) {
    hoja.getRange(2, cols.indexOf(c) + 1, filas, 1).setNumberFormat('0');
  });
  console.log('Hoja ' + HOJAS.BONIFICACIONES + ' creada. Cargá ahí cada promo (cada N de un producto, M de otro sin cargo).');
}

/** Bonificaciones válidas (con un ejemplo de cómo se reparte el precio) y filas con problemas. */
function diagnosticarBonificaciones_(productos, problemas) {
  const hoja = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(HOJAS.BONIFICACIONES);
  if (!hoja) {
    console.log('Hoja "' + HOJAS.BONIFICACIONES + '": no existe → no hay bonificaciones (ejecutá setupHojaPedidos para crearla).');
    return;
  }
  const filas = diagnosticarHoja_(HOJAS.BONIFICACIONES, COLUMNAS_BONIFICACIONES, problemas);
  if (!filas) return;
  const res = armarCatalogo_(productos, leerCombosDetalle_(true), leerEscalas_(true), leerExhibidores_(true), filas);
  console.log('Bonificaciones: ' + res.conBonificacion + ' válida(s).');
  const indice = {};
  res.productos.forEach(function (p) { indice[p.sku.toUpperCase()] = p; });
  res.productos.forEach(function (p) {
    const b = p.bonificacion;
    if (!b) return;
    const ej = aplicarBonificaciones_([{ sku: p.sku, descripcion: p.descripcion, precio: p.precio, cantidad: b.cada, combo: '', cantCombo: '' }], indice)
      .map(function (l) { return l.cantidad + ' × ' + l.sku + ' a ' + formatoGs_(l.precio); }).join(' + ');
    console.log('  ' + b.nombre + ': cada ' + b.cada + ' de ' + p.sku + ' → ' + b.cantidad + ' de ' + b.sku + ' sin cargo. Se graba: ' + ej +
      ' = ' + formatoGs_(b.cada * p.precio));
  });
  res.erroresBonificaciones.forEach(function (p) { problemas.push(p); });
}

// ===========================================================================
// DASHBOARD DE GERENCIA (pestaña con fórmulas sobre Pedidos)
// ===========================================================================

const HOJA_DASHBOARD_GERENCIA = 'Dashboard_Gerencia';

/**
 * Crea (o vuelve a armar) la pestaña Dashboard_Gerencia: vista de los dos equipos juntos.
 * Solo usa fórmulas de lectura sobre Pedidos y Vendedores: no modifica pedidos ni afecta a la app.
 * Las fórmulas se recalculan solas cuando entran pedidos nuevos.
 * Si se mueven columnas de Pedidos o Vendedores, volver a ejecutar esta función.
 */
function crearDashboardGerencia() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const p = mapaEncabezados_(obtenerHojaSetup_(ss, HOJAS.PEDIDOS));
  const v = mapaEncabezados_(obtenerHojaSetup_(ss, HOJAS.VENDEDORES));
  const req = function (mapa, col, hoja) {
    if (mapa.idx[col] === undefined) throw new Error('Falta la columna "' + col + '" en la hoja ' + hoja + '.');
    return letraColumna_(mapa.idx[col] + 1);
  };
  const P = function (col) { const l = req(p, col, HOJAS.PEDIDOS); return "'" + HOJAS.PEDIDOS + "'!$" + l + '$2:$' + l; };
  const V = function (col) { const l = req(v, col, HOJAS.VENDEDORES); return "'" + HOJAS.VENDEDORES + "'!$" + l + '$2:$' + l; };
  const comboCol = p.idx.Combo !== undefined && p.idx.Cant_Combo !== undefined;

  // Filas válidas: con Nro_Pedido y no anuladas.
  const OK = '(' + P('Nro_Pedido') + '<>"")*(' + P('Estado') + '<>"Anulado")';
  const metricas = function (cond) { // cond: expresión 0/1 adicional sobre las filas de Pedidos
    return {
      gs: 'IFERROR(SUM(FILTER(' + P('Total_Linea') + ',ok*' + cond + ')),0)',
      pe: 'IFERROR(ROWS(UNIQUE(FILTER(' + P('Nro_Pedido') + ',ok*' + cond + '))),0)',
      cl: 'IFERROR(ROWS(UNIQUE(FILTER(' + P('Cod_Cliente') + ',ok*' + cond + '))),0)',
      un: 'IFERROR(SUM(FILTER(' + P('Cantidad') + ',ok*' + cond + ')),0)'
    };
  };

  let hoja = ss.getSheetByName(HOJA_DASHBOARD_GERENCIA);
  if (hoja) hoja.clear(); else hoja = ss.insertSheet(HOJA_DASHBOARD_GERENCIA, 0);
  hoja.setHiddenGridlines(true);
  // Las fórmulas se escriben con separador del idioma de la planilla (es_PY usa ';').
  const sep = separadorFormulas_(hoja);
  // ARRAYFORMULA: sin él, las comparaciones sobre columnas enteras dentro de LET se evalúan como una sola celda.
  const fijar = function (rango, formula) {
    const f = '=ARRAYFORMULA(' + formula.slice(1) + ')';
    rango.setFormula(sep === ',' ? f : aSeparadorLocal_(f, sep));
  };

  const titulo = function (celda, texto) {
    hoja.getRange(celda).setValue(texto).setFontWeight('bold').setFontSize(12).setFontColor(COLOR_ENCABEZADO);
  };
  const encabezado = function (fila, col, textos) {
    hoja.getRange(fila, col, 1, textos.length).setValues([textos])
      .setBackground(COLOR_ENCABEZADO).setFontColor(COLOR_TEXTO_ENCABEZADO).setFontWeight('bold');
  };

  hoja.getRange('A1').setValue('Dashboard Gerencia — DOCO 2026').setFontSize(16).setFontWeight('bold').setFontColor(COLOR_ENCABEZADO);
  hoja.getRange('A2').setValue('Ferreterías + Veterinarias. Excluye pedidos anulados. Se actualiza sola al entrar pedidos.')
    .setFontColor('#666666');

  // --- Totales generales (fila 4–5)
  encabezado(4, 1, ['Total Gs', 'Pedidos', 'Clientes', 'Unidades', 'Ticket promedio Gs']);
  const t = metricas('1');
  ['gs', 'pe', 'cl', 'un'].forEach(function (k, i) {
    fijar(hoja.getRange(5, i + 1), '=LET(ok,' + OK + ',' + t[k] + ')');
  });
  fijar(hoja.getRange('E5'), '=IF(B5=0,0,A5/B5)');
  hoja.getRange('A5:E5').setFontSize(14).setFontWeight('bold').setNumberFormat(FORMATO_GS);

  // --- Por supervisor (fila 8)
  titulo('A7', 'Por supervisor');
  encabezado(8, 1, ['Supervisor', 'Total Gs', '% del total', 'Pedidos', 'Clientes', 'Unidades', 'Ticket promedio Gs']);
  const ms = metricas('ISNUMBER(MATCH(pv,FILTER(vi,' + V('Supervisor') + '=s),0))');
  fijar(hoja.getRange('A9'), '=LET(ok,' + OK + ',pv,ARRAYFORMULA(TO_TEXT(' + P('Id_Vendedor') + ')),' +
    'vi,ARRAYFORMULA(TO_TEXT(' + V('Id_Vendedor') + ')),' +
    'sup,UNIQUE(FILTER(' + V('Supervisor') + ',' + V('Id_Vendedor') + '<>"")),' +
    'gs,MAP(sup,LAMBDA(s,' + ms.gs + ')),pe,MAP(sup,LAMBDA(s,' + ms.pe + ')),' +
    'cl,MAP(sup,LAMBDA(s,' + ms.cl + ')),un,MAP(sup,LAMBDA(s,' + ms.un + ')),tt,SUM(gs),' +
    'SORT(HSTACK(sup,gs,IF(tt=0,0,gs/tt),pe,cl,un,IF(pe=0,0,gs/pe)),2,FALSE))');
  hoja.getRange('B9:B14').setNumberFormat(FORMATO_GS);
  hoja.getRange('C9:C14').setNumberFormat('0.0%');
  hoja.getRange('D9:G14').setNumberFormat(FORMATO_GS);

  // --- Por vendedor (fila 17, crece hacia abajo)
  titulo('A16', 'Por vendedor (agrupado por supervisor, de mayor a menor venta)');
  encabezado(17, 1, ['Supervisor', 'Id', 'Vendedor', 'Canal', 'Total Gs', 'Pedidos', 'Clientes', 'Unidades', 'Ticket promedio Gs']);
  const mv = metricas('(pv=TO_TEXT(i))');
  const hayId = V('Id_Vendedor') + '<>""';
  fijar(hoja.getRange('A18'), '=LET(ok,' + OK + ',pv,ARRAYFORMULA(TO_TEXT(' + P('Id_Vendedor') + ')),' +
    'ids,FILTER(' + V('Id_Vendedor') + ',' + hayId + '),' +
    'gs,MAP(ids,LAMBDA(i,' + mv.gs + ')),pe,MAP(ids,LAMBDA(i,' + mv.pe + ')),' +
    'cl,MAP(ids,LAMBDA(i,' + mv.cl + ')),un,MAP(ids,LAMBDA(i,' + mv.un + ')),' +
    'SORT(HSTACK(FILTER(' + V('Supervisor') + ',' + hayId + '),ids,FILTER(' + V('Nombre_Vendedor') + ',' + hayId + '),' +
    'FILTER(' + V('Canal_Factura') + ',' + hayId + '),gs,pe,cl,un,IF(pe=0,0,gs/pe)),1,TRUE,5,FALSE))');
  hoja.getRange('E18:I80').setNumberFormat(FORMATO_GS);

  // --- Por día (K8)
  titulo('K7', 'Por día');
  encabezado(8, 11, ['Día', 'Total Gs', 'Pedidos', 'Clientes', 'Unidades', 'Ticket promedio Gs']);
  const md = metricas('(d=x)');
  fijar(hoja.getRange('K9'), '=IFERROR(LET(ok,' + OK + ',d,' + P('Dia_Evento') + ',' +
    'dias,SORT(UNIQUE(FILTER(d,ok,d<>""))),' +
    'gs,MAP(dias,LAMBDA(x,' + md.gs + ')),pe,MAP(dias,LAMBDA(x,' + md.pe + ')),' +
    'cl,MAP(dias,LAMBDA(x,' + md.cl + ')),un,MAP(dias,LAMBDA(x,' + md.un + ')),' +
    'HSTACK(dias,gs,pe,cl,un,IF(pe=0,0,gs/pe))),"Sin pedidos todavía")');
  hoja.getRange('L9:P13').setNumberFormat(FORMATO_GS);

  // --- Top 20 productos (K16)
  titulo('K16', 'Top 20 productos (incluye los vendidos dentro de combos)');
  encabezado(17, 11, ['SKU', 'Descripción', 'Unidades', 'Total Gs', 'Pedidos']);
  fijar(hoja.getRange('K18'), '=IFERROR(LET(ok,' + OK + ',s,ARRAYFORMULA(TO_TEXT(' + P('SKU') + ')),' +
    'u,UNIQUE(FILTER(s,ok,s<>"")),' +
    'ds,MAP(u,LAMBDA(x,INDEX(FILTER(' + P('Descripcion') + ',s=x),1))),' +
    'un,MAP(u,LAMBDA(x,SUM(FILTER(' + P('Cantidad') + ',ok*(s=x))))),' +
    'gs,MAP(u,LAMBDA(x,SUM(FILTER(' + P('Total_Linea') + ',ok*(s=x))))),' +
    'pe,MAP(u,LAMBDA(x,COUNTUNIQUE(FILTER(' + P('Nro_Pedido') + ',ok*(s=x))))),' +
    'ARRAY_CONSTRAIN(SORT(HSTACK(u,ds,un,gs,pe),4,FALSE),20,5)),"Sin pedidos todavía")');
  hoja.getRange('M18:O37').setNumberFormat(FORMATO_GS);

  // --- Combos y promos (Q16)
  if (comboCol) {
    titulo('Q16', 'Combos y promociones');
    encabezado(17, 17, ['Combo / promo', 'Cantidad', 'Total Gs', 'Pedidos']);
    fijar(hoja.getRange('Q18'), '=IFERROR(LET(ok,' + OK + ',c,' + P('Combo') + ',' +
      'u,UNIQUE(FILTER(c,ok,c<>"")),' +
      'q,MAP(u,LAMBDA(x,SUM(INDEX(UNIQUE(FILTER(HSTACK(' + P('Nro_Pedido') + ',' + P('Cant_Combo') + '),ok*(c=x))),0,2)))),' +
      'gs,MAP(u,LAMBDA(x,SUM(FILTER(' + P('Total_Linea') + ',ok*(c=x))))),' +
      'pe,MAP(u,LAMBDA(x,COUNTUNIQUE(FILTER(' + P('Nro_Pedido') + ',ok*(c=x))))),' +
      'SORT(HSTACK(u,q,gs,pe),3,FALSE)),"Sin combos todavía")');
    hoja.getRange('R18:T60').setNumberFormat(FORMATO_GS);
  }

  hoja.setColumnWidth(1, 290); hoja.setColumnWidth(3, 280); hoja.setColumnWidth(11, 110);
  hoja.setColumnWidth(12, 300); hoja.setColumnWidth(17, 240);
  hoja.setFrozenRows(2);
  SpreadsheetApp.flush();
  console.log('✔ Pestaña "' + HOJA_DASHBOARD_GERENCIA + '" lista. Total Gs: ' + hoja.getRange('A5').getDisplayValue() +
    ' · Pedidos: ' + hoja.getRange('B5').getDisplayValue());
}

/** Hoja obligatoria para el dashboard. */
function obtenerHojaSetup_(ss, nombre) {
  const h = ss.getSheetByName(nombre);
  if (!h) throw new Error('Falta la hoja "' + nombre + '".');
  return h;
}

/**
 * Detecta el separador de argumentos que acepta setFormula en esta planilla
 * (en configuraciones regionales con coma decimal, como es_PY, es ';').
 */
function separadorFormulas_(hoja) {
  const celda = hoja.getRange('Z1');
  celda.setFormula('=SUM(1;2)');
  SpreadsheetApp.flush();
  const sep = celda.getValue() === 3 ? ';' : ',';
  celda.clearContent();
  return sep;
}

/** Cambia las comas separadoras de una fórmula (fuera de textos "…" y nombres '…') por sep. */
function aSeparadorLocal_(formula, sep) {
  let out = '';
  let comilla = null;
  for (let i = 0; i < formula.length; i++) {
    const ch = formula[i];
    if (comilla) {
      if (ch === comilla) comilla = null;
      out += ch;
    } else if (ch === '"' || ch === "'") {
      comilla = ch;
      out += ch;
    } else {
      out += ch === ',' ? sep : ch;
    }
  }
  return out;
}
