// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { pdfAPrimeraImagen } from './pdfPlano'

/**
 * PDF → IMAGEN PARA EL PLANO
 *
 * Lo que protege este test es el contrato con la pantalla: que el PDF se
 * convierta en un BITMAP de la PRIMERA PÁNGINA, acotado (una página
 * descomunal no entra en el visor), pidiéndole a pdf.js sus datos desde
 * `public/pdfjs/`, y que cualquier falla salga con un mensaje que entienda
 * quien sube el plano.
 *
 * pdf.js se mockea entero: el real abría un worker y rendiría en un lienzo
 * que en Node no existe.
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

/** Lo que el lienzo recibió: dimensiones y si hubo contexto para pintar. */
const lienzo = vi.hoisted(() => ({ ancho: 0, alto: 0, contexto: true }))

/** Una página de 1123×794 pt (A4 apaisado), como las que trae un plano. */
function documentoCon() {
  const destruido = vi.fn(async () => undefined)
  const render = vi.fn(() => ({ promise: Promise.resolve() }))
  const getViewport = vi.fn(({ scale }: { scale: number }) => ({
    width: 1123 * scale,
    height: 794 * scale
  }))
  const getPage = vi.fn(async (n: number) => {
    expect(n).toBe(1) // SIEMPRE la primera página
    return { getViewport, render }
  })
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
    return (lienzo.contexto ? {} : null) as CanvasRenderingContext2D | null
  }) as typeof HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.toBlob = vi.fn((cb: BlobCallback, tipo?: string) => {
    cb(new Blob(['png'], { type: tipo ?? 'image/png' }))
  }) as typeof HTMLCanvasElement.prototype.toBlob
}

beforeEach(() => {
  pdf.getDocument.mockReset()
  pdf.GlobalWorkerOptions.workerSrc = ''
  lienzo.ancho = 0
  lienzo.alto = 0
  lienzo.contexto = true
  stubearLienzo()
})

describe('pdfPlano · convertir el plano', () => {
  it('pide la PRIMERA página y la rinde acotada al lado máximo', async () => {
    const doc = documentoCon()
    pdf.getDocument.mockImplementation(() => doc.tareas)

    const imagen = await pdfAPrimeraImagen(new Blob(['%PDF-1.4'], { type: 'application/pdf' }))

    expect(imagen.type).toBe('image/png')
    expect(doc.getPage).toHaveBeenCalledWith(1)
    // 1123×794 → el lado largo (1123) se acota a 2400 px.
    expect(lienzo.ancho).toBe(2400)
    expect(lienzo.alto).toBe(1697) // 794 × (2400 / 1123), redondeado hacia arriba
    expect(doc.render).toHaveBeenCalledTimes(1)
    expect(doc.destruido).toHaveBeenCalledTimes(1)
  })

  it('le pasa a pdf.js sus datos desde public/pdfjs/ y el worker', async () => {
    pdf.getDocument.mockImplementation(() => documentoCon().tareas)

    await pdfAPrimeraImagen(new Blob(['%PDF'], { type: 'application/pdf' }))

    expect(pdf.getDocument).toHaveBeenCalledWith(
      expect.objectContaining({
        cMapUrl: '/pdfjs/cmaps/',
        cMapPacked: true,
        standardFontDataUrl: '/pdfjs/standard_fonts/',
        wasmUrl: '/pdfjs/wasm/'
      })
    )
    // El worker se resuelve DIFERIDO: quien no convierte un PDF no lo baja.
    expect(pdf.GlobalWorkerOptions.workerSrc).toBe('/pdfjs/worker.js')
  })

  it('un archivo ilegible sale con mensaje para quien lo sube, no el error crudo', async () => {
    pdf.getDocument.mockImplementation(() => ({
      promise: Promise.reject(new Error('Invalid PDF structure: Missing Root')),
      destroy: vi.fn(async () => undefined)
    }))

    await expect(pdfAPrimeraImagen(new Blob(['no soy un pdf']))).rejects.toThrow(
      /No se pudo leer el PDF: probá con otro archivo/
    )
  })

  it('sin contexto para pintar no promete una imagen que no salió', async () => {
    lienzo.contexto = false
    pdf.getDocument.mockImplementation(() => documentoCon().tareas)

    await expect(pdfAPrimeraImagen(new Blob(['%PDF'], { type: 'application/pdf' }))).rejects.toThrow(
      /no puede convertir el plano en PDF/
    )
  })
})
