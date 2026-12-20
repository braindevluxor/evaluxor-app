// @vitest-environment jsdom
/**
 * EL DETALLE DEL PROVEEDOR EN VIVO: las tarjetas «Por cobrar» y «En mora»
 * tienen que ABRIR el modal de pendientes.
 *
 * Los tests de `acuerdos-integracion.test.ts` sólo leen el fuente: éste
 * monta el componente de verdad (jsdom + createRoot), aprieta cada tarjeta
 * y mira lo que aparece en pantalla — el título, las tres cifras, el filtro
 * que trae cada una y el botón «Cobrar». Si un día alguien se guarda las
 * tarjetas en un `<div>` otra vez, falla acá y no en producción.
 *
 * El cronograma se arma con días de corte relativos a HOY, así la prueba
 * no se rompe con el paso del tiempo: los cortes de los tres meses
 * anteriores siempre están atrasados y el del mes que viene siempre es
 * futuro.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { DetalleProveedor } from './DetalleProveedor'
import { hoyISO } from '../../lib/acuerdos'
import { descargarRelacionPendientes } from '../../lib/pdf/acuerdos'
import type {
  AcuerdoConRelacion,
  CobroConAcuerdo,
  Proveedor,
  SucursalAcuerdo
} from '../../lib/data/acuerdos'

/**
 * El módulo de los PDF se mockea COMPLETO: el real hace `pdf.save()`, que
 * sin navegador escribe el archivo en el disco de trabajo — de hecho le
 * coló un `relacion-pendientes-*.pdf` a la raíz del repo una vez. Acá sólo
 * se mira qué se le pasó.
 */
vi.mock('../../lib/pdf/acuerdos', () => ({
  descargarRelacionPendientes: vi.fn()
}))

const NOMBRE = '100% HECHO EN VENEZUELA'

/** `2026-11-30` → `2026-11-30` (horario local, igual que en la app). */
const iso = (f: Date) =>
  `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`

/** Un acuerdo que arranca hace tres meses y termina al final del mes que viene. */
function acuerdoDePrueba(): AcuerdoConRelacion {
  const hoy = hoyISO()
  const [anio, mes] = hoy.split('-').map(Number)
  return {
    id: 'ac-1',
    espacio_id: 'esp-1',
    proveedor_id: 'prov-1',
    // `Date(y, m, 0)` = último día del mes `m` (0-based), así que `mes - 4`
    // cae tres meses antes que el mes en curso y `mes + 1` en el siguiente.
    fecha_inicio: iso(new Date(anio, mes - 4, 1)),
    fecha_fin: iso(new Date(anio, mes + 1, 0)),
    monto_usd: 250,
    frecuencia: 'Mensual',
    dias_corte: [15],
    tipo_pago: 'Nota de crédito',
    contrato: 'contratos/ac-1.pdf',
    created_at: `${hoy}T10:00:00`,
    activo: true,
    espacio: { id: 'esp-1', codigo: 'CM-010', detalle: 'Esquina', sucursal_id: 'suc-1', tipo_id: 'tipo-1' },
    proveedor: { id: 'prov-1', nombre: NOMBRE, color: '#2e6ab0' }
  }
}

const proveedor: Proveedor = {
  id: 'prov-1',
  nombre: NOMBRE,
  rif: 'J-30123456-7',
  contacto: 'María González',
  telefono: '0414-1234567',
  correo: 'ventas@hechoenvenezuela.com',
  color: '#2e6ab0',
  activo: true,
  externo_id: '3747',
  termino_pago: 'Páguese a los 45 días',
  n_contactos: 1,
  ultima_orden: '2026-12-11'
}

const sucursales: SucursalAcuerdo[] = [{ id: 'suc-1', nombre: 'Las Mercedes', shop_id: '1' }]
const cobros: CobroConAcuerdo[] = []

let container: HTMLDivElement | undefined
let root: Root | undefined

async function montar(puedeCobrar = true, onCobrar = vi.fn()) {
  const div = document.createElement('div')
  document.body.appendChild(div)
  const raiz = createRoot(div)
  container = div
  root = raiz
  const onDescargarContrato = vi.fn()
  await act(async () => {
    raiz.render(
      <MemoryRouter>
        <DetalleProveedor
          proveedor={proveedor}
          acuerdos={[acuerdoDePrueba()]}
          cobros={cobros}
          sucursales={sucursales}
          tipoDe={() => 'Góndola'}
          puedeCobrar={puedeCobrar}
          onCobrar={onCobrar}
          onVerArchivo={vi.fn()}
          onDescargarContrato={onDescargarContrato}
        />
      </MemoryRouter>
    )
  })
  return { onCobrar, onDescargarContrato }
}

async function desmontar() {
  await act(async () => {
    root?.unmount()
  })
  container?.remove()
  root = undefined
  container = undefined
}

/** La tarjeta por su `title` (el texto trae cifras que cambian). */
const tarjeta = (titulo: string) => {
  const boton = [...(container?.querySelectorAll('button') ?? [])].find((b) => b.title === titulo)
  expect(boton, `no está la tarjeta: ${titulo}`).toBeTruthy()
  return boton as HTMLButtonElement
}

const cuerpo = () => document.body.textContent ?? ''

const apretar = async (elemento: Element) => {
  await act(async () => {
    elemento.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(async () => {
  // Si el test falló antes de `desmontar`, la raíz queda viva: se desmonta
  // acá para que React saque SUS portales. Limpiar `body` a mano en vez de
  // esto rompe el libro de nodos de React y el siguiente test tira
  // «The node to be removed is not a child of this node».
  if (root) await act(async () => root?.unmount())
  container?.remove()
  root = undefined
  container = undefined
})

describe('detalle del proveedor · las tarjetas abren el modal de pendientes', () => {
  it('«Por cobrar» abre lo exigible, con sus tres cifras y el pie', async () => {
    await montar()
    expect(cuerpo()).not.toContain('Pendientes por cobrar ·')

    await apretar(tarjeta('Ver el detalle de lo exigible: atrasado y lo que vence hoy'))

    expect(cuerpo()).toContain(`Pendientes por cobrar · ${NOMBRE}`)
    // Las tres cifras del modal (van con `uppercase` en CSS, pero el texto
    // que se lee —y el que se testea— es el del marcado).
    expect(cuerpo()).toContain('Atrasado')
    expect(cuerpo()).toContain('Vence hoy')
    expect(cuerpo()).toContain('Exigible hoy')
    // La cuota atrasada, con su espacio y su acuerdo.
    expect(cuerpo()).toContain('CM-010')
    expect(cuerpo()).toContain('Nota de crédito')
    // Y el pie que dice qué queda afuera a propósito (hay cortes futuros).
    expect(cuerpo()).toContain('Entra sólo lo exigible de acuerdos vivos')
    expect(cuerpo()).toMatch(/cuotas? futuras?/)
    // Nace en «Todas las exigibles»: el chip viene presionado.
    const chips = [...document.body.querySelectorAll('button')].filter((b) =>
      ['Todas las exigibles', 'Sólo atrasadas'].some((t) => b.textContent?.startsWith(t))
    )
    expect(chips).toHaveLength(2)
    expect(chips[0].getAttribute('aria-pressed')).toBe('true')
    await desmontar()
  })

  it('«En mora» abre el mismo modal pero ya filtrado en lo atrasado', async () => {
    await montar()
    await apretar(tarjeta('Ver las cuotas atrasadas, con sus días de atraso'))

    expect(cuerpo()).toContain(`Pendientes por cobrar · ${NOMBRE}`)
    const filtro = [...document.body.querySelectorAll('button')].find((b) =>
      b.textContent?.startsWith('Sólo atrasadas')
    ) as HTMLButtonElement
    expect(filtro).toBeTruthy()
    expect(filtro.getAttribute('aria-pressed')).toBe('true')
    // Con el filtro puesto sólo se ven atrasadas: los tres meses anteriores
    // (el del mes en curso sólo si su corte ya pasó). El número sale del
    // chip para no depender del día en que corra la prueba.
    const atrasadas = Number(filtro.textContent?.match(/\((\d+)\)/)?.[1] ?? 0)
    expect(atrasadas).toBeGreaterThanOrEqual(3)
    // El de «todas» no está presionado.
    const todas = [...document.body.querySelectorAll('button')].find((b) =>
      b.textContent === 'Todas las exigibles'
    ) as HTMLButtonElement
    expect(todas.getAttribute('aria-pressed')).toBe('false')
    await desmontar()
  })

  it('Escape cierra el modal y la tarjeta se puede volver a apretar', async () => {
    await montar()
    await apretar(tarjeta('Ver el detalle de lo exigible: atrasado y lo que vence hoy'))
    expect(cuerpo()).toContain('Pendientes por cobrar ·')

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(cuerpo()).not.toContain('Pendientes por cobrar ·')

    // Sigue funcionando después de cerrar (el estado se resetea).
    await apretar(tarjeta('Ver el detalle de lo exigible: atrasado y lo que vence hoy'))
    expect(cuerpo()).toContain('Pendientes por cobrar ·')
    await desmontar()
  })

  it('el botón «Cobrar» entrega ESA cuota y cierra el modal', async () => {
    const { onCobrar } = await montar()
    await apretar(tarjeta('Ver el detalle de lo exigible: atrasado y lo que vence hoy'))

    const cobrar = [...document.body.querySelectorAll('button')].find(
      (b) => b.textContent === 'Cobrar'
    ) as HTMLButtonElement
    expect(cobrar).toBeTruthy()
    const esperado = cobrar.getAttribute('aria-label')?.replace('Cobrar la cuota del ', '')
    await apretar(cobrar)

    expect(onCobrar).toHaveBeenCalledTimes(1)
    expect(onCobrar.mock.calls[0][0].id).toBe('ac-1')
    expect(onCobrar.mock.calls[0][1]).toBe(esperado)
    // Se cierra para abrir el del padre: no se apilan dos modales.
    expect(cuerpo()).not.toContain('Pendientes por cobrar ·')
    await desmontar()
  })

  it('sin permiso de cobrar no aparece el botón, pero la lista sí', async () => {
    await montar(false)
    await apretar(tarjeta('Ver el detalle de lo exigible: atrasado y lo que vence hoy'))

    expect(cuerpo()).toContain('Pendientes por cobrar ·')
    expect([...document.body.querySelectorAll('button')].some((b) => b.textContent === 'Cobrar')).toBe(false)
    await desmontar()
  })

  it('la relación se puede descargar desde el modal, con lo que se está mirando', async () => {
    const spy = vi.mocked(descargarRelacionPendientes)
    spy.mockClear()
    await montar()
    await apretar(tarjeta('Ver el detalle de lo exigible: atrasado y lo que vence hoy'))

    const descargar = [...document.body.querySelectorAll('button')].find((b) =>
      b.textContent?.includes('Descargar relación')
    ) as HTMLButtonElement
    expect(descargar).toBeTruthy()
    await apretar(descargar)

    // Baja lo que se está mirando (todas las exigibles) con sus totales.
    expect(spy).toHaveBeenCalledTimes(1)
    const datos = spy.mock.calls[0][0]
    expect(datos.alcance).toBe('todas')
    expect(datos.totales.exigibleCuotas).toBe(datos.filas.length)
    expect(datos.totales.exigibleCuotas).toBeGreaterThanOrEqual(3)
    expect(datos.proveedor.nombre).toBe(NOMBRE)
    // El modal sigue abierto (el PDF se baja por aparte, no navega).
    expect(cuerpo()).toContain('Pendientes por cobrar ·')
    await desmontar()
  })

  it('cada acuerdo ofrece bajar SU contrato generado', async () => {
    const { onDescargarContrato } = await montar()
    const contratos = [...(container?.querySelectorAll('button') ?? [])].filter(
      (b) => b.title === 'Descargar contrato (PDF)'
    )
    expect(contratos).toHaveLength(1)
    await apretar(contratos[0])
    expect(onDescargarContrato).toHaveBeenCalledTimes(1)
    expect(onDescargarContrato.mock.calls[0][0].id).toBe('ac-1')
    await desmontar()
  })
})
