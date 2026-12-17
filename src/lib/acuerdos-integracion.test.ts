import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { bloqueSql } from './supabaseSql'

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

/**
 * Acuerdos Comerciales: el cableado.
 *
 * Las reglas puras (`acuerdos.test.ts`) y el RLS (`acuerdos-sql.test.ts`)
 * tienen sus propios tests; éste mira lo que ninguno ve: que la pantalla
 * exista con SU ruta y SU menú, que los TRES roles estén en la misma
 * terna en los tres lugares (menú, ruta y base), y que la pantalla pida
 * los permisos que la base realmente aplica.
 */
describe('acuerdos comerciales · la ruta y el menú', () => {
  const app = fuente('../App.tsx')
  const consola = fuente('../components/layouts/ConsoleLayout.tsx')

  it('la ruta está dentro de la consola y pide los TRES roles del módulo', () => {
    expect(app).toContain('<ConsoleLayout />')
    // `/*`: cada vista del módulo es su propia ruta hija (el menú lateral
    // enlaza a todas y recargar no pierde la pantalla).
    expect(app).toMatch(
      /path="\/acuerdos\/\*"[\s\S]{0,240}roles=\{\[\s*'LIDER',\s*'COOR_ACU',\s*'AUD_EX'\s*\]}/
    )
    expect(app).toContain("import('./pages/acuerdos/AcuerdosComerciales')")
  })

  it('el menú ofrece el módulo a los tres roles y sólo a ellos', () => {
    // Las SEIS vistas del módulo, como submenús de «Comercial». La vista
    // «Acuerdos» (la lista) se fue: el alta y la gestión viven en Historial.
    for (const ruta of [
      '/acuerdos',
      '/acuerdos/planos',
      '/acuerdos/proveedores',
      '/acuerdos/calendario',
      '/acuerdos/historial',
      '/acuerdos/importar'
    ]) {
      expect(consola).toContain(`to: '${ruta}'`)
    }
    expect(consola).not.toContain("to: '/acuerdos/acuerdos'")
    // La raíz se marca sólo en la raíz (`end`), si no quedaría activa siempre.
    expect(consola).toContain("{ to: '/acuerdos', label: 'Dashboard', end: true")
    expect(consola).toContain("'/acuerdos': {")
    expect(consola).toContain('Acuerdos comerciales')

    const item = /to: '\/acuerdos\/planos'[\s\S]{0,200}roles: \[([^\]]+)\]/.exec(consola)
    expect(item).toBeTruthy()
    const roles = item![1]
    expect(roles).toContain("'LIDER'")
    expect(roles).toContain("'COOR_ACU'")
    expect(roles).toContain("'AUD_EX'")
    expect(roles).not.toContain("'GERENTE_S'")

    // Y para el Coordinador y el Auditor esa sección es TODO lo que ven.
    expect(consola).toContain(
      "if (rol === 'COOR_ACU' || rol === 'AUD_EX') return visibles.filter((s) => s.seccion === 'Comercial')"
    )
  })

  it('cada vista tiene su título en la barra superior', () => {
    for (const ruta of [
      '/acuerdos/planos',
      '/acuerdos/proveedores',
      '/acuerdos/calendario',
      '/acuerdos/historial',
      '/acuerdos/importar'
    ]) {
      expect(consola).toContain(`'${ruta}': {`)
    }
    // La de la vista que ya no existe: sin título, sin menú y sin ruta propia.
    expect(consola).not.toContain("'/acuerdos/acuerdos': {")
  })

  it('la URL vieja de la vista que se fue manda al Historial', () => {
    // El enlace compartido o marcado en favoritos no puede caer en un 404
    // de la SPA: la ruta comodín del módulo lo mandaría al dashboard.
    expect(app).toContain('path="/acuerdos/acuerdos"')
    expect(app).toContain('<Navigate to="/acuerdos/historial" replace />')
    // Y la página también lo resuelve, por si la ruta se toca de nuevo.
    const pagina = fuente('../pages/acuerdos/AcuerdosComerciales.tsx')
    expect(pagina).toContain("if (pathname === '/acuerdos/acuerdos') return 'historial'")
    expect(pagina).not.toContain("acuerdos: '/acuerdos/acuerdos'")
  })
})

describe('acuerdos comerciales · los permisos de la pantalla', () => {
  const pagina = fuente('../pages/acuerdos/AcuerdosComerciales.tsx')

  it('gestionar y cobrar salen de los mismos cortes que en RLS', () => {
    expect(pagina).toContain('gestionaAcuerdos(rol)')
    expect(pagina).toContain('cobraAcuerdos(rol)')
    // El Líder entra a mirar pero no le aparece el alta ni el botón nuevo.
    expect(pagina).toContain('puedeGestionar && vista')
    expect(pagina).toContain('puedeCobrar={puedeCobrar}')
    expect(pagina).toContain('puedeGestionar={puedeGestionar}')
  })

  it('las fechas de cobro y la mora se calculan, no se guardan', () => {
    const logica = fuente('./acuerdos.ts')
    expect(logica).toContain('export function fechasDeCobro')
    expect(logica).toContain('export function enMora')

    // El calendario las usa y la base sólo guarda lo cobrado.
    const calendario = fuente('../pages/acuerdos/CalendarioAcuerdos.tsx')
    expect(calendario).toContain('fechasDeCobro')
    expect(calendario).toContain('enMora')
    expect(pagina).toContain('registrarCobro')
  })
})

describe('acuerdos comerciales · los días de corte', () => {
  const pagina = fuente('../pages/acuerdos/AcuerdosComerciales.tsx')
  const datos = fuente('./data/acuerdos.ts')

  it('el formulario los pide, el guardado los valida y la base los recibe', () => {
    // La pantalla: el campo y el pase al guardado.
    expect(pagina).toContain('Días de corte del cobro')
    expect(pagina).toContain('dias_corte: formAcuerdo.dias_corte')
    // La capa de datos: al menos uno, y todos de 1 a 31.
    expect(datos).toContain('Marcá al menos un día de corte del cobro.')
    expect(datos).toContain('Los días de corte van de 1 a 31.')
    expect(datos).toContain('dias_corte: dias')
    // Y la columna, con su forma, en el bloque del esquema.
    const sql = bloqueSql('acuerdos-comerciales.sql')
    expect(sql).toContain('dias_corte smallint[]')
    expect(sql).toContain('acuerdo_corte_chk')
  })
})

describe('acuerdos comerciales · el cobro del Auditor', () => {
  const pagina = fuente('../pages/acuerdos/AcuerdosComerciales.tsx')
  const calendario = fuente('../pages/acuerdos/CalendarioAcuerdos.tsx')
  const datos = fuente('./data/acuerdos.ts')

  it('un cobro ya registrado se corrige sin perder su fecha de pago', () => {
    // La pantalla ofrece la edición y la cablea a la capa de datos.
    expect(calendario).toContain('Editar cobro')
    expect(calendario).toContain('onActualizar')
    expect(pagina).toContain('onActualizar={async (entrada)')
    // La corrección sólo toca monto y comprobante: `pagado_en` no entra en
    // el update, así la fecha en que se cobró de verdad queda intacta.
    expect(datos).toContain('export async function actualizarCobro')
    expect(datos).toMatch(/update\(\{\s*monto: entrada\.monto,\s*comprobante/)
    // El archivo sigue subiendo al mismo prefijo `comprobantes/` del acuerdo.
    expect(datos).toContain('comprobantes/${acuerdoId}/')
  })

  it('el calendario no esconde las cuotas de un acuerdo vencido', () => {
    // Una cuota sin cobrar de un contrato YA TERMINADO sigue siendo deuda:
    // el filtro de vigencia la escondía y el Auditor nunca podía cobrarla
    // (ni la tarjeta «cuentas pendientes» la contaba). Sólo la baja lógica
    // queda afuera.
    expect(calendario).not.toMatch(/if \(!vigente\(/)
    expect(calendario).toContain('if (a.activo === false) continue')
  })

  it('el Historial ofrece cobrar, con las cuotas del cronograma', () => {
    // La otra puerta del Auditor: botón «Cobrar» en la fila, tras la misma
    // `puedeCobrar` que el calendario. La tabla de acuerdos (la vista que
    // se fue) era la que lo tenía; el botón se mudó con la gestión.
    const historial = fuente('../pages/acuerdos/HistorialAcuerdos.tsx')
    expect(historial).toContain('Cobrar')
    expect(historial).toContain('onCobrar(')
    expect(historial).toContain('pendientes.length')
    // El modal y el registro siguen en el padre, con la MISMA función.
    expect(pagina).toContain('abrirCobro')
    expect(pagina).toContain('pendientesDe')
    // Las cuotas salen del MISMO cronograma que el calendario (pendientesDe
    // llama a fechasDeCobro con los días de corte) y sólo las sin pagar.
    expect(pagina).toContain('registrarCobro({')
  })

  it('la gestión de acuerdos vive en el Historial, no en una vista aparte', () => {
    const historial = fuente('../pages/acuerdos/HistorialAcuerdos.tsx')
    // La fila ofrece editar, dar de baja, eliminar y ver el contrato…
    expect(historial).toContain('onEditar(')
    expect(historial).toContain('onBajar(')
    expect(historial).toContain('onEliminar(')
    expect(historial).toContain('onVerContrato(')
    // …y el padre los cablea a los MISMOS modales y confirmadores de siempre.
    expect(pagina).toContain('onEditar={(a) => abrirAcuerdo(a)}')
    expect(pagina).toContain('onBajar={(a) => setABorrarAcuerdo(a)}')
    expect(pagina).toContain('onEliminar={(a) => setAEliminar(a)}')
    // El alta: el botón «Nuevo acuerdo» de la cabecera sólo se ofrece
    // parado en el Historial (antes era en todas las vistas menos Planos).
    expect(pagina).toContain("puedeGestionar && vista === 'historial'")
    // La vista lista ya no existe: ni su rama ni su ruta.
    expect(pagina).not.toContain("vista === 'acuerdos'")
    expect(pagina).not.toContain("acuerdos: '/acuerdos/acuerdos'")
  })
})

describe('acuerdos comerciales · el dashboard', () => {
  const dashboard = fuente('../pages/acuerdos/DashboardAcuerdos.tsx')
  const pagina = fuente('../pages/acuerdos/AcuerdosComerciales.tsx')
  const selector = fuente('../pages/acuerdos/SelectorRango.tsx')
  const consola = fuente('../components/layouts/ConsoleLayout.tsx')

  it('una tarjeta de la fila cuenta los acuerdos sin contrato adjunto', () => {
    expect(dashboard).toContain('Acuerdos sin contrato adjunto')
    // Cuenta TODOS los acuerdos sin `contrato` (también los de baja), no
    // sólo los vigentes: si el papel nunca se subió, sigue sin estar.
    expect(dashboard).toContain('acuerdos.filter((a) => !a.contrato)')
    // Y la fila pasó de cuatro a cinco columnas para que no quede suelta.
    expect(dashboard).toContain('lg:grid-cols-5')
  })

  it('el filtro de la barra es un rango Desde – Hasta, no un mes', () => {
    // La píldora con su panel: tramos rápidos + los dos campos de fecha.
    expect(pagina).toContain('SelectorRango')
    expect(selector).toContain('type="date"')
    expect(selector).toContain('Mes pasado')
    expect(selector).toContain('Últimos 30 días')
    expect(selector).not.toContain('type="month"')
    // Y el dashboard recibe los dos extremos.
    expect(dashboard).toContain('desde: string')
    expect(dashboard).toContain('hasta: string')
    // La píldora se cuelga en la ZONA CENTRAL de la barra (no en la de
    // acciones), que existe en el ConsoleLayout: así no desborda la barra
    // y el rango queda centrado.
    expect(pagina).toContain('destino="centro-cabecera"')
    expect(consola).toContain('id="centro-cabecera"')
  })

  it('«Por cobrar» suma las cuotas SIN cobrar del rango, vencidos incluidos', () => {
    expect(dashboard).toContain('Por cobrar (periodo)')
    // Sólo las fechas de cobro dentro del rango…
    expect(dashboard).toContain('fecha < desde || fecha > hasta')
    // …que todavía no tengan cobro registrado, con el MISMO cronograma
    // que el calendario (días de corte incluidos).
    expect(dashboard).toContain('cobradas.has')
    expect(dashboard).toContain('fechasDeCobro(')
    // No es «lo vigente»: la baja lógica es lo único que queda afuera.
    expect(dashboard).toContain('if (a.activo === false) continue')
  })
})

describe('acuerdos comerciales · el detalle del proveedor', () => {
  const pagina = fuente('../pages/acuerdos/AcuerdosComerciales.tsx')
  const detalle = fuente('../pages/acuerdos/DetalleProveedor.tsx')
  const consola = fuente('../components/layouts/ConsoleLayout.tsx')

  it('tiene su propia URL y se abre desde la fila de la lista', () => {
    // La ruta lleva el `:id`, así que no puede ser una entrada del mapa de
    // vistas: se resuelve con su propia expresión regular.
    expect(pagina).toContain('RUTA_PROVEEDOR = /^\\/acuerdos\\/proveedores\\/([^/]+)$/')
    expect(pagina).toContain("if (RUTA_PROVEEDOR.test(pathname)) return 'proveedor'")
    // La fila entera navega (y el nombre es un enlace tabulable).
    expect(pagina).toContain('navigate(`/acuerdos/proveedores/${p.id}`)')
    expect(pagina).toContain('to={`/acuerdos/proveedores/${p.id}`}')
    // La barra superior tampoco puede usar el mapa: se resuelve por prefijo.
    expect(consola).toContain("pathname.startsWith('/acuerdos/proveedores/')")
    expect(consola).toContain("'Detalle del proveedor'")
  })

  it('es un panel completo y trae la morosidad a la vista', () => {
    // Las seis cifras de cabecera y el medidor de anillos.
    for (const cifra of ['Contratos', 'Valor negociado', 'Recaudado', 'Por cobrar', 'En mora', 'Cumplimiento']) {
      expect(detalle, cifra).toContain(cifra)
    }
    expect(detalle).toContain('MedidorMes')
    // La morosidad con su propio bloque: cuotas, atraso y el total.
    expect(detalle).toContain('Morosidad')
    expect(detalle).toContain('diasDeAtraso(')
    // Mismo cronograma y mismas reglas que el resto del módulo.
    expect(detalle).toContain('fechasDeCobro(')
    expect(detalle).toContain('if (a.activo === false) continue')
    // Sólo lectura: crear, editar y cobrar siguen en el Historial.
    expect(detalle).not.toContain('guardarAcuerdo')
    expect(detalle).not.toContain('registrarCobro(')
    expect(detalle).toContain('Volver a proveedores')
  })

  it('las tarjetas de «Por cobrar» y «En mora» abren la lista de pendientes', () => {
    expect(detalle).toContain('<PendientesProveedor')
    expect(detalle).toContain("onClick={() => setPendientes('todos')}")
    expect(detalle).toContain("onClick={() => setPendientes('atrasados')}")
    // El cobro de una cuota concreta baja al modal del padre con ESA fecha.
    expect(pagina).toContain('onCobrar={(a, fecha) => abrirCobro(a, fecha)}')

    const pendientes = fuente('../pages/acuerdos/PendientesProveedor.tsx')
    // LA REGLA vive en el detalle, que es quien arma la lista: entra sólo lo
    // exigible (fecha <= hoy, sin cobro y sin baja lógica)…
    expect(detalle).toContain('c.fecha <= hoy')
    // …y lo FUTURO queda afuera, pero contado para el pie del modal.
    expect(detalle).toContain('c.fecha > hoy')
    expect(pendientes).toContain('cuota futura')
    // El modal sólo lo pinta, con la misma regla de mora del Calendario.
    expect(pendientes).toContain('enMora(c.fecha, false, hoy)')
    expect(pendientes).toContain('Vence hoy')
    // Sólo el Auditor ve el botón de cobrar.
    expect(pendientes).toContain('puedeCobrar ?')
    expect(pendientes).toContain('onCobrar(c.acuerdo, c.fecha)')
  })
})

describe('acuerdos comerciales · los PDF que se descargan', () => {
  const pagina = fuente('../pages/acuerdos/AcuerdosComerciales.tsx')
  const historial = fuente('../pages/acuerdos/HistorialAcuerdos.tsx')
  const detalle = fuente('../pages/acuerdos/DetalleProveedor.tsx')
  const modal = fuente('../pages/acuerdos/PendientesProveedor.tsx')
  const pdf = fuente('../lib/pdf/acuerdos.ts')

  it('el contrato se arma solo y se baja desde el Historial y desde el detalle', () => {
    // El padre arma los datos (él tiene proveedor, sucursal y tipo) y baja.
    expect(pagina).toContain('datosDeContrato(')
    expect(pagina).toContain('descargarContratoAcuerdo(')
    // Las DOS ventanas de gestión lo ofrecen en su fila.
    expect(historial).toContain('onDescargarContrato')
    expect(historial).toContain('Descargar contrato (PDF)')
    expect(detalle).toContain('onDescargarContrato')
    expect(detalle).toContain('Descargar contrato (PDF)')
    // Y el PDF se escribe con los mismos datos que la app.
    expect(pdf).toContain('fechasDeCobro(')
    expect(pdf).toContain('Contrato de arrendamiento de espacio comercial')
    expect(pdf).toContain('SUPERMERCADOS LUXOR')
    expect(pdf).toContain('4. CRONOGRAMA DE PAGOS.')
    expect(pdf).toContain('(Firma)')
  })

  it('la relación de pendientes baja desde el modal, con el alcance que se está mirando', () => {
    expect(modal).toContain('Descargar relación (PDF)')
    expect(modal).toContain('descargarRelacionPendientes(')
    // Si el filtro está en atrasadas, el papel baja atrasadas.
    expect(modal).toContain("alcance: soloAtrasadas ? 'atrasadas' : 'todas'")
    expect(pdf).toContain('Relacion de pendientes por cobrar')
    expect(pdf).toContain('Total exigible')
  })
})

describe('acuerdos comerciales · el bloque en el esquema', () => {
  it('existe, con sus tablas, sus tres funciones de permiso y el bucket', () => {
    const sql = bloqueSql('acuerdos-comerciales.sql')

    for (const tabla of [
      'acuerdo_tipo_espacio',
      'acuerdo_catalogo',
      'acuerdo_proveedor',
      'acuerdo_plano',
      'acuerdo_espacio',
      'acuerdo_comercial',
      'acuerdo_cobro'
    ]) {
      expect(sql).toContain(`create table if not exists public.${tabla}`)
    }

    expect(sql).toContain('create or replace function public.es_coordinador_acu()')
    expect(sql).toContain('create or replace function public.es_aud_ex()')
    expect(sql).toContain('create or replace function public.puede_ver_acuerdos()')
    expect(sql).toContain("values ('acuerdos', 'acuerdos', false)")

    // Los checks de rol de los dos roles nuevos.
    expect(sql).toContain("'COOR_ACU','AUD_EX'")
  })
})

describe('acuerdos comerciales · la importación del archivo', () => {
  const consola = fuente('../components/layouts/ConsoleLayout.tsx')
  const pagina = fuente('../pages/acuerdos/AcuerdosComerciales.tsx')
  const pantalla = fuente('../pages/acuerdos/ImportarEspacios.tsx')
  const datos = fuente('./data/acuerdos.ts')
  const sql = bloqueSql('acuerdos-comerciales.sql')

  it('la vista existe, con su ruta, su título y su enlace en el menú', () => {
    expect(pagina).toContain("importar: '/acuerdos/importar'")
    expect(pagina).toContain("vista === 'importar'")
    expect(pagina).toContain('<ImportarEspacios')
    expect(consola).toContain("'/acuerdos/importar': {")

    // El enlace es del COORDINADOR: ni el Líder ni el Auditor lo ven (el
    // mismo que puede escribir en la tabla, según la RLS).
    const item = /to: '\/acuerdos\/importar'[\s\S]{0,200}roles: \[([^\]]+)\]/.exec(consola)
    expect(item).toBeTruthy()
    expect(item![1]).toContain("'COOR_ACU'")
    expect(item![1]).not.toContain("'LIDER'")
    expect(item![1]).not.toContain("'AUD_EX'")
  })

  it('la pantalla va en DOS pasos: primero lee y muestra, después escribe', () => {
    expect(pantalla).toContain('type="file"')
    // Paso 1: lee el archivo y lo casa, sin tocar la base.
    expect(pantalla).toContain('prepararImportacion')
    expect(pantalla).toContain('Esto es lo que trae')
    // Paso 2: recién ahí se manda a la base.
    expect(pantalla).toContain('importarEspaciosDelXlsx')
    expect(pantalla).toContain('Importar ')
    // Sin permiso no hay carga.
    expect(pantalla).toContain('puedeGestionar')
    expect(pantalla).toContain('Sólo el Coordinador importa')
  })

  it('la capa de datos usa las DOS RPC de la importación', () => {
    expect(datos).toContain("rpc('ver_sucursales_acuerdos')")
    expect(datos).toContain("rpc('importar_espacios_acuerdos'")
    expect(datos).toContain('export async function listarEspaciosExistentes')
    // El `shop_id` viaja con la sucursal: es con lo que se casa el archivo.
    expect(datos).toContain('shop_id: string | null')
    // La lista vieja (sin número de tienda) ya no le sirve a este módulo.
    expect(datos).not.toContain("rpc('ver_sucursales_menu')")
  })

  it('la base tiene las columnas nuevas, la siembra y las dos funciones', () => {
    expect(sql).toContain('add column if not exists categoria text')
    expect(sql).toContain('add column if not exists clase text')
    // Los tres tipos que trae el archivo.
    expect(sql).toContain("('Redes sociales'), ('Espacios adicionales'), ('Encarte')")
    expect(sql).toContain('create or replace function public.ver_sucursales_acuerdos()')
    expect(sql).toContain('create or replace function public.importar_espacios_acuerdos(p_filas jsonb)')
    // En un espacio que ya existía se actualizan los datos…
    expect(sql).toMatch(/on conflict \(sucursal_id, codigo\) do update\s+set/)
    // …y NO la posición del plano: eso es del usuario, no del archivo.
    expect(sql).not.toMatch(/on conflict \(sucursal_id, codigo\) do update\s+set[^;]*\bx = excluded\b/)
    expect(sql).toMatch(/on conflict \(sucursal_id, codigo\) do update\s+set[^;]*updated_at = now\(\)/)
  })
})

describe('acuerdos comerciales · el plano en PDF', () => {
  const pantalla = fuente('../pages/acuerdos/PlanoAcuerdos.tsx')
  const datos = fuente('./data/acuerdos.ts')
  const conversor = fuente('./pdfPlano.ts')
  const vite = fuente('../../vite.config.ts')

  it('la pantalla acepta PDF e imagen, y mientras convierte lo dice', () => {
    expect(pantalla).toContain('accept="image/*,.pdf,application/pdf"')
    expect(pantalla).toContain('se convierte solo')
    // La conversión tarda más que una subida: el botón no se queda mudo.
    expect(pantalla).toContain('setSubiendo(true)')
    expect(pantalla).toContain('Procesando…')
  })

  it('la capa convierte el PDF ANTES de subir: al bucket llega una imagen', () => {
    expect(datos).toContain("file.type === 'application/pdf' ? await pdfAPrimeraImagen(file) : file")
    expect(datos).toContain("import { pdfAPrimeraImagen } from '../pdfPlano'")
    // La extensión sale del ARCHIVO QUE SE SUBE, que ya es un bitmap.
    expect(datos).toMatch(/const aSubir =[\s\S]{0,140}const ext = extension\(aSubir\)/)
  })

  it('pdf.js se carga DIFERIDO y sus datos quedan fuera del precaché', () => {
    // Sólo quien convierte un PDF paga la librería y su worker.
    expect(conversor).toContain("import('pdfjs-dist')")
    expect(conversor).toContain("import('pdfjs-dist/build/pdf.worker.min.mjs?url')")
    // Fuentes, mapas y códecs (~3 MB) no pesan en la instalación del SW.
    expect(conversor).toContain('pdfjs/')
    expect(vite).toContain("'**/pdfjs/**'")
  })
})
