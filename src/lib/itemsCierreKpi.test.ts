import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * LOS ÍTEMS QUE ALIMENTAN UN CÁLCULO AUTOMÁTICO DEL CIERRE DE KPI
 *
 * `cierre_indicador` apunta al ítem por NOMBRE DE MÓDULO + TEXTO exacto
 * (`cierre_promedios` compara `m.nombre = … and i.texto = …`), así que
 * cambiarle el nombre o el tipo a ese ítem no rompe nada en el momento: el
 * punto deja de encontrarlo y el cierre sale mal, en silencio.
 *
 * Estos tests son la red de que eso se vea ANTES de que alguien lo toque:
 * quién lo calcula, quién puede leerlo y dónde lo avisa la pantalla.
 */

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const datos = fuente('./data/cierres.ts')
const pagina = fuente('../pages/config/Items.tsx')
const sql = fuente('../../supabase/schema.sql')

describe('ítems del cierre de KPI · la capa de datos', () => {
  it('apunta por nombre de módulo + texto, igual que la RPC', () => {
    expect(datos).toContain("from('cierre_indicador')")
    expect(datos).toContain('export function claveItemEnCierre')
    // Las MISMAS columnas con las que la función empareja, y sólo lo activo
    // que tenga módulo cargado (lo demás se declara a mano o por CSV).
    // `item` puede venir NULL: eso es un punto que apunta al MÓDULO ENTERO
    // («Evaluación del CENDIS»), y entonces alimenta el punto cada ítem de
    // ese módulo — por eso ya no se filtra `item is not null`.
    expect(datos).toContain("select('departamento, clave, nombre, modulo, item, modulos')")
    expect(datos).toContain(".eq('activo', true)")
    // El filtro ya no es `modulo is not null`: el punto de «Evaluación en
    // sucursal» trae un ARRAY `modulos` y `modulo` vacío.
    expect(datos).toContain(".or('modulo.not.is.null,modulos.not.is.null')")
    expect(datos).not.toContain(".not('modulo', 'is', null)")
    expect(datos).toContain('Los que apuntan al MÓDULO ENTERO')
  })

  it('sin permiso o sin tabla devuelve el mapa vacío, no una excepción', () => {
    expect(datos).toMatch(
      /export async function usosEnCierreKpi[\s\S]*catch \{\s*return new Map\(\)/
    )
  })

  it('mapea `tipo_item` de la RPC a `tipoItem`, que es lo que lee la pantalla', () => {
    /* LA RPC devuelve `tipo_item` (snake_case, como la columna de la base) y
       la interfaz se llama `tipoItem`. Sin el mapeo el campo llegaba
       `undefined`, `esConciliacion` caía al default «CONCILIACION» y un
       punto de MÓDULO se pintaba con las columnas de SKU —todas en 0— en
       vez de con las de sus ítems. */
    expect(datos).toContain('const { tipo_item, ...resto } = fila')
    expect(datos).toContain('tipoItem: (tipo_item as string | null) ?? null')
    // Y la RPC SÍ manda snake_case (si algún día cambia, lo dice acá).
    expect(sql).toContain("'tipo_item', 'MODULO'")
  })
})

describe('ítems del cierre de KPI · quién lo puede ver', () => {
  it('la RLS deja LEER el catálogo a quien puede editar ítems', () => {
    const leer = sql.slice(
      sql.indexOf('create policy cierre_indicador_select'),
      sql.indexOf(';', sql.indexOf('create policy cierre_indicador_select'))
    )
    expect(leer).toContain('public.puede_editar_items()')
    expect(leer).toContain('public.es_lider()')
    expect(leer).toContain('public.es_evaluador()')
    // Es una apertura SÓLO de lectura: el catálogo (pesos y objetivos)
    // sigue escribiéndolo sólo el Líder.
    const gestion = sql.slice(
      sql.indexOf('create policy cierre_indicador_gestion'),
      sql.indexOf(';', sql.indexOf('create policy cierre_indicador_gestion'))
    )
    expect(gestion).toContain('public.es_lider()')
    expect(gestion).not.toContain('puede_editar_items')
  })
})

describe('ítems del cierre de KPI · la pantalla', () => {
  it('marca el ítem en la fila, con el nombre del indicador que lo usa', () => {
    expect(pagina).toContain('usosEnCierreKpi()')
    expect(pagina).toContain('const usos = usosDe(it)')
    expect(pagina).toContain('claveItemEnCierre(actual?.nombre ??')
    expect(pagina).toContain('Cierre de KPI')
    // El rótulo explica QUÉ no se debe tocar y por qué.
    expect(pagina).toContain('No cambies su nombre ni su tipo')
  })

  it('al EDITAR aparece el aviso con el nombre exacto que busca la base', () => {
    // Sólo cuando se edita un ítem existente que está en uso (no al crear).
    expect(pagina).toContain('editando && usosDe(editando).length')
    expect(pagina).toContain('Este ítem alimenta un cálculo automático del cierre de KPI')
    expect(pagina).toContain('No le cambies el nombre ni el')
    // Dice QUÉ módulo + QUÉ texto es lo que la base busca: es la información
    // que hace falta para no romper el cálculo.
    expect(pagina).toContain('<b>{actual?.nombre}</b>')
    expect(pagina).toContain('<b>«{editando.texto}»</b>')
  })
})
