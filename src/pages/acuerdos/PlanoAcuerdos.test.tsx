// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { PlanoAcuerdos } from './PlanoAcuerdos'
import type {
  AcuerdoConRelacion,
  CobroConAcuerdo,
  Espacio,
  PlanoSucursal,
  SucursalAcuerdo,
  TipoEspacio
} from '../../lib/data/acuerdos'
import type { DibujoPlano } from '../../lib/pdfPlano'

/**
 * EL PLANO EN PDF: que se ABRA, se DIBUJE y no se quede CARGANDO.
 *
 * La red que éste test protege es la que se rompió una vez: el lienzo se
 * pintaba sólo cuando ya había dibujo (`dibujada`), pero sin lienzo en el
 * DOM no había dónde dibujar el PRIMER cuadro — ciclo cerrado y el
 * spinner eterno. El contrato es: el lienzo aparece en cuanto el PDF
 * abre y el primer dibujo sale solo.
 *
 * La capa de datos y pdf.js se mockean completos: acá sólo se mide el
 * CABLEADO del componente (el dibujo real tiene su test en `pdfPlano`).
 */
const mocks = vi.hoisted(() => {
  const dibujos: { lienzo: HTMLCanvasElement; d: DibujoPlano }[] = []
  const dibujar = vi.fn(async (lienzo: HTMLCanvasElement, d: DibujoPlano) => {
    dibujos.push({ lienzo, d })
  })
  const cargarPlanoPdf = vi.fn(async () => ({ ancho: 842, alto: 595, dibujar, destruir: vi.fn() }))
  // El clic de «Extraer espacios» abre la pantalla hija (con SU ruta).
  const onExtraer = vi.fn()
  // La capa que quita posiciones (un espacio, varios, o todos).
  const quitarDelPlano = vi.fn(async (ids: string[]) => ids.length)
  const recargarEspacios = vi.fn(async () => undefined)
  return { dibujos, dibujar, cargarPlanoPdf, onExtraer, quitarDelPlano, recargarEspacios }
})

vi.mock('../../lib/pdfPlano', () => ({ cargarPlanoPdf: mocks.cargarPlanoPdf }))

vi.mock('../../lib/data/acuerdos', () => ({
  descargarPlano: vi.fn(async () => new Blob(['%PDF-1.4'], { type: 'application/pdf' })),
  urlFirmada: vi.fn(async () => 'https://ejemplo.test/planos/s1/1.pdf'),
  subirPlano: vi.fn(),
  limpiarPosiciones: vi.fn(async () => 0),
  quitarDelPlano: mocks.quitarDelPlano
}))

/** jsdom no tiene ResizeObserver: éste avisa una vez con el elemento. */
class Medidor implements ResizeObserver {
  private readonly alCambiar: ResizeObserverCallback
  constructor(alCambiar: ResizeObserverCallback) {
    this.alCambiar = alCambiar
  }
  observe(el: Element): void {
    this.alCambiar([{ target: el } as unknown as ResizeObserverEntry], this)
  }
  unobserve(): void {}
  disconnect(): void {}
}

const SUCURSAL: SucursalAcuerdo = { id: 's1', nombre: 'Luxor Central', shop_id: '9' }
const PLANOS: PlanoSucursal[] = [{ sucursal_id: 's1', imagen: 'planos/s1/123.pdf' }]
const TIPOS: TipoEspacio[] = [{ id: 't1', nombre: 'Cabezal' }]

/** Un espacio de prueba (los campos que no se miran acá, en su forma). */
function espacio(base: Partial<Espacio>): Espacio {
  return {
    id: 'e1',
    sucursal_id: 's1',
    tipo_id: 't1',
    codigo: 'CM-01',
    detalle: 'Cabezal',
    x: 50,
    y: 50,
    forma: 'punto',
    ancho: 0,
    alto: 0,
    activo: true,
    categoria: null,
    clase: null,
    ...base
  }
}

/** `hoyISO()` corrido n días (negativo = hacia atrás). */
function enDias(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Un acuerdo mensual para darle estado al espacio (sin cobros cargados). */
function acuerdo(espacioId: string, inicio: string, fin: string): AcuerdoConRelacion {
  return {
    id: `ac-${espacioId}`,
    espacio_id: espacioId,
    proveedor_id: 'p1',
    fecha_inicio: inicio,
    fecha_fin: fin,
    monto_usd: 100,
    frecuencia: 'Mensual',
    dias_corte: null,
    tipo_pago: 'Efectivo',
    contrato: null,
    created_at: `${enDias(0)}T08:00:00`,
    activo: true,
    espacio: null,
    proveedor: { id: 'p1', nombre: 'Proveedor X', color: '#0b2545' }
  }
}

let container: HTMLDivElement | undefined
let root: Root | undefined

async function montar(
  espacios: Espacio[] = [],
  acuerdos: AcuerdoConRelacion[] = [],
  // `any` a propósito: el test sólo mira x/y/ancho/alto del guardado.
  onGuardar: (entrada: any) => Promise<void> = async () => undefined,
  planos: PlanoSucursal[] = PLANOS
) {
  const div = document.createElement('div')
  document.body.appendChild(div)
  const raiz = createRoot(div)
  container = div
  root = raiz
  await act(async () => {
    raiz.render(
      <PlanoAcuerdos
        sucursales={[SUCURSAL]}
        sucursalId="s1"
        onSucursal={vi.fn()}
        planos={planos}
        espacios={espacios}
        tipos={TIPOS}
        acuerdos={acuerdos}
        cobros={[] as CobroConAcuerdo[]}
        puedeGestionar
        onRecargar={vi.fn()}
        onRecargarEspacios={mocks.recargarEspacios}
        onExtraer={mocks.onExtraer}
        tipoDe={() => 'Cabezal'}
        onBorrarEspacio={vi.fn()}
        onGuardarEspacio={onGuardar}
      />
    )
  })
  return div
}

/** Deja correr las promesas del PDF y el temporizador del primer dibujo. */
async function asentar(ms = 20) {
  await act(async () => {
    await new Promise((resolver) => setTimeout(resolver, ms))
  })
}

async function desmontar() {
  await act(async () => {
    root?.unmount()
  })
  container?.remove()
  // El hueco de la cabecera que crea el test del arrastre.
  document.getElementById('acciones-vista')?.remove()
  root = undefined
  container = undefined
}

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', Medidor)
  // El marco mide: jsdom devuelve 0 para todo y sin tamaño no hay dibujo.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1200)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(847)
})

afterAll(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

beforeEach(() => {
  mocks.dibujar.mockClear()
  mocks.cargarPlanoPdf.mockClear()
  mocks.dibujos.length = 0
  mocks.onExtraer.mockClear()
  mocks.quitarDelPlano.mockClear()
  mocks.recargarEspacios.mockClear()
})

afterEach(async () => {
  await desmontar()
})

describe('PlanoAcuerdos · el plano en PDF', () => {
  it('el PDF abre y el lienzo aparece en el DOM: NO se queda cargando', async () => {
    await montar()
    await asentar()

    // El ciclo roto: sin lienzo no había dónde dibujar y el spinner se
    // quedaba eterno. Acá el lienzo está…
    const lienzo = container?.querySelector('canvas')
    expect(lienzo).toBeTruthy()
    // …y el primer dibujo salió solo, sobre EL lienzo del DOM, con el
    // marco medido y la vista completa (con su margen de sobredibujo).
    expect(mocks.dibujos).toHaveLength(1)
    expect(mocks.dibujos[0].lienzo).toBe(lienzo)
    expect(mocks.dibujos[0].d).toMatchObject({ marcoAncho: 1200, zoom: 1, ancho: 1800, alto: 1270.5 })
  })

  it('cuando el PDF falla, dice el error en vez de quedarse en el spinner', async () => {
    mocks.cargarPlanoPdf.mockRejectedValueOnce(
      new Error('No se pudo abrir el plano en PDF: probá con subirlo de nuevo.')
    )
    await montar()
    await asentar()

    expect(container?.querySelector('canvas')).toBeNull()
    expect(container?.textContent).toContain('No se pudo abrir el plano en PDF')
  })

  it('«Extraer espacios» existe sólo con plano en PDF y abre la pantalla hija', async () => {
    // El hueco de la cabecera, para que el botón se portalice.
    const hueco = document.createElement('div')
    hueco.id = 'acciones-vista'
    document.body.appendChild(hueco)

    await montar()
    await asentar()

    const boton = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Extraer espacios'))
    expect(boton).toBeTruthy()
    await act(async () => {
      boton!.click()
    })
    expect(mocks.onExtraer).toHaveBeenCalledTimes(1)

    // Con un plano que es una IMAGEN no hay trazos que leer: no aparece.
    await desmontar()
    await montar([], [], undefined, [{ sucursal_id: 's1', imagen: 'planos/s1/123.png' }])
    await asentar()

    const sinBoton = [...document.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Extraer espacios')
    )
    expect(sinBoton).toBeUndefined()
  })

  it('los puntos se miden en % DEL PLANO: el de la importación al tamaño por defecto y el tuyo al que le pediste', async () => {
    await montar([
      // El que trae la importación (sin tamaño) → el por defecto (2 %)…
      espacio({ id: 'e1', codigo: 'LV1', x: 20, y: 30, ancho: 0, alto: 0 }),
      // …y uno al que le cambiaron el tamaño en el formulario.
      espacio({ id: 'e2', codigo: 'LV2', x: 60, y: 70, ancho: 1.2, alto: 1.2 })
    ])
    await asentar()

    const puntoDe = (codigo: string) =>
      [...(container?.querySelectorAll('button') ?? [])].find((b) =>
        b.getAttribute('aria-label')?.startsWith(codigo)
      )

    // Antes: 22 px FIJOS (en un plano denso, un plato que tapaba lo que
    // había debajo). Ahora: proporcional al plano, como el cuadro.
    const porDefecto = puntoDe('LV1')
    expect(porDefecto).toBeTruthy()
    expect(porDefecto!.style.width).toBe('2%')

    const chico = puntoDe('LV2')
    expect(chico).toBeTruthy()
    expect(chico!.style.width).toBe('1.2%')
  })

  it('los tags de la leyenda dicen el TOTAL de cada color', async () => {
    await montar(
      [
        // Sin acuerdo → disponible.
        espacio({ id: 'e1', codigo: 'LV1' }),
        // Acuerdo que arranca hoy: ninguna cuota venció → ocupado, al día.
        espacio({ id: 'e2', codigo: 'LV2' }),
        // Acuerdo viejo con cuotas sin cobrar → con cobros pendientes.
        espacio({ id: 'e3', codigo: 'LV3' })
      ],
      [acuerdo('e2', enDias(0), enDias(30)), acuerdo('e3', enDias(-60), enDias(30))]
    )
    await asentar()

    const tag = (nombre: string) =>
      [...(container?.querySelectorAll('[title]') ?? [])].find((e) =>
        e.getAttribute('title')?.startsWith(`${nombre}:`)
      )

    expect(tag('Disponible')?.getAttribute('title')).toBe('Disponible: 1')
    expect(tag('Ocupado, al día')?.getAttribute('title')).toBe('Ocupado, al día: 1')
    expect(tag('Ocupado con cobros pendientes')?.getAttribute('title')).toBe(
      'Ocupado con cobros pendientes: 1'
    )
  })

  it('la lista de espacios es una TABLA: cada dato en SU columna, sin « · »', async () => {
    await montar([
      espacio({ id: 'e1', codigo: 'LV1', detalle: 'Cabezal LV1', categoria: 'SILVER', clase: 'FÍSICO' }),
      espacio({ id: 'e2', codigo: 'LV2', detalle: 'Cabezal LV2' })
    ])
    await asentar()

    // Las ocho columnas, ordenables, con su flecha (▲ la ordenada, ↕ las demás).
    const encabezados = [...(container?.querySelectorAll('thead button') ?? [])].map((b) =>
      b.textContent?.replace(/[▲▼↕]/g, '').trim()
    )
    expect(encabezados).toEqual([
      'Código',
      'Tipo',
      'Detalle',
      'Categoría',
      'Clase',
      'Estado',
      'Proveedor',
      'Ubicación'
    ])

    // Cada dato en SU celda: el detalle va solo (antes: «Tipo · Detalle»
    // pegados en una celda) y ninguna celda trae dos datos con « · ».
    const filas = [...(container?.querySelectorAll('tbody tr') ?? [])]
    expect(filas).toHaveLength(2)
    const celdas = [...filas[0].querySelectorAll('td')].map((td) => td.textContent?.trim())
    expect(celdas[2]).toBe('Cabezal LV1')
    expect(celdas[4]).toBe('FÍSICO')
    expect(celdas.join(' ')).not.toContain('·')
  })

  it('un arrastre angosto a máximo zoom NO se infla: el piso es de PANTALLA, no del plano', async () => {
    // El hueco de la cabecera, para que el botón «Espacio» se portalice.
    const hueco = document.createElement('div')
    hueco.id = 'acciones-vista'
    document.body.appendChild(hueco)
    // jsdom no mide: el marco mide como si estuviera a 6× (6000 px).
    const medida = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      width: 6000,
      height: 4200,
      left: 0,
      top: 0,
      right: 6000,
      bottom: 4200,
      x: 0,
      y: 0,
      toJSON: () => ({})
    } as DOMRect)

    try {
      // El `void` es para que el parámetro se use (lint) y quede tipeado:
      // de ahí salen las coordenadas que se mandan a guardar.
      const guardar = vi.fn(async (entrada: Record<string, unknown>) => {
        void entrada
      })
      await montar([], [], guardar)
      await asentar()

      // «Espacio» (en la barra) → el modal…
      const botonEspacio = [...document.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Espacio')
      )
      expect(botonEspacio).toBeTruthy()
      await act(async () => {
        botonEspacio!.click()
      })

      // …«Elegir en el plano» → modo dibujo…
      const elegir = [...document.querySelectorAll('button')].find((b) =>
        b.textContent?.includes('Elegir en el plano')
      )
      expect(elegir).toBeTruthy()
      await act(async () => {
        elegir!.click()
      })

      // …y el arrastre: 33 px sobre 6000 (0,55 %) de ancho y 2000 px
      // sobre 4200 (47,62 %) de alto. Con el piso VIEJO —1 % del plano—
      // el ancho se hubiera inflado al doble de lo dibujado.
      const plano = container!.querySelector('[style*="scale"]') as HTMLElement
      expect(plano).toBeTruthy()
      await act(async () => {
        plano.dispatchEvent(new MouseEvent('pointerdown', { clientX: 1000, clientY: 500, bubbles: true }))
      })
      await act(async () => {
        plano.dispatchEvent(new MouseEvent('pointerup', { clientX: 1033, clientY: 2500, bubbles: true }))
      })

      // El modal vuelve con el tamaño calculado: lo mandamos a guardar.
      const formulario = document.getElementById('form-espacio') as HTMLFormElement | null
      expect(formulario).toBeTruthy()
      await act(async () => {
        formulario!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
      })

      expect(guardar).toHaveBeenCalledTimes(1)
      const entrada = guardar.mock.calls[0][0] as {
        ancho: number
        alto: number
        x: number
        y: number
        forma: string
      }
      // EL ANCHO ES EL DEL ARRASTRE (0,55 %), no un piso del 1 %…
      expect(entrada.ancho).toBeCloseTo(0.55, 2)
      expect(entrada.alto).toBeCloseTo(47.62, 2)
      // …con el centro del arrastre, y el gesto convierte el punto en cuadro.
      expect(entrada.x).toBeCloseTo(16.95, 2)
      expect(entrada.y).toBeCloseTo(35.71, 2)
      expect(entrada.forma).toBe('rectangulo')
    } finally {
      medida.mockRestore()
    }
  })
})

describe('PlanoAcuerdos · la selección múltiple (Ctrl + clic)', () => {
  /** Dos espacios CON posición (sin x/y no se pintan en el plano). */
  const dos = () => [espacio({ id: 'e1', codigo: 'A1' }), espacio({ id: 'e2', codigo: 'A2' })]

  async function clicEnPlano(codigo: string, ctrl: boolean) {
    const boton = container!.querySelector(`button[aria-label^="${codigo}"]`) as HTMLButtonElement | null
    expect(boton).toBeTruthy()
    await act(async () => {
      boton!.dispatchEvent(new MouseEvent('click', { ctrlKey: ctrl, bubbles: true }))
    })
    return boton!
  }

  it('Ctrl + clic suma a la selección, con su anillo azul, y NO abre el formulario', async () => {
    await montar(dos())
    await asentar()

    await clicEnPlano('A1', true)
    expect(document.body.textContent).toContain('1 espacio seleccionado')
    // El clic con Ctrl es de SELECCIÓN: el formulario no se abre.
    expect(document.getElementById('form-espacio')).toBeNull()

    await clicEnPlano('A2', true)
    expect(document.body.textContent).toContain('2 espacios seleccionados')

    // Los elegidos llevan el anillo AZUL (el resaltado va con el neón de
    // SU estado: son las dos cosas distintas y pueden estar a la vez).
    const a1 = container!.querySelector('button[aria-label^="A1"]') as HTMLElement
    expect(a1.style.boxShadow).toContain('#1d4ed8')

    // Ctrl + clic otra vez sobre el mismo lo SACA de la selección.
    await clicEnPlano('A1', true)
    expect(document.body.textContent).toContain('1 espacio seleccionado')
  })

  it('el clic sin Ctrl sigue abriendo el formulario del espacio', async () => {
    await montar(dos())
    await asentar()

    await clicEnPlano('A1', false)
    expect(document.getElementById('form-espacio')).toBeTruthy()
  })

  it('«Quitar del plano» les quita la POSICIÓN a los elegidos (no los borra)', async () => {
    await montar(dos())
    await asentar()
    await clicEnPlano('A1', true)
    await clicEnPlano('A2', true)

    const barra = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Quitar del plano'))
    expect(barra).toBeTruthy()
    await act(async () => {
      barra!.click()
    })

    // UNA sola confirmación, que dice lo que importa…
    const dialogo = [...document.querySelectorAll('div')].find((d) => d.className.includes('z-[130]'))
    expect(dialogo).toBeTruthy()
    expect(dialogo!.textContent).toContain('2 espacios seleccionados')
    expect(dialogo!.textContent).toContain('Siguen en la lista, sin ubicar')
    const confirmar = [...dialogo!.querySelectorAll('button')].find((b) => b.textContent?.includes('Quitar del plano'))
    expect(confirmar).toBeTruthy()
    await act(async () => {
      confirmar!.click()
    })

    // …y recién ahí se escribe: con los DOS ids, sin borrar nada.
    expect(mocks.quitarDelPlano).toHaveBeenCalledTimes(1)
    expect(mocks.quitarDelPlano).toHaveBeenCalledWith(['e1', 'e2'])
    expect(mocks.recargarEspacios).toHaveBeenCalledTimes(1)
    // La selección se limpia: la barra desaparece.
    expect(document.body.textContent).not.toContain('espacios seleccionados')
  })
})
