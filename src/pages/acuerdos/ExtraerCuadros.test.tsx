// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ExtraerCuadros } from './ExtraerCuadros'

/**
 * EXTRAER LOS CUADROS DEL PLANO → ESPACIOS
 *
 * Lo que protege éste test es el DOS PASOS de la pantalla: la extracción
 * SÓLO LEE (lee el PDF y arma la vista previa), y lo único que escribe es
 * el botón final — con las filas que quedaron MARCADAS, sus códigos
 * editados y el tipo elegido de una.
 *
 * pdf.js y la capa de datos se mockean completos: acá se mide el cableado
 * de la pantalla (el lector de trazos tiene su test en `pdfPlano`).
 */
const mocks = vi.hoisted(() => ({
  extraerCuadrosPlano: vi.fn(),
  cargarPlanoPdf: vi.fn(),
  descargarPlano: vi.fn(async () => new Blob(['%PDF-1.4'], { type: 'application/pdf' })),
  listarTiposEspacio: vi.fn(),
  listarEspaciosExistentes: vi.fn(),
  importarEspaciosDelXlsx: vi.fn(),
  avisar: vi.fn()
}))

vi.mock('../../lib/pdfPlano', () => ({
  extraerCuadrosPlano: mocks.extraerCuadrosPlano,
  cargarPlanoPdf: mocks.cargarPlanoPdf
}))

vi.mock('../../lib/data/acuerdos', () => ({
  descargarPlano: mocks.descargarPlano,
  listarTiposEspacio: mocks.listarTiposEspacio,
  listarEspaciosExistentes: mocks.listarEspaciosExistentes,
  importarEspaciosDelXlsx: mocks.importarEspaciosDelXlsx
}))

vi.mock('../../lib/aviso', () => ({ avisar: mocks.avisar }))

const CUADROS = [
  { x: 10, y: 20, ancho: 12, alto: 8 },
  { x: 30, y: 40, ancho: 6, alto: 6 },
  { x: 50, y: 60, ancho: 20, alto: 10 }
]

/** Lo que el lienzo de la vista previa recibió (jsdom no dibuja de verdad). */
const lienzo = vi.hoisted(() => ({
  ctx: { setTransform: vi.fn(), drawImage: vi.fn(), strokeRect: vi.fn() }
}))

let container: HTMLDivElement | undefined
let root: Root | undefined

async function montar(props: Partial<Parameters<typeof ExtraerCuadros>[0]> = {}) {
  const div = document.createElement('div')
  document.body.appendChild(div)
  const raiz = createRoot(div)
  container = div
  root = raiz
  await act(async () => {
    raiz.render(
      <ExtraerCuadros
        ruta="planos/s1/123.pdf"
        sucursalId="s1"
        puedeGestionar
        onVolver={props.onVolver ?? vi.fn()}
        onRecargarEspacios={props.onRecargarEspacios ?? vi.fn(async () => undefined)}
        {...props}
      />
    )
  })
  // Deja correr la descarga, la extracción y el dibujo de la vista previa.
  await act(async () => {
    await new Promise((resolver) => setTimeout(resolver, 20))
  })
  return div
}

function boton(texto: string): HTMLButtonElement | undefined {
  return [...(container?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.includes(texto))
}

function casilla(codigo: string): HTMLInputElement {
  return container!.querySelector(`input[aria-label="Importar ${codigo}"]`) as HTMLInputElement
}

/** Escribe en un campo controlado por React (el setter nativo + el evento). */
async function escribir(campo: HTMLInputElement, valor: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(campo, valor)
  await act(async () => {
    campo.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // jsdom no dibuja: el lienzo devuelve UN contexto que registra lo pedido.
  lienzo.ctx.setTransform.mockClear()
  lienzo.ctx.drawImage.mockClear()
  lienzo.ctx.strokeRect.mockClear()
  HTMLCanvasElement.prototype.getContext = vi.fn(() => lienzo.ctx) as never
  mocks.extraerCuadrosPlano.mockResolvedValue({ cuadros: CUADROS, descartados: 5, total: 8 })
  mocks.cargarPlanoPdf.mockResolvedValue({ ancho: 1000, alto: 700, dibujar: vi.fn(async () => undefined), destruir: vi.fn() })
  mocks.listarTiposEspacio.mockResolvedValue([
    { id: 't1', nombre: 'Otro' },
    { id: 't2', nombre: 'Cabezal' }
  ])
  // UNO de los códigos generados ya existe en la sucursal.
  mocks.listarEspaciosExistentes.mockResolvedValue([{ sucursal_id: 's1', codigo: 'ESP-002' }])
  mocks.importarEspaciosDelXlsx.mockResolvedValue({ insertados: 3, actualizados: 0 })
  mocks.avisar.mockClear()
})

afterEach(async () => {
  await act(async () => {
    root?.unmount()
  })
  container?.remove()
  root = undefined
  container = undefined
})

describe('ExtraerCuadros · leer el plano', () => {
  it('muestra los candidatos con sus códigos y el resumen de lo que se descartó', async () => {
    await montar()

    expect(container?.textContent).toContain('3 cuadros de 8 cerrados')
    expect(container?.textContent).toContain('5 descartados')
    // Un código por fila, generados en orden y editables.
    expect((container?.querySelector('input[aria-label="Código 1"]') as HTMLInputElement).value).toBe('ESP-001')
    expect((container?.querySelector('input[aria-label="Código 3"]') as HTMLInputElement).value).toBe('ESP-003')
    // Todo entra marcado de una.
    expect(boton('Importar 3 espacios')).toBeTruthy()
    // El tipo por defecto es «Otro»: el PDF no dice qué es cada cuadro.
    expect((container?.querySelector('select') as HTMLSelectElement).value).toBe('t1')
    // La vista previa pinta el plano y UN recuadro por cuadro encima.
    expect(lienzo.ctx.drawImage).toHaveBeenCalled()
    expect(lienzo.ctx.strokeRect).toHaveBeenCalledTimes(3)
  })

  it('un código que YA existe se avisa: se actualizará sin mover su posición', async () => {
    await montar()

    expect(container?.textContent).toContain('1 con un código que ya existe')
    const repetido = container?.querySelector('input[aria-label="Código 2"]') as HTMLInputElement
    expect(repetido.className).toContain('border-amber-300')
  })

  it('sin permiso no ofrece la extracción (la RPC también la corta)', async () => {
    mocks.extraerCuadrosPlano.mockClear()
    await montar({ puedeGestionar: false })

    expect(container?.textContent).toContain('Sólo el Coordinador extrae')
    expect(mocks.extraerCuadrosPlano).not.toHaveBeenCalled()
  })

  it('un plano ilegible dice el error en vez de quedarse cargando', async () => {
    mocks.extraerCuadrosPlano.mockRejectedValueOnce(new Error('No se pudo abrir el plano en PDF.'))
    await montar()

    expect(container?.textContent).toContain('No se pudo abrir el plano en PDF')
    expect(boton('Importar')).toBeUndefined()
  })
})

describe('ExtraerCuadros · confirmar y escribir', () => {
  it('desmarcar una fila la saca de la importación', async () => {
    await montar()

    await act(async () => {
      casilla('ESP-001').click()
    })

    expect(boton('Importar 3 espacios')).toBeUndefined()
    expect(boton('Importar 2 espacios')).toBeTruthy()
  })

  it('el botón final manda SÓLO las marcadas, con sus códigos editados y el tipo elegido', async () => {
    const volver = vi.fn()
    const recargar = vi.fn(async () => undefined)
    await montar({ onVolver: volver, onRecargarEspacios: recargar })

    // Se descarta el primero y al tercero se le corrige el código.
    await act(async () => {
      casilla('ESP-001').click()
    })
    await escribir(container!.querySelector('input[aria-label="Código 3"]') as HTMLInputElement, 'CM-01')
    await act(async () => {
      const tipo = container?.querySelector('select') as HTMLSelectElement
      const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
      setter?.call(tipo, 't2')
      tipo.dispatchEvent(new Event('change', { bubbles: true }))
    })

    await act(async () => {
      boton('Importar 2 espacios')!.click()
    })

    // Nada se escribe hasta este clic, y lo que sale trae el CUADRO con su
    // forma y su tamaño (no la grilla de la importación del sistema origen)
    // — y en el CENTRO, que es como el plano lo dibuja.
    expect(mocks.importarEspaciosDelXlsx).toHaveBeenCalledTimes(1)
    expect(mocks.importarEspaciosDelXlsx).toHaveBeenCalledWith([
      {
        sucursal_id: 's1',
        tipo_id: 't2',
        codigo: 'ESP-002',
        detalle: '',
        x: 33,
        y: 43,
        forma: 'rectangulo',
        ancho: 6,
        alto: 6,
        categoria: null,
        clase: null
      },
      {
        sucursal_id: 's1',
        tipo_id: 't2',
        codigo: 'CM-01',
        detalle: '',
        x: 60,
        y: 65,
        forma: 'rectangulo',
        ancho: 20,
        alto: 10,
        categoria: null,
        clase: null
      }
    ])
    expect(recargar).toHaveBeenCalledTimes(1)
    expect(volver).toHaveBeenCalledTimes(1)
    expect(mocks.avisar).toHaveBeenCalledWith(expect.stringContaining('espacios importados del plano'))
  })

  it('códigos repetidos en la lista: gana el primero y el resto se omite', async () => {
    await montar()

    await escribir(container!.querySelector('input[aria-label="Código 3"]') as HTMLInputElement, 'ESP-001')
    await act(async () => {
      boton('Importar 3 espacios')!.click()
    })

    expect(mocks.importarEspaciosDelXlsx).toHaveBeenCalledWith([
      expect.objectContaining({ codigo: 'ESP-001' }),
      expect.objectContaining({ codigo: 'ESP-002' })
    ])
    expect(mocks.avisar).toHaveBeenCalledWith(expect.stringContaining('se omitieron'))
  })
})
