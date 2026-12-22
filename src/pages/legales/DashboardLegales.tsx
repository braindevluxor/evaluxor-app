import { useCallback, useEffect, useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CalendarClock, CheckCircle2, FolderOpen, Hourglass, Layers } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts'
import {
  audienciasOrdenadas,
  casosPorMes,
  casosPorTipo,
  hoyIso,
  listarCasosLegales,
  resumenDeCasos,
  type CasoLegal
} from '../../lib/data/legales'
import { avisar } from '../../lib/aviso'
import { EmptyState, SkeletonFilas } from '../../components/ui'

/**
 * EL DASHBOARD DE LEGALES
 * -----------------------
 * La MISMA tabla de la lista (`legales_caso`), leída una vez y
 * REAGRUPADA por las funciones puras de la capa de datos — no hay RPC ni
 * SQL nuevo: el dashboard no inventa datos, los ordena.
 *
 * Va con el lenguaje visual del tablero de Métricas Dev: muro de cifras
 * de ESQUINAS RECTAS con la marca de agua del icono atrás, dona y barras
 * con las series por variable (`--serie-*`, que `.dark` reescribe) y
 * tinta de la escala (`--color-slate-*`), así el tablero entero se lee
 * en claro y en oscuro sin una sola clase `dark:`.
 */

/** 'YYYY-MM-DD' → '05/12/2026' (sin zona: es una fecha, no un instante). */
function fechaCorta(iso: string | null): string {
  if (!iso) return '—'
  const [anio, mes, dia] = iso.split('-')
  if (!anio || !mes || !dia) return '—'
  return `${dia}/${mes}/${anio}`
}

/** El tooltip va por TOKENS: `.dark` los reescribe y el recuadro sigue al tema. */
const estiloTooltip: CSSProperties = {
  borderRadius: 8,
  border: '1px solid var(--color-slate-200)',
  background: 'var(--color-slate-50)',
  color: 'var(--color-slate-900)',
  fontSize: 12,
  boxShadow: '0 4px 14px rgb(15 23 42 / 0.12)'
}

const MESES_CORTOS = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic'
]

/** `2026-12` → `dic 26`, para que el eje X quepa angosto. */
function etiquetaMes(mes: string): string {
  const [anio, m] = mes.split('-')
  const i = Number(m) - 1
  if (!anio || Number.isNaN(i) || !MESES_CORTOS[i]) return mes
  return `${MESES_CORTOS[i]} ${anio.slice(2)}`
}

/** La ficha del muro: etiqueta arriba, la CIFRA centrada y el icono de
 *  marca de agua por detrás (mismo dibujo que en Métricas Dev). */
function Ficha({
  rotulo,
  valor,
  icono: Icono,
  punto
}: {
  rotulo: string
  valor: number
  icono: typeof Layers
  /** Un puntito de color junto a la etiqueta, para marcar la alarma. */
  punto?: string
}) {
  return (
    <div className="relative flex flex-col overflow-hidden border border-slate-200/90 bg-white px-4 py-3 shadow-sm">
      <Icono
        aria-hidden="true"
        strokeWidth={1.25}
        className="pointer-events-none absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 text-slate-300"
      />
      <div className="relative flex min-h-0 flex-1 flex-col">
        <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
          {punto ? (
            <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: punto }} aria-hidden="true" />
          ) : null}
          {rotulo}
        </span>
        <div className="flex flex-1 items-center justify-center py-2">
          <p className="text-4xl font-black leading-none tracking-tight tabular-nums text-slate-900">{valor}</p>
        </div>
      </div>
    </div>
  )
}

/**
 * El MEDIO DIAL de «audiencias al día»: el % de las audiencias con fecha
 * que NO están vencidas. Dos arcos de SVG y nada más —el mismo dibujo que
 * el gauge de Métricas Dev—, pintados con tokens para que siga al tema.
 */
function Gauge({ valor, rotulo }: { valor: number; rotulo: string }) {
  const v = Math.min(100, Math.max(0, valor))
  const r = 52
  const cx = 70
  const cy = 64
  const largo = Math.PI * r
  const arco = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`
  return (
    <svg
      viewBox="0 0 140 84"
      className="w-full max-w-[190px]"
      role="img"
      aria-label={`${rotulo}: ${Math.round(v)}%`}
    >
      <path d={arco} fill="none" stroke="var(--color-slate-200)" strokeWidth={11} strokeLinecap="round" />
      <path
        d={arco}
        fill="none"
        stroke="var(--serie-primaria)"
        strokeWidth={11}
        strokeLinecap="round"
        strokeDasharray={`${(largo * v) / 100} ${largo}`}
      />
      <text
        x={cx}
        y={cy - 8}
        textAnchor="middle"
        fontSize={26}
        fontWeight={900}
        fill="var(--color-slate-900)"
        style={{ fontVariantNumeric: 'tabular-nums' }}
      >
        {Math.round(v)}%
      </text>
    </svg>
  )
}

export function DashboardLegales() {
  const [casos, setCasos] = useState<CasoLegal[]>([])
  const [cargando, setCargando] = useState(true)
  const hoy = hoyIso()

  const cargar = useCallback(async () => {
    try {
      setCasos(await listarCasosLegales())
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudieron cargar los casos.', 'error')
    } finally {
      setCargando(false)
    }
  }, [])

  useEffect(() => {
    void cargar()
  }, [cargar])

  if (cargando) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-4">
        <SkeletonFilas n={6} />
      </div>
    )
  }

  const resumen = resumenDeCasos(casos, hoy)
  const porTipo = casosPorTipo(casos)
  // Del más viejo al más reciente para que el eje X lea de izquierda a
  // derecha; sólo los ÚLTIMOS 12 meses con casos.
  const porMes = casosPorMes(casos)
    .slice(0, 12)
    .reverse()
    .map((f) => ({ ...f, etiqueta: etiquetaMes(f.mes) }))
  const audiencias = audienciasOrdenadas(casos, hoy)
  const conFecha = resumen.audienciasPendientes + resumen.audienciasVencidas
  const alDia = conFecha === 0 ? 100 : (resumen.audienciasPendientes / conFecha) * 100

  if (casos.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white">
        <EmptyState
          title="Aún no hay casos registrados."
          subtitle="Cuando registres el primer caso legal, este tablero muestra sus contadores, su reparto por tipo y sus audiencias."
        />
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {/* EL MURO DE CIFRAS: las seis cifras del módulo, de un vistazo. */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Ficha rotulo="Total" valor={casos.length} icono={Layers} />
        <Ficha rotulo="Abiertos" valor={resumen.abiertos} icono={FolderOpen} punto="var(--color-sky-600)" />
        <Ficha rotulo="En trámite" valor={resumen.enTramite} icono={Hourglass} punto="var(--color-amber-500)" />
        <Ficha rotulo="Cerrados" valor={resumen.cerrados} icono={CheckCircle2} punto="var(--color-green-500)" />
        <Ficha
          rotulo="Audiencias vencidas"
          valor={resumen.audienciasVencidas}
          icono={AlertTriangle}
          punto="var(--color-red-500)"
        />
        <Ficha
          rotulo="Próximas audiencias"
          valor={resumen.audienciasPendientes}
          icono={CalendarClock}
          punto="var(--color-slate-400)"
        />
      </div>

      {/* LOS GRÁFICOS: la dona por tipo, el dial de audiencias y las
          barras de cuándo entraron los casos. */}
      <div className="grid gap-3 lg:grid-cols-3">
        <section className="flex flex-col border border-slate-200/90 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-bold text-slate-900">Casos por tipo</h2>
          <p className="mb-2 text-[11px] text-slate-500">Reparto del total registrado</p>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={porTipo}
                  dataKey="cantidad"
                  nameKey="tipo"
                  innerRadius={52}
                  outerRadius={84}
                  paddingAngle={2}
                  stroke="none"
                >
                  {porTipo.map((t, i) => (
                    <Cell key={t.tipo} fill={`var(--serie-${(i % 8) + 1})`} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={estiloTooltip}
                  formatter={(valor, _nombre, entrada) =>
                    `${valor} caso${Number(valor) === 1 ? '' : 's'} · ${(entrada.payload as { tipo?: string }).tipo ?? ''}`
                  }
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <ul className="mt-2 space-y-1">
            {porTipo.map((t, i) => (
              <li key={t.tipo} className="flex items-center gap-2 text-[11px] text-slate-600">
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ background: `var(--serie-${(i % 8) + 1})` }}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate">{t.tipo}</span>
                <span className="font-bold tabular-nums text-slate-900">{t.cantidad}</span>
              </li>
            ))}
          </ul>
        </section>

        {/* EL DIAL: qué tan al día está el calendario de audiencias. */}
        <section className="flex flex-col items-center justify-center border border-slate-200/90 bg-white p-4 shadow-sm">
          <h2 className="self-start text-sm font-bold text-slate-900">Audiencias al día</h2>
          <p className="mb-2 self-start text-[11px] text-slate-500">
            Sin vencer sobre el total con fecha
          </p>
          <Gauge valor={alDia} rotulo="Audiencias al día" />
          <p className="mt-1 text-center text-[11px] text-slate-500">
            {conFecha === 0
              ? 'No hay audiencias con fecha todavía.'
              : `${resumen.audienciasPendientes} al día · ${resumen.audienciasVencidas} vencida${
                  resumen.audienciasVencidas === 1 ? '' : 's'
                }`}
          </p>
        </section>

        <section className="flex flex-col border border-slate-200/90 bg-white p-4 shadow-sm lg:col-span-1">
          <h2 className="text-sm font-bold text-slate-900">Cuándo entraron</h2>
          <p className="mb-2 text-[11px] text-slate-500">Casos iniciados por mes</p>
          <div className="h-56 min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={porMes} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--color-slate-200)" vertical={false} />
                <XAxis
                  dataKey="etiqueta"
                  tick={{ fontSize: 10, fill: 'var(--color-slate-500)' }}
                  axisLine={false}
                  tickLine={false}
                  interval="preserveStartEnd"
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 10, fill: 'var(--color-slate-500)' }}
                  axisLine={false}
                  tickLine={false}
                  width={40}
                />
                <Tooltip
                  contentStyle={estiloTooltip}
                  cursor={{ fill: 'var(--color-slate-100)' }}
                  formatter={(valor) => `${valor} caso${Number(valor) === 1 ? '' : 's'}`}
                />
                <Bar dataKey="cantidad" fill="var(--serie-primaria)" maxBarSize={38} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* LAS AUDIENCIAS EN ORDEN DE MARCHA: vencidas primero. El enlace
          lleva al calendario, que es donde se mira el mes entero. */}
      <section className="border border-slate-200/90 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Audiencias</h2>
            <p className="text-[11px] text-slate-500">Vencidas primero, después las próximas</p>
          </div>
          <Link
            to="/legales/calendario"
            className="text-xs font-bold text-primary-700 hover:underline"
          >
            Ver calendario →
          </Link>
        </div>
        {audiencias.length === 0 ? (
          <p className="px-4 py-5 text-sm text-slate-500">
            Ningún caso sin cerrar tiene próxima audiencia cargada.
          </p>
        ) : (
          <ul>
            {audiencias.slice(0, 8).map((c) => {
              const vencida = (c.proximaAudiencia ?? '') < hoy
              const hoyMismo = c.proximaAudiencia === hoy
              return (
                <li
                  key={c.codigo}
                  className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 px-4 py-2.5 first:border-t-0"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-800">{c.trabajadorNombre}</p>
                    <p className="truncate text-xs text-slate-500">
                      {c.codigo} · {c.tipo}
                      {c.abogado ? ` · ${c.abogado}` : ''}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${
                      vencida
                        ? 'bg-red-100 text-red-700'
                        : hoyMismo
                          ? 'bg-amber-100 text-amber-700'
                          : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {vencida ? 'Vencida · ' : ''}
                    {fechaCorta(c.proximaAudiencia)}
                  </span>
                </li>
              )
            })}
          </ul>
        )}
        {audiencias.length > 8 ? (
          <p className="border-t border-slate-100 px-4 py-2.5 text-[11px] text-slate-500">
            Y {audiencias.length - 8} más en el calendario.
          </p>
        ) : null}
      </section>
    </div>
  )
}
