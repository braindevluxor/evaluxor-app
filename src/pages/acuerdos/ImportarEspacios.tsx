import { useState } from 'react'
import { Button, EmptyState, Spinner } from '../../components/ui'
import { avisar } from '../../lib/aviso'
import { prepararImportacion, type PreparacionImportacion } from '../../lib/acuerdosImportacion'
import {
  importarEspaciosDelXlsx,
  listarEspaciosExistentes,
  listarSucursalesAcuerdos,
  listarTiposEspacio
} from '../../lib/data/acuerdos'
import { Upload } from 'lucide-react'

/**
 * IMPORTAR LOS ESPACIOS Y POSICIONES DEL SISTEMA ORIGEN
 * -----------------------------------------------------
 * El archivo de Acuerdos comerciales trae el catálogo de espacios y sus
 * posiciones por tienda; ésta es la pantalla que lo carga a la base.
 *
 * Van DOS pasos a propósito: primero la PREPARACIÓN —lee el archivo, casa
 * las tiendas por su número y calcula la grilla, sin escribir nada— y
 * después la CONFIRMACIÓN. El resumen de en medio es la razón de existir
 * de la pantalla: cuántos entran, cuáles ya estaban y qué se queda afuera,
 * antes de tocar la base.
 *
 * La re-importación es segura: a un espacio que ya existía sólo se le
 * actualizan los datos del archivo y su POSICIÓN DEL PLANO no se toca
 * (quien lo acomodó no lo pierde).
 */
export function ImportarEspacios({
  puedeGestionar,
  onRecargarEspacios
}: {
  puedeGestionar: boolean
  /** Recarga los espacios del módulo: la importación los cambió todos. */
  onRecargarEspacios: () => Promise<void>
}) {
  const [preparando, setPreparando] = useState(false)
  const [preparacion, setPreparacion] = useState<PreparacionImportacion | null>(null)
  const [importando, setImportando] = useState(false)
  const [listo, setListo] = useState<{ insertados: number; actualizados: number } | null>(null)
  const [error, setError] = useState<string | null>(null)

  /** Paso 1: leer y casar. NO escribe nada. */
  async function elegir(archivo: File | undefined) {
    if (!archivo) return
    setError(null)
    setListo(null)
    setPreparacion(null)
    setPreparando(true)
    try {
      const [sucursales, tipos, existentes] = await Promise.all([
        listarSucursalesAcuerdos(),
        listarTiposEspacio(),
        listarEspaciosExistentes()
      ])
      setPreparacion(await prepararImportacion(archivo, { sucursales, tipos, existentes }))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo leer el archivo.')
    } finally {
      setPreparando(false)
    }
  }

  /** Paso 2: escribir lo que el resumen mostró. */
  async function importar() {
    if (!preparacion?.filas.length) return
    setImportando(true)
    setError(null)
    try {
      const resultado = await importarEspaciosDelXlsx(preparacion.filas)
      await onRecargarEspacios()
      setListo(resultado)
      setPreparacion(null)
      avisar(`Espacios importados: ${resultado.insertados} nuevos, ${resultado.actualizados} actualizados.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo importar: no se escribió nada.')
    } finally {
      setImportando(false)
    }
  }

  function empezarDeNuevo() {
    setListo(null)
    setPreparacion(null)
    setError(null)
  }

  if (!puedeGestionar) {
    return (
      <EmptyState
        title="Sólo el Coordinador importa"
        subtitle="Esta carga es de gestión: hablá con el Coordinador de Acuerdos si hace falta traer los espacios del sistema origen."
      />
    )
  }

  const r = preparacion?.resumen
  const avisos: string[] = []
  if (r) {
    if (r.duplicadas) avisos.push(`${r.duplicadas} repetidas en el archivo (se conserva la primera).`)
    if (r.sinSucursal) avisos.push(`${r.sinSucursal} de una tienda que no está en la app.`)
    if (r.sinEspacio) avisos.push(`${r.sinEspacio} sin espacio que identificar.`)
    if (r.sinCatalogo) avisos.push(`${r.sinCatalogo} fuera del catálogo (entran con el tipo «Otro»).`)
    if (r.tiposSinMapear.length) avisos.push(`Tipos sin equivalente: ${r.tiposSinMapear.join(', ')}.`)
  }

  return (
    <section className="space-y-4">
      {/* ---------------- EL RESULTADO DE UNA CARGA HECHA ---------------- */}
      {listo ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-900">
          <p className="font-semibold">
            Listo: {listo.insertados} espacios nuevos y {listo.actualizados} actualizados.
          </p>
          <p className="mt-1 text-xs text-emerald-700">
            Los que ya existían conservaron su posición en el plano; los nuevos nacieron repartidos en grilla, listos
            para acomodarlos sobre la imagen.
          </p>
          <div className="mt-3">
            <Button onClick={empezarDeNuevo}>Importar otro archivo</Button>
          </div>
        </div>
      ) : null}

      {/* ---------------- PASO 1: EL ARCHIVO ---------------- */}
      {!listo ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-700">El archivo del sistema origen</h2>
          <p className="mt-1 text-xs text-slate-500">
            Un <code className="rounded bg-slate-100 px-1">.xlsx</code> con las hojas <b>espacios</b> (el catálogo) y{' '}
            <b>posiciones</b> (qué espacio está en cada tienda, con su categoría SILVER o GOLD). Al elegirlo se lee y
            se casa con las tiendas de la app <b>sin escribir nada</b>: primero vas a ver qué entra.
          </p>

          <label className="mt-3 inline-flex cursor-pointer items-center gap-2 rounded-full bg-primary-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-primary-700">
            <Upload className="h-4 w-4" />
            {preparacion ? 'Elegir otro archivo' : 'Elegir archivo'}
            <input
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              onChange={(e) => {
                const archivo = e.target.files?.[0]
                e.target.value = ''
                void elegir(archivo)
              }}
            />
          </label>

          {preparando ? (
            <p className="mt-3 flex items-center gap-2 text-xs text-slate-500">
              <Spinner className="h-4 w-4" /> Leyendo el archivo…
            </p>
          ) : null}
        </div>
      ) : null}

      {/* ---------------- PASO 2: EL RESUMEN Y LA CONFIRMACIÓN ---------------- */}
      {r && !listo ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-700">Esto es lo que trae</h2>

          <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { etiqueta: 'Posiciones', valor: r.posiciones },
              { etiqueta: 'Nuevos', valor: r.nuevas },
              { etiqueta: 'Ya estaban', valor: r.existentes },
              { etiqueta: 'Tiendas', valor: r.porSucursal.length }
            ].map((cifra) => (
              <div key={cifra.etiqueta} className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2">
                <dt className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{cifra.etiqueta}</dt>
                <dd className="text-lg font-semibold text-primary-800">{cifra.valor}</dd>
              </div>
            ))}
          </dl>

          {avisos.length ? (
            <ul className="mt-3 space-y-1 text-xs text-amber-700">
              {avisos.map((aviso) => (
                <li key={aviso}>• {aviso}</li>
              ))}
            </ul>
          ) : null}

          <div className="mt-4 max-h-64 overflow-auto rounded-xl border border-slate-100">
            <table className="w-full table-fixed text-sm">
              <thead className="sticky top-0 bg-white">
                <tr className="border-b border-slate-200 text-left text-xs font-bold uppercase tracking-wide text-slate-400">
                  <th className="w-[64%] px-3 py-2">Tienda</th>
                  <th className="w-[16%] px-3 py-2">Nº</th>
                  <th className="w-[20%] px-3 py-2 text-right">Espacios</th>
                </tr>
              </thead>
              <tbody>
                {r.porSucursal.map((s) => (
                  <tr key={s.nombre} className="border-t border-slate-100">
                    <td className="truncate px-3 py-2 text-xs text-slate-700" title={s.nombre}>
                      {s.nombre}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-slate-500">{s.shopId}</td>
                    <td className="px-3 py-2 text-right text-xs font-semibold text-slate-700">{s.espacios}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Button onClick={() => void importar()} disabled={importando || !preparacion.filas.length}>
              {importando ? 'Importando…' : `Importar ${preparacion.filas.length} espacios`}
            </Button>
            <Button variant="secondary" onClick={empezarDeNuevo} disabled={importando}>
              Cancelar
            </Button>
            <p className="text-xs text-slate-500">
              Ojo: los espacios nuevos nacen repartidos en grilla (el archivo no trae coordenadas); a los que ya
              existían no se les toca la posición.
            </p>
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>
      ) : null}
    </section>
  )
}
