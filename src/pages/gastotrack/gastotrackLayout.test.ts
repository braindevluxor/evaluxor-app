import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * GASTOTRACK · LA ADMINISTRACIÓN DE CUENTAS SE MUDÓ AL MINI-APP
 *
 * Antes vivía en la consola de EvaLuxor (`/config/gastotrack`); ahora está
 * dentro del chasis de GastoTrack, con su pestaña. Lo que NO cambia es la
 * cerradura: la administra el LÍDER, no el ADMIN del mini-app.
 */
function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const app = fuente('../../App.tsx')
const consola = fuente('../../components/layouts/ConsoleLayout.tsx')
const chasis = fuente('./GastoTrackLayout.tsx')
const pantalla = fuente('../config/GastoTrackUsuarios.tsx')
const sql = fuente('../../../supabase/schema.sql')

describe('gastotrack · usuarios, dentro del mini-app', () => {
  it('la ruta vive DENTRO del chasis y se queda con SoloLider', () => {
    // DENTRO de la ruta madre, así que hereda SU barra y SU sesión.
    expect(app).toMatch(
      /<Route element=\{<GastoTrackLayout \/>\}>[\s\S]{0,900}path="\/gastotrack\/usuarios"/
    )
    // Y con la MISMA cerradura de siempre: sólo el LÍDER de EvaLuxor.
    expect(app).toMatch(/path="\/gastotrack\/usuarios"[\s\S]{0,160}<SoloLider>/)
    // La URL vieja REDIRIGE, como la de Acuerdos (`/acuerdos/acuerdos`).
    expect(app).toMatch(
      /path="\/config\/gastotrack"[\s\S]{0,200}to="\/gastotrack\/usuarios"/
    )
  })

  it('la pestaña sólo se pinta con sesión de EvaLuxor de LÍDER', () => {
    // El chasis arma su menú con el rol de EVALUXOR (el de GastoTrack sólo
    // tiene ADMIN/COORTH, que justamente NO administra usuarios).
    expect(chasis).toContain("profile?.rol === 'LIDER'")
    expect(chasis).toContain("to: '/gastotrack/usuarios'")
    expect(chasis).toContain("label: 'Usuarios'")
    // Y ya NO queda en el menú de la consola ni en su mapa de títulos.
    expect(consola).not.toContain("to: '/config/gastotrack'")
    expect(consola).not.toContain("'/config/gastotrack': {")
  })

  it('el permiso no está sólo en la UI: lo exige la base', () => {
    // La pantalla pasa por la capa de datos, que va por la RPC…
    const datosGt = fuente('../../lib/data/gastotrack.ts')
    expect(pantalla).toContain('crearUsuarioGastoTrack')
    expect(datosGt).toContain("supabase.rpc('gastotrack_admin_crear_usuario'")
    // …la RPC hace `es_lider()` ADENTRO, así que aunque alguien se salte
    // la pestaña y la guarda, la base no deja.
    expect(sql).toMatch(/gastotrack_admin_crear_usuario[\s\S]{0,1200}es_lider\(\)/)
    // Y nadie toca la tabla directa.
    expect(pantalla).not.toContain(".from('gastotrack_usuario')")
  })
})
