/**
 * Integración del control de versiones. La lógica pura ya está cubierta en
 * `version.test.ts` y `subida.test.ts`; acá se comprueba que las piezas queden
 * enganchadas donde importan (build, service worker, base local, perfil).
 */

import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

function fuente(rel: string): string {
  return readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8')
}

const db = fuente('./offline/db.ts')
const restore = fuente('./restore.ts')
const vite = fuente('../../vite.config.ts')
const version = fuente('./version.ts')
const versionCtx = fuente('../context/VersionContext.tsx')
const card = fuente('../components/VersionApp.tsx')
const main = fuente('../main.tsx')

describe('guardado local · higiene al cambiar de versión', () => {
  it('el upgrade de la base nunca borra la cola, los borradores ni las fotos', () => {
    const upgrade = db.slice(db.indexOf('upgrade(db, oldVersion)'), db.indexOf('export async function cerrarDB()'))
    // Solo el catálogo cacheado puede quedar incompatible con el código nuevo.
    expect(upgrade).toContain("db.deleteObjectStore('cache')")
    expect(upgrade).not.toContain("deleteObjectStore('queue')")
    expect(upgrade).not.toContain("deleteObjectStore('drafts')")
    expect(upgrade).not.toContain("deleteObjectStore('photos')")
  })

  it('tiene las piezas que necesita "Restaurar app"', () => {
    expect(db).toContain('export async function cerrarDB()')
    expect(db).toContain('export async function limpiarCacheCatalogo()')
    expect(db).toContain('export async function resumenAlmacenamiento()')
  })
})

describe('restaurar app', () => {
  it('borra service worker, cachés y base local, pero no la sesión', () => {
    expect(restore).toContain('navigator.serviceWorker?.getRegistrations?.()')
    expect(restore).toContain('r.unregister()')
    expect(restore).toContain('caches.delete(k)')
    expect(restore).toContain("indexedDB.deleteDatabase('evaluxor-db')")
    // Cierra la conexión antes de borrar, o el navegador la bloquea.
    expect(restore).toContain('await cerrarDB()')
    // Solo toca claves propias de la app: la sesión de Supabase queda viva.
    expect(restore).toContain('k.startsWith(PREFIJO_PROPIO)')
    expect(restore).not.toContain('localStorage.clear()')
  })

  it('informa si queda trabajo sin subir antes de borrar nada', () => {
    expect(restore).toContain('export async function hayTrabajoSinSubir()')
    expect(restore).toContain('r.cola > 0 || r.borradores > 0')
  })
})

describe('identidad del build', () => {
  it('el build publica su identidad en /version.json y la inyecta en el bundle', () => {
    expect(vite).toContain('__APP_VERSION__: JSON.stringify(build.version)')
    expect(vite).toContain('__BUILD_ID__: JSON.stringify(build.buildId)')
    expect(vite).toContain("fileName: 'version.json'")
    // El id de build ordena por fecha y termina con el commit corto de git.
    expect(vite).toContain('git rev-parse --short HEAD')
  })

  it('el service worker no precachea /version.json (si lo cacheara, nunca se vería el deploy nuevo)', () => {
    const glob = vite.slice(vite.indexOf('globPatterns'), vite.indexOf('navigateFallback'))
    expect(glob).not.toContain('json')
  })

  it('consulta version.json sin caché', () => {
    expect(version).toContain('`/version.json?t=${Date.now()}`')
    expect(version).toContain("cache: 'no-store'")
  })
})

describe('actualización de versión', () => {
  it('solo se actualiza sola si no hay pendientes ni evaluación en curso', () => {
    expect(versionCtx).toContain('pendientes === 0 && !trabajando')
    expect(versionCtx).toContain('esPantallaDeTrabajo(pathname)')
  })

  it('pregunta la versión al abrir, al volver a la app y cada 10 minutos', () => {
    expect(versionCtx).toContain('INTERVALO_CHECQUEO = 10 * 60_000')
    expect(versionCtx).toContain("document.addEventListener('visibilitychange', alVolver)")
  })

  it('en cada chequeo le pide al navegador que revalide el service worker', () => {
    // EL ARREGLO del «tengo que dar Ctrl+Shift+R a cada rato»: el worker sirve
    // el index.html desde SU precaché, así que mientras no se actualice la
    // pantalla queda en la build vieja — y el único salto que lo pisa es el
    // hard reload. La validación sale en cada chequeo de versión (al abrir,
    // al volver a la pestaña y cada 10 minutos) en vez de esperar a la
    // próxima navegación o a las 24 h que el navegador se guarda la comprobación.
    expect(version).toContain('export function pedirActualizacionDelSw')
    expect(version).toContain('r.update()')
    expect(versionCtx).toContain('pedirActualizacionDelSw()')
    // Corre en el MISMO effect que la versión: abrir, visibilitychange e intervalo.
    expect(versionCtx).toMatch(/const chequear = useCallback\(async \(\) => \{[\s\S]{0,600}pedirActualizacionDelSw\(\)/)
  })

  it('en desarrollo no registra ningún service worker y borra el que haya viejo', () => {
    // `vite-plugin-pwa` está apagado en dev (no genera sw.js): el único
    // worker en el origen es uno VIEJO y ése sirve su precaché, dejando la
    // pantalla en una build que ya no existe hasta el hard reload.
    expect(main).toContain('import.meta.env.DEV')
    expect(version).toContain('export async function borrarServiceWorkersViejos')
    expect(version).toContain('r.unregister()')
    expect(main).toContain('borrarServiceWorkersViejos()')
    // En producción sigue registrándose el de siempre, con el aviso a la app.
    expect(main).toContain('registerSW({ immediate: true, onNeedReload: swNuevoListo })')
  })

  it('el HTML, el sw.js y version.json nunca se guardan en caché (FTP a cPanel)', () => {
    // El otro camino de despliegue no manda headers: sin esto el navegador
    // aplica su heurística y se queda con el index.html viejo.
    const htaccess = fuente('../../public/.htaccess')
    expect(htaccess).toContain('^(index\\.html|sw\\.js|version\\.json|manifest\\.webmanifest)$')
    expect(htaccess).toContain('no-cache, no-store, must-revalidate')
    // Y los archivos con hash en el nombre sí se guardan (no rompen updates).
    expect(htaccess).toContain('public, max-age=604800')
  })

  it('el plugin PWA no recarga por su cuenta: avisa y decide VersionContext', () => {
    // En modo autoUpdate el plugin recarga SOLO y sin mirar nada (ni la
    // evaluación en curso ni la cola); con onNeedReload sólo AVISA y la
    // decisión (y sus reglas) quedan en un solo lugar.
    expect(main).toContain('onNeedReload: swNuevoListo')
    expect(version).toContain('export function swNuevoListo')
    expect(versionCtx).toContain('alActivarseElSwNuevo(')
    // Las MISMAS reglas del cartel: nada subiendo y no en plena evaluación.
    expect(versionCtx).toMatch(
      /alActivarseElSwNuevo\(\(\) =>[\s\S]{0,400}actualizando \|\| descartada \|\| trabajando \|\| pendientes > 0/
    )
  })

  it('espera al worker nuevo de verdad: sin el tope ciego de 4 s', () => {
    // El tope viejo de 4 s recargaba antes de que terminara el precacheo en
    // una conexión lenta: la recarga servía la build VIEJA, el cartel de
    // versión volvía y había que darle «Actualizar» dos veces.
    expect(versionCtx).not.toContain('setTimeout(fin, 4000)')
    expect(versionCtx).toContain("sw.state === 'activated'")
    // Con el cartel mostrando «Actualizando…», la espera máxima es de un minuto.
    expect(versionCtx).toContain('60_000')
    // Sin worker nuevo (ya está activo), la recarga es inmediata.
    expect(versionCtx).toContain('Sin worker nuevo')
  })

  it('limpia el catálogo cacheado antes de recargar, sin tocar borradores ni cola', () => {
    expect(versionCtx).toContain('await limpiarCacheCatalogo()')
    expect(db).toMatch(/export async function limpiarCacheCatalogo\(\)[\s\S]{0,200}delete\('cache', 'data'\)/)
    const limpiar = db.slice(db.indexOf('export async function limpiarCacheCatalogo()'), db.indexOf('export async function resumenAlmacenamiento()'))
    expect(limpiar).not.toContain("delete('drafts'")
    expect(limpiar).not.toContain("delete('queue'")
  })

  it('el cartel pinta por ENCIMA de la barra lateral flotante (z-50 > z-40)', () => {
    // Sin esto, la tarjeta del menú (fixed z-40) le tapaba el ícono y el
    // comienzo del texto: el cartel existía pero no se leía entero.
    expect(versionCtx).toContain('relative z-50')
    // Y la barra lateral sigue siendo z-40: el cartel es el que está arriba.
    expect(fuente('../components/layouts/ConsoleLayout.tsx')).toContain('z-40')
  })

  it('el perfil muestra la build y el botón de restaurar', () => {
    expect(fuente('../pages/PerfilPage.tsx')).toContain('<TarjetaVersionApp />')
    expect(card).toContain('versionCorta()')
    expect(card).toContain('Restaurar app')
    // Avisa antes de borrar si hay algo sin subir.
    expect(card).toContain('Hay avance guardado en este teléfono que todavía no llegó a la nube')
  })
})
