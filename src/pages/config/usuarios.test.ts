import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

/**
 * La asignación de tiendas del evaluador vive en el modal de usuario.
 *
 * Estuvo como pantalla aparte (`/config/asignaciones`) y se movió acá para
 * que todo lo de un usuario se gestione desde el usuario. Estos tests son la
 * red que evita que se pierda la capacidad por accidente: el flujo móvil lee
 * `asignaciones` y sin esa fila un evaluador nuevo no ve ninguna tienda.
 */
describe('usuarios · las tiendas del evaluador', () => {
  const pagina = fuente('./Usuarios.tsx')

  it('la sección existe y escribe la MISMA tabla que la pantalla vieja', () => {
    expect(pagina).toContain('Tiendas que puede evaluar')
    expect(pagina).toContain('listarAsignacionasAdmin')
    expect(pagina).toContain('asignarEvaluador')
    expect(pagina).toContain('desasignarEvaluador')
  })

  it('sólo se muestra cuando el rol seleccionado es EVALUADOR', () => {
    expect(pagina).toContain("rol === 'EVALUADOR' ?")
  })

  it('la pantalla de Asignaciones ya no existe: ni ruta, ni menú, ni archivo', () => {
    const app = fuente('../../App.tsx')
    const consola = fuente('../../components/layouts/ConsoleLayout.tsx')
    expect(app).not.toContain('AsignacionesPage')
    expect(app).not.toContain('path="/config/asignaciones"')
    // Cubre la entrada del menú (`to: '/config/asignaciones'`) y la de
    // cabecera (`'/config/asignaciones': { titulo… }`) con el mismo substring.
    expect(consola).not.toContain("'/config/asignaciones'")
    expect(existsSync(fileURLToPath(new URL('./Asignaciones.tsx', import.meta.url)))).toBe(false)
    expect(existsSync(fileURLToPath(new URL('./asignaciones.test.ts', import.meta.url)))).toBe(false)
  })
})

/**
 * El ALTA de usuario: las DOS contraseñas se miran EN VIVO y se pueden
 * revelar mientras se teclean — una clave mal tecleada no debería llegar
 * ni al envío ni a quedar oculta para siempre.
 */
describe('usuarios · contraseñas del alta', () => {
  const pagina = fuente('./Usuarios.tsx')

  it('el aviso de coincidencia es en vivo, antes del envío', () => {
    expect(pagina).toContain('const coincide = repetir.length > 0 && password === repetir')
    expect(pagina).toContain('Las contraseñas coinciden')
    expect(pagina).toContain('Las contraseñas no coinciden')
    // El envío sigue exigiendo las dos iguales: la red de fondo no se fue.
    expect(pagina).toContain("setError('Las dos contraseñas no coinciden.')")
  })

  it('cada campo tiene su ojo para revelar la clave', () => {
    expect(pagina).toContain("type={verPassword ? 'text' : 'password'}")
    expect(pagina).toContain("type={verRepetir ? 'text' : 'password'}")
    expect(pagina).toContain("aria-label={verPassword ? 'Ocultar la contraseña' : 'Mostrar la contraseña'}")
    // Es un botón DENTRO del formulario: sin `type="button"` mandaría el alta.
    expect(pagina).toContain('onClick={() => setVerPassword((v) => !v)}')
  })
})

/**
 * EL VÍNCULO CON LA NÓMINA: casar un usuario con un trabajador para
 * tener sus datos COMPLETOS (cédula, cargo y sucursal).
 */
describe('usuarios · el vínculo con la nómina', () => {
  const pagina = fuente('./Usuarios.tsx')
  const datos = fuente('../../lib/data/usuarios.ts')
  const sql = fuente('../../../supabase/schema.sql')

  it('la pantalla busca, casa y muestra los datos completos', () => {
    // El picker vive en el modal de Editar, APARTE del formulario de la
    // cuenta (no es un campo de la cuenta, es con quién se casa).
    expect(pagina).toContain('VincularTrabajador')
    expect(pagina).toContain('Trabajador de la nómina')
    expect(pagina).toContain('Buscar por nombre, apellido o cédula (desde dos letras)…')
    expect(pagina).toContain('Desvincular')
    // Y en la FILA se ven los datos del vinculado: cédula, cargo y sucursal.
    expect(pagina).toContain("{u.trabajador.cargo ? ` · ${u.trabajador.cargo}` : ''}")
    expect(pagina).toContain("{u.trabajador.sucursal ? ` · ${u.trabajador.sucursal}` : ''}")
  })

  it('la capa escribe SÓLO la identidad y lee los datos de la nómina', () => {
    // Escribe (nacionalidad, dni) y nada más: si la persona cambia de
    // cargo o se muda de sucursal, el vínculo no se desactualiza.
    expect(datos).toContain('export async function vincularTrabajador')
    expect(datos).toContain('trabajador_dni: trabajador?.dni ?? null')
    // Los datos completos se LEEN de la nómina en el momento, con el cargo
    // que baja la RPC de búsqueda.
    expect(datos).toContain(".from('trabajadores_nomina')")
    expect(datos).toContain(".rpc('listar_trabajadores_equipo'")
    expect(datos).toContain("cargo: f.cargo ?? ''")
    // La lista trae el trabajador de CADA usuario en UNA consulta extra
    // (no una por fila), tomando el registro más reciente.
    expect(datos).toContain(".in('dni', dnis)")
    expect(datos).toContain('if (!porDni.has(f.dni)) porDni.set(f.dni, f)')
  })

  it('las columnas del vínculo están en profiles', () => {
    // La identidad canónica (nacionalidad, dni) — la misma que usa
    // `legales_caso` —, y no un id de la nómina, que cambia si la persona
    // se muda de sucursal.
    expect(sql).toContain(
      "alter table public.profiles add column if not exists trabajador_nacionalidad text not null default 'V'"
    )
    expect(sql).toContain(
      'alter table public.profiles add column if not exists trabajador_dni bigint'
    )
  })
})
