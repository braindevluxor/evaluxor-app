import { supabase } from '../supabase'

/**
 * PLANIFICADOR DE VISITAS
 * -----------------------
 * Un registro por DÍA con las SUCURSALES que se visitan —pueden ser
 * varias: un mismo día se recorren dos o tres tiendas— y, para cada una,
 * el EVALUADOR que va. Cuando el día no calza con el HISTORIAL de
 * evaluaciones de esa fecha, la justificación: el motivo fijo (que trae
 * el INCUMPLIMIENTO DE TRANSPORTE) y el detalle de qué se hizo.
 *
 * LA COMPARACIÓN NO SE GUARDA: se calcula contra `evaluaciones` al pintar,
 * así que si la evaluación se carga después de planificar el día se
 * recalcula solo —un «coincide» guardado sería una mentira con fecha.
 *
 * Los cálculos (`coincideConHistorial`, `estadoDelDia`,
 * `lineasDeLaCelda`, `errorDePlan`) son PUROS y están probados en
 * `visitas.test.ts`.
 */

/** Los motivos fijos para el día que NO coincide con el historial. */
export type MotivoVisita =
  | 'Visite otra sucursal'
  | 'Incumplimiento de transporte'
  | 'Sin transporte disponible'
  | 'Imprevisto / emergencia'
  | 'Otro'

export const MOTIVOS_VISITA: MotivoVisita[] = [
  'Visite otra sucursal',
  'Incumplimiento de transporte',
  'Sin transporte disponible',
  'Imprevisto / emergencia',
  'Otro'
]

/** UNA sucursal del día, con QUIÉNES la evalúan. */
export interface PlanSucursal {
  sucursalId: string
  /** Denormalizado: la lista se pinta sin joinar. */
  sucursalNombre: string
  /** Los evaluadores de ESA sucursal: pueden ser VARIAS personas. */
  evaluadores: { id: string; nombre: string }[]
}

/** Un día del calendario. */
export interface PlanVisita {
  /** `YYYY-MM-DD` — es la clave de la tabla. */
  fecha: string
  /** `HH:MM` o null: cuándo se salió a recorrer. */
  horaSalida: string | null
  /** `HH:MM` o null: cuándo se volvió a la sucursal. */
  horaRetorno: string | null
  /** Pueden ser VARIAS: un mismo día se visitan dos o tres tiendas. */
  sucursales: PlanSucursal[]
  /** Sólo cuando NO coincide con el historial; `null` = no hace falta. */
  motivo: MotivoVisita | null
  /** Qué se hizo ese día. */
  detalle: string
}

/** Una evaluación del historial: FECHA y SUCURSAL, que es lo que compara. */
export interface EvaluacionDia {
  /** `YYYY-MM-DD`. */
  fecha: string
  sucursalId: string | null
}

/** Quién puede ir a evaluar: los roles que CREAN evaluaciones. */
export interface Evaluador {
  id: string
  nombre: string
}

/** Hoy en `YYYY-MM-DD`, en la zona de la persona (no en UTC). */
export function hoyIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * ¿El día calza con el historial? SÓLO si TODAS las sucursales
 * planificadas tienen su evaluación ese día: si falta una, el día no
 * calza y hay que justificar.
 *
 * Sin sucursales planificadas nunca calza — no hay nada que cruzar (y un
 * día sin evaluaciones tampoco, que es justo lo que hay que justificar).
 */
export function coincideConHistorial(
  fecha: string,
  planificadas: PlanSucursal[],
  evaluaciones: EvaluacionDia[]
): boolean {
  if (!planificadas.length) return false
  return planificadas.every((s) =>
    evaluaciones.some((e) => e.fecha === fecha && e.sucursalId === s.sucursalId)
  )
}

/** El estado de un día, para pintarlo en la grilla. */
export type EstadoDia =
  | 'vacio'
  | 'evaluada'
  | 'porvenir'
  | 'coincide'
  | 'justificado'
  | 'pendiente'

/**
 * El estado de UN día de la grilla, en un solo lugar (antes estaba
 * repartido adentro del `map` del render, donde no se podía probar):
 *
 *   vacío       → ni plan ni evaluación.
 *   evaluada    → SIN plan, pero el historial SÍ registra evaluación ese
 *                 día: se pinta igual, para que se vea lo YA hecho.
 *   porvenir    → planificado y el DÍA AÚN NO LLEGÓ: amarillo. No se
 *                 cruza contra un historial que todavía no existe —se
 *                 cruza cuando el día llegue.
 *   coincide    → el día llegó y TODAS las sucursales calzan: verde.
 *   justificado → el día llegó, no calza, pero trae motivo.
 *   pendiente   → el día llegó, no calza y falta justificar: rojo.
 *
 * `hoy` es un `YYYY-MM-DD` que pasa la pantalla: con la fecha en mano la
 * función es pura y el test no depende del reloj.
 */
export function estadoDelDia(
  fecha: string,
  plan: PlanVisita | undefined,
  evaluaciones: EvaluacionDia[],
  hoy: string
): EstadoDia {
  if (!plan) {
    return evaluaciones.some((e) => e.fecha === fecha && e.sucursalId) ? 'evaluada' : 'vacio'
  }
  // EL DÍA AÚN NO LLEGÓ: amarillo, sin cruzar nada.
  if (fecha > hoy) return 'porvenir'
  if (coincideConHistorial(fecha, plan.sucursales, evaluaciones)) return 'coincide'
  return plan.motivo ? 'justificado' : 'pendiente'
}

/**
 * Las líneas de una celda de la grilla:
 *
 *  - `planificadas`: LAS SUCURSALES DEL PLAN, una por renglón —pueden
 *    ser varias en el mismo día—.
 *  - `evaluadas`: las del historial que NO están planificadas: el
 *    desfasaje (se fue a otra o no se fue a la planificada).
 *
 * Sin tope de líneas: si un día salieron cinco, se ven las cinco (la
 * celda crece; `min-h` es un piso, no un techo).
 */
export function lineasDeLaCelda(
  fecha: string,
  plan: PlanVisita | undefined,
  evaluaciones: EvaluacionDia[],
  nombres: Map<string, string>
): { planificadas: string[]; evaluadas: string[] } {
  const planificadas = new Set((plan?.sucursales ?? []).map((s) => s.sucursalId))
  const evaluadas = evaluaciones
    .filter((e) => e.fecha === fecha && e.sucursalId && !planificadas.has(e.sucursalId))
    .map((e) => (e.sucursalId ? (nombres.get(e.sucursalId) ?? 'Sucursal') : 'Sucursal'))

  return {
    planificadas: (plan?.sucursales ?? []).map((s) => s.sucursalNombre || '—'),
    evaluadas
  }
}

/**
 * Lo que hace falta para guardar un día: al menos una sucursal y, si no
 * calza, el motivo y el detalle. `null` = se puede guardar.
 */
export function errorDePlan(plan: PlanVisita, coincide: boolean): string | null {
  if (!plan.sucursales.length) return 'Elegí al menos una sucursal del día.'
  // Las HORAS no dependen del historial: un retorno anterior a la salida
  // es un error de la FORMA, pase lo que pase con el cruce. Se comparan
  // como texto porque `HH:MM` viene cero a la izquierda del input.
  if (plan.horaSalida && plan.horaRetorno && plan.horaRetorno < plan.horaSalida) {
    return 'La hora de retorno no puede ser anterior a la de salida.'
  }
  if (coincide) return null
  if (!plan.motivo) return 'Como no coincide con el historial, elegí un motivo.'
  if (!plan.detalle.trim()) return 'Contá qué se hizo ese día.'
  return null
}

/* --- LO QUE SE LEE --------------------------------------------------- */

type FilaPlan = {
  fecha: string
  /** Postgres devuelve `time` como `HH:MM:SS`; la pantalla usa `HH:MM`. */
  hora_salida: string | null
  hora_retorno: string | null
  motivo: MotivoVisita | null
  detalle: string
  sucursales:
    | {
        sucursal_id: string
        sucursal_nombre: string
        evaluadores: string[] | null
        evaluadores_nombres: string[] | null
      }[]
    | null
}

/** `14:30:00` (lo que devuelve la base) → `14:30` (lo que usa el input). */
function hora(iso: string | null): string | null {
  return iso ? iso.slice(0, 5) : null
}

/**
 * Todos los días planificados con SUS sucursales y evaluadores, del más
 * reciente al más viejo. Va con el `join` de PostgREST (`sucursales:`),
 * que sigue la clave foránea `fecha → visita_plan.fecha`.
 */
export async function listarPlanVisitas(): Promise<PlanVisita[]> {
  const { data, error } = await supabase
    .from('visita_plan')
    .select(
      'fecha, hora_salida, hora_retorno, motivo, detalle, sucursales:visita_plan_sucursal(sucursal_id, sucursal_nombre, evaluadores, evaluadores_nombres)'
    )
    .order('fecha', { ascending: false })
  if (error) throw error
  return (data ?? []).map((f) => {
    const fila = f as FilaPlan
    return {
      fecha: String(fila.fecha),
      horaSalida: hora(fila.hora_salida),
      horaRetorno: hora(fila.hora_retorno),
      sucursales: (fila.sucursales ?? []).map((s) => {
        const ids = s.evaluadores ?? []
        const nombres = s.evaluadores_nombres ?? []
        return {
          sucursalId: s.sucursal_id,
          sucursalNombre: s.sucursal_nombre,
          // Los DOS arreglos van juntos y en el MISMO orden: si un nombre
          // falta (fila vieja, o se borró la persona), se muestra «Sin
          // nombre» en vez de cortar la lista.
          evaluadores: ids.map((id, i) => ({ id, nombre: nombres[i] ?? 'Sin nombre' }))
        }
      }),
      motivo: fila.motivo,
      detalle: fila.detalle
    }
  })
}

/**
 * Las evaluaciones de un rango: sólo FECHA y SUCURSAL, que es lo que
 * compara el calendario. La RLS (`puede_ver_evaluacion`) decide qué ve
 * cada quien — es el MISMO filtro con el que mira el historial.
 */
export async function listarEvaluacionesDia(desde: string, hasta: string): Promise<EvaluacionDia[]> {
  const { data, error } = await supabase
    .from('evaluaciones')
    .select('fecha, sucursal_id')
    .gte('fecha', desde)
    .lte('fecha', hasta)
  if (error) throw error
  return (data ?? []).map((f) => ({
    fecha: String(f.fecha),
    sucursalId: (f as { sucursal_id: string | null }).sucursal_id
  }))
}

/**
 * Los EVALUADORES: los roles que pueden crear una evaluación (EVALUADOR y
 * LÍDER —los mismos del `insert` de `evaluaciones`), activos.
 */
export async function listarEvaluadores(): Promise<Evaluador[]> {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, nombre, usuario, rol')
    .in('rol', ['EVALUADOR', 'LIDER'])
    .eq('activo', true)
    .order('nombre')
  if (error) throw error
  return (data ?? []).map((p) => {
    const fila = p as { id: string; nombre: string | null; usuario: string | null }
    return { id: fila.id, nombre: fila.nombre || fila.usuario || 'Sin nombre' }
  })
}

/**
 * Crea o reemplaza el día.
 *
 * Van DOS pasos y en ESTE orden: primero se guardan las sucursales de la
 * lista (upsert por fecha+sucursal) y recién después se quitan las que ya
 * no están. Al revés, un fallo en el medio dejaría el día sin sus
 * sucursales —así, lo peor que puede pasar es sobrar una.
 */
export async function guardarPlanVisita(plan: PlanVisita): Promise<void> {
  const dia = {
    fecha: plan.fecha,
    // `HH:MM`, que es lo que trae el input; la base lo guarda como `time`.
    hora_salida: plan.horaSalida || null,
    hora_retorno: plan.horaRetorno || null,
    motivo: plan.motivo,
    detalle: plan.detalle.trim()
  }
  const { error } = await supabase.from('visita_plan').upsert(dia, { onConflict: 'fecha' })
  if (error) throw error

  for (const s of plan.sucursales) {
    const { error: e } = await supabase.from('visita_plan_sucursal').upsert(
      {
        fecha: plan.fecha,
        sucursal_id: s.sucursalId,
        sucursal_nombre: s.sucursalNombre,
        // Los DOS arreglos, en el MISMO orden: ids y nombres.
        evaluadores: s.evaluadores.map((v) => v.id),
        evaluadores_nombres: s.evaluadores.map((v) => v.nombre)
      },
      { onConflict: 'fecha,sucursal_id' }
    )
    if (e) throw e
  }

  const ids = plan.sucursales.map((s) => `"${s.sucursalId}"`)
  let q = supabase.from('visita_plan_sucursal').delete().eq('fecha', plan.fecha)
  // Sólo las que NO están en la lista (si la lista está vacía, se van todas).
  if (ids.length) q = q.not('sucursal_id', 'in', `(${ids.join(',')})`)
  const { error: quitar } = await q
  if (quitar) throw quitar
}

/** Quita un día del calendario (sus sucursales se van en cascada). */
export async function borrarPlanVisita(fecha: string): Promise<void> {
  const { error } = await supabase.from('visita_plan').delete().eq('fecha', fecha)
  if (error) throw error
}
