import { useCallback, useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, ChevronLeft, ChevronRight, Clock, FileDown, Trash2 } from 'lucide-react'
import {
  MOTIVOS_VISITA,
  borrarPlanVisita,
  coincideConHistorial,
  errorDePlan,
  estadoDelDia,
  guardarPlanVisita,
  hoyIso,
  lineasDeLaCelda,
  listarEvaluacionesDia,
  listarEvaluadores,
  listarPlanVisitas,
  type EstadoDia,
  type EvaluacionDia,
  type Evaluador,
  type MotivoVisita,
  type PlanSucursal,
  type PlanVisita
} from '../../lib/data/visitas'
import { sucursalesActivas, type SucursalMenu } from '../../lib/data/menuSucursal'
import { avisar } from '../../lib/aviso'
import { Button, Field, Input, Select, SkeletonFilas, Textarea } from '../../components/ui'
import { PortalCabecera } from '../../components/PortalCabecera'
import {
  descargarPlanificacionVisitas,
  filasPlanificacion
} from '../../lib/pdf/planificacionVisitas'

const MESES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre'
]

/**
 * Los días del mes como `YYYY-MM-DD`, empezando el lunes (el `''` inicial
 * son los huecos de la primera semana). Va acá y no importado: es media
 * docena de líneas y así el planificador no se cuelga de otro módulo.
 */
function diasDelMes(anio: number, mes: number): string[] {
  const primero = new Date(anio, mes, 1)
  const desdeLunes = (primero.getDay() + 6) % 7
  const ultimo = new Date(anio, mes + 1, 0).getDate()
  const salida: string[] = []
  for (let i = 0; i < desdeLunes; i++) salida.push('')
  for (let d = 1; d <= ultimo; d++) {
    salida.push(`${anio}-${String(mes + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
  }
  return salida
}

/** 'YYYY-MM-DD' → '05/12/2026'. */
function fechaCorta(iso: string): string {
  const [anio, mes, dia] = iso.split('-')
  if (!anio || !mes || !dia) return '—'
  return `${dia}/${mes}/${anio}`
}

/** El borde y fondo de cada estado de la grilla. */
const CLASE_ESTADO: Record<EstadoDia, string> = {
  vacio: 'border-slate-200 bg-white hover:bg-slate-50',
  evaluada: 'border-sky-300 bg-sky-50 hover:bg-sky-100',
  // AMARILLO = el día AÚN NO LLEGÓ: todavía no se cruza nada.
  porvenir: 'border-amber-300 bg-amber-50 hover:bg-amber-100',
  coincide: 'border-emerald-300 bg-emerald-50 hover:bg-emerald-100',
  // ROJO = el día llegó y no calza. Con o sin justificación el fondo es
  // el mismo; lo que los distingue es el rótulo de abajo.
  justificado: 'border-red-300 bg-red-50 hover:bg-red-100',
  pendiente: 'border-red-300 bg-red-50 hover:bg-red-100'
}

/** El rótulo chico dentro de la celda (vacío = no se pinta). */
const ETIQUETA_ESTADO: Record<EstadoDia, string> = {
  vacio: '',
  evaluada: 'Evaluada',
  porvenir: 'Por venir',
  coincide: 'Coincide',
  justificado: 'Justificado',
  pendiente: 'Justificar'
}

/** El color del rótulo: la escala que `.dark` reescribe. */
const COLOR_ESTADO: Record<EstadoDia, string> = {
  vacio: '',
  evaluada: 'var(--color-sky-700)',
  porvenir: 'var(--color-amber-700)',
  coincide: 'var(--color-green-700)',
  justificado: 'var(--color-red-700)',
  pendiente: 'var(--color-red-700)'
}

/**
 * PLANIFICADOR DE VISITAS
 * -----------------------
 * Calendario de un mes: cada día se planifica con SU sucursal y la
 * pantalla marca contra el HISTORIAL de evaluaciones de esa fecha si
 * coincide. Si NO coincide, el día exige justificación: el motivo fijo
 * (con el INCUMPLIMIENTO DE TRANSPORTE) y el detalle de qué se hizo.
 *
 * La comparación se recalcula al pintar (nunca se guarda): si la
 * evaluación se carga después de planificar, el día se corrige solo.
 */
export function PlanificadorVisitas() {
  const [planes, setPlanes] = useState<PlanVisita[]>([])
  const [evaluaciones, setEvaluaciones] = useState<EvaluacionDia[]>([])
  const [sucursales, setSucursales] = useState<SucursalMenu[]>([])
  const [evaluadores, setEvaluadores] = useState<Evaluador[]>([])
  const [cargando, setCargando] = useState(true)
  const [mes, setMes] = useState(() => {
    const d = new Date()
    return { anio: d.getFullYear(), mes: d.getMonth() }
  })
  const [dia, setDia] = useState(hoyIso())
  // HOY en `YYYY-MM-DD`: decide si un día planificado ya se puede cruzar
  // (llegó) o sigue en amarillo (no llegó). Se cuenta una vez acá para
  // no llamar al reloj en cada celda.
  const hoy = hoyIso()

  // El plan entero se lee una vez (es una tabla chica); las evaluaciones
  // cambian con el mes visible, porque es contra lo que se compara.
  const cargarPlan = useCallback(async () => {
    try {
      setPlanes(await listarPlanVisitas())
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo cargar el plan.', 'error')
    } finally {
      setCargando(false)
    }
  }, [])

  const cargarEvaluaciones = useCallback(async () => {
    // Se limpia ANTES de pedir: hasta que lleguen las nuevas, en la
    // grilla se mirarían las del mes ANTERIOR contra el mes que se está
    // viendo —y si la llamada falla, quedarían para siempre.
    setEvaluaciones([])
    const m = String(mes.mes + 1).padStart(2, '0')
    const ultimo = new Date(mes.anio, mes.mes + 1, 0).getDate()
    try {
      setEvaluaciones(
        await listarEvaluacionesDia(`${mes.anio}-${m}-01`, `${mes.anio}-${m}-${String(ultimo).padStart(2, '0')}`)
      )
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo leer el historial.', 'error')
    }
  }, [mes])

  useEffect(() => {
    void cargarPlan()
  }, [cargarPlan])

  useEffect(() => {
    void cargarEvaluaciones()
  }, [cargarEvaluaciones])

  useEffect(() => {
    let vivo = true
    void (async () => {
      try {
        // Las sucursales (para elegir) y los EVALUADORES (para asignar a
        // cada una): se piden juntas, que es lo mismo que tarda una.
        const [lista, gente] = await Promise.all([sucursalesActivas(), listarEvaluadores()])
        if (!vivo) return
        setSucursales(lista)
        setEvaluadores(gente)
      } catch {
        if (!vivo) return
        setSucursales([])
        setEvaluadores([])
      }
    })()
    return () => {
      vivo = false
    }
  }, [])

  const porFecha = useMemo(() => new Map(planes.map((p) => [p.fecha, p])), [planes])
  const dias = useMemo(() => diasDelMes(mes.anio, mes.mes), [mes])
  // id → nombre, para pintar las SUCURSALES EVALUADAS del día (en una
  // misma fecha pueden ser varias).
  const nombres = useMemo(() => new Map(sucursales.map((s) => [s.id, s.nombre])), [sucursales])
  const planDelDia = porFecha.get(dia) ?? {
    fecha: dia,
    horaSalida: null,
    horaRetorno: null,
    sucursales: [],
    motivo: null,
    detalle: ''
  }

  // El resumen es DEL MES VISIBLE: las evaluaciones que se cargaron son
  // las de este mes, y comparar planes de otros meses contra éstas sería
  // mentir con las cuentas.
  const prefijo = `${mes.anio}-${String(mes.mes + 1).padStart(2, '0')}-`
  const delMes = planes.filter((p) => p.fecha.startsWith(prefijo))
  // Los DÍAS QUE YA LLEGARON: el futuro no se cruza todavía, así que
  // tampoco cuenta como «sin justificar» —no se puede justificar el
  // mañana—. Sin este corte, el resumen mezclaría lo hecho con lo que
  // todavía ni pasó.
  const llegados = delMes.filter((p) => p.fecha <= hoy)
  const porVenir = delMes.length - llegados.length
  const coinciden = delMes.filter((p) =>
    coincideConHistorial(p.fecha, p.sucursales, evaluaciones)
  ).length
  const justificados = llegados.filter(
    (p) => !coincideConHistorial(p.fecha, p.sucursales, evaluaciones) && !!p.motivo
  ).length
  const sinJustificar = llegados.filter(
    (p) => !coincideConHistorial(p.fecha, p.sucursales, evaluaciones) && !p.motivo
  ).length

  // LA AGENDA DEL MES, al costado: los días con ALGO (plan o evaluación),
  // en orden. Llena el hueco que quedaba debajo del editor y sirve para
  // saltar de un día a otro sin recorrer la grilla.
  const agenda = [...new Set([
    ...delMes.map((p) => p.fecha),
    ...evaluaciones.filter((e) => e.sucursalId).map((e) => e.fecha)
  ])]
    .filter((f) => f.startsWith(prefijo))
    .sort()
    .map((fecha) => ({ fecha, plan: porFecha.get(fecha) }))

  /** El PDF del mes visible: una fila por sucursal, con su evaluador. */
  const descargar = async () => {
    try {
      await descargarPlanificacionVisitas({
        mes: `${MESES[mes.mes]} ${mes.anio}`,
        generado: hoy,
        filas: filasPlanificacion(delMes)
      })
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudo generar el PDF.', 'error')
    }
  }

  const cambiarMes = (paso: number) => {
    const destino = new Date(mes.anio, mes.mes + paso, 1)
    setMes({ anio: destino.getFullYear(), mes: destino.getMonth() })
  }

  if (cargando) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <SkeletonFilas n={6} />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      {/* DESCARGA: el PDF del mes visible, para mandarlo por correo
          (los analistas, Gerencia de Talento Humano y Coordinación de
          Transporte). Va en la barra, como las demás acciones. */}
      <PortalCabecera>
        <Button
          onClick={() => void descargar()}
          title="Descargar la planificación de este mes en PDF"
        >
          <FileDown className="h-4 w-4" />
          <span className="hidden sm:inline">Descargar</span>
        </Button>
      </PortalCabecera>

      {/* EL RESUMEN DEL MES: cuántos días hay, cuántos calzan con el
          historial y cuántos siguen SIN justificar — que es lo que hay
          que mover. */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Días planificados
          </p>
          <p className="mt-1 text-3xl font-black tabular-nums text-slate-900">{delMes.length}</p>
        </div>
        {/* EL FUTURO VA APARTE: todavía no se cruzó nada, así que no
            puede ni coincidir ni faltarle justificación. */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Por venir</p>
          <p className="mt-1 text-3xl font-black tabular-nums text-amber-700">{porVenir}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Coinciden con el historial
          </p>
          <p className="mt-1 text-3xl font-black tabular-nums text-green-700">{coinciden}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Justificados
          </p>
          <p className="mt-1 text-3xl font-black tabular-nums text-slate-900">{justificados}</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Sin justificar
          </p>
          <p
            className={`mt-1 text-3xl font-black tabular-nums ${
              sinJustificar > 0 ? 'text-red-600' : 'text-slate-700'
            }`}
          >
            {sinJustificar}
          </p>
        </div>
      </div>

      <div className="grid gap-3 lg:grid-cols-3">
        {/* LA GRILLA DEL MES. */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm lg:col-span-2">
          <div className="mb-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => cambiarMes(-1)}
              aria-label="Mes anterior"
              className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <h2 className="text-sm font-extrabold text-slate-900">
              {MESES[mes.mes]} {mes.anio}
            </h2>
            <button
              type="button"
              onClick={() => cambiarMes(1)}
              aria-label="Mes siguiente"
              className="grid h-9 w-9 place-items-center rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold uppercase text-slate-400">
            {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d, i) => (
              <span key={`${d}-${i}`}>{d}</span>
            ))}
          </div>

          <div className="mt-1 grid grid-cols-7 gap-1">
            {dias.map((fecha, i) => {
              if (!fecha) return <span key={`vacio-${i}`} />
              const plan = porFecha.get(fecha)
              const estado = estadoDelDia(fecha, plan, evaluaciones, hoy)
              const seleccionado = fecha === dia
              const esHoy = fecha === hoy
              // Pueden ser VARIAS las sucursales del día: la capa de datos
              // devuelve el plan como RENGLONES y las evaluadas aparte.
              const { planificadas, evaluadas } = lineasDeLaCelda(
                fecha,
                plan,
                evaluaciones,
                nombres
              )
              return (
                <button
                  key={fecha}
                  type="button"
                  onClick={() => setDia(fecha)}
                  aria-label={`Día ${fecha}`}
                  aria-pressed={seleccionado}
                  className={`min-h-[74px] rounded-xl border p-1 text-left transition-colors cursor-pointer ${CLASE_ESTADO[estado]} ${
                    seleccionado ? 'ring-2 ring-primary ring-inset' : ''
                  } ${esHoy && !seleccionado ? 'ring-2 ring-slate-400 ring-inset' : ''}`}
                >
                  <span
                    className={`block text-xs font-bold ${
                      esHoy ? 'text-primary-700' : 'text-slate-700'
                    }`}
                  >
                    {Number(fecha.slice(8))}
                  </span>
                  {planificadas.length || evaluadas.length || estado !== 'vacio' ? (
                    <>
                      {planificadas.map((n, i) => (
                        <span
                          key={`p-${n}-${i}`}
                          className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold text-slate-600"
                        >
                          <span className="truncate" title={n}>
                            {n}
                          </span>
                        </span>
                      ))}
                      {/* Lo evaluado, UNA SUCURSAL DEBAJO DE LA OTRA: en un
                          mismo día pueden ser varias («Euromaxx Villas de
                          Aragua» y «Círculo Militar»). Si hay plan, sólo
                          las que NO son la planificada —si no, la misma
                          sucursal saldría dos veces en dos colores—. */}
                      {evaluadas.map((n, i) => (
                        <span
                          key={`${n}-${i}`}
                          className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold text-sky-700"
                        >
                          <span className="truncate" title={n}>
                            {n}
                          </span>
                        </span>
                      ))}
                      <span
                        className="mt-0.5 flex items-center gap-0.5 text-[10px] font-bold"
                        style={{ color: COLOR_ESTADO[estado] }}
                      >
                        {estado === 'coincide' || estado === 'evaluada' ? (
                          <Check className="h-3 w-3" aria-hidden="true" />
                        ) : estado === 'pendiente' || estado === 'justificado' ? (
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        ) : null}
                        {ETIQUETA_ESTADO[estado]}
                      </span>
                    </>
                  ) : null}
                </button>
              )
            })}
          </div>

          <p className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-sky-500" /> evaluada en el historial
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> por venir (el día no llegó)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> llegó y coincide
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-red-500" /> llegó y no coincide
            </span>
          </p>
        </section>

        {/* EL DÍA ELEGIDO: la sucursal y, si no calza, la justificación. */}
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-extrabold text-slate-900">{fechaCorta(dia)}</h2>
          {/* `key` = el día: al cambiar, React DESMONTA el editor y sus
              estados arrancan de cero con el plan de ese día — sin ésto,
              los campos seguirían con lo que se había escrito en el
              día anterior. */}
          <DiaEditor
            key={dia}
            plan={planDelDia}
            hoy={hoy}
            evaluaciones={evaluaciones}
            sucursales={sucursales}
            evaluadores={evaluadores}
            onGuardar={async (p) => {
              try {
                await guardarPlanVisita(p)
                avisar(`Día ${fechaCorta(p.fecha)} guardado.`)
                await cargarPlan()
              } catch (e) {
                avisar(e instanceof Error ? e.message : 'No se pudo guardar el día.', 'error')
              }
            }}
            onBorrar={async (fecha) => {
              try {
                await borrarPlanVisita(fecha)
                avisar('Día quitado del calendario.')
                await cargarPlan()
              } catch (e) {
                avisar(e instanceof Error ? e.message : 'No se pudo quitar el día.', 'error')
              }
            }}
          />

          {/* LA AGENDA DEL MES: los días con algo, uno bajo otro, con su
              color. Clic = se abre ese día en el editor de arriba. */}
          <div className="mt-4 border-t border-slate-100 pt-3">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              {`Agenda de ${MESES[mes.mes]}`}
            </h3>
            {agenda.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                Este mes todavía no tiene nada planificado ni evaluado.
              </p>
            ) : (
              <ul className="mt-2 space-y-0.5">
                {agenda.map(({ fecha, plan }) => {
                  const estado = estadoDelDia(fecha, plan, evaluaciones, hoy)
                  // Las MISMAS líneas que la celda de la grilla: la
                  // planificada arriba y, debajo, CADA evaluada — un mismo
                  // día pueden traer varias («IPSFA, Santa Rita y La
                  // Mora»), que antes no entraban acá.
                  const { planificadas, evaluadas } = lineasDeLaCelda(
                    fecha,
                    plan,
                    evaluaciones,
                    nombres
                  )
                  const lineas = [
                    ...planificadas.map((n) => ({ texto: n, celeste: false })),
                    ...evaluadas.map((n) => ({ texto: n, celeste: true }))
                  ]
                  return (
                    <li key={fecha}>
                      <button
                        type="button"
                        onClick={() => setDia(fecha)}
                        aria-pressed={fecha === dia}
                        className={`flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                          fecha === dia ? 'bg-primary-50' : 'hover:bg-slate-50'
                        }`}
                      >
                        {/* LA FECHA: `w-12` (48px) NO le entraba a
                            `08/12/2026` (~65px) y, con `shrink-0`, no se
                            achicaba: se desbordaba de su caja y pisaba el
                            nombre de la sucursal. */}
                        <span className="w-20 shrink-0 pt-0.5 font-bold tabular-nums text-slate-600">
                          {fechaCorta(fecha)}
                        </span>
                        <span className="min-w-0 flex-1">
                          {lineas.map((l, i) => (
                            <span
                              key={`${l.texto}-${i}`}
                              className={`block truncate ${
                                l.celeste ? 'text-sky-700' : 'text-slate-700'
                              }`}
                            >
                              {l.texto}
                            </span>
                          ))}
                        </span>
                        <span
                          className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ background: COLOR_ESTADO[estado] }}
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

/**
 * EL EDITOR DE UN DÍA: la sucursal y, sólo si NO calza con el historial,
 * la justificación. Vive aparte con `key` en el día, para que sus estados
 * no se filen de un día a otro.
 */
function DiaEditor({
  plan,
  hoy,
  evaluaciones,
  sucursales,
  evaluadores,
  onGuardar,
  onBorrar
}: {
  plan: PlanVisita
  hoy: string
  evaluaciones: EvaluacionDia[]
  sucursales: SucursalMenu[]
  evaluadores: Evaluador[]
  onGuardar: (p: PlanVisita) => Promise<void>
  onBorrar: (fecha: string) => Promise<void>
}) {
  // LAS SUCURSALES DEL DÍA: pueden ser VARIAS y cada una con SU
  // evaluador. Se editan como una lista, no como un campo.
  const [elegidas, setElegidas] = useState<PlanSucursal[]>(plan.sucursales)
  const [horaSalida, setHoraSalida] = useState(plan.horaSalida ?? '')
  const [horaRetorno, setHoraRetorno] = useState(plan.horaRetorno ?? '')
  const [motivo, setMotivo] = useState<MotivoVisita | null>(plan.motivo)
  const [detalle, setDetalle] = useState(plan.detalle)
  const [guardando, setGuardando] = useState(false)
  const [borrando, setBorrando] = useState(false)
  /** La sucursal que se está por AGREGAR (se vacía al agregarla). */
  const [nueva, setNueva] = useState('')

  const armado: PlanVisita = {
    ...plan,
    // `HH:MM` (lo del input) o null si quedó vacío.
    horaSalida: horaSalida || null,
    horaRetorno: horaRetorno || null,
    sucursales: elegidas,
    motivo,
    detalle
  }
  // Se recalcula con lo que está SELECCIONADO ahora: si cambiás las
  // sucursales, cambia la respuesta del historial.
  const coincide = coincideConHistorial(plan.fecha, elegidas, evaluaciones)
  // EL DÍA AÚN NO LLEGÓ: todavía no se cruza nada y NO se le puede pedir
  // justificación al mañana —marcar «Túcases para mañana» es
  // exactamente lo que hace falta—. Se pasa como si calzara para que
  // `errorDePlan` no pida motivo ni detalle.
  const esFuturo = plan.fecha > hoy
  const error = errorDePlan(armado, coincide || esFuturo)
  const yaGuardado = plan.sucursales.length > 0

  // Las que todavía no están en el día: de ahí sale el selector de «Agregar».
  const disponibles = sucursales.filter((s) => !elegidas.some((e) => e.sucursalId === s.id))

  const agregar = () => {
    const s = sucursales.find((x) => x.id === nueva)
    if (!s) return
    setElegidas((lista) => [
      ...lista,
      { sucursalId: s.id, sucursalNombre: s.nombre, evaluadores: [] }
    ])
    setNueva('')
  }

  const quitar = (sucursalId: string) =>
    setElegidas((lista) => lista.filter((e) => e.sucursalId !== sucursalId))

  /** Suma o saca un evaluador de ESA sucursal: pueden ir VARIOS. */
  const alternarEvaluador = (sucursalId: string, id: string, nombre: string) =>
    setElegidas((lista) =>
      lista.map((e) => {
        if (e.sucursalId !== sucursalId) return e
        const activo = e.evaluadores.some((x) => x.id === id)
        return {
          ...e,
          evaluadores: activo
            ? e.evaluadores.filter((x) => x.id !== id)
            : [...e.evaluadores, { id, nombre }]
        }
      })
    )

  // Qué registró el historial ESE día (para que la justificación se apoye
  // en el dato y no en la memoria).
  const eseDia = evaluaciones
    .filter((e) => e.fecha === plan.fecha && e.sucursalId)
    .map((e) => sucursales.find((s) => s.id === e.sucursalId)?.nombre ?? 'Sucursal')

  const guardar = async () => {
    if (error) {
      avisar(error, 'error')
      return
    }
    setGuardando(true)
    try {
      await onGuardar(armado)
    } finally {
      setGuardando(false)
    }
  }

  // Mismo motivo que `guardando`: mientras borra, el botón queda apagado
  // —sin ésto, dos toques rápidos mandarían dos DELETE.
  const borrar = async () => {
    setBorrando(true)
    try {
      await onBorrar(plan.fecha)
    } finally {
      setBorrando(false)
    }
  }

  return (
    <div className="mt-3 space-y-3">
      {/* EL HISTORIAL DEL DÍA, SIEMPRE: es el dato contra el que se juzga
          todo lo demás. Antes sólo aparecía después de elegir una
          sucursal —un día ya evaluado ni se enteraba uno. */}
      {eseDia.length ? (
        <p className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800">
          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {`El historial registra: ${eseDia.join(', ')}.`}
        </p>
      ) : (
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
          Ese día no hay evaluaciones registradas.
        </p>
      )}

      {/* LAS SUCURSALES DEL DÍA: pueden ser VARIAS —un mismo día se
          recorren dos o tres tiendas— y cada una va con SU evaluador. */}
      <div>
        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
          Sucursales del día
        </p>
        {elegidas.length === 0 ? (
          <p className="mt-1 text-xs text-slate-500">
            Todavía no agregaste ninguna: usá el selector de abajo.
          </p>
        ) : (
          <ul className="mt-1 space-y-1.5">
            {elegidas.map((e) => (
              <li key={e.sucursalId} className="rounded-xl border border-slate-200 p-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-xs font-bold text-slate-800">
                    {e.sucursalNombre}
                  </span>
                  <button
                    type="button"
                    onClick={() => quitar(e.sucursalId)}
                    aria-label={`Quitar ${e.sucursalNombre}`}
                    className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {/* LOS EVALUADORES DE ESA SUCURSAL: pueden ser VARIOS —
                    se marcan como CHIPS (clic = entra, clic = sale). Un
                    `<select>` sólo dejaba elegir UNO, y un mismo día van
                    varios a la misma tienda. */}
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {evaluadores.length === 0 ? (
                    <p className="text-[11px] text-slate-400">
                      No hay evaluadores cargados en el sistema.
                    </p>
                  ) : (
                    evaluadores.map((v) => {
                      const activo = e.evaluadores.some((x) => x.id === v.id)
                      return (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => alternarEvaluador(e.sucursalId, v.id, v.nombre)}
                          aria-pressed={activo}
                          title={activo ? `Quitar a ${v.nombre}` : `Sumar a ${v.nombre}`}
                          className={`rounded-full px-2 py-1 text-[11px] font-bold transition-colors ${
                            activo
                              ? 'bg-primary text-white'
                              : 'border border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {v.nombre}
                        </button>
                      )
                    })
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* AGREGAR OTRA: sólo las que todavía no están en el día. */}
      {disponibles.length ? (
        <div className="flex gap-2">
          <Select
            value={nueva}
            onChange={(ev) => setNueva(ev.target.value)}
            aria-label="Sucursal para agregar"
            className="flex-1"
          >
            <option value="">— Elegí una sucursal —</option>
            {disponibles.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </Select>
          <Button onClick={agregar} disabled={!nueva}>
            Agregar
          </Button>
        </div>
      ) : null}

      {/* LAS HORAS DEL DÍA: cuándo se salió a recorrer y cuándo se
          volvió a la sucursal. Son del DÍA, no de cada sucursal — van
          juntas en una fila, con el «Hasta» cruzado para que no se
          pueda poner un retorno antes de la salida (y la base lo
          valida igual, con el check `visita_plan_horas`). */}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Hora de salida">
          <Input
            type="time"
            value={horaSalida}
            onChange={(e) => setHoraSalida(e.target.value)}
            aria-label="Hora de salida"
          />
        </Field>
        <Field label="Hora de retorno">
          <Input
            type="time"
            value={horaRetorno}
            onChange={(e) => setHoraRetorno(e.target.value)}
            min={horaSalida || undefined}
            aria-label="Hora de retorno"
          />
        </Field>
      </div>

      {/* EL VEREDICTO contra lo que dice el recuadro de arriba. */}
      {elegidas.length ? (
        esFuturo ? (
          <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
            <Clock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            El día aún no llegó: se cruza con el historial cuando se haga la evaluación.
          </p>
        ) : coincide ? (
          <p className="flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 px-3 py-2 text-xs font-semibold text-green-800">
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {`Coincide: ${elegidas.map((s) => s.sucursalNombre).join(', ')} ${
              elegidas.length === 1 ? 'figura' : 'figuran'
            } en el historial de ese día.`}
          </p>
        ) : (
          <p className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {`No coincide con el historial de ese día${
              elegidas.length > 1 ? ` (falta al menos una de las ${elegidas.length})` : ''
            }.`}
          </p>
        )
      ) : null}

      {/* LA JUSTIFICACIÓN: sólo cuando el día LLEGÓ y no calza —al
          futuro no se le pide nada todavía—, y es OBLIGATORIA. */}
      {elegidas.length && !coincide && !esFuturo ? (
        <>
          <Field label="Motivo" hint="Obligatorio: sin motivo no se guarda el día.">
            <Select
              value={motivo ?? ''}
              onChange={(e) => setMotivo((e.target.value || null) as MotivoVisita | null)}
              aria-label="Motivo por el que no coincide"
            >
              <option value="">— Elegí un motivo —</option>
              {MOTIVOS_VISITA.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label="Qué se hizo ese día"
            hint="Obligatorio junto al motivo: qué se visitó o por qué no se pudo."
          >
            <Textarea
              rows={3}
              value={detalle}
              onChange={(e) => setDetalle(e.target.value)}
              placeholder="Ej. Se visitó la sucursal Norte en lugar de la planificada; la camioneta estaba en mantenimiento."
              aria-label="Qué se hizo ese día"
            />
          </Field>
        </>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void guardar()} disabled={guardando}>
          {guardando ? 'Guardando…' : yaGuardado ? 'Guardar cambios' : 'Guardar día'}
        </Button>
        {yaGuardado ? (
          <Button variant="danger" onClick={() => void borrar()} disabled={borrando}>
            <Trash2 className="h-4 w-4" /> Quitar
          </Button>
        ) : null}
      </div>
      {!coincide &&
      elegidas.length &&
      error &&
      error !== 'Elegí al menos una sucursal del día.' ? (
        <p className="text-[11px] text-slate-400">{error}</p>
      ) : null}
    </div>
  )
}
