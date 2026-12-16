import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  ETIQUETA_TIPO,
  agruparPorDia,
  fechaDe,
  filtrarActividad,
  horaDe,
  instantesDelRango,
  tituloDelDia,
  type ActividadBitacora,
  type TipoActividad
} from './data/bitacoraHelpdesk'

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const consola = fuente('../components/layouts/ConsoleLayout.tsx')
const app = fuente('../App.tsx')
const datos = fuente('./data/bitacoraHelpdesk.ts')
const pantalla = fuente('../pages/helpdesk/BitacoraHelpdesk.tsx')
const sql = fuente('../../supabase/schema.sql')

/** Las CUATRO tablas de las que sale la bitácora. */
const TABLAS = ['helpdesk_ticket', 'helpdesk_mensaje', 'dev_proyecto', 'dev_hito']

function actividad(serie: Partial<ActividadBitacora>): ActividadBitacora {
  return {
    cuando: '2026-12-16T10:00:00.000Z',
    tipo: 'comentario',
    quien: 'Ana',
    texto: 'Hola',
    codigo: 'HD-1',
    ...serie
  }
}

describe('bitácora · de dónde sale', () => {
  it('lee las CUATRO tablas del módulo, sin SQL nuevo', () => {
    for (const tabla of TABLAS) expect(datos, tabla).toContain(`from('${tabla}')`)
    // Y sólo lo que tiene FECHA PROPIA: un cambio que no deja mensaje del
    // Sistema (un hito marcado como listo, por ejemplo) no tiene
    // `created_at` de cambio y por eso no aparece.
    expect(datos).toContain('.order(\'created_at\', { ascending: false })')
  })

  it('la cerradura es la del módulo: es_equipo_dev() en las cuatro', () => {
    for (const tabla of TABLAS) {
      const i = sql.indexOf(`create policy ${tabla}_select on public.${tabla}`)
      expect(i, tabla).toBeGreaterThan(0)
      expect(sql.slice(i, i + 220), tabla).toContain('es_equipo_dev()')
    }
    // La pantalla no tiene puerta propia: sólo entra el equipo Dev.
    expect(app).toMatch(/path="\/helpdesk\/bitacora"[\s\S]{0,200}roles=\{\[\s*'LIDER',\s*'DEVELOPER'\s*\]/)
  })

  it('es la tercera vista de Métricas Dev, en la ruta, el menú y la barra', () => {
    expect(app).toContain('path="/helpdesk/bitacora"')
    expect(app).toContain("import('./pages/helpdesk/BitacoraHelpdesk')")
    expect(consola).toContain("to: '/helpdesk/bitacora', label: 'Bitácora'")
    expect(consola).toContain("'/helpdesk/bitacora': {")
    expect(pantalla).toContain('export function BitacoraHelpdesk')
    // Filtra por TIPO y por texto, y agrupa por día.
    expect(pantalla).toContain('setTipo(')
    expect(pantalla).toContain('agruparPorDia(filtradas)')
    expect(pantalla).toContain('tituloDelDia(d.fecha, hoy)')
    // Y por FECHA, con el rango mandado al SERVIDOR (no sobre lo cargado):
    // así un rango viejo llega a la historia aunque supere el tope.
    expect(pantalla).toContain('type="date"')
    expect(pantalla).toContain('listarBitacoraHelpdesk({ desde, hasta })')
    expect(datos).toContain('instantesDelRango(rango)')
    expect(datos).toContain(".gte('created_at', gte)")
    expect(datos).toContain(".lt('created_at', lt)")
    // El rango POR DEFECTO es el DÍA EN CURSO: la bitácora abre con lo de
    // hoy, y «Hoy» es la vuelta a ese defecto (porque «Ver todo» lo
    // limpia —sin ese botón, el defecto sería de ida sin vuelta).
    expect(pantalla).toContain('const hoy = fechaDe(new Date().toISOString())')
    expect(pantalla).toContain('useState(hoy)')
    expect(pantalla).toContain('setDesde(hoy)')
    expect(pantalla).toContain('setHasta(hoy)')
    // El vacío distingue «no hay nada EN EL RANGO» (el caso común, con el
    // defecto en hoy) de «no hay nada en absoluto».
    expect(pantalla).toContain('No hay actividad en ese rango.')
    expect(pantalla).toContain('Todavía no hay actividad registrada.')
    // El icono del menú es el de Flaticon en peso SÓLIDO: el que se pidió
    // venía con el prefijo `ss` (square), que NO existe en el CDN —sólo
    // sirve estilos redondos—, así que va en `sr`, el mismo peso. Su hoja
    // (`uicons-solid-rounded`) ya está en `index.html`.
    expect(consola).toContain('fi fi-sr-daily-calendar')
  })
})

describe('bitácora · los cálculos', () => {
  it('las fechas y las horas se leen en la zona de la persona', () => {
    // Se arma desde componentes LOCALES y se vuelve a leer: el resultado
    // es el mismo en cualquier zona (un test con hora fija se caería en
    // otra máquina).
    const local = new Date(2026, 11, 16, 9, 5)
    expect(fechaDe(local.toISOString())).toBe('2026-12-16')
    expect(horaDe(local.toISOString())).toBe('09:05')
    // Una fecha que no es fecha no rompe el agrupador: se salta.
    expect(fechaDe('no es fecha')).toBe('')
    expect(horaDe('no es fecha')).toBe('')
  })

  it('agrupa por día, de más reciente a más viejo, y dentro igual', () => {
    const base = new Date(2026, 11, 16, 12, 0, 0)
    const en = (minutos: number) => new Date(base.getTime() + minutos * 60_000).toISOString()
    const dias = agruparPorDia([
      actividad({ cuando: en(-60), texto: 'la más vieja del día' }),
      actividad({ cuando: en(60), texto: 'la más nueva del día' }),
      actividad({ cuando: en(60 * 24), texto: 'del día siguiente' })
    ])
    expect(dias.map((d) => d.fecha)).toEqual(['2026-12-17', '2026-12-16'])
    expect(dias[1].actividades.map((a) => a.texto)).toEqual([
      'la más nueva del día',
      'la más vieja del día'
    ])
  })

  it('el encabezado del día dice Hoy, Ayer o la fecha larga', () => {
    // 2026-12-16 es miércoles (el «hoy» del test lo pasa la pantalla).
    expect(tituloDelDia('2026-12-16', '2026-12-16')).toBe('Hoy')
    expect(tituloDelDia('2026-12-15', '2026-12-16')).toBe('Ayer')
    expect(tituloDelDia('2026-12-14', '2026-12-16')).toBe('lunes 14 de diciembre')
    // Una fecha basura no inventa un día de la semana.
    expect(tituloDelDia('', '2026-12-16')).toBe('')
    expect(tituloDelDia('2026-13-45', '2026-12-16')).toBe('2026-13-45')
  })

  it('el rango de fechas se convierte a instantes: el «hasta» es INCLUSIVO', () => {
    // Se arma desde componentes LOCALES (la misma técnica de arriba): el
    // resultado es el mismo en cualquier zona horaria.
    const { gte, lt } = instantesDelRango({ desde: '2026-06-01', hasta: '2026-06-30' })
    expect(gte).toBe(new Date(2026, 5, 1).toISOString()) // 1/jun, 00:00 local
    // El «hasta» suma UN DÍA: sin eso, el 30 a las 23:59 quedaría fuera.
    expect(lt).toBe(new Date(2026, 6, 1).toISOString()) // 1/jul, 00:00 local
    // Vacío o inválido: sin límite de ese lado (no se inventa un corte).
    expect(instantesDelRango({ desde: '', hasta: '' })).toEqual({ gte: null, lt: null })
    expect(instantesDelRango({ desde: 'no es fecha', hasta: 'no es fecha' })).toEqual({
      gte: null,
      lt: null
    })
    // Sólo un extremo: el otro queda abierto.
    expect(instantesDelRango({ desde: '2026-06-01', hasta: '' })).toEqual({
      gte: new Date(2026, 5, 1).toISOString(),
      lt: null
    })
  })

  it('el filtro acota por TIPO y barre texto, autor y código', () => {
    const lista: ActividadBitacora[] = [
      actividad({ tipo: 'caso', texto: 'HD-1: no imprime', codigo: 'HD-1' }),
      // Sin código: si heredara el del helper, buscar «hd-1» traería dos.
      actividad({ tipo: 'comentario', texto: 'ya lo miré', quien: 'Luis', codigo: '' }),
      actividad({ tipo: 'sistema', texto: 'Estado → Resuelto', codigo: 'HD-2' })
    ]
    expect(filtrarActividad(lista, { tipo: 'Todos', texto: '' })).toHaveLength(3)
    expect(filtrarActividad(lista, { tipo: 'caso', texto: '' }).map((a) => a.tipo)).toEqual(['caso'])
    expect(filtrarActividad(lista, { tipo: 'Todos', texto: 'resuelto' })).toHaveLength(1)
    // Por código, sin importar mayúsculas.
    expect(filtrarActividad(lista, { tipo: 'Todos', texto: 'hd-1' })).toHaveLength(1)
    // Por autor.
    expect(filtrarActividad(lista, { tipo: 'Todos', texto: 'luis' })).toHaveLength(1)
    expect(filtrarActividad(lista, { tipo: 'hito', texto: '' })).toHaveLength(0)
  })

  it('cada tipo tiene etiqueta y matiz', () => {
    const tipos: TipoActividad[] = ['caso', 'comentario', 'nota', 'sistema', 'proyecto', 'hito']
    for (const t of tipos) expect(ETIQUETA_TIPO[t], t).toBeTruthy()
    for (const t of tipos) expect(pantalla, t).toContain(`${t}:`)
  })
})

/**
 * EL ANCHO DE MÉTRICAS DEV
 *
 * La lista de casos tiene OCHO columnas (~1640px con su contenido). Con el
 * `max-w-7xl` de la consola (1280) y el `max-w-[1500px]` interno, la tabla
 * se cortaba y obligaba a un scroll horizontal mientras sobraba media
 * pantalla a los lados.
 */
describe('métricas dev · el ancho de la consola', () => {
  const helpdesk = fuente('../pages/helpdesk/Helpdesk.tsx')

  it('/helpdesk se lleva TODO el ancho, y la lista de casos no tiene tope propio', () => {
    // La consola abre su `main` para las rutas de Métricas Dev (junto a
    // las de indicadores, que ya lo hacían).
    expect(consola).toContain("pathname.startsWith('/helpdesk')")
    // …sin eso, el `max-w-7xl` centrado dejaba ~300px muertos a cada lado.
    expect(consola).toContain("!anchoTotal && 'mx-auto max-w-7xl'")
    // Y la vista de CASOS no vuelve a acotarse por su cuenta. El tope de
    // 1500px sigue en el DASHBOARD (que es una grilla con su propio
    // diseño de alto fijo) y en el modal del detalle — no acá.
    expect(helpdesk).toMatch(/activeView === 'tickets' && \([\s\S]{0,700}<div className="space-y-5">/)
    expect(helpdesk).not.toContain('max-w-[1500px] w-full mx-auto space-y-5')
  })
})
