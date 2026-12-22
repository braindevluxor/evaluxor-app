import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, ButtonIcon, EmptyState } from '../../components/ui'
import { colorDe, fechasDeCobro, hoyISO, porcentaje, usd, vigente } from '../../lib/acuerdos'
import type {
  AcuerdoConRelacion,
  CobroConAcuerdo,
  Proveedor,
  SucursalAcuerdo
} from '../../lib/data/acuerdos'
import { ArrowLeft, FileDown, Paperclip } from 'lucide-react'
import { MedidorMes, type AnilloMedidor } from './MedidorMes'
import { PendientesProveedor } from './PendientesProveedor'

/** Una fecha del cronograma de un acuerdo, con su cobro si ya se registró. */
type Cuota = { acuerdo: AcuerdoConRelacion; fecha: string; cobro: CobroConAcuerdo | null }

/** `2026-10-01` → `01/10/2026`. */
function fechaCorta(iso: string): string {
  if (!iso) return '—'
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

/** Días completos entre una fecha ISO y hoy (para el atraso de una cuota). */
function diasDeAtraso(iso: string, hoy: string): number {
  const a = Date.parse(`${iso}T12:00:00`)
  const b = Date.parse(`${hoy}T12:00:00`)
  if (Number.isNaN(a) || Number.isNaN(b)) return 0
  return Math.max(0, Math.round((b - a) / 86400000))
}

/**
 * EL DETALLE DE UN PROVEEDOR
 * --------------------------
 * Su propia ruta (`/acuerdos/proveedores/:id`), abierta desde la lista de
 * Proveedores: TODO lo negociado con él en una sola pantalla, con la
 * MOROSIDAD a la vista.
 *
 * Se arma enteros en el cliente con los mismos dos conjuntos que el resto
 * del módulo — `acuerdos` y `cobros` — y las mismas reglas puras:
 *
 *  - el CRONOGRAMA sale de `fechasDeCobro` (con los días de corte), igual
 *    que el Calendario, el Dashboard y el Historial: las cuatro vistas
 *    nunca discrepan;
 *  - la MORA es `fecha < hoy` sin cobro (`enMora`), no se guarda en la base;
 *  - sólo la BAJA lógica queda afuera del por cobrar y de la mora — una
 *    cuota impaga de un contrato terminado sigue siendo deuda, y el valor
 *    NEGOCIADO sí incluye las bajas (se firmó igual).
 *
 * Es de sólo LECTURA: crear, editar, dar de baja y cobrar siguen en el
 * Historial, que es donde está la gestión.
 */
export function DetalleProveedor({
  proveedor,
  acuerdos,
  cobros,
  sucursales,
  tipoDe,
  puedeCobrar,
  onCobrar,
  onVerArchivo,
  onDescargarContrato
}: {
  proveedor: Proveedor
  /** TODOS los acuerdos del módulo: el componente acota a este proveedor. */
  acuerdos: AcuerdoConRelacion[]
  cobros: CobroConAcuerdo[]
  sucursales: SucursalAcuerdo[]
  tipoDe: (id: string) => string
  /** Registra cobros y comprobantes (Auditor): es el que ve el botón «Cobrar». */
  puedeCobrar: boolean
  /** Cobra ESA cuota concreta del modal de pendientes. */
  onCobrar: (acuerdo: AcuerdoConRelacion, fecha: string) => void
  /** Abre un archivo del bucket (contrato o comprobante) en otra pestaña: URL firmada. */
  onVerArchivo: (ruta: string) => void
  /** Genera y baja el contrato PDF de ese acuerdo (lo arma el padre, que tiene los datos). */
  onDescargarContrato: (acuerdo: AcuerdoConRelacion) => void
}) {
  const hoy = hoyISO()
  /**
   * El modal de pendientes, abierto desde una de las dos tarjetas:
   * `'todos'` desde «Por cobrar» (toda lo exigible) y `'atrasados'`
   * desde «En mora» (sólo lo vencido). Cerrado = `null`.
   */
  const [pendientes, setPendientes] = useState<'todos' | 'atrasados' | null>(null)

  /** Los acuerdos de ESTE proveedor (los de baja incluidos: existieron). */
  const suyos = useMemo(
    () => acuerdos.filter((a) => a.proveedor_id === proveedor.id),
    [acuerdos, proveedor.id]
  )
  /** Sus cobros, acotados por el acuerdo al que pertenecen. */
  const susCobros = useMemo(() => {
    const ids = new Set(suyos.map((a) => a.id))
    return cobros.filter((c) => ids.has(c.acuerdo_id))
  }, [cobros, suyos])

  /**
   * El CRONOGRAMA de cada acuerdo: una sola vez por acuerdo y después las
   * cuotas armadas con él (mismo camino que el Calendario).
   */
  const cronograma = useMemo(() => {
    const mapa = new Map<string, string[]>()
    for (const a of suyos) {
      mapa.set(a.id, fechasDeCobro(a.fecha_inicio, a.fecha_fin, a.frecuencia, a.dias_corte))
    }
    return mapa
  }, [suyos])

  const cuotas = useMemo<Cuota[]>(() => {
    const cobradas = new Map<string, CobroConAcuerdo>()
    for (const c of susCobros) cobradas.set(`${c.acuerdo_id}|${c.fecha}`, c)
    const lista: Cuota[] = []
    for (const a of suyos) {
      // La baja lógica se queda afuera del por cobrar y de la mora, igual
      // que en el Calendario y el Dashboard. El cobro registrado de un
      // acuerdo dado de baja SÍ cuenta como recaudado.
      if (a.activo === false) continue
      for (const fecha of cronograma.get(a.id) ?? []) {
        lista.push({ acuerdo: a, fecha, cobro: cobradas.get(`${a.id}|${fecha}`) ?? null })
      }
    }
    return lista
  }, [suyos, susCobros, cronograma])

  /* --- Las cifras ---------------------------------------------------------- */

  /** VALOR NEGOCIADO: monto por corte × nº de cortes, de TODOS sus acuerdos. */
  const negociado = useMemo(
    () => suyos.reduce((s, a) => s + (Number(a.monto_usd) || 0) * (cronograma.get(a.id)?.length ?? 0), 0),
    [suyos, cronograma]
  )
  const recaudado = useMemo(() => susCobros.reduce((s, c) => s + (Number(c.monto) || 0), 0), [susCobros])

  /** Lo que queda por cobrar YA EXIGIBLE (sin las bajas) y, adentro, lo que ya está en mora. */
  const exigibles = useMemo(() => cuotas.filter((c) => !c.cobro && c.fecha <= hoy), [cuotas, hoy])
  /**
   * Lo que NO entra en el modal porque todavía no toca cobrar: las cuotas
   * futuras. Se cuentan para el pie del modal — así el número de la
   * tarjeta no se siente a medias—, pero no se listan.
   */
  const futuras = useMemo(() => {
    const lista = cuotas.filter((c) => !c.cobro && c.fecha > hoy)
    return {
      cantidad: lista.length,
      monto: lista.reduce((s, c) => s + (Number(c.acuerdo.monto_usd) || 0), 0)
    }
  }, [cuotas, hoy])

  const { porCobrar, cuotasPendientes, cuotasHoy, mora, cuotasMora } = useMemo(() => {
    const listaMora = exigibles
      .filter((c) => c.fecha < hoy)
      .slice()
      .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0))
    return {
      porCobrar: exigibles.reduce((s, c) => s + (Number(c.acuerdo.monto_usd) || 0), 0),
      cuotasPendientes: exigibles.length,
      cuotasHoy: exigibles.filter((c) => c.fecha === hoy).length,
      mora: listaMora.reduce((s, c) => s + (Number(c.acuerdo.monto_usd) || 0), 0),
      cuotasMora: listaMora
    }
  }, [exigibles, hoy])

  /** Cumplimiento: cuotas cobradas sobre las que YA VENCIERON o están en curso. */
  const cumplimiento = useMemo(() => {
    const total = cuotas.length
    const cobradas = cuotas.filter((c) => c.cobro).length
    return { total, cobradas, pct: porcentaje(cobradas, total) }
  }, [cuotas])

  const estados = useMemo(() => {
    const vivos = suyos.filter((a) => a.activo !== false)
    return {
      vigentes: vivos.filter((a) => vigente(a, hoy)).length,
      vencidos: vivos.filter((a) => !vigente(a, hoy)).length,
      bajas: suyos.length - vivos.length
    }
  }, [suyos, hoy])

  /** Valor de los contratos que están corriendo HOY (los anillos lo usan de base). */
  const vigenteHoy = useMemo(
    () =>
      suyos
        .filter((a) => a.activo !== false && vigente(a, hoy))
        .reduce((s, a) => s + (Number(a.monto_usd) || 0) * (cronograma.get(a.id)?.length ?? 0), 0),
    [suyos, cronograma, hoy]
  )

  const sinContrato = suyos.filter((a) => !a.contrato).length
  const atrasoMasViejo = cuotasMora.length ? diasDeAtraso(cuotasMora[0].fecha, hoy) : 0

  /** Los cuatro anillos: todos en USD, cada uno con SU base (ver leyenda). */
  const anillos = useMemo<AnilloMedidor[]>(() => [
    {
      id: 'recaudado',
      etiqueta: 'Recaudado',
      valor: recaudado,
      base: negociado,
      baseTexto: 'del valor negociado',
      color: '#16a34a'
    },
    {
      id: 'por-cobrar',
      etiqueta: 'Por cobrar',
      valor: porCobrar,
      base: negociado,
      baseTexto: 'del valor negociado',
      color: '#d97706'
    },
    {
      id: 'mora',
      etiqueta: 'En mora',
      valor: mora,
      base: porCobrar,
      baseTexto: 'del total por cobrar',
      color: '#dc2626'
    },
    {
      id: 'vigente',
      etiqueta: 'Contratos vigentes',
      valor: vigenteHoy,
      base: negociado,
      baseTexto: 'del valor negociado',
      color: '#0b2545'
    }
  ], [recaudado, negociado, porCobrar, mora, vigenteHoy])

  /** Sus espacios, SIN repetir (un espacio puede haber tenido varios acuerdos). */
  const espacios = useMemo(() => {
    const mapa = new Map<string, NonNullable<AcuerdoConRelacion['espacio']>>()
    for (const a of suyos) if (a.espacio) mapa.set(a.espacio.id, a.espacio)
    return [...mapa.values()]
  }, [suyos])

  /** Sus últimos cobros: el listado ya viene ordenado por fecha descendente. */
  const ultimosCobros = susCobros.slice(0, 8)

  if (!suyos.length && !susCobros.length) {
    return (
      <section className="space-y-4">
        <Volver />
        <EmptyState
          title="Sin acuerdos con este proveedor"
          subtitle="Todavía no se firmó ningún acuerdo comercial con él. La alta se hace desde el Historial."
        />
      </section>
    )
  }

  return (
    <section className="space-y-4">
      <Volver />

      {/* CABECERA: quién es, con su color de lista. */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <span
          className="h-9 w-9 shrink-0 rounded-full border-2 border-white shadow"
          style={{ backgroundColor: colorDe(proveedor.color) }}
          aria-hidden
        />
        <div className="min-w-0">
          <h2 className="truncate text-base font-extrabold uppercase text-primary-900">{proveedor.nombre}</h2>
          {/* Cada dato con SU rótulo: antes iban pegados con « · » y no
              sabías qué era qué (teléfono contra correo, contra RIF). */}
          <dl className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
            {[
              { rotulo: 'RIF', valor: proveedor.rif },
              { rotulo: 'Contacto', valor: proveedor.contacto },
              { rotulo: 'Teléfono', valor: proveedor.telefono },
              { rotulo: 'Correo', valor: proveedor.correo },
              { rotulo: 'Término de pago', valor: proveedor.termino_pago }
            ]
              .filter((d) => d.valor)
              .map((d) => (
                <div key={d.rotulo} className="flex min-w-0 gap-1">
                  <dt className="shrink-0 font-semibold text-slate-400">{d.rotulo}:</dt>
                  <dd className="min-w-0 truncate text-slate-600">{d.valor}</dd>
                </div>
              ))}
            {![proveedor.rif, proveedor.contacto, proveedor.telefono, proveedor.correo].some(Boolean) ? (
              <span className="text-slate-400">Sin datos de contacto cargados</span>
            ) : null}
          </dl>
        </div>
        <div className="ml-auto flex flex-wrap gap-2 text-[11px]">
          {sinContrato ? (
            <span className="rounded-full bg-amber-100 px-2.5 py-1 font-bold text-amber-800">
              {sinContrato} {sinContrato === 1 ? 'acuerdo sin contrato' : 'acuerdos sin contrato'}
            </span>
          ) : null}
          {cuotasMora.length ? (
            <span className="rounded-full bg-red-100 px-2.5 py-1 font-bold text-red-700">
              {cuotasMora.length} {cuotasMora.length === 1 ? 'cuota en mora' : 'cuotas en mora'}
            </span>
          ) : (
            <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-bold text-emerald-700">Sin mora</span>
          )}
        </div>
      </div>

      {/* FILA DE INDICADORES: las seis cifras del negocio con este proveedor. */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="block text-xs font-semibold text-slate-500">Contratos</span>
          <p className="mt-1 text-2xl font-extrabold text-slate-900">{suyos.length}</p>
          <p className="text-[11px] text-slate-500">
            {estados.vigentes} vigentes · {estados.vencidos} vencidos · {estados.bajas} de baja
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="block text-xs font-semibold text-slate-500">Valor negociado</span>
          <p className="mt-1 text-2xl font-extrabold text-primary-700">{usd(negociado)}</p>
          <p className="text-[11px] text-slate-500">USD · monto por corte × nº de cortes</p>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="block text-xs font-semibold text-slate-500">Recaudado</span>
          <p className="mt-1 text-2xl font-extrabold text-emerald-600">{usd(recaudado)}</p>
          <p className="text-[11px] text-slate-500">
            {susCobros.length} {susCobros.length === 1 ? 'cobro registrado' : 'cobros registrados'}
            {negociado ? ` · ${porcentaje(recaudado, negociado)}% del negociado` : ''}
          </p>
        </div>
        {/* POR COBRAR (clickeable): sólo lo EXIGIBLE —lo atrasado y lo que
            vence hoy—, nunca lo futuro. Abre la lista. */}
        <button
          type="button"
          onClick={() => setPendientes('todos')}
          title="Ver el detalle de lo exigible: atrasado y lo que vence hoy"
          className="rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-amber-300 hover:bg-amber-50/40 cursor-pointer"
        >
          <span className="block text-xs font-semibold text-slate-500">Por cobrar</span>
          <p className="mt-1 text-2xl font-extrabold text-amber-600">{usd(porCobrar)}</p>
          <p className="text-[11px] text-slate-500">
            {cuotasPendientes} {cuotasPendientes === 1 ? 'cuota exigible' : 'cuotas exigibles'} · {cuotasHoy}{' '}
            {cuotasHoy === 1 ? 'vence' : 'vencen'} hoy
          </p>
          <span className="mt-1 block text-[11px] font-bold text-amber-700">Ver el detalle →</span>
        </button>
        {/* MORA (clickeable): la cifra que hoy importa. En rojo cuando hay
            deuda vencida, en verde cuando no queda nada atrasado; los dos
            casos abren la misma lista, filtrada en lo atrasado. */}
        <button
          type="button"
          onClick={() => setPendientes('atrasados')}
          title="Ver las cuotas atrasadas, con sus días de atraso"
          className="rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-red-300 hover:bg-red-50/40 cursor-pointer"
        >
          <span className="block text-xs font-semibold text-slate-500">En mora</span>
          <p className={`mt-1 text-2xl font-extrabold ${mora ? 'text-red-600' : 'text-emerald-600'}`}>
            {usd(mora)}
          </p>
          <p className="text-[11px] text-slate-500">
            {cuotasMora.length
              ? `${cuotasMora.length} ${cuotasMora.length === 1 ? 'cuota vencida' : 'cuotas vencidas'} · la más vieja, ${atrasoMasViejo} ${atrasoMasViejo === 1 ? 'día' : 'días'}`
              : 'nada vencido sin cobrar'}
          </p>
          <span className={`mt-1 block text-[11px] font-bold ${mora ? 'text-red-700' : 'text-emerald-700'}`}>
            Ver el detalle →
          </span>
        </button>
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="block text-xs font-semibold text-slate-500">Cumplimiento</span>
          <p
            className={`mt-1 text-2xl font-extrabold ${
              cumplimiento.pct === 100 ? 'text-emerald-600' : cumplimiento.cobradas ? 'text-amber-600' : 'text-red-600'
            }`}
          >
            {cumplimiento.pct}%
          </p>
          <p className="text-[11px] text-slate-500">
            {cumplimiento.cobradas} de {cumplimiento.total} cuotas cobradas
          </p>
        </div>
      </div>

      {/* EL MEDIDOR: los mismos cuatro anillos del dashboard, pero sólo de
          este proveedor. Cada % con su base, que no es la misma. */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900">Cómo va lo suyo</h3>
          <span className="rounded-full bg-primary-50 px-2.5 py-0.5 text-xs font-bold text-primary-800">
            Hoy · {fechaCorta(hoy)}
          </span>
        </div>
        <p className="text-xs text-slate-500">
          Cada anillo es un porcentaje sobre su base — la leyenda dice cuál es — y el monto en USD.
        </p>
        {negociado === 0 && recaudado === 0 ? (
          <p className="py-8 text-center text-sm text-slate-500">Sin cifras para mostrar todavía.</p>
        ) : (
          <div className="mt-4">
            <MedidorMes etiqueta={`proveedor ${proveedor.nombre}`} anillos={anillos} />
          </div>
        )}
      </div>

      {/* MOROSIDAD: el detalle de lo atrasado, de la cuota más vieja a la
          más nueva. Sin mora, el cartel verde que cierra la duda. */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900">Morosidad</h3>
          <span className={`text-xs font-bold ${mora ? 'text-red-600' : 'text-emerald-600'}`}>
            {usd(mora)} USD vencidos sin cobrar
          </span>
        </div>
        {cuotasMora.length === 0 ? (
          <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">
            Sin cuotas en mora: todo lo vencido está cobrado.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs font-bold uppercase tracking-wide text-slate-400">
                  <th className="px-3 py-2">Vencimiento</th>
                  <th className="px-3 py-2">Atraso</th>
                  <th className="px-3 py-2">Espacio</th>
                  <th className="px-3 py-2">Acuerdo</th>
                  <th className="px-3 py-2 text-right">Monto</th>
                </tr>
              </thead>
              <tbody>
                {cuotasMora.map((c) => {
                  const dias = diasDeAtraso(c.fecha, hoy)
                  return (
                    <tr key={`${c.acuerdo.id}|${c.fecha}`} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-mono text-xs font-semibold text-slate-700">
                        {fechaCorta(c.fecha)}
                      </td>
                      <td className="px-3 py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            dias > 30 ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {dias} {dias === 1 ? 'día' : 'días'}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs font-bold text-primary">
                        {c.acuerdo.espacio?.codigo ?? '—'}
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-600">
                        {fechaCorta(c.acuerdo.fecha_inicio)} → {fechaCorta(c.acuerdo.fecha_fin)}
                      </td>
                      <td className="px-3 py-2 text-right font-bold tabular-nums text-red-600">
                        {usd(Number(c.acuerdo.monto_usd) || 0)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* SUS ACUERDOS: cada uno con su cronograma, su estado y su cumplimiento. */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-base font-bold text-slate-900">Sus acuerdos</h3>
          <span className="text-xs text-slate-500">{suyos.length} en total</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs font-bold uppercase tracking-wide text-slate-400">
                <th className="px-3 py-2">Espacio</th>
                <th className="px-3 py-2">Vigencia</th>
                <th className="px-3 py-2">Cobro</th>
                <th className="px-3 py-2 text-right">Monto / corte</th>
                <th className="px-3 py-2">Tipo de pago</th>
                <th className="px-3 py-2">Cumplimiento</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2 text-right">Contrato</th>
              </tr>
            </thead>
            <tbody>
              {suyos.map((a) => {
                const fechas = cronograma.get(a.id) ?? []
                const cobradas = fechas.filter((f) => susCobros.some((c) => c.acuerdo_id === a.id && c.fecha === f)).length
                const pct = porcentaje(cobradas, fechas.length)
                const est = a.activo === false ? 'Baja' : vigente(a, hoy) ? 'Vigente' : 'Vencido'
                // Sacado a una constante para que el cierre del botón no
                // pierda el narrowing del ternario.
                const contrato = a.contrato
                return (
                  <tr key={a.id} className="border-t border-slate-100">
                    <td className="px-3 py-2">
                      <span className="font-mono text-xs font-bold text-primary">{a.espacio?.codigo ?? '—'}</span>
                      <span className="block text-[11px] text-slate-500">
                        {a.espacio ? tipoDe(a.espacio.tipo_id) : ''}
                        {a.espacio?.detalle ? ` · ${a.espacio.detalle}` : ''}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">
                      {fechaCorta(a.fecha_inicio)} → {fechaCorta(a.fecha_fin)}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">
                      {a.frecuencia}
                      {a.dias_corte?.length ? (
                        <span className="block text-[11px] text-slate-400">corte día {a.dias_corte.join(', ')}</span>
                      ) : null}
                      <span className="block text-[11px] text-slate-400">{fechas.length} cortes</span>
                    </td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-900">
                      {usd(a.monto_usd)}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">{a.tipo_pago}</td>
                    <td className="px-3 py-2">
                      <span
                        className={`text-xs font-bold tabular-nums ${
                          pct === 100 ? 'text-emerald-600' : cobradas ? 'text-amber-600' : 'text-red-600'
                        }`}
                        title={`${cobradas} de ${fechas.length} fechas cobradas`}
                      >
                        {cobradas}/{fechas.length} · {pct}%
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      <Badge color={est === 'Vigente' ? 2 : est === 'Vencido' ? 4 : 0}>{est}</Badge>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span className="inline-flex gap-1">
                        {/* EL CONTRATO SE GENERA: el PDF sale de los datos del
                            propio acuerdo, sin esperar el documento escaneado. */}
                        <ButtonIcon
                          onClick={() => onDescargarContrato(a)}
                          title="Descargar contrato (PDF)"
                          aria-label={`Descargar el contrato de ${a.espacio?.codigo ?? ''}`}
                        >
                          <FileDown className="h-3.5 w-3.5" />
                        </ButtonIcon>
                        {contrato ? (
                          <ButtonIcon
                            onClick={() => onVerArchivo(contrato)}
                            title="Ver contrato adjunto"
                            aria-label="Ver contrato adjunto"
                          >
                            <Paperclip className="h-3.5 w-3.5" />
                          </ButtonIcon>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ESPACIOS + ÚLTIMOS COBROS, lado a lado. */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900">Sus espacios</h3>
            <span className="text-xs text-slate-500">{espacios.length} distintos</span>
          </div>
          {espacios.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">Sin espacios asociados.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {espacios.map((e) => (
                <li key={e.id} className="flex items-center gap-3 py-2.5">
                  <span className="font-mono text-xs font-bold text-primary">{e.codigo}</span>
                  <span className="min-w-0 flex-1 truncate text-xs text-slate-600">
                    {tipoDe(e.tipo_id)}
                    {e.detalle ? ` · ${e.detalle}` : ''}
                  </span>
                  <span className="shrink-0 text-[11px] font-semibold text-slate-500">
                    {sucursales.find((s) => s.id === e.sucursal_id)?.nombre ?? '—'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-baseline justify-between gap-2">
            <h3 className="text-base font-bold text-slate-900">Últimos cobros</h3>
            <span className="text-xs text-slate-500">
              {susCobros.length} en total · {usd(recaudado)} USD
            </span>
          </div>
          {ultimosCobros.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">Todavía no se registró ningún cobro.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {ultimosCobros.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-2.5">
                  <span className="w-24 shrink-0 font-mono text-xs font-semibold text-slate-700">
                    {fechaCorta(c.fecha)}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-xs text-slate-600">
                    {c.acuerdo?.espacio?.codigo ?? '—'}
                    {c.pagado_en ? ` · pagado ${fechaCorta(c.pagado_en.slice(0, 10))}` : ''}
                  </span>
                  <span className="shrink-0 text-xs font-bold tabular-nums text-emerald-600">
                    {usd(Number(c.monto) || 0)}
                  </span>
                  {c.comprobante ? (
                    <ButtonIcon
                      onClick={() => onVerArchivo(c.comprobante as string)}
                      title={c.comprobante_tipo === 'pdf' ? 'Ver comprobante (PDF)' : 'Ver comprobante (imagen)'}
                      aria-label="Ver comprobante"
                    >
                      <Paperclip className="h-3.5 w-3.5" />
                    </ButtonIcon>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* EL MODAL DE PENDIENTES: se abre tocando las tarjetas «Por cobrar»
          y «En mora». Va con `key` para que el filtro nazca de la tarjeta
          que lo abrió y se resetee en cada apertura. */}
      {pendientes ? (
        <PendientesProveedor
          key={pendientes}
          cuotas={exigibles}
          futuras={futuras}
          proveedor={proveedor}
          puedeCobrar={puedeCobrar}
          iniciales={pendientes}
          onCerrar={() => setPendientes(null)}
          onCobrar={(a, fecha) => {
            // Se cierra éste para abrir el de cobrar: dos modales uno
            // encima del otro sólo estorban.
            setPendientes(null)
            onCobrar(a, fecha)
          }}
        />
      ) : null}
    </section>
  )
}

/** Volver a la lista de proveedores: la vista propia no se queda sin salida. */
function Volver() {
  return (
    <Link
      to="/acuerdos/proveedores"
      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 transition-colors hover:border-primary-300 hover:bg-primary-50 hover:text-primary-800"
    >
      <ArrowLeft className="h-4 w-4" />
      Volver a proveedores
    </Link>
  )
}
