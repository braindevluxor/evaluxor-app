import { useEffect, useRef, useState } from 'react'
import { Button, EmptyState, Field, Select, Spinner } from '../../components/ui'
import { avisar } from '../../lib/aviso'
import {
  descargarPlano,
  importarEspaciosDelXlsx,
  listarEspaciosExistentes,
  listarTiposEspacio
} from '../../lib/data/acuerdos'
import { cargarPlanoPdf, extraerCuadrosPlano, type CuadroPlano, type PlanoPdf } from '../../lib/pdfPlano'

/**
 * EXTRAER LOS ESPACIOS DEL PLANO (PDF)
 * -------------------------------------
 * El plano del módulo es un PDF vectorial: sus CUADROS —las góndolas, las
 * cajas, los mostradores— se pueden leer como trazos y pasar a espacios,
 * con las mismas coordenadas (% de la página) que usa el plano.
 *
 * Van DOS pasos, como en la importación del sistema origen: la EXTRACCIÓN
 * (lee el PDF, NO escribe nada) y la CONFIRMACIÓN —una fila por cuadro,
 * con su código editable y la casilla para descartar el ruido—. El tipo se
 * le pone a todos de una (no lo decide el PDF).
 *
 * La VISTA PREVIA es la mitad de la pantalla: el plano dibujado con los
 * cuadros encima (verdes los que entran, grises los descartados, azul el
 * resaltado) — y tocando un cuadro ahí se marca o desmarca, para separar
 * el ruido sin buscarlo en la tabla.
 *
 * LÍMITE: sólo PDF vectoriales (un escaneo no tiene trazos) y el plano no
 * trae códigos por estante — se generan (`ESP-001`…) y se editan acá.
 */
type Fila = CuadroPlano & { codigo: string; marcado: boolean }

/** Ancho en px del lienzo de la vista previa (el CSS lo escala a la caja). */
const MARCO_VISTA = 1000

export function ExtraerCuadros({
  ruta,
  sucursalId,
  puedeGestionar,
  onVolver,
  onRecargarEspacios
}: {
  /** La ruta del plano en el bucket (siempre PDF: ése es el requisito). */
  ruta: string
  sucursalId: string
  /** La extracción ESCRIBE: sólo el Coordinador de Acuerdos. */
  puedeGestionar: boolean
  /** De vuelta al plano de la sucursal (la extracción ya escribió). */
  onVolver: () => void
  /** Recarga los espacios del módulo: la importación los cambió. */
  onRecargarEspacios: () => Promise<void>
}) {
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [filas, setFilas] = useState<Fila[]>([])
  /** La extracción terminó: con esto se dispara la vista previa. */
  const [listo, setListo] = useState(false)
  const [descartados, setDescartados] = useState(0)
  const [total, setTotal] = useState(0)
  const [tipoId, setTipoId] = useState('')
  const [tipos, setTipos] = useState<{ id: string; nombre: string }[]>([])
  const [importando, setImportando] = useState(false)
  /** Los códigos que YA existen en esta sucursal (a éstos no se les toca la posición). */
  const [existentes, setExistentes] = useState<Set<string>>(new Set())
  /** El cuadro resaltado al pasar el mouse por la tabla. */
  const [resaltado, setResaltado] = useState<number | null>(null)

  const lienzoRef = useRef<HTMLCanvasElement>(null)
  /** El plano ya dibujado: el overlay se repinta DESDE acá (nunca encima de sí mismo). */
  const fondoRef = useRef<HTMLCanvasElement | null>(null)
  const planoRef = useRef<PlanoPdf | null>(null)
  /** El PDF leído: lo necesita el efecto de la vista previa. */
  const blobRef = useRef<Blob | null>(null)
  /** Lo que hay que pintar, al día aunque el dibujo llegue tarde. */
  const filasRef = useRef<Fila[]>([])
  const resaltadoRef = useRef<number | null>(null)

  /* --- PASO 1: LEER EL PLANO Y ARMAR LA VISTA PREVIA (no escribe nada) --- */
  useEffect(() => {
    // Sin permiso ni se lee: la pantalla se queda en el aviso.
    if (!ruta || !puedeGestionar) return
    let vivo = true
    setCargando(true)
    setError(null)
    setAviso(null)
    setFilas([])
    setListo(false)
    setResaltado(null)
    ;(async () => {
      try {
        const [blob, listaTipos, yaEstan] = await Promise.all([
          descargarPlano(ruta),
          listarTiposEspacio(),
          listarEspaciosExistentes()
        ])
        const r = await extraerCuadrosPlano(blob)
        if (!vivo) return

        const nuevas: Fila[] = r.cuadros.map((c, i) => ({
          ...c,
          codigo: `ESP-${String(i + 1).padStart(3, '0')}`,
          marcado: true
        }))
        setTipos(listaTipos)
        setExistentes(new Set(yaEstan.filter((e) => e.sucursal_id === sucursalId).map((e) => e.codigo)))
        // El tipo por defecto es «Otro»: el PDF no dice qué es cada cuadro.
        setTipoId(listaTipos.find((t) => normalizar(t.nombre) === 'otro')?.id ?? listaTipos[0]?.id ?? '')
        setFilas(nuevas)
        setDescartados(r.descartados)
        setTotal(r.total)
        blobRef.current = blob
        setListo(true)
      } catch (e) {
        if (vivo) setError(e instanceof Error ? e.message : 'No se pudo leer el plano.')
      } finally {
        if (vivo) setCargando(false)
      }
    })()
    return () => {
      vivo = false
      planoRef.current?.destruir()
      planoRef.current = null
      fondoRef.current = null
      blobRef.current = null
    }
  }, [ruta, sucursalId, puedeGestionar])

  /* --- LA VISTA PREVIA: el plano dibujado UNA vez, cuando el lienzo ya está --- */
  useEffect(() => {
    if (!listo) return
    const lienzo = lienzoRef.current
    const blob = blobRef.current
    if (!lienzo || !blob) return
    let vivo = true
    ;(async () => {
      try {
        const plano = await cargarPlanoPdf(blob)
        if (!vivo) {
          plano.destruir()
          return
        }
        planoRef.current?.destruir()
        planoRef.current = plano
        const fondo = await dibujarFondo(plano, lienzo)
        if (!vivo) return
        fondoRef.current = fondo
        pintarCuadros(lienzo, fondo, filasRef.current, resaltadoRef.current)
      } catch {
        // La tabla sigue sirviendo para revisar: el plano es lo de menos.
        if (vivo) setAviso('No se pudo dibujar la vista previa del plano: la tabla de igual sirve para revisar y los cuadros se importan igual.')
      }
    })()
    return () => {
      vivo = false
    }
  }, [listo])

  /* --- EL OVERLAY: se repinta cuando cambia lo que hay que mostrar --- */
  useEffect(() => {
    // Los refs al día para el dibujo que llegue tarde (el plano abre después).
    filasRef.current = filas
    resaltadoRef.current = resaltado
    const lienzo = lienzoRef.current
    const fondo = fondoRef.current
    if (lienzo && fondo) pintarCuadros(lienzo, fondo, filas, resaltado)
  }, [filas, resaltado])

  const marcadas = filas.filter((f) => f.marcado)
  const existentesMarcadas = marcadas.filter((f) => existentes.has(f.codigo.trim())).length

  const cambiarCodigo = (i: number, codigo: string) =>
    setFilas((fs) => fs.map((f, k) => (k === i ? { ...f, codigo } : f)))
  const alternar = (i: number) => setFilas((fs) => fs.map((f, k) => (k === i ? { ...f, marcado: !f.marcado } : f)))
  const marcarTodo = (marcado: boolean) => setFilas((fs) => fs.map((f) => ({ ...f, marcado })))

  /** Tocar un cuadro en el PLANO marca o desmarca su fila (el más chico gana). */
  const tocarPlano = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const lienzo = lienzoRef.current
    if (!lienzo) return
    const caja = lienzo.getBoundingClientRect()
    const px = ((e.clientX - caja.left) / caja.width) * 100
    const py = ((e.clientY - caja.top) / caja.height) * 100
    let mejor = -1
    filas.forEach((f, i) => {
      if (px < f.x || px > f.x + f.ancho || py < f.y || py > f.y + f.alto) return
      if (mejor < 0 || f.ancho * f.alto < filas[mejor].ancho * filas[mejor].alto) mejor = i
    })
    if (mejor >= 0) alternar(mejor)
  }

  const importar = async () => {
    if (!marcadas.length || !tipoId) return
    setImportando(true)
    try {
      // Códigos repetidos: gana el primero (la tabla es única por
      // sucursal y código; dos iguales importarían UNO y pisarían al otro).
      const vistos = new Set<string>()
      const elegidas = marcadas.filter((f) => {
        const codigo = f.codigo.trim()
        if (!codigo || vistos.has(codigo)) return false
        vistos.add(codigo)
        return true
      })
      const omitidas = marcadas.length - elegidas.length
      const r = await importarEspaciosDelXlsx(
        elegidas.map((f) => ({
          sucursal_id: sucursalId,
          tipo_id: tipoId,
          codigo: f.codigo.trim(),
          detalle: '',
          // La extracción trae la esquina SUPERIOR IZQUIERDA del cuadro y
          // el plano guarda el CENTRO de la forma — de ahí la mitad del
          // tamaño. Con la forma y el tamaño, el visor pinta el CUADRO
          // (si no, entraría como punto de 2 % y todo se apila).
          x: Math.round((f.x + f.ancho / 2) * 100) / 100,
          y: Math.round((f.y + f.alto / 2) * 100) / 100,
          forma: 'rectangulo' as const,
          ancho: f.ancho,
          alto: f.alto,
          categoria: null,
          clase: null
        }))
      )
      await onRecargarEspacios()
      const partes = [`${r.insertados} espacios importados del plano`]
      if (r.actualizados) partes.push(`${r.actualizados} actualizados (sin tocar su posición)`)
      if (omitidas) partes.push(`${omitidas} con código repetido o vacío se omitieron`)
      avisar(`${partes.join(' · ')}.`)
      onVolver()
    } catch (e) {
      avisar(e instanceof Error ? e.message : 'No se pudieron importar los espacios.', 'error')
    } finally {
      setImportando(false)
    }
  }

  /* ------------------------- LOS ESTADOS ------------------------- */
  if (!puedeGestionar) {
    return (
      <EmptyState
        title="Sólo el Coordinador extrae"
        subtitle="Esta carga es de gestión: hablá con el Coordinador de Acuerdos si hace falta pasar los cuadros del plano a espacios."
      />
    )
  }

  if (!ruta) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-white p-5 text-xs text-slate-500">
        Elegí una sucursal con plano en PDF para extraer sus espacios.
      </div>
    )
  }

  if (cargando) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200 bg-white py-16 text-xs text-slate-500">
        <Spinner className="h-4 w-4" /> Leyendo los cuadros del plano…
      </div>
    )
  }

  if (error) {
    return (
      <div className="space-y-3 rounded-2xl border border-red-200 bg-red-50 p-5">
        <p className="text-xs text-red-700">{error}</p>
        <Button variant="secondary" onClick={onVolver}>
          Volver al plano
        </Button>
      </div>
    )
  }

  if (!filas.length) {
    return (
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
        <p className="text-xs text-slate-500">
          Este plano no trae cuadros cerrados que leer: si es un escaneo (una foto del plano guardada como PDF), no
          tiene trazos — habría que ubicar los espacios a mano sobre el plano.
        </p>
        <Button variant="secondary" onClick={onVolver}>
          Volver al plano
        </Button>
      </div>
    )
  }

  return (
    <section className="space-y-4">
      {/* ---------------- QUÉ ES, QUÉ ENTRA Y LAS ACCIONES ---------------- */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 max-w-3xl">
            <h2 className="text-sm font-semibold text-slate-700">Los cuadros del plano, como espacios</h2>
            <p className="mt-1 text-xs leading-relaxed text-slate-500">
              Se leyeron <b>{filas.length}</b> cuadros de {total} cerrados que traía el plano ({descartados} descartados
              por tamaño o proporción). Cada uno entra como espacio de la sucursal <b>con su forma y su tamaño</b>, así
              que el plano los pinta como cuadros y no como puntos —tocá el código para cambiarlo— y el que no quieras,
              desmarcalo desde la tabla o tocándolo en el plano. Los que ya existían se realinean al plano.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="ghost" onClick={onVolver} disabled={importando}>
              Volver al plano
            </Button>
            <Button onClick={() => void importar()} disabled={importando || !marcadas.length || !tipoId}>
              {importando ? 'Importando…' : `Importar ${marcadas.length} espacios`}
            </Button>
          </div>
        </div>

        <div className="mt-4 grid items-end gap-3 sm:grid-cols-[minmax(0,260px)_minmax(0,1fr)]">
          <Field label="Tipo de espacio (para todos)">
            <Select value={tipoId} onChange={(e) => setTipoId(e.target.value)} required>
              {tipos.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.nombre}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pb-1 text-[11px] text-slate-500">
            <span>
              <b className="text-slate-700">{marcadas.length}</b> de {filas.length} marcados
            </span>
            {existentesMarcadas ? (
              <span className="font-semibold text-amber-600">
                {existentesMarcadas} con un código que ya existe: se actualizarán sin mover su posición
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => marcarTodo(marcadas.length !== filas.length)}
              className="font-bold text-primary-700 hover:underline"
            >
              {marcadas.length === filas.length ? 'Desmarcar todos' : 'Marcar todos'}
            </button>
          </div>
        </div>

        {aviso ? (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
            {aviso}
          </p>
        ) : null}
      </div>

      {/* ---------------- VISTA PREVIA + TABLA ---------------- */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <p className="px-1 pb-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Vista previa — tocá un cuadro para quitarlo
          </p>
          <canvas
            ref={lienzoRef}
            onClick={tocarPlano}
            className="h-auto w-full cursor-pointer rounded-lg border border-slate-100 bg-slate-50"
          />
          <p className="px-1 pt-2 text-[11px] text-slate-400">
            <span className="mr-3 inline-flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-sm bg-emerald-500" /> entra
            </span>
            <span className="mr-3 inline-flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-sm bg-slate-400" /> desmarcado
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-sm bg-blue-600" /> resaltado
            </span>
          </p>
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="max-h-[62vh] overflow-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10">
                <tr className="border-b border-slate-200 bg-slate-50/95 text-[11px] font-bold uppercase tracking-wider text-slate-500 backdrop-blur">
                  <th className="px-3 py-2.5">
                    <input
                      type="checkbox"
                      aria-label="Marcar todos"
                      checked={marcadas.length === filas.length}
                      onChange={(e) => marcarTodo(e.target.checked)}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                  </th>
                  <th className="px-3 py-2.5">Código</th>
                  <th className="px-3 py-2.5 text-right">X</th>
                  <th className="px-3 py-2.5 text-right">Y</th>
                  <th className="px-3 py-2.5 text-right">Ancho</th>
                  <th className="px-3 py-2.5 text-right">Alto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filas.map((f, i) => {
                  const yaEsta = existentes.has(f.codigo.trim())
                  return (
                    <tr
                      key={i}
                      onMouseEnter={() => setResaltado(i)}
                      onMouseLeave={() => setResaltado((r) => (r === i ? null : r))}
                      className={f.marcado ? '' : 'opacity-40'}
                    >
                      <td className="px-3 py-1.5">
                        <input
                          type="checkbox"
                          aria-label={`Importar ${f.codigo}`}
                          checked={f.marcado}
                          onChange={() => alternar(i)}
                          className="h-3.5 w-3.5 accent-primary"
                        />
                      </td>
                      <td className="px-3 py-1.5">
                        <input
                          value={f.codigo}
                          onChange={(e) => cambiarCodigo(i, e.target.value)}
                          aria-label={`Código ${i + 1}`}
                          title={yaEsta ? 'Ya existe en esta sucursal: se actualizará sin mover su posición' : undefined}
                          className={`w-28 rounded border px-2 py-1 font-mono text-xs font-bold text-slate-800 focus:outline-none ${
                            yaEsta ? 'border-amber-300 bg-amber-50' : 'border-slate-200 focus:border-primary-500'
                          }`}
                        />
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-slate-600">{f.x}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-slate-600">{f.y}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-slate-600">{f.ancho}</td>
                      <td className="px-3 py-1.5 text-right tabular-nums text-slate-600">{f.alto}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  )
}

/* ==========================================================================
 * EL LIENZO DE LA VISTA PREVIA
 * ========================================================================== */

/**
 * Dibuja la PÁGINA ENTERA en `lienzo` y devuelve una copia aparte: el
 * overlay se pinta siempre sobre esa copia, así cambiar el resaltado o
 * marcar filas no va acumulando trazos sobre el dibujo.
 */
async function dibujarFondo(plano: PlanoPdf, lienzo: HTMLCanvasElement): Promise<HTMLCanvasElement> {
  const alto = Math.round((MARCO_VISTA * plano.alto) / plano.ancho)
  await plano.dibujar(lienzo, { marcoAncho: MARCO_VISTA, x: 0, y: 0, ancho: MARCO_VISTA, alto, zoom: 1, dpr: 1 })
  const fondo = document.createElement('canvas')
  fondo.width = lienzo.width
  fondo.height = lienzo.height
  fondo.getContext('2d')?.drawImage(lienzo, 0, 0)
  return fondo
}

/** El plano + los cuadros: verdes los que entran, grises los descartados, azul el resaltado. */
function pintarCuadros(lienzo: HTMLCanvasElement, fondo: HTMLCanvasElement, filas: Fila[], resaltado: number | null) {
  const ctx = lienzo.getContext('2d')
  if (!ctx) return
  const sx = lienzo.width / 100
  const sy = lienzo.height / 100
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.drawImage(fondo, 0, 0)
  for (let i = 0; i < filas.length; i++) {
    const f = filas[i]
    ctx.lineWidth = i === resaltado ? 4 : 2
    ctx.strokeStyle = i === resaltado ? '#1d4ed8' : f.marcado ? '#00c853' : 'rgba(100,116,139,0.8)'
    ctx.strokeRect(f.x * sx, f.y * sy, f.ancho * sx, f.alto * sy)
  }
}

/** Minúsculas y sin acentos, para reconocer «Otro» venga como venga. */
function normalizar(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
}
