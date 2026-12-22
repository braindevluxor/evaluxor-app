---
target: dashboard Metricas Dev (Helpdesk.tsx)
total_score: 28
max_score: 40
na_heuristics: 
p0_count: 0
p1_count: 3
target_identity: "file:D:\\EvaLuxor\\src\\pages\\helpdesk\\Helpdesk.tsx"
target_fingerprint: "sha256:c50bf0e1e65218e12d94fa1860c939ab053b7707732ee269d2c7e2fcdacaead8"
target_path: "D:\\EvaLuxor\\src\\pages\\helpdesk\\Helpdesk.tsx"
timestamp: 2026-12-13T20-19-53Z
slug: src-pages-helpdesk-helpdesk-tsx
---
**Method: dual-agent (A: ses_d8efa98c2ffeQ0B2E6eheWfec8 · B: ses_d8efa98c0ffecrcKsycFvvaGeR)**

## Design Health Score

| # | Heurística | Score | Problema clave |
|---|---|---|---|
| 1 | Visibilidad del estado del sistema | 3 | Sin estado de carga inicial (parpadeo de `0`s) ni aviso de que el rango filtró todo |
| 2 | Sistema vs. mundo real | 3 | «Tickets por Concepto» vs. «casos»: dos palabras para lo mismo en la misma tarjeta |
| 3 | Control y libertad del usuario | 3 | Sin presets de rango, sin drill-down: ningún KPI ni segmento abre la lista filtrada |
| 4 | Consistencia y estándares | 3 | Coherente internamente, pero rompe con `rounded-2xl` del resto de la app y el ritmo de gaps es 12/12/16 |
| 5 | Prevención de errores | 3 | Rango vacío puede esconder histórico con casos, sin aviso |
| 6 | Reconocimiento > recuerdo | 3 | Marca de SLA del gauge sin etiqueta visible; top-6 de conceptos oculto tras «…» |
| 7 | Flexibilidad y eficiencia | 2 | Cero atajos: sin presets, sin clickear para filtrar, sin exportar |
| 8 | Estética y minimalismo | 3 | 6 subtítulos de relleno + 3 cajas dashed idénticas compiten con las cifras |
| 9 | Recuperación de errores | 3 | Estados vacíos claros, pero el gauge fabrica «78 MIN» sin datos |
| 10 | Ayuda y documentación | 2 | Ningún KPI explica cómo se calcula |

**Total: 28/40 — Good**

**Carga cognitiva:** 3 de 8 fallas (foco único, jerarquía visual, disclosure progresiva).

## Design Specificity Verdict

**Evaluación LLM:** la composición es la plantilla SaaS intercambiable — rail de KPIs + dona + barras + área con degradado. El ancla EvaLuxor está sólo en el copy (voseo, «Meta SLA») y en la paleta semáforo de `diseno.ts`; el azul `#0B2545` brilla por su ausencia. La tesis fijada en el brief —«MURO DE CIFRAS»— quedó aplanada en un rail de 224px: seis `text-3xl` idénticos, etiquetas que truncan y el ojo entrando por la etiqueta, no por la cifra.

**Escaneo determinista:** detector de Impeccable sobre `Helpdesk.tsx` → `[]`, 0 findings, exit 0. Sus reglas no miden jerarquía ni datos fabricados. Overlay de browser: salteado — sin automatización de navegador en esta sesión.

## Overall Impression

La arquitectura está bien resuelta (tokens dual-safe, estados vacíos que diagnostican, gauge con `aria-label`), pero la primera impresión es «no hay nada»: tres cajas dashed idénticas ocupan el 70% del área visual y el único dato con carácter muestra un número fabricado. Oportunidad única: devolverle al número el protagonismo del brief y hacer que el vacío no sea el mensaje.

## What's Working

1. Tema dual en el nivel correcto: tokens Tailwind + `.dark` reescala la escala entera.
2. El gauge es accionable: `aria-label` completo, semáforo compartido, `prefers-reduced-motion`.
3. Estados vacíos que hablan claro: diagnostican la causa y la acción, en voseo.

## Priority Issues

- **[P1] El gauge muestra 78 MIN verdes cuando no hay datos** — fallback `78` en `Helpdesk.tsx:616`. Fix: `null` cuando no hay resueltos + estado vacío propio en el medidor.
- **[P1] El rail aplana la tesis y trunca a w-56** — seis cifras sin protagonista; número a la derecha junto al icono. Fix: número primero a la izquierda (`text-5xl` en Total, `text-4xl` el resto), etiqueta+bajada a la derecha, sin truncar.
- **[P1] Dominancia del estado vacío + hueco muerto en el rail** — Fix: pie de rail con rango activo y conteo que da propósito al espacio.
- **[P2] Contraste bajo en modo claro** — hints `slate-400` (≈2.4:1) en `1598, 1661, 1719, 1327` y ticks de eje en `1556, 1687`. Fix: `slate-500` (≈4.8:1).
- **[P2] La marca de SLA es código mudo** — Fix: etiqueta «2h» en el arco + pie con forma (✓/✗) además del color.

## Persona Red Flags

**Alex:** (1) Ningún KPI es una puerta a la lista filtrada. (2) Sin presets de rango, el gesto más repetido es escribir fechas a mano. (3) El techo de 6 conceptos no es clicable.

**Sam:** (1) El texto más instructivo tiene el peor contraste (2.4:1). (2) Tooltips hover-only, leyendas no focoables. (3) Codificación por color puro en puntos, arco y barras.

## Minor Observations

1. Comentario obsoleto sobre «chips» que ya no existen (`Helpdesk.tsx:~1604`).
2. El total se pinta dos veces (KPI y centro de la dona).
3. Ritmo de gaps irregular (12/12/16).
4. `shadow-sm` invisible en oscuro.
5. Scroll anidado silencioso del rail en 1280×720.

## Questions to Consider

- Si la referencia era un «muro de cifras» y el resultado es un rail de seis cifras iguales, ¿qué se perdió: el espacio o la decisión de tener un protagonista?
- ¿Merece el tablero un héroe a costa de que los otros cinco bajen de peso?
- ¿Por qué el fallback `78` sigue vivo en `stats`?
