# Pedidos por marca · Agrofield

App de toma de pedidos (misma interfaz y funciones que la app de Expovet) preparada para **una o varias marcas/proveedores**.
Cada marca tiene su carpeta, su Google Sheet y su ícono; el código de la app es **uno solo** (carpeta `shared/`), así que un arreglo se aplica a todas las marcas a la vez.

Primera marca: **DOCO** → `https://pspinazo.github.io/pedidos-marcas/doco/`

---

## 1. Qué hay en cada carpeta

```
pedidos-marcas/
├── index.html                 Portada con la lista de marcas
├── .nojekyll                  Necesario para GitHub Pages (no borrar)
├── shared/                    CÓDIGO COMPARTIDO — no se toca para agregar marcas
│   ├── version.js             Versión del código compartido
│   ├── sw-core.js             Lógica offline (service worker)
│   ├── css/styles.css
│   └── js/                    app.js, api.js, db.js, sync.js, dashboard.js, utils.js, config.js
├── doco/                      UNA CARPETA POR MARCA
│   ├── marca.js               ← Configuración de la marca (lo único de código que se edita)
│   ├── index.html             3 textos con el nombre de la marca
│   ├── manifest.webmanifest   Nombre de la app al instalarla en el celular
│   ├── sw.js                  No se edita
│   ├── icons/                 7 íconos (escudo + inicial)
│   └── img/                   Fotos de productos (opcional)
├── apps-script/                Copia de respaldo del Apps Script (backend) — ver LEEME.md
└── herramientas/
    └── generar-iconos.html    Genera los íconos de una marca nueva desde el navegador
```

**Por qué cada marca tiene nombres internos propios:** todas las apps viven en el mismo dominio (`pspinazo.github.io`) y el celular guarda los datos offline por dominio. Con el `id` de cada marca, la base del celular se llama `pedidos-doco`, `pedidos-otra`, etc., y una app no pisa los pedidos pendientes de la otra (ni de la app de Expovet).

---

## 2. Poner en marcha DOCO (primera vez)

### Paso A — Crear el Google Sheet de DOCO
1. Abrí el Sheet de Expovet.
2. Menú **Archivo → Crear una copia**. Nombre sugerido: `Registro_Pedidos_DOCO`. Guardalo en la misma carpeta de Drive.
   - La copia trae también el **Apps Script** (el "servidor" de la app), con todo su código.
3. En la copia:
   1. Pestaña de **productos**: borrá las filas de Expovet (dejá la fila de encabezados tal cual) y cargá los productos de DOCO **en las mismas columnas**.
   2. Pestañas de **combos / escalas / bonificaciones**: cargá solo lo que aplique a DOCO; lo que quede vacío simplemente no aparece en la app.
   3. Pestaña de **exhibidores** (si existe): dejala vacía. En DOCO están apagados desde `marca.js`.
   4. Pestaña de **pedidos**: borrá todas las filas de pedidos de Expovet (dejá los encabezados).
   5. **Usuarios y clientes**: quedan iguales (mismos vendedores, supervisores y carteras).
4. Revisá el Apps Script: **Extensiones → Apps Script**. Buscá (Ctrl+F) la palabra `Expovet` por si hay algún texto o nombre de archivo fijo y cambialo por DOCO.
   - Si el script usa **Propiedades del script** (⚙️ Configuración del proyecto → Propiedades del script), confirmá que estén en la copia; si no, copialas del original.

### Paso B — Publicar el Apps Script de la copia (te da la URL nueva)
1. En el editor de Apps Script de la copia: botón azul **Implementar → Nueva implementación**.
2. Ícono de engranaje ⚙️ → tipo **Aplicación web**.
3. Descripción: `DOCO v1`. **Ejecutar como:** Yo. **Quién tiene acceso:** el mismo valor que usaste en Expovet (normalmente "Cualquier usuario").
4. **Implementar** → Google pide autorizar: elegí tu cuenta → *Configuración avanzada* → *Ir a (nombre del proyecto)* → **Permitir**.
5. Copiá la **URL de la aplicación web** (termina en `/exec`).
   - ⚠️ Es una URL distinta a la de Expovet. Si usás la de Expovet, los pedidos de DOCO se grabarían en el Sheet de Expovet.

### Paso C — Pegar la URL en la app
1. Abrí `doco/marca.js`.
2. Reemplazá `PEGAR_AQUI_LA_URL_EXEC_DEL_APPS_SCRIPT` por la URL del paso B (entre comillas simples).
3. Guardá.

### Paso D — Subir a GitHub (lo hacés vos)
1. En GitHub: **New repository** → nombre `pedidos-marcas` → Public → Create.
2. Subí **todo el contenido** de esta carpeta (incluido `.nojekyll`, que es un archivo oculto) con *Add file → Upload files*, o con GitHub Desktop.
3. Commit: `Primera versión multi-marca: DOCO`.
4. **Settings → Pages** → *Source:* Deploy from a branch → *Branch:* `main` / `(root)` → Save.
5. Esperá 1–2 minutos y entrá a `https://pspinazo.github.io/pedidos-marcas/doco/`.

### Paso E — Probar
1. Ingresá con un usuario de vendedor → tiene que descargar el catálogo de DOCO.
2. Cargá un pedido de prueba → verificá que aparezca en la pestaña de pedidos del **Sheet de DOCO**.
3. Probá sin internet (modo avión): cargá un pedido, volvé a conectar y verificá que se envía solo.
4. Ingresá con un supervisor → el dashboard tiene que mostrar solo lo de DOCO.
5. Borrá los pedidos de prueba del Sheet.

---

## 3. Agregar una marca nueva (ej. "ACME")

1. **Sheet:** repetí los pasos A y B a partir del Sheet de DOCO (o de Expovet) → obtenés la URL `/exec` de ACME.
   - En el Apps Script de la copia, cambiá `PREFIJO_PEDIDO` (ej. `'ACME'`) y revisá `DIAS_EVENTO`. Ver `apps-script/LEEME.md`.
2. **Carpeta:** copiá la carpeta `doco/` completa y renombrala `acme/` (minúsculas, sin espacios ni acentos).
3. **`acme/marca.js`:** cambiá
   - `id: 'acme'` (igual al nombre de la carpeta),
   - `nombre`, `subtitulo`,
   - `prefijoPedido` (ej. `'ACME'` → pedidos `ACME-1027-0001`; solo letras y números),
   - `apiUrl` (la URL `/exec` nueva),
   - `version: '1.0.0'`,
   - `funciones.exhibidores`: `true` si la marca usa exhibidores con stock, `false` si no.
4. **`acme/index.html`:** reemplazá las 3 apariciones de `DOCO` (descripción, `apple-mobile-web-app-title` y `<title>`).
5. **`acme/manifest.webmanifest`:** cambiá `name`, `short_name` y `description`.
6. **Íconos:** abrí `herramientas/generar-iconos.html` en el navegador (doble clic o desde la URL publicada), escribí la inicial (ej. `A`), descargá los 7 archivos y reemplazá los de `acme/icons/`.
7. **`acme/img/`:** borrá las fotos que no correspondan (si hay).
8. **Portada `index.html` (raíz):** copiá la línea `<a class="card" …>` y cambiá `doco` por `acme` y el nombre.
9. Commit y probar en `https://pspinazo.github.io/pedidos-marcas/acme/`.

---

## 4. Actualizaciones

| Qué cambiaste | Qué versión subir |
|---|---|
| Algo dentro de `shared/` (afecta a todas las marcas) | `shared/version.js` → `PEDIDOS_VERSION` |
| Algo dentro de la carpeta de una marca | `version` en el `marca.js` de esa marca |

Al abrir la app con internet, los celulares detectan la versión nueva y se actualizan solos. La versión se ve abajo en la pantalla de ingreso (ej. `v1.0.0-1.0.0` = compartido-marca).

**Nunca cambies el `id` de una marca que ya está en uso**: los pedidos pendientes guardados en los celulares quedarían "huérfanos".

---

## 5. Funciones por marca

| Función | Cómo se activa |
|---|---|
| Combos / kits | Cargándolos en el Sheet de la marca |
| Escalas de precio | Cargándolas en el Sheet de la marca |
| Bonificaciones | Cargándolas en el Sheet de la marca |
| Exhibidores con stock | `funciones.exhibidores: true` en `marca.js` **y** cargados en el Sheet |
