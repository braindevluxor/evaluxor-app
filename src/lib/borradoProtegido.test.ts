import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * BORRAR UN ÍTEM NO SE LLEVA LAS EVALUACIONES VIEJAS
 *
 * `respuestas.item_id` venía con `on delete cascade`: borrar un ítem —o un
 * módulo, por la cascada `modulos` → `items`— se llevaba lo contestado en
 * TODAS las evaluaciones, para siempre. Ahora el borrado se niega en la
 * base y lo que queda es DESACTIVAR: el detalle de la evaluación trae los
 * ítems por sus respuestas y no filtra por `activo`, así que las viejas
 * siguen mostrándolo y en las nuevas ya no entra.
 */

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const sql = fuente('../../supabase/schema.sql')
const catalogo = fuente('./data/catalog.ts')
const items = fuente('../pages/config/Items.tsx')
const modulos = fuente('../pages/config/Modulos.tsx')

describe('borrar ítems · la base', () => {
  it('niega el borrado de un ítem que ya tiene respuestas', () => {
    // La garantía es de la BASE, no del cliente: no depende de quién lo
    // intente ni de qué pueda leer su RLS.
    expect(sql).toMatch(
      /alter table public\.respuestas add constraint respuestas_item_id_fkey\s+foreign key \(item_id\) references public\.items\(id\) on delete restrict/
    )
    // La migración deja el nombre viejo de lado sin romper si ya estaba.
    expect(sql).toContain('alter table public.respuestas drop constraint if exists respuestas_item_id_fkey')
    // Y el comentario dice lo que pasa si alguien lo cambia de vuelta.
    expect(sql).toContain('NO SE BORRA UN ÍTEM QUE YA TIENE RESPUESTAS')
  })
})

describe('borrar ítems · la app', () => {
  it('desactiva en vez de borrar y le cuenta el resultado a la pantalla', () => {
    expect(catalogo).toContain("Promise<'borrado' | 'desactivado'>")
    expect(catalogo).toContain('.update({ activo: false })')
    expect(catalogo).toContain("return 'desactivado'")
    // Si la sesión no puede VER las respuestas, el conteo da 0 y el delete
    // falla con 23503: se traduce al mismo resultado en vez de reventar.
    expect(catalogo).toContain("error.code !== '23503'")
    // La pantalla lo avisa: el ítem no desapareció, se apagó.
    expect(items).toContain("resultado === 'desactivado'")
    expect(items).toContain('se desactivó en vez de borrarlo')
  })

  it('el detalle sigue trayendo el ítem desactivado', () => {
    // Ése es el punto: el detalle busca los ítems POR SUS RESPUESTAS y no
    // filtra por `activo`, así que las evaluaciones viejas lo muestran igual.
    const detalle = fuente('./data/indicadores.ts')
    expect(detalle).toContain(".from('items').select('*').in('id', itemIds)")
    expect(detalle).not.toContain(".eq('activo', true)")
  })
})

describe('borrar módulos · la app', () => {
  it('explica por qué no se borra un módulo que ya se contestó', () => {
    // La cascada módulo → ítems → respuestas choca con el mismo `restrict`.
    expect(catalogo).toContain("error.code === '23503'")
    expect(catalogo).toContain('tiene respuestas en evaluaciones')
    expect(catalogo).toContain('Desactívalo en su lugar')
    // Y el modal no se queda con el botón trabado: el error se muestra.
    expect(modulos).toContain('avisar(e instanceof Error')
    expect(modulos).toContain('finally {')
  })
})
