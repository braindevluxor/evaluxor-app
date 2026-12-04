import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  MAX_ADJUNTO_LEGAL,
  diasEntre,
  errorDeArchivo,
  errorDeCaso,
  filtrarCasos,
  formatoTamano,
  hoyIso,
  resumenDeCasos,
  type CasoLegal,
  type CasoLegalDatos
} from './data/legales'
import { VISTAS_MENU, vistaDeRuta } from './data/accesos'

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const app = fuente('../App.tsx')
const consola = fuente('../components/layouts/ConsoleLayout.tsx')
const pagina = fuente('../pages/legales/Legales.tsx')
const datos = fuente('./data/legales.ts')
const sql = fuente('../../supabase/schema.sql')

/** Un caso con lo mínimo, para que cada test pida sólo lo que le importa. */
function caso(serie: Partial<CasoLegal>): CasoLegal {
  return {
    codigo: 'LEG-1',
    trabajadorNacionalidad: 'V',
    trabajadorDni: 12345678,
    trabajadorNombre: 'María Pérez',
    sucursalNombre: 'Norte',
    cargo: 'Coordinadora',
    tipo: 'Demanda laboral',
    estado: 'Abierto',
    fechaInicio: '2026-11-01',
    proximaAudiencia: null,
    abogado: '',
    entidad: '',
    descripcion: '',
    resultado: null,
    creadoEn: '2026-11-01T10:00:00Z',
    actualizadoEn: '2026-11-01T10:00:00Z',
    ...serie
  }
}

function datosDeCaso(serie: Partial<CasoLegalDatos>): CasoLegalDatos {
  return {
    trabajadorNacionalidad: 'V',
    trabajadorDni: 12345678,
    trabajadorNombre: 'María Pérez',
    sucursalNombre: 'Norte',
    cargo: '',
    tipo: 'Demanda laboral',
    estado: 'Abierto',
    fechaInicio: '2026-11-01',
    proximaAudiencia: null,
    abogado: '',
    entidad: '',
    descripcion: '',
    resultado: null,
    ...serie
  }
}

describe('legales · lo que la base no deja, la pantalla lo dice antes', () => {
  it('no deja guardar sin trabajador', () => {
    expect(errorDeCaso(datosDeCaso({ trabajadorNombre: '   ' }))).toBe('Elegí al trabajador del caso.')
    expect(errorDeCaso(datosDeCaso({}))).toBeNull()
  })

  it('una audiencia no puede ser anterior al inicio', () => {
    expect(errorDeCaso(datosDeCaso({ proximaAudiencia: '2026-10-30' }))).toMatch(/anterior/)
    // El mismo día sí: el check de la base es `>=`, no `>`.
    expect(errorDeCaso(datosDeCaso({ proximaAudiencia: '2026-11-01' }))).toBeNull()
  })

  it('cerrar exige contar cómo terminó', () => {
    expect(errorDeCaso(datosDeCaso({ estado: 'Cerrado' }))).toMatch(/cómo terminó/)
    expect(errorDeCaso(datosDeCaso({ estado: 'Cerrado', resultado: 'Acuerdo homologado' }))).toBeNull()
    // Abierto sin resultado no molesta: sólo el cierre lo pide.
    expect(errorDeCaso(datosDeCaso({ estado: 'Abierto', resultado: null }))).toBeNull()
  })
})

describe('legales · los contadores y los filtros', () => {
  const hoy = '2026-12-05'
  const casos = [
    caso({ codigo: 'LEG-1', estado: 'Abierto', proximaAudiencia: '2026-12-01' }),
    caso({ codigo: 'LEG-2', estado: 'Abierto', proximaAudiencia: '2026-12-10' }),
    caso({ codigo: 'LEG-3', estado: 'En trámite', proximaAudiencia: null }),
    caso({ codigo: 'LEG-4', estado: 'En trámite', proximaAudiencia: '2026-12-03' }),
    caso({ codigo: 'LEG-5', estado: 'Cerrado', proximaAudiencia: '2026-12-03' })
  ]

  it('el resumen cuenta estados y separa audiencias vencidas de pendientes', () => {
    expect(resumenDeCasos(casos, hoy)).toEqual({
      abiertos: 2,
      enTramite: 2,
      cerrados: 1,
      // LEG-1 (1/dic < 5/dic) y LEG-4 (3/dic < 5/dic): vencidas…
      audienciasVencidas: 2,
      // …y LEG-2 (10/dic) pendiente. El caso CERRADO no cuenta ni en una
      // ni en otra: su audiencia ya no se mueve.
      audienciasPendientes: 1
    })
  })

  it('el filtro de estado y de texto (nombre, cédula, código o tipo)', () => {
    expect(filtrarCasos(casos, { estado: 'Todos', texto: '' })).toHaveLength(5)
    expect(filtrarCasos(casos, { estado: 'Cerrado', texto: '' }).map((c) => c.codigo)).toEqual(['LEG-5'])
    expect(filtrarCasos(casos, { estado: 'Todos', texto: 'leg-3' }).map((c) => c.codigo)).toEqual(['LEG-3'])
    expect(filtrarCasos(casos, { estado: 'Todos', texto: '12345678' })).toHaveLength(5)
    expect(filtrarCasos(casos, { estado: 'Abierto', texto: 'María' })).toHaveLength(2)
  })

  it('los días son de calendario y el hoy es una fecha local', () => {
    expect(diasEntre('2026-12-05', '2026-12-10')).toBe(5)
    expect(diasEntre('2026-12-10', '2026-12-05')).toBe(-5)
    expect(hoyIso()).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })
})

describe('legales · dónde vive', () => {
  it('tiene entrada en el menú, ruta propia y se puede vetar por persona', () => {
    // MENÚ: su propia sección con los DOS roles del módulo.
    expect(consola).toContain("{ seccion: 'Legales', items: [")
    expect(consola).toContain("to: '/legales', label: 'Casos legales'")
    expect(consola).toContain("roles: ['LIDER', 'GERENTE_TH']")
    // RUTA: dentro de la consola y con la MISMA terna.
    expect(app).toContain('path="/legales"')
    expect(app).toMatch(/path="\/legales"[\s\S]{0,200}roles=\{\[\s*'LIDER',\s*'GERENTE_TH'\s*\]/)
    expect(app.indexOf('path="/legales"')).toBeGreaterThan(app.indexOf('<ConsoleLayout />'))
    // El rótulo de la barra, para que la pantalla no quede sin título.
    expect(consola).toContain("'/legales': {")
    // Y la clave del veto, en los DOS lugares (menú de Usuarios y base).
    expect(vistaDeRuta('/legales')).toBe('legales')
    expect(VISTAS_MENU.map((v) => v.clave)).toContain('legales')
    expect(sql).toContain("'config_items', 'legales'")
  })

  it('la RLS es la MISMA cerradura que el menú y la ruta', () => {
    expect(sql).toContain('-- Archivo consolidado: legales.sql')
    expect(sql).toContain('create or replace function public.puede_legales()')
    // Los dos roles, escritos UNA vez en la función.
    expect(sql).toMatch(/puede_ver_vista\('legales', exists \([\s\S]{0,200}'LIDER', 'GERENTE_TH'/)
    // La tabla no se abre a todo authenticated: select y gestión con la
    // misma función, como en Bonos.
    expect(sql).toContain('create policy legales_caso_select on public.legales_caso')
    expect(sql).toContain('for select to authenticated using (public.puede_legales())')
    expect(sql).toContain(
      'create policy legales_caso_gestion on public.legales_caso'
    )
    expect(sql).toContain(
      'for all to authenticated using (public.puede_legales()) with check (public.puede_legales())'
    )
    // Segunda capa: anon sin privilegio de tabla.
    expect(sql).toContain("execute 'revoke all on public.legales_caso from anon'")
  })

  it('la pantalla guarda con la capa de datos y valida ANTES de mandar', () => {
    expect(pagina).toContain("from '../../lib/data/legales'")
    expect(pagina).toContain('guardarCasoLegales')
    expect(pagina).toContain('errorDeCaso')
    expect(pagina).toContain('listarCasosLegales')
    // El selector va por la RPC de la nómina, no por la tabla entera.
    expect(pagina).toContain('buscarTrabajadoresLegales')
    expect(datos).toContain("supabase.rpc('listar_trabajadores_equipo'")
    expect(datos).toContain(".from('legales_caso')")
    // Y la capa usa la misma validación que la base (una sola regla).
    expect(datos).toContain('export function errorDeCaso')
  })
})

describe('legales · el expediente (notas y adjuntos)', () => {
  it('acepta PDF, imágenes y documentos de oficina, hasta 20 MB', () => {
    expect(errorDeArchivo({ name: 'contrato.pdf', size: 1000 })).toBeNull()
    // La extensión se mira en minúsculas: un .JPG en mayúsculas es una foto.
    expect(errorDeArchivo({ name: 'foto.JPG', size: 1000 })).toBeNull()
    expect(errorDeArchivo({ name: 'planilla.xlsx', size: 1000 })).toBeNull()
    expect(errorDeArchivo({ name: 'programa.exe', size: 1000 })).toMatch(/PDF, imágenes/)
    expect(errorDeArchivo({ name: 'sin-extension', size: 1000 })).toMatch(/PDF, imágenes/)
    expect(errorDeArchivo({ name: 'grande.pdf', size: 21 * 1024 * 1024 })).toMatch(/20 MB/)
    expect(errorDeArchivo({ name: 'grande.pdf', size: MAX_ADJUNTO_LEGAL })).toBeNull()
  })

  it('las cantidades se leen en la lista de documentos', () => {
    expect(formatoTamano(512)).toBe('512 B')
    expect(formatoTamano(3400)).toBe('3 kB')
    expect(formatoTamano(12 * 1024 * 1024)).toBe('12.0 MB')
  })

  it('el expediente se arma con la MISMA cerradura del módulo', () => {
    // BITÁCORA: la tabla existe, con RLS de `puede_legales()` y sin acceso
    // para anon.
    expect(sql).toContain('create table if not exists public.legales_nota')
    expect(sql).toContain('create policy legales_nota_select on public.legales_nota')
    expect(sql).toContain('create policy legales_nota_gestion on public.legales_nota')
    expect(sql).toContain("execute 'revoke all on public.legales_nota from anon'")
    // ADJUNTOS: bucket PRIVADO y las dos caras de la política con la
    // misma función.
    expect(sql).toContain("values ('legales', 'legales', false)")
    expect(sql).toContain("using (bucket_id = 'legales' and public.puede_legales())")
    expect(sql).toContain("with check (bucket_id = 'legales' and public.puede_legales())")
    // La pantalla lo abre desde la fila del caso.
    expect(pagina).toContain('PanelExpediente')
    expect(pagina).toContain('setExpediente(')
    expect(pagina).toContain('agregarNotaLegales')
    expect(pagina).toContain('subirArchivoLegales')
    expect(pagina).toContain('listarArchivosLegales')
    expect(pagina).toContain('urlDeArchivoLegales')
  })

  it('la bitácora es de SÓLO ESCRITURA: no hay ni update ni delete', () => {
    // Es el registro de lo que pasó: lo que se escribió, quedó. Si algún día
    // apareciera un `.update(` o `.delete(` sobre `legales_nota` en la capa
    // de datos, este test avisa.
    expect(datos).toContain(".from('legales_nota')")
    const bitacora = [...datos.matchAll(/\.from\('legales_nota'\)[\s\S]{0,400}?\.(update|delete)\(/g)]
    expect(bitacora).toEqual([])
  })
})
