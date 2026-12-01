import { useState } from 'react'
import { Badge, Button, Modal } from '../../components/ui'
import { enMora, hoyISO, usd, vencido } from '../../lib/acuerdos'
import type { AcuerdoConRelacion, Proveedor } from '../../lib/data/acuerdos'
import { descargarRelacionPendientes } from '../../lib/pdf/acuerdos'
import { FileDown } from 'lucide-react'

/** Una cuota EXIGIBLE: el acuerdo y la fecha de corte que ya toca cobrar. */
export type CuotaExigible = { acuerdo: AcuerdoConRelacion; fecha: string }

/** Lo que queda afuera por ser futuro, para decirlo en el pie del modal. */
export type Futuras = { cantidad: number; monto: number }

/**
 * PENDIENTES POR COBRAR DE UN PROVEEDOR (modal)
 * --------------------------------------------
 * La lista que se abre al tocar la tarjeta «Por cobrar» o «En mora» del
 * detalle del proveedor. Una sola regla, que es la que pide la pantalla:
 *
 *  - ENTRA todo lo exigible: acuerdos VIVOS (sin baja lógica) cuya fecha
 *    de corte ya llegó — `fecha <= hoy` — y que todavía no tiene cobro;
 *  - se separa en **ATRASADO** (`fecha < hoy`, con sus días) y **VENCE HOY**
 *    (`fecha == hoy`);
 *  - NO ENTRA nada futuro: las cuotas cuya fecha todavía no llegó se
 *    listan recién cuando toque cobrar. El pie dice cuántas hay y por
 *    cuánto, para que el número de la tarjeta no se sienta a medias.
 *
 * El cronograma no se recalcula acá: llega armado desde `DetalleProveedor`,
 * que usa el MISMO `fechasDeCobro` que el Calendario, el Dashboard y el
 * Historial. Sólo el Auditor ve el botón «Cobrar».
 */
export function PendientesProveedor({
  cuotas,
  futuras,
  proveedor,
  puedeCobrar,
  iniciales,
  onCerrar,
  onCobrar
}: {
  cuotas: CuotaExigible[]
  futuras: Futuras
  proveedor: Proveedor
  puedeCobrar: boolean
  /** Con qué filtro arranca: «todos» desde la tarjeta de por cobrar, «atrasados» desde la de mora. */
  iniciales: 'todos' | 'atrasados'
  onCerrar: () => void
  /** Registra el cobro de ESA cuota concreta (el padre abre su modal). */
  onCobrar: (acuerdo: AcuerdoConRelacion, fecha: string) => void
}) {
  const hoy = hoyISO()
  // El filtro nace de la tarjeta que lo abrió. Va con `key` desde el padre
  // (se remonta al abrir), así no hace falta un efecto que lo escriba.
  const [soloAtrasadas, setSoloAtrasadas] = useState(iniciales === 'atrasados')

  // Atrasado = `enMora` (la misma regla del Calendario): la fecha pasó y no
  // se cobró. Vence hoy = `fecha == hoy`, que todavía no es mora.
  const atrasadas = cuotas.filter((c) => enMora(c.fecha, false, hoy))
  const deHoy = cuotas.filter((c) => c.fecha === hoy)
  const lista = (soloAtrasadas ? atrasadas : cuotas)
    .slice()
    .sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : 0))

  const monto = (cs: CuotaExigible[]) => cs.reduce((s, c) => s + (Number(c.acuerdo.monto_usd) || 0), 0)
  const montoAtrasado = monto(atrasadas)
  const montoHoy = monto(deHoy)
  const montoExigible = monto(cuotas)

  /**
   * LA RELACIÓN PARA EL PROVEEDOR: baja exactamente lo que se está mirando
   * —si el filtro está en «Sólo atrasadas», sólo eso—, con los totales de
   * ese mismo alcance, para que el papel y la pantalla digan lo mismo.
   */
  const descargar = () => {
    const visiblesAtrasadas = lista.filter((c) => c.fecha < hoy)
    const visiblesHoy = lista.filter((c) => c.fecha === hoy)
    descargarRelacionPendientes({
      proveedor: {
        nombre: proveedor.nombre,
        rif: proveedor.rif,
        contacto: proveedor.contacto,
        telefono: proveedor.telefono,
        correo: proveedor.correo
      },
      fechaEmision: hoy,
      alcance: soloAtrasadas ? 'atrasadas' : 'todas',
      totales: {
        atrasado: monto(visiblesAtrasadas),
        atrasadoCuotas: visiblesAtrasadas.length,
        hoy: monto(visiblesHoy),
        hoyCuotas: visiblesHoy.length,
        exigible: monto(lista),
        exigibleCuotas: lista.length
      },
      futuras,
      filas: lista.map((c) => ({
        corte: c.fecha,
        diasAtraso:
          c.fecha < hoy
            ? Math.round((Date.parse(`${hoy}T12:00:00`) - Date.parse(`${c.fecha}T12:00:00`)) / 86400000)
            : null,
        espacio: c.acuerdo.espacio?.codigo ?? '-',
        acuerdo: { desde: c.acuerdo.fecha_inicio, hasta: c.acuerdo.fecha_fin },
        tipoPago: c.acuerdo.tipo_pago,
        monto: Number(c.acuerdo.monto_usd) || 0
      }))
    })
  }

  return (
    <Modal
      open
      onClose={onCerrar}
      title={`Pendientes por cobrar · ${proveedor.nombre}`}
      wide
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" onClick={onCerrar}>
            Cerrar
          </Button>
          <Button onClick={descargar} title="Descargar la relación en PDF para el proveedor">
            <FileDown className="h-4 w-4" /> Descargar relación (PDF)
          </Button>
        </div>
      }
    >
      {/* LAS TRES CIFRAS: lo atrasado, lo de hoy y lo exigible entre los dos. */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-red-100 bg-red-50 p-3">
          <span className="block text-[11px] font-bold uppercase tracking-wide text-red-500">Atrasado</span>
          <p className="mt-0.5 text-xl font-extrabold text-red-600">{usd(montoAtrasado)}</p>
          <p className="text-[11px] text-red-500">
            {atrasadas.length} {atrasadas.length === 1 ? 'cuota vencida' : 'cuotas vencidas'}
          </p>
        </div>
        <div className="rounded-xl border border-amber-100 bg-amber-50 p-3">
          <span className="block text-[11px] font-bold uppercase tracking-wide text-amber-600">Vence hoy</span>
          <p className="mt-0.5 text-xl font-extrabold text-amber-600">{usd(montoHoy)}</p>
          <p className="text-[11px] text-amber-600">
            {deHoy.length} {deHoy.length === 1 ? 'cuota' : 'cuotas'} con corte el {hoy.split('-').reverse().join('/')}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <span className="block text-[11px] font-bold uppercase tracking-wide text-slate-500">Exigible hoy</span>
          <p className="mt-0.5 text-xl font-extrabold text-slate-900">{usd(montoExigible)}</p>
          <p className="text-[11px] text-slate-500">
            {cuotas.length} {cuotas.length === 1 ? 'cuota sin cobrar' : 'cuotas sin cobrar'}
          </p>
        </div>
      </div>

      {/* FILTRO: todo lo exigible, o sólo lo atrasado (que es lo que abre
          la tarjeta de mora). */}
      <div className="mt-4 flex flex-wrap items-center gap-2" role="group" aria-label="Filtrar pendientes">
        {([
          { id: 'todos', label: 'Todas las exigibles' },
          { id: 'atrasados', label: `Sólo atrasadas (${atrasadas.length})` }
        ] as const).map((f) => {
          const activo = (f.id === 'atrasados') === soloAtrasadas
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => setSoloAtrasadas(f.id === 'atrasados')}
              aria-pressed={activo}
              className={
                activo
                  ? 'rounded-full bg-primary px-3 py-1.5 text-xs font-bold text-white'
                  : 'rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer'
              }
            >
              {f.label}
            </button>
          )
        })}
      </div>

      {/* LA LISTA: de la cuota más vieja a la más nueva. */}
      {lista.length === 0 ? (
        <p className="mt-4 rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700">
          {soloAtrasadas
            ? 'Sin cuotas atrasadas: todo lo vencido está cobrado.'
            : 'Sin cuotas exigibles para hoy.'}
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[620px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-left text-xs font-bold uppercase tracking-wide text-slate-400">
                <th className="px-3 py-2">Corte</th>
                <th className="px-3 py-2">Estado</th>
                <th className="px-3 py-2">Espacio</th>
                <th className="px-3 py-2">Acuerdo</th>
                <th className="px-3 py-2">Pago</th>
                <th className="px-3 py-2 text-right">Monto</th>
                {puedeCobrar ? <th className="px-3 py-2 text-right">Acción</th> : null}
              </tr>
            </thead>
            <tbody>
              {lista.map((c) => {
                const dias = c.fecha < hoy ? Math.round((Date.parse(`${hoy}T12:00:00`) - Date.parse(`${c.fecha}T12:00:00`)) / 86400000) : 0
                return (
                  <tr key={`${c.acuerdo.id}|${c.fecha}`} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-mono text-xs font-semibold text-slate-700">
                      {c.fecha.split('-').reverse().join('/')}
                    </td>
                    <td className="px-3 py-2">
                      {vencido(c.fecha, hoy) ? (
                        <Badge color={4}>
                          {dias} {dias === 1 ? 'día' : 'días'}
                        </Badge>
                      ) : (
                        <Badge color={3}>Vence hoy</Badge>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs font-bold text-primary">
                      {c.acuerdo.espacio?.codigo ?? '—'}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">
                      {c.acuerdo.fecha_inicio} → {c.acuerdo.fecha_fin}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">{c.acuerdo.tipo_pago}</td>
                    <td className="px-3 py-2 text-right font-bold tabular-nums text-slate-900">
                      {usd(Number(c.acuerdo.monto_usd) || 0)}
                    </td>
                    {puedeCobrar ? (
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => onCobrar(c.acuerdo, c.fecha)}
                          className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-white hover:bg-primary-700 cursor-pointer"
                          aria-label={`Cobrar la cuota del ${c.fecha}`}
                        >
                          Cobrar
                        </button>
                      </td>
                    ) : null}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* EL PIE: de dónde sale el número y qué queda afuera a propósito. */}
      <p className="mt-4 rounded-xl bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-500">
        Entra sólo lo exigible de acuerdos vivos: lo atrasado y lo que vence hoy.{' '}
        {futuras.cantidad
          ? `Quedan afuera ${futuras.cantidad} ${futuras.cantidad === 1 ? 'cuota futura' : 'cuotas futuras'} por ${usd(futuras.monto)} USD: se listan acá cuando llegue su fecha de corte.`
          : 'No hay cuotas futuras pendientes.'}
      </p>
    </Modal>
  )
}
