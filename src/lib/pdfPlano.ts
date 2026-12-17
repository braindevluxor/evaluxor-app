/**
 * EL PLANO EN PDF → IMAGEN
 * ------------------------
 * El plano del módulo es una IMAGEN: encima se posicionan los espacios en
 * % del ancho y del alto, se amplía con la rueda y se arrastran. Un PDF no
 * sirve para eso —no es un bitmap y su primera página no tiene por qué
 * llenar el rectángulo—, así que quien sube un PDF se convierte SOLO, en
 * el navegador, antes de subirlo: se toma la PRIMERA PÁGINA y se rinde a
 * un lienzo.
 *
 * `pdfjs-dist` se importa DIFERIDO: sólo quien sube un PDF paga sus ~1,7 MB
 * (librería + worker); el resto de la app ni se entera. Los datos que
 * pdf.js pide sobre la marcha —fuentes estándar, mapas de caracteres y
 * códecs— viven en `public/pdfjs/`, servidos desde la raíz y FUERA del
 * precaché del service worker (son ~3 MB que sólo necesita quien convierte).
 */

/** El lado más largo de la página renderizada, en píxeles. */
const LADO_MAXIMO = 2400

/** Una carpeta de datos de pdf.js (`public/pdfjs/<carpeta>/`). */
function urlDeDatos(carpeta: string): string {
  return `${import.meta.env.BASE_URL}pdfjs/${carpeta}/`
}

/**
 * La PRIMERA PÁGINA del PDF, como imagen PNG (o WebP si el navegador lo
 * prefiere). El ancho sale de la proporción de la página: se limita el lado
 * más largo para que una página en vertical no quede descomunal.
 *
 * Corta con un mensaje claro si el archivo no se puede leer: quien sube el
 * plano no tiene por qué saber qué es pdf.js.
 */
export async function pdfAPrimeraImagen(archivo: Blob, ladoMax = LADO_MAXIMO): Promise<Blob> {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default

  type Documento = Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>
  const tarea = pdfjs.getDocument({
    data: await archivo.arrayBuffer(),
    cMapUrl: urlDeDatos('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: urlDeDatos('standard_fonts'),
    wasmUrl: urlDeDatos('wasm')
  })
  try {
    const documento: Documento = await tarea.promise
    const pagina = await documento.getPage(1)
    const base = pagina.getViewport({ scale: 1 })
    const escala = ladoMax / Math.max(base.width, base.height)
    const viewport = pagina.getViewport({ scale: escala })

    const lienzo = document.createElement('canvas')
    lienzo.width = Math.ceil(viewport.width)
    lienzo.height = Math.ceil(viewport.height)
    const contexto = lienzo.getContext('2d')
    if (!contexto) throw new Error('Este navegador no puede convertir el plano en PDF.')

    await pagina.render({ canvas: lienzo, canvasContext: contexto, viewport }).promise

    const imagen = await new Promise<Blob | null>((resolver) => lienzo.toBlob(resolver, 'image/png'))
    if (!imagen) throw new Error('No se pudo convertir el plano en PDF.')
    return imagen
  } catch (e) {
    // Los NUESTROS salen tal cual; cualquier otro (PDF corrupto, archivo que
    // no es un PDF) se traduce a algo que quien sube el plano entienda.
    if (e instanceof Error && e.message.includes('plano en PDF')) throw e
    throw new Error('No se pudo leer el PDF: probá con otro archivo o subí la imagen del plano.')
  } finally {
    // Suelta el documento y su worker, aunque la conversión falle.
    void tarea.destroy()
  }
}
