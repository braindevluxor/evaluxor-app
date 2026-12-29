import { Image as ImagenIcono, Trash2, Upload } from 'lucide-react'
import type { ChangeEvent } from 'react'
import { Badge, Button, cn } from './ui'
import type { CierreIndicador } from '../lib/data/cierres'
import {
  CLAVE_JUEGA_GANA,
  GRUPOS_FORMULARIO,
  diasDelPeriodo,
  juegaGana,
  marcaPropia,
  numeroDeCampo,
  numeroEs,
  porcentajeDeCrecimiento,
  porcentajeDeImagenes,
  resumenDeImagenes
} from '../lib/cierresMercadeo'
import { etiquetaPeriodo } from '../lib/data/bonos'

/**
 * EL FORMULARIO DE UN PUNTO DE MERCADEO
 * -------------------------------------
 * El panel que se abre debajo de la fila del indicador y del que sale el %:
 * no se teclea el porcentaje, se teclean los DATOS y la cuenta lo calcula.
 *
 * Hay TRES formas, según el tipo del grupo (`GRUPOS_FORMULARIO`):
 *
 *  · CRECIMIENTO — Redes sociales (cinco métricas) y Acuerdos comerciales
 *    (Negociación y Recaudación): una tabla con mes anterior y mes actual
 *    por métrica, el crecimiento en vivo y el % que se va a declarar. La
 *    EXCEPCIÓN es «Juega y gana»: su meta son los DÍAS del mes, así que va
 *    en su propio bloque con un solo campo —los concursos del mes— y el %  *    binario en vivo (un concurso por día o nada).
 *  · MARCA PROPIA — un campo con los SKU incorporados, la deuda que venía
 *    y los productos que dejaron de exhibirse.
 *  · IMÁGENES — Diseño y publicidad: subir capturas y nada más; el punto
 *    pasa con CERO.
 *
 * Es PRESENTACIONAL: recibe los valores, avisa de cada cambio y llama al
 * guardar. La cuenta y la subida viven en `Cierres.tsx`, que es donde están
 * `declarar`, `cierre` y el bucket.
 */

/** Los valores tecleados de UN grupo: `clave del indicador` → campo → texto. */
export type CamposGrupo = Record<string, Record<string, string>>

export interface FormularioCierreProps {
  /** La clave del grupo en `GRUPOS_FORMULARIO`. */
  grupo: string
  /** El período del cierre (`AAAA-MM`): de ahí salen los días de «Juega y gana». */
  periodo: string
  /** Los indicadores del departamento: el panel filtra los SUYOS. */
  indicadores: CierreIndicador[]
  /** Lo que se tecleó en cada campo. */
  datos: CamposGrupo
  /** Cada tecla en un campo (`clave`, `anterior` | `actual` | …). */
  onCampo: (clave: string, campo: string, valor: string) => void
  /** Las capturas ya subidas (sólo el grupo `diseno`). */
  imagenes: { nombre: string; ruta: string }[]
  onSubir: (e: ChangeEvent<HTMLInputElement>) => void
  onBorrar: (ruta: string) => void
  onVer: (ruta: string) => void
  onDeclarar: () => void
  /** ¿Hay una guarda o una consulta en vuelo? */
  guardando: boolean
  cerrado: boolean
  puedeCerrar: boolean
  /** El aviso de arrastre (Acuerdos y Marca propia), si el grupo lo trae. */
  nota?: string
}

const CLASE_CAMPO =
  'w-28 rounded-lg border border-slate-200 px-2 py-1 text-right text-xs font-bold tabular-nums focus:border-primary focus:outline-none disabled:bg-slate-50 disabled:text-slate-400'

export function FormularioCierre({
  grupo,
  periodo,
  indicadores,
  datos,
  onCampo,
  imagenes,
  onSubir,
  onBorrar,
  onVer,
  onDeclarar,
  guardando,
  cerrado,
  puedeCerrar,
  nota
}: FormularioCierreProps) {
  const g = GRUPOS_FORMULARIO[grupo]
  if (!g) return null

  // EN EL ORDEN DEL CATÁLOGO, no en el del objeto: así la tabla de Redes
  // sale siempre con Cuentas alcanzadas arriba.
  const filas = g.claves
    .map((clave) => indicadores.find((i) => i.clave === clave))
    .filter((i): i is CierreIndicador => !!i)
  if (filas.length === 0) return null

  // JUEGA Y GANA NO ES DE CRECIMIENTO: su meta son los días del mes, así
  // que se saca de la tabla y va en su propio bloque, con un solo campo.
  const juega = g.tipo === 'crecimiento' ? filas.find((i) => i.clave === CLAVE_JUEGA_GANA) : undefined
  const deCrecimiento = juega ? filas.filter((i) => i.clave !== CLAVE_JUEGA_GANA) : filas

  const editable = puedeCerrar && !cerrado
  const bloqueado = !editable || guardando

  const botonGuardar = (
    <Button
      type="button"
      onClick={onDeclarar}
      disabled={bloqueado}
      className="inline-flex items-center gap-1.5"
      title="Calcular el % con estos datos y declarar los puntos del grupo"
    >
      <Upload className="h-3.5 w-3.5" aria-hidden />
      {guardando ? 'Declarando…' : 'Declarar'}
    </Button>
  )

  return (
    <div className="rounded-xl border border-primary-200 bg-primary-50/40 p-3">
      <p className="mb-2 flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-primary-700">
        {g.tipo === 'crecimiento'
          ? `Crecimiento mensual · ${filas.length} ${filas.length === 1 ? 'punto' : 'puntos'}`
          : g.tipo === 'marca_propia'
            ? 'Incorporación de SKU de marca propia'
            : 'Capturas de diseño y publicidad'}
        {nota ? <span className="font-normal normal-case tracking-normal text-slate-500">{nota}</span> : null}
      </p>

      {g.tipo === 'crecimiento' && deCrecimiento.length > 0 ? (
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="w-full min-w-[560px] text-xs">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-slate-400">
                <th className="py-1 pr-3">Métrica</th>
                <th className="py-1 pr-3 text-right">Mes anterior</th>
                <th className="py-1 pr-3 text-right">Mes actual</th>
                <th className="py-1 pr-3 text-right">Crecimiento</th>
                <th className="py-1 text-right">% declarado</th>
              </tr>
            </thead>
            <tbody>
              {deCrecimiento.map((i) => {
                const fila = datos[i.clave] ?? {}
                const anterior = numeroDeCampo(fila.anterior ?? '')
                const actual = numeroDeCampo(fila.actual ?? '')
                const hayAmbos = anterior !== null && actual !== null
                // Con `crecimiento_min` en null manda «que no baje»: es lo
                // que corresponde si algún día un punto de crecimiento se
                // carga sin la meta.
                const r = hayAmbos
                  ? porcentajeDeCrecimiento(anterior, actual, i.crecimiento_min ?? 0)
                  : null
                const meta = i.crecimiento_min ?? 0
                return (
                  <tr key={i.clave} className="border-t border-primary-100">
                    <td className="py-1.5 pr-3 font-semibold text-slate-700">
                      {i.nombre}
                      <span
                        className="ml-1.5 rounded-full bg-white px-1.5 py-0.5 text-[10px] font-bold text-slate-500"
                        title="Crecimiento mínimo mensual que hay que alcanzar"
                      >
                        {meta > 0 ? `meta ${numeroEs(meta)} %` : 'que no baje'}
                      </span>
                    </td>
                    <td className="py-1.5 pr-3 text-right">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={fila.anterior ?? ''}
                        placeholder="0"
                        aria-label={`Mes anterior de ${i.nombre}`}
                        onChange={(e) => onCampo(i.clave, 'anterior', e.target.value)}
                        disabled={!editable}
                        className={CLASE_CAMPO}
                      />
                    </td>
                    <td className="py-1.5 pr-3 text-right">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={fila.actual ?? ''}
                        placeholder="0"
                        aria-label={`Mes actual de ${i.nombre}`}
                        onChange={(e) => onCampo(i.clave, 'actual', e.target.value)}
                        disabled={!editable}
                        className={CLASE_CAMPO}
                      />
                    </td>
                    <td
                      className={cn(
                        'py-1.5 pr-3 text-right font-bold tabular-nums',
                        r?.crecimiento === null
                          ? 'text-slate-400'
                          : (r?.crecimiento ?? 0) > 0
                            ? 'text-emerald-600'
                            : (r?.crecimiento ?? 0) < 0
                              ? 'text-red-600'
                              : 'text-slate-500'
                      )}
                      title="Mes actual contra mes anterior"
                    >
                      {r?.crecimiento === null ? '—' : r ? `${r.crecimiento > 0 ? '+' : ''}${numeroEs(r.crecimiento)} %` : '—'}
                    </td>
                    <td className="py-1.5 text-right font-black tabular-nums text-slate-900">
                      {r?.porcentaje ?? '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {juega ? (
        <JuegaGanaCampos
          indicador={juega}
          periodo={periodo}
          valor={datos[juega.clave]?.concursos ?? ''}
          editable={editable}
          onCampo={(valor) => onCampo(juega.clave, 'concursos', valor)}
        />
      ) : null}

      {g.tipo === 'marca_propia' ? (
        <MarcaPropiaCampos
          fila={datos[filas[0].clave] ?? {}}
          onCampo={(campo, valor) => onCampo(filas[0].clave, campo, valor)}
          editable={editable}
        />
      ) : null}

      {g.tipo === 'imagenes' ? (
        <CapturasCampos
          imagenes={imagenes}
          onSubir={onSubir}
          onBorrar={onBorrar}
          onVer={onVer}
          editable={editable}
          bloqueado={bloqueado}
        />
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-slate-500">
          {g.tipo === 'crecimiento'
            ? juega
              ? 'El % sale del crecimiento contra la meta —y, en «Juega y gana», de los concursos contra los días del mes—; no se teclea el porcentaje.'
              : 'El % sale del crecimiento contra la meta; no se teclea el porcentaje.'
            : g.tipo === 'marca_propia'
              ? 'El % sale de los SKU incorporados sobre lo debido; no se teclea el porcentaje.'
              : 'El % lo decide la cantidad de capturas: con CERO el punto pasa.'}
        </p>
        {g.tipo === 'imagenes' && imagenes.length === 0 ? null : botonGuardar}
        {g.tipo === 'imagenes' && imagenes.length === 0 ? (
          <Button
            type="button"
            onClick={onDeclarar}
            disabled={bloqueado}
            className="inline-flex items-center gap-1.5"
            title="Declarar el punto sin capturas subidas"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden />
            {guardando ? 'Declarando…' : 'Declarar sin capturas'}
          </Button>
        ) : null}
      </div>
    </div>
  )
}

/* --- JUEGA Y GANA --------------------------------------------------------- */

/**
 * El campo de «Juega y gana»: UN número —los concursos del mes— contra la
 * meta del sistema, que son los DÍAS del mes evaluado.
 *
 * No hay «mes anterior» ni crecimiento: la meta cambia con cada período
 * (30 días en un mes de 30) y el % es BINARIO —un concurso por día o
 * nada—, así que el resultado en vivo se muestra como `concursos de días`.
 */
function JuegaGanaCampos({
  indicador,
  periodo,
  valor,
  editable,
  onCampo
}: {
  indicador: CierreIndicador
  periodo: string
  valor: string
  editable: boolean
  onCampo: (valor: string) => void
}) {
  const dias = diasDelPeriodo(periodo)
  const concursos = numeroDeCampo(valor)
  const r = concursos !== null && dias !== null ? juegaGana(concursos, dias) : null
  return (
    <div className="mt-3 flex flex-wrap items-end gap-4 rounded-lg border border-primary-100 bg-white/70 p-2.5">
      <div className="min-w-[220px]">
        <p className="text-[11px] font-bold text-slate-600">
          {indicador.nombre}
          <span
            className="ml-1.5 rounded-full bg-primary-50 px-1.5 py-0.5 text-[10px] font-bold text-primary-700"
            title="Un concurso por cada día del mes evaluado"
          >
            meta {dias ?? '—'} concursos
          </span>
        </p>
        <p className="text-[11px] text-slate-500">
          {dias !== null
            ? `Un concurso por día: ${etiquetaPeriodo(periodo)} tiene ${dias} días.`
            : 'No se pudieron calcular los días del período.'}
        </p>
      </div>
      <label className="block">
        <span className="block text-[11px] font-bold text-slate-600">Concursos del mes</span>
        <input
          type="text"
          inputMode="numeric"
          value={valor}
          placeholder="0"
          aria-label={`Concursos del mes de ${indicador.nombre}`}
          title="La cantidad de «Juega y gana» que hubo en el mes"
          onChange={(e) => onCampo(e.target.value)}
          disabled={!editable}
          className="w-32 rounded-lg border border-slate-200 px-2 py-1 text-right text-xs font-bold tabular-nums focus:border-primary focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
        />
      </label>
      <div className="rounded-lg bg-white px-3 py-1.5 text-xs shadow-sm">
        <p className="text-[11px] uppercase tracking-wide text-slate-400">Resultado en vivo</p>
        <p
          className={cn(
            'font-bold tabular-nums',
            r === null ? 'text-slate-400' : r.porcentaje === 100 ? 'text-emerald-600' : 'text-red-600'
          )}
        >
          {r ? `${r.concursos} de ${r.dias} días → ${r.porcentaje} %` : '—'}
        </p>
      </div>
    </div>
  )
}

/* --- MARCA PROPIA --------------------------------------------------------- */

function MarcaPropiaCampos({
  fila,
  onCampo,
  editable
}: {
  fila: Record<string, string>
  onCampo: (campo: string, valor: string) => void
  editable: boolean
}) {
  const deudaAnterior = numeroDeCampo(fila.deudaAnterior ?? '') ?? 0
  const incorporados = numeroDeCampo(fila.incorporados ?? '') ?? 0
  const ausentes = numeroDeCampo(fila.ausentes ?? '') ?? 0
  const r = marcaPropia(deudaAnterior, incorporados, ausentes)

  const campos: { campo: string; etiqueta: string; pista: string }[] = [
    {
      campo: 'deudaAnterior',
      etiqueta: 'Deuda del mes anterior',
      pista: 'Lo que quedó sin incorporar; la primera vez va en 0'
    },
    {
      campo: 'incorporados',
      etiqueta: 'SKU incorporados este mes',
      pista: 'Los productos de marca propia que sí se incorporaron'
    },
    {
      campo: 'ausentes',
      etiqueta: 'Productos que dejaron de exhibirse',
      pista: 'Cada uno suma 3 SKUs de deuda para el mes siguiente'
    }
  ]

  return (
    <div className="flex flex-wrap items-end gap-4">
      {campos.map((c) => (
        <label key={c.campo} className="block">
          <span className="block text-[11px] font-bold text-slate-600">{c.etiqueta}</span>
          <input
            type="text"
            inputMode="numeric"
            value={fila[c.campo] ?? ''}
            placeholder="0"
            title={c.pista}
            aria-label={c.etiqueta}
            onChange={(e) => onCampo(c.campo, e.target.value)}
            disabled={!editable}
            className="w-32 rounded-lg border border-slate-200 px-2 py-1 text-right text-xs font-bold tabular-nums focus:border-primary focus:outline-none disabled:bg-slate-50 disabled:text-slate-400"
          />
        </label>
      ))}
      <div className="rounded-lg bg-white px-3 py-1.5 text-xs shadow-sm">
        <p className="text-[11px] uppercase tracking-wide text-slate-400">Resultado en vivo</p>
        <p className="font-bold tabular-nums text-slate-800">
          Debido {r.debido} · {numeroEs(r.porcentaje)} % · deuda siguiente {r.deudaSiguiente}
        </p>
      </div>
    </div>
  )
}

/* --- DISEÑO Y PUBLICIDAD -------------------------------------------------- */

function CapturasCampos({
  imagenes,
  onSubir,
  onBorrar,
  onVer,
  editable,
  bloqueado
}: {
  imagenes: { nombre: string; ruta: string }[]
  onSubir: (e: ChangeEvent<HTMLInputElement>) => void
  onBorrar: (ruta: string) => void
  onVer: (ruta: string) => void
  editable: boolean
  bloqueado: boolean
}) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        {editable ? (
          <label
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-bold text-white shadow-sm transition-colors hover:bg-primary-700"
            title="Subir una captura de pantalla"
          >
            <Upload className="h-3 w-3" aria-hidden />
            Subir capturas
            <input
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              aria-label="Subir capturas de diseño y publicidad"
              onChange={onSubir}
            />
          </label>
        ) : null}
        <Badge color={imagenes.length === 0 ? 2 : 4}>{resumenDeImagenes(imagenes.length)}</Badge>
        <span
          className="text-[11px] font-bold tabular-nums text-slate-600"
          title="El punto pasa con CERO capturas subidas"
        >
          {porcentajeDeImagenes(imagenes.length)} %
        </span>
      </div>
      {imagenes.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {imagenes.map((img) => (
            <li
              key={img.ruta}
              className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]"
            >
              <ImagenIcono className="h-3.5 w-3.5 text-slate-400" aria-hidden />
              <button
                type="button"
                onClick={() => onVer(img.ruta)}
                className="max-w-[180px] truncate font-semibold text-primary-700 hover:underline"
                title={`Ver ${img.nombre}`}
              >
                {img.nombre}
              </button>
              {editable ? (
                <button
                  type="button"
                  onClick={() => onBorrar(img.ruta)}
                  disabled={bloqueado}
                  aria-label={`Quitar ${img.nombre}`}
                  title="Quitar esta captura"
                  className="rounded p-0.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" aria-hidden />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
