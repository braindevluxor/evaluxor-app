// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { alternarTema, aplicarTema, CLASE_TEMA, temaActual, temaInicial } from './tema'

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

/** jsDOM trae `startViewTransition` de fábrica: cada test decide si lo tiene. */
function sinTransicion(): void {
  Reflect.deleteProperty(document, 'startViewTransition')
}

/** Instala una transición que SÍ invoca el callback (como hace el navegador). */
function conTransicion(): ReturnType<typeof vi.fn> {
  const llamado = vi.fn((aplicar: () => void) => {
    aplicar()
    return {}
  })
  ;(document as unknown as { startViewTransition?: unknown }).startViewTransition = llamado
  return llamado
}

beforeEach(() => {
  document.documentElement.classList.remove(CLASE_TEMA)
  document.documentElement.removeAttribute('style')
  localStorage.clear()
  sinTransicion()
  vi.restoreAllMocks()
})

afterEach(() => {
  sinTransicion()
  Reflect.deleteProperty(window, 'matchMedia')
})

describe('tema · estado', () => {
  it('aplicar pone la clase en <html> y temaActual la lee de ahí', () => {
    aplicarTema('oscuro')
    expect(document.documentElement.classList.contains(CLASE_TEMA)).toBe(true)
    expect(temaActual()).toBe('oscuro')

    aplicarTema('claro')
    expect(document.documentElement.classList.contains(CLASE_TEMA)).toBe(false)
    expect(temaActual()).toBe('claro')
  })

  it('la elección se guarda y vuelve al recargar; sin elección, la del sistema', () => {
    alternarTema() // claro → oscuro (por defecto la página arranca en claro)
    expect(localStorage.getItem('evaluxor:tema')).toBe('oscuro')

    document.documentElement.classList.remove(CLASE_TEMA)
    expect(temaInicial()).toBe('oscuro')

    localStorage.setItem('evaluxor:tema', 'claro')
    expect(temaInicial()).toBe('claro')
  })
})

describe('tema · el revelado radial', () => {
  it('sin startViewTransition (o con menos movimiento) el cambio es inmediato', () => {
    const resultado = alternarTema({ x: 10, y: 20 })
    expect(resultado).toBe('oscuro')
    expect(temaActual()).toBe('oscuro')
    // Nunca se tocan las variables del círculo si no hay transición.
    expect(document.documentElement.style.getPropertyValue('--tema-x')).toBe('')
  })

  it('con startViewTransition, el círculo nace en el botón y cubre la pantalla', () => {
    Object.defineProperty(window, 'innerWidth', { value: 1200, configurable: true })
    Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true })
    const llamado = conTransicion()

    const x = 300
    const y = 700
    const resultado = alternarTema({ x, y })

    expect(llamado).toHaveBeenCalledTimes(1)
    expect(document.documentElement.style.getPropertyValue('--tema-x')).toBe(`${x}px`)
    expect(document.documentElement.style.getPropertyValue('--tema-y')).toBe(`${y}px`)
    // La variable guarda la medida con unidad: por eso se lee con parseFloat.
    // Es la hipotenusa hasta la esquina más lejana, hipot(900, 700) ≈ 1141.
    const radio = parseFloat(document.documentElement.style.getPropertyValue('--tema-r'))
    expect(radio).toBeGreaterThanOrEqual(1141)
    // El callback ya corrió dentro de la transición.
    expect(resultado).toBe('oscuro')
    expect(temaActual()).toBe('oscuro')
    expect(localStorage.getItem('evaluxor:tema')).toBe('oscuro')
  })

  it('con prefers-reduced-motion se salta el efecto aunque el navegador lo soporte', () => {
    const llamado = conTransicion()
    // jsdom no trae matchMedia: se define para que el consultor del tema
    // responda que hay menos movimiento.
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: (consulta: string) => ({ matches: consulta.includes('reduced-motion'), media: consulta }) as MediaQueryList
    })

    const resultado = alternarTema({ x: 5, y: 5 })

    expect(llamado).not.toHaveBeenCalled()
    expect(resultado).toBe('oscuro')
    expect(temaActual()).toBe('oscuro')
  })
})

describe('tema · dónde vive el efecto', () => {
  it('la paleta vive en index.css y el interruptor en el menú de la cuenta', () => {
    const css = fuente('../index.css')
    expect(css).toContain('.dark {')
    // El revelado: recorte de la capa nueva desde el punto del botón.
    expect(css).toContain('::view-transition-new(root)')
    expect(css).toContain('var(--tema-x, 50%)')
    // Los pasteles cambian fondo Y tinta juntos: si sólo cambia la tinta,
    // queda texto claro sobre pastel claro (ilegible).
    expect(css).toContain('--pastel-rojo-tinta:')
    expect(css).toContain('.dark .pastel-icono')
    // Y en oscuro pasan a VÍVIDOS (la paleta de referencia del dashboard):
    // bloques saturados con tinta oscura, no tintes apagados. Las series de los
    // gráficos viajan por variable, así que también se endurecen solas.
    expect(css).toContain('--pastel-rojo-fondo: #ef4444')
    expect(css).toContain('--serie-6: #a855f7')
    expect(fuente('../lib/diseno.ts')).toContain('var(--serie-1)')
    // Las superficies escritas a mano (`.sup`) y el tinte de selección de la
    // barra: sin estas dos reglas quedaban tarjeta blanca con texto claro y un
    // ítem activo invisible.
    expect(css).toContain('.dark .sup')
    expect(css).toContain('--color-yellow-50:')
    // La franja de sincronización: fondo oscuro con texto blanco encima.
    expect(css).toContain('.dark .bg-slate-800')
    // Los blancos con alfa (`bg-white/95`, `bg-white/60`) llevan otro nombre
    // de clase: sin regla propia, en la conciliación pública la cabecera se
    // quedaba blanca y las filas rayadas claras con la tinta que la escala ya
    // aclaró (texto lavado). Y el logo de esa cabecera, que es navy.
    expect(css).toContain('.dark .bg-white\\/95')
    expect(css).toContain('.dark .bg-white\\/60')
    expect(css).toContain('.dark .logo-invitado')
    // Las variantes con ALFA de `slate-900` —los velos de los MODALES y
    // del menú móvil, y los círculos `text-white` sobre foto—: en oscuro
    // el token está aclarado por `.dark`, así que sin regla propia TODO
    // fondo oscuro salía CLARO (el desenfoque de «Nuevo caso» se veía
    // blanco sobre la página oscura). Mismo tono que la versión sólida.
    expect(css).toContain('.dark .bg-slate-900\\/50 { background-color: rgb(2 6 23 / 0.5); }')
    for (const alfa of ['40', '60', '70', '90']) {
      expect(css, alfa).toContain(`.dark .bg-slate-900\\/${alfa}`)
    }
    // El color por defecto del documento: si va escrito a mano, en oscuro
    // hereda casi negro todo lo que no pinta su propio texto —las columnas
    // Nº tienda / ID trabajadores / Gerente de Unidades desaparecían.
    expect(css).toMatch(/body \{[^}]*color: var\(--color-slate-900\)/)
    expect(css).not.toMatch(/body \{[^}]*color: #0f172a/)
    // Y el documento entero con fondo propio por tema, con valor fijo: el
    // arranque no puede depender de un `var()` que el minificador reescriba.
    expect(css).toContain('html.dark {')
    expect(css).toContain('background-color: #0b1220')
    // Las dos reglas del documento van SUELTAS, fuera de `.dark`: estando
    // anidadas compilaban a `.dark html`, que nunca coincide —`.dark` se pone
    // EN el `<html>`, no encima— y el fondo del documento se quedaba claro en
    // oscuro. Se veía en /perfil, que es una página sin fondo propio.
    expect(css).not.toMatch(/\.dark \{\s*[^}]*\bhtml \{/)

    const diseno = fuente('../lib/diseno.ts')
    expect(diseno).toContain('var(--pastel-verde-fondo)')
    expect(diseno).not.toContain("fondo: '#C0EDD0'")

    const interruptor = fuente('../components/TemaInterruptor.tsx')
    expect(interruptor).toContain('Modo oscuro')
    expect(interruptor).toContain('role="switch"')
    expect(interruptor).toContain('alternarTema({ x: e.clientX, y: e.clientY })')

    // En los DOS menús: el de la cuenta de la consola y el del modo de
    // evaluación (teléfono). Una pieza, dos lugares.
    expect(fuente('../components/layouts/ConsoleLayout.tsx')).toContain('<TemaInterruptor')
    expect(fuente('../components/layouts/MobileLayout.tsx')).toContain('<TemaInterruptor')
  })

  it('la app arranca con el tema ya aplicado, antes de la primera pintura', () => {
    const principal = fuente('../main.tsx')
    expect(principal).toContain('aplicarTema(temaInicial())')
    expect(principal.indexOf('aplicarTema(temaInicial())')).toBeLessThan(principal.indexOf('createRoot('))
  })

  it('en oscuro ningún campo se enciende blanco y los chips de estado no se quedan claros', () => {
    const css = fuente('../index.css')

    // `focus:bg-white` y `hover:bg-white` llevan OTRO nombre de clase que
    // `bg-white`, así que `.dark .bg-white` no les pega: el campo se
    // encendía BLANCO al empezar a escribir (modal de «Nuevo caso»).
    expect(css).toContain('.dark .focus\\:bg-white:focus')
    expect(css).toContain('.dark .hover\\:bg-white:hover')

    // Los chips de estado de las escalas que no estaban tematizadas se
    // oscurecen por TOKEN y no por regla: sólo así alcanzan las variantes
    // con alfa y con pseudo (`bg-primary-50/70`, `hover:bg-emerald-100`),
    // que tienen otro nombre de clase.
    for (const escala of ['emerald', 'sky', 'rose', 'orange']) {
      expect(css, `falta oscurecer ${escala}-50 en modo oscuro`).toContain(`--color-${escala}-50:`)
    }
    // El primario va con el MISMO tono que ya tenía la regla suelta (que no
    // alcanzaba a las variantes con alfa).
    expect(css).toContain('--color-primary-50: #14223a')

    // Y la tinta de esas escalas se aclara: el fondo ya está oscuro, así
    // que la tinta de la escala clara se quedaría sin contraste.
    expect(css).toContain('.dark .text-emerald-700')
    expect(css).toContain('.dark .text-orange-700')
    expect(css).toContain('.dark .text-sky-700')
    expect(css).toContain('.dark .text-rose-700')
  })
})
