#!/usr/bin/env node
// bajar-reporte.ts
//
// Baja del Portal de Lecturas el "Reporte de lecturas por Zona-Contratista"
// del dia (la contratista, todas las zonas), lo deja preparado como los que
// se arman a mano (fecha y hora en columnas aparte, ordenado; ver
// preparar-reporte.ts) y lo importa a medidores.db (ver importar-reporte.ts).
// Consulta el Portal de Lecturas de la distribuidora: se corre solo a mano y solo
// cuando hace falta (no hay ninguna tarea que lo corra sola). Lo habitual es
// bajar el Excel del portal a mano e importarlo con npm run importar.
//
//   npm run reporte                          # el reporte de hoy
//   npm run reporte -- --fecha 23/09/2026    # el de otro dia (o --fecha ayer)
//   npm run reporte -- --sin-importar        # bajarlo y prepararlo, sin importarlo
//   npm run reporte -- --preparar "<crudo .xlsx>" ["<destino .xlsx>"]
//                                            # solo preparar uno bajado a mano
//
// El archivo queda en Descargas (o en la carpeta REPORTES_DIR del .env) con el
// nombre de siempre: "Reporte de lecturas por Zona-Contratista_20260923-23.09.xlsx".
// Si ya existe, se reemplaza. Lo que hace queda anotado en reporte.log.
//
// El token: usa PORTAL_TOKEN del .env, que se copia a mano del portal. Si
// vencio o no esta, se detiene y avisa: este script no entra al portal ni
// renueva tokens (no hay ningun ingreso automatico a la cuenta de Microsoft).
//
// Trafico: el portal arma el reporte aparte y tarda de 5 minutos a mas de una
// hora. Se pide una sola vez (si ya hay uno de ese dia pedido hace poco, se usa
// ese) y se pregunta si esta listo cada 4 a 8 minutos (al azar): unos pocos
// pedidos por hora.

import { spawn } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { opcionesOSalir } from './opciones.ts';
import { prepararReporte } from './preparar-reporte.ts';

/** La raiz del proyecto (este archivo esta en server/pipeline/): ahi van reporte.log y medidores.db. */
const RAIZ = fileURLToPath(new URL('../..', import.meta.url));
const LOG = join(RAIZ, 'reporte.log');
const BASE = 'https://api.portal-lecturas.example/';
const REPORTE = { id: 9, nombre: 'Reporte de lecturas por Zona-Contratista' };
const CONTRATISTA = process.env['PORTAL_CONTRATISTA'] ?? '';
// Cada cuanto se pregunta si el reporte esta listo: al azar entre 4 y 8 minutos, cada vez distinto.
const espera = () => (4 + Math.random() * 4) * 60_000;
const MAXIMO = 4 * 3600_000; // cuanto se espera como mucho
const RECIENTE = 2 * 3600_000; // un reporte de hoy pedido hace menos que esto se reutiliza

// Una opcion mal escrita o sin el -- del medio corta aca (opciones.ts): si se
// ignorara, un --preparar mal escrito iria a pedir el reporte al portal.
const { valores: op, posicionales } = opcionesOSalir('reporte', {
  preparar: { type: 'string' },
  fecha: { type: 'string' },
  'sin-importar': { type: 'boolean' },
});
if (posicionales.length > (op.preparar === undefined ? 0 : 1)) {
  console.error(`reporte no entiende ${posicionales.join(' ')}. No se hizo nada. Uso: npm run reporte -- [--fecha dd/mm/aaaa] [--sin-importar], o -- --preparar "<crudo .xlsx>" ["<destino .xlsx>"]`);
  process.exit(1);
}

const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));
const dos = (n: number) => String(n).padStart(2, '0');

function log(mensaje: string): void {
  const d = new Date();
  const linea = `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}  ${mensaje}`;
  console.log(linea);
  try {
    appendFileSync(LOG, `${linea}\n`);
  } catch {
    // Sin el log igual sigue.
  }
}

/** --fecha dd/mm/aaaa, dd-mm-aaaa, aaaa-mm-dd o "ayer"; sin --fecha, hoy. */
function fechaPedida(): Date {
  const v = op.fecha;
  const hoy = new Date();
  if (!v) return new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  if (v === 'ayer') return new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 1);
  let m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(v);
  if (m) return new Date(+m[3]!, +m[2]! - 1, +m[1]!);
  m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) return new Date(+m[1]!, +m[2]! - 1, +m[3]!);
  throw new Error(`No entiendo la fecha "${v}": usa dd/mm/aaaa (por ejemplo --fecha 23/09/2026) o --fecha ayer.`);
}

// ---------- API ----------

const token = process.env['PORTAL_TOKEN'] ?? '';
const UTILITY_ID = process.env['PORTAL_UTILITY_ID'] ?? '';

/** Sin token valido se detiene: no se renueva solo (ver el comentario de arriba). */
function sinToken(motivo: string): Error {
  return new Error(`${motivo}. Este script no renueva tokens: copia uno nuevo del portal en PORTAL_TOKEN (.env) o baja el Excel a mano e importalo con npm run importar.`);
}

/** Un pedido a la API. Los GET se reintentan ante un corte o un error del servidor; el POST no, para no pedir dos reportes. */
/** Un pedido a la API: el metodo (GET si no se dice) y el cuerpo, si va. */
type Opciones = { metodo?: string; cuerpo?: unknown };

async function llamar(ruta: string, { metodo = 'GET', cuerpo }: Opciones = {}): Promise<{ status: number; datos: unknown }> {
  const intentos = metodo === 'GET' ? 3 : 1;
  for (let intento = 1; ; intento++) {
    let res;
    try {
      res = await fetch(ruta.startsWith('http') ? ruta : BASE + ruta, {
        method: metodo,
        headers: {
          Authorization: token,
          'Utility-ID': UTILITY_ID,
          Channel: 'backoffice',
          Accept: 'application/json',
          ...(cuerpo ? { 'Content-Type': 'application/json' } : {}),
          Origin: 'https://portal-lecturas.example',
          Referer: 'https://portal-lecturas.example/',
        },
        ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
      });
    } catch (err) {
      if (intento >= intentos) throw new Error(`Sin conexion con el portal: ${(err as Error).message}`);
      await sleep(30_000 * intento);
      continue;
    }
    if ((res.status === 429 || res.status >= 500) && intento < intentos) {
      await sleep(60_000 * intento);
      continue;
    }
    const texto = await res.text();
    let datos: unknown = texto;
    try {
      datos = texto ? JSON.parse(texto) : null;
    } catch {
      // Queda el texto.
    }
    return { status: res.status, datos };
  }
}

/** Como llamar(), pero se detiene si el token vencio y espera los trabajos (el portal responde 202 con la direccion del resultado). */
async function api(ruta: string, opciones?: Opciones): Promise<unknown> {
  let r = await llamar(ruta, opciones);
  if (r.status === 401) throw sinToken('El portal rechazo el token (vencido)');
  const trabajo = r.status === 202 && (r.datos as { url?: string } | null)?.url;
  for (let i = 0; trabajo && r.status === 202 && i < 60; i++) {
    await sleep(3000);
    r = await llamar(trabajo);
  }
  if (r.status < 200 || r.status >= 300) {
    throw new Error(`El portal respondio ${r.status} a ${ruta}: ${JSON.stringify(r.datos).slice(0, 300)}`);
  }
  return r.datos;
}

/** Un pedido de reporte del portal (lo que se usa de el). */
type PedidoReporte = {
  id?: number;
  report_name?: string;
  status: string;
  created_at: string;
  filter_values?: Record<string, unknown>;
  xlsx_url?: string;
  error_description?: string;
};

async function listaDeReportes(): Promise<PedidoReporte[]> {
  const lista = await api('backoffice_api/v1/report_requests');
  if (!Array.isArray(lista)) throw new Error(`La lista de reportes vino en otro formato: ${JSON.stringify(lista).slice(0, 200)}`);
  return lista;
}

// ---------- reporte ----------

const ESTADOS: Record<string, string> = { completed: 'listo', pending: 'pendiente', in_progress: 'en curso', failed: 'con error' };

/** El pedido de reporte de ese dia: uno ya hecho hace poco o uno nuevo. Espera a que este listo. */
async function reporteListo(fecha: Date): Promise<PedidoReporte> {
  const texto = `${dos(fecha.getDate())}/${dos(fecha.getMonth() + 1)}/${fecha.getFullYear()}`;
  const filtros: Record<string, string> = { FECHA_INICIAL: texto, FECHA_FINAL: texto, CONTRATISTA };
  const esEste = (r: PedidoReporte) => {
    const f = Object.entries(r.filter_values ?? {}).filter(([, v]) => v != null && v !== '');
    return (
      r.report_name === REPORTE.nombre &&
      r.status !== 'failed' &&
      f.length === Object.keys(filtros).length &&
      f.every(([k, v]) => filtros[k] === v)
    );
  };
  const masNuevo = (lista: PedidoReporte[], desde: number) =>
    lista
      .filter((r) => esEste(r) && Date.parse(r.created_at) >= desde)
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at))[0];

  // Sirve uno ya pedido si es de despues de que termino ese dia o, si el dia es hoy, de hace poco.
  const finDelDia = new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate() + 1).getTime();
  const desde = Date.now() >= finDelDia ? finDelDia : Date.now() - RECIENTE;
  let pedido: PedidoReporte | null | undefined = masNuevo(await listaDeReportes(), desde);
  let pedidoDesde = desde;
  if (pedido) {
    log(`Ya hay un reporte del ${texto} pedido a las ${new Date(pedido.created_at).toLocaleTimeString('es-AR')} (${ESTADOS[pedido.status] ?? pedido.status}): se usa ese.`);
  } else {
    pedidoDesde = Date.now() - 120_000;
    const r = (await api('backoffice_api/v1/report_requests', {
      metodo: 'POST',
      cuerpo: { report_id: REPORTE.id, input_values: filtros },
    })) as PedidoReporte | null;
    pedido = r && typeof r === 'object' && r.id ? r : null;
    log(`Reporte del ${texto} pedido al portal. Se revisa cada 4 a 8 minutos si esta listo.`);
  }
  const id = pedido?.id;
  const inicio = Date.now();
  while (!(pedido?.status === 'completed' && pedido.xlsx_url)) {
    if (pedido?.status === 'failed') throw new Error(`El portal no pudo armar el reporte: ${pedido.error_description ?? 'sin detalle'}`);
    if (Date.now() - inicio > MAXIMO) throw new Error(`El reporte no estuvo listo en ${MAXIMO / 3600_000} horas.`);
    await sleep(espera());
    const lista = await listaDeReportes();
    pedido = (id && lista.find((r) => r.id === id)) || masNuevo(lista, pedidoDesde) || pedido;
    const min = Math.round((Date.now() - inicio) / 60_000);
    log(`  ${pedido ? ESTADOS[pedido.status] ?? pedido.status : 'todavia no aparece en la lista'} (${min} min)`);
  }
  return pedido;
}

/** Corre importar-reporte.ts con el archivo y pasa lo que dice al log. */
function importar(archivo: string): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const hijo = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', join(RAIZ, 'server', 'pipeline', 'importar-reporte.ts'), archivo], {
      cwd: RAIZ,
    });
    const pasar = (datos: Buffer | string) => {
      for (const linea of String(datos).split(/\r?\n/)) if (linea.trim()) log(`  ${linea}`);
    };
    hijo.stdout.on('data', pasar);
    hijo.stderr.on('data', pasar);
    hijo.on('error', reject);
    hijo.on('close', (codigo) => (codigo === 0 ? resolve() : reject(new Error(`La importacion termino con error (codigo ${codigo}).`))));
  });
}

async function main() {
  if (op.preparar !== undefined) {
    const origen = op.preparar;
    if (!origen || !existsSync(origen)) throw new Error('Uso: npm run reporte -- --preparar "<reporte crudo .xlsx>" ["<destino .xlsx>"]');
    const destino = posicionales[0] ?? join(dirname(origen), `${basename(origen, extname(origen))} (preparado).xlsx`);
    const resumen = await prepararReporte(origen, destino);
    log(`Preparado en ${destino}: ${resumen.map((r) => `${r.hoja} ${r.filas.toLocaleString('es-AR')} filas`).join(', ')}.`);
    return;
  }

  const fecha = fechaPedida();
  log(`---- Reporte de lecturas del ${fecha.toLocaleDateString('es-AR')} ----`);
  if (!token) throw sinToken('No hay PORTAL_TOKEN en .env');
  if ((await llamar('backoffice_api/v1/users')).status === 401) throw sinToken('El token de .env vencio');

  const pedido = await reporteListo(fecha);
  // El archivo esta en S3 con un enlace firmado: se baja sin el token.
  const res = await fetch(pedido.xlsx_url!);
  if (!res.ok) throw new Error(`No se pudo bajar el archivo del reporte (${res.status}).`);
  const crudo = Buffer.from(await res.arrayBuffer());
  log(`Bajado (${(crudo.length / 1048576).toFixed(1)} MB).`);

  const d = dos(fecha.getDate());
  const m = dos(fecha.getMonth() + 1);
  const carpeta = process.env['REPORTES_DIR'] || join(homedir(), 'Downloads');
  const nombre = `Reporte de lecturas por Zona-Contratista_${fecha.getFullYear()}${m}${d}-${d}.${m}`;
  let destino = join(carpeta, `${nombre}.xlsx`);
  let resumen;
  try {
    resumen = await prepararReporte(crudo, destino);
  } catch (err) {
    const codigo = (err as NodeJS.ErrnoException).code;
    if (codigo !== 'EBUSY' && codigo !== 'EPERM') throw err;
    // Abierto en Excel: se guarda al lado con la hora.
    const ahora = new Date();
    destino = join(carpeta, `${nombre} (${dos(ahora.getHours())}.${dos(ahora.getMinutes())}).xlsx`);
    log(`El archivo del dia esta abierto (en Excel?): se guarda como ${basename(destino)}.`);
    resumen = await prepararReporte(crudo, destino);
  }
  log(`Guardado en ${destino}: ${resumen.map((r) => `${r.hoja} ${r.filas.toLocaleString('es-AR')} filas`).join(', ')}.`);

  if (op['sin-importar']) return;
  log('Importando a medidores.db...');
  await importar(destino);
  log('Listo.');
}

try {
  await main();
} catch (err) {
  log(`ERROR: ${(err as Error).message}`);
  process.exitCode = 1;
}
