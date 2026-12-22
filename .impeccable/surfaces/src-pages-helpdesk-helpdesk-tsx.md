---
version: 1
slug: "src-pages-helpdesk-helpdesk-tsx"
primary_target: "src/pages/helpdesk/Helpdesk.tsx"
related_targets: ["src/lib/tema.ts","src/index.css"]
---

# Métricas Dev — dashboard de casos

## Scope

Modo: **Operate**. Vista «Dashboard» de `/helpdesk` (Métricas Dev), dentro del mundo EvaLuxor establecido (PRODUCT.md; el sistema de tema claro/oscuro vive en `src/lib/tema.ts` + el bloque `.dark` de `index.css`). Restyling pedido por el usuario con una imagen de referencia (tablero KPI oscuro tipo NOC): la estética debe funcionar en **ambos modos**, configurables con el interruptor de tema existente.

## Audience & job

Desarrollador / Líder del equipo Dev: revisar en segundos el pulso de la mesa —cuántos casos hay, qué tan rápido se resuelven, quién carga con qué— y decidir dónde intervenir. Escaneo rápido, no exploración.

## Content & constraints

- KPIs existentes que se conservan: total, abiertos, en progreso, críticos/altos, resueltos, tiempo promedio (SLA < 2h). Ninguna métrica inventada; todo sale de `stats` / `ticketsDashboard` / `techWorkload`.
- Gráficos que se conservan: curvas semanales por concepto, carga por especialista, lista de especialistas con activos/resueltos. Se agrega: gauge del tiempo promedio vs SLA, donut de prioridad con la cifra al centro y barras por especialista.
- Filtros «desde/hasta» y pestañas: controles estándar, no se tocan.
- Paleta de series dual-safe (legible sobre fondo claro y oscuro): el navy `#0B2545` de la paleta vieja desaparece de las series (invisible en oscuro).
- El mundo aporta sólo tipografía, paleta, densidad y un movimiento firma (mode-operate): el layout, la navegación y los controles siguen siendo los estándares de la app.

## Direction contract

### THESIS

El dashboard se lee como un MURO DE CIFRAS: números gigantes primero y gráficos con su cifra al centro después — el pulso de la mesa en un vistazo, en vez de la grilla de tarjetas blancas genéricas.

### OWN-WORLD

Tokens del sistema (slate/primary reescalados por `.dark`) para toda la chrome: en oscuro, página `#0b1220` con tarjetas `#101a2e` (el look de la imagen); en claro, la grilla blanca de siempre. **Contenedores de ESQUINA RECTA** (sin radio): el usuario pidió quitarle las esquinas suaves a las tarjetas del tablero; los puntos de estado y los controles conservan su forma. Series de datos: cielo `#0EA5E9`, violeta `#8B5CF6`, esmeralda `#10B981`, ámbar `#F59E0B`, rosa `#F43F5E`, teal `#14B8A6` — legibles sobre ambos fondos. Cifras en extrabold tabular a escala display, etiquetas en versalitas diminutas. Un solo movimiento firma: **el número gigante con su medidor o donut detrás**.

### STORY

El Dev ve de un vistazo cuántos casos hay y en qué estado (fila de cifras), qué tan rápido se resuelve contra el SLA (gauge), cómo viene la carga semanal (áreas con degradado) y quién lleva qué (donut de prioridad + barras por especialista).

### FIRST VIEWPORT

Fila de 6 KPIs con cifras gigantes —total, abiertos, en progreso, críticos, resueltos y tiempo promedio con gauge semicircular—; debajo, «Casos por semana» en área con degradado a ancho completo; fila inferior: donut de prioridad con el total al centro + barras por especialista (el equipo se lee en la propia barra; la fila de chips se quitó por redundante). Todo reacciona al interruptor de tema sin recargar.

### FORM

«Muro de cifras» — dirección fijada por la imagen que entregó el usuario (brief-pinned, sin sorteo); la forma la decide la petición exacta.

### FINISH

unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Unresolved decisions

- Ninguno abierto: el usuario fijó la imagen de referencia y el doble modo claro/oscuro.
