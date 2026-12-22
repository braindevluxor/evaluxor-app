import { useEffect, useMemo, useRef, useState } from 'react'
import { Pencil, Play, Trash2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { esVideoPath } from '../../lib/fotos'
import type { Foto } from '../../lib/types'
import { Button, Skeleton } from '../ui'
import { ModalImagen } from '../ModalImagen'
import { useMarcadorNube } from '../MarcadorNube'

export function Fotogaleria({ fotos, onEliminar }: { fotos: Foto[]; onEliminar?: (path: string) => void }) {
  const paths = useMemo(() => fotos.map((foto) => foto.path), [fotos])
  return <FotogaleriaRutas paths={paths} onEliminar={onEliminar} />
}

export function FotogaleriaRutas({
  paths: pathsEntrada,
  compacta = false,
  onEliminar
}: {
  paths: string[]
  compacta?: boolean
  /**
   * Quitar UNA foto (Líder, sólo desde el detalle de la evaluación). Si no
   * viene, la galería es de sólo lectura —que es como la ven el evaluador y
   * las pantallas públicas—: el botón ni se pinta.
   */
  onEliminar?: (path: string) => void
}) {
  const paths = useMemo(() => {
    const unicos = Array.from(new Set(pathsEntrada))
    return compacta ? unicos : unicos.slice(0, 30)
  }, [compacta, pathsEntrada])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [cargando, setCargando] = useState(true)
  const [errorCarga, setErrorCarga] = useState<string | null>(null)
  /** Path de la foto abierta (no la URL): así, al refrescar, se sigue viendo la misma. */
  const [imagenAbierta, setImagenAbierta] = useState<string | null>(null)
  const marcador = useMarcadorNube()

  const claves = paths.join('|')
  const clavesPrevias = useRef<string | null>(null)

  useEffect(() => {
    let activo = true
    // Al cambiar la lista se limpia todo; al refrescar por una marca nueva no,
    // para que las fotos no parpadeen en esqueleto mientras llegan las URLs nuevas.
    const cambiaron = clavesPrevias.current !== claves
    clavesPrevias.current = claves
    if (cambiaron) {
      setCargando(true)
      setUrls({})
    }
    setErrorCarga(null)
    if (!paths.length) {
      setCargando(false)
      return
    }
    void (async () => {
      try {
        const { data, error } = await supabase.storage.from('evidencias').createSignedUrls(paths, 3600)
        if (error) throw error
        if (activo) {
          const map: Record<string, string> = {}
          for (const d of data ?? []) if (d.signedUrl && d.path) map[d.path] = d.signedUrl
          setUrls(map)
          const faltantes = paths.filter((path) => !map[path]).length
          if (faltantes) setErrorCarga(`No se encontraron ${faltantes} archivo(s) en el almacenamiento.`)
        }
      } catch (error) {
        if (activo) {
          setUrls({})
          setErrorCarga(error instanceof Error ? error.message : String(error))
        }
      } finally {
        if (activo) setCargando(false)
      }
    })()
    return () => {
      activo = false
    }
    // `marcador.version` no cambia la consulta: sube cuando una marca volvió a
    // subir, y eso es lo que obliga a pedir URLs firmadas nuevas — la vieja
    // sigue sirviendo la foto anterior.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [claves, marcador.version])

  if (!paths.length) return null

  return (
    <div className={compacta ? 'grid grid-cols-4 gap-1.5' : 'grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8'}>
      {cargando ? (
        <div className={compacta ? 'col-span-full grid grid-cols-4 gap-1.5' : 'col-span-full grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-8'}>
          {Array.from({ length: compacta ? Math.min(paths.length, 4) : 8 }).map((_, i) => (
            <Skeleton key={i} className={compacta ? 'aspect-square w-full rounded-md' : 'aspect-square w-full rounded-lg'} />
          ))}
        </div>
      ) : null}
      {paths
        .filter((p) => urls[p])
        .map((p) => (
          /* Envoltorio `relative`: el botón de borrar va como HERMANO del de
             ampliar, porque no se puede anidar un `<button>` en otro. */
          <div key={p} className="relative min-w-0">
            <button
              type="button"
              onClick={() => setImagenAbierta(p)}
              aria-label={esVideoPath(p) ? 'Reproducir video' : 'Ampliar evidencia'}
              className="block w-full"
            >
            {/* El video se pinta como `<video>` (no como `<img>`): así trae su
                primer cuadro de póster, y la cruz de «play» encima avisa de
                qué es. El tipo se colige de la extensión del path: una URL
                firmada no trae el contentType. */}
            {esVideoPath(p) ? (
              <>
                <video
                  src={urls[p]}
                  preload="metadata"
                  muted
                  playsInline
                  className={compacta
                    ? 'aspect-square w-full rounded-md border border-slate-200 object-cover transition-transform hover:scale-110'
                    : 'aspect-square w-full rounded-lg border border-slate-200 object-cover transition-transform hover:scale-105'}
                />
                <span aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-slate-900/60 text-white">
                    <Play className="h-3.5 w-3.5" />
                  </span>
                </span>
              </>
            ) : (
              <img
                src={urls[p]}
                alt="Evidencia"
                className={compacta
                  ? 'aspect-square w-full rounded-md border border-slate-200 object-cover transition-transform hover:scale-110'
                  : 'aspect-square w-full rounded-lg border border-slate-200 object-cover transition-transform hover:scale-105'}
                loading="lazy"
              />
            )}
            </button>
            {/* Papelera encima de la miniatura: sólo si la galería vino con
                `onEliminar` (el detalle, del Líder). `stopPropagation` para
                que no abra el visor además de borrar. */}
            {onEliminar ? (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onEliminar(p)
                }}
                aria-label="Eliminar foto"
                title="Eliminar foto"
                className="absolute right-0.5 top-0.5 grid h-6 w-6 place-items-center rounded-full bg-slate-900/70 text-white transition-colors hover:bg-red-600"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        ))}
      {errorCarga ? (
        <p role="alert" className="col-span-full text-xs text-red-700">
          No se pudieron cargar las fotos: {errorCarga}
        </p>
      ) : null}
      <ModalImagen
        src={imagenAbierta ? (urls[imagenAbierta] ?? null) : null}
        esVideo={!!imagenAbierta && esVideoPath(imagenAbierta)}
        alt="Evidencia"
        onClose={() => setImagenAbierta(null)}
        footer={imagenAbierta && !esVideoPath(imagenAbierta) ? (
          <Button
            type="button"
            variant="ghost"
            className="w-full"
            onClick={() => {
              const path = imagenAbierta
              setImagenAbierta(null)
              marcador.abrir(path)
            }}
          >
            <Pencil className="h-4 w-4" />
            Dibujar sobre la foto
          </Button>
        ) : undefined}
      />
      {marcador.editor}
    </div>
  )
}