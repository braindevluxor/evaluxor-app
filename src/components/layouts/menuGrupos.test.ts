import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const consola = fuente('./ConsoleLayout.tsx')

/**
 * LOS GRUPOS DESPLEGABLES DEL MENÚ
 *
 * Las secciones con varias vistas son un grupo con su fila padre, y sólo
 * UNO puede estar desplegado a la vez (acordeón) — con un mapa de flags
 * cada grupo se abría y cerraba solo y el menú podía quedar con tres
 * secciones abiertas.
 */
describe('menú · los grupos desplegables', () => {
  it('sólo UNA sección abierta a la vez, y la ruta manda al cambiar de página', () => {
    // El estado guarda el NOMBRE de la abierta a mano, no un flag por
    // sección. Tres valores: `null` (nadie eligió → manda la ruta),
    // `'ninguno'` (se cerró toda) y el nombre de la abierta.
    expect(consola).toContain("useState<string | null | 'ninguno'>(null)")
    // Cerrar la que está abierta deja TODO cerrado; abrir una cierra las
    // demás (es el nombre, no un flag, el que se guarda).
    expect(consola).toContain("setSubmenuAbierto(abierto ? 'ninguno' : s.seccion)")
    // Al cambiar de página vuelve a mandar la ruta: sin esto, entrar a
    // una sección que se había colapsado la dejaría cerrada con la
    // página adentro (llegando por un enlace o por el redirect).
    expect(consola).toMatch(/useEffect\(\(\) => \{\s*setSubmenuAbierto\(null\)\s*\}, \[pathname\]\)/)
  })

  it('las siete secciones con varias vistas son GRUPO', () => {
    // Resultados, Gran Cosecha, Métricas Dev, Acuerdos comerciales,
    // Legales, Gestión y Compensación. Sin `submenu`, la sección se pinta
    // siempre desplegada y el acordeón no podría cerrarla.
    const grupos = [
      'Resultados',
      'Gran Cosecha',
      'Métricas Dev',
      'Acuerdos comerciales',
      'Legales',
      'Gestión',
      'Compensación'
    ]
    for (const label of grupos) {
      expect(consola, label).toContain(`submenu: { label: '${label}'`)
    }
    // OJO con el ORDEN: `submenu` va DESPUÉS de `items` —
    // `bonos-integracion.test.ts` y `tabuladorPaquetes-integracion.test.ts`
    // leen el bloque con `/seccion: '…',\s*items: \[/` y un `submenu` en
    // medio lo rompería.
    expect(consola).toMatch(/\{ seccion: 'Legales', items: \[[\s\S]{0,600}?\], submenu:/)
    // Y Legales tiene icono PROPIO de grupo (Gavel), distinto del de sus
    // hijos — con el mismo, el padre y el hijo parecerían el mismo botón.
    expect(consola).toContain('<Gavel className="h-5 w-5" />')
  })

  it('los despliegues son ANIMADOS: el alto crece, no aparece de golpe', () => {
    // `hidden` es `display:none` y NO se puede transicionar: el grupo
    // aparecía y desaparecía de un salto. Ahora va por grid-rows
    // (0fr → 1fr), el mismo truco que el panel de filtros del dashboard.
    expect(consola).not.toContain('hidden={submenu')
    expect(consola).toContain("'grid transition-[grid-template-rows] duration-200 ease-out'")
    expect(consola).toContain("abierto ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'")
    // Y con un fundido de opacidad encima.
    expect(consola).toContain("abierto ? 'visible opacity-100' : 'invisible opacity-0'")
    // La lista sigue MONTADA siempre: es lo que pide el `aria-controls`
    // de la fila padre. Sin el `invisible`, con el alto a 0 los enlaces
    // serían enfocables con Tab y entrarías a un grupo cerrado.
    expect(consola).toContain('id={submenu ? `submenu-${s.seccion}` : undefined}')
    expect(consola).toContain('min-h-0 overflow-hidden space-y-1 transition-[visibility,opacity]')
  })
})
