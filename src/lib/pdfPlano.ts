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

/** pdf.js con SU worker cargado: lo usan los dos usos (dibujar y extraer). */
async function pdfjsListo() {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url')
  ])
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default
  return pdfjs
}

/**
 * Abre el PRIMER PDF y deja listo para dibujarlo. Corta con un mensaje
 * claro si el archivo no se puede leer: quien sube el plano no tiene por
 * qué saber qué es pdf.js.
 */
export async function cargarPlanoPdf(datos: Blob): Promise<PlanoPdf> {
  const pdfjs = await pdfjsListo()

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

/* ==========================================================================
 * LA EXTRACCIÓN DE CUADROS DEL PLANO
 * ========================================================================== */

/** Un cuadro del plano, en % de la página — las mismas coordenadas que los espacios. */
export interface CuadroPlano {
  x: number
  y: number
  ancho: number
  alto: number
}

export interface ExtraccionPlano {
  /** Los candidatos a espacios: tamaño y proporción razonables. */
  cuadros: CuadroPlano[]
  /** Los cerrados que se descartaron (marco de la hoja, tiras, puntitos). */
  descartados: number
  /** Todos los cerrados de 4 lados que traía el PDF. */
  total: number
}

/**
 * Los CUADROS cerrados del plano, en % de la página.
 *
 * Recorre la lista de operadores de pdf.js siguiendo el CTM (transform /
 * save / restore: el dibujo viene rotado y escalado —éste está rotado
 * 270°—), parsea cada `constructPath` (viene como DrawOPS: 0=moveTo,
 * 1=lineTo, 2=curveTo, 3=quadratic, 4=closePath) y se queda con los
 * CERRADOS DE CUATRO LADOS. Las coordenadas pasan por
 * `viewport.convertToViewportPoint`, que aplica la rotación de la página.
 *
 * Filtro: ni el marco de la hoja (enorme) ni los puntitos — sólo lo que
 * tiene área y proporción de un espacio real. Lo que se descarta se
 * reporta para que la vista previa diga de dónde salió cada número.
 *
 * LÍMITE CONOCIDO: sólo sirve con PDF VECTORIALES (un escaneo no tiene
 * trazos) y el plano no trae códigos por estante —los códigos se generan
 * y se editan en la vista previa—.
 */
export async function extraerCuadrosPlano(datos: Blob): Promise<ExtraccionPlano> {
  const pdfjs = await pdfjsListo()
  const OPS = pdfjs.OPS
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
    const vp = pagina.getViewport({ scale: 1 })
    const anchoPagina = vp.width
    const altoPagina = vp.height

    const mul = (a: number[], b: number[]) => [
      a[0] * b[0] + a[1] * b[2],
      a[0] * b[1] + a[1] * b[3],
      a[2] * b[0] + a[3] * b[2],
      a[2] * b[1] + a[3] * b[3],
      a[4] * b[0] + a[5] * b[2] + b[4],
      a[4] * b[1] + a[5] * b[3] + b[5]
    ]
    const aplicar = (m: number[], x: number, y: number) => [
      m[0] * x + m[2] * y + m[4],
      m[1] * x + m[3] * y + m[5]
    ]

    const op = await pagina.getOperatorList()
    let ctm = [1, 0, 0, 1, 0, 0]
    const pila: number[][] = []
    const cerrados: CuadroPlano[] = []

    for (let i = 0; i < op.fnArray.length; i++) {
      const fn = op.fnArray[i]
      const args = op.argsArray[i]
      if (fn === OPS.save) pila.push(ctm.slice())
      else if (fn === OPS.restore) ctm = pila.pop() || ctm
      else if (fn === OPS.transform) ctm = mul(ctm, args as number[])
      else if (fn === OPS.constructPath) {
        // args = [tipo, datos, caja] — los datos anidados de a UNO (puede
        // venir como TypedArray, que NO es Array: por eso el `length`).
        const crudo = args[1] as ArrayLike<unknown>
        const anidado = Array.isArray(crudo) && crudo.length === 1 ? crudo[0] : crudo
        const d = (anidado && typeof (anidado as ArrayLike<unknown>).length === 'number'
          ? anidado
          : crudo) as ArrayLike<number>
        if (!d || typeof d.length !== 'number') continue

        const puntos: [number, number][] = []
        for (let j = 0; j < d.length; ) {
          const o = d[j++]
          if (o === 0 || o === 1) {
            const [ux, uy] = aplicar(ctm, d[j], d[j + 1])
            j += 2
            puntos.push(vp.convertToViewportPoint(ux, uy) as [number, number])
          } else if (o === 2) j += 6
          else if (o === 3) j += 4
          else if (o === 4) continue
          else break
        }
        if (puntos.length < 5) continue
        const lados = puntos.length - 1
        const cierra =
          Math.abs(puntos[0][0] - puntos[lados][0]) < 0.01 &&
          Math.abs(puntos[0][1] - puntos[lados][1]) < 0.01
        if (lados !== 4 || !cierra) continue

        const xs = puntos.map((p) => p[0])
        const ys = puntos.map((p) => p[1])
        const x = Math.min(...xs)
        const y = Math.min(...ys)
        const w = Math.max(...xs) - x
        const h = Math.max(...ys) - y
        if (w <= 0 || h <= 0) continue
        cerrados.push({
          x: (x / anchoPagina) * 100,
          y: (y / altoPagina) * 100,
          ancho: (w / anchoPagina) * 100,
          alto: (h / altoPagina) * 100
        })
      }
    }

    const area = (c: CuadroPlano) => c.ancho * c.alto
    const proporcion = (c: CuadroPlano) => Math.max(c.ancho / c.alto, c.alto / c.ancho)
    // El marco de la hoja (enorme) y los puntitos (minúsculos) no son
    // espacios: el área y la proporción los separan (probado con un plano
    // real: 531 cerrados → 184 candidatos).
    const candidatos = cerrados.filter((c) => area(c) >= 0.5 && area(c) <= 400 && proporcion(c) <= 4)

    return {
      cuadros: candidatos.map((c) => ({
        x: Math.round(c.x * 100) / 100,
        y: Math.round(c.y * 100) / 100,
        ancho: Math.round(c.ancho * 100) / 100,
        alto: Math.round(c.alto * 100) / 100
      })),
      descartados: cerrados.length - candidatos.length,
      total: cerrados.length
    }
  } finally {
    void tarea.destroy()
  }
}
