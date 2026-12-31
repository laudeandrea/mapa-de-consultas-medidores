# Visualizador de medidores

Herramienta de consulta y control de calidad de las lecturas de medidores de
una distribuidora eléctrica, hechas por una empresa contratista. Reúne en una sola base los datos del portal de
lecturas, los reportes en Excel, el catálogo de ordenativos y el mapa de
zonas, y los presenta en un mapa interactivo con la ficha de cada medidor y
de cada ruta.

Funciona de dos formas, con el mismo motor y los mismos resultados:

- **En la PC**: un servidor local (solo `127.0.0.1`) sobre la base SQLite
  completa. Es el único lugar donde se actualizan los datos.
- **Como página web** (Firebase, plan gratuito): una versión de consulta,
  pensada para el celular, con acceso por cuenta y permisos por rol.

> **Sobre este repositorio.** Es un proyecto propio, hecho para el trabajo
> diario de lectura de medidores. Esta es su copia pública: los nombres de la
> empresa, la distribuidora y el portal se reemplazaron por genéricos, los
> criterios de control son textos de ejemplo, y no incluye datos ni la
> documentación interna. Se actualiza cada tanto desde el
> repositorio de trabajo, que es privado.

![Demo: buscar un medidor por su número, abrir su ficha con el historial de visitas y ver la ficha de su ruta](docs/capturas/demo.gif)

*Todas las capturas usan la base de prueba: medidores, direcciones y lectores
inventados. El fondo del mapa también es un dibujo (en la aplicación es el de Esri).*

---

## Contenido

- [Capturas](#capturas)
- [Funcionalidades](#funcionalidades)
- [Arquitectura](#arquitectura)
- [Requisitos](#requisitos)
- [Inicio rápido](#inicio-rápido)
- [Actualización de los datos](#actualización-de-los-datos)
- [Página web](#página-web)
- [Pruebas](#pruebas)
- [Ejecutable autocontenido](#ejecutable-autocontenido)
- [Referencia de comandos](#referencia-de-comandos)
- [Seguridad y privacidad](#seguridad-y-privacidad)
- [Convenciones](#convenciones)

---

## Capturas

| | |
| --- | --- |
| ![Mapa con las zonas de las rutas de un partido](docs/capturas/mapa-general.png) **Mapa**: las zonas de cada ruta, coloreadas por ciclo, filtradas por partido. | ![Ficha de un medidor con su historial de visitas](docs/capturas/ficha-medidor.png) **Ficha del medidor**: ubicación, lugar en la ruta e historial de visitas. |
| ![Ficha de una ruta con sus medidores en orden](docs/capturas/ficha-ruta.png) **Ficha de la ruta**: el recorrido en el mapa y sus medidores en orden. | ![Búsqueda por dirección con la cantidad de medidores filtrados](docs/capturas/busqueda-filtros.png) **Búsqueda** por placa, dirección o ruta, con los medidores que encuentra. |
| ![La misma búsqueda en modo lista](docs/capturas/modo-lista.png) **Modo lista**: la misma búsqueda como tabla, con filtros por columna. | ![Catálogo de ordenativos con un código abierto](docs/capturas/ordenativos.png) **Ordenativos**: el procedimiento y la multa de cada código. |
| ![Asistente ¿Qué código uso? en medio de una consulta](docs/capturas/que-codigo-uso.png) **¿Qué código uso?**: llega al código pregunta por pregunta. | ![Pestaña de informes antes de generar uno](docs/capturas/informes.png) **Informes**: se generan en el navegador; el Excel no sale de la PC. |

En el celular (390 px):

<p>
  <img src="docs/capturas/celular-mapa.png" alt="El mapa en el celular" width="260">
  <img src="docs/capturas/celular-ficha.png" alt="La ficha de un medidor en el celular" width="260">
</p>

Las capturas y la demo se regeneran con `npm run base-prueba` y
`node server/herramientas/capturas.ts` (Edge y ffmpeg; `--sin-gif` saca solo
las capturas).

---

## Funcionalidades

| Pestaña | Descripción | Quién la ve |
| --- | --- | --- |
| **Mis rutas** | Las rutas asignadas a cada lector por día, con su estado (probable o confirmada) y cómo llegar. | Lector |
| **Mapa** | El padrón completo de medidores sobre el mapa, con las zonas de cada ruta. Modo mapa o lista, vistas, filtros, búsqueda por placa, dirección o ruta, y fichas del medidor y de la ruta con su historial de visitas (el historial, solo administrador y supervisor). | Todos |
| **Ordenativos** | Catálogo de códigos de ordenativo: significado, criterios de la minuta y del manual de procedimiento, fotos de ejemplo y un asistente “¿Qué código uso?”. | Todos |
| **Informes** | Generación en el navegador de los informes de errores de bolsón y de auditorías internas (Word y PDF). | Administrador |
| **Cargar reportes** | Carga de reportes diarios desde la página para ampliar el historial de lecturas. | Administrador (solo web) |

El proyecto se centra en la consulta de medidores, rutas, zonas, ciclos y
ubicaciones. Las pestañas que no se usaban (Lectores, Jornadas, Rendimiento,
Errores, Multas, Consumos y Cierres con I) se eliminaron en diciembre de 2026.

Características destacadas:

- **Rendimiento**: almacenamiento por columnas con diccionario; los filtros de
  texto se evalúan sobre los valores distintos y no sobre las filas, por lo que
  más de 500.000 medidores se filtran en milisegundos.
- **Ubicación triangulada** de cada medidor a partir de todas sus visitas,
  descartando las lecturas fuera de su ruta.
- **Mismas funciones en PC y celular**, con diseño pensado primero para
  teléfonos Android.
- **Funcionamiento sin conexión** en la página web a partir de los últimos
  datos descargados.

---

## Arquitectura

El proyecto es un monorepo de TypeScript estricto (módulos ESM) con tres
paquetes de npm workspaces y un pipeline de datos:

```
                    ┌─────────────────────────────┐
 Portal lecturas  ─►│                             │
 Reportes Excel  ──►│  Pipeline de datos          │──► medidores.db (SQLite)
 Catálogo .docx  ──►│  server/pipeline/           │          │
 Zonas My Maps   ──►│                             │          │
                    └─────────────────────────────┘          │
                                                             ▼
              ┌──────────────────────┐          ┌──────────────────────────┐
              │ Servidor local       │          │ npm run publicar         │
              │ server/ (Express)    │          │ paquetes comprimidos     │
              │ + motor (shared/)    │          │ ──► Firestore            │
              └─────────┬────────────┘          └────────────┬─────────────┘
                        │ HTTP /api                          │ REST
                        ▼                                    ▼
              ┌──────────────────────────────────────────────────────────┐
              │ Página web/ (React): en la PC consulta al servidor;      │
              │ en Firebase ejecuta el mismo motor en un web worker.      │
              └──────────────────────────────────────────────────────────┘
```

| Componente | Ubicación | Responsabilidad |
| --- | --- | --- |
| **Motor y contrato** | [shared/](shared/) | Paquete `@visualizador/shared`. Consultas, filtros, análisis y el contrato de la API. No usa APIs de Node ni del navegador: corre igual en el servidor y en el navegador. |
| **Servidor** | [server/src/](server/src/) | Paquete `@visualizador/server`. Express 5: atiende `/api` delegando en el motor y sirve la página. |
| **Página** | [web/](web/) | Paquete `@visualizador/web`. React 19, MUI 9, zustand y TanStack Query, compilada con Vite. La misma para la PC y para Firebase. |
| **Pipeline de datos** | [server/pipeline/](server/pipeline/) | Importación, armado del padrón y de las tablas de análisis, respaldo y publicación. Node lo ejecuta directamente, sin compilar. |
| **Herramientas** | [server/herramientas/](server/herramientas/) | Compilación, ejecutable, pruebas de punta a punta y despliegue. |

`web` y `server` dependen solo de `@visualizador/shared`, nunca entre sí. Las
dependencias de ejecución son mínimas: Express en el servidor y React/MUI en
la página. Firebase se usa exclusivamente por su API REST, sin SDK ni CDN.

---

## Requisitos

- **Node.js 22.18 o superior** (desarrollado con Node 24). Desde esa versión
  Node ejecuta TypeScript directamente y trae `node:sqlite`.
- **Windows** para el ejecutable (`npm run exe`).
- **Java**, solo para `npm run reglas` (emulador de Firestore).
- **Microsoft Edge** o Chromium de Playwright, solo para `npm run probar-pagina`.

---

## Inicio rápido

```bash
npm install     # una sola vez
npm start       # compila y levanta el servidor con medidores.db
```

Luego abrir <http://127.0.0.1:8080>. Si el proyecto ya está compilado,
`npm run serve` arranca sin recompilar.

Sin la base real se puede trabajar con datos ficticios generados por el
pipeline:

```bash
npm run base-prueba
npm run serve -- dist/base-prueba/medidores.db --open
```

### Opciones del servidor

```text
npm run serve -- [archivo.csv|archivo.db] [opciones]

  -f, --file <ruta>   Archivo CSV o base SQLite a cargar
                      (por defecto medidores.db o medidores.csv)
      --tabla <nom>   Tabla o vista de la base (por defecto vista_consulta)
  -p, --port <n>      Puerto (por defecto 8080; si está ocupado, el siguiente)
      --host <ip>     Interfaz de escucha (por defecto 127.0.0.1)
      --open          Abrir el navegador al terminar de cargar
      --no-open       No abrir el navegador
```

También abre cualquier CSV: el separador (`;`, `,`, tabulación o `|`), el BOM
de UTF-8, los saltos CRLF y los campos entre comillas se detectan solos.

---

## Actualización de los datos

Los datos se actualizan **solo a partir de archivos provistos o a pedido**; no
hay tareas programadas ni renovación automática de credenciales.

```bash
npm run actualizar -- "<reporte.xlsx | carpeta>"   # respaldo + importación + publicación
npm run actualizar -- "<reporte.xlsx>" --sin-publicar   # solo la base de la PC
npm run extraer -- --vistas                          # rearma padrón, ordenativos y análisis, sin conexión
npm run medidor -- <número|placa>                    # todo lo que hay de un medidor
```

Las importaciones son idempotentes: un archivo ya importado sin cambios se
omite y una fila existente solo completa sus columnas vacías. Al importar
días nuevos se rearma solo lo afectado.

> Los comandos que consultan el portal de la distribuidora (`npm run extraer` sin
> `--vistas` y `npm run reporte` sin `--preparar`) se ejecutan únicamente con
> autorización previa.

---

## Página web

La página se aloja en Firebase (plan Spark, sin costo, sin Cloud Functions ni
Cloud Storage). `npm run publicar` empaqueta lo que muestra el visualizador,
lo comprime y sube a Firestore solo los paquetes que cambiaron; la página los
descarga tras el inicio de sesión y los guarda en caché por su hash.

| Rol | Acceso |
| --- | --- |
| `admin` | Todo, incluidos los informes y la carga de reportes. |
| `supervisor` | Todo, salvo los generadores de informes. |
| `lector` | Sus rutas asignadas (Mis rutas), el mapa de medidores (sin quién leyó, los ordenativos ni cómo se cerró cada visita) y el catálogo de ordenativos. Sin descargas ni datos de gestión. Una sola sesión abierta. |

La seguridad se aplica en las reglas de Firestore ([firestore.rules](firestore.rules)),
no en la interfaz: cada control de la página tiene su equivalente en las
reglas y su caso de prueba en `npm run reglas`.

```bash
npm run publicar -- --probar   # arma los paquetes en dist/paquetes sin subir nada
npm run web:probar             # sirve la página en la PC con esos paquetes (:8090)
npm run publicar               # publica los datos
npm run usuario -- <mail>      # da acceso como lector (--legajo <n>, --admin, --supervisor, --sacar, --lista...)
npm run web:desplegar          # despliega la página y las reglas
```

`web:desplegar` exige el árbol limpio, `HEAD` igual a `origin/main` y que
pasen `typecheck`, `test` y `reglas`.

---

## Pruebas

| Comando | Qué verifica | Duración |
| --- | --- | --- |
| `npm run typecheck` | Tipos de todos los paquetes (el motor como código de navegador y como código de Node). | Segundos |
| `npm test` | Vitest sobre el motor, el servidor por HTTP, el pipeline y las reglas de la página, con la base de prueba. | Segundos |
| `npm run reglas` | Reglas de Firestore contra el emulador. | ~40 s |
| `npm run probar-pagina` | Prueba de punta a punta en PC, celular (390, 320 y 280 px) y tablet, y la página web en modo prueba. Bloquea cualquier pedido fuera de la PC. | Minutos |
| `npm run paridad -- --vieja <url> --nueva <url>` | Compara dos servidores locales pedido por pedido. | — |

La integración continua ([.github/workflows/pagina.yml](.github/workflows/pagina.yml))
ejecuta `typecheck`, `test` y `reglas` en cada push, y despliega el hosting al
llegar a `main`.

---

## Ejecutable autocontenido

```bash
npm run exe
```

Genera `dist/visualizador.exe` (Single Executable Application de Node): un
único archivo que incluye Node, el servidor y la página, y no requiere Node
instalado. Se usa con doble clic (toma `medidores.db` de su carpeta),
arrastrando un `.csv` o `.db` sobre él, o desde la consola con las mismas
opciones que `npm run serve`.

---

## Referencia de comandos

| Comando | Descripción |
| --- | --- |
| `npm run build` | Compila el motor, el servidor y la página (`-- --web` también la versión de Firebase). |
| `npm start` | Compila y levanta el servidor. |
| `npm run serve` | Levanta el servidor sin recompilar. |
| `npm run dev -w web` | Vite con recarga en <http://127.0.0.1:5173> (requiere el servidor en marcha). |
| `npm run importar -- <xlsx>` | Importa reportes de lecturas. |
| `npm run actualizar -- <xlsx\|carpeta>` | Respaldo, importación y publicación en un paso. |
| `npm run codigos -- <xlsx> <docx>` | Importa el catálogo de ordenativos. |
| `npm run zonas` | Descarga las zonas de My Maps. |
| `npm run poligonos` | Aplica los cambios de ruta manuales y rehace las formas de las rutas. |
| `npm run respaldo` | Copia de seguridad diaria comprimida, con depuración de copias antiguas. |
| `npm run medidor -- <placa>` | Muestra todo lo que hay de un medidor. |
| `npm run publicar` | Publica los datos en Firebase. |
| `npm run usuario -- <mail>` | Administra cuentas y permisos de la página. |
| `npm run web:desplegar` | Despliega la página y las reglas. |
| `npm run exe` | Genera el ejecutable. |

Los comandos del pipeline abren
`medidores.db` por ruta relativa: se ejecutan desde la raíz del repositorio.

---

## Seguridad y privacidad

Los datos son personales (nombres, direcciones, consumos). Por eso:

- El servidor escucha solo en `127.0.0.1`, rechaza pedidos dirigidos a otro
  nombre de host (protección contra *DNS rebinding*) y envía la misma política
  de contenido que la página web.
- La aplicación no hace pedidos externos, salvo los mosaicos del fondo del
  mapa (Esri), que solo llevan coordenadas de mosaico. No hay CDN ni
  tipografías externas.
- Los datos salen de la PC únicamente por `npm run publicar`, hacia el
  proyecto de Firestore propio, detrás de inicio de sesión y lista de cuentas
  permitidas. Un control de privacidad aborta la publicación si una tabla o
  columna no está autorizada o parece contener datos de clientes.
- Bases de datos, planillas, documentos, credenciales y respaldos están
  excluidos del repositorio (`.gitignore`) y no deben compartirse.

---

## Convenciones

- Todo el proyecto está en español; los identificadores del dominio también
  (`armarAnalisis`), y el código genérico del motor en inglés (`QueryEngine`).
- Estilo: 2 espacios, comillas simples, punto y coma y comas finales.
- Los comentarios del código se escriben sin tildes; la
  interfaz y este README, en español correcto con voseo.
- Commits en español, uno por área, con prefijo: `Compartido:`, `Servidor:`,
  `Pipeline:`, `Web:` o `README:`.
