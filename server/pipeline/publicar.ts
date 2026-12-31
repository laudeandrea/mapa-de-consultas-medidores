#!/usr/bin/env node
// publicar.ts
//
// Sube a Firebase lo que muestra el visualizador, para verlo en la pagina web
// (npm run web:desplegar). La pagina no tiene servidor: baja estos datos una
// vez (y los guarda en el navegador hasta la proxima publicacion) y busca,
// filtra y arma el mapa ahi mismo, con el mismo motor que npm start.
//
// Lo que hace, en orden:
//
//   0. Cambios de ruta a mano: trae los hechos en la pagina por un admin
//      (coleccion cambios_ruta) a medidores.db y sube los hechos en la PC;
//      con alguno nuevo, rehace las formas de las rutas (zonas-rutas.ts).
//   1. Arma los paquetes desde medidores.db (ver shared/src/motor/paquete.ts),
//      SIN los datos que no se publican: el nombre y el numero de cliente de
//      cada medidor, y el DNI de los lectores.
//        principal    vista_consulta (el padron entero; en una base de antes,
//                     vista_medidores) y las zonas del mapa
//        analisis     el catalogo de codigos sin cuantas veces se cargo cada
//                     uno (la pestana Ordenativos, que tambien ven los
//                     lectores) y los reincidentes de los ultimos 4 meses, solo
//                     con las fechas (TABLA_REINCIDENTES: los de los lectores)
//        gestion      las demas tablas de analisis (los dias de cada ruta),
//                     el catalogo con las veces y la cuenta de ordenativos
//                     por dia (solo supervisores)
//        ordenativos  los ordenativos del reporte, de los ultimos MESES_ENTEROS
//                     meses (solo supervisores)
//        ficha-NN     el historial de lecturas de cada medidor, repartido por
//                     placa, sin los ordenativos ni quien leyo (firestore.rules
//                     no se lo da a los lectores: dice como se cerro cada visita)
//        gestion-ficha-NN  lo mismo con quien leyo y los ordenativos de cada
//                     medidor y de cada visita (solo supervisores: los lectores solo ven el
//                     catalogo de codigos, el usuario 2026-10-06)
//        fotos-NN     las fotos de ejemplo (de la minuta y de las auditorias) del codigo NN (las
//                     ven todos, en la pestana Ordenativos; se bajan al abrir
//                     ese codigo)
//   2. Los comprime y sube, en partes de menos de 1 MB (el limite de un
//      documento de Firestore) en la coleccion `partes` (o `gestion`, la de los
//      paquetes de gestion, que firestore.rules solo deja leer a los
//      supervisores), SOLO los paquetes que
//      cambiaron desde la ultima publicacion (se comparan por hash): los demas
//      conservan sus partes, y nadie los vuelve a bajar. Despues cambia
//      `datos/manifiesto` y borra las partes que ya no se usan. Si no cambio
//      nada, no toca nada.
//   3. Borra del registro de accesos y del de errores de la pagina lo que
//      tiene mas de 12 meses.
//
// Quien puede entrar lo maneja npm run usuario, no este script.
//
// Configuracion en .env:
//
//   FIREBASE_PROYECTO=mi-proyecto
//   FIREBASE_CLAVE=firebase-clave.json        (por defecto; esta en .gitignore)
//
// Uso (desde la raiz del proyecto):
//
//   npm run publicar                  todo lo de arriba
//   npm run publicar -- --probar      arma los paquetes en dist/paquetes sin
//                                     subir nada (para ver cuanto pesan)
//   npm run publicar -- --probar --base dist/base-prueba/medidores.db
//                                     los paquetes de la base de prueba (datos
//                                     inventados, npm run base-prueba), para
//                                     probar la pagina web sin la base de verdad.
//                                     --base solo va con --probar: a Firebase se
//                                     sube siempre medidores.db.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync, gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import type { CambioRuta } from '@visualizador/shared/contrato';
import type { Dataset } from '@visualizador/shared/motor/dataset';
import type { TablaAEmpaquetar } from '@visualizador/shared/motor/paquete';
import type { FilaHistorial } from '@visualizador/shared/reglas/reporte';
import type * as FuenteSqlite from '../src/datos/fuente-sqlite.ts';
import { horaDelCambio } from './cambios-ruta.ts';
import type { Dato, Firebase } from './firebase.ts';
import { Conflicto } from './firebase.ts';
import { soloOpciones } from './opciones.ts';
import { revisarPaquete } from './privacidad.ts';
import { rearmadoCortado } from './rearmado.ts';

/** Partes de un poco menos de 1 MiB: un documento de Firestore no puede pasar de 1 MiB. */
const PARTE = 900_000;
/** Columnas que no se publican: datos personales que la pagina no necesita (las de vista_medidores valen para la vista principal, sea cual sea). */
const PRIVADAS: { [tabla: string]: string[] | undefined; vista_medidores: string[] } = {
  vista_medidores: ['cliente', 'nro_cliente'],
  // Sin quien leyo (iba en el paquete de todos hasta el 2026-12-24; ahora, en el de gestion).
  medidores_problema: ['ultimo_lector'],
};
const PROBAR_DIR = join('dist', 'paquetes');

// Una opcion mal escrita o sin el -- del medio corta aca (opciones.ts): si se ignorara, --probar publicaria para todos.
const { probar, base } = soloOpciones('publicar', { probar: { type: 'boolean' }, base: { type: 'string' } });
if (base !== undefined && !probar) {
  console.error('--base solo va con --probar: a Firebase se sube siempre medidores.db.');
  process.exit(1);
}
const DB = base ?? 'medidores.db';

if (!existsSync(DB)) {
  console.error(`No esta ${DB}: corre esto desde la raiz del proyecto.`);
  process.exit(1);
}
if (!['../../shared/dist/motor/paquete.js', '../dist/datos/fuente-sqlite.js'].every((f) => existsSync(fileURLToPath(new URL(f, import.meta.url))))) {
  console.error('Falta compilar: npm run build');
  process.exit(1);
}
// Un rearmado que se corto a la mitad deja tablas de dos tandas: no se publican asi (rearmado.ts).
{
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(DB, { readOnly: true });
  const cortado = rearmadoCortado(db);
  db.close();
  if (cortado) {
    const mensaje =
      `El rearmado de las tablas que empezo el ${cortado.desde} (${cortado.que}) no termino: quedaron tablas nuevas y viejas mezcladas. ` +
      'Terminalo con  npm run extraer -- --vistas  (no se conecta a la distribuidora; mas de una hora) y despues publica.';
    if (!probar) {
      console.error(`No se publica nada. ${mensaje}`);
      process.exit(1);
    }
    console.warn(`Atencion: ${mensaje}`);
  }
}

// La fuente SQLite del servidor, compilada (npm run build): Node no corre server/src tal cual.
const FUENTE_SQLITE = '../dist/datos/fuente-sqlite.js';
const { cargarHistorial, cargarReincidentes, cargarSqlite, fotosDeCodigo, guardarCambioRuta, hayOrdenativos, leerCodigos, tablasDisponibles, ultimaVisita, visitasQueFaltan } = (await import(
  FUENTE_SQLITE
)) as typeof FuenteSqlite;
const { cambioDe } = await import('@visualizador/shared/reglas/cambios');
const { COLECCION_GESTION, desempaquetar, empaquetar, esPaqueteDeGestion, FRAGMENTOS_FICHA, nombreFicha, paqueteFicha, sinColumnas, sinContactos, TABLA_REINCIDENTES, TABLAS_PARA_TODOS, tablaDesdeFilas } = await import(
  '@visualizador/shared/motor/paquete'
);
const { filasDeHistorial, nombreHistorial, tablaHistorial } = await import('@visualizador/shared/motor/historial');
const { mesesAntes } = await import('@visualizador/shared/reglas/fechas');
const { FORMATO_DATOS, formatoDe, MESES_EN_LA_PAGINA, MESES_REINCIDENTES_LECTOR } = await import('@visualizador/shared/reglas/formato');

/** La coleccion de las partes de un paquete: los de gestion, aparte (solo los leen los supervisores). */
const coleccionDe = (nombre: string) => (esPaqueteDeGestion(nombre) ? COLECCION_GESTION : 'partes');
const { soloCatalogo } = await import('@visualizador/shared/motor/codigos');

const mb = (n: number) => `${(n / 1024 ** 2).toFixed(1)} MB`;
const seg = (t0: number) => `${((Date.now() - t0) / 1000).toFixed(1)} s`;

// ---------------------------------------------------------------- cambios de ruta a mano

/** Los cambios de ruta o secuencia hechos a mano guardados en medidores.db (tabla cambios_ruta), por placa. */
async function cambiosLocales(): Promise<Map<string, CambioRuta>> {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(DB, { readOnly: true });
  const out = new Map<string, CambioRuta>();
  try {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'cambios_ruta'").get()) return out;
    for (const f of db.prepare('SELECT * FROM cambios_ruta').all()) {
      const c = cambioDe({
        placa: f['placa'], ruta: f['ruta'], secuencia: f['secuencia'], nota: f['nota'], usuario: f['usuario'], cuando: f['cuando'],
        rutaAntes: f['ruta_antes'], secuenciaAntes: f['secuencia_antes'], deshecho: f['deshecho'],
      });
      if (c) out.set(c.placa, c);
    }
  } finally {
    db.close();
  }
  return out;
}

/**
 * Junta los cambios de ruta o secuencia hechos a mano en la pagina (un admin,
 * coleccion cambios_ruta de Firestore) y en la PC (tabla cambios_ruta): gana
 * el mas nuevo de cada medidor (horaDelCambio). Los traidos quedan puestos en el padron
 * (guardarCambioRuta); si trajo alguno, se rehacen las formas de las rutas
 * antes de armar los paquetes, asi la publicacion ya los muestra.
 */
async function sincronizarCambiosRuta(fs: Firebase): Promise<number> {
  const t0 = Date.now();
  const locales = await cambiosLocales();
  const web = new Map<string, CambioRuta>();
  for await (const d of fs.listar<Record<string, unknown>>('cambios_ruta')) {
    const c = cambioDe({ ...d.datos, cuando: horaDelCambio(d.datos), placa: d.datos['placa'] ?? d.id } as Partial<Record<keyof CambioRuta, unknown>>);
    if (c) web.set(c.placa, c);
  }
  let bajados = 0;
  let subidos = 0;
  let sinMedidor = 0;
  for (const [placa, c] of web) {
    const local = locales.get(placa);
    if (local && local.cuando >= c.cuando) continue;
    // Deshecho en la pagina y nunca llego a la PC: no hay nada que deshacer.
    if (!local && c.deshecho) continue;
    try {
      await guardarCambioRuta(DB, { placa, ruta: c.ruta, secuencia: c.secuencia, nota: c.nota, rutaAntes: c.rutaAntes, secuenciaAntes: c.secuenciaAntes, deshacer: c.deshecho }, { cuando: c.cuando, usuario: c.usuario });
      bajados++;
    } catch (err) {
      // El medidor no esta en el padron de esta base: queda en Firestore.
      if ((err as { status?: number } | null)?.status === 404) sinMedidor++;
      else throw err;
    }
  }
  for (const [placa, c] of await cambiosLocales()) {
    const w = web.get(placa);
    if (w && w.cuando >= c.cuando) continue;
    await fs.escribir(`cambios_ruta/${placa}`, { ...c, subido: new Date() });
    subidos++;
  }
  if (bajados) {
    // Las formas de las rutas, con los cambios traidos (el padron ya los tiene).
    const { DatabaseSync } = await import('node:sqlite');
    const { armarZonasRutas } = await import('./zonas-rutas.ts');
    const { cerrarBase } = await import('./base.ts');
    const db = new DatabaseSync(DB);
    db.exec('BEGIN');
    const r = armarZonasRutas(db);
    db.exec('COMMIT');
    cerrarBase(db);
    console.log(`Formas de las rutas rehechas con los cambios: ${r.rutas} rutas (${seg(t0)}).`);
  }
  if (bajados || subidos || web.size) {
    console.log(`Cambios de ruta a mano: ${bajados} traidos de la pagina, ${subidos} subidos desde la PC${sinMedidor ? `, ${sinMedidor} de medidores que no estan en la base` : ''} (${seg(t0)}).`);
  }
  return bajados;
}

// ---------------------------------------------------------------- paquetes

/** "2026-09-22T13:55:20.000-03:00" -> "2026-09-22", como el filtro de fechas del motor. */
const diaDe = (v: string) => (/^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : '');

/**
 * Los ordenativos enteros (los de "Ver en el mapa" de un codigo) van solo con
 * los ultimos meses (el usuario, 2026-11-10: con un año de diarios pasaban a 37
 * MB, 152 armados en el celular). Las fichas de cada medidor, la cuenta de
 * ordenativos por dia y las tablas de gestion por dia van con los ultimos
 * MESES_EN_LA_PAGINA (6) meses (el usuario, 2026-11-21); en la PC esta todo.
 */
const MESES_ENTEROS = 4;

/**
 * Las tablas de analisis que son por dia y su columna de fecha: van a la
 * pagina con los ultimos MESES_EN_LA_PAGINA meses. Las que resumen todo
 * (lectores, lectores_resumen, medidores_problema) van enteras.
 */
const POR_DIA: Readonly<Record<string, string>> = {
  precontrol: 'dia',
  errores: 'fecha',
  dia_rutas: 'dia',
};

/** El dia mas nuevo de una columna de fechas ('' si no tiene ninguna). */
function diaMasNuevo(ds: Dataset, col: string): string {
  let max = '';
  for (const v of ds.column(col).dict) {
    const d = diaDe(v);
    if (d > max) max = d;
  }
  return max;
}

/**
 * Las filas de los ultimos `meses` meses (por la fecha de `col`), contados
 * desde `hasta` (si no se da, el dia mas nuevo de la tabla). Una fila sin
 * fecha reconocible queda (no se sabe si es vieja).
 */
function ultimosMeses(ds: Dataset, col: string, meses = MESES_ENTEROS, hastaDado = ''): { ds: Dataset; desde: string; sacadas: number } {
  if (!ds.columns.some((c) => c.name === col)) return { ds, desde: '', sacadas: 0 };
  const hasta = hastaDado || diaMasNuevo(ds, col);
  if (!hasta) return { ds, desde: '', sacadas: 0 };
  const fecha = ds.column(col);
  const desde = mesesAntes(hasta, meses);
  const filas: string[][] = [];
  for (let r = 0; r < ds.rowCount; r++) {
    const d = diaDe(fecha.value(r));
    if (!d || d >= desde) filas.push(ds.row(r));
  }
  if (filas.length === ds.rowCount) return { ds, desde, sacadas: 0 };
  return { ds: tablaDesdeFilas(ds, filas), desde, sacadas: ds.rowCount - filas.length };
}

/**
 * Cuantas veces aparece cada codigo por dia, y cuantas lecturas hay por dia:
 * con esto la pagina cuenta los ordenativos de un periodo (la pestana
 * Ordenativos) sin bajar la tabla entera. Con las claves ordenadas, para que
 * el paquete sea el mismo si no cambio nada.
 */
function conteoPorDia(ds: Dataset): { veces: Record<string, unknown>; lecturas: Record<string, unknown> } {
  const fecha = ds.column('fecha_lectura');
  const cod = ds.column('ordenativo');
  const veces: Record<string, Record<string, number>> = {};
  const lecturas: Record<string, number> = {};
  for (let r = 0; r < ds.rowCount; r++) {
    const dia = diaDe(fecha.value(r));
    if (!dia) continue;
    lecturas[dia] = (lecturas[dia] ?? 0) + 1;
    const c = cod.value(r);
    if (!c) continue;
    (veces[dia] ??= {})[c] = (veces[dia]![c] ?? 0) + 1;
  }
  const ordenado = (o: Record<string, unknown>): Record<string, unknown> =>
    Object.fromEntries(Object.keys(o).sort().map((k) => [k, typeof o[k] === 'object' ? ordenado(o[k] as Record<string, unknown>) : o[k]]));
  return { veces: ordenado(veces), lecturas: ordenado(lecturas) };
}

/** Las filas de una tabla repartidas por placa en los paquetes de ficha (ver paqueteFicha), las de cada medidor juntas: pesan un 16 % menos. */
function porFicha(ds: Dataset): Map<string, string[][]> {
  const placa = ds.column('placa');
  const grupos = new Map<string, string[][]>();
  for (let r = 0; r < ds.rowCount; r++) {
    const nombre = paqueteFicha(placa.value(r));
    let g = grupos.get(nombre);
    if (!g) grupos.set(nombre, (g = []));
    g.push(ds.row(r));
  }
  const i = ds.columns.indexOf(placa);
  for (const g of grupos.values()) g.sort((a, b) => (a[i]! < b[i]! ? -1 : a[i]! > b[i]! ? 1 : 0));
  return grupos;
}

/** Arma los paquetes (sin comprimir) desde medidores.db. */
/** Un paquete armado: su nombre, cuanto pesa sin comprimir y comprimido (gz). */
type Paquete = { nombre: string; crudo: number; gz: Buffer };

async function armarPaquetes(): Promise<Paquete[]> {
  const paquetes: Paquete[] = [];
  const comprimir = (nombre: string, tablas: TablaAEmpaquetar[], extra: unknown) => {
    // El ultimo control: ninguna columna con nombre de dato personal (privacidad.ts); corta antes de subir nada.
    revisarPaquete(
      nombre,
      tablas.map((t) => ({ nombre: t.nombre, columnas: t.ds.columns.map((c) => c.name) })),
      { paraTodos: !esPaqueteDeGestion(nombre) },
    );
    // Cada columna, de la forma que menos ocupa comprimida (paquete.ts, VMP4): se mide con gzip, como se sube.
    const crudo = empaquetar(tablas, extra, { medir: (b) => gzipSync(b, { level: 6 }).length });
    const gz = gzipSync(crudo, { level: 9 });
    paquetes.push({ nombre, crudo: crudo.length, gz });
    return { crudo, gz };
  };
  const medir = async (nombre: string, armar: () => Promise<{ tablas: TablaAEmpaquetar[]; extra: unknown }>) => {
    const t0 = Date.now();
    process.stdout.write(`Armando ${nombre}... `);
    const { tablas, extra } = await armar();
    const { crudo, gz } = comprimir(nombre, tablas, extra);
    const filas = tablas.reduce((s, t) => s + t.ds.rowCount, 0);
    console.log(`${filas.toLocaleString('es-AR')} filas, ${mb(crudo.length)} -> ${mb(gz.length)} comprimido (${seg(t0)}).`);
  };
  // Ninguna tabla sale con mails ni telefonos en sus textos (reglas/contactos.ts): se tapan aca y se anota cuantos.
  const tapados: string[] = [];
  const publicable = (tabla: string, ds: Dataset): Dataset => {
    const r = sinContactos(ds);
    for (const [col, n] of Object.entries(r.tapados)) tapados.push(`${tabla}.${col} ${n.toLocaleString('es-AR')}`);
    return r.ds;
  };
  const ordenativos = (await hayOrdenativos(DB)) ? publicable('ordenativos', await cargarSqlite(DB, 'ordenativos')) : null;
  // La historia que va a la pagina: los ultimos MESES_EN_LA_PAGINA meses, contados desde la lectura mas nueva (la
  // misma fecha para todo, asi las fichas, los ordenativos y las tablas por dia empiezan el mismo dia).
  // Nunca despues de hoy: una fecha mal cargada (del futuro) no corre la ventana.
  const hoy = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Argentina/Buenos_Aires' });
  const ultima = await ultimaVisita(DB);
  const masNuevo = ultima || (ordenativos && diaMasNuevo(ordenativos, 'fecha_lectura')) || '';
  const hasta = masNuevo > hoy ? hoy : masNuevo;
  const recortes: string[] = [];
  const deLaPagina = (tabla: string, ds: Dataset, col: string): Dataset => {
    const r = ultimosMeses(ds, col, MESES_EN_LA_PAGINA, hasta);
    if (r.sacadas) recortes.push(`${tabla} ${r.sacadas.toLocaleString('es-AR')}`);
    return r.ds;
  };
  const ordenativosPagina = ordenativos && deLaPagina('ordenativos (fichas y cuenta por dia)', ordenativos, 'fecha_lectura');
  // Las visitas de esos meses, para el historial de cada ficha (null: la base no tiene las lecturas armadas).
  const lecturas = ultima === null ? null : publicable('lecturas', await cargarHistorial(DB, hasta && mesesAntes(hasta, MESES_EN_LA_PAGINA)));

  await medir('principal', async () => {
    // Sin tabla: vista_consulta (o vista_medidores en una base de antes), la misma que abre el visualizador.
    const ds = publicable('principal', sinColumnas(await cargarSqlite(DB), PRIVADAS.vista_medidores));
    // Guardada en el orden de las rutas comprime casi a la mitad; la pagina la vuelve a ordenar por placa (ver paquete.ts).
    return { tablas: [{ nombre: 'principal', ds, zonas: true, reordenar: { por: ['ruta', 'orden'], clave: 'placa' } }], extra: null };
  });
  // Las tablas de analisis: las que ve todo el que entra (analisis) y las de gestion, aparte.
  const disponibles = await tablasDisponibles(DB);
  const cargarTablas = async (nombres: string[]) => {
    const tablas: TablaAEmpaquetar[] = [];
    for (const t of nombres) {
      let ds = await cargarSqlite(DB, t);
      const privadas = PRIVADAS[t];
      const col = POR_DIA[t];
      if (col) ds = deLaPagina(t, ds, col);
      tablas.push({ nombre: t, ds: publicable(t, privadas ? sinColumnas(ds, privadas) : ds) });
    }
    return tablas;
  };
  // El catalogo de codigos, en el paquete de todos (analisis) y sin cuantas veces se cargo cada uno: los lectores consultan que es
  // cada codigo (el usuario, 2026-10-06), pero no ven los ordenativos cargados. Entero (con las veces), en gestion.
  const codigos = await leerCodigos(DB);
  await medir('analisis', async () => {
    // Contados desde hoy, no desde la lectura mas nueva (el usuario, 2026-12-28); la pagina los vuelve a recortar al abrirla (reincidentesAl).
    const tablas: TablaAEmpaquetar[] = disponibles.includes('medidores_problema')
      ? [{ nombre: TABLA_REINCIDENTES, ds: publicable(TABLA_REINCIDENTES, await cargarReincidentes(DB, mesesAntes(hoy, MESES_REINCIDENTES_LECTOR))) }]
      : [];
    return { tablas, extra: { codigos: codigos && soloCatalogo(codigos), tablas: tablas.map((t) => t.nombre) } };
  });
  // Las fotos de ejemplo (de la minuta y de las auditorias), un paquete por codigo (las ven todos; se bajan al abrir el codigo en Ordenativos).
  const conFotos = (codigos?.codigos ?? []).filter((c) => c.fotos);
  if (conFotos.length) {
    const t0 = Date.now();
    process.stdout.write(`Armando las fotos de ejemplo (${conFotos.length} codigos)... `);
    let crudo = 0;
    let gz = 0;
    for (const c of conFotos) {
      const p = comprimir(`fotos-${c.codigo}`, [], { codigo: c.codigo, fotos: await fotosDeCodigo(DB, c.codigo) });
      crudo += p.crudo.length;
      gz += p.gz.length;
    }
    console.log(`${conFotos.reduce((t, c) => t + (c.fotos ?? 0), 0)} fotos, ${mb(crudo)} -> ${mb(gz)} comprimido (${seg(t0)}).`);
  }
  // El catalogo con las veces y la cuenta de ordenativos por dia, con lo de gestion (solo supervisores).
  await medir('gestion', async () => {
    const tablas = await cargarTablas(disponibles.filter((t) => !TABLAS_PARA_TODOS.includes(t)));
    const extra: { codigos: unknown; tablas: string[]; conteoOrdenativos?: ReturnType<typeof conteoPorDia> } = { codigos, tablas: tablas.map((t) => t.nombre) };
    if (ordenativosPagina) extra.conteoOrdenativos = conteoPorDia(ordenativosPagina);
    return { tablas, extra };
  });
  // Enteros: para "Ver en el mapa" de Ordenativos (se bajan al usarlo), de los ultimos MESES_ENTEROS meses.
  if (ordenativos) {
    await medir('ordenativos', async () => {
      const r = ultimosMeses(ordenativos, 'fecha_lectura');
      process.stdout.write(`desde el ${r.desde}: `);
      return { tablas: [{ nombre: 'ordenativos', ds: r.ds }], extra: null };
    });
  }

  // La ficha de cada medidor, repartida por placa: abrirla baja uno solo de estos. Con los ultimos MESES_EN_LA_PAGINA meses.
  if (ordenativosPagina || lecturas) {
    const t0 = Date.now();
    process.stdout.write(`Armando las fichas (${FRAGMENTOS_FICHA} paquetes por placa)... `);
    const ordenativos = ordenativosPagina;
    const ords = ordenativos ? porFicha(ordenativos) : new Map();
    const lecs = lecturas ? porFicha(lecturas) : new Map();
    // Para todos, el historial sin los ordenativos de cada visita ni quien la hizo (los lectores ven la fecha y como
    // se tomo; el usuario, 2026-11-21).
    const SOLO_GESTION = ['ordenativos', 'lector'];
    const sinOrds = lecturas ? sinColumnas(lecturas, SOLO_GESTION) : null;
    const quitar = new Set((lecturas?.columns ?? []).flatMap((c, j) => (SOLO_GESTION.includes(c.name) ? [j] : [])));
    let crudoTotal = 0;
    let gzTotal = 0;
    let mayor = 0;
    const sumar = (crudo: Uint8Array, gz: Uint8Array) => {
      crudoTotal += crudo.length;
      gzTotal += gz.length;
      mayor = Math.max(mayor, gz.length);
    };
    for (let i = 0; i < FRAGMENTOS_FICHA; i++) {
      const nombre = nombreFicha(i);
      // La de gestion (supervisores): sus ordenativos y el historial con los ordenativos de cada visita.
      const tablas = [];
      if (ordenativos) tablas.push({ nombre: 'ordenativos', ds: tablaDesdeFilas(ordenativos, ords.get(nombre) ?? []) });
      if (lecturas) tablas.push({ nombre: 'lecturas', ds: tablaDesdeFilas(lecturas, lecs.get(nombre) ?? []) });
      const gestion = comprimir(`gestion-${nombre}`, tablas, null);
      sumar(gestion.crudo, gestion.gz);
      if (sinOrds) {
        const filas = (lecs.get(nombre) ?? []).map((f: string[]) => f.filter((_, j) => !quitar.has(j)));
        const todos = comprimir(nombre, [{ nombre: 'lecturas', ds: tablaDesdeFilas(sinOrds, filas) }], null);
        sumar(todos.crudo, todos.gz);
      }
    }
    console.log(`${mb(crudoTotal)} -> ${mb(gzTotal)} comprimido; cada ficha baja hasta ${(mayor / 1024).toFixed(0)} KB (${seg(t0)}).`);
  }
  console.log(`Mails, telefonos, DNI y nombres tapados (valores distintos): ${tapados.length ? tapados.join(', ') : 'ninguno'}.`);
  if (hasta) {
    console.log(
      `Historia en la pagina: los ultimos ${MESES_EN_LA_PAGINA} meses hasta el ${hasta}` +
        (recortes.length ? `; filas mas viejas que no se publican (siguen en la PC): ${recortes.join(', ')}.` : '; no habia nada mas viejo.'),
    );
  }
  return paquetes;
}

/** El commit del codigo (con "-sucio" si hay cambios sin commitear); '' sin git. */
function commitActual(): string {
  const git = (args: string[]) => {
    const r = spawnSync('git', args, { encoding: 'utf8' });
    return r.status === 0 ? r.stdout.trim() : null;
  };
  const commit = git(['rev-parse', '--short', 'HEAD']);
  if (!commit) return '';
  // Los datos (medidores.db, los .json de la raiz) estan en .gitignore: solo cuenta el codigo.
  return git(['status', '--porcelain', '--untracked-files=no']) ? `${commit}-sucio` : commit;
}

const partesDe = (gz: Buffer) => {
  const out: Buffer[] = [];
  for (let i = 0; i < gz.length; i += PARTE) out.push(gz.subarray(i, i + PARTE));
  return out;
};

/**
 * Sube los paquetes que cambiaron (una version nueva de sus partes) y deja el
 * manifiesto apuntando a cada uno; los que no cambiaron conservan sus partes.
 */
/** Un paquete en el manifiesto: cuantas partes, cuanto pesa, su hash y la version de sus partes. */
type EntradaManifiesto = { partes: number; bytes: number; crudo: number; hash: string; version?: string | undefined; coleccion?: string };
/** `commit`: el del codigo que armo los paquetes ("-sucio" con cambios sin commitear), para saber de donde salio lo publicado. */
type Manifiesto = { version: string; publicado: string; formato: number; commit?: string; paquetes: Record<string, EntradaManifiesto> };

/**
 * El historial cargado desde la pagina (Cargar reportes; el usuario,
 * 2026-11-19): sus paquetes historial-NNN (indice en datos/historial) quedan
 * publicados; de ellos se sacan las visitas que la PC ya tiene (se cargo el
 * mismo reporte aca), y los que quedan vacios se borran. Asi lo cargado desde
 * la pagina se ve hasta que pasa por la PC, y nunca dos veces. Devuelve los
 * paquetes de historial que quedan y los que habia antes (para no borrar sus
 * partes todavia: prefijosEnUso).
 */
type Historial = {
  ahora: Record<string, EntradaManifiesto>;
  antes: Record<string, EntradaManifiesto>;
  /** Escribe el indice nuevo (datos/historial) y devuelve lo que quedo en el; lo llama subir despues del manifiesto. */
  confirmar?: () => Promise<Record<string, EntradaManifiesto>>;
};
async function reconciliarHistorial(fs: Firebase): Promise<Historial> {
  const leido = await fs.leerConHora<{ fragmentos?: Dato; paquetes?: Dato }>('datos/historial');
  const idx = leido?.datos ?? null;
  const paquetes = ((idx?.paquetes ?? {}) as unknown as Record<string, EntradaManifiesto>);
  if (!idx || !Object.keys(paquetes).length) return { ahora: {}, antes: {} };
  if ((await ultimaVisita(DB)) === null) {
    console.log('Historial cargado desde la pagina: queda como esta (esta base no tiene lecturas para compararlo).');
    return { ahora: paquetes, antes: paquetes };
  }
  const t0 = Date.now();
  // Las visitas de cada paquete de gestion (tienen los ordenativos; el de todos es el mismo sin ellos).
  const visitas: FilaHistorial[] = [];
  const antes = new Map<string, number>();
  for (const [nombre, p] of Object.entries(paquetes)) {
    if (!nombre.startsWith('gestion-historial-')) continue;
    const partes: Buffer[] = [];
    for (let i = 0; i < p.partes; i++) {
      const doc = await fs.leer<{ datos?: Dato }>(`${p.coleccion ?? 'partes'}/${p.version}-${nombre}-${i}`);
      if (!(doc?.datos instanceof Buffer)) throw new Error(`Falta la parte ${i + 1} de ${nombre} (historial cargado desde la pagina).`);
      partes.push(doc.datos);
    }
    const ds = desempaquetar(gunzipSync(Buffer.concat(partes))).tablas.get('lecturas');
    const filas = ds ? filasDeHistorial(ds) : [];
    antes.set(nombre, filas.length);
    visitas.push(...filas);
  }
  const quedan = await visitasQueFaltan(DB, visitas);
  const repartido = Number(idx.fragmentos) === FRAGMENTOS_FICHA;
  const porPaquete = new Map<string, FilaHistorial[]>();
  for (const v of quedan) {
    const n = nombreHistorial(v.placa, FRAGMENTOS_FICHA, true);
    const lista = porPaquete.get(n);
    if (lista) lista.push(v);
    else porPaquete.set(n, [v]);
  }
  const version = `w${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`;
  const nuevos: Record<string, EntradaManifiesto> = {};
  let rearmados = 0;
  for (const [nombreGestion, filas] of porPaquete) {
    const nombreTodos = nombreGestion.replace(/^gestion-/, '');
    // Sin visitas que la PC ya tenga (y repartido igual): queda como esta.
    if (repartido && antes.get(nombreGestion) === filas.length && paquetes[nombreGestion] && paquetes[nombreTodos]) {
      nuevos[nombreGestion] = paquetes[nombreGestion]!;
      nuevos[nombreTodos] = paquetes[nombreTodos]!;
      continue;
    }
    rearmados++;
    for (const [nombre, conOrdenativos, coleccion] of [
      [nombreGestion, true, COLECCION_GESTION],
      [nombreTodos, false, 'partes'],
    ] as const) {
      const crudo = empaquetar([{ nombre: 'lecturas', ds: tablaHistorial(filas, conOrdenativos) }]);
      const gz = gzipSync(crudo, { level: 9 });
      const partes = partesDe(gz);
      for (const [i, datos] of partes.entries()) await fs.escribir(`${coleccion}/${version}-${nombre}-${i}`, { datos });
      nuevos[nombre] = { partes: partes.length, bytes: gz.length, crudo: crudo.length, hash: createHash('sha256').update(gz).digest('hex').slice(0, 32), version };
      if (coleccion !== 'partes') nuevos[nombre]!.coleccion = coleccion;
    }
  }
  const sacadas = visitas.length - quedan.length;
  if (!sacadas && !rearmados && repartido) {
    console.log(`Historial cargado desde la pagina: ${quedan.length.toLocaleString('es-AR')} visitas que la PC todavia no tiene; queda como esta.`);
    return { ahora: paquetes, antes: paquetes };
  }
  // El indice nuevo se escribe despues del manifiesto (el consejo de revision, 2026-11-21): si iba antes, mientras
  // tanto la pagina no tenia esas visitas en ningun lado (ni en el historial ni en las fichas de la PC, todavia
  // sin publicar). Solo si nadie cargo un reporte desde la pagina mientras tanto: si no, esa carga se perdia; si
  // alguien lo hizo, queda lo suyo y esto se reconcilia en la proxima publicacion.
  const confirmar = async (): Promise<Record<string, EntradaManifiesto>> => {
    try {
      // Sin las cargas (quien y que archivo): van en cargas/historial, que lee solo el admin (moverCargas).
      await fs.escribir('datos/historial', { fragmentos: FRAGMENTOS_FICHA, paquetes: nuevos, actualizado: new Date() }, { siNoCambioDesde: leido!.hora });
    } catch (err) {
      if (!(err instanceof Conflicto)) throw err;
      console.log('Historial cargado desde la pagina: se cargo un reporte desde la pagina mientras se publicaba; queda lo suyo y se reconcilia en la proxima publicacion.');
      return ((await fs.leer<{ paquetes?: Dato }>('datos/historial'))?.paquetes ?? {}) as unknown as Record<string, EntradaManifiesto>;
    }
    // Las partes de los paquetes reemplazados o vaciados no se borran aca: quien tiene la pagina abierta todavia
    // las puede pedir. Las borra subir en la publicacion siguiente (prefijosEnUso).
    console.log(
      `Historial cargado desde la pagina: ${sacadas.toLocaleString('es-AR')} visitas que la PC ya tiene, sacadas; ` +
        `quedan ${quedan.length.toLocaleString('es-AR')} en ${(Object.keys(nuevos).length / 2).toLocaleString('es-AR')} paquetes (${seg(t0)}).`,
    );
    return nuevos;
  };
  return { ahora: nuevos, antes: paquetes, confirmar };
}

/**
 * Las partes que `subir` no borra: las de lo publicado ahora y tambien las de
 * la publicacion anterior (el consejo de revision, 2026-11-21). La pagina lee
 * el manifiesto una vez al abrir; si se borraban enseguida, a quien la tenia
 * abierta le fallaba la proxima ficha que abriera. Asi se borran en la
 * publicacion siguiente: falla solo si la pagina quedo abierta durante dos
 * publicaciones, y entonces pide recargar (datos.ts, AVISO_DATOS_NUEVOS).
 */
/** Una parte de historial cargada desde la pagina ("w" + AAAAMMDDhhmmss UTC) hace menos de un dia (o con la hora adelantada). */
function cargaReciente(id: string, ahora: Date): boolean {
  const m = /^w(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})-/.exec(id);
  if (!m) return false;
  const cuando = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, +m[6]!);
  // Un dia, no una hora: una carga lenta o con el reloj de la PC atrasado no pierde sus partes.
  return ahora.getTime() - cuando < 86_400_000;
}

function prefijosEnUso(coleccion: string, ...listas: Record<string, EntradaManifiesto>[]): string[] {
  const out = new Set<string>();
  for (const lista of listas) {
    for (const [n, p] of Object.entries(lista)) if ((p.coleccion ?? 'partes') === coleccion && p.version) out.add(`${p.version}-${n}-`);
  }
  return [...out];
}

/**
 * Borra las partes de Firestore que no usa ninguna de las listas (lo publicado ahora, lo de la publicacion anterior,
 * el historial cargado desde la pagina) y devuelve cuantas borro.
 */
async function borrarPartesViejas(fs: Firebase, d: Date, enUsoListas: Record<string, EntradaManifiesto>[]): Promise<number> {
  // El historial cargado desde la pagina, leido otra vez justo antes de borrar: si el admin cargo un reporte mientras
  // se publicaba, sus partes estan en uso (el consejo de revision, 2026-11-21: antes se podian borrar).
  const historialAhora = ((await fs.leer<{ paquetes?: Dato }>('datos/historial'))?.paquetes ?? {}) as unknown as Record<string, EntradaManifiesto>;
  let borradas = 0;
  for (const coleccion of ['partes', COLECCION_GESTION]) {
    // Tambien las del historial cargado desde la pagina (datos/historial), que no van en el manifiesto.
    const enUso = prefijosEnUso(coleccion, ...enUsoListas, historialAhora);
    for await (const p of fs.listar(coleccion, { sinCampos: true })) {
      // Las partes de una carga desde la pagina del ultimo dia no se tocan: puede estar subiendolas (primero las
      // partes, al final el indice). Si quedaron huerfanas, se borran en otra publicacion.
      if (cargaReciente(p.id, d)) continue;
      // Prefijo y numero de parte: "v-gestion-" no tiene que tapar las partes viejas de "v-gestion-ficha-00-".
      if (!enUso.some((pre) => p.id.startsWith(pre) && /^\d+$/.test(p.id.slice(pre.length)))) {
        await fs.borrar(`${coleccion}/${p.id}`);
        borradas++;
      }
    }
  }
  return borradas;
}

async function subir(fs: Firebase, paquetes: Paquete[], historial: Historial = { ahora: {}, antes: {} }): Promise<void> {
  const t0 = Date.now();
  const d = new Date();
  const version = `v${d.toISOString().replace(/[-:T]/g, '').slice(0, 14)}`;
  const anterior = (await fs.leer<Partial<Manifiesto>>('datos/manifiesto')) ?? { paquetes: {} };
  const tareas: { ruta: string; datos: Buffer }[] = [];
  const manifiesto: Manifiesto = { version, publicado: d.toISOString(), formato: FORMATO_DATOS, commit: commitActual(), paquetes: {} };
  const iguales: string[] = [];
  for (const p of paquetes) {
    const hash = createHash('sha256').update(p.gz).digest('hex').slice(0, 32);
    const antes = anterior.paquetes?.[p.nombre];
    const coleccion = coleccionDe(p.nombre);
    // Un paquete que paso a ser de gestion se vuelve a subir, a su coleccion (las partes viejas se borran abajo).
    if (antes && antes.hash === hash && (antes.coleccion ?? 'partes') === coleccion) {
      // No cambio: se queda con sus partes (de la version en que se subio).
      manifiesto.paquetes[p.nombre] = { ...antes, version: antes.version ?? anterior.version };
      iguales.push(p.nombre);
      continue;
    }
    const partes = partesDe(p.gz);
    manifiesto.paquetes[p.nombre] = { partes: partes.length, bytes: p.gz.length, crudo: p.crudo, hash, version };
    if (coleccion !== 'partes') manifiesto.paquetes[p.nombre]!.coleccion = coleccion;
    partes.forEach((datos, i) => tareas.push({ ruta: `${coleccion}/${version}-${p.nombre}-${i}`, datos }));
  }
  const quitados = Object.keys(anterior.paquetes ?? {}).filter((n) => !manifiesto.paquetes[n]);
  if (!tareas.length && !quitados.length && formatoDe(anterior) === FORMATO_DATOS) {
    console.log(`Nada cambio desde la ultima publicacion (${iguales.join(', ')}): no se sube nada.`);
    // Las fichas son las mismas, pero el historial cargado desde la pagina puede haber cambiado.
    const confirmado = historial.confirmar ? await historial.confirmar() : null;
    // Igual se borran las partes que ya no usa nadie: un paquete quitado en la publicacion anterior queda una mas y,
    // sin esto, para siempre si despues nada cambia (el usuario, 2026-11-28: quedo una parte del plano de la distribuidora).
    const lo = { ...(anterior.paquetes ?? {}) } as Record<string, EntradaManifiesto>;
    for (const [n, e] of Object.entries(lo)) lo[n] = { ...e, version: e.version ?? anterior.version };
    const borradas = await borrarPartesViejas(fs, d, [lo, historial.ahora, historial.antes, confirmado ?? {}]);
    if (borradas) console.log(`${borradas} partes viejas borradas.`);
    return;
  }
  if (iguales.length) console.log(`Sin cambios (no se vuelven a subir): ${iguales.join(', ')}.`);
  let hechas = 0;
  // De a cuatro a la vez.
  const trabajar = async () => {
    for (let t = tareas.shift(); t; t = tareas.shift()) {
      await fs.escribir(t.ruta, { datos: t.datos });
      hechas++;
      process.stdout.write(`\rSubiendo partes: ${hechas}`);
    }
  };
  await Promise.all([trabajar(), trabajar(), trabajar(), trabajar()]);
  console.log(` (${seg(t0)}).`);
  await fs.escribir('datos/manifiesto', manifiesto);
  // Recien ahora, con las fichas nuevas publicadas, el historial sin lo que ellas ya tienen.
  const confirmado = historial.confirmar ? await historial.confirmar() : null;
  // Las partes que no usa ni lo publicado ahora ni lo de la publicacion anterior (en su coleccion) ya no las pide
  // nadie: las de la anterior quedan una publicacion mas, para quien tiene la pagina abierta (prefijosEnUso).
  const previos: Record<string, EntradaManifiesto> = {};
  for (const [n, p] of Object.entries(anterior.paquetes ?? {})) previos[n] = { ...p, version: p.version ?? anterior.version };
  const borradas = await borrarPartesViejas(fs, d, [manifiesto.paquetes, previos, historial.ahora, historial.antes, confirmado ?? {}]);
  const subido = paquetes.filter((p) => !iguales.includes(p.nombre)).reduce((s, p) => s + p.gz.length, 0);
  const total = paquetes.reduce((s, p) => s + p.gz.length, 0);
  console.log(
    `Publicada la version ${version}: ${mb(subido)} subidos de ${mb(total)} en total${borradas ? ` (${borradas} partes viejas borradas)` : ''}. ` +
      (iguales.length ? 'Quien ya tenia los datos baja solo lo que cambio.' : 'Cada persona vuelve a bajar todo una vez.'),
  );
}

// ---------------------------------------------------------------- principal

const t0 = Date.now();
if (probar) {
  const paquetes = await armarPaquetes();
  rmSync(PROBAR_DIR, { recursive: true, force: true });
  mkdirSync(PROBAR_DIR, { recursive: true });
  const manifiesto: Manifiesto = { version: 'prueba', publicado: new Date().toISOString(), formato: FORMATO_DATOS, paquetes: {} };
  for (const p of paquetes) {
    writeFileSync(join(PROBAR_DIR, `${p.nombre}.gz`), p.gz);
    // El hash de verdad: la pagina de prueba guarda los paquetes en el navegador, como la publicada.
    manifiesto.paquetes[p.nombre] = { partes: partesDe(p.gz).length, bytes: p.gz.length, crudo: p.crudo, hash: createHash('sha256').update(p.gz).digest('hex').slice(0, 32) };
    if (coleccionDe(p.nombre) !== 'partes') manifiesto.paquetes[p.nombre]!.coleccion = coleccionDe(p.nombre);
  }
  writeFileSync(join(PROBAR_DIR, 'manifiesto.json'), JSON.stringify(manifiesto, null, 2));
  const total = paquetes.reduce((s, p) => s + p.gz.length, 0);
  console.log(`\nPrueba: ${mb(total)} en total, ${Object.values(manifiesto.paquetes).reduce((s, p) => s + p.partes, 0)} partes, en ${PROBAR_DIR} (${seg(t0)}).`);
  console.log('Firestore gratis: 10 GiB de descarga por mes. Al entrar se baja principal y analisis (y gestion, un supervisor); lo demas, al usarlo (una ficha, un paquete chico).');
  process.exit(0);
}

// Un publicar a la vez (candado.ts): dos a la vez cruzaban partes y manifiestos.
{
  const { tomarCandado } = await import('./candado.ts');
  mkdirSync('dist', { recursive: true });
  const candado = tomarCandado(join('dist', 'publicar.candado'));
  if ('ocupado' in candado) {
    console.error(`Ya hay otro npm run publicar corriendo (${candado.ocupado}): espera a que termine y volve a correrlo.`);
    process.exit(1);
  }
}
const { borrarRegistrosViejos, conectar, REGISTROS } = await import('./firebase.ts');
const fs = await conectar({ proyecto: process.env['FIREBASE_PROYECTO'] ?? '', clave: process.env['FIREBASE_CLAVE'] || 'firebase-clave.json' });
console.log(`Proyecto de Firebase: ${fs.proyecto}`);
{
  // Antes de tocar nada: la pagina publicada tiene que saber leer lo que se va a subir (formato-pagina.ts).
  const { controlarPagina } = await import('./formato-pagina.ts');
  const motivo = await controlarPagina(fs.proyecto ?? process.env['FIREBASE_PROYECTO'] ?? '', FORMATO_DATOS);
  if (motivo) {
    console.error(motivo);
    process.exit(1);
  }
}
await sincronizarCambiosRuta(fs);
// Los reportes cargados desde la pagina que quedaron en datos/historial (lo leen tambien los lectores), a cargas/historial.
await (await import('./cargas-historial.ts')).moverCargas(fs);
await subir(fs, await armarPaquetes(), await reconciliarHistorial(fs));
const viejos = await borrarRegistrosViejos(fs);
const cuantos = Object.values(viejos).reduce((s, n) => s + n, 0);
if (cuantos) console.log(`Registros de la pagina: ${Object.entries(viejos).map(([c, n]) => `${n} de ${c}`).join(', ')} con mas de ${REGISTROS.dias} dias, borrados.`);
console.log(`Listo en ${seg(t0)}.`);
