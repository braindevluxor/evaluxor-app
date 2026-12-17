import { supabase } from '../supabase'

/**
 * PLANIFICADOR DE VISITAS
 * -----------------------
 * Un registro por DÍA con la sucursal que se visitó (o la que estaba
 * planificada) y, cuando NO coincide con la que figura en el HISTORIAL de
 * evaluaciones de esa fecha, la justificación: el motivo fijo (que trae el
 * INCUMPLIMIENTO DE TRANSPORTE) y el detalle de qué se hizo ese día.
 *
 * LA COMPARACIÓN NO SE GUARDA: se calcula contra `evaluaciones` al pintar,
 * así que si la evaluación se carga después de planificar el día se
 * recalcula solo —un «coincide» guardado sería una mentira con fecha.
 *
 * Los cálculos (`coincideConHistorial`, `errorDePlan`) son PUROS y están
 * probados en `visitas.test.ts`.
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

/** Un día del calendario. */
export interface PlanVisita {
  /** `YYYY-MM-DD` — es la clave de la tabla. */
  fecha: string
  sucursalId: string | null
  /** Denormalizado: la lista se pinta sin joinar. */
  sucursalNombre: string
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

/** Hoy en `YYYY-MM-DD`, en la zona de la persona (no en UTC). */
export function hoyIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * ¿El día coincide con el historial? SÓLO si hay una evaluación de ESA
 * sucursal en ESA fecha.
 *
 * Si no hay ninguna evaluación ese día tampoco coincide: el día sin
 * respaldo es exactamente lo que hay que justificar («¿por qué no se
 * evaluó nada?» — a veces, porque no se visitó).
 */
export function coincideConHistorial(
  plan: { fecha: string; sucursalId: string | null },
  evaluaciones: EvaluacionDia[]
): boolean {
  if (!plan.sucursalId) return false
  return evaluaciones.some((e) => e.fecha === plan.fecha && e.sucursalId === plan.sucursalId)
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
 *   coincide    → el día llegó y calza con el historial: verde.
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
  if (coincideConHistorial(plan, evaluaciones)) return 'coincide'
  return plan.motivo ? 'justificado' : 'pendiente'
}

/**
 * Las líneas de una celda de la grilla:
 *
 *  - `principal`: la SUCURSAL PLANIFICADA, si la hay (una sola línea).
 *  - `evaluadas`: las del historial, **UNA DEBAJO DE LA OTRA** —pueden
 *    ser varias en el mismo día («Euromaxx Villas de Aragua» y «Círculo
 *    Militar»)—. Si hay plan, sólo las que NO son la planificada, para
 *    no repetir la misma sucursal en dos colores.
 *
 * Sin tope de líneas: si un día se evaluaron cinco, se ven las cinco
 * (la celda crece; `min-h` es un piso, no un techo).
 */
export function lineasDeLaCelda(
  fecha: string,
  plan: PlanVisita | undefined,
  evaluaciones: EvaluacionDia[],
  nombres: Map<string, string>
): { principal: string; evaluadas: string[] } {
  const todas = evaluaciones
    .filter((e) => e.fecha === fecha && e.sucursalId)
    .map((e) => (e.sucursalId ? (nombres.get(e.sucursalId) ?? 'Sucursal') : 'Sucursal'))

  const principal = plan ? plan.sucursalNombre || '—' : ''
  const evaluadas = plan ? todas.filter((n) => n !== plan.sucursalNombre) : todas
  return { principal, evaluadas }
}

/**
 * Lo que hace falta para guardar un día. Si no coincide, el motivo y el
 * detalle son OBLIGATORIOS — `null` = se puede guardar.
 */
export function errorDePlan(plan: PlanVisita, coincide: boolean): string | null {
  if (!plan.sucursalId) return 'Elegí la sucursal del día.'
  if (coincide) return null
  if (!plan.motivo) return 'Como no coincide con el historial, elegí un motivo.'
  if (!plan.detalle.trim()) return 'Contá qué se hizo ese día.'
  return null
}

type FilaPlan = {
  fecha: string
  sucursal_id: string | null
  sucursal_nombre: string
  motivo: MotivoVisita | null
  detalle: string
}

/** Todos los días planificados, del más reciente al más viejo. */
export async function listarPlanVisitas(): Promise<PlanVisita[]> {
  const { data, error } = await supabase
    .from('visita_plan')
    .select('fecha, sucursal_id, sucursal_nombre, motivo, detalle')
    .order('fecha', { ascending: false })
  if (error) throw error
  return (data ?? []).map((f) => {
    const fila = f as FilaPlan
    return {
      fecha: String(fila.fecha),
      sucursalId: fila.sucursal_id,
      sucursalNombre: fila.sucursal_nombre,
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

/** Crea o reemplaza el día (la fecha es la clave: un planificador, no una lista). */
export async function guardarPlanVisita(plan: PlanVisita): Promise<void> {
  const { error } = await supabase.from('visita_plan').upsert(
    {
      fecha: plan.fecha,
      sucursal_id: plan.sucursalId,
      sucursal_nombre: plan.sucursalNombre,
      motivo: plan.motivo,
      detalle: plan.detalle.trim()
    },
    { onConflict: 'fecha' }
  )
  if (error) throw error
}

/** Quita un día del calendario. */
export async function borrarPlanVisita(fecha: string): Promise<void> {
  const { error } = await supabase.from('visita_plan').delete().eq('fecha', fecha)
  if (error) throw error
}
