import { useEffect, useState, type CSSProperties } from 'react'
import { CalendarRange, Check, ChevronDown } from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { catalogosGastos, dashboardGastos, type CatalogosGastos, type DashboardGastos } from '../../lib/data/gastotrack'
import { COLORES_MODULOS } from '../../lib/diseno'
import { avisar } from '../../lib/aviso'
import { EmptyState, Input, Skeleton, SkeletonTarjetas } from '../../components/ui'
import { PortalCabecera } from '../../components/PortalCabecera'
import { useSesionGastoTrackContenido } from './sesionGastoTrack'

/**
 * EL DASHBOARD de GastoTrack — ruta aparte (`/gastotrack/dashboard`) con el
 * menú lateral del mini-app. Todo sale de UNA llamada (`gastotrack_dashboard`)
 * y con el MISMO corte del usuario que el listado: si tiene departamento
 * asignado, todas las series ya vienen recortadas desde la base.
 */

const nf = new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const nfEntero = new Intl.NumberFormat('es-VE')

/** `2026-12` → `12/26` (el eje no necesita más que eso). */
function etiquetaMes(mes: string): string {
  const [a, m] = mes.split('-')
  return `${m}/${a.slice(2)}`
}

/**
 * El rango del MES EN CURSO, con fechas LOCALES (no UTC: el corte del mes
 * no se puede corrar por la zona). Es el por defecto del tablero —
 * «Limpiar» lo vacía y queda el histórico completo.
 */
function mesEnCurso(): { desde: string; hasta: string } {
  const hoy = new Date()
  const anio = hoy.getFullYear()
  const mes = String(hoy.getMonth() + 1).padStart(2, '0')
  // Día 0 del mes siguiente = último día del actual.
  const ultimo = new Date(anio, hoy.getMonth() + 1, 0).getDate()
  return { desde: `${anio}-${mes}-01`, hasta: `${anio}-${mes}-${String(ultimo).padStart(2, '0')}` }
}

const estiloTooltip: CSSProperties = {
  borderRadius: 12,
  border: '1px solid #e2e8f0',
  fontSize: 12,
  boxShadow: '0 4px 14px rgba(15, 23, 42, 0.08)',
}

/** `4843378` → `4,8M`: el eje de las sucursales cabe con números cortos. */
const compacto = new Intl.NumberFormat('es-VE', {
  notation: 'compact',
  maximumFractionDigits: 1,
})

export function GastoTrackDashboard() {
  // La sesión ya la validó el CHASIS (la ruta madre); ésta es sólo la de
  // SU contenido — volver del Registro no la revalida ni toca la barra.
  const { sesion, expirar } = useSesionGastoTrackContenido()
  const [datos, setDatos] = useState<DashboardGastos | null>(null)
  const [cargando, setCargando] = useState(true)
  // EL RANGO DE FECHAS: por defecto, el MES EN CURSO (ver `mesEnCurso`);
  // vacío = histórico completo, que es lo que deja «Limpiar». Con valor
  // recorta TODOS los agregados (la RPC lo aplica en cada serie).
  const [desde, setDesde] = useState(() => mesEnCurso().desde)
  const [hasta, setHasta] = useState(() => mesEnCurso().hasta)
  // EL FILTRO DE DEPARTAMENTO, de SELECCIÓN MÚLTIPLE: lista vacía = todos
  // —o sólo el corte de la sesión, si la tiene, que manda siempre (lo
  // impone la RPC). Con valores, recorta TODOS los agregados igual que
  // las fechas.
  const [depFiltros, setDepFiltros] = useState<string[]>([])
  /** El popover del filtro está abierto (se cierra con un clic afuera). */
  const [depAbierto, setDepAbierto] = useState(false)
  // El catálogo de departamentos del filtro: una sola llamada al montar.
  const [catalogo, setCatalogo] = useState<CatalogosGastos | null>(null)

  // EL CORTE DE LA SESIÓN: con departamento asignado, ése manda y el
  // control queda clavado en él — la RPC no deja ensancharlo.
  const corte = sesion?.departamento ?? ''

  // El catálogo del filtro (una llamada; ya viene recortado al corte de
  // la sesión, así que un cut sólo ofrece SU departamento).
  useEffect(() => {
    if (!sesion) return
    let vivo = true
    void catalogosGastos(sesion).then((c) => {
      if (vivo) setCatalogo(c)
    })
    return () => {
      vivo = false
    }
  }, [sesion])

  // Clic FUERA del popover = cerrarlo (mismo criterio que los filtros de
  // columna del Registro).
  useEffect(() => {
    if (!depAbierto) return
    const cerrarSiFuera = (e: MouseEvent) => {
      const destino = e.target as HTMLElement | null
      if (!destino?.closest('[data-gt-dep]')) setDepAbierto(false)
    }
    document.addEventListener('click', cerrarSiFuera)
    return () => document.removeEventListener('click', cerrarSiFuera)
  }, [depAbierto])

  useEffect(() => {
    if (!sesion) return
    let vivo = true
    setCargando(true)
    void (async () => {
      const r = await dashboardGastos(sesion, {
        desde: desde || null,
        hasta: hasta || null,
        // Con corte manda el suyo; sin corte, la lista elegida.
        departamentos: corte ? [corte] : depFiltros,
      })
      if (!vivo) return
      if (!r.ok) {
        if (r.motivo === 'sesion') {
          expirar()
          return
        }
        avisar('No se pudo cargar el dashboard.')
        setCargando(false)
        return
      }
      setDatos(r.datos)
      setCargando(false)
    })()
    return () => {
      vivo = false
    }
  }, [sesion, expirar, desde, hasta, corte, depFiltros])

  const porMes = (datos?.por_mes ?? []).map((f) => ({ ...f, etiqueta: etiquetaMes(f.mes) }))
  const promedio = datos && datos.total_gastos > 0 ? datos.total_monto / datos.total_gastos : 0
  const hayRango = Boolean(desde || hasta)

  return (
    <>
      {/* EL RANGO DE FECHAS vive en la BARRA DE NAVEGACIÓN (por portal),
          igual que las acciones del Registro. En pantallas chicas se
          oculta para no pelear con la cabecera. */}
      <PortalCabecera destino="gt-acciones">
        <div className="hidden items-center gap-2 md:flex">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600">
            <CalendarRange className="h-4 w-4 text-primary-700" />
            Fechas
          </span>
          <label className="flex items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Desde</span>
            <Input
              type="date"
              value={desde}
              max={hasta || undefined}
              onChange={(e) => setDesde(e.target.value)}
              aria-label="Dashboard: fecha desde"
              className="w-[8.75rem] text-xs"
            />
          </label>
          <label className="flex items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wide text-slate-400">Hasta</span>
            <Input
              type="date"
              value={hasta}
              min={desde || undefined}
              onChange={(e) => setHasta(e.target.value)}
              aria-label="Dashboard: fecha hasta"
              className="w-[8.75rem] text-xs"
            />
          </label>
          {/* EL FILTRO DE DEPARTAMENTO, DE A VARIOS: un popover con
              casillas y cierre por clic afuera (mismo criterio que los
              filtros de columna del Registro). Desde `xl` para no pelear
              con el resto de la cabecera; con corte de sesión queda
              clavado en SU departamento y deshabilitado. */}
          <div className="relative hidden xl:block" data-gt-dep>
            <button
              type="button"
              onClick={() => setDepAbierto((a) => !a)}
              aria-expanded={depAbierto}
              disabled={Boolean(corte)}
              title={
                corte
                  ? 'Tu sesión está recortada a tu departamento'
                  : depFiltros.length
                    ? depFiltros.join(', ')
                    : 'Filtrar por uno o varios departamentos'
              }
              className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                corte || depFiltros.length
                  ? 'border-primary-200 bg-primary-50 text-primary-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              } ${corte ? 'cursor-default opacity-80' : 'cursor-pointer'}`}
            >
              <span className="max-w-[9rem] truncate">
                {corte ||
                  (depFiltros.length === 1
                    ? depFiltros[0]
                    : depFiltros.length
                      ? `${depFiltros.length} departamentos`
                      : 'Departamento')}
              </span>
              {corte ? null : (
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 transition-transform ${depAbierto ? 'rotate-180' : ''}`}
                />
              )}
            </button>
            {depAbierto && !corte ? (
              <div className="absolute left-0 top-full z-40 mt-1 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
                <button
                  type="button"
                  onClick={() => setDepFiltros([])}
                  className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Todos los departamentos
                  {depFiltros.length === 0 ? <Check className="h-3.5 w-3.5 text-primary-700" /> : null}
                </button>
                <div className="my-1 border-t border-slate-100" />
                {(catalogo?.departamentos ?? []).map((d) => {
                  const marcado = depFiltros.includes(d)
                  return (
                    <label
                      key={d}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <input
                        type="checkbox"
                        checked={marcado}
                        onChange={() =>
                          setDepFiltros((prev) => (marcado ? prev.filter((x) => x !== d) : [...prev, d]))
                        }
                        className="h-4 w-4 rounded accent-primary"
                      />
                      <span className="truncate">{d}</span>
                    </label>
                  )
                })}
                {!catalogo ? (
                  <p className="px-2 py-1 text-[11px] text-slate-400">Cargando departamentos…</p>
                ) : catalogo.departamentos.length === 0 ? (
                  <p className="px-2 py-1 text-[11px] text-slate-400">Sin departamentos todavía.</p>
                ) : null}
              </div>
            ) : null}
          </div>
          {hayRango ? (
            <button
              type="button"
              onClick={() => {
                setDesde('')
                setHasta('')
              }}
              className="rounded-lg px-2 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50"
            >
              Limpiar
            </button>
          ) : (
            <span className="text-[11px] text-slate-400">Histórico completo</span>
          )}
        </div>
      </PortalCabecera>
      {/* SIN TÍTULO — la cabecera ya dice «Dashboard» con su icono activo— y
          CON ALTO DE PANTALLA: en `lg` el contenido mide lo que falta de
          viewport (64 de cabecera + 1 de borde + 48 de `py-6` = 113px) y el
          `overflow-hidden` cierra la cuenta: el tablero entero entra SIN
          SCROLL. Por debajo de `lg` sigue siendo la pila normal. */}
      <div className="flex flex-col gap-4 lg:h-[calc(100vh-113px)] lg:min-h-0 lg:overflow-hidden">
        {cargando && !datos ? (
          <>
            <SkeletonTarjetas n={4} cols="grid-cols-2 lg:grid-cols-4" />
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:min-h-0 lg:flex-1">
              <Skeleton className="h-64 w-full lg:h-full" />
            </div>
          </>
        ) : !datos || datos.total_gastos === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm lg:min-h-0 lg:flex-1">
            <EmptyState
              title="Sin gastos para mostrar"
              subtitle={
                hayRango || depFiltros.length
                  ? 'No hay gastos con los filtros elegidos — probá ampliar las fechas o quitar el filtro.'
                  : 'Todavía no hay gastos registrados.'
              }
            />
          </div>
        ) : (
          <>
            {/* LAS TARJETAS: el pulso, en las DOS monedas del registro —
                `TOTAL` (USD) y `MONTO BS.` (bolívares). */}
            <div className="grid shrink-0 grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <Tarjeta titulo="Gastos" valor={nfEntero.format(datos.total_gastos)} pie="en el histórico" />
              <Tarjeta titulo="Total" valor={nf.format(datos.total_monto)} prefijo="US$" pie="suma del TOTAL" />
              <Tarjeta
                titulo="Total en Bs."
                valor={nf.format(datos.total_monto_bs)}
                prefijo="Bs."
                pie="suma del MONTO BS."
                chico
              />
              <Tarjeta titulo="Promedio" valor={nf.format(promedio)} prefijo="US$" pie="por gasto" />
              <Tarjeta
                titulo="Departamento"
                valor={datos.departamento || 'Todos'}
                pie={
                  datos.departamento
                    ? corte
                      ? 'tu corte de visión'
                      : 'filtro del tablero'
                    : 'todos los departamentos'
                }
                chico
              />
            </div>

            {/* Las DOS filas de gráficos: llenan el alto que sobra y no
                desbordan — cada tarjeta es flex con su gráfico en `flex-1`. */}
            <div className="grid grid-cols-1 gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-12">
              {/* EVOLUCIÓN MENSUAL: el histórico completo, mes a mes. */}
              <section className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7 lg:min-h-0">
                <h2 className="shrink-0 text-sm font-bold text-slate-900">Evolución mensual</h2>
                <p className="mb-4 shrink-0 text-[11px] text-slate-500">Monto total de cada mes (USD)</p>
                <div className="h-64 lg:min-h-0 lg:flex-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={porMes} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                      <defs>
                        <linearGradient id="gt-mes" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--serie-primaria)" stopOpacity={0.35} />
                          <stop offset="100%" stopColor="var(--serie-primaria)" stopOpacity={0.03} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--color-slate-200)" vertical={false} />
                      <XAxis
                        dataKey="etiqueta"
                        angle={-30}
                        textAnchor="end"
                        height={54}
                        interval="preserveStartEnd"
                        tick={{ fontSize: 10, fill: 'var(--color-slate-500)' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 10, fill: 'var(--color-slate-500)' }}
                        axisLine={false}
                        tickLine={false}
                        width={44}
                      />
                      <Tooltip
                        contentStyle={estiloTooltip}
                        formatter={(valor, _nombre, entrada) =>
                          `US$ ${nf.format(Number(valor))} · Bs. ${nf.format(
                            Number((entrada.payload as unknown as { monto_bs?: number } | null)?.monto_bs ?? 0)
                          )}`
                        }
                      />
                      <Area
                        type="monotone"
                        dataKey="monto"
                        stroke="var(--serie-primaria)"
                        strokeWidth={2.5}
                        fill="url(#gt-mes)"
                        dot={false}
                        activeDot={{ r: 4 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </section>

              {/* POR DEPARTAMENTO: MISMAS barras verticales que sucursales,
                  con su % de participación sobre cada barra y el eje
                  compacto a la izquierda. */}
              <section className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5 lg:min-h-0">
                <h2 className="shrink-0 text-sm font-bold text-slate-900">Por departamento</h2>
                <p className="mb-4 shrink-0 text-[11px] text-slate-500">
                  Monto total (USD), de más a menos
                </p>
                <div className="h-64 lg:min-h-0 lg:flex-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={datos.por_departamento.map((d) => ({
                        ...d,
                        pct:
                          datos.total_monto > 0
                            ? Math.round((d.monto / datos.total_monto) * 100)
                            : 0,
                      }))}
                      margin={{ top: 16, right: 8, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--color-slate-200)" vertical={false} />
                      <XAxis
                        dataKey="clave"
                        angle={-45}
                        textAnchor="end"
                        height={72}
                        interval={0}
                        tick={{ fontSize: 9, fontWeight: 600, fill: 'var(--color-slate-500)' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tickFormatter={(valor) => compacto.format(Number(valor))}
                        tick={{ fontSize: 10, fill: 'var(--color-slate-500)' }}
                        axisLine={false}
                        tickLine={false}
                        width={54}
                      />
                      <Tooltip
                        contentStyle={estiloTooltip}
                        formatter={(valor, _nombre, entrada) =>
                          `US$ ${nf.format(Number(valor))} · Bs. ${nf.format(
                            Number((entrada.payload as unknown as { monto_bs?: number } | null)?.monto_bs ?? 0)
                          )}`
                        }
                        cursor={{ fill: 'var(--color-slate-100)' }}
                      />
                      <Bar dataKey="monto" fill="var(--serie-primaria)" radius={[6, 6, 0, 0]}>
                        <LabelList
                          dataKey="pct"
                          position="top"
                          formatter={(valor) => `${valor}%`}
                          style={{ fontSize: 9, fontWeight: 700, fill: 'var(--color-slate-600)' }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              {/* TODAS LAS SUCURSALES: barras VERTICALES — con 22 nombres
                  entran todas completas (antes era un «top 10» horizontal). */}
              <section className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-7 lg:min-h-0">
                <h2 className="shrink-0 text-sm font-bold text-slate-900">Todas las sucursales</h2>
                <p className="mb-4 shrink-0 text-[11px] text-slate-500">
                  Monto total por sucursal (USD), de más a menos
                </p>
                <div className="h-64 lg:min-h-0 lg:flex-1">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={datos.por_sucursal.map((s) => ({
                        ...s,
                        // El % de participación de cada sucursal sobre el
                        // total: es el número que se pinta SOBRE la barra.
                        pct:
                          datos.total_monto > 0
                            ? Math.round((s.monto / datos.total_monto) * 100)
                            : 0,
                      }))}
                      margin={{ top: 16, right: 8, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--color-slate-200)" vertical={false} />
                      <XAxis
                        dataKey="clave"
                        angle={-45}
                        textAnchor="end"
                        height={72}
                        interval={0}
                        tick={{ fontSize: 9, fontWeight: 600, fill: 'var(--color-slate-500)' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      {/* LOS NÚMEROS DEL EJE, COMPLETOS A LA IZQUIERDA: con
                          margen 0 y ancho de sobra no se cortan, y en
                          compacto («4,8M») no empujan el gráfico. */}
                      <YAxis
                        allowDecimals={false}
                        tickFormatter={(valor) => compacto.format(Number(valor))}
                        tick={{ fontSize: 10, fill: 'var(--color-slate-500)' }}
                        axisLine={false}
                        tickLine={false}
                        width={54}
                      />
                      <Tooltip
                        contentStyle={estiloTooltip}
                        formatter={(valor, _nombre, entrada) =>
                          `US$ ${nf.format(Number(valor))} · Bs. ${nf.format(
                            Number((entrada.payload as unknown as { monto_bs?: number } | null)?.monto_bs ?? 0)
                          )}`
                        }
                        cursor={{ fill: 'var(--color-slate-100)' }}
                      />
                      <Bar dataKey="monto" fill="var(--serie-primaria)" radius={[6, 6, 0, 0]}>
                        {/* EL % DE PARTICIPACIÓN sobre cada barra. */}
                        <LabelList
                          dataKey="pct"
                          position="top"
                          formatter={(valor) => `${valor}%`}
                          style={{ fontSize: 9, fontWeight: 700, fill: 'var(--color-slate-600)' }}
                        />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </section>

              {/* MÉTODO DE PAGO: DONA a la derecha con el total en el centro
                  y la LEYENDA a la IZQUIERDA, una entrada por línea con su
                  color, su monto y sus gastos. Sin tooltip: al pasar el mouse
                  se cruzaba con la cifra del centro y no se leía nada — la
                  leyenda ya trae todo lo que decía. */}
              <section className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-5 lg:min-h-0">
                <h2 className="shrink-0 text-sm font-bold text-slate-900">Método de pago</h2>
                <p className="mb-4 shrink-0 text-[11px] text-slate-500">Reparto del monto total (USD)</p>
                <div className="flex h-64 min-h-0 gap-4 lg:flex-1">
                  {/* La leyenda, alineada a la izquierda. */}
                  <ul className="flex min-w-0 flex-1 flex-col justify-center gap-2.5">
                    {datos.por_metodo.map((m, i) => {
                      const pct =
                        datos.total_monto > 0
                          ? Math.round((m.monto / datos.total_monto) * 100)
                          : 0
                      return (
                        <li key={m.clave || 'sin-metodo'} className="flex items-start gap-2">
                          <span
                            className="mt-0.5 h-3 w-3 shrink-0 rounded-sm"
                            style={{ background: COLORES_MODULOS[i % COLORES_MODULOS.length] }}
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold leading-snug text-slate-700">
                              {m.clave || 'Sin especificar'}
                            </p>
                            <p className="text-xs font-bold tabular-nums text-slate-900">
                              US$ {nf.format(m.monto)}
                              <span className="ml-1.5 font-bold text-primary-700">· {pct}%</span>
                            </p>
                            <p className="text-[11px] tabular-nums text-slate-500">
                              Bs. {nf.format(m.monto_bs)} · {nfEntero.format(m.gastos)} gasto
                              {m.gastos === 1 ? '' : 's'}
                            </p>
                          </div>
                        </li>
                      )
                    })}
                  </ul>

                  {/* La dona, con el total en el centro. */}
                  <div className="relative h-full w-[46%] max-w-[250px] shrink-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={datos.por_metodo.map((m) => ({
                            name: m.clave || 'Sin especificar',
                            value: m.monto,
                            gastos: m.gastos,
                          }))}
                          dataKey="value"
                          nameKey="name"
                          innerRadius="62%"
                          outerRadius="92%"
                          paddingAngle={2}
                        >
                          {datos.por_metodo.map((m, i) => (
                            <Cell
                              key={m.clave || 'sin-metodo'}
                              fill={COLORES_MODULOS[i % COLORES_MODULOS.length]}
                            />
                          ))}
                        </Pie>
                        {/* Sin Tooltip ni Legend: la información vive en la
                            lista de la izquierda. */}
                      </PieChart>
                    </ResponsiveContainer>
                    {/* LA CIFRA AL CENTRO: el monto total del reparto. */}
                    <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-xl font-black leading-none tabular-nums text-slate-900">
                        {nfEntero.format(datos.total_monto)}
                      </span>
                      <span className="mt-1 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        US$ total
                      </span>
                    </div>
                  </div>
                </div>
              </section>
            </div>
          </>
        )}
      </div>
    </>
  )
}

/** Una cifra del renglón de arriba: etiqueta, valor y una bajada corta. */
function Tarjeta({
  titulo,
  valor,
  prefijo,
  pie,
  chico,
}: {
  titulo: string
  valor: string
  prefijo?: string
  pie: string
  /** Para la palabra larga («NOMINA» / «Todos»): un escalón abajo. */
  chico?: boolean
}) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">{titulo}</p>
      <p
        className={`mt-2 font-black tracking-tight tabular-nums text-slate-900 ${
          chico ? 'text-2xl' : 'text-3xl'
        }`}
      >
        {prefijo ? <span className="mr-1 text-sm font-bold text-slate-400">{prefijo}</span> : null}
        {valor}
      </p>
      <p className="mt-1 text-[11px] text-slate-500">{pie}</p>
    </div>
  )
}

export default GastoTrackDashboard
