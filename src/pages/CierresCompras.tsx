/**
 * DESGLOSES DEL CIERRE DE KPI DE COMPRAS
 * ---------------------------------------
 * Los paneles que se despliegan bajo cada punto importado de Compras:
 * la tabla de rentabilidad CON el espacio para definir la banda de
 * utilidad de cada departamento, la de objetivos de ventas con su
 * ponderación configurable, la de frecuencia de despacho por proveedor y
 * sucursal, y la de órdenes de compra que incumplen su regla.
 *
 * Viven fuera de `Cierres.tsx` (que ya es enorme) y son de sólo
 * presentación: reciben el resultado ya calculado y avisan por callback
 * cuando el Líder cambia una banda o la ponderación — quien recalcula y
 * persiste es la pantalla.
 */

import { Fragment, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { Badge, cn } from '../components/ui'
import {
  DEPARTAMENTOS_FUERA_DE_LA_RENTABILIDAD,
  llaveDeDepartamento,
  MINIMO_DESPACHOS,
  resumenDeCompradores,
  UMBRAL_DEPARTAMENTOS_POR_SUCURSAL,
  type FilaObjetivos,
  type ResultadoComparativa,
  type ResultadoFrecuencia,
  type ResultadoMetasSucursales,
  type ResultadoObjetivos,
  type ResultadoOc,
  type ResultadoRentabilidad
} from '../lib/cierresCompras'

/**
 * El ID del `<datalist>` con los compradores de la nómina. Los desgloses
 * de departamento lo comparten: sólo uno está desplegado a la vez, y si
 * la nómina no cargó el campo igual funciona tecleando a mano.
 */
const ID_NOMINA_COMPRADORES = 'cierres-compradores-nomina'

/** La lista de sugerencias de compradores (sólo-lectura si está vacía). */
function NominaCompradores({ nomina }: { nomina: readonly string[] }) {
  if (nomina.length === 0) return null
  return (
    <datalist id={ID_NOMINA_COMPRADORES}>
      {nomina.map((n) => (
        <option key={n} value={n} />
      ))}
    </datalist>
  )
}

/**
 * EL COMPRADOR DE UN DEPARTAMENTO: texto tal cual (sólo-lectura) o campo
 * con la sugerencia de la nómina cuando `editable` —el mismo patrón que
 * `CampoBanda`, guardando con `onComprador` al salir del campo.
 */
function CampoComprador({
  valor,
  departamento,
  editable,
  nomina,
  onComprador
}: {
  valor: string
  departamento: string
  editable: boolean
  nomina: readonly string[]
  onComprador: (departamento: string, texto: string) => void
}) {
  if (!editable) {
    return valor ? (
      <span className="font-semibold text-slate-700">{valor}</span>
    ) : (
      <span className="text-slate-400">—</span>
    )
  }
  return (
    <input
      type="text"
      list={nomina.length > 0 ? ID_NOMINA_COMPRADORES : undefined}
      defaultValue={valor}
      placeholder="Sin asignar"
      aria-label={`Comprador de ${departamento}`}
      onBlur={(e) => onComprador(departamento, e.target.value)}
      className="w-44 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-semibold focus:border-primary focus:outline-none"
    />
  )
}

/** El título del panel, con la fecha de importación. */
function Titulo({ children, creado }: { children: ReactNode; creado: string }) {
  return (
    <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">{children} · {creado}</p>
  )
}

/** `2026-12-01` → `01/12/2026`; vacío → «—». */
function fechaCorta(iso: string): string {
  if (!iso) return '—'
  const [a, m, d] = iso.split('-')
  return `${d}/${m}/${a}`
}

/** El % o «—» con la misma tipografía tabular de las otras tablas. */
function pct(n: number | null): string {
  return n === null ? '—' : `${n}%`
}

/** `965683.04` → `965.683,04`: ventas y metas sin símbolo. */
function num(n: number): string {
  return new Intl.NumberFormat('es-VE', { maximumFractionDigits: 2 }).format(n)
}

/**
 * RENTABILIDAD: una fila por departamento con su utilidad, SU BANDA y el
 * resultado. Cuando `editable` (sólo el Líder y con el cierre abierto),
 * las dos celdas de la banda son campos que se guardan con `onBanda` al
 * salir del campo.
 */
export function DetalleRentabilidad({
  r,
  creado,
  editable,
  onBanda
}: {
  r: ResultadoRentabilidad
  creado: string
  editable: boolean
  onBanda: (departamento: string, campo: 'min' | 'max', texto: string) => void
}) {
  return (
    <>
      <Titulo creado={creado}>Bandas de utilidad por departamento</Titulo>
      <div className="-mx-1 overflow-x-auto px-1">
        <table className="w-full min-w-[560px] text-xs">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
              <th className="py-1 pr-4">Departamento</th>
              <th className="py-1 pr-4 text-right">Utilidad</th>
              <th className="py-1 pr-4 text-right">Banda mín.</th>
              <th className="py-1 pr-4 text-right">Banda máx.</th>
              <th className="py-1 text-right">Resultado</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b-2 border-slate-300">
              <td className="py-1.5 pr-4 font-black text-slate-900">Total del período</td>
              <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                {r.evaluables} de {r.departamentos} con banda
              </td>
              <td colSpan={2} className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                {r.cumplen} dentro
              </td>
              <td className="py-1.5 text-right">
                {r.porcentaje === null ? (
                  <Badge color={0}>Sin bandas</Badge>
                ) : (
                  <Badge color={r.porcentaje > 0 ? 2 : 4}>{pct(r.porcentaje)}</Badge>
                )}
              </td>
            </tr>
            {r.excluidos > 0 ? (
              <tr className="border-t border-slate-100 bg-slate-50">
                <td colSpan={5} className="py-1.5 text-[11px] font-semibold text-slate-500">
                  {r.excluidos} departamento{r.excluidos === 1 ? '' : 's'} fuera del cálculo (
                  {DEPARTAMENTOS_FUERA_DE_LA_RENTABILIDAD})
                </td>
              </tr>
            ) : null}
            {r.filas.map((f) => (
              <tr key={f.departamento} className="border-t border-slate-100">
                <td className="py-1.5 pr-4 font-semibold text-slate-700">{f.departamento}</td>
                <td
                  className={cn(
                    'py-1.5 pr-4 text-right font-bold tabular-nums',
                    f.utilidad === null ? 'text-slate-400' : 'text-slate-700'
                  )}
                >
                  {f.utilidad === null ? '—' : `${f.utilidad}%`}
                </td>
                <td className="py-1.5 pr-4 text-right">
                  <CampoBanda
                    valor={f.banda?.min ?? ''}
                    campo="min"
                    departamento={f.departamento}
                    editable={editable}
                    onBanda={onBanda}
                    rotulo={`Banda mínima de ${f.departamento}`}
                  />
                </td>
                <td className="py-1.5 pr-4 text-right">
                  <CampoBanda
                    valor={f.banda?.max ?? ''}
                    campo="max"
                    departamento={f.departamento}
                    editable={editable}
                    onBanda={onBanda}
                    rotulo={`Banda máxima de ${f.departamento}`}
                  />
                </td>
                <td className="py-1.5 text-right">
                  {f.banda === null ? (
                    <Badge color={0}>Sin banda</Badge>
                  ) : f.utilidad === null ? (
                    <Badge color={0}>Sin utilidad</Badge>
                  ) : f.cumple ? (
                    <Badge color={2}>Aprueba</Badge>
                  ) : (
                    <Badge color={4}>No aprueba</Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
        Cada departamento aprueba si su utilidad cae <b>dentro de su banda</b> (mín–máx). El punto es el{' '}
        <b>% de departamentos dentro de banda</b>. <b>Sin banda cargada no se calcula</b>: el archivo queda
        importado pero el punto se declara recién cuando estén todas. Las bandas se guardan en el catálogo
        —se reusan el mes que viene— y las edita sólo el Líder. El comprador de cada departamento se asigna
        desde «Distribución por comprador», en la cabecera.
      </p>
    </>
  )
}

/** Un extremo de la banda: sólo-lectura o campo según `editable`. */
function CampoBanda({
  valor,
  campo,
  departamento,
  editable,
  onBanda,
  rotulo
}: {
  valor: number | ''
  campo: 'min' | 'max'
  departamento: string
  editable: boolean
  onBanda: (departamento: string, campo: 'min' | 'max', texto: string) => void
  rotulo: string
}) {
  if (!editable) {
    return <span className="font-semibold tabular-nums text-slate-600">{valor === '' ? '—' : valor}</span>
  }
  return (
    <input
      type="number"
      min={0}
      max={100}
      step={0.5}
      defaultValue={valor}
      aria-label={rotulo}
      onBlur={(e) => onBanda(departamento, campo, e.target.value)}
      className="w-20 rounded-lg border border-slate-200 px-2 py-1 text-right text-[11px] font-bold tabular-nums focus:border-primary focus:outline-none"
    />
  )
}

/**
 * OBJETIVOS EN LAS VENTAS: el resumen de las DOS sub-reglas, la
 * PONDERACIÓN configurable (sólo el Líder) y la fila por fila con lo que
 * se comparó — mes anterior, mes actual, meta, ¿creció?, ¿alcanzó?.
 */
export function DetalleObjetivos({
  r,
  editable,
  onPonderacion
}: {
  r: ResultadoObjetivos
  editable: boolean
  onPonderacion: (crecimiento: number, metas: number) => void
}) {
  return (
    <>
      <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
        Crecimiento intermensual y alcance de metas
      </p>
      <div className="mb-2 flex flex-wrap items-end gap-3">
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">
            Crecimiento intermensual
          </span>
          <span className="text-sm font-extrabold tabular-nums text-slate-800">
            {r.crecimiento.porcentaje === null ? '—' : `${r.crecimiento.porcentaje}%`}
          </span>
          <span className="ml-1 text-[11px] text-slate-500">
            {r.crecimiento.cumplen} de {r.crecimiento.evaluados} crecieron
          </span>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">
            Alcance de metas
          </span>
          <span className="text-sm font-extrabold tabular-nums text-slate-800">
            {r.metas.porcentaje === null ? '—' : `${r.metas.porcentaje}%`}
          </span>
          <span className="ml-1 text-[11px] text-slate-500">
            {r.metas.cumplen} de {r.metas.evaluados} alcanzaron
          </span>
        </div>
        <div className="flex items-center gap-1.5 rounded-lg border border-primary-100 bg-primary-50 px-3 py-2">
          <span className="text-[10px] font-bold uppercase tracking-wide text-primary-700">Ponderación</span>
          {editable ? (
            <>
              <input
                type="number"
                min={0}
                max={100}
                step={5}
                defaultValue={r.ponderacion.crecimiento}
                aria-label="Peso del crecimiento intermensual"
                onBlur={(e) => {
                  const n = Number(e.target.value.replace(',', '.'))
                  if (!Number.isFinite(n) || n < 0 || n > 100) return
                  const c = Math.round(n)
                  onPonderacion(c, 100 - c)
                }}
                className="w-16 rounded-lg border border-slate-200 px-2 py-1 text-right text-[11px] font-bold tabular-nums focus:border-primary focus:outline-none"
              />
              <span className="text-[11px] font-bold text-primary-700">/</span>
              <span className="text-[11px] font-bold tabular-nums text-primary-700">
                {100 - r.ponderacion.crecimiento}
              </span>
            </>
          ) : (
            <span className="text-sm font-extrabold tabular-nums text-primary-700">
              {r.ponderacion.crecimiento}/{r.ponderacion.metas}
            </span>
          )}
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
          <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-400">Punto</span>
          <span className="text-sm font-extrabold tabular-nums text-slate-900">
            {r.porcentaje === null ? '—' : `${r.porcentaje}%`}
          </span>
        </div>
      </div>
      <div className="-mx-1 overflow-x-auto px-1">
        <table className="w-full min-w-[640px] text-xs">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
              <th className="py-1 pr-4">Departamento</th>
              <th className="py-1 pr-4 text-right">Mes anterior</th>
              <th className="py-1 pr-4 text-right">Mes actual</th>
              <th className="py-1 pr-4 text-right">Meta</th>
              <th className="py-1 pr-4 text-right">Crecimiento</th>
              <th className="py-1 text-right">Alcanza meta</th>
            </tr>
          </thead>
          <tbody>
            {r.filas.map((f) => (
              <FilaObjetivosRow key={f.departamento} f={f} />
            ))}
            {r.filas.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-3 text-center text-xs font-semibold text-slate-500">
                  Los archivos no traen departamentos comparables.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
        <b>Crecimiento</b>: el mes actual tiene que ser <b>mayor</b> que el anterior (aunque sea por 1 unidad);
        los departamentos sin mes anterior quedan afuera del conteo. <b>Alcanza meta</b>: las ventas actuales
        llegan a la meta; sin meta cargada, la fila queda afuera. El punto es el <b>promedio ponderado</b> de
        las dos sub-reglas con el peso de arriba —lo define el Líder—.{' '}
        {r.excluidos > 0 ? (
          <>
            <b>{r.excluidos} departamento{r.excluidos === 1 ? '' : 's'} fuera del cálculo</b> (MERCADEO,
            SERVICIOS GENERALes, IMPORTADOS), igual que en Rentabilidad.
          </>
        ) : null}
      </p>
    </>
  )
}

function FilaObjetivosRow({ f }: { f: FilaObjetivos }) {
  const num = (n: number | null) =>
    n === null ? <span className="text-slate-400">—</span> : <span className="tabular-nums">{n}</span>
  return (
    <tr className="border-t border-slate-100">
      <td className="py-1.5 pr-4 font-semibold text-slate-700">{f.departamento}</td>
      <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">{num(f.anterior)}</td>
      <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-800">{num(f.actual)}</td>
      <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">{num(f.meta)}</td>
      <td className="py-1.5 pr-4 text-right">
        {f.crece === null ? (
          <Badge color={0}>Sin anterior</Badge>
        ) : f.crece ? (
          <Badge color={2}>Sí</Badge>
        ) : (
          <Badge color={4}>No</Badge>
        )}
      </td>
      <td className="py-1.5 text-right">
        {f.alcanza === null ? (
          <Badge color={0}>Sin meta</Badge>
        ) : f.alcanza ? (
          <Badge color={2}>Sí</Badge>
        ) : (
          <Badge color={4}>No</Badge>
        )}
      </td>
    </tr>
  )
}

/**
 * METAS POR VENTAS (Red de sucursales): el desglose POR TIENDA de la
 * regla — cada sucursal con sus departamentos que llegaron a su meta y si
 * junta el umbral (≥70 % de sus departamentos). Es el MISMO cálculo que
 * da el % del punto, partido por tienda para ver quién jala y quién no.
 * Las que cumplen primero; después, de la que más llegó a la que menos.
 */
export function DetalleMetasPorTienda({
  r,
  creado
}: {
  r: ResultadoMetasSucursales
  creado: string
}) {
  /** La sucursal con su desglose de departamentos abierto (una a la vez). */
  const [abierta, setAbierta] = useState<string | null>(null)
  const pctDe = (t: { cumple: number; departamentos: number }) =>
    t.departamentos === 0 ? '—' : `${Math.round((t.cumple / t.departamentos) * 10000) / 100}%`
  return (
    <>
      <Titulo creado={creado}>
        Metas por tienda (≥{UMBRAL_DEPARTAMENTOS_POR_SUCURSAL} % de sus departamentos)
      </Titulo>
      <div className="-mx-1 overflow-x-auto px-1">
        <table className="w-full min-w-[560px] text-xs">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
              <th className="py-1 pr-4">Sucursal</th>
              <th className="py-1 pr-4 text-right">Departamentos en meta</th>
              <th className="py-1 pr-4 text-right">Cumplimiento</th>
              <th className="py-1 text-right">Resultado</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b-2 border-slate-300">
              <td className="py-1.5 pr-4 font-black text-slate-900">Total del período</td>
              <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                {r.departamentosCumplen} de {r.departamentos}
              </td>
              <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                {r.porcentaje === null ? '—' : pct(r.porcentaje)}
              </td>
              <td className="py-1.5 text-right">
                {r.porcentaje === null ? (
                  <Badge color={0}>Sin datos</Badge>
                ) : r.porcentaje > 0 ? (
                  <Badge color={2}>Aprueba</Badge>
                ) : (
                  <Badge color={4}>No aprueba</Badge>
                )}
              </td>
            </tr>
            {r.tiendas.map((t) => (
              <Fragment key={t.sucursal}>
                <tr className="border-t border-slate-100">
                  <td className="py-1.5 pr-4">
                    <span className="font-semibold text-slate-700">{t.sucursal}</span>
                    {/* VENDIÓ PERO NO TIENE META: la tienda existe en el
                        archivo de ventas y no en el de metas — se muestra
                        con su aviso y sin nada que juzgar. */}
                    {t.sinMeta ? (
                      <Badge color={0}>Sin meta en el archivo</Badge>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setAbierta((a) => (a === t.sucursal ? null : t.sucursal))}
                        aria-expanded={abierta === t.sucursal}
                        aria-label={`Ver los departamentos de ${t.sucursal}`}
                        title="Ver los departamentos de la sucursal"
                        className="ml-2 inline-flex items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-bold text-primary-700 transition-colors hover:bg-primary-100"
                      >
                        <ChevronDown
                          className={cn('h-3.5 w-3.5 transition-transform', abierta === t.sucursal && 'rotate-180')}
                        />
                        Departamentos
                      </button>
                    )}
                  </td>
                  <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                    {t.sinMeta ? '—' : `${t.cumple} de ${t.departamentos}`}
                  </td>
                  <td
                    className={cn(
                      'py-1.5 pr-4 text-right font-bold tabular-nums',
                      t.sinMeta ? 'text-slate-400' : t.cumpleUmbral ? 'text-emerald-600' : 'text-red-600'
                    )}
                  >
                    {pctDe(t)}
                  </td>
                  <td className="py-1.5 text-right">
                    {t.sinMeta ? (
                      <Badge color={0}>Sin meta</Badge>
                    ) : t.cumpleUmbral ? (
                      <Badge color={2}>Cumple</Badge>
                    ) : (
                      <Badge color={4}>No cumple</Badge>
                    )}
                  </td>
                </tr>
                {abierta === t.sucursal ? (
                  <tr className="border-t border-slate-100 bg-slate-50">
                    <td colSpan={4} className="px-4 py-3">
                      <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                        Departamentos de {t.sucursal}
                      </p>
                      <table className="w-full min-w-[420px] text-xs">
                        <thead>
                          <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                            <th className="py-1 pr-4">Departamento</th>
                            <th className="py-1 pr-4 text-right">Ventas</th>
                            <th className="py-1 pr-4 text-right">Meta</th>
                            <th className="py-1 text-right">Llegó a la meta</th>
                          </tr>
                        </thead>
                        <tbody>
                          {t.detalle.map((d) => (
                            <tr key={d.departamento} className="border-t border-slate-100">
                              <td className="py-1.5 pr-4 font-semibold text-slate-700">
                                {d.departamento}
                              </td>
                              <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                {num(d.ventas)}
                              </td>
                              <td className="py-1.5 pr-4 text-right tabular-nums text-slate-600">
                                {num(d.meta)}
                              </td>
                              <td className="py-1.5 text-right">
                                {d.cumple ? (
                                  <Badge color={2}>Cumple</Badge>
                                ) : (
                                  <Badge color={4}>No cumple</Badge>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
        Una tienda <b>cumple</b> si <b>≥{UMBRAL_DEPARTAMENTOS_POR_SUCURSAL} % de sus departamentos</b> llegó a
        su meta. El punto es el <b>% de sucursales que cumplen</b> y paga <b>proporcional</b> (peso × %/100).
        Las sucursales van de las que cumplen a las que menos llegaron.
      </p>
    </>
  )
}

/**
 * FRECUENCIA DE DESPACHO: cada par proveedor × sucursal con su conteo.
 * Los de recepción 0 van aparte con su badge — no son contemplados.
 */
export function DetalleFrecuencia({ r, creado }: { r: ResultadoFrecuencia; creado: string }) {
  return (
    <>
      <Titulo creado={creado}>Despachos por proveedor y sucursal</Titulo>
      <div className="-mx-1 overflow-x-auto px-1">
        <table className="w-full min-w-[640px] text-xs">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
              <th className="py-1 pr-4">Proveedor</th>
              <th className="py-1 pr-4">Sucursal</th>
              <th className="py-1 pr-4 text-right">Despachos</th>
              <th className="py-1 text-right">Resultado</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b-2 border-slate-300">
              <td className="py-1.5 pr-4 font-black text-slate-900" colSpan={2}>
                Total del período
              </td>
              <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                {r.evaluados} pares
              </td>
              <td className="py-1.5 text-right">
                {r.porcentaje === null ? (
                  <Badge color={0}>Sin datos</Badge>
                ) : r.porcentaje > 0 ? (
                  <Badge color={2}>Aprueba</Badge>
                ) : (
                  <Badge color={4}>No aprueba</Badge>
                )}
              </td>
            </tr>
            {r.pares.map((p) => (
              <tr key={`${p.proveedor}|${p.sucursal}`} className="border-t border-slate-100">
                <td className="py-1.5 pr-4 font-semibold text-slate-700">{p.proveedor}</td>
                <td className="py-1.5 pr-4 text-slate-600">{p.sucursal}</td>
                <td
                  className={cn(
                    'py-1.5 pr-4 text-right font-bold tabular-nums',
                    p.recibio ? (p.cumple ? 'text-emerald-600' : 'text-red-600') : 'text-slate-400'
                  )}
                >
                  {p.despachos}
                </td>
                <td className="py-1.5 text-right">
                  {!p.recibio ? (
                    <Badge color={0}>Recepción 0</Badge>
                  ) : p.cumple ? (
                    <Badge color={2}>Aprueba</Badge>
                  ) : (
                    <Badge color={4}>No aprueba</Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
        Cada par <b>proveedor × sucursal</b> necesita al menos <b>{MINIMO_DESPACHOS} despachos</b> en el mes.
        Las sucursales con <b>recepción 0</b> del proveedor no son contempladas —quedan fuera del cálculo—.
        El punto es <b>binario</b>: 100 % sólo si todos los pares evaluados llegan al mínimo.
      </p>
    </>
  )
}

/**
 * ÓRDENES DE COMPRA: TODAS las filas juzgadas — las que CUMPLEN, las que
 * NO (con su motivo) y las que quedaron sin datos para juzgarlas—, porque
 * el usuario necesita ver tanto los logrados como los no logrados.
 */
export function DetalleOc({
  r,
  creado,
  regla
}: {
  r: ResultadoOc
  creado: string
  regla: 'abiertas' | 'no_programadas'
}) {
  return (
    <>
      <Titulo creado={creado}>
        {regla === 'abiertas' ? 'OC abiertas anteriores a un despacho' : 'OC emitidas el mismo día que una recepción'}
      </Titulo>
      <div className="-mx-1 overflow-x-auto px-1">
        <table className="w-full min-w-[640px] text-xs">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
              <th className="py-1 pr-4">Orden de compra</th>
              <th className="py-1 pr-4">Proveedor</th>
              <th className="py-1 pr-4">Localización</th>
              <th className="py-1 pr-4">Fecha OC</th>
              <th className="py-1 pr-4">Últ. recepción</th>
              <th className="py-1 text-right">Resultado</th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-b-2 border-slate-300">
              <td className="py-1.5 pr-4 font-black text-slate-900">Total del período</td>
              <td colSpan={4} className="py-1.5 pr-4 font-bold tabular-nums text-slate-900">
                {r.oc} OC · {r.evaluable} evaluables · {r.incumplidas.length} incumplen
              </td>
              <td className="py-1.5 text-right">
                {r.porcentaje === null ? (
                  <Badge color={0}>Sin datos</Badge>
                ) : r.porcentaje > 0 ? (
                  <Badge color={2}>Aprueba</Badge>
                ) : (
                  <Badge color={4}>No aprueba</Badge>
                )}
              </td>
            </tr>
            {r.filas.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-3 text-center text-xs font-semibold text-slate-500">
                  {r.evaluable > 0
                    ? 'Ninguna OC incumple la regla: nada que corregir.'
                    : 'No se pudo cruzar ninguna OC con las recepciones del proveedor.'}
                </td>
              </tr>
            ) : (
              r.filas.map((f, idx) => (
                <tr key={`${f.orden}-${idx}`} className="border-t border-slate-100">
                  <td className="py-1.5 pr-4 font-semibold tabular-nums text-slate-700">{f.orden}</td>
                  <td className="py-1.5 pr-4 text-slate-600">{f.proveedor}</td>
                  <td className="py-1.5 pr-4 text-slate-600">{f.localizacion}</td>
                  <td className="py-1.5 pr-4 tabular-nums text-slate-600">{fechaCorta(f.fecha ?? '')}</td>
                  <td className="py-1.5 pr-4 tabular-nums text-slate-600">
                    {fechaCorta(f.ultimaRecepcion ?? '')}
                  </td>
                  <td className="py-1.5 text-right">
                    {/* LOGRADOS Y NO LOGRADOS en la misma lista: el badge
                        dice quién pasa y quién no; el motivo queda sólo en
                        el renglón que falla. */}
                    {!f.evaluable ? (
                      <Badge color={0}>Sin datos</Badge>
                    ) : f.motivo ? (
                      <>
                        <Badge color={4}>No cumple</Badge>
                        <span className="block text-[11px] font-semibold text-red-600">{f.motivo}</span>
                      </>
                    ) : (
                      <Badge color={2}>Cumple</Badge>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
        {regla === 'abiertas' ? (
          <>
            Una OC está <b>abierta</b> con estatus «Aprobada» y <b>sin recepción propia</b> —si el
            reporte la trae por su N°, ya se entregó y no cuenta como abierta—. <b>No puede</b> tener
            su fecha de emisión <b>anterior</b> a la última recepción de ese proveedor en esa
            localización: si ya le recibieron, la OC vieja tiene que cerrarse. El cruce usa el reporte
            de despachos importado en <b>Frecuencia de despacho</b>.
          </>
        ) : (
          <>
            <b>No puede</b> emitirse una OC con la <b>misma fecha</b> que la recepción <b>de esa misma
            orden</b> —el cruce es por N° de OC—: la OC va antes de recibir, no junto con la recepción.
            Las OC sin recepción propia quedan fuera del conteo. El reporte de despachos importado
            en <b>Frecuencia de despacho</b> es el que trae los N°.
          </>
        )}{' '}
        El punto es <b>binario</b>: 100 % sólo si ninguna OC evaluada incumple.
      </p>
    </>
  )
}

/**
 * DISTRIBUCIÓN POR COMPRADOR: la identificación de QUIÉN lleva cada
 * departamento, en UNA sola pantalla (botón «Distribución por comprador»
 * de la cabecera, sólo en el cierre de Compras).
 *
 * Arriba, el RESUMEN: cada comprador con cuántos departamentos lleva y los
 * que todavía están sin asignar —para que se vea de un vistazo qué falta
 * antes de cerrar—. Abajo, la tabla asignable departamento por departamento.
 *
 * Recibe la lista de departamentos YA unida (los desgloses + lo que ya está
 * asignado en el catálogo, ver `unirDepartamentos`) y el mismo mapa que
 * guardan las tablas: es un solo `config`, así que lo que se escribe acá
 * aparece en cualquier tabla por departamento que lo muestre.
 *
 * Las sugerencias son los ocupantes del bono del cargo «Comprador/a» (la
 * nómina de la app); si no se pudieron leer, el campo sigue siendo texto
 * libre —la identificación no depende de que la nómina esté disponible—.
 */
export function DistribucionPorComprador({
  departamentos,
  compradores,
  sugerencias,
  editable,
  onComprador
}: {
  /** Departamentos, sin repetir, de los desgloses y del catálogo. */
  departamentos: readonly string[]
  compradores: Record<string, string>
  /** Los compradores del bono «Comprador/a», para sugerir en el campo. */
  sugerencias: readonly string[]
  editable: boolean
  onComprador: (departamento: string, texto: string) => void
}) {
  const grupos = resumenDeCompradores(departamentos, compradores)
  return (
    <>
      <NominaCompradores nomina={sugerencias} />
      <p className="text-[11px] leading-relaxed text-slate-500">
        Asigná qué comprador lleva cada departamento. La asignación se guarda en el catálogo —se reusa el
        mes que viene— y las tablas por departamento (Rentabilidad, Objetivos, Devoluciones) la usan del
        mismo lugar. Sólo el Líder la edita y el cierre abierto.
      </p>

      {/* EL RESUMEN: quién lleva cuánto, con lo sin asignar al final. */}
      {grupos.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {grupos.map((g) => (
            <span
              key={g.comprador || 'sin-asignar'}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold',
                g.comprador ? 'bg-primary-50 text-primary-800' : 'bg-red-50 text-red-700'
              )}
              title={g.departamentos.join(' · ')}
            >
              {g.comprador || 'Sin asignar'}
              <span className="font-black tabular-nums">{g.departamentos.length}</span>
            </span>
          ))}
        </div>
      ) : null}

      {departamentos.length === 0 ? (
        <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs font-semibold text-slate-500">
          Todavía no hay departamentos: importá los reportes de Compras (rentabilidad, objetivos o
          devoluciones) y los departamentos aparecen acá para asignar.
        </p>
      ) : (
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="w-full min-w-[420px] text-xs">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                <th className="py-1 pr-4">Departamento</th>
                <th className="py-1 pr-4">Comprador</th>
              </tr>
            </thead>
            <tbody>
              {departamentos.map((d) => (
                <tr key={d} className="border-t border-slate-100">
                  <td className="py-1.5 pr-4 font-semibold text-slate-700">{d}</td>
                  <td className="py-1.5 pr-4">
                    <CampoComprador
                      valor={compradores[llaveDeDepartamento(d)] ?? ''}
                      departamento={d}
                      editable={editable}
                      nomina={sugerencias}
                      onComprador={onComprador}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-[11px] leading-relaxed text-slate-500">
        El campo <b>sugiere</b> a los ocupantes del bono del cargo «Comprador/a» —la nómina de ese cargo
        más los trabajadores <b>asignados a mano</b> en Config → Bonos— y también acepta texto escrito
        a mano. Los chips de arriba dicen cuántos departamentos lleva cada uno; «Sin asignar» en rojo es
        lo que falta antes de cerrar.
      </p>
    </>
  )
}


/**
 * COMPARATIVA DE PRECIOS: TODAS las columnas del cuadro del Dpto. de
 * Precios, una fila por departamento — los bloques de semana (comparados,
 * cuántos estuvieron más baratos y su %) y el TOTAL PORCENTUAL, que es el
 * que alimenta el punto (el promedio de esa última columna).
 */
export function DetalleComparativa({ r, creado }: { r: ResultadoComparativa; creado: string }) {
  /** Las semanas que el archivo trae (puede venir con menos de cuatro). */
  const porSemana = Math.max(1, ...r.filas.map((f) => f.semanas.length))
  const pct = (n: number | null) =>
    n === null ? '—' : `${n.toLocaleString('es-VE', { maximumFractionDigits: 2 })}%`
  const num = (n: number) => n.toLocaleString('es-VE', { maximumFractionDigits: 2 })
  /** El promedio de la semana entre los departamentos que la traen. */
  const promSemana = (k: number): number | null => {
    const valores = r.filas
      .map((f) => f.semanas[k]?.porcentaje)
      .filter((v): v is number => typeof v === 'number')
    if (valores.length === 0) return null
    return Math.round((valores.reduce((a, b) => a + b, 0) / valores.length) * 100) / 100
  }

  return (
    <>
      <Titulo creado={creado}>Comparativa por departamento · {r.mes}</Titulo>
      <div className="-mx-1 overflow-x-auto px-1">
        <table className="w-full min-w-[780px] text-xs">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
              <th rowSpan={2} className="py-1 pr-4 align-bottom">
                Departamento
              </th>
              {Array.from({ length: porSemana }, (_, k) => (
                <th key={k} colSpan={3} className="py-1 pr-4 text-center align-bottom">
                  Semana {k + 1}
                </th>
              ))}
              <th rowSpan={2} className="py-1 pr-4 text-right align-bottom">
                Total %
              </th>
            </tr>
            <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
              {Array.from({ length: porSemana }, (_, k) => (
                <Fragment key={k}>
                  <th className="py-1 pr-2 text-right">Comp.</th>
                  <th className="py-1 pr-2 text-right">Debajo</th>
                  <th className="py-1 pr-4 text-right">%</th>
                </Fragment>
              ))}
            </tr>
          </thead>
          <tbody>
            {/* EL PROMEDIO: los MISMOS números de la fila del punto. */}
            <tr className="border-b-2 border-slate-300">
              <td className="py-1.5 pr-4 font-black text-slate-900">Promedio del mes</td>
              {Array.from({ length: porSemana }, (_, k) => (
                <Fragment key={k}>
                  <td />
                  <td />
                  <td className="py-1.5 pr-4 text-right font-bold tabular-nums text-slate-900">
                    {pct(promSemana(k))}
                  </td>
                </Fragment>
              ))}
              <td className="py-1.5 pr-4 text-right font-black tabular-nums text-slate-900">
                {pct(r.porcentaje)}
              </td>
            </tr>
            {r.filas.map((f) => (
              <tr key={f.departamento} className="border-t border-slate-100">
                <td className="py-1.5 pr-4 font-semibold text-slate-700">{f.departamento}</td>
                {Array.from({ length: porSemana }, (_, k) => {
                  const s = f.semanas[k]
                  return (
                    <Fragment key={k}>
                      <td className="py-1.5 pr-2 text-right tabular-nums text-slate-600">
                        {s ? num(s.total) : '—'}
                      </td>
                      <td className="py-1.5 pr-2 text-right tabular-nums text-slate-600">
                        {s ? num(s.debajo) : '—'}
                      </td>
                      <td className="py-1.5 pr-4 text-right font-semibold tabular-nums text-slate-800">
                        {s ? pct(s.porcentaje) : '—'}
                      </td>
                    </Fragment>
                  )
                })}
                <td
                  className={cn(
                    'py-1.5 pr-4 text-right font-bold tabular-nums',
                    f.totalPorcentual === null
                      ? 'text-slate-400'
                      : f.totalPorcentual >= 40
                        ? 'text-emerald-600'
                        : 'text-red-600'
                  )}
                >
                  {pct(f.totalPorcentual)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
        <b>Total %</b> es la última columna del cuadro —la que promedia las semanas que cargó el
        Dpto. de Precios— y de ahí sale el <b>promedio del mes</b>, que es el % del punto. Un
        departamento en <b>verde</b> llegó al 40 % de productos más económicos que el competidor;
        en rojo, no llegó.
      </p>
    </>
  )
}
