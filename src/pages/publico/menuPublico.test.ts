import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * El menú de clientes: una pantalla pública que lee por RPC y no trae ni un
 * control de edición — lo que se ve lo cargó el encargado desde la consola.
 */
function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const pagina = fuente('./MenuPublico.tsx')
const app = fuente('../../App.tsx')
const datos = fuente('../../lib/data/menuSucursal.ts')
const css = fuente('../../index.css')

describe('menú público · la ruta', () => {
  it('está fuera de RequireAuth: es el QR que escanea el cliente', () => {
    // La línea entera, sin envoltorio de sesión: la autorización es la RPC.
    expect(app).toContain('path="/menu/:sucursalId" element={<MenuPublico />}')
  })

  it('lee por la RPC pública y no por la tabla', () => {
    expect(datos).toContain("supabase.rpc('ver_menu_publico'")
    // El uuid de la URL se valida antes de mandarlo a la RPC.
    expect(datos).toContain('export function esUuid')
    expect(pagina).toContain('esUuid(sucursalId)')
  })
})

describe('menú público · la pantalla', () => {
  it('no trae controles de edición: el único input es el BUSCADOR', () => {
    // La carta es de consulta: busca, pero no edita nada. El buscador es
    // un input de texto; ni selects, ni textareas, ni campos numéricos o
    // de fecha (los que usaría quien edita).
    expect(pagina).toContain('placeholder="Buscar en la carta…"')
    expect(pagina).not.toContain('<select')
    expect(pagina).not.toContain('<textarea')
    expect(pagina).not.toContain('type="number"')
    expect(pagina).not.toContain('type="date"')
  })

  it('usa la identidad corporativa de Supermercados Luxor', () => {
    expect(pagina).toContain('/supermercados-luxor.png')
    // Navy, amarillo y rojo de la marca. El navy NO es el de la
    // referencia (#222E5B) sino el de la landing de Cosecha
    // (`luxor-navy`), que pidió el usuario para la carta.
    expect(pagina).toContain('#182348')
    expect(pagina).toContain('#F8C400')
    expect(pagina).toContain('#C8162E')
  })

  it('maneja sus cuatro estados: cargando, no existe, falla y vacío', () => {
    expect(pagina).toContain("'cargando'")
    expect(pagina).toContain("'no-existe'")
    expect(pagina).toContain("'fallo'")
    expect(pagina).toContain('Este menú no existe')
    expect(pagina).toContain('Este menú todavía no tiene productos')
    expect(pagina).toContain('Reintentar')
  })

  it('el precio sale del PVP de siempre (formatearPrecioBase)', () => {
    expect(pagina).toContain('formatearPrecioBase')
  })

  it('la descripción que escribe el encargado se muestra en la carta', () => {
    expect(pagina).toContain('p.descripcion')
    expect(datos).toContain('descripcion: string | null')
  })

  it('las categorías del encargado se pegan como pestañas', () => {
    // Botones que filtran —sin campos— y la pestaña de los que no tienen
    // categoría.
    expect(pagina).toContain('setCategoriaActiva')
    expect(pagina).toContain("const SIN_CATEGORIA = 'Otros'")
    expect(pagina).toContain('<button')
  })

  it('la carta filtra por el turno del momento y lo dice en la cabecera', () => {
    // La RPC manda el turno del momento (hora de Venezuela) y cada
    // producto sus letras…
    expect(datos).toContain('turno: string')
    expect(datos).toContain('turnos: string')
    // …la lista y las pestañas salen de lo disponible en ESTE turno…
    expect(pagina).toContain('disponibles')
    expect(pagina).toContain('p.turnos')
    // …el chip de cabecera lo dice…
    expect(pagina).toContain('{infoTurno.nombre} · {infoTurno.horario}')
    // …y si no queda nada en el horario, un aviso con el horario en vez
    // de una carta que parezca rota.
    expect(pagina).toContain('No hay productos en este horario')
  })

  it('cuenta su apertura para el reporte del editor', () => {
    expect(pagina).toContain('registrarVisita')
    expect(datos).toContain("supabase.rpc('registrar_visita_menu'")
    // Una por hora por navegador: refrescar no infla el contador.
    expect(datos).toContain('localStorage')
  })

  it('la cabecera es mínima: logo y botón para elegir sucursal', () => {
    // El botón abre el selector, que navega a /menu/:id…
    expect(pagina).toContain('Seleccionar sucursal')
    expect(pagina).toContain('sucursalesPublicas')
    expect(datos).toContain("supabase.rpc('ver_sucursales_menu'")
    // Y el panel NO queda recortado: cae por debajo de la cabecera
    // (top-full), así que la cabecera no puede tener overflow-hidden —
    // con él, el selector «no funcionaba» (el panel salía invisible).
    expect(pagina).not.toContain('overflow-hidden bg-[#182348]')
    // El panel se ancla a la FILA del selector (relative), no a la
    // cabecera entera: con la cabecera alta, el top-full de la cabecera
    // dejaba la lista lejos del botón.
    expect(pagina).toContain('relative mb-6 flex flex-wrap items-center justify-between')
    // Y el logo no se estira en móvil: `self-start` (con `sm:self-center`
    // en escritorio) evita el stretch del flex-col.
    expect(pagina).toContain('self-start select-none')
    // …la tapa vieja (antetillo, nombre grande y rombo) se fue…
    expect(pagina).not.toContain('function Rombo')
    // …y el h1 ahora es VISIBLE: la referencia lo muestra en la cabecera.
    expect(pagina).toContain('Carta Digital de Precios')
  })
})

/**
 * La CABECERA de la referencia (estado + identidad + tarjeta de consulta)
 * y la grilla de productos: la identidad que antes sólo vivía en el
 * botón del selector, ahora es la cabecera completa.
 */
describe('menú público · la cabecera y la grilla', () => {
  const pagina = fuente('./MenuPublico.tsx')

  it('la cabecera trae estado, identidad y la tarjeta de consulta', () => {
    // Título VISIBLE (el h1 dejó de ser sr-only) + chip de la tienda.
    expect(pagina).toContain(
      '<h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">'
    )
    expect(pagina).toContain('Menú de consulta')
    // El estado con el punto verde y el turno, en la barra superior.
    expect(pagina).toContain('>Abierto</span>')
    expect(pagina).toContain('{infoTurno.nombre} · {infoTurno.horario}')
    // La línea de acento y la retícula de cruces de fondo.svg — la MISMA
    // de la landing de Cosecha, que el usuario pidió para la carta (va
    // como capa absoluta para que el degradado no la tape).
    expect(pagina).toContain('textura-cruces')
    expect(css).toContain("url('/fondo.svg')")
  })

  it('la carta se abre en tres columnas en escritorio', () => {
    expect(pagina).toContain('grid gap-5 sm:grid-cols-2 lg:grid-cols-3')
    // El placeholder sin foto ahora es la INICIAL del producto.
    expect(pagina).not.toContain('Package')
  })
})

/**
 * El BUSCADOR y el DETALLE: lo que agregó la carta digital de la
 * referencia — buscar en vivo dentro de la pestaña elegida, «Todos» como
 * apertura de la carta, y la ficha completa del producto en modal.
 */
describe('menú público · buscador y detalle', () => {
  const pagina = fuente('./MenuPublico.tsx')

  it('la carta arranca en «Todos» y busca por nombre o descripción', () => {
    expect(pagina).toContain("const categorias = ['Todos', ...base]")
    expect(pagina).toContain('setBusqueda(')
    // El conteo del encabezado cuenta lo FILTRADO, no lo total.
    expect(pagina).toContain('{filtrados.length} {filtrados.length === 1')
  })

  it('el detalle se abre en modal y Escape lo cierra', () => {
    expect(pagina).toContain('setDetalle(')
    expect(pagina).toContain("if (e.key === 'Escape') setDetalle(null)")
    expect(pagina).toContain('aria-modal="true"')
  })
})
