/**
 * EL PLANO EN PDF → SE DIBUJA DESDE SU VECTOR
 * --------------------------------------------
 * El plano del módulo es la imagen sobre la que se posicionan los espacios
 * (en %), se amplía con la rueda y se arrastran. Un PDF no sirve en un
 * `<img>` y un visor de PDF embebido traería su propia barra y su propio
 * zoom —desalineando las coordenadas de los espacios—, así que el archivo
 * se GUARDA COMO PDF y ésta es la pieza que lo dibuja.
 *
 * pdf.js renderiza SÓLO la porción de la página que se está viendo, al
 * tamaño exacto del marco × la ampliación × la densidad de la pantalla:
 *
 *  - El PDF es vectorial: el texto se re-renderiza en cada zoom, así que
 *    la nitidez no cae nunca (no hay píxeles que agrandar).
 *  - El canvas sólo guarda LO VISIBLE (marco × densidad): un zoom de 6×
 *    con un marco de 1200 px sigue siendo un lienzo de 2400 device-px,
 *    no de 14000. Nada de estallar la memoria del navegador.
 *
 * `pdfjs-dist` se importa DIFERIDO: sólo quien abre un plano en PDF paga
 * sus ~1,7 MB (librería + worker). Los datos que pide sobre la marcha
 * —fuentes, mapas y códecs— viven en `public/pdfjs/`, servidos desde la
 * raíz y FUERA del precaché del service worker.
 */

/** Lo que el marco necesita para dibujar la porción visible. */
export interface DibujoPlano {
  /** El marco en px CSS: el ancho del plano completo a zoom 1. */
  marcoAncho: number
  /**
   * La porción de la página que hay que dibujar, en px del marco a zoom 1.
   * Puede ser MAYOR que lo visible (la pantalla pide margen alrededor para
   * que el arrastre no dependa de un redibujo en cada movimiento).
   */
  x: number
  y: number
  ancho: number
  alto: number
  /** La ampliación actual del visor. */
  zoom: number
  /** Píxeles del dispositivo por px CSS. */
  dpr: number
}

export interface PlanoPdf {
  /** La página en puntos: de acá sale la proporción del marco. */
  ancho: number
  alto: number
  /**
   * Dibuja la porción pedida en `canvas`. El lienzo se redimensiona solo
   * (porción × zoom × densidad) y se rellena de UNA PASADA: se dibuja en
   * un lienzo aparte y se copia al final, para que nunca se vea el
   * lienzo en blanco a medio pintar (eso se leía como «vibración»).
   */
  dibujar(canvas: HTMLCanvasElement, d: DibujoPlano): Promise<void>
  /** Suelta el documento y su worker. */
  destruir(): void
}

/** Las carpetas de datos de pdf.js (`public/pdfjs/<carpeta>/`). */
function urlDeDatos(carpeta: string): string {
  return `${import.meta.env.BASE_URL}pdfjs/${carpeta}/`
}

/**
 * Abre el PRIMER PDF y deja listo para dibujarlo. Corta con un mensaje
 * claro si el archivo no se puede leer: quien sube el plano no tiene por
 * qué saber qué es pdf.js.
 */
export async function cargarPlanoPdf(datos: Blob): Promise<PlanoPdf> {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default

  const tarea = pdfjs.getDocument({
    data: await datos.arrayBuffer(),
    cMapUrl: urlDeDatos('cmaps'),
    cMapPacked: true,
    standardFontDataUrl: urlDeDatos('standard_fonts'),
    wasmUrl: urlDeDatos('wasm')
  })

  try {
    const documento = await tarea.promise
    const pagina = await documento.getPage(1)
    const base = pagina.getViewport({ scale: 1 })

    return {
      ancho: base.width,
      alto: base.height,
      dibujar: async (canvas, d) => {
        // Px-dispositivo por punto: el marco entero (a zoom 1) es la página.
        const escala = (d.zoom * d.dpr * d.marcoAncho) / base.width
        const vp = pagina.getViewport({
          scale: escala,
          // El origen de la porción pedida, en px del lienzo: la
          // transformación del visor (css × zoom × densidad) corrida para
          // que esa porción caiga en el (0,0).
          offsetX: -d.x * d.zoom * d.dpr,
          offsetY: -d.y * d.zoom * d.dpr
        })

        // La porción pedida, en px-dispositivo: css × zoom × densidad.
        const ancho = Math.max(1, Math.round(d.ancho * d.zoom * d.dpr))
        const alto = Math.max(1, Math.round(d.alto * d.zoom * d.dpr))

        // Se dibuja APARTE y se copia de UNA PASADA: pintando directo se
        // vería el lienzo en blanco mientras pdf.js trabaja (limpia antes
        // de dibujar), que era el «vibrar» al arrastrar.
        const aparte = document.createElement('canvas')
        aparte.width = ancho
        aparte.height = alto
        const ctxAparte = aparte.getContext('2d')
        if (!ctxAparte) throw new Error('Este navegador no puede dibujar el plano.')
        await pagina.render({ canvas: aparte, canvasContext: ctxAparte, viewport: vp }).promise

        if (canvas.width !== ancho) canvas.width = ancho
        if (canvas.height !== alto) canvas.height = alto
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('Este navegador no puede dibujar el plano.')
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.drawImage(aparte, 0, 0)
      },
      destruir: () => {
        void tarea.destroy()
      }
    }
  } catch (e) {
    void tarea.destroy()
    if (e instanceof Error && e.message.includes('plano en PDF')) throw e
    throw new Error('No se pudo abrir el plano en PDF: probá con subirlo de nuevo.')
  }
}
