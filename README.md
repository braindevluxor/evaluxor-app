# EvaLuxor — Evaluaciones 360 de Supermercados

PWA responsive en 2 vistas:

- **Móvil** (`/evaluar`): el evaluador completa evaluaciones in-situ, con **soporte offline** (borradores y fotos en IndexedDB; se sincronizan al recuperar conexión).
- **Escritorio** (`/dashboard`): indicadores de gestión para gerentes (KPIs, ranking de sucursales, evolución mensual, matriz módulo×sucursal, fotos recientes y comparativas).

## Stack

Vite + React 19 + TypeScript, Tailwind CSS (color primario azul oscuro `#0B2545`), Supabase (Auth, Postgres + RLS, Storage), Recharts, IndexedDB (`idb`) para offline, `vite-plugin-pwa`.

## Roles

| Rol | Describe |
|---|---|
| `LIDER` | Gestiona usuarios, sucursales, módulos/ítems, asignaciones, los bonos por desempeño y ve el dashboard global. **Borra fotos de una evaluación desde su vista de detalle** (la papelera en cada miniatura, siempre con confirmación): sale el path de `respuestas.valor`, la fila de `fotos` y el archivo del bucket — RLS `fotos_delete` + `evidencias_delete`, sólo Líder; el resto de los roles ve la galería de sólo lectura. |
| `EVALUADOR` | Evalúa solo las sucursales asignadas, con la vista móvil, y **aperturar evaluaciones** desde el Historial de Resultados (crear la programada o la de hoy, en cualquier unidad; abrirla, reabrirla, cerrarla o borrarla sigue siendo del Líder — RLS `evaluaciones_insert`). |
| `GERENTE_S` | Gerente de sucursal: ve sólo los resultados de su sucursal, consulta el menú de su tienda en **sólo lectura** (lo edita el Líder), no entra a los proyectos de Gran Cosecha y en la Mesa de Ayuda su dashboard es **sólo de su tienda** (sin el gráfico que compara sucursales). |
| `GERENTE_C` | Gerente corporativo: ve todas las sucursales. |
| `GERENTE_TH` | Talento Humano: ve todas las tiendas y gestiona los bonos por desempeño. |
| `DEVELOPER` | Developer: alimenta **Métricas Dev** (antes «Mesa de Ayuda») —crea proyectos y solicitudes, asigna casos, cambia estados y prioridad, escribe notas internas— y administra el equipo de guardia. Su consola es sólo Métricas Dev. Las sucursales **ya no ven ni crean** casos: el tablero lo alimenta el equipo. |
| `COOR_ACU` | Coordinador de Acuerdos: crea y gestiona los acuerdos comerciales —espacios del plano, proveedores, acuerdos y bajas—. Su consola es sólo Acuerdos Comerciales. |
| `AUD_EX` | Auditor de Acuerdos: registra los cobros, sube los comprobantes (PDF o imagen) y marca la mora. Su consola es sólo Acuerdos Comerciales. |

### Accesos por vista del menú (por persona)

El rol sigue dando el **default** —la lista de quién ve qué vive en `ConsoleLayout`, como siempre— y el Líder lo puede cambiar **persona por persona** desde *Configuración → Usuarios* → botón «Accesos al menú»: cada sección queda en **Rol** (sin excepción), **Sí** o **No**.

La decisión se aplica en los tres lugares que importan, todos con la misma regla (`coalesce(excepción, default)`):

- **Menú**: la sección no se pinta y una sección que queda sin enlaces desaparece entera.
- **Ruta**: `ConsoleLayout` manda a casa a quien tiene la vista vetada —es el único punto por donde pasan todas las rutas de la consola— y, si la casa también está vetada, a Configuración, que no es de ninguna sección (así no hay bucle). La otra puerta, `RequireRol` (la de los `roles` de `App.tsx`), mira la MISMA excepción, así que un enlace habilitado por el Líder no rebota en la ruta ni al revés.
- **RLS**: las **cinco** cerraduras con tabla detrás la llaman —`puede_ver_acuerdos` (Comercial), `puede_bonos` (Compensación), `puede_gran_cosecha` (Gran Cosecha), `es_encargado_menu` (Menú de la sucursal) y `puede_editar_items` (Ítems de los módulos)—, así que el veto alcanza los **datos** y no sólo el enlace. Resultados, Soporte y el resto de Gestión se quedan con su RLS actual, que ya es más fino (fila por fila): ahí el veto sólo quita menú y ruta.

**La única que además ESCRIBE**: la fila `config_items` («Ítems de los módulos») no sólo abre menú y ruta, también habilita la tabla `items` y el bucket `modulos-fotos` — es la forma de dejarle **editar los puntos de un módulo** a alguien que no es Líder sin darle el rol entero. Va por separado de `gestion`: si el Líder habilita «Ítems» y vetó «Gestión», manda la más específica.

Los datos viven en `supabase/schema.sql`, bloque `accesos-vistas.sql` (tabla `usuario_vista`, las funciones `puede_ver_vista` y `puede_editar_items`, y dos políticas: **leer** las suyas o todas siendo Líder, **escribir** sólo siendo Líder —nadie se habilita a sí mismo desde el cliente). Se pega en el SQL Editor y es idempotente.

### Flujo de creación de usuarios
1. El **Líder** crea la cuenta desde `/config/usuarios` → **Crear usuario** (nombre opcional + correo + **usuario de acceso** + contraseña + rol + sucursal). La cuenta se crea en el acto: no hay enlace que la persona tenga que abrir.
2. Al terminar, la pantalla muestra las **credenciales** (usuario, correo y contraseña) con su botón de copiar, para mandárselas a esa persona.
3. Esa persona entra con esas credenciales y **cambia su contraseña** cuando quiera desde *Configuración → Cambiar contraseña*.
4. El **login usa el usuario de acceso** (el correo queda como respaldo interno; Supabase resuelve usuario→correo en segundo plano).

> El registro SIN autorización sigue bloqueado en base de datos (trigger `validar_registro`): sólo el Líder crea usuarios. Internamente el alta genera la fila de `invitaciones` que ese trigger exige — la tabla quedó como mecanismo de autorización, no como flujo visible—.

**Congelar / descongelar**: en cada fila de `/config/usuarios`, el botón de la nieve apaga el `activo` del usuario (lo mismo que el checkbox de *Editar usuario*). Un usuario congelado **no puede entrar** —`intento_login` ya no lo encuentra— y **su sesión se cierra en el próximo movimiento** (recarga o refresco de token), que es lo que hace `cargarPerfil` en `AuthContext`. «Descongelar» lo vuelve activo con toda su configuración intacta.

## Bonos por desempeño

Módulo en el menú de la consola (`/config/bonos`), para `LIDER` y `GERENTE_TH`:

- **Cargos**: qué cargos gozan de bono, con su monto, su nota mínima (umbral, 70 por defecto) y su periodicidad (mensual o trimestral, elegida por cargo). Cada fila puede llevar un **nombre a mostrar** opcional —«Gerente de mercado (Tienda tipo A)»— para distinguir cargos iguales; sólo cambia lo que se ve en pantalla, el cruce con la nómina sigue usando el cargo tal cual. Cada cargo acota su **alcance**: sin sucursales marcadas aplica a **todas** con el monto base; marcadas, sólo a **ese conjunto** y cada sucursal puede traer su propio monto (montos distintos por tipo de tienda, sin tocar umbral ni periodicidad). También puede acotarse por **departamento** (la nómina trae `department_name` por persona): «Comprador/a» de Compras no se junta con «Comprador/a» de Servicios Generales. El mismo cargo puede repetirse en otra fila **si sus sucursales no se cruzan** y sus áreas son distintas: si comparten una (o si una es «todas»), el guardado rechaza el alta con el listado de las que chocan. La tabla muestra por cada cargo la cantidad de **ocupantes** (nómina activa de su alcance y departamento) y su **gasto total proyectado** = monto × ocupantes, con su fila de total; el modal repite esa estimación en vivo mientras se arma. Y el modal de ocupantes se abre en **dos pestañas** —**Incluidos** (los que cuentan y cobran) y **Excluidos**—: desde la primera se **excluyen personas puntuales** —«hay 5, pero sólo 3 cobran»—: no cuentan, no generan pago (los pendientes se limpian al regenerar) y desde la segunda se reincorporan con un clic. El mismo modal permite lo contrario: **agregar un ocupante por excepción**, para quien está apoyando o preparándose para ocupar ese cargo y todavía figura con otro en la nómina. Se busca **por cédula (o nombre) entre los trabajadores** ya cargados, se elige en qué sucursal del alcance cobra y queda como ocupante de pleno derecho —cuenta en el conteo, en el gasto proyectado y genera su fila de pago—; si su cargo en la nómina ya coincide con el del bono, la app avisa que no hace falta agregarlo. Cada excepción se quita con un clic (y al quitarla se limpian sus pagos pendientes del cargo). Dos papeles en PDF cierran el ciclo: desde la cabecera de la pestaña, **«Relación para firmar»** descarga la relación **Cargo · Sucursal · Monto** de los cargos activos —una fila por tienda; «Todas las sucursales», las que no tienen alcance— con el renglón de firma de **Presidencia**; y cada ocupante por excepción lleva un ícono de impresión en el modal que descarga su **autorización** —persona, cargo que figura en la nómina, tienda, monto y firmas de Presidencia y ocupante—, como soporte del permiso.
- **Pagos**: por período, se generan las filas con la nómina **actual** de las sucursales (API de trabajadores, sólo personas activas —«Nuevo ingreso» cuenta, «Retirado» no—) y después se carga la nota de cada persona **a mano**. La regla: por debajo del umbral no se paga nada (69 o menos con umbral 70); desde el umbral en adelante se paga el porcentaje obtenido, es decir `monto × nota / 100`.

Los datos viven en `supabase/schema.sql`, bloque `bonos.sql` (tablas `bonos_cargo`, `bonos_cargo_sucursal` y `bonos_pago`, con RLS sobre la función `puede_bonos`): hay que pegarlo en el SQL Editor de Supabase una vez. Es idempotente, se puede volver a correr.

**Nómina espejo**: los ocupantes se leen de la tabla `trabajadores_nomina` —el registro **crudo** de la API, porque la normalización (activo, área, estado) vive sólo en el cliente—, que refresca la Edge Function `actualizar-nomina` todos los días a las 05:00 con `pg_cron` + `pg_net`. Si la tabla está vacía (o el bloque no está aplicado) la app cae a la API en vivo, y la pantalla avisa de dónde salió la nómina, cuánto hace que se actualizó y ofrece «Actualizar ahora». Si una tienda no responde, **sus filas no se borran**: se queda el último estado bueno. Para programarlo: habilitar `pg_cron` y `pg_net` (Database → Extensions), desplegar la función, aplicar el bloque `nomina-trabajadores.sql`, cargar la configuración y llamar `select public.programar_nomina_cron();` (el detalle está en la cabecera del bloque).

## Cierres de indicadores

Corte **mensual** de los indicadores de un departamento para el pago del bono: ruta `/cierres`, sección **Cierres** del menú lateral, para `LIDER` y `EVALUADOR` — los mismos dos que la RLS (`es_lider() or es_evaluador()`), y se puede vetar por persona desde Usuarios como cualquier otra sección.

**La regla**: cada indicador tiene un **peso** (los del departamento suman **100**) y un **objetivo** (% mínimo para aprobar); el % alcanzado se **declara a mano**, punto por punto. Un punto **aprueba** cuando su % declarado llega a su objetivo y la **nota = suma de los pesos de los puntos aprobados**. Los puntos marcados como **proporcional** (columna `proporcional` de `cierre_indicador`) aportan **peso × %/100** en vez del peso completo —un peso 9 con 85% aporta 7,65— y sólo si llegan al objetivo (si no, 0); el resto sigue con la regla binaria. La misma regla vive en los DOS lados: `cerrar_indicadores` (la base) y `notaDeCierre` (la pantalla).

**Banda en vez de objetivo**: un punto puede aprobar por caer **DENTRO de una banda** (`banda_min`–`banda_max`) en vez de por el objetivo mínimo —así funciona **Rentabilidad** de Importados—. Tres detalles: la banda sólo aplica si están cargados **los dos extremos** (con uno sólo manda el objetivo, para que un dato a medias no deje al punto sin forma de aprobar), se carga desde **«Pesos y objetivos»** sólo en los puntos **declarados a mano** (la fuente `MANUAL`, con su propio badge) y la regla está en UN solo lugar, `alcanzaElPunto` de `data/cierres.ts`, que usan tanto la pantalla como `cerrar_indicadores` — si los dos lados divergieran, la nota del cierre no sería la que muestra la pantalla.

**Los dos puntos de conciliación no se declaran a mano**: el de Inventario —*Conciliación del inventario por sucursal en el período evaluado*— y el de devoluciones —*Conciliación de devoluciones por sucursal*— se calculan solos, con el **promedio del Total de conciliación** (`Match / Total SKU × 100`) de **su ítem** —el primero, *«Muestra de conciliación del inventario "No Perecedero"»*; el segundo, *«Devoluciones»*—, ambos del módulo *Movimientos del Inventario en sucursal*, en **todas las evaluaciones cuya fecha cae en el período** (`cierre_promedios`, SECURITY DEFINER: el número es el mismo para quien lo cierra, aunque la RLS de evaluaciones le muestre sólo las suyas). En pantalla aparecen con el badge **«Automático»**, con cuántas evaluaciones promediaron; si no hay evaluaciones o el módulo/ítem no está en el catálogo, lo dicen y el punto queda sin declarar —no se cierra—. Los campos `modulo` e `item` del catálogo son los que apuntan a cada ítem. Con **`item` vacío** el punto apunta al **módulo entero**: en vez de promediar un ítem, promedia la columna **`puntuacion`** de las evaluaciones de los **departamentos** a los que ese módulo está asignado (`departamento_modulos`) y caen en el período —es el caso de *Evaluación del CENDIS de importados*, que no es un ítem sino el módulo *Evaluación CENDIS Importados* que contesta el departamento Importados. Su botón **«Detalles»** abre una tabla **con una columna por ÍTEM del módulo** (en su orden, sólo los que tienen datos en el período) en vez de las de SKU, con el % que sacó cada uno en cada unidad; la columna **Módulo** es el puntaje del punto.

**El tercero automático es distinto**: *Gestión de botes* sale de un ítem **Cumple / No cumple** —*«Botes registrados»*, del mismo módulo— y cuenta **las evaluaciones donde cumple**: N = las que tienen datos del ítem y el % = las que cumplen / N (una sin respuesta no es «no cumple», es evaluación sin datos y no entra en N). Paga **proporcional** con **objetivo 70**: con 85% y peso 9 aporta 7,65. Como no hay SKU que desglosar, su despliegue **no pinta las columnas de SKU** y la de % se llama «% que cumple» — es `tipo_item` el que le dice a la pantalla qué mostrar.

El punto además se **despliega** (botón «Detalles») y muestra **el listado de sucursales con su % de conciliación**, de la que más concilió a la que menos, con su «aprueba / no aprueba» contra el objetivo. Arriba va el **Total del período**, que es **el promedio simple de esa lista**: cada sucursal pesa lo mismo, aunque tenga una evaluación o cinco (no es el promedio de las evaluaciones individuales). **Sólo cuentan las evaluaciones con información del ítem**: una en blanco o marcada «No aplica» no entra —así, si una tienda tiene dos evaluaciones y sólo una tiene datos, cuenta una—. Las evaluaciones de departamento entran como «Departamento centralizado». Todo sale de la misma RPC, en la misma ida a la base, así que el total y el listado no pueden discordarse.

Cada fila trae además **los SKU en sus cinco cubetas** —escaneados, conciliados, sobrantes y faltantes, más los «sin datos» y «No Match» que se dejan en el pie—, con la MISMA regla que `desgloseSku` de `scoring.ts`. **Los conteos se suman entre tiendas** (los porcentajes no: esos se promedian), así que la fila «Total del período» es la suma de las tiendas y los cinco números suman los escaneados. Esas columnas son **sólo de conciliación**: la RPC devuelve `tipo_item` y para un punto Cumple/No cumple no las pinta (no hay SKU que contar).

Al **cerrar**, esa nota se escribe en los `bonos_pago` **PENDIENTES** de ese período y departamento —con la misma regla de la nota mínima que usa Bonos, así que un cargo con umbral 70 paga `monto × nota / 100` y con 69 no paga nada— y los valores quedan **sin poder modificarse**: un trigger lo rechaza en la base, y la RPC no se vuelve a correr. Todo pasa en **una sola transacción**: o se cierra con la nota aplicada, o no se cierra.

**Hay DOS departamentos precargados**. **Inventario**, con sus seis puntos: Conciliación del inventario por sucursal en el período (Evaluación, automática) · Saldos negativos (CSV) · Conciliación de devoluciones por sucursal (Evaluación, automática) · Devoluciones con más de 25 días sin entregar (CSV) · **Gestión de botes** (antes «Conciliación de los botes»: Evaluación, automática desde un ítem Cumple/No cumple, objetivo 70 y pago proporcional) · Transferencias abiertas (CSV). **E Importados**, con cinco: **Rentabilidad**, **Conciliación del inventario** (sólo los SKU de ese departamento) y **Rotación del inventario** (los tres por CSV), más **Evaluación del CENDIS de importados** y **Exhibiciones** (los dos automáticos: el CENDIS apunta al **MÓDULO ENTERO** *Evaluación CENDIS Importados* —`item = null`— y la RPC promedia la columna `puntuacion` de las evaluaciones de los departamentos a los que ese módulo está asignado en el período; Exhibiciones apunta al ítem **IMPORTADOS** del módulo *Operaciones de sucursal*, un **CHECKLIST** cuyos puntos marcados promedia la RPC; la misma regla de N y % que Gestión de botes). **Los pesos y objetivos son de partida** (Inventario 25/15/20/15/15/10 y 95%, salvo botes en 70; Importados 25/25/20/15/15 y 95%): se editan desde la pantalla con «Pesos y objetivos», sólo para el Líder. Para arrancar un corte de un departamento nuevo se usa **`abrirCierre(periodo, departamento)`** desde la pantalla.

**Saldos negativos se declara con un CSV**: el botón **«Importar CSV»** de la fila lee el *Reporte de disponibilidad de inventario* (`;` como separador, coma decimal) y declara el punto con la regla **binaria** — **100 %** sólo si **ningún** negativo tiene «Ult. Cant. Recibida» (la fecha de la última recepción) de hace **más de 3 días**; si hay al menos uno, **0 %**—. Los negativos **sin fecha** quedan **fuera del cálculo** (no entran ni al total ni a los rezagados) y, si nadie trae fecha, no se declara nada. El valor se guarda con el mismo camino que el declarado a mano, así que el Líder puede sobreescribirlo. El reporte importado queda en el bucket privado **`cierres`** (`<periodo>/<departamento>/<indicador>/`, con su nombre original): la fila muestra **cuántos registros no cumplen** con la fecha de la importación —los conteos se recalculan con esa fecha, no con hoy— y ofrece **«Descargar»** el mismo archivo para quien revisa el cierre. El botón **«Por localización»** despliega —con el mismo modelo del detalle por sucursal de las conciliaciones— la tabla **Desglose por localización**: SKU en negativo, unidades en negativo, cuántos tienen fecha, cuántos **no cumplen** y cuántos sin fecha, con el **Total del período** arriba y el resultado por localización («Aprueba» / «No aprueba» / «Sin datos»). El **% declarado de este punto no se puede editar**: queda pegado al resultado de la importación (se pinta como un punto automático).

**Devoluciones con más de 25 días** se importa con el reporte *Devoluciones al proveedor* (`;`, archivo en ANSI — se decodifica con respaldo a Windows-1252) y sigue la misma máquina: botón «Importar CSV», % de sólo lectura, descarga y bucket. La regla: cuenta **por DEVOLUCIÓN** —el N° agrupa sus renglones y les mide la edad la fecha más vieja del documento— contra el **último día del período** como fecha de corte, con la regla **binaria**: **100 %** sólo si **ninguna** pasó de **25 días**; si hay al menos una, **0 %**. Su botón **«Detalles»** despliega el **Desglose por sucursal** (devoluciones, unidades devueltas, más de 25 días, % a tiempo y resultado, con el total del período arriba). Los renglones que son continuación de un campo multilínea del reporte se ignoran.

**Transferencias abiertas** se importa con el reporte *Transferencias y devoluciones sucursales* (`;`, ANSI) y agrupa **por «N° Transferencia»**: los renglones que comparten número son la **misma** transferencia (uno por artículo) y se cuentan **una sola vez** —el mismo criterio que el punto de devoluciones con su N°—. Una transferencia está **recibida** si **algún** renglón trae «Fecha Recepción» (la fecha se carga una vez por transferencia y no siempre en todos sus renglones) y **abierta** —una **falta**— si ningún renglón la trae. La regla sigue siendo **binaria**: **100 %** sólo si **ninguna** está abierta, si hay al menos una → **0 %**. Su botón **«Detalles»** despliega el **Desglose por sucursal origen** (transferencias, sin fecha de recepción, con fecha y resultado por «Localizacion Origen», con el total del período arriba), la fila muestra **cuántas transferencias están abiertas** con la fecha de la importación, y el archivo se sube y descarga del mismo bucket. Sin la columna «N° Transferencia» la importación falla con mensaje claro (sin número no se pueden agrupar los renglones).

**Rotación del inventario** se importa con el **mismo** *Reporte de disponibilidad de inventario* que Saldos Negativos (`;`), pero con **otra regla**: sólo se miran los renglones con **`Cantidad en Mano` > 0** —si no hay stock no hay rotación que medir— y su **`Ult. Cant. Recibida`**, la fecha de la última recepción, **no puede pasarse del TOPE DE SU LOCALIZACIÓN** hasta el **último día del período**: **30 días en las sucursales** y **90 en el Centro de Distribución** (es almacén, no góndola; se reconoce por el nombre de la localización, porque el reporte no trae código). Si la pasa, ese SKU no cumple. El punto es **binario**: **100 %** sólo si **ninguno** se pasa; si hay al menos uno → **0 %**. Las que **no traen fecha** también cuentan: la migración no les cargó la recepción y el stock está desde antes del **08/12/2025**, así que no se puede probar que esté al día — se cuentan como **fuera de tope** y van apartes en la columna «Sin fecha». Su botón **«Por localización»** despliega el **Desglose por localización** (con stock, con fecha, **fuera de tope**, sin fecha y resultado, con el total del período arriba) y la fila muestra **cuántos con stock se pasan del tope** con la fecha de la importación.

La pantalla avisa de las tres cosas que impiden cerrar: que los pesos **no sumen 100**, que **falte algún punto** por declarar y que **no haya pagos** generados para ese período y departamento (la cuenta va por RPC porque la RLS de bonos no deja leer esa tabla a un Evaluador, que sí cierra).

Los datos viven en `supabase/schema.sql`, bloque `cierres-indicadores.sql` (tablas `cierre_indicador`, `cierre` y `cierre_valor`, el trigger `cierre_cerrado` y las RPC `cerrar_indicadores` y `cierre_pagos_pendientes`). Se pega en el SQL Editor y es idempotente.

## Cierres de KPI · Talento Humano

El segundo departamento con cierre: **siete indicadores**, con `departamento = 'Talento Humano'` en `cierre_indicador`. Cuatro tienen fuente `API` y la pantalla los reconoce aparte de `CSV`.

| Indicador | Fuente | Regla |
|---|---|---|
| **Rotación de personal** | `API` (`staff_rotation`) | **Todas** las sucursales por debajo de su **tolerancia** —**5 %** por defecto; cada punto puede definir la suya en «Pesos y objetivos» (`config.tolerancia`, p. ej. 3,5 %)—. Se lee el `rotation` del **mes pedido** (la API lo trae junto al del mes anterior). |
| **Ausentismo** | `API` (`monthly_absences`) | **Todas** las sucursales por debajo de su **tolerancia** —**2 %** por defecto, editable igual que en Rotación— (`absence_index`). |
| **Cobertura de la plantilla** | `API` (`staff_coverage`) | **Más del 70 %** de las sucursales en **95 % o más** (`coverage`; con 16 hacen falta 12; el 70 % exacto **no** pasa). |
| **Control del presupuesto** | `CSV` (AppSheet) | **Sólo se evalúa el área de RRHH** —las demás (ADMINSTRACION, COMPRAS, MERCADEO…) ni se cuentan ni se juzgan, cada área es un cierre distinto—. Su `GASTO` **y** `PAGADO` tienen que estar por debajo de su `PRESUPUESTO`; si se pasa en cualquiera de los dos → 0 %. Acepta `RRHH`, `RR. HH.` o `RECURSOS HUMANOS` y lee el formato venezolano (`528.480,15 $`). |
| **Vigencia de los permisos** | `API` | Los **«Vencido»** sólo hunden el punto cuando pasan de la **tolerancia del objetivo** (o de la banda): con 126 permisos y objetivo **95 %** bastan **119 vigentes** —el mínimo redondea hacia abajo, 126 × 95 % = 119,7—. Con el objetivo **100 %** (el de la semilla) sigue exigiendo **ningún** vencido. Los «Vigente» e «Inhabilitado» no cuentan en contra. |
| **Evaluación en sucursal** | `EVALUACION` | El puntaje de **DOS módulos** (Talento Humano Sucursal y Seguridad Laboral (Adm)) en las evaluaciones de sucursal del período. |
| **Casos legales generados** | `MANUAL` | Se declara a mano. |

Los cuatro primeros son **binarios**: **100 %** si la condición se cumple **entera**, **0 %** si falla **una sola fila** — una sucursal fuera de umbral hunde el punto, que es justamente lo que hace visible el problema. **Vigencia de los permisos** sigue binaria, pero su mínimo de vigentes lo fija el **objetivo** (o la banda) en vez de exigir la lista entera. El desglose (botón **«Detalles»**) lista fila por fila lo que se miró y si pasó.

**Los parsers** son funciones puras en `src/lib/cierresTalento.ts`, probadas con los **números reales** que devuelve la API hoy —los mismos que traían los Excel que reemplazaron (`rotation`, `absence_index`, `coverage`), así que las reglas no cambiaron: sólo cambió de dónde sale el dato.

**La API de Talento Humano** va por un proxy same-origin: la API sólo acepta el header `API_KEY` y su preflight de CORS **sólo deja pasar `token`** (que devuelve 401), así que el navegador no puede llamarla directa. Hay **dos proxies**, porque los endpoints viven en rutas distintas:

- `/api/th-permisos` → `api/talentohumano/permit/samir/ssst` (permisos; no depende del período)
- `/api/th-evaluaciones?recurso=…&year=…&month=…` → `api/evaluaciones/talentohumano/…` (rotación, ausentismo y cobertura, **con el período del cierre**)

El recurso sale de **una lista cerrada** (`RECURSOS_API` en la pantalla y el mismo mapa en `vite.config.ts` y en `api/th-evaluaciones.js`), que es lo que evita convertir el proxy en un fetch arbitrario. En **dev** la clave la manda el cliente (`VITE_TH_API_KEY` en `.env`, mismo patrón que `VITE_PRECIOS_API_KEY`); en **producción** la inyecta la edge function con `TH_API_KEY` (variable de entorno de Vercel).

**La respuesta se guarda como evidencia** (`consulta.json` en el bucket `cierres`) al declarar: es lo que permite restaurar el desglose al recargar y descargar lo que la API respondió en ese momento. Los tres puntos **dejaron de importar Excel** — ya no queda `read-excel-file` en esta pantalla (sigue usándolo el editor de menú).

**«Evaluación en sucursal»** abarca dos módulos, así que vive en la columna nueva **`modulos`** (`text[]`) de `cierre_indicador`, no en `modulo` + `item`. La RPC usa **`puntaje_de_modulo()`**, que replica `agregarPuntaje` de la app —la proporción de cada ítem con el peso de su `puntaje`, y si **ningún** ítem tiene puntaje todos pesan 1— con **`proporcion_item()`**, que es `proporcionItem` escrito en SQL para los tipos CUMPLE_NO_CUMPLE, CONCILIACIÓN, CHECKLIST y LISTA_COLABORADORES (CONTENEDOR, PLANO_XY y UNIDAD_CHECKLIST devuelven `null`: ese punto prefiere no inventar un número). Se puntúa **cada módulo por separado** en cada evaluación y se promedia entre los que traen datos —no se usa `evaluaciones.puntuacion`, que es el puntaje de la evaluación **entera**, con los 4 o 5 módulos que la sucursal tenga asignados.

## Cierres de KPI · Almacén y logistica

El cuarto departamento con cierre: **cinco indicadores** con `departamento = 'Almacén y logistica'` en `cierre_indicador` (ojo: el nombre es el que define el cierre, y es el que tiene que coincidir con el `departamento` del cargo en **Bonos** para que la nota se escriba en sus pagos).

| Indicador | Fuente | Regla |
|---|---|---|
| **Evaluación del CENDIS** | `EVALUACION` | El promedio de **`puntaje_de_modulo`** del módulo **«Operaciones del CENDIS»** en las evaluaciones del período que lo contestaron —vive en `modulos`, como el de Talento Humano—. Sólo aporta quien contestó el módulo: en noviembre la evaluación de Importados (que no lo contestó) queda fuera. |
| **Vigencia de los permisos** | `MANUAL` | Se declara a mano. Usa la **misma clave** `permisos_vigencia` que el de Talento Humano: si se declara manda la **`fuente`**, no la clave — por eso la pantalla decide con `i.fuente === 'API'`. |
| **Rotación del inventario en Centro de Distribución (hasta 14 días)** | `CSV` | El *Reporte de disponibilidad de inventario*, evaluando **sólo** las localizaciones de Centro de Distribución, con tope de **14 días** desde la última recepción (no 30/90), y **sin los departamentos IMPORTADOS, SERVICIOS GENERALES ni MERCADEO** —los mismos que deja afuera el cronograma (`FUERA_DEL_CALCULO`): sus renglones ni se cuentan ni se juzgan, se comparan sin distinguir mayúsculas ni acentos. |
| **Devoluciones con más de 25 días en Centro de Distribución** | `CSV` | El *Devoluciones al proveedor* con la misma regla de 25 días, pero **sólo** las devoluciones cuya localización es un Centro de Distribución. |
| **Cumplimiento con el cronograma de despachos** | `CSV` | El *Pedidos y despachos desde almacén*: por **sucursal × semana**, al menos **2 despachos de perecederos y 2 de no perecederos**. Un despacho es un `N° Transferencia` distinto (una mixta cuenta en los dos tipos); los departamentos **IMPORTADOS, SERVICIOS GENERALES y MERCADEO** no cuentan ni para un lado ni para el otro. |

**Los tres CSV** se importan con la máquina de siempre (`CLAVES_IMPORTABLES` + `importadoDeCsv`): la cadena de parsers es **una sola** para importar *y* para restaurar al recargar — antes estaba duplicada en los dos caminos, que era justamente el hueco por el que `presupuesto` no volvía.

**El cronograma** mide semanas de **7 días desde el inicio del período**; los días sobrantes que no completan una semana no se evalúan (un mes no es múltiplo de 7). El desglose es la **matriz sucursal × semana**, con cada celda en `perecederos/no perecederos` y en rojo lo que no llega a 2 y 2. El punto es **binario**: 100 % sólo si todas las combinaciones cumplen.

**Sin datos no es 0 %**: si el archivo no trae filas evaluables —un recorte sin Centro de Distribución, o un período sin despachos— el % queda en `null` y la pantalla avisa que no hay de dónde calcular, en vez de declarar un cero inventado.

## Cierres de KPI · Mercadeo

**Diez indicadores** con `departamento = 'Mercadeo'` en `cierre_indicador` (ojo: el nombre es el que define el cierre, y es el que tiene que coincidir con el `departamento` del cargo en **Bonos** para que la nota se escriba en sus pagos). **Nueve se declaran con un FORMULARIO** en la pantalla —fuente nueva **`FORMULARIO`**— y el décimo, **Servicio de Delivery**, se **importa de un Excel** con una fila por sucursal (fuente `EXCEL`).

| Indicador | Fuente | Regla |
|---|---|---|
| **Redes sociales · Cuentas alcanzadas, Interacciones, Likes, Nuevos seguidores y Juega y gana** (CINCO indicadores) | `FORMULARIO` | Crecimiento del mes actual contra el mes anterior con meta de **5 % mensual** (`crecimiento_min`): el % que se declara es `crecimiento ÷ 5 × 100` con tope en 100 —un 2,5 % declara 50; un 7 % declara 100 y aprueba—. Un crecimiento negativo declara 0. |
| **Acuerdos comerciales · Negociación** | `FORMULARIO` | La misma regla, con meta de **3 %**. |
| **Acuerdos comerciales · Recaudación** | `FORMULARIO` | **Que no baje** (`crecimiento_min = 0`): aprueba con 100 cualquier crecimiento que no sea negativo. |
| **Marca propia** | `FORMULARIO` | Cada mes toca incorporar **1 SKU** y el atraso se acumula: el % es `incorporados ÷ (1 + deuda del mes anterior) × 100` (tope 100) y **cada producto que deja de exhibirse suma 3** a la deuda del mes siguiente. |
| **Diseño y publicidad** | `FORMULARIO` | **Con CERO capturas subidas el punto pasa** (100 %); con al menos una, 0 % — subir una captura es reportar una falla de diseño o publicidad. |
| **Servicio de Delivery** | `EXCEL` | Se importa el reporte del mes (una fila por sucursal: META, entregado y ALCANCE). Una sucursal está **OK** con **alcance ≥ 100 %** (entregado ÷ meta); el % del punto es **OK ÷ total** y el peso se paga **proporcional** —12 de 15 OK = 80 % → con peso 15 aporta 12—. La fila `TOTAL` no se cuenta y una sucursal sin meta no se mide. |

**Los grupos**: un formulario declara **de una vez a todos los indicadores de su grupo** —Redes sociales son **cinco indicadores con UN panel**, no cinco paneles—: los cuatro grupos (`redes`, `acuerdos`, `marca_propia`, `diseno`) salen de `GRUPOS_FORMULARIO` en `src/lib/cierresMercadeo.ts`. El panel se abre **bajo la fila donde se hizo clic** y declara a todo el grupo. Los campos se **arrastran del cierre previo**: al abrir, el mes ACTUAL declarado en el período anterior se vuelve el mes ANTERIOR de éste —igual que la deuda de Marca propia—, así que sólo la primera vez se carga a mano.

**El % no se teclea**: sale del formulario y queda de sólo lectura, igual que los puntos de CSV y API. La **evidencia** —los datos con los que se declaró— se guarda como JSON en el bucket `cierres` (`<periodo>/<departamento>/<indicador>/`): es lo que **rellena el panel al recargar** y de donde salen los arrastres. Los números se escriben en formato venezolano (`12.504` o `12504,5`, el separador que va último es el decimal).

**Pesos**: el de la semilla es un **EJEMPLO** que el Líder ajusta desde «Pesos y objetivos» y **suman 100**: 82 de los nueve formulados + 18 de Delivery. **Delivery va con `proporcional = true` y `objetivo` 1** —el menor que acepta la base (`objetivo > 0`), o sea sin mínimo real: su cuenta es puramente proporcional—; si algún día se quiere un piso para aprobar, se sube el objetivo desde «Pesos y objetivos».

**La meta de crecimiento vive en la base**: la columna nueva **`crecimiento_min numeric(5,2)`** de `cierre_indicador` guarda el 5, el 3 o el 0 de cada punto, y el `check` de `fuente` pasó a **`('EVALUACION', 'CSV', 'MANUAL', 'EXCEL', 'API', 'FORMULARIO')`** —Compras conserva `EXCEL` para sus dos puntos de OC—. Los parsers son funciones puras en **`src/lib/cierresMercadeo.ts`** y el panel en **`src/components/FormularioCierre.tsx`**.

## Acuerdos comerciales

Módulo en el menú lateral (sección **Comercial**, ruta `/acuerdos`) para `COOR_ACU`, `AUD_EX` y `LÍDER` (que **sólo ve**): sus cinco vistas —Dashboard, Planos, Proveedores, Calendario y Historial— cuelgan de un **submenú desplegable «Acuerdos comerciales»**, que nace abierto cuando el menú está parado en alguna de ellas. Además, el detalle de **un proveedor** abre en su propia ruta (`/acuerdos/proveedores/:id`). (La vista **Acuerdos** —la lista— ya no existe: el alta y la gestión pasaron al Historial y su URL vieja, `/acuerdos/acuerdos`, redirige a `/acuerdos/historial`.)

- **Planos**: la imagen del piso de venta de cada sucursal con sus espacios —cabezal, góndola, checkout, verificador de precios, pantalla, publiposte, valla, exhibidor, microperforado…— posicionados en porcentaje, con un **semáforo de estado**: **rojo** si está disponible, **verde** si está ocupado y al día con sus cobros, **amarillo** si está ocupado pero con cobros vencidos sin pagar.
- **Proveedores**: registro con color asignado solo; es el que marca al proveedor en la lista y a su espacio en el plano. Cada fila abre **su detalle en una ruta propia** (`/acuerdos/proveedores/:id`), un panel con todo lo negociado con él: contrato, valor negociado, recaudado, por cobrar, **morosidad** (cuotas vencidas sin cobrar con sus días de atraso), cumplimiento, sus acuerdos con su cronograma, sus espacios y sus últimos cobros con comprobante. Las tarjetas **Por cobrar** y **En mora** abren la **lista de pendientes exigibles** —lo atrasado y lo que vence hoy, con botón **«Cobrar»** para el Auditor— y dejan fuera lo futuro, que se lista recién cuando llega su fecha de corte. El panel es de sólo lectura: crear, editar y cobrar siguen en el Historial.
- **Calendario**: las fechas de cobro salen de los **días de corte** del acuerdo —cada día se repite en cada mes y si cae en fin de semana el cobro baja al viernes anterior—; los acuerdos antiguos siguen derivándolas de `fecha_inicio + frecuencia`. Lo vencido sin cobrar se pinta de **rojo (mora)**, lo cobrado queda verde con su **comprobante** (PDF o imagen), y sólo el Auditor registra cobros. Trae el dinero recaudado y las cuentas pendientes por cobrar.
- **Dashboard**: indicadores de hoy —% rentado de cada sucursal vs. disponible en **barras verticales**, **torta** con el rentado por tipo de espacio— más **Por cobrar (periodo)**, que suma las cuotas **sin cobrar** dentro del rango elegido (vencidos incluidos). El filtro de la barra superior es **Desde – Hasta** (rango de fechas, no sólo mes) y con él se alimenta también el **medidor curvo de cuatro anillos**: negociado, recaudado, facturas y notas de crédito, cada uno con su % y su monto.
- **Historial**: las rentas que existieron por espacio y su cumplimiento, con filtros por sucursal, proveedor y estado — y es además donde se **crean y gestionan** los acuerdos. El botón **«Nuevo acuerdo»** de la cabecera abre el formulario: espacio + proveedor + duración **desde–hasta** + **monto en USD** (uno solo por acuerdo, el que se cobra en cada corte) + frecuencia (quincenal, mensual, trimestral, semestre) + **días de corte** del cobro (1 a 31, uno o varios: se repiten en cada mes de la duración y, si un corte cae sábado o domingo, el cobro baja al viernes anterior) + tipo de pago (nota de crédito o factura) + **contrato adjunto** (PDF o imagen, en el bucket privado). Los selectores **pueden crear la opción que falte** y el solape de fechas en un mismo espacio se rechaza al guardar. Cada fila ofrece **editar, ver el contrato, dar de baja** (queda en el historial) y **eliminar definitivamente** (con sus cobros), y para el Auditor también **«Cobrar»**: lista las cuotas del cronograma que faltan —empezando por la más vieja— y registra el cobro con el mismo mecanismo del Calendario.
- **Documentos**: dos PDF que se generan solos desde la app (`src/lib/pdf/acuerdos.ts`, jsPDF + autoTable, monocromo y con el logo al pie). El **contrato de arrendamiento** se baja con el icono de descarga de cada fila (Historial y detalle del proveedor): partes, espacio, vigencia, monto, días de corte en prosa, cronograma (acotado si pasa de 30 cortes), cláusulas estándar y líneas de firma. La **relación de pendientes por cobrar** se baja desde el modal de «Por cobrar» / «En mora» con el alcance que se está mirando (todas las exigibles o sólo las atrasadas), totales por bloque, detalle de cada cuota con sus días de atraso y el pie que dice cuántas futuras quedaron afuera.

Los datos viven en `supabase/schema.sql`, bloque `acuerdos-comerciales.sql` (las tablas `acuerdo_*`, el bucket privado `acuerdos` para planos y comprobantes y las tres funciones de permiso). Se pega en el SQL Editor y es idempotente.

## Menú público de la sucursal

Carta de cada tienda, en `/menu/:sucursalId` (el QR del local, sin sesión) y su editor en `/menu-editor`: `LIDER` edita cualquier sucursal, `GERENTE_S` sólo la suya y en **sólo lectura** —quien escribe en `menu_productos` es sólo el Líder, lo dice la RLS `menu_productos_gestion`.

- **Fila por SKU**: nombre, descripción para la carta, categoría (pestaña de la carta), precio, foto y **turnos** (Mañana / Tarde / Noche) en los que aparece. El turno del momento lo decide la base con la hora de **Venezuela**, no el reloj del celular.
- **Fecha de exhibición** (`exhibir_hasta`): el último día en que el producto se muestra en la carta. Pasada esa fecha, `ver_menu_publico` lo saca del menú **solo** —sin que nadie lo toque—; la fila sigue en el editor con su foto y su descripción, y si se le borra la fecha vuelve a aparecer. El editor lo avisa con el badge «Vencido · ya no aparece en la carta» y compara contra la **misma** hora de Venezuela que usa la base, así el corte es a la medianoche de la tienda.
- **Importación desde Excel** (ID, comentario, configuración), con plantilla en `/plantilla-menu.xlsx`; nunca borra: lo que queda fuera del archivo se da de baja lógica.

Los datos viven en `supabase/schema.sql`, bloque `menu-sucursal.sql` (tabla `menu_productos`, bucket público `menu-fotos` y las RPC `ver_menu_publico`, `registrar_visita_menu`, `ver_visitas_menu` y `ver_sucursales_menu`). Se pega en el SQL Editor y es idempotente.

## Riegos de Gran Cosecha (para Academia Luxor y Desarrollo Luxor)

Un usuario de los **portales hermanos** puede *regar* un proyecto participante de la Gran Cosecha: es el «me gusta» del concurso, con regadera de jardín en vez de pulgar. **Una sola vez por usuario y proyecto** —como un post de Facebook— y la landing pública **`/gran-cosecha.html`** lo muestra en cada tarjeta de la sección **EQUIPOS PARTICIPANTES** (campo `riegos` de `participantes`, que arma `ver_contenido_gran_cosecha` con los proyectos REGISTRADOS en `/gran-cosecha/proyectos`).

La invariante no vive en el código: la tabla `gran_cosecha_riego` tiene por PRIMARY KEY `(proyecto_id, usuario)`, así que un riego repetido no crea fila. Esa tabla está **cerrada** (sin privilegios para `anon` ni `authenticated`, RLS sin políticas): sólo se entra por DOS puertas, y ninguna es un `insert` desde el cliente.

**También se riega desde EvaLuxor**: en `/gran-cosecha/proyectos`, la tarjeta de cada proyecto y su detalle traen el chip de conteo y el botón «Regar». Pasa por dos RPC con `grant ... to authenticated` — `regar_proyecto(uuid)` (escribe; guarda el `usuario` de la **sesión**, sin parámetro de identidad posible) y `riegos_de_la_cosecha()` (lee el mapa `{"<pid>": {"riegos": n, "mio": bool}}`; nunca devuelve quién regó).

**Las dos fotos del participante** —la imagen del proyecto (la cara de la tarjeta, siempre visible) y la foto del equipo (que la landing revela al tocarla)— **se cargan en el propio proyecto**, en el alta o la edición de `/gran-cosecha/proyectos`, y se guardan en `gran_cosecha_proyecto.imagen` / `.foto`. Suben al bucket `gran-cosecha` con ruta `proyectos/<uuid>.webp`: política propia del bucket para que cualquier sesión que pueda editar el proyecto cambie sus fotos, y sólo bajo ese prefijo. Vacías, la tarjeta usa la inicial del título.

**Endpoint**: Edge Function `registrar-riego`

```
https://<REF>.supabase.co/functions/v1/registrar-riego
```

Autorización: la API key compartida `RIEGO_API_KEY` en el header `x-riego-api-key` (o en `Authorization: Bearer <RIEGO_API_KEY>`). Si la función quedó desplegada con la verificación de JWT **encendida**, el gateway de Supabase exige además un JWT válido antes de dejar pasar: en ese caso manden `Authorization: Bearer <anon key>` (la anon key es pública) y dejen la API key en `x-riego-api-key`.

> **Así está desplegada hoy: verificación de JWT ENCENDIDA.** El gateway devuelve `UNAUTHORIZED_NO_AUTH_HEADER` si no hay `Authorization`, así que la llamada real lleva **DOS cabeceras** (`Authorization: Bearer <anon key>` + `x-riego-api-key`) — lo demás del contrato es igual. Si algún día se desactiva la verificación, basta `x-riego-api-key`.

### Regar un proyecto

```
POST /functions/v1/registrar-riego
Content-Type: application/json
x-riego-api-key: <RIEGO_API_KEY>

{ "proyecto_id": "uuid-del-proyecto", "usuario": "clave estable del usuario en su portal" }
```

```json
{ "ok": true, "status": 200,
  "data": { "proyecto_id": "…", "usuario": "…", "ya_regado": false, "riegos": 12 },
  "error": null }
```

- `ya_regado: true` → ese usuario ya lo había regado: no se duplica nada. La llamada es **idempotente**, un reintento de red no puede inflar el conteo.
- `riegos` → total de riegos del proyecto después de éste (el mismo número que después publica la landing).
- `usuario`: texto de 1 a 120 caracteres **sin espacios alrededor**. **Tiene que ser el MISMO valor del campo `usuario` de EvaLuxor** (el username con el que se entra a la app): es la identidad compartida — si un portal manda otra cosa (cédula, id propio), ese humano contaría DOS veces, uno por lado. EvaLuxor riega desde la consola con `regar_proyecto`, que guarda exactamente ese mismo valor, y esa unicidad vive en la PRIMARY KEY de la tabla.
- Los `uuid` de los proyectos salen de la **misma RPC pública de la landing**: `ver_contenido_gran_cosecha()` (sin sesión) devuelve en `participantes` el `id` y `titulo` de los proyectos del trimestre, con sus riegos. Los CANCELADOS no aparecen.

Errores: `400` cuerpo mal formado · `401` API key inválida · `404` proyecto inexistente · `409` proyecto CANCELADO (ya no participa) · `500` secretos faltantes en la función.

### Qué proyectos ya regó un usuario (para pintar sus botones)

```
GET /functions/v1/registrar-riego?usuario=<clave>
→ { "ok": true, "status": 200, "data": { "proyectos": ["uuid", "…"] }, "error": null }
```

Devuelve los `proyecto_id` que ese usuario ya regó (en TODOS los proyectos, sin importar período), para que el portal los pinte como regados antes de que nadie toque nada.

### Puesta en marcha

1. `supabase secrets set RIEGO_API_KEY=<valor largo y secreto>` (o Dashboard → Edge Functions → Secrets).
2. `supabase functions deploy registrar-riego`.
3. Aplicar `supabase/schema.sql` en el SQL Editor: trae `gran_cosecha_riego` y los `participantes` con `riegos` de `ver_contenido_gran_cosecha`. Es idempotente.
4. Pasar a cada portal la URL, la API key y el formato acordado de `usuario`.

## GastoTrack — registro de gastos con login propio

App interna **dentro de EvaLuxor** pero con acceso separado: `/gastotrack` tiene su propia pantalla de login y sus propias cuentas (rol `COORTH`, el de la app AppSheet que reemplaza, o `ADMIN`). Entrar a GastoTrack **no toca la sesión de EvaLuxor** del mismo navegador ni al revés.

- **Esquema**: bloque `gastotrack.sql` en `supabase/schema.sql` (se pega en el SQL Editor, idempotente). Tres tablas cerradas: `gastotrack_usuario` (usuario + hash con `crypt()`, bloqueo a los 5 intentos, **departamento** opcional), `gastotrack_sesion` (token opaco de 7 días) y `gastotrack_gasto` (el registro). Sólo se entra por las RPC `security definer` concedidas a `anon`.
- **Usuarios**: el Líder los administra desde **Gestión → GastoTrack** (`/config/gastotrack`): crear (usuario, nombre, contraseña de 6+, rol y **departamento**), cambiar contraseña (eso además **desbloquea**), congelar/descongelar y borrar. La política es `es_lider()` y el `password_hash` está revokeado al cliente.
- **El departamento corta lo que se ve**: si el usuario tiene departamento asignado, el listado, los catálogos, el guardado y el dashboard lo aplican **adentro de la RPC** — la alta se fuerza a su departamento y las filas ajenas responden `no_existe`. Vacío = ve todo (el caso del Líder).
- **Uso**: en `/gastotrack` se entra con usuario y contraseña; el mini-app tiene **menú lateral** (Registro y Dashboard en escritorio, pestañas en el teléfono). El registro trae el histórico con filtros (departamento, sucursal, **proveedor**, rango de fechas, búsqueda) en una tabla estilo planilla, y permite crear, editar y borrar gastos. Cualquier usuario activo corrige lo que sea; quién tocó qué queda en `creado_por`/`actualizado_por`.
- **Proveedor**: columna aparte de la razón social (que es la que **paga**): el proveedor es quién **cobró**. El sistema viejo no lo traía como columna —se anotaba adentro del «Concepto»—, así que `gastotrack_gasto.proveedor` arranca **vacía en las 34.174 filas migradas** y se carga desde el formulario de alta/edición. Sale en la planilla, en el filtro de su cabecera, en la búsqueda libre y en los tres formatos de exportación; el importador del CSV **no** lo toca.
- **Dashboard** (`/gastotrack/dashboard`): tarjetas de totales en USD y BS, evolución mensual, por departamento, top sucursales y método de pago — todo de UNA llamada (`gastotrack_dashboard`), con el corte del usuario y el **rango de fechas** («Fechas DESDE–HASTA» en la barra) que recorta todos los agregados.
- **Migración del histórico**: `SUPABASE_ACCESS_TOKEN=… SUPABASE_PROJECT_REF=… node scripts/importar_gastotrack.mjs <csv>` carga el export de AppSheet (separado `;`, UTF-8 con BOM, números a la venezolana, campos multilínea). Es idempotente: cada fila conserva su `ID` de AppSheet en `codigo_appsheet` (único), así que re-correrlo no duplica. `GASTOTRACK_LIMPIAR=1` borra todo antes de cargar (sólo para rehacer una importación).
- **Tests**: `src/lib/gastotrack-sql.test.ts` corre el bloque dos veces (idempotencia) contra un Postgres real en memoria y cubre login/bloqueo/sesión, el registro cerrado, los filtros y la administración del Líder.

## Puesta en marcha

1. Clonar e instalar:
   ```
   npm install
   npm run dev
   ```
2. Configurar variables en `.env`:
   ```
   VITE_SUPABASE_URL=...
   VITE_SUPABASE_ANON_KEY=...
   ```
   (la anon key es pública por diseño; el `service_role`/password NO debe ir en el cliente).

3. **Crear el esquema**: pegar `supabase/schema.sql` en *Supabase Dashboard → SQL Editor → Run*. Crea tablas, triggers (bloqueo de registro sin autorización, perfil desde la invitación interna), políticas RLS y el bucket `evidencias`.
   > Si el proyecto no está activo, reactívalo primero (pausas de más de 7 días lo suspenden).

3bis. **Crear el primer LÍDER**: `supabase/schema.sql` ya incluye el bootstrap del primer usuario LÍDER. Antes de ejecutarlo, edita correo, usuario y contraseña si hace falta. Registro posterior sale del menú `Usuarios` del Líder.

3ter. **Ejecuta la base completa una sola vez**: en Supabase se corre únicamente `supabase/schema.sql`. Ese archivo ya consolida el esquema base, incidencias, permisos, políticas RLS, biométrico, bootstrap del líder y controles de seguridad. Es idempotente: se puede volver a correr sin romper nada.

4. Iniciar sesión con el **usuario de acceso** y configurar: sucursales → asignaciones → módulos/ítems.

## Build / despliegue

```
npm run build   # genera dist/ (estático)
npm run preview # probar el build localmente
```

La app es 100% estática: `dist/` se sube a cualquier host (incluido cPanel por FTP). Es instalable como PWA desde el navegador del teléfono.

## Offline y sincronización

- El catálogo (sucursales, módulos, ítems, asignaciones) se cachea en IndexedDB al iniciar sesión.
- Cada cambio en una evaluación se guarda como borrador local.
- Al `Enviar`, la evaluación pasa a una **cola** con `offline_uuid` (único) + fotos comprimidas.
- Con conexión (evento `online` o botón *Sincronizar*), la cola sube: fotos a Storage → evaluación → respuestas → filas de fotos. Los `upsert` hacen el proceso idempotente.
- La barra superior muestra cuántas evaluaciones faltan por sincronizar.

## Migración futura a cPanel
Preparada desde el diseño:

- **Frontend**: SPA estática — `npm run build` produce `dist/` subible por FTP sin cambios.
- **Capa de datos aislada**: toda la base pasa por `src/lib/data/*` y el auth por `src/lib/auth` + `context/AuthContext`. Migrar a un backend PHP/MySQL en cPanel implica reimplementar esas capas (interfaces `supabase.ts`, `catalog.ts`, `indicadores.ts`, `usuarios.ts`) contra una API REST propia; la UI no necesita cambios porque consume respuestas tipadas (`src/lib/types.ts`).
- **Modelo relacional portable**: `supabase/schema.sql` usa tablas normalizadas (uuid como `char(36)`, `jsonb` como `JSON`, `auth.uid()` → sesión PHP). El mapeo tabla→tabla es 1:1.

## Scripts

- `npm run dev` — desarrollo
- `npm run build` — build de producción (tsc + vite)
- `npm run typecheck` — chequeo de tipos
- `npm run lint` — ESLint
- `npm test` — unit tests (scoring, transform de fotos)
