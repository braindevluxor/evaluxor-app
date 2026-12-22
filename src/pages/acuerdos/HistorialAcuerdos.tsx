import { useMemo, useState } from 'react'
import { Badge, Button, ButtonIcon, EmptyState, Select } from '../../components/ui'
import { colorDe, fechasDeCobro, porcentaje, usd, vigente } from '../../lib/acuerdos'
import type {
  AcuerdoConRelacion,
  CobroConAcuerdo,
  SucursalAcuerdo
} from '../../lib/data/acuerdos'
import { FileDown, Paperclip, Pencil, Trash2, X } from 'lucide-react'

/**
 * EL HISTORIAL DE RENTAS — Y LA GESTIÓN DE LOS ACUERDOS
 * -----------------------------------------------------
 * TODOS los acuerdos que existieron —vigentes, vencidos y dados de baja—
 * con su cumplimiento: cuántas de sus fechas de cobro quedaron registradas
 * y qué porcentaje lleva. Con filtros por sucursal, proveedor y estado para
 * revisar el funcionamiento de los acuerdos sin leer la lista entera.
 *
 * Es también donde se CREAN y se GESTIONAN: el botón «Nuevo acuerdo» vive
 * en la cabecera (`AcuerdosComerciales`), y cada fila ofrece editar, ver el
 * contrato, dar de baja, eliminar y —para el Auditor— cobrar. Los modales
 * y los confirmadores los pinta el padre, que es donde están los datos.
 *
 * Es el reverso del calendario: ahí se mira el día, acá se mira el espacio
 * a lo largo del tiempo.
 */
export function HistorialAcuerdos({
  acuerdos,
  cobros,
  sucursales,
  tipoDe,
  puedeGestionar,
  puedeCobrar,
  pendientesDe,
  onNuevo,
  onEditar,
  onBajar,
  onEliminar,
  onCobrar,
  onVerContrato,
  onDescargarContrato
}: {
  acuerdos: AcuerdoConRelacion[]
  cobros: CobroConAcuerdo[]
  sucursales: SucursalAcuerdo[]
  tipoDe: (id: string) => string
  /** Crea y gestiona (Coordinador de Acuerdos): el Líder sólo ve. */
  puedeGestionar: boolean
  /** Registra cobros y comprobantes (Auditor). */
  puedeCobrar: boolean
  /** Las cuotas de un acuerdo que todavía no se cobraron, de la más vieja a la más nueva. */
  pendientesDe: (a: AcuerdoConRelacion) => string[]
  /** Abre el formulario para crear un acuerdo. */
  onNuevo: () => void
  onEditar: (a: AcuerdoConRelacion) => void
  onBajar: (a: AcuerdoConRelacion) => void
  onEliminar: (a: AcuerdoConRelacion) => void
  onCobrar: (a: AcuerdoConRelacion) => void
  /** Abre el contrato adjunto en otra pestaña (URL firmada: el bucket es privado). */
  onVerContrato: (ruta: string) => void
  /** Genera y baja el contrato PDF de ese acuerdo (lo arma el padre, que tiene los datos). */
  onDescargarContrato: (a: AcuerdoConRelacion) => void
}) {
  const [sucursal, setSucursal] = useState('')
  const [proveedor, setProveedor] = useState('')
  const [estado, setEstado] = useState('Todos')

  const cobrosDe = useMemo(() => {
    const mapa = new Map<string, number>()
    for (const c of cobros) mapa.set(c.acuerdo_id, (mapa.get(c.acuerdo_id) ?? 0) + 1)
    return mapa
  }, [cobros])

  const proveedores = useMemo(() => {
    const mapa = new Map<string, string>()
    for (const a of acuerdos) if (a.proveedor) mapa.set(a.proveedor.id, a.proveedor.nombre)
    return [...mapa.entries()].sort((a, b) => a[1].localeCompare(b[1], 'es'))
  }, [acuerdos])

  const filas = useMemo(() => {
    return acuerdos.filter((a) => {
      if (sucursal && a.espacio?.sucursal_id !== sucursal) return false
      if (proveedor && a.proveedor_id !== proveedor) return false
      const est = !a.activo ? 'Baja' : vigente(a) ? 'Vigente' : 'Vencido'
      if (estado !== 'Todos' && est !== estado) return false
      return true
    })
  }, [acuerdos, sucursal, proveedor, estado])

  const cumplimiento = (a: AcuerdoConRelacion) => {
    const fechas = fechasDeCobro(a.fecha_inicio, a.fecha_fin, a.frecuencia, a.dias_corte)
    const cobradas = cobrosDe.get(a.id) ?? 0
    return { cobradas, total: fechas.length, pct: porcentaje(cobradas, fechas.length) }
  }

  if (!acuerdos.length) {
    return (
      <section className="space-y-4">
        <EmptyState
          title="Sin acuerdos en el historial"
          subtitle={
            puedeGestionar
              ? 'Creá el primer acuerdo: espacio, proveedor, fechas, monto y días de corte del cobro.'
              : 'Todavía no se registró ningún acuerdo comercial.'
          }
        />
        {/* El vacío es el momento de crear: sin esto el botón de la cabecera
            es lo único que ofrece el alta. */}
        {puedeGestionar ? (
          <div className="flex justify-center">
            <Button variant="primary" onClick={onNuevo}>
              Nuevo acuerdo
            </Button>
          </div>
        ) : null}
      </section>
    )
  }

  return (
    <section className="space-y-4">
      {/* Filtros: sucursal, proveedor y estado del acuerdo. */}
      <div className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:grid-cols-3">
        <div>
          <label htmlFor="hist-sucursal" className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Sucursal
          </label>
          <Select id="hist-sucursal" value={sucursal} onChange={(e) => setSucursal(e.target.value)}>
            <option value="">Todas</option>
            {sucursales.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nombre}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor="hist-proveedor" className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Proveedor
          </label>
          <Select id="hist-proveedor" value={proveedor} onChange={(e) => setProveedor(e.target.value)}>
            <option value="">Todos</option>
            {proveedores.map(([id, nombre]) => (
              <option key={id} value={id}>
                {nombre}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor="hist-estado" className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Estado
          </label>
          <Select id="hist-estado" value={estado} onChange={(e) => setEstado(e.target.value)}>
            {['Todos', 'Vigente', 'Vencido', 'Baja'].map((e) => (
              <option key={e} value={e}>
                {e}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full min-w-[1040px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs font-bold uppercase tracking-wide text-slate-400">
              <th className="px-4 py-3">Espacio</th>
              <th className="px-4 py-3">Sucursal</th>
              <th className="px-4 py-3">Proveedor</th>
              <th className="px-4 py-3">Vigencia</th>
              <th className="px-4 py-3 text-right">Monto</th>
              <th className="px-4 py-3">Cumplimiento</th>
              <th className="px-4 py-3">Estado</th>
              {/* Siempre: la columna también lleva el botón de descargar el
                  contrato, que no depende de ningún permiso. */}
              <th className="px-4 py-3 text-right">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {filas.map((a) => {
              const cum = cumplimiento(a)
              const est = !a.activo ? 'Baja' : vigente(a) ? 'Vigente' : 'Vencido'
              const suc = sucursales.find((s) => s.id === a.espacio?.sucursal_id)?.nombre ?? '—'
              // Sólo el Auditor cobra, y sólo si le queda algo sin pagar
              // (mismo cronograma que el calendario, así que las dos vistas
              // nunca discrepan).
              const pendientes = puedeCobrar ? pendientesDe(a) : []
              // Sacado a una constante para que el cierre del botón no pierda
              // el narrowing del ternario.
              const contrato = a.contrato
              return (
                <tr key={a.id} className="border-t border-slate-100">
                  <td className="px-4 py-3">
                    <span className="font-mono text-xs font-bold text-primary">{a.espacio?.codigo ?? '—'}</span>
                    <span className="block text-xs text-slate-500">
                      {a.espacio ? tipoDe(a.espacio.tipo_id) : ''}
                      {a.espacio?.detalle ? ` · ${a.espacio.detalle}` : ''}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{suc}</td>
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-2 font-semibold text-slate-800">
                      <span
                        className="h-3 w-3 shrink-0 rounded-full"
                        style={{ backgroundColor: colorDe(a.proveedor?.color) }}
                        aria-hidden
                      />
                      {a.proveedor?.nombre ?? '—'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {a.fecha_inicio} → {a.fecha_fin}
                  </td>
                  <td className="px-4 py-3 text-right font-bold tabular-nums text-slate-900">
                    {usd(a.monto_usd)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`text-xs font-bold tabular-nums ${
                        cum.pct === 100 ? 'text-emerald-600' : cum.cobradas ? 'text-amber-600' : 'text-red-600'
                      }`}
                      title={`${cum.cobradas} de ${cum.total} fechas cobradas`}
                    >
                      {cum.cobradas}/{cum.total} · {cum.pct}%
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <Badge color={est === 'Vigente' ? 2 : est === 'Vencido' ? 4 : 0}>{est}</Badge>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="inline-flex gap-1">
                      {/* EL CONTRATO SE GENERA: el PDF sale de los datos del
                          propio acuerdo, sin esperar el documento escaneado.
                          Lo puede bajar cualquiera que vea el módulo. */}
                      <ButtonIcon
                        onClick={() => onDescargarContrato(a)}
                        title="Descargar contrato (PDF)"
                        aria-label={`Descargar el contrato de ${a.proveedor?.nombre ?? ''}`}
                      >
                        <FileDown className="h-3.5 w-3.5" />
                      </ButtonIcon>
                      {/* COBRAR: la otra puerta del Auditor, además del
                          calendario; registra con la misma función y la
                          misma RLS. */}
                      {pendientes.length ? (
                        <button
                          type="button"
                          onClick={() => onCobrar(a)}
                          title={`Cobrar (${pendientes.length} ${pendientes.length === 1 ? 'cuota' : 'cuotas'} sin pagar)`}
                          aria-label={`Cobrar cuotas de ${a.proveedor?.nombre ?? ''}`}
                          className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-white hover:bg-primary-700 cursor-pointer"
                        >
                          Cobrar
                        </button>
                      ) : null}
                      {contrato ? (
                        <ButtonIcon
                          onClick={() => onVerContrato(contrato)}
                          title="Ver contrato adjunto"
                          aria-label={`Ver el contrato de ${a.proveedor?.nombre ?? ''}`}
                        >
                          <Paperclip className="h-3.5 w-3.5" />
                        </ButtonIcon>
                      ) : null}
                      {puedeGestionar ? (
                        <>
                          <ButtonIcon
                            onClick={() => onEditar(a)}
                            title="Editar acuerdo"
                            aria-label={`Editar acuerdo de ${a.proveedor?.nombre ?? ''}`}
                          >
                            <Pencil className="h-4 w-4" />
                          </ButtonIcon>
                          {a.activo ? (
                            <ButtonIcon
                              variant="dangerGhost"
                              onClick={() => onBajar(a)}
                              title="Dar de baja (queda en el historial)"
                              aria-label={`Dar de baja el acuerdo de ${a.proveedor?.nombre ?? ''}`}
                            >
                              <X className="h-4 w-4" />
                            </ButtonIcon>
                          ) : null}
                          <ButtonIcon
                            variant="dangerGhost"
                            onClick={() => onEliminar(a)}
                            title="Eliminar definitivamente (con sus cobros)"
                            aria-label={`Eliminar el acuerdo de ${a.proveedor?.nombre ?? ''}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </ButtonIcon>
                        </>
                      ) : null}
                      </span>
                    </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {!filas.length ? (
        <EmptyState title="Nada con esos filtros" subtitle="Probá sacar alguno para ver más acuerdos." />
      ) : null}
    </section>
  )
}
