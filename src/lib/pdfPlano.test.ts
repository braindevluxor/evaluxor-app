// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cargarPlanoPdf } from './pdfPlano'

/**
 * EL PLANO EN PDF → DIBUJO POR PORCIÓN
 *
 * Lo que protege este test es el contrato con la pantalla:
 *
 *  - el lienzo es SIEMPRE marco × densidad y NO crece con el zoom (es la
 *    apuesta entera: 6× de ampliación con un marco de 1200 px sigue siendo
 *    un lienzo de 2400 device-px, no de 14000);
 *  - la escala y el desplazamiento del viewport llevan la PORCIÓN visible
 *    al (0,0) del lienzo (la matemática que hace que el dibujo quede en su
 *    sitio al panear y al ampliar);
 *  - pdf.js se carga diferido y con sus datos desde `public/pdfjs/`;
 *  - cualquier falla sale con un mensaje que entienda quien sube el plano.
 *
 * pdf.js se mockea entero: el real abriría un worker y dibujaría de verdad.
 */
const pdf = vi.hoisted(() => ({
  getDocument: vi.fn(),
  GlobalWorkerOptions: { workerSrc: '' as string }
}))
vi.mock('pdfjs-dist', () => ({
  getDocument: pdf.getDocument,
  GlobalWorkerOptions: pdf.GlobalWorkerOptions
}))
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '/pdfjs/worker.js' }))

/** Lo que el lienzo recibió: sus dimensiones, el contexto y las copias. */
const lienzo = vi.hoisted(() => ({ ancho: 0, alto: 0, contexto: true, copiar: vi.fn() }))

/** Una página de 842×595 pt (A4 apaisado), como las que trae un plano. */
function documento() {
  const destruido = vi.fn(async () => undefined)
  // Se queda con el lienzo que pdf.js pinta (el APARTE), para poder
  // mirarlo desde el test: es donde ocurre el dibujo antes del blit.
  const render = vi.fn((params: { canvas: HTMLCanvasElement }) => ({
    promise: Promise.resolve(),
    lienzo: params.canvas
  }))
  const getViewport = vi.fn(
    ({ scale, offsetX = 0, offsetY = 0 }: { scale: number; offsetX?: number; offsetY?: number }) => ({
      width: 842 * scale,
      height: 595 * scale,
      scale,
      offsetX,
      offsetY
    })
  )
  const getPage = vi.fn(async () => ({ getViewport, render }))
  return {
    destruido,
    render,
    getViewport,
    getPage,
    // La tarea de carga es la que se destruye al final (libera el worker).
    tareas: { promise: Promise.resolve({ getPage }), destroy: destruido }
  }
}

function stubearLienzo() {
  HTMLCanvasElement.prototype.getContext = vi.fn(function (this: HTMLCanvasElement) {
    lienzo.ancho = this.width
    lienzo.alto = this.height
    // pdf.js pide `setTransform` antes de dibujar (la matemática del corte)
    // y el blit final copia el lienzo aparte con `drawImage`.
    return (lienzo.contexto
      ? { setTransform: vi.fn(), drawImage: lienzo.copiar }
      : null) as CanvasRenderingContext2D | null
  }) as typeof HTMLCanvasElement.prototype.getContext
}

beforeEach(() => {
  pdf.getDocument.mockReset()
  pdf.GlobalWorkerOptions.workerSrc = ''
  lienzo.ancho = 0
  lienzo.alto = 0
  lienzo.contexto = true
  lienzo.copiar.mockReset()
  stubearLienzo()
})

async function abrir() {
  const doc = documento()
  pdf.getDocument.mockImplementation(() => doc.tareas)
  const plano = await cargarPlanoPdf(new Blob(['%PDF-1.4'], { type: 'application/pdf' }))
  // La apertura ya pidió un viewport (la página entera a escala 1): lo que
  // se mide acá es el del DIBUJO.
  doc.getViewport.mockClear()
  return { doc, plano }
}

describe('pdfPlano · abrir el plano', () => {
  it('abre la PRIMERA página y expone su proporción', async () => {
    const { doc, plano } = await abrir()

    expect(plano.ancho).toBe(842)
    expect(plano.alto).toBe(595)
    expect(doc.getPage).toHaveBeenCalledWith(1)
    // El worker y los datos salen de la app, diferidos.
    expect(pdf.GlobalWorkerOptions.workerSrc).toBe('/pdfjs/worker.js')
    expect(pdf.getDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        cMapUrl: '/pdfjs/cmaps/',
        standardFontDataUrl: '/pdfjs/standard_fonts/',
        wasmUrl: '/pdfjs/wasm/'
      })
    )
  })

  it('al destruirlo suelta el documento y su worker', async () => {
    const { doc, plano } = await abrir()
    plano.destruir()
    expect(doc.destruido).toHaveBeenCalledTimes(1)
  })

  it('un archivo ilegible sale con mensaje para quien lo sube', async () => {
    pdf.getDocument.mockImplementation(() => ({
      promise: Promise.reject(new Error('Invalid PDF structure: Missing Root')),
      destroy: vi.fn(async () => undefined)
    }))

    await expect(cargarPlanoPdf(new Blob(['no soy un pdf']))).rejects.toThrow(
      /No se pudo abrir el plano en PDF/
    )
  })
})

describe('pdfPlano · dibujar la porción visible', () => {
  it('el lienzo depende del MARCO y no del zoom (la porción × el zoom se cancelan)', async () => {
    const { doc, plano } = await abrir()
    const canvas = document.createElement('canvas')

    // La página entera a 1×…
    await plano.dibujar(canvas, { marcoAncho: 1200, x: 0, y: 0, ancho: 1200, alto: 846, zoom: 1, dpr: 1 })
    expect(lienzo.ancho).toBe(1200)
    expect(lienzo.alto).toBe(846)

    // …y sólo un sexto de ella a 6×: el lienzo sale IGUAL (no 12000 px).
    await plano.dibujar(canvas, { marcoAncho: 1200, x: 0, y: 0, ancho: 200, alto: 141, zoom: 6, dpr: 1 })
    expect(lienzo.ancho).toBe(1200) // 200 × 6
    expect(lienzo.alto).toBe(846) // 141 × 6

    // Lo que pdf.js pintó fue el lienzo APARTE y se copió al visible:
    // nunca se ve el lienzo en blanco a medio pintar.
    expect(doc.render.mock.calls[0][0].canvas.width).toBe(1200)
    expect(lienzo.copiar).toHaveBeenCalled()
  })

  it('con pantalla retina el lienzo dobla, pero sigue sin crecer con el zoom', async () => {
    const { plano } = await abrir()

    await plano.dibujar(document.createElement('canvas'), {
      marcoAncho: 1200,
      x: 0,
      y: 0,
      ancho: 200,
      alto: 141,
      zoom: 6,
      dpr: 2
    })

    expect(lienzo.ancho).toBe(2400) // 200 × 6 × 2
    expect(lienzo.alto).toBe(1692) // 141 × 6 × 2
  })

  it('la escala lleva la página al tamaño del marco × zoom × densidad', async () => {
    const { doc, plano } = await abrir()

    await plano.dibujar(document.createElement('canvas'), {
      marcoAncho: 1200,
      x: 0,
      y: 0,
      ancho: 300,
      alto: 211,
      zoom: 4,
      dpr: 2
    })

    const vp = doc.getViewport.mock.calls[0][0]
    // 842 pt en 1200 px de marco, ampliada 4× y a 2 px por px CSS.
    expect(vp.scale).toBeCloseTo((4 * 2 * 1200) / 842, 6)
    // Sin paneo el desplazamiento es cero (el -0 de la aritmética cuenta
    // como cero en `toBeCloseTo`, no en `toBe`).
    expect(vp.offsetX).toBeCloseTo(0)
    expect(vp.offsetY).toBeCloseTo(0)
  })

  it('el desplazamiento es la porción pedida × zoom × densidad', async () => {
    const { doc, plano } = await abrir()

    await plano.dibujar(document.createElement('canvas'), {
      marcoAncho: 1200,
      x: 300,
      y: 150,
      ancho: 300,
      alto: 211,
      zoom: 4,
      dpr: 2
    })

    const vp = doc.getViewport.mock.calls[0][0]
    expect(vp.offsetX).toBe(-300 * 4 * 2)
    expect(vp.offsetY).toBe(-150 * 4 * 2)
  })

  it('sin contexto para dibujar no promete un dibujo que no salió', async () => {
    lienzo.contexto = false
    const { plano } = await abrir()

    await expect(
      plano.dibujar(document.createElement('canvas'), {
        marcoAncho: 100,
        x: 0,
        y: 0,
        ancho: 100,
        alto: 70,
        zoom: 1,
        dpr: 1
      })
    ).rejects.toThrow(/no puede dibujar el plano/)
  })
})
