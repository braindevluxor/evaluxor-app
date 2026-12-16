import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  MAX_ADJUNTO_LEGAL,
  audienciasOrdenadas,
  audienciasPorDia,
  casosPorMes,
  casosPorTipo,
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
const tablero = fuente('../pages/legales/DashboardLegales.tsx')
const calendario = fuente('../pages/legales/CalendarioLegales.tsx')

/** El cuerpo de una función de la capa de datos, desde su nombre hasta el
 *  próximo `export` — para leer UNA función sin que el resto del archivo
 *  contamine la búsqueda (p. ej. `.remove(`, que tiene otras dos). */
function cuerpoDe(fuente: string, nombre: string): string {
  const inicio = fuente.indexOf(`function ${nombre}(`)
  if (inicio < 0) return ''
  const fin = fuente.indexOf('\nexport ', inicio)
  return fuente.slice(inicio, fin < 0 ? fuente.length : fin)
}

/** Un caso con lo mínimo, para que cada test pida sólo lo que le importa. */
function caso(serie: Partial<CasoLegal>): CasoLegal {
  return {
    codigo: 'LEG-1',
    expediente: '',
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
    expediente: '',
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

  it('el formulario trae el Nº de expediente y el cargo lo carga solo', () => {
    // EXPEDIENTE: el número EXTERNO (juzgado/despacho). Su campo en el
    // formulario y su ida y vuelta por la capa de datos (COLS → aCaso →
    // el `trim` al guardar).
    expect(pagina).toContain('label="Nº de expediente"')
    expect(pagina).toContain('setExpediente(')
    expect(datos).toContain('codigo, expediente, trabajador_nacionalidad')
    expect(datos).toContain('expediente: datos.expediente.trim()')
    // Y se pinta en la lista y en el expediente, junto al código NUESTRO.
    expect(pagina).toContain('Exp. {c.expediente}')
    expect(pagina).toContain('Exp. ${caso.expediente}')

    // EL CARGO SE CARGA SOLO al elegir a la persona, con el que manda la
    // RPC (`role_name`); el campo sigue a mano por si el de hoy no es el
    // del caso.
    expect(datos).toContain("cargo: f.cargo ?? ''")
    expect(pagina).toContain('setCargo(o.cargo)')
    // El hint ya promete la búsqueda por nombre Y apellido juntos.
    expect(pagina).toContain('nombre y el apellido')
  })

  it('el ALTA no trae el próximo paso: se agenda después, desde Editar', () => {
    // El campo sólo se pinta cuando hay caso que editar (`inicial`): al
    // registrar se cargan los datos del caso, no su calendario.
    expect(pagina).toMatch(/\{inicial \? \(\s*<Field label="Próximo paso"/)
    // Y en el alta la fecha viaja como NULL —el input no se pinta, así que
    // el estado arranca vacío—, que es lo que la base acepta sin quejarse
    // (el check es `proxima_audiencia >= fecha_inicio` y NULL pasa).
    expect(pagina).toContain('proximaAudiencia: proximaAudiencia || null')
  })

  it('el estado se cambia desde la FILA, por el mismo camino que Editar', () => {
    // El `<select>` en la celda, con el matiz del estado…
    expect(pagina).toContain('aria-label={`Estado de ${c.codigo}`}')
    expect(pagina).toContain('CLASE_ESTADO[c.estado]')
    // …y el cambio va por la ficha entera con el cambio encima, así que
    // corre la MISMA validación que la base (una sola regla).
    expect(pagina).toContain('datosParaEditar(caso, { estado })')
    expect(datos).toContain('export function datosParaEditar')
    // CERRAR desde la fila exige el resultado: si no está escrito se abre
    // la ficha —el check `legales_cerrado_con_resultado` no deja cerrar
    // a medias— y el selector no cambia.
    expect(pagina).toMatch(/estado === 'Cerrado' && !caso\.resultado/)
    expect(pagina).toContain('abrir(caso)')
  })

  it('el caso se elimina con dos toques y su expediente entero', () => {
    // PANTALLA: el botón de la fila (rojo) abre el diálogo — borrar un
    // caso legal no es un click— y el texto nombra TODAS las piezas que
    // se van, no sólo la ficha.
    expect(pagina).toContain('setABorrarCaso(')
    expect(pagina).toContain('borrarCasoLegales')
    expect(pagina).toContain('textoConfirmar="Eliminar caso"')
    expect(pagina).toContain('Se borra para siempre, junto con sus notas del expediente')

    // CAPA: el DELETE va con `select('codigo')` — RLS que no deja borrar
    // NO da error, devuelve CERO filas, y sin ese select el aviso
    // mentiría («eliminado» sin haber tocado nada).
    const borrar = cuerpoDe(datos, 'borrarCasoLegales')
    expect(borrar).toContain(".from('legales_caso')")
    expect(borrar).toContain('.delete()')
    expect(borrar).toContain(".select('codigo')")
    // Y los ADJUNTOS se sacan a mano DESPUÉS de la fila: Storage no sabe
    // nada de la base, así que nadie los cascada.
    expect(borrar).toContain(".from('legales')")
    expect(borrar).toContain('.remove(')
    // La bitácora, en cambio, no se toca: la cascada es de la base.
    expect(sql).toContain(
      'codigo_caso text not null references public.legales_caso (codigo) on delete cascade'
    )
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

/**
 * EL DASHBOARD Y EL CALENDARIO: las dos vistas nuevas del módulo.
 *
 * No traen RPC ni SQL propio —leen la MISMA tabla y la reagrupan con
 * funciones puras—, así que lo que se prueba acá es el REAGRUPADO y que
 * las rutas cuelgan de la misma cerradura.
 */
describe('legales · el dashboard y el calendario', () => {
  const hoy = '2026-12-05'
  const casos = [
    caso({
      codigo: 'LEG-1',
      estado: 'Abierto',
      tipo: 'Cobranza',
      fechaInicio: '2026-12-01',
      proximaAudiencia: '2026-12-01'
    }),
    caso({
      codigo: 'LEG-2',
      estado: 'Abierto',
      tipo: 'Cobranza',
      fechaInicio: '2026-11-10',
      proximaAudiencia: '2026-12-10'
    }),
    caso({
      codigo: 'LEG-3',
      estado: 'En trámite',
      tipo: 'Penal',
      fechaInicio: '2026-11-20',
      proximaAudiencia: '2026-12-05'
    }),
    caso({
      codigo: 'LEG-4',
      estado: 'Cerrado',
      tipo: 'Penal',
      fechaInicio: '2026-10-03',
      proximaAudiencia: '2026-12-20'
    }),
    caso({ codigo: 'LEG-5', estado: 'Abierto', tipo: 'Cobranza', fechaInicio: '2026-12-02' })
  ]

  it('la dona reparte por tipo y las barras por mes, sin inventar datos', () => {
    expect(casosPorTipo(casos)).toEqual([
      { tipo: 'Cobranza', cantidad: 3 },
      { tipo: 'Penal', cantidad: 2 }
    ])
    // Del MÁS RECIENTE al más viejo: la pantalla lo da vuelta para que el
    // eje X lea de izquierda a derecha.
    expect(casosPorMes(casos)).toEqual([
      { mes: '2026-12', cantidad: 2 },
      { mes: '2026-11', cantidad: 2 },
      { mes: '2026-10', cantidad: 1 }
    ])
  })

  it('las audiencias van vencidas primero y los cerrados no cuentan', () => {
    expect(audienciasOrdenadas(casos, hoy).map((c) => c.codigo)).toEqual([
      // Vencida (1/dic < 5/dic)…
      'LEG-1',
      // …después HOY (5/dic >= 5/dic, ya no está vencida)…
      'LEG-3',
      // …y la futura más cercana al final.
      'LEG-2'
      // LEG-4 está CERRADO y LEG-5 no tiene fecha: ninguno de los dos.
    ])
  })

  it('el calendario agrupa las audiencias del mes por día', () => {
    const porDia = audienciasPorDia(casos, 2026, 11) // diciembre (mes 11)
    expect([...porDia.keys()].sort()).toEqual(['2026-12-01', '2026-12-05', '2026-12-10'])
    expect(porDia.get('2026-12-05')?.map((c) => c.codigo)).toEqual(['LEG-3'])
    // El mes vecino no se cuela (no hay audiencias en noviembre)…
    expect(audienciasPorDia(casos, 2026, 10).size).toBe(0)
    // …y el cerrado tampoco.
    expect([...porDia.values()].flat().map((c) => c.codigo)).not.toContain('LEG-4')
  })

  it('las dos vistas son del MISMO módulo: rutas, menú y barra de títulos', () => {
    // RUTAS: la MISMA terna que la lista, porque el candado es del módulo
    // entero (`puede_legales()`), no de cada pantalla.
    expect(app).toContain('path="/legales/dashboard"')
    expect(app).toContain('path="/legales/calendario"')
    expect(app).toMatch(
      /path="\/legales\/dashboard"[\s\S]{0,200}roles=\{\[\s*'LIDER',\s*'GERENTE_TH'\s*\]/
    )
    expect(app).toMatch(
      /path="\/legales\/calendario"[\s\S]{0,200}roles=\{\[\s*'LIDER',\s*'GERENTE_TH'\s*\]/
    )
    expect(app.indexOf('path="/legales/dashboard"')).toBeGreaterThan(app.indexOf('<ConsoleLayout />'))

    // MENÚ: los dos enlaces nuevos dentro de la sección Legales, y la
    // lista con `end` para que no ilumine junto a sus dos hermanas.
    expect(consola).toContain("to: '/legales/dashboard', label: 'Dashboard'")
    expect(consola).toContain("to: '/legales/calendario', label: 'Calendario'")
    expect(consola).toContain("to: '/legales', label: 'Casos legales', end: true")

    // LA BARRA: cada vista tiene su título y su bajada.
    expect(consola).toContain("'/legales/dashboard': {")
    expect(consola).toContain("'/legales/calendario': {")

    // Y la clave del veto por persona sigue siendo `legales`, que es lo
    // que `vistaDeRuta` devuelve por PREFIJO para las tres rutas.
    expect(vistaDeRuta('/legales')).toBe('legales')
    expect(vistaDeRuta('/legales/dashboard')).toBe('legales')
    expect(vistaDeRuta('/legales/calendario')).toBe('legales')

    // Las pantallas existen y se cargan con lazy como el resto.
    expect(tablero).toContain('export function DashboardLegales')
    expect(calendario).toContain('export function CalendarioLegales')
    expect(app).toContain("import('./pages/legales/DashboardLegales')")
    expect(app).toContain("import('./pages/legales/CalendarioLegales')")
  })

  it('las dos vistas leen por la MISMA capa de datos, sin RPC propia', () => {
    expect(tablero).toContain('listarCasosLegales')
    expect(calendario).toContain('listarCasosLegales')
    expect(tablero).toContain("from '../../lib/data/legales'")
    expect(calendario).toContain("from '../../lib/data/legales'")
    // Ninguna de las dos toca la tabla ni la RPC por su cuenta.
    expect(tablero).not.toContain('supabase.rpc')
    expect(calendario).not.toContain('supabase.rpc')
    // Las series van por VARIABLE para que `.dark` las reescriba.
    expect(tablero).toContain('var(--serie-')
    expect(tablero).toContain('var(--color-slate-')
  })
})
