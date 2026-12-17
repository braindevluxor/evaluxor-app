import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import type { Rol } from './lib/types'
import { AuthProvider } from './context/AuthContext'
import { CatalogProvider } from './context/CatalogContext'
import { VersionProvider } from './context/VersionContext'
import { OfflineProvider } from './context/OfflineContext'
import { RequireAuth, RequireRol, RequireSesion, SoloLider } from './components/guards'
import { ConsoleLayout } from './components/layouts/ConsoleLayout'
import { HomeRedirect, PendientePage } from './pages/PendientePage'
import { LoginPage } from './pages/login/LoginPage'
import { RegisterPage } from './pages/login/RegisterPage'
import { PerfilPage } from './pages/PerfilPage'
import { EvaluarHome } from './pages/evaluar/EvaluarHome'
import { EvaluarSucursal } from './pages/evaluar/EvaluarSucursal'
import { EvaluacionDetalle } from './pages/EvaluacionDetalle'
import { EditarConciliacion } from './pages/EditarConciliacion'
import { CargadorPantalla } from './components/ui'
import { AvisoHost } from './components/AvisoHost'
import { ErrorBoundary } from './components/ErrorBoundary'
// El CHASIS de GastoTrack va EAGER (sin lazy): es la cabecera que tiene
// que estar montada aunque el contenido de sus rutas cargue — ver la ruta
// madre `/gastotrack/app` más abajo.
import { GastoTrackLayout } from './pages/gastotrack/GastoTrackLayout'

const EvaluarResumen = lazy(() => import('./pages/evaluar/EvaluarResumen').then((m) => ({ default: m.EvaluarResumen })))
const MisEvaluaciones = lazy(() => import('./pages/evaluar/MisEvaluaciones').then((m) => ({ default: m.MisEvaluaciones })))
const IncidenciasPage = lazy(() => import('./pages/evaluar/IncidenciasPage').then((m) => ({ default: m.IncidenciasPage })))
const DashboardHome = lazy(() => import('./pages/dashboard/DashboardHome').then((m) => ({ default: m.DashboardHome })))
const Historial = lazy(() => import('./pages/dashboard/Historial').then((m) => ({ default: m.Historial })))
const Comparativas = lazy(() => import('./pages/dashboard/Comparativas').then((m) => ({ default: m.Comparativas })))
const ModuloDashboard = lazy(() => import('./pages/dashboard/ModuloDashboard').then((m) => ({ default: m.ModuloDashboard })))
const UnidadesPage = lazy(() => import('./pages/config/Unidades').then((m) => ({ default: m.UnidadesPage })))
const ModulosPage = lazy(() => import('./pages/config/Modulos').then((m) => ({ default: m.ModulosPage })))
const ItemsPage = lazy(() => import('./pages/config/Items').then((m) => ({ default: m.ItemsPage })))
const UsuariosPage = lazy(() => import('./pages/config/Usuarios').then((m) => ({ default: m.UsuariosPage })))
// GASTOTRACK: el registro de gastos con LOGIN PROPIO — sus cuentas no son
// cuentas de EvaLuxor (tabla y RPC propias, ver `gastotrack.sql`), así que
// las dos rutas de la app van FUERA de `RequireAuth`. La administración de
// esos usuarios sí vive en la consola, para el Líder.
const GastoTrackLogin = lazy(() =>
  import('./pages/gastotrack/GastoTrackLogin').then((m) => ({ default: m.GastoTrackLogin }))
)
const GastoTrackApp = lazy(() =>
  import('./pages/gastotrack/GastoTrackApp').then((m) => ({ default: m.GastoTrackApp }))
)
const GastoTrackDashboard = lazy(() =>
  import('./pages/gastotrack/GastoTrackDashboard').then((m) => ({ default: m.GastoTrackDashboard }))
)
const GastoTrackUsuariosPage = lazy(() =>
  import('./pages/config/GastoTrackUsuarios').then((m) => ({ default: m.GastoTrackUsuarios }))
)
// Bonos por desempeño: qué cargos gozan de bono y el pago de los mismos.
const BonosPage = lazy(() => import('./pages/config/Bonos').then((m) => ({ default: m.BonosPage })))
// Tabulador de paquetes: las cifras de Talento Humano por cargo, en BS y
// USD, con la MISMA cerradura que los bonos.
const TabuladorPaquetesPage = lazy(() =>
  import('./pages/config/TabuladorPaquetes').then((m) => ({ default: m.TabuladorPaquetesPage }))
)
// Gran Cosecha: el concurso trimestral de proyectos. Sin `RequireRol` —lo
// crean los trabajadores y lo siguen los jueces— pero con lazy, porque es la
// única pantalla que no entra nadie si no entra a la consola.
const GranCosechaPage = lazy(() => import('./pages/GranCosecha').then((m) => ({ default: m.GranCosechaPage })))

// MÉTRICAS DEV (helpdesk): sólo Líder y DEVELOPER —el menú, la ruta con
// `RequireRol` y la RLS (`es_equipo_dev()`) piden lo mismo—. Las sucursales
// no entran: el tablero lo alimenta el equipo Dev.
const HelpdeskPage = lazy(() =>
  import('./pages/helpdesk/Helpdesk').then((m) => ({ default: m.HelpdeskPage }))
)
// La BITÁCORA de actividad: todo lo que se fue registrando en el módulo,
// agrupado por día. Mismos dos roles que el resto de Métricas Dev.
const BitacoraHelpdeskPage = lazy(() =>
  import('./pages/helpdesk/BitacoraHelpdesk').then((m) => ({ default: m.BitacoraHelpdesk }))
)
// El PLANIFICADOR DE VISITAS: calendario de sucursales comparado contra
// el historial de evaluaciones. Los MISMOS roles que ese historial.
const PlanificadorVisitasPage = lazy(() =>
  import('./pages/visitas/PlanificadorVisitas').then((m) => ({ default: m.PlanificadorVisitas }))
)
// Acuerdos Comerciales: alquiler de espacios del piso de venta. Sólo lo
// entran sus TRES roles (el Líder, que sólo ve).
const AcuerdosPage = lazy(() =>
  import('./pages/acuerdos/AcuerdosComerciales').then((m) => ({ default: m.AcuerdosPage }))
)
// Cierres de indicadores: el corte mensual de un departamento para el pago
// del bono. Los MISMOS dos roles que la RLS (`es_lider() or es_evaluador()`).
const Cierres = lazy(() => import('./pages/Cierres').then((m) => ({ default: m.CierresPage })))
// LEGALES: el control de los casos legales de la empresa con sus
// trabajadores. Los MISMOS dos roles que su RLS (`puede_legales`): el Líder
// y el Gerente de Talento Humano (la casa de los casos legales es RRHH).
const LegalesPage = lazy(() => import('./pages/legales/Legales').then((m) => ({ default: m.LegalesPage })))
// Las OTRAS dos vistas del módulo: el tablero y el calendario de
// audiencias. Mismos dos roles que la lista —la cerradura es del módulo
// entero (`puede_legales()`), no de cada pantalla.
const DashboardLegalesPage = lazy(() =>
  import('./pages/legales/DashboardLegales').then((m) => ({ default: m.DashboardLegales }))
)
const CalendarioLegalesPage = lazy(() =>
  import('./pages/legales/CalendarioLegales').then((m) => ({ default: m.CalendarioLegales }))
)
// La página pública (/gran-cosecha.html) vista desde la consola: sólo el
// Líder la abre —la misma cerradura que su item de menú y su RLS—.
const GranCosechaPagina = lazy(() =>
  import('./pages/GranCosechaPagina').then((m) => ({ default: m.GranCosechaPaginaPage }))
)
// Pantalla de invitado: la conciliación de UNA evaluación para quien no tiene
// cuenta. Va con lazy porque sólo se descarga quien abre el enlace.
const ConciliacionPublica = lazy(() =>
  import('./pages/publico/ConciliacionPublica').then((m) => ({ default: m.ConciliacionPublica }))
)
// La otra de invitado: las fallas por cargo (la bitácora de atención del
// trabajador), también con lazy.
const CargosPublicos = lazy(() =>
  import('./pages/publico/CargosPublicos').then((m) => ({ default: m.CargosPublicos }))
)
// Lo que muestra el QR del PDF de la inspección: detalle público con el
// material visual, sin cuenta. Como las otras pantallas de invitado.
const InspeccionCompartida = lazy(() =>
  import('./pages/publico/InspeccionPublica').then((m) => ({ default: m.InspeccionPublica }))
)
// El menú de cada sucursal: pantalla de CLIENTES que se abre sin sesión
// (el QR de la tienda), igual que los enlaces de invitado.
const MenuPublico = lazy(() =>
  import('./pages/publico/MenuPublico').then((m) => ({ default: m.MenuPublico }))
)
// Su editor: lo usa el encargado (Gerente de Sucursal) o el Líder.
const MenuEditor = lazy(() =>
  import('./pages/MenuEditor').then((m) => ({ default: m.MenuEditorPage }))
)
// Inspección de vehículo (estética + mecánica + gas vehicular): herramienta
// fuera de la evaluación, con fotos, registro local y PDF.
const InspeccionVehiculo = lazy(() =>
  import('./pages/herramientas/InspeccionVehiculo').then((m) => ({ default: m.InspeccionVehiculo }))
)
// Su historial: misma puerta y mismo flujo móvil; de ahí se reabre cualquier
// inspección anterior para regenerar su PDF.
const InspeccionHistorial = lazy(() =>
  import('./pages/herramientas/InspeccionHistorial').then((m) => ({ default: m.InspeccionHistorial }))
)
// Revisión Pre-Entrega: fuera del menú y de las rutas por decisión de producto;
// el módulo (`pages/herramientas/RevisionPreEntrega`) sigue en el repo.

const ROLES_DASHBOARD: Rol[] = ['LIDER', 'GERENTE_S', 'GERENTE_C', 'GERENTE_TH', 'EVALUADOR']

function Susp() {
  // A pantalla completa: si el cargador cubriera sólo una parte, debajo se
  // vería el fondo del documento y el arranque se leía como dos colores.
  return <CargadorPantalla completa />
}

/**
 * `/gran-cosecha` SIN `.html`: la dirección obvia de la cosecha.
 *
 * Quien la tipea espera la PÁGINA PÚBLICA, no la consola — ésa era la
 * confusión entre las dos rutas. El HTML estático vive FUERA del router de
 * React, así que la redirección es una navegación real (`location.replace`):
 * un `<Navigate>` cambiaría sólo el historial y dejaría la SPA pintando en una
 * URL que no le pertenece. La consola del concurso pasó a
 * `/gran-cosecha/proyectos`, junto a sus editors.
 */
function IrALandingGranCosecha() {
  useEffect(() => {
    window.location.replace('/gran-cosecha.html')
  }, [])
  return <Susp />
}

/** Envuelve las rutas en un error boundary que se limpia al navegar: si algo
 *  lanza durante el render de una pantalla, se muestra el fallback en vez de
 *  dejar la app en blanco, y cambiar de ruta reintenta solo. */
function Rutas() {
  const location = useLocation()
  return (
    <ErrorBoundary resetKey={location.pathname}>
      <Suspense fallback={<Susp />}>
        <Routes>
                    <Route path="/" element={<HomeRedirect />} />
                    <Route path="/login" element={<LoginPage />} />
                    <Route path="/registro" element={<RegisterPage />} />
                    {/* Sin `RequireAuth` a propósito: es el enlace que un Líder
                        le pasa al coordinador de inventario para que vea la
                        conciliación sin tener cuenta. La autorización es el
                        token, y sólo da lectura — ver `supabase/compartir-evaluacion.sql`. */}
                    {/* Enlace de INVITADO: la otra pantalla pública, con su
                        propia ruta para no pisar el de conciliación. */}
                    {/* Lo que lleva el QR del PDF de la inspección: el
                        detalle con sus fotos y videos, sin cuenta. */}
                    <Route path="/compartir/inspeccion/:token" element={<InspeccionCompartida />} />
                    <Route path="/compartir/cargos/:token" element={<CargosPublicos />} />
                    <Route path="/compartir/:token" element={<ConciliacionPublica />} />
                    {/* La dirección obvia de la cosecha: manda a la landing
                        pública estática. La consola está adentro del grupo de
                        sesión, en /gran-cosecha/proyectos. */}
                    <Route path="/gran-cosecha" element={<IrALandingGranCosecha />} />
                    {/* El menú de UNA sucursal: la carta que ve el cliente
                        desde su QR. Sin `RequireAuth` a propósito — la
                        autorización es la RPC (`ver_menu_publico`), que
                        devuelve una sucursal o nada. */}
                    <Route path="/menu/:sucursalId" element={<MenuPublico />} />
                    {/* GASTOTRACK: la puerta y el registro, con SU propio
                        login. Sin `RequireAuth` a propósito — la cerradura
                        es el token de `gastotrack_sesion`, y entrar acá no
                        toca ni pide la sesión de Supabase Auth. */}
                    <Route path="/gastotrack" element={<GastoTrackLogin />} />
                    {/* EL CHASIS es una RUTA MADRE: queda montado y al
                        cambiar entre Registro y Dashboard sólo cambia el
                        `<Outlet>` — la barra no desaparece. Va EAGER (sin
                        lazy) y el `Suspense` del contenido vive dentro de
                        él, así que un chunk nuevo también se carga sin
                        tocar la cabecera. */}
                    <Route element={<GastoTrackLayout />}>
                      <Route path="/gastotrack/app" element={<GastoTrackApp />} />
                      <Route path="/gastotrack/dashboard" element={<GastoTrackDashboard />} />
                      {/* GASTOTRACK · USUARIOS: el alta y la gestión de las
                          cuentas del registro de gastos. Vive DENTRO del
                          mini-app —con su pestaña, que sólo pinta el Líder—
                          y la ruta se queda con `SoloLider`: el ADMIN de
                          GastoTrack NO administra usuarios, los administra
                          el LÍDER de EvaLuxor, que es lo mismo que exigen
                          las RPC por servidor (`es_lider()`). */}
                      <Route
                        path="/gastotrack/usuarios"
                        element={<SoloLider><GastoTrackUsuariosPage /></SoloLider>}
                      />
                    </Route>
                    <Route
                      path="/evaluaciones/:evaluacionId"
                      element={
                        <RequireAuth loadingFallback={<CargadorPantalla completa />}>
                          <RequireRol roles={[...ROLES_DASHBOARD, 'EVALUADOR']}>
                            <EvaluacionDetalle />
                          </RequireRol>
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="/evaluaciones/:evaluacionId/conciliacion"
                      element={
                        <RequireAuth>
                          <SoloLider>
                            <EditarConciliacion />
                          </SoloLider>
                        </RequireAuth>
                      }
                    />
                    <Route path="/pendiente" element={<RequireSesion><PendientePage /></RequireSesion>} />

                    <Route
                      path="/evaluar"
                      element={
                        <RequireAuth>
                          <RequireRol roles={['EVALUADOR', 'LIDER']}>
                            <EvaluarHome />
                          </RequireRol>
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="/evaluar/historial"
                      element={
                        <RequireAuth>
                          <RequireRol roles={['EVALUADOR', 'LIDER']}>
                            <MisEvaluaciones />
                          </RequireRol>
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="/evaluar/incidencias"
                      element={
                        <RequireAuth>
                          <RequireRol roles={['EVALUADOR', 'LIDER']}>
                            <IncidenciasPage />
                          </RequireRol>
                        </RequireAuth>
                      }
                    />
                    {/* Inspección de vehículo particular: misma puerta que la
                        evaluación y en el mismo flujo móvil (se llena desde el
                        teléfono), pero sin evaluación detrás — se llena y se
                        imprime. No tiene sucursal: no es de ninguna unidad. */}
                    <Route
                      path="/evaluar/inspeccion-vehiculo"
                      element={
                        <RequireAuth>
                          <RequireRol roles={['EVALUADOR', 'LIDER']}>
                            <InspeccionVehiculo />
                          </RequireRol>
                        </RequireAuth>
                      }
                    />
                    {/* El historial de esas inspecciones: misma puerta. Las
                        filas reabren la herramienta con ?registro=<id>. */}
                    <Route
                      path="/evaluar/inspeccion-vehiculo/historial"
                      element={
                        <RequireAuth>
                          <RequireRol roles={['EVALUADOR', 'LIDER']}>
                            <InspeccionHistorial />
                          </RequireRol>
                        </RequireAuth>
                      }
                    />

                    {/* La herramienta Revisión Pre-Entrega quedó fuera del menú y
                        de las rutas: se rearmará aparte. El código y la tabla
                        siguen intactos, así que volver es reponer este Route. */}
                    {/* El mismo flujo de evaluación, pero sobre un departamento
                        centralizado: la unidad se lee de la ruta. */}
                    <Route
                      path="/evaluar/departamento/:departamentoId"
                      element={
                        <RequireAuth>
                          <RequireRol roles={['EVALUADOR', 'LIDER']}>
                            <EvaluarSucursal />
                          </RequireRol>
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="/evaluar/departamento/:departamentoId/resumen"
                      element={
                        <RequireAuth>
                          <RequireRol roles={['EVALUADOR', 'LIDER']}>
                            <EvaluarResumen />
                          </RequireRol>
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="/evaluar/:sucursalId"
                      element={
                        <RequireAuth>
                          <RequireRol roles={['EVALUADOR', 'LIDER']}>
                            <EvaluarSucursal />
                          </RequireRol>
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="/evaluar/:sucursalId/resumen"
                      element={
                        <RequireAuth>
                          <RequireRol roles={['EVALUADOR', 'LIDER']}>
                            <EvaluarResumen />
                          </RequireRol>
                        </RequireAuth>
                      }
                    />

                    <Route
                      element={
                        <RequireAuth>
                          <ConsoleLayout />
                        </RequireAuth>
                      }
                    >
                      <Route
                        path="/dashboard"
                        element={
                          <RequireRol roles={ROLES_DASHBOARD}>
                            <DashboardHome />
                          </RequireRol>
                        }
                      />
                      <Route
                        path="/dashboard/historial"
                        element={
                          <RequireRol roles={ROLES_DASHBOARD}>
                            <Historial />
                          </RequireRol>
                        }
                      />
                      <Route
                        path="/dashboard/comparativas"
                        element={
                          <RequireRol roles={ROLES_DASHBOARD}>
                            <Comparativas />
                          </RequireRol>
                        }
                      />
                      <Route
                        path="/dashboard/modulo/:moduloId"
                        element={
                          <RequireRol roles={ROLES_DASHBOARD}>
                            <ModuloDashboard />
                          </RequireRol>
                        }
                      />
                      <Route path="/config/unidades" element={<SoloLider><UnidadesPage /></SoloLider>} />
                      {/* Módulos se abre al EVALUADOR en modo consulta: necesita
                          descargar la explicación de cada módulo (PDF de
                          metodología). La escritura la decide la página con
                          `soloLectura` y, de última, el RLS (`modulos_lider` /
                          `items_lider`) bloquea cualquier cambio. */}
                      <Route
                        path="/config/modulos"
                        element={
                          <RequireRol roles={['EVALUADOR', 'LIDER']}>
                            <ModulosPage />
                          </RequireRol>
                        }
                      />
                      <Route path="/config/items" element={<SoloLider><ItemsPage /></SoloLider>} />
                      <Route path="/config/usuarios" element={<SoloLider><UsuariosPage /></SoloLider>} />
                    {/* GASTOTRACK · USUARIOS se mudó al mini-app: esta URL
                        vieja redirige, como la de Acuerdos de arriba. */}
                    <Route
                      path="/config/gastotrack"
                      element={<Navigate to="/gastotrack/usuarios" replace />}
                    />
                      {/* Bonos por desempeño: es manejo de plata de RRHH, así
                          que entran los DOS roles que lo gestionan —LÍDER y
                          GERENTE TH— y el RLS (`puede_bonos`) vuelve a pedir
                          lo mismo desde la base. */}
                      <Route
                        path="/config/bonos"
                        element={
                          <RequireRol roles={['LIDER', 'GERENTE_TH']}>
                            <BonosPage />
                          </RequireRol>
                        }
                      />
                      {/* Tabulador de paquetes: MISMA cerradura que los
                          bonos (ruta + RLS `puede_bonos`), porque también
                          es una cifra de sueldo. Los DOS roles lo editan. */}
                      <Route
                        path="/config/bonos/tabulador"
                        element={
                          <RequireRol roles={['LIDER', 'GERENTE_TH']}>
                            <TabuladorPaquetesPage />
                          </RequireRol>
                        }
                      />
                      {/* La cuenta de cualquiera que haya entrado: por eso no
                          lleva `RequireRol`. Va adentro de la consola para que
                          se vea con su barra y su menú, igual que el resto. */}
                      <Route path="/perfil" element={<PerfilPage />} />
                      {/* MÉTRICAS DEV (antes Mesa de Ayuda): sólo Líder y
                          DEVELOPER —el menú, la ruta y la RLS (`es_equipo_dev`)
                          piden lo mismo—. Las sucursales ya no entran ni
                          reportan: el tablero lo alimenta el equipo Dev. Vive
                          DENTRO de la consola para usar SU barra lateral y su
                          barra superior (ahí cuelga el cambio de vista por
                          PortalCabecera), como cualquier otra pantalla. */}
                      <Route
                        path="/helpdesk"
                        element={
                          <RequireRol roles={['LIDER', 'DEVELOPER']}>
                            <HelpdeskPage />
                          </RequireRol>
                        }
                      />
                      {/* La otra vista de Métricas Dev: su propia ruta (el
                          submenú del lateral enlaza a las dos) y la misma
                          cerradura. */}
                      <Route
                        path="/helpdesk/casos"
                        element={
                          <RequireRol roles={['LIDER', 'DEVELOPER']}>
                            <HelpdeskPage />
                          </RequireRol>
                        }
                      />
                      {/* La BITÁCORA: la tercera vista de Métricas Dev, con
                          la MISMA terna — el candado es del módulo entero
                          (`es_equipo_dev()`), no de cada pantalla. */}
                      <Route
                        path="/helpdesk/bitacora"
                        element={
                          <RequireRol roles={['LIDER', 'DEVELOPER']}>
                            <BitacoraHelpdeskPage />
                          </RequireRol>
                        }
                      />
                      {/* PLANIFICADOR DE VISITAS: los MISMOS roles que el
                          historial de evaluaciones (`ROLES_DASHBOARD`),
                          que es de donde sale lo que se compara cada día. */}
                      <Route
                        path="/visitas"
                        element={
                          <RequireRol roles={ROLES_DASHBOARD}>
                            <PlanificadorVisitasPage />
                          </RequireRol>
                        }
                      />
                      {/* Acuerdos Comerciales: los TRES roles del módulo
                          (el Líder sólo ve) y la RLS vuelve a pedir lo mismo
                          con `puede_ver_acuerdos()`. Cada vista es su propia
                          ruta (el menú lateral enlaza a todas) y así recargar
                          no pierde la pantalla. */}
                      {/* La vista «Acuerdos» (la lista) se fue: el alta y la
                          gestión viven en el Historial, así que la URL vieja
                          manda ahí en vez de dejar un 404 de la SPA. Va ANTES
                          de `/*`, que es la ruta comodín del módulo. */}
                      <Route path="/acuerdos/acuerdos" element={<Navigate to="/acuerdos/historial" replace />} />
                      <Route
                        path="/acuerdos/*"
                        element={
                          <RequireRol roles={['LIDER', 'COOR_ACU', 'AUD_EX']}>
                            <AcuerdosPage />
                          </RequireRol>
                        }
                      />
                      {/* Cierres de indicadores: el corte mensual de un
                          departamento para el pago del bono. La misma terna
                          que la RLS (`es_lider() or es_evaluador()`), y la
                          vista también se puede vetar por persona desde
                          Usuarios (clave `cierres`). */}
                      <Route
                        path="/cierres"
                        element={
                          <RequireRol roles={['LIDER', 'EVALUADOR']}>
                            <Cierres />
                          </RequireRol>
                        }
                      />
                      {/* Legales: los casos de la empresa con sus
                          trabajadores. La misma terna que la RLS
                          (`puede_legales()`), y la vista también se puede
                          vetar por persona desde Usuarios (clave `legales`). */}
                      <Route
                        path="/legales"
                        element={
                          <RequireRol roles={['LIDER', 'GERENTE_TH']}>
                            <LegalesPage />
                          </RequireRol>
                        }
                      />
                      {/* Las OTRAS dos vistas del módulo —tablero y
                          calendario— con la MISMA terna: el candado es de
                          Legales entero (`puede_legales()`), no de cada
                          pantalla, y la clave de veto sigue siendo
                          `legales` (`vistaDeRuta` manda por prefijo). */}
                      <Route
                        path="/legales/dashboard"
                        element={
                          <RequireRol roles={['LIDER', 'GERENTE_TH']}>
                            <DashboardLegalesPage />
                          </RequireRol>
                        }
                      />
                      <Route
                        path="/legales/calendario"
                        element={
                          <RequireRol roles={['LIDER', 'GERENTE_TH']}>
                            <CalendarioLegalesPage />
                          </RequireRol>
                        }
                      />
                      {/* Gran Cosecha es de TODA la empresa MENOS el
                          Gerente de Sucursal: ese rol no ve los proyectos ni
                          por el menú ni por la dirección (RequireRol lo
                          manda a su casa). El resto presenta y mira; el
                          seguimiento lo dan los jueces, que entran por el
                          mismo RLS (`puede_gran_cosecha`) que pide el menú.
                          El grupo ya trae RequireAuth, que es quien manda al
                          SIN_ROL a /pendiente. */}
                      <Route
                        path="/gran-cosecha/proyectos"
                        element={
                          <RequireRol roles={['LIDER', 'EVALUADOR', 'GERENTE_C', 'GERENTE_TH', 'JUEZ']}>
                            <GranCosechaPage />
                          </RequireRol>
                        }
                      />
                      {/* Todo lo que publica /gran-cosecha.html —hero,
                          premios, fotos y las tarjetas de los participantes—:
                          lo edita sólo el Líder (`SoloLider` en la ruta, el
                          item `soloLider` en el menú y la RLS `es_lider()`). */}
                      <Route
                        path="/gran-cosecha/pagina"
                        element={
                          <SoloLider>
                            <GranCosechaPagina />
                          </SoloLider>
                        }
                      />
                      {/* El menú de la sucursal: lo carga y lo modifica el
                          Líder de cualquier tienda. El Gerente de Sucursal
                          y el Analista de costos entran a verlo en SÓLO
                          LECTURA —la RLS (`menu_productos_gestion`) escribe
                          sólo con `es_lider()`—. */}
                      <Route
                        path="/menu-editor"
                        element={
                          <RequireRol roles={['LIDER', 'GERENTE_S', 'ANALITICS_COST']}>
                            <MenuEditor />
                          </RequireRol>
                        }
                      />
                    </Route>

                    <Route path="*" element={<HomeRedirect />} />
                  </Routes>
      </Suspense>
    </ErrorBoundary>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <OfflineProvider>
          <CatalogProvider>
            {/* Versión: avisa (o actualiza sola) cuando hay una build nueva en
                el servidor, sin cortar a quien está evaluando. */}
            <VersionProvider>
              <Rutas />
              {/* El cartel flotante de confirmaciones va fuera de las rutas:
                  cambia de pantalla no debe apagar lo que se está avisando. */}
              <AvisoHost />
            </VersionProvider>
          </CatalogProvider>
        </OfflineProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
