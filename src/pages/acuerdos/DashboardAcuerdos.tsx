import { useMemo } from 'react'
import { EmptyState } from '../../components/ui'
import { COLORES_PROVEEDOR, fechasDeCobro, porcentaje, usd, vigente } from '../../lib/acuerdos'
import type {
  AcuerdoConRelacion,
  CobroConAcuerdo,
  Espacio,
  SucursalAcuerdo,
  TipoEspacio
} from '../../lib/data/acuerdos'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts'
import { MedidorMes, type AnilloMedidor } from './MedidorMes'

/**
 * EL DASHBOARD DE ACUERDOS
 * ------------------------
 * Cinco lecturas:
 *
 *  1. FILA DE INDICADORES: piso rentado, rentas vigentes, ya recaudado y
 *     acuerdos sin contrato adjunto son cifras de HOY; POR COBRAR sigue el
 *     rango (son cuotas sin cobrar dentro de él, vencidos incluidos).
 *  2. POR SUCURSAL (barras verticales) y POR TIPO DE ESPACIO (torta):
 *     estado ACTUAL del piso.
 *  3. NEGOCIADO vs RECAUDADO DEL RANGO: lo que se firmó y lo que entró
 *     entre `desde` y `hasta`.
 *  4. FACTURA vs NOTA DE CRÉDITO: cómo se pagan esas negociaciones.
 *
 * El FILTO de rango (`desde`, `hasta`) afecta a POR COBRAR y a las
 * lecturas 3 y 4 — las 1 (sin esa tarjeta) y 2 son instantáneas de hoy, y
 * por eso lo dicen en su subtítulo. Los acuerdos se cargan con `created_at`
 * (cuando se firmaron) y los cobros con `fecha`, que es lo que da «del
 * rango».
 */
export function DashboardAcuerdos({
  sucursales,
  espacios,
  acuerdos,
  cobros,
  tipos,
  desde,
  hasta
}: {
  sucursales: SucursalAcuerdo[]
  espacios: Espacio[]
  acuerdos: AcuerdoConRelacion[]
  cobros: CobroConAcuerdo[]
  tipos: TipoEspacio[]
  /** Inicio del rango elegido en la barra, `YYYY-MM-DD`. */
  desde: string
  /** Fin del rango elegido en la barra, `YYYY-MM-DD`. */
  hasta: string
}) {
  const vigentes = useMemo(() => acuerdos.filter((a) => vigente(a)), [acuerdos])

  /** Lo NEGOCIADO en el rango: acuerdos cargados en esas fechas (`created_at`). */
  const negociosRango = useMemo(
    () => acuerdos.filter((a) => {
      const f = (a.created_at ?? '').slice(0, 10)
      return f >= desde && f <= hasta
    }),
    [acuerdos, desde, hasta]
  )

  /** Lo RECAUDADO en el rango: cobros con `fecha` dentro de él. */
  const cobrosRango = useMemo(
    () => cobros.filter((c) => (c.fecha ?? '') >= desde && (c.fecha ?? '') <= hasta),
    [cobros, desde, hasta]
  )

  /** Por sucursal: espacios totales, rentados y disponibles HOY. */
  const porSucursal = useMemo(
    () =>
      sucursales.map((s) => {
        const deLaSucursal = espacios.filter((e) => e.sucursal_id === s.id)
        const rentados = deLaSucursal.filter((e) => vigentes.some((a) => a.espacio_id === e.id)).length
        return {
          sucursal: s.nombre,
          total: deLaSucursal.length,
          rentados,
          disponibles: deLaSucursal.length - rentados,
          pct: porcentaje(rentados, deLaSucursal.length)
        }
      }),
    [sucursales, espacios, vigentes]
  )

  /**
   * POR TIPO DE ESPACIO (la torta): cuántos de los espacios RENTADOS son
   * cada tipo — góndolas, cabezales, checkout… Es lo que dice a qué tipo
   * de superficie se está alquilando hoy.
   */
  const porTipo = useMemo(() => {
    const mapa = new Map<string, number>()
    for (const a of vigentes) {
      if (!a.espacio) continue
      const nombre = tipos.find((t) => t.id === a.espacio!.tipo_id)?.nombre ?? 'Espacio'
      mapa.set(nombre, (mapa.get(nombre) ?? 0) + 1)
    }
    const lista = [...mapa.entries()]
      .map(([nombre, cantidad]) => ({ nombre, cantidad }))
      .sort((a, b) => b.cantidad - a.cantidad)
    const total = lista.reduce((s, t) => s + t.cantidad, 0)
    return lista.map((t) => ({
      ...t,
      // La etiqueta lleva el %: es la que muestran la torta, su leyenda y
      // el tooltip, así no hay que calcularlo en tres lugares.
      etiqueta: `${t.nombre} · ${porcentaje(t.cantidad, total)}%`
    }))
  }, [vigentes, tipos])

  /**
   * DEL RANGO: lo negociado y lo recaudado. Los DOS en dólares, porque un
   * gráfico no puede comparar cantidades con plata — el conteo de
   * negociaciones y de cobros viaja en el subtítulo.
   */
  const comparativaRango = useMemo(() => {
    const negociado = negociosRango.reduce((s, a) => s + (Number(a.monto_usd) || 0), 0)
    const recaudado = cobrosRango.reduce((s, c) => s + (Number(c.monto) || 0), 0)
    return {
      negociado,
      recaudado,
      negocios: negociosRango.length,
      cobros: cobrosRango.length
    }
  }, [negociosRango, cobrosRango])

  /** Lo recaudado (todo, sin filtro) y el valor de los contratos vigentes. */
  const recaudado = cobros.reduce((s, c) => s + (Number(c.monto) || 0), 0)
  const vigenteTotal = useMemo(
    () => vigentes.reduce((s, a) => s + (Number(a.monto_usd) || 0), 0),
    [vigentes]
  )

  /**
   * POR COBRAR DEL RANGO: las CUOTAS SIN COBRAR cuya fecha de cobro cae
   * dentro de [desde, hasta], valorizadas al monto del acuerdo (uno por
   * cobro). Incluye los acuerdos VENCIDOS —una cuota impaga de un contrato
   * terminado sigue siendo deuda— y sólo deja afuera la baja lógica (el
   * calendario tampoco la muestra). Sale del MISMO cronograma
   * (`fechasDeCobro` con los días de corte) que las otras vistas.
   */
  const porCobrar = useMemo(() => {
    const cobradas = new Set(cobros.map((c) => `${c.acuerdo_id}|${c.fecha}`))
    let total = 0
    for (const a of acuerdos) {
      if (a.activo === false) continue
      for (const fecha of fechasDeCobro(a.fecha_inicio, a.fecha_fin, a.frecuencia, a.dias_corte)) {
        if (fecha < desde || fecha > hasta) continue
        if (cobradas.has(`${a.id}|${fecha}`)) continue
        total += Number(a.monto_usd) || 0
      }
    }
    return total
  }, [acuerdos, cobros, desde, hasta])

  /**
   * LOS CUATRO ANILLOS del medidor. Cada uno con SU BASE, porque los
   * porcentajes no son comparables entre sí:
   *
   *  · NEGOCIADO  → sobre el total de contratos vigentes (qué parte del
   *                 carrito activo se firmó en el rango).
   *  · RECAUDADO  → sobre lo negociado en el rango. Si en el rango se
   *                 cobró más de lo que se firmó (plata de contratos
   *                 viejos) da más de 100 %: el arco se techoa, el número
   *                 no.
   *  · FACTURAS y NOTAS DE CRÉDITO → sobre lo negociado en el rango: son
   *                 las dos partes de cómo se paga, así que entre los dos
   *                 suman (casi) el 100 %.
   */
  const anillosRango = useMemo<AnilloMedidor[]>(() => {
    const negociado = comparativaRango.negociado
    let facturas = 0
    let notas = 0
    for (const a of negociosRango) {
      const monto = Number(a.monto_usd) || 0
      if (/factura/i.test(a.tipo_pago ?? '')) facturas += monto
      else if (/nota/i.test(a.tipo_pago ?? '')) notas += monto
    }
    return [
      {
        id: 'negociado',
        etiqueta: 'Negociado',
        valor: negociado,
        base: vigenteTotal,
        baseTexto: 'del total de contratos vigentes',
        color: '#0b2545'
      },
      {
        id: 'recaudado',
        etiqueta: 'Recaudado',
        valor: comparativaRango.recaudado,
        base: negociado,
        baseTexto: 'de lo negociado en el rango',
        color: '#16a34a'
      },
      {
        id: 'facturas',
        etiqueta: 'Facturas',
        valor: facturas,
        base: negociado,
        baseTexto: 'del negociado en el rango',
        color: '#0369a1'
      },
      {
        id: 'notas',
        etiqueta: 'Notas de crédito',
        valor: notas,
        base: negociado,
        baseTexto: 'del negociado en el rango',
        color: '#7c3aed'
      }
    ]
  }, [comparativaRango, negociosRango, vigenteTotal])

  /** `01/10/2026 – 27/11/2026`: el rango para el chip y el aria del medidor. */
  const etiquetaRango = `${fechaCorta(desde)} – ${fechaCorta(hasta)}`

  const rentadosTotal = porSucursal.reduce((s, f) => s + f.rentados, 0)
  const espaciosTotal = porSucursal.reduce((s, f) => s + f.total, 0)

  /**
   * ACUERDOS SIN CONTRATO ADJUNTO: el documento que respalda el alquiler y
   * no está cargado. Cuenta TODOS los acuerdos —también los dados de baja:
   * si el papel nunca se subió, sigue sin estar— y es cifra de HOY, como el
   * resto de la fila.
   */
  const sinContrato = useMemo(() => acuerdos.filter((a) => !a.contrato).length, [acuerdos])

  if (!espaciosTotal) {
    return (
      <EmptyState
        title="Sin espacios cargados"
        subtitle="Cargá el plano de una sucursal y sus espacios para ver el porcentaje rentado."
      />
    )
  }

  return (
    <section className="space-y-4">
      {/* FILA DE INDICADORES — cuatro cifras de HOY y «Por cobrar», que
          sigue el rango de la barra. */}
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-slate-600">
          Hoy
        </span>
        <span className="text-[11px] text-slate-500">
          «Por cobrar» y el medidor de abajo siguen el rango Desde – Hasta de la barra superior.
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="block text-xs font-semibold text-slate-500">Piso rentado</span>
          <p className="mt-1 text-2xl font-extrabold text-primary-700">
            {porcentaje(rentadosTotal, espaciosTotal)}%
          </p>
          <p className="text-[11px] text-slate-500">
            {rentadosTotal} de {espaciosTotal} espacios
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="block text-xs font-semibold text-slate-500">Rentas vigentes</span>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">{vigentes.length}</p>
          <p className="text-[11px] text-slate-500">acuerdos con vigencia hoy</p>
        </div>
        {/* POR COBRAR: cuotas SIN cobrar dentro del rango elegido en la
            barra —vencidos incluidos—, no sólo las de los vigentes. */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="block text-xs font-semibold text-slate-500">Por cobrar (periodo)</span>
          <p className="mt-1 text-2xl font-extrabold text-amber-600">{usd(porCobrar)}</p>
          <p className="text-[11px] text-slate-500">USD en cuotas sin cobrar del rango</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="block text-xs font-semibold text-slate-500">Ya recaudado</span>
          <p className="mt-1 text-2xl font-extrabold text-emerald-600">{usd(recaudado)}</p>
          <p className="text-[11px] text-slate-500">USD con cobro registrado</p>
        </div>
        {/* SIN CONTRATO: el papel que respalda el alquiler y no está
            cargado. En ámbar cuando hay deudas de documentación, para que
            se lea como pendiente y no como un dato más. */}
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="block text-xs font-semibold text-slate-500">Acuerdos sin contrato adjunto</span>
          <p className={`mt-1 text-2xl font-extrabold ${sinContrato ? 'text-amber-600' : 'text-slate-900'}`}>
            {sinContrato}
          </p>
          <p className="text-[11px] text-slate-500">de {acuerdos.length} acuerdos en total</p>
        </div>
      </div>

      {/* POR SUCURSAL (barras verticales) + POR TIPO DE ESPACIO (torta). */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-baseline justify-between">
            <h3 className="text-base font-bold text-slate-900">Rentado por sucursal</h3>
            <span className="text-xs text-slate-500">estado actual del piso</span>
          </div>
          {porSucursal.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">Sin sucursales cargadas.</p>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              {/* Barras VERTICALES apiladas: abajo lo rentado (azul) y
                  arriba lo disponible (gris), así la altura total de la
                  barra es el piso de esa sucursal. */}
              <BarChart data={porSucursal} margin={{ top: 8, right: 8, left: -18, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="sucursal"
                  tick={{ fontSize: 10, fontWeight: 600, fill: '#475569' }}
                  axisLine={false}
                  tickLine={false}
                  interval={0}
                  angle={-24}
                  textAnchor="end"
                  height={72}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 10, fill: '#94a3b8' }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                />
                <Tooltip
                  cursor={{ fill: '#facc1522' }}
                  contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }}
                  formatter={(valor, nombre) => [`${valor} espacios`, nombre]}
                  labelFormatter={(sucursal) => {
                    const f = porSucursal.find((s) => s.sucursal === sucursal)
                    return f ? `${f.sucursal} · ${f.rentados}/${f.total} · ${f.pct}%` : String(sucursal)
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
                <Bar dataKey="rentados" name="Rentados" stackId="piso" fill="#0b2545" />
                <Bar
                  dataKey="disponibles"
                  name="Disponibles"
                  stackId="piso"
                  fill="#e2e8f0"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>

        {/* POR TIPO DE ESPACIO: la torta de los rentados. */}
        <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-baseline justify-between">
            <h3 className="text-base font-bold text-slate-900">Rentado por tipo</h3>
            <span className="text-xs text-slate-500">hoy · {rentadosTotal} espacios</span>
          </div>
          {porTipo.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">Sin espacios rentados.</p>
          ) : (
            <ResponsiveContainer width="100%" height={280}>
              <PieChart>
                <Pie
                  data={porTipo}
                  dataKey="cantidad"
                  nameKey="etiqueta"
                  innerRadius={52}
                  outerRadius={88}
                  paddingAngle={2}
                  stroke="#ffffff"
                  strokeWidth={2}
                >
                  {porTipo.map((t, i) => (
                    <Cell key={t.nombre} fill={COLORES_PROVEEDOR[i % COLORES_PROVEEDOR.length]} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={{ borderRadius: 12, border: '1px solid #e2e8f0', fontSize: 12 }}
                  formatter={(valor, nombre) => [`${valor} ${valor === 1 ? 'espacio' : 'espacios'}`, nombre]}
                />
                <Legend wrapperStyle={{ fontSize: 11, paddingTop: 4 }} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* DEL RANGO: el MEDIDOR CURVO con los cuatro anillos — negociado,
          recaudado, facturas y notas de crédito. Reemplaza a los dos
          gráficos que había acá: los cuatro números ya viven en los
          anillos, con su % y su monto. */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900">Negociado, recaudado y cómo se paga</h3>
          <span className="rounded-full bg-primary-50 px-2.5 py-0.5 text-xs font-bold text-primary-800">
            {etiquetaRango}
          </span>
        </div>
        <p className="text-xs text-slate-500">
          Cada anillo es un porcentaje sobre su base — la leyenda de la derecha dice cuál es — y el
          monto en USD.{' '}
          <span className="font-semibold text-slate-700">
            {comparativaRango.negocios} {comparativaRango.negocios === 1 ? 'negociación' : 'negociaciones'}
          </span>{' '}
          ·{' '}
          <span className="font-semibold text-slate-700">
            {comparativaRango.cobros} {comparativaRango.cobros === 1 ? 'cobro' : 'cobros'}
          </span>
        </p>

        {comparativaRango.negociado === 0 && comparativaRango.recaudado === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">
            Sin movimientos entre {fechaCorta(desde)} y {fechaCorta(hasta)}.
          </p>
        ) : (
          <div className="mt-4">
            <MedidorMes etiqueta={etiquetaRango} anillos={anillosRango} />
          </div>
        )}
      </div>
    </section>
  )
}

/** `2026-10-01` → `01/10/2026`, para el chip y el texto del rango. */
function fechaCorta(iso: string): string {
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}
