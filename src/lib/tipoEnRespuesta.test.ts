import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * EL TIPO CON EL QUE SE CONTESTÓ, GUARDADO EN LA PROPIA RESPUESTA
 *
 * `items.tipo` es UNA fila compartida por TODAS las evaluaciones: cambiarle
 * el tipo a un ítem ya creado dejaba las respuestas viejas con un valor que
 * el tipo nuevo no sabía leer. No se borraba nada —los datos seguían en
 * `respuestas`—, pero la pantalla los mostraba vacíos: parecía que se había
 * borrado todo.
 *
 * Estos tests son la red de las dos mitades de la solución: que la RPC
 * GUARDE el tipo al contestar, y que el detalle LO LEA así en vez de tomar
 * el tipo actual del ítem.
 */

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const sql = fuente('../../supabase/schema.sql')
const detalle = fuente('./data/indicadores.ts')

describe('tipo en la respuesta · la base', () => {
  it('la columna existe y se backfillea con el tipo de HOY, una sola vez', () => {
    expect(sql).toContain('alter table public.respuestas add column if not exists tipo text')
    // Idempotente: el `where` hace que el llenado no vuelva a tocar nada en
    // una segunda corrida (y que las filas que ya tengan tipo se respeten).
    expect(sql).toMatch(/update public\.respuestas r\s+set tipo = i\.tipo[\s\S]*?and r\.tipo is null/)
  })

  it('la RPC guarda el tipo del ÍTEM en el momento de contestar', () => {
    // Las DOS ramas (directa y por instancia) lo toman del ítem: no lo manda
    // el cliente, así que no hay forma de que quede desalineado.
    const sqlDeLaFn = sql.slice(
      sql.indexOf('create or replace function public.upsert_respuestas'),
      sql.indexOf('$$;', sql.indexOf('create or replace function public.upsert_respuestas'))
    )
    const veces = (sqlDeLaFn.match(/select i\.tipo from public\.items i/g) ?? []).length
    expect(veces).toBe(2)
    expect(sqlDeLaFn).toContain('tipo = excluded.tipo')
    // Y sólo se refresca cuando algo cambió de verdad: la MISMA guarda de
    // siempre, así un lote igual no reescribe la fila (ni manda eventos de
    // realtime) ni pisa el tipo de una respuesta que no se tocó.
    expect(sqlDeLaFn).toMatch(
      /do update set valor = excluded\.valor,\s+respondido_por = excluded\.respondido_por,\s+tipo = excluded\.tipo\s+where respuestas\.valor is distinct from excluded\.valor/
    )
  })
})

describe('tipo en la respuesta · el detalle', () => {
  it('lee cada respuesta con el tipo con el que se contestó', () => {
    expect(detalle).toContain('const tipoContestado = new Map<string, string>()')
    // El ítem que va a la pantalla lleva el TIPO GUARDADO, no el actual.
    expect(detalle).toContain("t !== it.tipo ? { ...it, tipo: t as TipoItem }")
    // Sin respuesta con tipo (filas anteriores a este campo) manda el del
    // ítem, como hasta ahora: nada cambia para lo que ya estaba bien.
    expect(detalle).toContain('if (r.tipo) tipoContestado.set(r.item_id, r.tipo)')
  })

  it('el tipo guardado viaja en la fila que lee el detalle', () => {
    const tipos = fuente('./types.ts')
    expect(tipos).toMatch(/interface Respuesta[\s\S]*tipo\?: string \| null/)
  })
})
