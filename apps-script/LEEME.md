# Apps Script (backend) — copia de respaldo

Estos archivos son **una copia** del código que vive dentro del Google Sheet de cada marca
(Extensiones → Apps Script). La app NO los usa desde acá: sirven como respaldo, historial de
cambios y punto de partida para una marca nueva.

| Archivo | Qué es |
|---|---|
| `Codigo.gs` | El servidor: login, catálogo, grabado de pedidos, dashboard |
| `Setup.gs` | Funciones que se ejecutan a mano: `setupHojaPedidos`, `instalarTrigger`, `probarConfiguracion`, `crearDashboardGerencia` |

Versión guardada: la de **DOCO** (prefijo `DOCO`, sin días de evento, columna `Destacado`).

## Al armar una marca nueva

En `Codigo.gs`, al principio (sección CONFIGURACIÓN), cambiar:

1. `PREFIJO_PEDIDO = 'DOCO'` → el prefijo de la marca. **Tiene que ser igual** al `prefijoPedido`
   del `marca.js` de esa marca; si no, el servidor rechaza los pedidos ("Número de pedido inválido").
2. `DIAS_EVENTO = {}` → dejarlo vacío (Dia_Evento = fecha del pedido) o cargar los días de un
   evento, ej. `{ '2027-05-10': 'Día 1', '2027-05-11': 'Día 2' }`.
3. Opcional: los textos "DOCO" de los comentarios y de `doGet`.

## Regla de oro al publicar cambios

**Implementar → Gestionar implementaciones → ✏️ Editar → Versión: Nueva versión → Implementar.**
Nunca "Nueva implementación": cambia la URL `/exec` y la app deja de conectarse.

Si cambiás el código en el Sheet, actualizá también esta copia (y al revés).
