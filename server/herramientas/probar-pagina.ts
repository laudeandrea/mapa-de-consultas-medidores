#!/usr/bin/env node
// probar-pagina.ts
//
// Prueba la pagina de punta a punta, en la PC y como celular: levanta el
// servidor local con medidores.db en un puerto libre, la abre con el Edge
// instalado (sin ventana, con un perfil nuevo y vacio) y recorre lo principal:
// el Mapa y sus vistas (sin multas ni errores), los filtros (con la fecha), la
// Lista (filtrar una columna por sus valores y por fecha, la busqueda
// aproximada de direcciones), la ficha de un medidor (con el historial
// abierto: como se cerro cada visita), la ficha de una ruta, el panel lateral
// de cada pestana, el parte del dia y lo exportado (con quien lo bajo), Ordenativos (con las fotos de ejemplo de la minuta), Errores de bolson
// (un Word por lector desde un Excel
// inventado), Auditorias internas (un Word por auditoria desde otro Excel
// inventado), los ultimos consultados, Cerca
// mio y unas coordenadas pegadas en el buscador (tambien de un lector); el foco con el teclado, Filtros en un celular de 320 y 280 px. Al final, la pagina web (la de Firebase) armada en modo prueba con
// los paquetes de dist/paquetes, sin Firebase ni login: que arranque desde los
// paquetes, lo que es solo de la web (Privacidad y uso, en la PC y en el menu
// del celular), una de supervisor (?rol=supervisor: todo menos los
// informes; sin ?rol es la del admin), una cuenta de lector (?rol=lector): sus rutas, el Mapa (sin
// quien leyo, los ordenativos ni como se cerro cada visita) y el catalogo de Ordenativos, sin descargar nada y sin
// bajar las fichas ni nada de gestion. Dice que anduvo, que no, y los errores de la
// consola.
//
// No sale nada de la PC: todo pedido que no sea al servidor local se corta
// (tampoco se baja el fondo del mapa). Nunca toca el portal de la distribuidora.
//
// Uso:  npm run probar-pagina            (antes: npm run build; para la parte web,
//                                        una vez: npm run publicar -- --probar)
//       npm run probar-pagina -- --ver   (deja las capturas en dist/pruebas)
//       npm run probar-pagina -- --base dist/base-prueba/medidores.db
//                                        (con la base de datos inventados de
//                                        npm run base-prueba, en lugar de medidores.db)
//       npm run probar-pagina -- --exe dist/visualizador.exe
//                                        (contra el ejecutable de npm run exe, en
//                                        lugar del servidor con Node: la pagina
//                                        que lleva adentro)
//
// El navegador es el Edge instalado; si no hay Edge (en otra maquina), el
// Chromium de Playwright (PLAYWRIGHT_BROWSERS_PATH). Siempre sin ventana y con
// un perfil nuevo y vacio.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { runInThisContext } from 'node:vm';
import { gunzipSync } from 'node:zlib';
import type { AddressInfo } from 'node:net';
import type { Browser, BrowserContext, BrowserContextOptions, BrowserType, Download, Page } from 'playwright-core';
import type { AnalisisResponse } from '@visualizador/shared/contrato';
import { desempaquetar } from '@visualizador/shared/motor/paquete';
import { abrirZip, filasConTipos, hojasDelLibro } from '../pipeline/xlsx.ts';
import type { Celda } from '../pipeline/xlsx.ts';

const raiz = resolve('.');
const capturas = process.argv.includes('--ver') ? join(raiz, 'dist', 'pruebas') : null;
const iBase = process.argv.indexOf('--base');
/** La base a probar (sin --base, la que encuentra el servidor: medidores.db). */
const archivoBase = iBase >= 0 ? process.argv[iBase + 1] : null;
if (archivoBase && !existsSync(archivoBase)) {
  console.error(`No existe ${archivoBase}.`);
  process.exit(1);
}
/**
 * Con la base de prueba (npm run base-prueba) las pruebas de Ordenativos tambien miran sus datos inventados (los textos
 * del 23 y el 34, sus fotos); con la real (sin --base) miran lo mismo pero sin esos textos, con codigos que tienen
 * fotos en el catalogo real (el 40).
 */
const conBaseDePrueba = Boolean(archivoBase && /base-prueba/.test(archivoBase.replace(/\\/g, '/')));
/**
 * Donde esta parado el lector (Cerca mio) y el punto que se pega en el buscador: con medidores alrededor (de cerca, en
 * un celular entran unos 190 m) y fuera de la ruta 125230, que se abre antes. En la base de prueba (un lugar inventado,
 * base-prueba.ts), en el medio de la 125238.
 */
const AQUI = conBaseDePrueba ? { latitude: -34.6586, longitude: -66.6199 } : { latitude: -34.6497, longitude: -58.6199 };
const AQUI_TEXTO = `${AQUI.latitude}, ${AQUI.longitude}`;
/** Donde esta parado el lector en Mis rutas: a unas cuadras de la 123451. */
const AQUI_LECTOR = { latitude: -34.655, longitude: -58.6 };
/** Lo que ve un lector en Mis rutas en la pagina de prueba (paquetes/mis-rutas.json): un dia confirmado y el que sigue, probable. */
const RUTAS_DE_PRUEBA = {
  mail: '',
  legajo: '1',
  dias: [
    { dia: '2026-12-23', sale: true, confirmada: { por: 'Supervisor Inventado', cuando: '2026-12-22T21:32:00.000Z' }, actualizado: '2026-12-22T21:32:00.000Z', rutas: [{ ruta: 123459, ciclo: '16', tipo: 'lectura', zona: 'OMBU', t1: 410, t2: 3, marca: '', lat: -34.65, lng: -58.62 }] },
    {
      dia: '2026-12-24',
      sale: true,
      confirmada: null,
      actualizado: '2026-12-23T21:10:00.000Z',
      rutas: [
        { ruta: 123451, ciclo: '15', tipo: 'recupero', zona: 'OMBU', t1: 1, t2: 0, marca: 'ZP', desde: '2026-12-22', lat: -34.66, lng: -58.61, contorno: '[[-34.658,-58.613,-34.658,-58.607,-34.662,-58.607,-34.662,-58.613]]' },
        { ruta: 123452, ciclo: '17', tipo: 'lectura', zona: 'YATAI', t1: 1300, t2: 0, marca: 'INT', lat: -34.67, lng: -58.66 },
        { ruta: 123453, ciclo: '14', tipo: 'recupero', zona: 'OMBU', t1: 2, t2: 0, marca: '', desde: '2026-12-19', lat: -34.64, lng: -58.63 },
      ],
    },
  ],
};
const iExe = process.argv.indexOf('--exe');
/** El ejecutable a probar (sin --exe, el servidor con Node: server/dist/main.js). */
const ejecutable = iExe >= 0 ? resolve(process.argv[iExe + 1] ?? '') : null;
if (ejecutable && !existsSync(ejecutable)) {
  console.error(`No existe ${ejecutable}: npm run exe lo arma.`);
  process.exit(1);
}

if (!existsSync(join(raiz, 'server', 'dist', 'main.js')) || !existsSync(join(raiz, 'dist', 'public', 'index.html'))) {
  console.error('Falta armar: npm run build');
  process.exit(1);
}
let chromium: BrowserType;
try {
  ({ chromium } = await import('playwright-core'));
} catch {
  console.error('Falta playwright-core (dependencia de desarrollo): npm install');
  process.exit(1);
}

/** Un puerto libre en 127.0.0.1. */
const puertoLibre = () =>
  new Promise<number>((ok, mal) => {
    const s = createServer();
    s.once('error', mal);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address() as AddressInfo;
      s.close(() => ok(port));
    });
  });

const puerto = await puertoLibre();
const base = `http://127.0.0.1:${puerto}/`;
const opcionesServidor = [...(archivoBase ? [archivoBase] : []), '--port', String(puerto), '--no-open'];
const servidor = ejecutable
  ? spawn(ejecutable, opcionesServidor, { cwd: raiz, stdio: ['ignore', 'pipe', 'pipe'] })
  : spawn(process.execPath, ['server/dist/main.js', ...opcionesServidor], { cwd: raiz, stdio: ['ignore', 'pipe', 'pipe'] });
let salidaServidor = '';
servidor.stdout.on('data', (d) => (salidaServidor += d));
servidor.stderr.on('data', (d) => (salidaServidor += d));

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function servidorListo() {
  // Cargar la base tarda cerca de dos minutos: hasta cinco, antes de darlo por caido.
  for (let i = 0; i < 600; i++) {
    try {
      const r = await fetch(`${base}api/meta`);
      if (r.ok) return;
    } catch {
      /* todavia arrancando */
    }
    if (servidor.exitCode !== null) break;
    await esperar(500);
  }
  throw new Error(`El servidor no arrancó:\n${salidaServidor}`);
}

/**
 * El navegador, sin ventana y con un perfil nuevo: el Edge instalado o, si no
 * esta, el Chromium de Playwright de esta maquina.
 */
async function abrirNavegador() {
  // Sin lo que el navegador pide por su cuenta (actualizaciones, sugerencias, telemetria): la unica
  // conexion es la de la pagina, y la pagina solo habla con este servidor (ver contexto).
  const args = [
    '--disable-background-networking',
    '--disable-component-update',
    '--disable-sync',
    '--disable-domain-reliability',
    '--disable-client-side-phishing-detection',
    '--disable-field-trial-config',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-features=OptimizationGuideModelDownloading,OptimizationHintsFetching,OptimizationTargetPrediction,OptimizationHints,MediaRouter,Translate,AutofillServerCommunication,CertificateTransparencyComponentUpdater',
  ];
  try {
    return await chromium.launch({ channel: 'msedge', headless: true, args });
  } catch (err) {
    const chromiumLocal = join(process.env['PLAYWRIGHT_BROWSERS_PATH'] ?? '', 'chromium');
    if (!process.env['PLAYWRIGHT_BROWSERS_PATH'] || !existsSync(chromiumLocal)) throw err;
    return chromium.launch({ executablePath: chromiumLocal, headless: true, args });
  }
}

const resultados: { ok: boolean; nombre: string; detalle: unknown }[] = [];
const errores: string[] = [];
async function probar(nombre: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    const detalle = await fn();
    resultados.push({ ok: true, nombre, detalle: detalle ?? '' });
  } catch (err) {
    resultados.push({ ok: false, nombre, detalle: String((err as Error | null)?.message ?? err).split('\n')[0] });
  }
}
const afirmar = (cond: unknown, mensaje: string) => {
  if (!cond) throw new Error(mensaje);
};
/** "1.679 de 1.679 filas" -> 1679. */
const numero = (t: unknown) => Number((String(t).match(/[\d.]+/)?.[0] ?? '0').replace(/\./g, ''));
const plano = (t: unknown) => String(t ?? '').replace(/\s+/g, ' ').trim();
/** Minusculas y sin tildes, para comparar textos de la pagina. */
const sinTilde = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Lo que dice un PDF de los resumenes de informes (pdf.ts: el texto va en "(...) Tj", en WinAnsi con lo que no es ASCII en octal). */
function textoDePdf(b: Buffer): string {
  const s = b.toString('latin1');
  if (!s.startsWith('%PDF-')) return '';
  const textos = [...s.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((m) => Buffer.from(m[1]!.replace(/\\([0-7]{3}|.)/g, (_, c: string) => (c.length === 3 ? String.fromCharCode(parseInt(c, 8)) : c)), 'latin1').toString('latin1'));
  return plano(textos.join(' '));
}

/** Lo que se ve en las pruebas (PC, celular y la pagina web). */
function ayudantes(p: Page) {
  const texto = (sel: string) => p.locator(sel).first().innerText({ timeout: 5000 }).catch(() => '');
  return {
    texto,
    /** Los medidores de la Lista (el pie: "1.679 de 1.679 filas"). */
    filas: async () => numero(await texto('#counts')),
    /** Los totales de la franja de la pestana abierta. */
    resumen: async (panel: string) => plano(await p.locator(`${panel} .resumen:visible`).first().innerText({ timeout: 10000 }).catch(() => '')),
    /** Descarga lo que hace el boton y devuelve el archivo. */
    bajar: async (hacer: () => Promise<unknown>, timeout = 60000): Promise<Download> => {
      const [d] = await Promise.all([p.waitForEvent('download', { timeout }), hacer()]);
      return d;
    },
    foto: async (nombre: string) => {
      if (!capturas) return;
      mkdirSync(capturas, { recursive: true });
      await p.screenshot({ path: join(capturas, `${nombre}.png`) });
    },
  };
}

let navegador: Browser | undefined;
try {
  process.stdout.write(`Levantando ${ejecutable ? `el ejecutable (${ejecutable})` : 'el servidor'} en ${base} ... `);
  await servidorListo();
  console.log('listo.');
  const nav = await abrirNavegador();
  navegador = nav;

  /** Un contexto nuevo que solo habla con el servidor local. */
  async function contexto(opts: BrowserContextOptions): Promise<BrowserContext> {
    const ctx = await nav.newContext({ locale: 'es-AR', acceptDownloads: true, ...opts });
    await ctx.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.abort()));
    return ctx;
  }
  async function abrir(ctx: BrowserContext, nombre: string): Promise<Page> {
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errores.push(`${nombre}: ${e.message}`));
    p.on('console', (m) => {
      // Los pedidos cortados a proposito (el fondo del mapa) no son errores de la pagina.
      if (m.type() === 'error' && !/ERR_FAILED|net::/.test(m.text())) errores.push(`${nombre}: ${m.text()}`);
    });
    await p.goto(base, { waitUntil: 'load' });
    // La barra de arriba (no el grupo de vistas: con solo Todo, desde el 2026-11-24, no aparece).
    await p.waitForSelector('#vista-bar', { timeout: 120000 });
    await p.waitForTimeout(1500);
    return p;
  }

  // ---------------- PC ----------------
  const pc = await abrir(await contexto({ viewport: { width: 1440, height: 850 } }), 'PC');
  const { texto, filas, bajar, foto } = ayudantes(pc);
  /** Las pestanas a la vista (en el riel de la izquierda). */
  const pestanas = () => pc.$$eval('nav[aria-label="Pestañas"] [data-tab]', (bs) => bs.filter((b) => (b as HTMLElement).offsetParent).map((b) => b.getAttribute('aria-label') ?? ''));
  const hay = async (tab: string) => (await pc.locator(`nav[aria-label="Pestañas"] [data-tab="${tab}"]`).count()) > 0;
  const ir = async (tab: string) => {
    await pc.click(`nav[aria-label="Pestañas"] [data-tab="${tab}"]`);
    await pc.waitForTimeout(1200);
  };
  const cerrarFicha = async () => {
    await pc.locator('#detail button[aria-label="Cerrar la ficha"]').click();
    await pc.waitForTimeout(300);
  };
  /** Quita la busqueda y los filtros ("Quitar todos", en la franja de los filtros puestos; si no hay ninguno, no esta). */
  const limpiar = async () => {
    const quitar = pc.locator('#btn-quitar-filtros');
    if (await quitar.isVisible().catch(() => false)) await quitar.click();
    await pc.waitForTimeout(900);
  };

  await probar('Pestañas', async () => {
    const t = await pestanas();
    afirmar(t[0] === 'Mapa' && t.includes('Ordenativos'), `hay: ${t.join(', ')}`);
    // El orden que pidio el usuario (2026-10-06): Mapa, Ordenativos y, al final, los informes.
    afirmar(t.indexOf('Mapa') < t.indexOf('Ordenativos'), `orden: ${t.join(', ')}`);
    // Al final, los informes: primero los de bolson y despues los de auditoria interna.
    afirmar(t.slice(-2).join('|') === 'Errores de bolsón|Auditorías internas', `los informes no están al final: ${t.join(', ')}`);
    // Las pestanas que no se usaban se borraron (Cierres con I el 2026-12-20, las demas el 2026-12-21).
    afirmar(!t.some((x) => ['Lectores', 'Jornadas', 'Rendimiento', 'Errores', 'Multas', 'Cierres con I'].includes(x)), `siguen a la vista: ${t.join(', ')}`);
    return t.join(' | ');
  });
  await probar('Fecha de los datos', async () => {
    // Una sola vez, en la franja de abajo de la barra (el usuario, 2026-10-07).
    const info = plano(await texto('#datos-al'));
    const veces = await pc.locator('#datos-al').count();
    afirmar(/datos al/i.test(info) && veces === 1, `dice: ${info} (${veces} veces)`);
    return info;
  });
  await probar('Barra: el logo de la empresa y el título, sin el archivo', async () => {
    // El usuario, 2026-10-07: "Mapa de consultas", el logo de la empresa y nada del archivo ni de cuantas filas tiene.
    const titulo = plano(await texto('#titulo-pagina'));
    // El logo, dibujado (SVG).
    const caja = await pc.locator('header svg[aria-label="Logo"]').boundingBox();
    const logo = !!caja && caja.width > 10 && caja.width <= 80;
    const barra = plano(await pc.locator('header').first().innerText());
    const pestana = await pc.title();
    afirmar(titulo === 'Mapa de consultas' && logo && pestana === titulo, `título "${titulo}", logo ${caja ? `${Math.round(caja.width)} px de ancho` : 'no está'}, pestaña del navegador "${pestana}"`);
    afirmar(!/medidores\.db|filas|MEDIDORES/.test(barra), `la barra dice: ${barra}`);
    return `${titulo}, con el logo (${Math.round(caja!.width)} px de ancho)`;
  });
  await probar('Barra: sin botones repetidos, Descargar en un menú', async () => {
    // El usuario, 2026-10-07: Limpiar filtros estaba dos veces (va en la franja de filtros), y CSV, Excel y PDF son un solo Descargar.
    const limpiar = await pc.locator('#btn-limpiar').count();
    const sueltos = await pc.locator('header #btn-csv, header #btn-excel, header #btn-pdf').count();
    await pc.click('#btn-descargar');
    const formatos = (await pc.locator('[role="menu"] [role="menuitem"]').allInnerTexts()).map(plano);
    await pc.keyboard.press('Escape');
    await pc.waitForTimeout(300);
    afirmar(!limpiar && !sueltos && formatos.join('|') === 'Excel (.xlsx)|PDF|CSV', `limpiar ${limpiar}; sueltos ${sueltos}; el menú: ${formatos.join(', ')}`);
    return `Descargar: ${formatos.join(', ')}`;
  });
  await probar('Privacidad y uso: solo en la página web', async () => {
    // Describe lo que guarda y anota la pagina web (la sesion, el registro de accesos): en la PC no va.
    afirmar(!(await pc.locator('#btn-privacidad').isVisible().catch(() => false)), 'el botón se ve en la PC');
    return 'oculto en la PC; en la web se abre desde el acceso y desde el escudo de arriba';
  });
  await pc.click('#vista-bar button:has-text("Lista")');
  await pc.waitForTimeout(1200);
  const grupoVistas = '#vista-bar [role="group"][aria-label="Qué medidores"]';
  const vistas = (await pc.locator(`${grupoVistas} button`).allInnerTexts()).map(plano);
  await probar('Mapa: sin multas ni errores', async () => {
    // Las multas y los errores los ven solo los supervisores, en sus pestanas (el usuario, 2026-09-29).
    afirmar(!vistas.some((v) => /multa|error/i.test(v)), `vistas: ${vistas.join(', ')}`);
    return vistas.join(' · ');
  });
  for (const v of vistas) {
    await probar(`Vista ${v}`, async () => {
      await pc.locator(`${grupoVistas} button`, { hasText: v }).first().click();
      await pc.waitForTimeout(1500);
      const n = await filas();
      afirmar(v === 'Sin leer' || n > 0, 'la lista quedó vacía');
      return `${n.toLocaleString('es-AR')} medidores`;
    });
  }
  // Con una sola vista (Todo; Reincidentes escondida desde el 2026-11-24) la barra de vistas no aparece.
  if (vistas.length) await pc.locator(`${grupoVistas} button`, { hasText: 'Todo' }).first().click();
  await probar('Filtro por fecha de lectura', async () => {
    await pc.click('#vista-bar button:has-text("Filtros")');
    const hoja = pc.locator('[role="dialog"]:visible');
    await hoja.locator('select[aria-label="Período"]').selectOption({ label: 'Últimos 7 días' });
    await pc.waitForTimeout(1500);
    const chip = plano(await texto('#active-filters'));
    const n = await filas();
    await foto('pc-filtros');
    await hoja.getByRole('button', { name: 'Listo' }).click();
    afirmar(/Fecha de lectura/.test(chip), `los filtros dicen: ${chip}`);
    return `${n.toLocaleString('es-AR')} leídos en los últimos 7 días`;
  });
  await limpiar();
  await probar('Lista: el pie y las columnas, sin datos del sistema', async () => {
    // El usuario, 2026-10-07: cuantos medidores y nada mas (ni milisegundos, ni que filas se ven, ni "Ir a la fila"), y sin la columna "#".
    const pie = plano(await pc.locator('#counts').locator('xpath=..').innerText());
    const titulos = (await pc.locator('#table-scroll [role="columnheader"]').allInnerTexts()).map(plano);
    afirmar(/^[\d.]+ (de [\d.]+ )?medidores/.test(pie) && !/\bms\b|Ir a la fila|viendo/.test(pie), `el pie dice: ${pie}`);
    afirmar(titulos[0] !== '#', `la primera columna es "${titulos[0]}"`);
    return pie;
  });
  await probar('Lista: filtrar una columna por sus valores', async () => {
    const antes = await filas();
    // Clic en el titulo: la lista de sus valores.
    await pc.locator('#table-scroll [role="columnheader"]', { hasText: 'Localidad' }).first().click();
    const valores = pc.locator('[role="group"][aria-label="Valores de Localidad"] label');
    await valores.first().waitFor({ timeout: 20000 });
    // El primero con datos (el de arriba puede ser "(vacío)").
    const casilla = valores.filter({ hasNotText: '(vacío)' }).first();
    const valor = plano(await casilla.innerText()).replace(/\s*[\d.]+$/, '');
    await casilla.locator('input').check();
    await pc.waitForTimeout(1500);
    const despues = await filas();
    const chip = plano(await texto('#active-filters'));
    await foto('pc-filtro-columna');
    await pc.keyboard.press('Escape');
    await limpiar();
    afirmar(despues > 0 && despues < antes, `de ${antes} quedaron ${despues}`);
    afirmar(chip.includes('Localidad'), `los filtros dicen: ${chip}`);
    return `${valor}: ${despues.toLocaleString('es-AR')} de ${antes.toLocaleString('es-AR')}`;
  });
  await probar('Lista: fecha de lectura desde / hasta', async () => {
    // Tres dias de hace dos semanas, contados desde "Datos al" (no fechas fijas: la del celular pide los ultimos 7 dias, y
    // con fechas fijas las dos no andaban con la misma base).
    const meta = (await fetch(`${base}api/meta`).then((r) => r.json())) as { datosAl?: string | null };
    const fin = (meta.datosAl ?? '').slice(0, 10) || new Date().toISOString().slice(0, 10);
    const antesDe = (n: number): string => new Date(Date.parse(`${fin}T12:00:00Z`) - n * 86400000).toISOString().slice(0, 10);
    const [desde, hasta] = [antesDe(14), antesDe(12)];
    const enTexto = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
    const antes = await filas();
    await pc.locator('#table-scroll [role="columnheader"]', { hasText: 'Fecha de lectura' }).first().click();
    const pop = pc.locator('.filtro-col').first();
    // Con "Todo", desde / hasta no se ven (el usuario, 2026-10-07): se piden con "Otras fechas".
    await pop.locator('select[aria-label="Período"]').waitFor({ timeout: 20000 });
    const ocultos = !(await pop.locator('input[aria-label="Desde"]').isVisible());
    await pop.locator('select[aria-label="Período"]').selectOption({ label: 'Otras fechas' });
    await pc.keyboard.press('Escape').catch(() => {});
    await pop.locator('input[aria-label="Desde"]').waitFor({ timeout: 20000 });
    await pop.locator('input[aria-label="Desde"]').fill(desde);
    await pc.waitForTimeout(800);
    await pop.locator('input[aria-label="Hasta"]').fill(hasta);
    await pc.waitForTimeout(1500);
    const n = await filas();
    const chip = plano(await texto('#active-filters'));
    const orden = plano(await pop.innerText());
    await foto('pc-fecha-desde-hasta');
    await pc.keyboard.press('Escape');
    await limpiar();
    afirmar(n > 0 && n < antes, `de ${antes} quedaron ${n}`);
    afirmar(/Fecha de lectura/.test(chip) && chip.includes(enTexto(desde)) && chip.includes(enTexto(hasta)), `los filtros dicen: ${chip}`);
    afirmar(/Más nuevo primero/.test(orden), `el orden no ofrece "Más nuevo primero": ${orden.slice(0, 80)}`);
    afirmar(ocultos, 'con "Todo" se ven las casillas de desde / hasta');
    return `del ${enTexto(desde).slice(0, 5)} al ${enTexto(hasta).slice(0, 5)}: ${n.toLocaleString('es-AR')} de ${antes.toLocaleString('es-AR')}`;
  });
  await probar('Buscadores: Ctrl+A selecciona todo lo escrito', async () => {
    // El usuario, 2026-10-16: "para poder copiar y pegar tranquilamente".
    await pc.click('#global-search');
    await pc.keyboard.type('san martin', { delay: 20 });
    await pc.keyboard.press('Control+a');
    const r = await pc.evaluate(() => {
      const el = document.querySelector<HTMLInputElement>('#global-search')!;
      return { desde: el.selectionStart, hasta: el.selectionEnd, largo: el.value.length, enfocado: document.activeElement === el };
    });
    await pc.keyboard.press('Delete');
    await pc.keyboard.press('Escape');
    await pc.locator('#global-search').blur();
    await limpiar();
    afirmar(r.enfocado && r.desde === 0 && r.hasta === r.largo && r.largo === 10, `Ctrl+A en la búsqueda: ${JSON.stringify(r)}`);
    return 'selecciona "san martin" entero, en el campo (no la página)';
  });
  await probar('Búsqueda aproximada por dirección', async () => {
    await pc.fill('#global-search', '');
    await pc.locator('#global-search').pressSequentially('arieta 3291', { delay: 20 });
    const todas = pc.locator('#sugerencias [role="option"]', { hasText: 'Todas las cercanas' });
    await todas.waitFor({ timeout: 20000 });
    // Desde el 2026-11-11 el tipo va en un titulo por grupo (y en data-grupo), no en cada renglon.
    const cercanas = (
      await pc.locator('#sugerencias [role="option"]').evaluateAll((els) =>
        els.filter((e) => /^(Cerca|Dirección)$/i.test(e.getAttribute('data-grupo') ?? '')).map((e) => (e as HTMLElement).innerText),
      )
    )
      .map(plano)
      .filter((x) => !/Todas las cercanas/.test(x));
    const titulos = await pc.locator('#sugerencias [role="presentation"]').allInnerTexts();
    afirmar(titulos.length > 0 && titulos.length < cercanas.length + 1, `las sugerencias van agrupadas bajo un título por tipo: ${titulos.join(', ')}`);
    await foto('pc-direcciones-cercanas');
    await todas.click();
    await pc.waitForTimeout(1500);
    const n = await filas();
    const chip = plano(await texto('#active-filters'));
    await limpiar();
    afirmar(cercanas.length > 1 && n > 0 && /Dirección/.test(chip), `sugirió: ${cercanas.join(', ')}; ${n} filas; filtros: ${chip}`);
    return `${cercanas.length} direcciones cerca (${cercanas[0]?.split(' a ')[0] ?? ''}...) -> ${n} medidores`;
  });
  const primeraFila = () => pc.locator('#table-scroll [role="row"][aria-rowindex], #table-scroll [role="row"]:has([role="cell"])').first();
  const secciones = () => pc.locator('#detail').evaluate((d) => [...d.querySelectorAll('*')].filter((x) => getComputedStyle(x).textTransform === 'uppercase' && x.children.length === 0 && x.textContent.trim()).map((x) => x.textContent.trim()));
  await probar('Ficha de un medidor', async () => {
    await primeraFila().click();
    await pc.locator('#detail').getByText('Datos principales').waitFor({ timeout: 20000 });
    const s = await secciones();
    // Todo lo que se despliega, cerrado de entrada (el usuario, 2026-11-16: "asi el usuario ELIGE que quiere ver").
    const abiertas = (await pc.locator('#detail button[aria-expanded="true"]').allInnerTexts()).map(plano);
    await pc.locator('#detail button[aria-expanded="false"]', { hasText: /Datos principales/i }).click();
    await pc.waitForTimeout(300);
    // La direccion y la localidad estan arriba, al lado del numero: no se repiten en Datos principales (el usuario, 2026-10-07).
    const ficha = await pc.locator('#detail').innerText();
    // Desde el 2026-11-11 la direccion va en su propia linea, bien legible (#ficha-direccion).
    const direccion = plano(await pc.locator('#detail #ficha-direccion').innerText().catch(() => ''));
    await cerrarFicha();
    afirmar(s.includes('Datos principales'), `secciones: ${s.join(', ')}`);
    afirmar(!abiertas.length, `abiertas de entrada: ${abiertas.join(', ')}`);
    afirmar(/\bRuta\b/.test(ficha) && /^Partido\b/m.test(ficha), 'Datos principales no se abrió');
    afirmar(!/^Dirección\b/m.test(ficha) && !/^Localidad\b/m.test(ficha), 'la dirección o la localidad se repiten en Datos principales');
    afirmar(/\d/.test(direccion), `la dirección arriba: "${direccion}"`);
    return `${s.join(' · ')}; arriba: ${direccion}`;
  });
  // Sin la vista Reincidentes arriba, para nadie (el usuario, 2026-11-24); el lector se revisa en su prueba.
  await probar('Mapa: sin la vista Reincidentes en la barra de arriba', async () => {
    const reinc = await pc.locator('#vista-bar button', { hasText: /^Reincidentes$/ }).count();
    const vistas = (await pc.locator('#vista-bar [aria-label="Qué medidores"] button').allInnerTexts()).map(plano);
    afirmar(reinc === 0, `la barra tiene Reincidentes: ${vistas.join(', ')}`);
    return vistas.length ? vistas.join(', ') : 'sin barra de vistas (queda solo Todo)';
  });
  // Latitud y longitud juntas, "lat, lng", para pegar en Google Maps, al final de Datos principales; y las secciones en
  // el orden del usuario (2026-11-24): Datos principales, Ordenativos, Historial, Todos los demas datos, Corregir ruta.
  await probar('Ficha: las coordenadas juntas en Datos principales y las secciones en orden', async () => {
    await primeraFila().click();
    // Puede venir abierta: la ficha recuerda lo que se dejo abierto (2026-11-25) y una prueba anterior la abrio.
    const principales = pc.locator('#detail button[aria-expanded]', { hasText: /Datos principales/i });
    await principales.waitFor({ timeout: 20000 });
    await pc.waitForTimeout(1000);
    const titulos = (await pc.locator('#detail button[aria-expanded]').allInnerTexts()).map(plano);
    if ((await principales.getAttribute('aria-expanded')) !== 'true') await principales.click();
    await pc.waitForTimeout(300);
    const ficha = await pc.locator('#detail').innerText();
    // "link de Maps" copia el link de Google Maps del punto (el usuario, 2026-11-27).
    let link = '';
    if (/link de Maps/.test(ficha)) {
      await pc.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(base).origin });
      await pc.locator('#detail').getByRole('button', { name: /link de Maps/ }).first().click();
      link = await pc.evaluate(() => navigator.clipboard.readText()).catch(() => '');
    }
    await cerrarFicha();
    const linea = ficha.split('\n').map(plano);
    const i = linea.findIndex((l) => /^Coordenadas\b/.test(l));
    // El valor va en la misma linea o en la siguiente, segun como innerText parta la grilla.
    const valor = i < 0 ? '' : linea[i]!.replace(/^Coordenadas\s*/, '') || linea[i + 1] || '';
    afirmar(i >= 0, 'no hay una fila Coordenadas en Datos principales');
    afirmar(!linea.some((l) => /^(Latitud|Longitud)\b/.test(l)), 'la latitud o la longitud siguen en filas sueltas');
    afirmar(/^-?\d+(\.\d+)?, -?\d+(\.\d+)?$/.test(valor) || valor === '(vacío)', `coordenadas: "${valor}"`);
    afirmar(valor === '(vacío)' || link === `https://www.google.com/maps/search/?api=1&query=${valor.replace(/\s+/g, '')}`, `link de Maps copiado: "${link}"`);
    const orden = [/^Datos principales/i, /^Ordenativos/i, /^Historial/i, /^Todos los demás datos/i, /^Corregir ruta/i];
    const posiciones = orden.map((r) => titulos.findIndex((t) => r.test(t))).filter((p) => p >= 0);
    afirmar(posiciones.length >= 3 && posiciones.every((p, k) => k === 0 || p > posiciones[k - 1]!), `secciones fuera de orden: ${titulos.join(' | ')}`);
    return `${valor}; ${titulos.join(' · ')}`;
  });
  await probar('Ficha: el historial cerrado, se abre tocándolo; sin multas ni errores', async () => {
    await primeraFila().click();
    // Puede venir abierto: la ficha recuerda lo que se dejo abierto (2026-11-25). Que todo venga cerrado de entrada lo
    // mira 'Ficha de un medidor'; aca, que cerrado no muestre las visitas y que tocandolo se abra. (Con la base real
    // venia abierto y la prueba esperaba 20 s a que estuviera cerrado.)
    const hist = pc.locator('#detail button[aria-expanded]', { hasText: /^Historial/i });
    await hist.waitFor({ timeout: 20000 });
    const veniaAbierto = (await hist.getAttribute('aria-expanded')) === 'true';
    if (veniaAbierto) {
      await hist.click();
      await pc.waitForTimeout(300);
    }
    const antes = await pc.locator('#detail .ficha-visita:visible').count();
    await hist.click();
    await pc.locator('#detail .ficha-visita').first().waitFor({ timeout: 20000 });
    await pc.waitForTimeout(500);
    const n = await pc.locator('#detail .ficha-visita:visible').count();
    const s = await secciones();
    const conErrores = await pc.locator('#detail .error-tarjeta').count();
    await foto('pc-historial');
    await cerrarFicha();
    afirmar(!conErrores && !s.some((x) => /^Multas/i.test(x)), `en el Mapa se ve: ${s.join(', ')}`);
    afirmar(antes === 0 && n > 0, `visitas a la vista: ${antes} cerrado, ${n} abierto`);
    return `historial cerrado${veniaAbierto ? ' (venía abierto de antes)' : ''}; tocándolo, ${n} visitas`;
  });
  // Los dibujos explicativos del manual, solo en la pestana Ordenativos (el usuario, 2026-12-08: "solo tiene que estar
  // en el apartado ordenativos, no en el mapa de consultas"; de 2026-12-03 a 2026-12-08 estuvieron en cada ficha).
  await probar('Ficha: sin los dibujos explicativos del manual', async () => {
    await primeraFila().click();
    await pc.locator('#detail').getByText('Datos principales').waitFor({ timeout: 20000 });
    const titulos = (await pc.locator('#detail button[aria-expanded]').allInnerTexts()).map(plano);
    const dibujos = await pc.locator('#detail .dibujo-explicativo').count();
    await cerrarFicha();
    afirmar(!titulos.some((t) => /Dibujos explicativos/i.test(t)) && !dibujos, `en la ficha: ${titulos.join(' | ')}`);
    return `${titulos.length} apartados, ninguno de dibujos`;
  });
  await probar('Ficha: el medidor anterior y el siguiente de la ruta', async () => {
    // El usuario, 2026-11-16: "medidor siguiente y medidor anterior... imita las solicitudes por ruta y secuencia".
    await primeraFila().click();
    const barra = pc.locator('#ficha-vecinos');
    await barra.getByText(/ de \d+ en la ruta/).waitFor({ timeout: 20000 });
    const titulo = async (): Promise<string> => plano((await pc.locator('#detail strong').first().innerText()) ?? '');
    const enBarra = async (): Promise<string> => plano(await barra.innerText());
    const uno = await titulo();
    const barraUno = await enBarra();
    const secDe = (t: string): number => Number(t.match(/Ruta \d+ · Sec\. (\d+)/)?.[1] ?? NaN);
    const lugarDe = (t: string): number => Number(t.match(/(\d+) de \d+ en la ruta/)?.[1] ?? NaN);
    const boton = (await pc.locator('#ficha-siguiente').isEnabled()) ? '#ficha-siguiente' : '#ficha-anterior';
    const vuelta = boton === '#ficha-siguiente' ? '#ficha-anterior' : '#ficha-siguiente';
    await pc.click(boton);
    await pc.waitForFunction((t) => document.querySelector('#detail strong')?.textContent?.trim() !== t, uno, { timeout: 10000 });
    await barra.getByText(/ de \d+ en la ruta/).waitFor({ timeout: 10000 });
    const dos = await titulo();
    const barraDos = await enBarra();
    await foto('pc-ficha-vecinos');
    await pc.click(vuelta);
    await pc.waitForFunction((t) => document.querySelector('#detail strong')?.textContent?.trim() === t, uno, { timeout: 10000 });
    const tres = await titulo();
    await cerrarFicha();
    const paso = lugarDe(barraDos) - lugarDe(barraUno);
    afirmar(/Ruta \d+/.test(barraUno) && dos !== uno && tres === uno, `${uno} -> ${dos} -> ${tres}; ${barraUno} | ${barraDos}`);
    afirmar(Math.abs(paso) === 1 && (Number.isNaN(secDe(barraUno)) || Number.isNaN(secDe(barraDos)) || Math.sign(secDe(barraDos) - secDe(barraUno)) !== -Math.sign(paso)), `de "${barraUno}" a "${barraDos}"`);
    return `${uno} (${barraUno}) -> ${dos} (${barraDos}) y de vuelta`;
  });
  await probar('Ficha: una visita cerrada con I en el historial', async () => {
    // Un medidor con visitas sin lectura (Reincidentes: casi siempre cerradas con I), abierto con su link.
    const res = await fetch(`${base}api/analisis`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ tabla: 'medidores_problema', filters: [], search: '', sort: [{ col: 'ultima_visita', dir: 'desc' }], offset: 0, limit: 40 }),
    }).then((r) => r.json() as Promise<AnalisisResponse>);
    if (!res.available) return 'salteada: la base no tiene visitas sin lectura';
    const iPlaca = res.columnas.findIndex((c) => c.name === 'placa');
    for (const placa of [...new Set(res.filas.map((f) => f[iPlaca]))].slice(0, 8)) {
      await pc.evaluate((h) => (location.hash = h), `#medidor=${placa}`);
      // El historial arranca cerrado (2026-11-16): se abre.
      const hist = pc.locator('#detail button[aria-expanded="false"]', { hasText: /Historial/i });
      const conHist = await hist.waitFor({ timeout: 8000 }).then(() => true, () => false);
      if (conHist) await hist.click();
      const abierto = await pc
        .locator('#detail .ficha-visita')
        .first()
        .waitFor({ timeout: 8000 })
        .then(() => true, () => false);
      if (!abierto) continue;
      if (!(await pc.locator('#detail').innerText()).includes(placa!.split('-')[0]!)) continue;
      const conI = await pc.locator('#detail .ficha-visita', { hasText: 'Cerrado con I' }).count();
      await foto('pc-historial-con-i');
      await cerrarFicha();
      afirmar(conI > 0, `${placa}: el historial no dice "Cerrado con I"`);
      return `${placa}: ${conI} ${conI === 1 ? 'visita cerrada' : 'visitas cerradas'} con I`;
    }
    return 'salteada: ningún medidor cerrado con I está en las rutas de ahora';
  });
  await probar('Panel lateral: se va al cambiar de pestaña y vuelve', async () => {
    await primeraFila().click();
    await pc.locator('#detail').waitFor({ timeout: 20000 });
    const otra = 'consulta';
    await ir(otra);
    const enOtra = !(await pc.locator('#detail').isVisible());
    await ir('mapa');
    const alVolver = await pc.locator('#detail').isVisible();
    await cerrarFicha();
    await ir(otra);
    await ir('mapa');
    const cerrado = !(await pc.locator('#detail').isVisible());
    afirmar(enOtra && alVolver && cerrado, `oculto en ${otra}: ${enOtra}; de vuelta en el Mapa: ${alVolver}; cerrado queda cerrado: ${cerrado}`);
    return `oculto en ${otra}, de vuelta en el Mapa; cerrado no vuelve`;
  });
  await probar('Ficha de una ruta (desde la ficha del medidor)', async () => {
    await primeraFila().click();
    // Desde la barra de la ruta y la secuencia (2026-11-16; "ver ruta" quedo adentro de Datos principales, cerrado).
    await pc.locator('#ficha-ver-ruta').click();
    const medidores = pc.locator('#detail button[aria-expanded]', { hasText: /^Medidores/i });
    await pc.locator('#detail .route-rows .ruta-medidor, #detail button[aria-expanded]').first().waitFor({ timeout: 30000 });
    await pc.waitForTimeout(1500);
    const t = (await pc.locator('#detail').innerText()).split('\n').map(plano).filter(Boolean);
    const titulo = `${t[0]} ${t[1]}`;
    const lector = t.find((x) => /asignada/i.test(x)) ?? '';
    const s = (await pc.locator('#detail button[aria-expanded]').allInnerTexts()).map(plano);
    const cerradas = (await pc.locator('#detail button[aria-expanded="true"]').count()) === 0;
    // Es parte del Mapa: sin tasas de errores ni multas (el usuario, 2026-09-29).
    const todo = await pc.locator('#detail').innerText();
    const gestion = /Multa|Con errores|errores cada/.test(todo);
    await foto('pc-ficha-ruta');
    // Vista de consulta (el padron): sin lector del dia ni avance; la lista de medidores directo (sin desplegable),
    // en el orden de lectura, con las entre calles; la ultima lectura, en "Más datos" (el usuario, 2026-10-10:
    // "mas simple y didactico"). Sin "Ver en la lista" ("siento que es inutil") y con un buscador.
    if (!lector) {
      const filas = pc.locator('#detail .route-rows .ruta-medidor');
      const total = await filas.count();
      const primero = plano(await filas.first().locator('b').first().innerText());
      // Una calle de la ruta para buscar, la primera que no tienen todos sus medidores (antes era siempre "san martin",
      // que no esta en todas las rutas: con la base real, la de la primera fila no la tiene y la prueba fallaba).
      const lugares = (await filas.locator('.ruta-lugar:not(.is-vacio)').allInnerTexts()).map((l) => sinTilde(plano(l)));
      const callesDeLaRuta = [...new Set(lugares.map((l) => (l.split(' · ')[0] ?? '').replace(/\s+\d+\s*$/, '').trim()).filter((c) => /[a-z]{3}/.test(c)))];
      const parcial = callesDeLaRuta.find((c) => lugares.filter((l) => l.includes(c)).length < total);
      const calle = parcial ?? callesDeLaRuta[0] ?? '';
      // El buscador: por numero (queda ese) y por calle (quedan los de esa calle).
      await pc.fill('#ruta-buscar', primero);
      await pc.waitForTimeout(400);
      const porNumero = await filas.count();
      const encontrados = plano(await texto('#ruta-encontrados'));
      await pc.fill('#ruta-buscar', calle);
      await pc.waitForTimeout(400);
      const porCalle = await filas.count();
      const calles = !!calle && (await filas.locator('.marcar-medidor').allInnerTexts()).every((x) => calle.split(' ').every((p) => sinTilde(x).includes(p)));
      // Por secuencia (el usuario, 2026-11-16): "sec N" deja solo el de esa secuencia.
      await pc.fill('#ruta-buscar', '');
      await pc.waitForTimeout(300);
      const secTercero = plano(await filas.nth(Math.min(2, total - 1)).locator('.ruta-sec').innerText());
      await pc.fill('#ruta-buscar', `sec ${secTercero}`);
      await pc.waitForTimeout(400);
      const porSecuencia = await filas.count();
      const secHallada = plano(await filas.first().locator('.ruta-sec').innerText().catch(() => ''));
      await pc.fill('#ruta-buscar', 'zzzz');
      await pc.waitForTimeout(400);
      const ninguno = plano(await pc.locator('#detail .route-rows').innerText());
      await foto('pc-ficha-ruta-buscador');
      await pc.fill('#ruta-buscar', '');
      await pc.waitForTimeout(300);
      // "Cómo llegar" arriba de "Más datos", directo a Google Maps (el usuario, 2026-11-16), en los que tienen ubicacion.
      const llegar = await pc.locator('#detail .route-rows .ruta-mas a.como-llegar').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href));
      // Cada uno con su icono al lado del texto (2026-11-27).
      const sinIcono = await pc.locator('#detail .route-rows .ruta-mas').locator('.como-llegar:not(:has(svg)), .mas-datos:not(:has(svg))').count();
      afirmar(!sinIcono, `${sinIcono} "Cómo llegar" o "Más datos" sin icono`);
      await cerrarFicha();
      afirmar(/^Ruta \d+/i.test(titulo), `titulo: ${titulo}`);
      afirmar(!!secTercero && porSecuencia >= 1 && secHallada === secTercero, `buscando "sec ${secTercero}": ${porSecuencia}, la primera con ${secHallada}`);
      afirmar(llegar.length > 0 && llegar.every((h) => /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=-?\d/.test(h)), `Cómo llegar: ${llegar.length} (${llegar[0] ?? ''})`);
      afirmar(s.length === 1 && /Mostrar más/i.test(s[0] ?? '') && cerradas && total > 0, `desplegables: ${s.join(', ')}; ${total} medidores a la vista`);
      afirmar(/ e\/ /.test(todo) && !/Última lectura \d/.test(todo), 'los medidores no dicen las entre calles o siguen con la última lectura');
      afirmar(!/Ver en la lista/.test(todo), 'sigue "Ver en la lista"');
      afirmar(!/Número de medidor:|Secuencia:/.test(todo), 'la lista de la ruta sigue con los rótulos de antes');
      afirmar(/\bCiclos?\b/.test(todo), 'el ciclo de la ruta no dice que es el ciclo');
      afirmar(!/% leído|Sin leer/.test(todo), 'la ficha de consulta muestra el avance del día');
      afirmar(!gestion, 'la ficha de la ruta muestra multas o errores');
      afirmar(porNumero === 1 && /^1 medidor encontrado$/.test(encontrados), `buscando ${primero}: ${porNumero} (${encontrados})`);
      afirmar(porCalle > 0 && (porCalle < total || !parcial) && calles, `buscando "${calle}": ${porCalle} de ${total}, todos de esa calle: ${calles}`);
      afirmar(/Ningún medidor coincide/.test(ninguno), `sin resultados dice: ${ninguno}`);
      return `${titulo}: consulta, sin desplegable ni "Ver en la lista" · buscador: ${primero} → ${porNumero}, "${calle}" → ${porCalle} de ${total}, "sec ${secTercero}" → ${porSecuencia} · ${llegar.length} con Cómo llegar`;
    }
    await medidores.click();
    await pc.waitForTimeout(1000);
    const n = await pc.locator('#detail [role="listitem"], #detail .ruta-medidor').count();
    await foto('pc-ficha-ruta-medidores');
    await cerrarFicha();
    afirmar(/^Ruta \d+/i.test(titulo) && /asignada/i.test(lector), `${titulo}: ${lector}`);
    afirmar(/^Medidores/i.test(s[0] ?? '') && /Mostrar más/i.test(s.at(-1) ?? '') && cerradas, `${s.join(', ')}; cerradas: ${cerradas}`);
    afirmar(!gestion, 'la ficha de la ruta muestra multas o errores');
    return `${titulo}: ${lector} · ${s.join(', ')}${n ? ` · ${n} medidores` : ''}`;
  });
  await probar('Parte del día (PDF, con quién lo generó)', async () => {
    // Sin lo asignado del dia (la vista de consulta) no hay parte: el boton no esta.
    if (!(await pc.locator('#btn-parte').count())) {
      afirmar(!/Asignado hoy|Sin leer/.test(await texto('#vista-bar')), 'no hay parte pero sí Asignado hoy / Sin leer');
      return 'salteada: la vista de consulta no tiene lo asignado del día (ni Asignado hoy ni Sin leer)';
    }
    const d = await bajar(() => pc.click('#btn-parte'));
    const pdf = readFileSync(await d.path(), 'latin1');
    afirmar(/Parte del d/.test(pdf) && /Exportado por/.test(pdf), 'el PDF no tiene el título o la marca');
    return d.suggestedFilename();
  });
  await probar('CSV con quién lo bajó', async () => {
    const d = await bajar(async () => {
      await pc.click('#btn-descargar');
      await pc.click('#btn-csv');
    });
    const linea = readFileSync(await d.path(), 'utf8').split(/\r?\n/)[0]!.replace(/^﻿/, '');
    afirmar(/^Exportado por/.test(linea), `la primera línea es: ${linea.slice(0, 60)}`);
    return linea;
  });
  await probar('Excel de la Lista (todas las filas, fechas y números)', async () => {
    const t0 = Date.now();
    const d = await bajar(async () => {
      await pc.click('#btn-descargar');
      await pc.click('#btn-excel');
    }, 180000);
    const zip = abrirZip(await d.path());
    const [hoja] = [...hojasDelLibro(zip).values()];
    const filasX: (Celda | undefined)[][] = [];
    for await (const f of filasConTipos(zip, hoja!, [])) filasX.push(f);
    const [marca, titulos] = filasX as [(Celda | undefined)[], (Celda | undefined)[]];
    const fecha = titulos.findIndex((c) => c?.valor === 'Fecha de lectura');
    const conFecha = filasX.slice(2).find((f) => f[fecha]?.valor);
    afirmar(/^Exportado por/.test(marca[0]?.valor ?? ''), `la primera fila es: ${marca[0]?.valor}`);
    afirmar(titulos.some((c) => c?.valor === 'Medidor'), 'faltan los títulos');
    afirmar(filasX.length - 2 === (await filas()), `${filasX.length - 2} filas en el Excel, ${await filas()} en la Lista`);
    // Fecha y hora (estilo 2) en la vista del portal; solo el dia (estilo 4) en la de consulta.
    afirmar(!conFecha || (conFecha[fecha]!.numero && (conFecha[fecha]!.estilo === 2 || conFecha[fecha]!.estilo === 4)), 'la fecha de lectura no quedó como fecha');
    return `${(filasX.length - 2).toLocaleString('es-AR')} filas en ${((Date.now() - t0) / 1000).toFixed(1)} s (${d.suggestedFilename()})`;
  });
  await pc.click('#vista-bar button:has-text("Mapa")');
  await probar('Mapa: colorear por avance', async () => {
    await pc.waitForSelector('.mapa-leyenda-color', { timeout: 30000 });
    // La vista de consulta (el padron) no tiene el estado de cada medidor ni el lector: solo por ciclo, sin el
    // desplegable (de una sola opcion), con "Colores por ciclo".
    const modos = await pc.$$eval('.mapa-color option', (os) => os.map((o) => (o as HTMLOptionElement).value));
    if (!modos.includes('avance')) {
      const rotulo = plano(await texto('.mapa-leyenda-color'));
      afirmar(!modos.length && /Colores por ciclo/i.test(rotulo), `modos: ${modos.join(', ')}; dice ${rotulo}`);
      return 'vista de consulta: solo por ciclo ("Colores por ciclo", sin desplegable)';
    }
    await pc.selectOption('.mapa-color', 'avance');
    // "Completa" tambien esta en "Completado" (el estado de la ruta): se espera el ultimo tramo.
    await pc.waitForFunction(() => /Sin empezar/.test(document.querySelector('.mapa-leyenda')?.textContent ?? ''), null, { timeout: 30000 }).catch(() => {});
    const leyenda = plano(await texto('.mapa-leyenda'));
    await foto('pc-avance');
    await pc.selectOption('.mapa-color', 'ciclo');
    afirmar(/Completa/.test(leyenda) && /Sin empezar/.test(leyenda), `leyenda: ${leyenda.slice(0, 80)}`);
    return 'leyenda Completa / Más de la mitad / Menos de la mitad / Sin empezar';
  });
  await probar('Mapa: la leyenda se pliega y se recuerda', async () => {
    // El usuario, 2026-11-11: "que el usuario pueda elegir si mostrar o no eso con un desplegable". En la PC arranca
    // abierta; plegada queda solo su titulo, y al volver a entrar sigue como se dejo.
    const flecha = pc.locator('.mapa-leyenda-abrir').first();
    await flecha.waitFor({ timeout: 30000 });
    const abiertaAntes = await flecha.getAttribute('aria-expanded');
    await flecha.click();
    const plegada = await pc.locator('.mapa-leyenda').evaluate((l) => ({ clase: l.classList.contains('is-abierta'), cuerpo: getComputedStyle(l.querySelector('.mapa-leyenda-cuerpo')!).display }));
    await pc.reload();
    await pc.waitForSelector('.mapa-leyenda-abrir', { timeout: 60000 });
    const trasRecargar = await pc.locator('.mapa-leyenda-abrir').first().getAttribute('aria-expanded');
    await pc.locator('.mapa-leyenda-abrir').first().click();
    const otraVez = await pc.locator('.mapa-leyenda-abrir').first().getAttribute('aria-expanded');
    afirmar(abiertaAntes === 'true' && !plegada.clase && plegada.cuerpo === 'none', `antes ${abiertaAntes}, plegada: ${JSON.stringify(plegada)}`);
    afirmar(trasRecargar === 'false' && otraVez === 'true', `al recargar ${trasRecargar}; tocada otra vez ${otraVez}`);
    return 'abierta en la PC; plegada, solo el título; al recargar sigue plegada; se vuelve a abrir';
  });
  await probar('Mapa: una búsqueda sin resultados lo dice y se borra desde ahí', async () => {
    // Antes el mapa quedaba gris con "0 en pantalla" (2026-11-11): ahora un cartel con lo buscado y un botón.
    await limpiar();
    await pc.fill('#global-search', 'zzzzqq');
    await pc.keyboard.press('Enter');
    const cartel = pc.locator('.mapa-vacio');
    await cartel.waitFor({ state: 'visible', timeout: 30000 });
    const dice = plano(await cartel.innerText());
    // El pie se actualiza hasta un cuadro despues que el cartel.
    await pc.locator('.mapa-pie-info', { hasText: 'Sin resultados' }).waitFor({ timeout: 5000 }).catch(() => {});
    const pie = plano(await texto('.mapa-pie-info'));
    await foto('pc-sin-resultados');
    await cartel.getByRole('button', { name: 'Borrar la búsqueda' }).click();
    await cartel.waitFor({ state: 'hidden', timeout: 30000 });
    const queda = await pc.inputValue('#global-search');
    afirmar(/No se encontró «zzzzqq»/.test(dice) && /Sin resultados/.test(pie) && queda === '', `cartel: ${dice}; pie: ${pie}; búsqueda: "${queda}"`);
    return `${dice.slice(0, 40)}...; el botón borra la búsqueda`;
  });
  await probar('Mapa: unas coordenadas pegadas se marcan sin filtrar nada', async () => {
    // El usuario, 2026-12-18: "que se puedan pegar coordenadas y las marque adentro, sin necesidad de marcar un
    // medidor". Las de un medidor de la ruta 125230 (como las copia la ficha): el mapa va al punto, con su alfiler y
    // su ventanita (en que ruta cae, el medidor mas cercano, "Medidores cerca"), sin filtrar; un link de Google Maps
    // hace lo mismo; borrando el buscador se saca; fuera de Argentina, el cartel lo dice.
    await limpiar();
    const meta = (await fetch(`${base}api/meta`).then((r) => r.json())) as { lat: string; lng: string; columns: Array<{ name: string; index: number }> };
    const col = (n: string): number => meta.columns.find((x) => x.name === n)?.index ?? -1;
    const res = (await fetch(`${base}api/rows`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ search: 'ruta:125230', filters: [{ col: meta.lat, kind: 'empty', only: 'filled' }], sort: [], offset: 0, limit: 20 }),
    }).then((r) => r.json())) as { rows: string[][] };
    const fila = res.rows.find((f) => Number.isFinite(Number(f[col(meta.lat)])) && Number(f[col(meta.lat)]) !== 0);
    afirmar(fila, 'la ruta 125230 no tiene medidores con coordenadas');
    const lat = Number(fila![col(meta.lat)]);
    const lng = Number(fila![col(meta.lng)]);
    const pegado = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    const vent = pc.locator('.mapa-vent:visible');
    const lienzo = pc.locator('canvas.mapa-lienzo');
    await pc.fill('#global-search', pegado);
    await pc.keyboard.press('Enter');
    await pc.waitForFunction(() => !!document.querySelector<HTMLElement>('canvas.mapa-lienzo')?.dataset['punto'], null, { timeout: 30000 });
    await vent.getByText('El medidor más cercano').first().waitFor({ timeout: 30000 });
    await pc.waitForTimeout(500);
    const marcado = (await lienzo.getAttribute('data-punto')) ?? '';
    const ventanita = plano(await vent.innerText());
    const queda = await pc.inputValue('#global-search');
    const chips = await pc.locator('#btn-quitar-filtros').isVisible().catch(() => false);
    const vista = await pc.evaluate(() => JSON.parse(localStorage.getItem('visualizador.mapa') ?? '{}').view as { lat: number; lng: number; z: number });
    await pc.waitForFunction(() => /en pantalla/.test(document.querySelector('.mapa-pie-info')?.textContent ?? ''), null, { timeout: 30000 });
    const pie = plano(await texto('.mapa-pie-info'));
    await foto('pc-punto-pegado');
    // "Medidores cerca": la lista de Cerca, desde el punto (en la PC, en el medio de la pantalla).
    await vent.getByRole('button', { name: 'Medidores cerca' }).click();
    const cercaHoja = pc.locator('[role="dialog"]', { hasText: 'Cerca del punto' });
    await cercaHoja.locator('.cerca button').first().waitFor({ timeout: 30000 });
    const cercaNota = plano((await cercaHoja.locator('.cerca').innerText()).split('\n')[0] ?? '');
    const cercaPrimero = plano(await cercaHoja.locator('.cerca button').first().innerText());
    await pc.keyboard.press('Escape');
    await cercaHoja.waitFor({ state: 'hidden', timeout: 5000 });
    // El medidor mas cercano de la ventanita abre su ficha (con el punto todavia en el buscador).
    await vent.locator('.mapa-vent-item').first().click();
    await pc.locator('#detail').getByText('Datos principales').waitFor({ timeout: 20000 });
    const ficha = plano((await pc.locator('#detail').innerText()).slice(0, 120));
    await cerrarFicha();
    // Un link de Google Maps: el mismo punto.
    await pc.fill('#global-search', `https://www.google.com/maps/search/?api=1&query=${pegado.replace(' ', '')}`);
    await pc.keyboard.press('Enter');
    await pc.waitForTimeout(800);
    const delLink = (await lienzo.getAttribute('data-punto')) ?? '';
    // Borrando el buscador, el punto se va.
    await pc.fill('#global-search', '');
    await pc.keyboard.press('Enter');
    await pc.waitForFunction(() => !document.querySelector<HTMLElement>('canvas.mapa-lienzo')?.dataset['punto'], null, { timeout: 10000 });
    // Fuera de Argentina: no se marca; el cartel de "no se encontró" dice que revisar.
    await pc.fill('#global-search', '40.4168, -3.7038');
    await pc.keyboard.press('Enter');
    const cartel = pc.locator('.mapa-vacio');
    await cartel.waitFor({ state: 'visible', timeout: 30000 });
    const fuera = plano(await cartel.innerText());
    const sinPunto = !(await lienzo.getAttribute('data-punto'));
    await cartel.getByRole('button', { name: 'Borrar la búsqueda' }).click();
    await cartel.waitFor({ state: 'hidden', timeout: 30000 });
    const [mLat, mLng] = marcado.split(',').map(Number) as [number, number];
    afirmar(Math.abs(mLat - lat) < 1e-3 && Math.abs(mLng - lng) < 1e-3, `se marcó ${marcado}, pegué ${pegado}`);
    // De cerca, en el punto (si la ventanita no entraba, el mapa se corre un poco para que entre).
    afirmar(Math.abs(vista.lat - mLat) < 2e-3 && Math.abs(vista.lng - mLng) < 2e-3 && vista.z === 18, `el mapa quedó en ${JSON.stringify(vista)}`);
    afirmar(queda === pegado && !chips, `el buscador muestra "${queda}"; filtros puestos: ${chips}`);
    afirmar(/^-?\d+\.\d{5}, -?\d+\.\d{5}/.test(ventanita) && /Punto buscado/.test(ventanita) && /Ruta \d+|No cae adentro de ninguna ruta/.test(ventanita), `la ventanita: ${ventanita}`);
    afirmar(/El medidor más cercano: < 10 m \d+/.test(ventanita) && /Medidores cerca/.test(ventanita) && /Cómo llegar/.test(ventanita), `la ventanita: ${ventanita}`);
    afirmar(/medidores? en pantalla/.test(pie), `el pie dice ${pie}`);
    afirmar(/a menos de .* del punto/.test(cercaNota) && /^< 10 m/.test(cercaPrimero), `Cerca del punto: ${cercaNota}; el primero: ${cercaPrimero}`);
    afirmar(/Medidor \d+/i.test(ficha), `el más cercano abrió: ${ficha}`);
    afirmar(delLink === marcado, `el link de Maps marcó ${delLink} (antes ${marcado})`);
    afirmar(/fuera de Argentina/.test(fuera) && sinPunto, `fuera de Argentina, el cartel: ${fuera}; sin punto: ${sinPunto}`);
    return `${pegado} → ${ventanita.slice(0, 110)}…; ${pie}; Cerca del punto: ${cercaNota}; el más cercano abre su ficha; el link de Maps, igual; fuera de Argentina, avisa`;
  });
  await probar('Buscar una ruta: solo su zona; sus medidores al entrar; cada medidor en su lugar', async () => {
    // El usuario, 2026-10-10: buscando una ruta, el mapa se centra en ella sin marcar sus medidores; tocandola
    // aparecen; en su ficha, tocar un medidor centra el mapa en el.
    await limpiar();
    const pie = (): Promise<string> => texto('.mapa-pie-info').then(plano);
    await pc.fill('#global-search', 'ruta:125230');
    await pc.keyboard.press('Escape');
    await pc.waitForFunction(() => /Tocá la ruta/.test(document.querySelector('.mapa-pie-info')?.textContent ?? ''), null, { timeout: 30000 });
    const oculto = await pie();
    // Las demas rutas van con su color apagado, no en gris (el usuario, 2026-10-11): la leyenda no dice "Sin resultados".
    const leyendaBuscada = plano(await pc.locator('.mapa-leyenda').innerText().catch(() => ''));
    await foto('pc-ruta-buscada');
    // Tocar la zona: se busca, cerca del centro (el encuadre es la zona), un punto donde el cartel diga esa ruta.
    const caja = (await pc.locator('canvas.mapa-lienzo').boundingBox())!;
    let tocada = false;
    for (const [dx, dy] of [[0, 0], [0.05, 0], [-0.05, 0], [0, 0.05], [0, -0.05], [0.1, 0.1], [-0.1, -0.1], [0.1, -0.1], [-0.1, 0.1]] as const) {
      const x = caja.x + caja.width * (0.5 + dx);
      const y = caja.y + caja.height * (0.5 + dy);
      await pc.mouse.move(x, y);
      await pc.waitForTimeout(250);
      if (/125230/.test(await pc.locator('.mapa-cartel').innerText().catch(() => ''))) {
        await pc.mouse.click(x, y);
        tocada = true;
        break;
      }
    }
    afirmar(tocada, 'no se encontró la zona de la ruta en el mapa');
    await pc.waitForFunction(() => /medidores? en pantalla/.test(document.querySelector('.mapa-pie-info')?.textContent ?? ''), null, { timeout: 30000 });
    const adentro = await pie();
    const ficha = plano(await pc.locator('#detail').innerText());
    await foto('pc-ruta-adentro');
    // Un medidor de la lista: solo se marca en el mapa (la vista guardada queda en su lugar, de cerca) y la fila
    // queda resaltada; la ficha de la ruta sigue abierta. "Más datos" abre su ficha, con la ultima lectura.
    // Un zoom elegido a mano (el encuadre de la zona no se guarda): alejar una vez.
    await pc.getByRole('button', { name: 'Alejar' }).click();
    await pc.waitForTimeout(900);
    const antes = await pc.evaluate(() => JSON.parse(localStorage.getItem('visualizador.mapa') ?? '{}').view);
    await pc.locator('#detail .route-rows .marcar-medidor').nth(3).click();
    await pc.waitForTimeout(800);
    const despues = await pc.evaluate(() => JSON.parse(localStorage.getItem('visualizador.mapa') ?? '{}').view);
    const sigueLaRuta = /^Ruta 125230/i.test(plano(await pc.locator('#detail').innerText()));
    const marcadas = await pc.locator('#detail .ruta-medidor[data-marcado]').count();
    // El recorrido de la ruta (la linea en el orden de lectura) esta dibujado.
    const recorrido = Number((await pc.locator('canvas.mapa-lienzo').getAttribute('data-recorrido')) ?? 0);
    await foto('pc-ruta-medidor-centrado');
    // Anterior / Siguiente: pasan a la fila de al lado y el mapa va con ellas (el usuario, 2026-10-10).
    const nav = pc.locator('#ruta-nav');
    const marcada = (): Promise<string> => pc.locator('#detail .ruta-medidor[data-marcado]').getAttribute('id').then((x) => x ?? '');
    const vista = (): Promise<{ lat: number; lng: number; z: number }> => pc.evaluate(() => JSON.parse(localStorage.getItem('visualizador.mapa') ?? '{}').view);
    const navAntes = plano(await nav.innerText());
    const filaAntes = await marcada();
    await nav.getByRole('button', { name: /Siguiente/i }).click();
    await pc.waitForTimeout(700);
    const navDespues = plano(await nav.innerText());
    const filaSiguiente = await marcada();
    const vistaSiguiente = await vista();
    await nav.getByRole('button', { name: /Anterior/i }).click();
    await pc.waitForTimeout(700);
    const filaVuelta = await marcada();
    // "El más cercano a mí" es solo del celular: en la PC no se pide la ubicacion (el usuario, 2026-10-10).
    const cercanoEnPc = await pc.locator('#ruta-cercano').count();
    await pc.locator('#detail .ruta-medidor').nth(3).getByRole('button', { name: 'Más datos' }).click();
    await pc.waitForTimeout(800);
    const fichaMedidor = plano(await pc.locator('#detail').innerText());
    await cerrarFicha();
    await limpiar();
    afirmar(/Tocá la ruta/.test(oculto), `buscando la ruta, el pie dice: ${oculto}`);
    afirmar(/1 ruta con resultados/i.test(leyendaBuscada) && !/Sin resultados/i.test(leyendaBuscada), `la leyenda buscando una ruta: ${leyendaBuscada}`);
    afirmar(/^Ruta 125230/i.test(ficha), `al tocar la zona se abrió: ${ficha.slice(0, 40)}`);
    afirmar(!/Ver en el mapa|Ver en la lista/.test(ficha), 'mirando el mapa, la ficha de la ruta sigue con "Ver en el mapa" o "Ver en la lista"');
    afirmar(/^\d[\d.]* medidores? en pantalla/.test(adentro), `adentro de la ruta, el pie dice: ${adentro}`);
    // Con el zoom que tenia (el usuario, 2026-10-11: "no hace falta que haga zoom").
    afirmar(despues?.z === antes?.z && (despues.lat !== antes?.lat || despues.lng !== antes?.lng), `el mapa no fue al medidor con el mismo zoom: ${JSON.stringify(antes)} -> ${JSON.stringify(despues)}`);
    afirmar(sigueLaRuta && marcadas === 1, `tocando un medidor: la ruta sigue abierta ${sigueLaRuta}, filas marcadas ${marcadas}`);
    afirmar(recorrido >= 2, `la línea del recorrido tiene ${recorrido} puntos`);
    const pos = (t: string): string => t.match(/(\d+) de (\d+)/)?.[0] ?? t;
    const lugar = (t: string): number => Number(t.match(/(\d+) de \d+/)?.[1] ?? NaN);
    afirmar(/^Anterior \d+ de \d+ · sec\. \S+ Siguiente$/i.test(navAntes) && lugar(navDespues) === lugar(navAntes) + 1, `Anterior / Siguiente: "${navAntes}" -> "${navDespues}"`);
    afirmar(filaSiguiente !== filaAntes && filaVuelta === filaAntes, `filas marcadas: ${filaAntes} -> ${filaSiguiente} -> ${filaVuelta}`);
    afirmar(vistaSiguiente.lat !== despues.lat || vistaSiguiente.lng !== despues.lng, 'con "Siguiente" el mapa no se movió');
    afirmar(cercanoEnPc === 0, 'en la PC está "El más cercano a mí" (es solo del celular)');
    afirmar(/\bMedidor \d+/i.test(fichaMedidor) && /Última lectura el|Leído el/.test(fichaMedidor), `"Más datos" abrió: ${fichaMedidor.slice(0, 80)}`);
    return `${oculto} → tocando la zona: ${adentro}; tocando un medidor de la lista: marcado en el mapa (${despues.lat.toFixed(5)}, ${despues.lng.toFixed(5)}, con el mismo zoom ${despues.z}), la ruta sigue abierta y el recorrido dibujado (${recorrido} puntos); Siguiente ${pos(navAntes)} -> ${pos(navDespues)} y Anterior vuelve; sin "El más cercano a mí"; "Más datos": su ficha`;
  });

  if (await hay('consulta')) {
    await probar('Ordenativos: ver un código en el mapa', async () => {
      await ir('consulta');
      const ord = pc.locator('#panel-consulta');
      await ord.locator('[role="option"]').first().waitFor({ timeout: 20000 });
      await ord.locator('#cons-buscar').fill('23');
      await pc.waitForTimeout(500);
      await ord.locator('[role="option"]').filter({ hasText: /^\s*23(?!\d)/ }).first().click();
      // El nombre del codigo, una sola vez (el usuario, 2026-10-07): sin "Planilla" ni "Fuente:" que lo repitan.
      const explicacion = await ord.locator('article').innerText();
      afirmar(!/^\s*planilla\s*$/im.test(explicacion) && !/Fuente:/.test(explicacion), 'la explicación repite el nombre (Planilla, Fuente)');
      const boton = ord.getByRole('button', { name: /Ver en el mapa/ });
      if (!(await boton.count())) return 'sin ordenativos del reporte: no hay botón';
      await boton.first().click();
      // La ficha del codigo va en el renglon de la vista, debajo de la franja del Mapa.
      const quitar = pc.locator('#panel-mapa button[aria-label="Quitar el ordenativo"]');
      await quitar.waitFor({ timeout: 60000 });
      await pc.waitForTimeout(1500);
      const ficha = plano(await quitar.locator('xpath=..').innerText());
      // De entrada el periodo es Todo: la ficha dice desde cuando hay ordenativos (en la pagina web, los ultimos meses).
      const desde = pc.locator('#panel-mapa #codigo-desde-datos');
      afirmar((await desde.count()) === 1, `con el período Todo, la ficha del código no dice desde cuándo hay ordenativos: ${ficha}`);
      afirmar(/^desde el \d{2}\/\d{2}\/\d{4}$/.test(plano(await desde.innerText())), `"desde el" sin fecha: ${await desde.innerText()}`);
      await foto('pc-codigo-en-mapa');
      await quitar.click();
      return ficha;
    });
    await probar('Ordenativos: el procedimiento y la multa, en su color', async () => {
      await ir('consulta');
      const ord = pc.locator('#panel-consulta');
      await ord.locator('#cons-buscar').fill('23');
      await pc.waitForTimeout(500);
      await ord.locator('[role="option"]').filter({ hasText: /^\s*23(?!\d)/ }).first().click();
      const proc = ord.locator('.bloque-procedimiento');
      const multa = ord.locator('.bloque-multa');
      await multa.waitFor({ timeout: 10000 });
      const tProc = plano(await proc.innerText());
      const tMulta = plano(await multa.innerText());
      // Cada uno con su color del tema: ambar (--run) y rojo (--mal), en la franja y en el titulo.
      const colores = await ord.evaluate((el) => {
        const tema = getComputedStyle(document.documentElement);
        const color = (v: string) => {
          const d = document.createElement('i');
          d.style.color = tema.getPropertyValue(v).trim();
          el.appendChild(d);
          const c = getComputedStyle(d).color;
          d.remove();
          return c;
        };
        const de = (sel: string) => {
          const b = el.querySelector(sel) as HTMLElement;
          return [getComputedStyle(b).borderLeftColor, getComputedStyle(b.querySelector('h4')!).color, getComputedStyle(b).backgroundColor];
        };
        return { run: color('--run'), mal: color('--mal'), proc: de('.bloque-procedimiento'), multa: de('.bloque-multa') };
      });
      await foto('pc-ordenativos-colores');
      afirmar(/^PROCEDIMIENTO \S/.test(tProc) && /^MULTA \S/.test(tMulta), `procedimiento: ${tProc.slice(0, 80)}; multa: ${tMulta.slice(0, 80)}`);
      // La multa termina en el subtitulo que sigue (en la base de prueba, "Casos frecuentes"; en la real, el criterio agregado).
      afirmar(!/Casos frecuentes|Criterio adicional/i.test(tMulta), `la multa sigue en lo de abajo: ${tMulta}`);
      if (conBaseDePrueba) {
        afirmar(/^PROCEDIMIENTO Se informa la obra.*Andamio frente al gabinete.*Vereda levantada.*NOTA: si la obra termina/.test(tProc), `procedimiento: ${tProc}`);
        afirmar(/^MULTA si se informa solo el 23, sin el 99\. También si el 99 no dice nada\.$/.test(tMulta), `multa (sin "Casos frecuentes"): ${tMulta}`);
      }
      afirmar(colores.proc[0] === colores.run && colores.proc[1] === colores.run && colores.multa[0] === colores.mal && colores.multa[1] === colores.mal, `colores: ${JSON.stringify(colores)}`);
      afirmar(colores.proc[2] !== 'rgba(0, 0, 0, 0)' && colores.multa[2] !== 'rgba(0, 0, 0, 0)', 'los recuadros no tienen fondo');
      return `procedimiento en ámbar${conBaseDePrueba ? ' (con la lista y la NOTA)' : ''}, multa en rojo hasta el subtítulo`;
    });
    // El manual de procedimiento (v1.2 el 2026-11-28, hoy v1.3): el texto del codigo, el glosario y (base de prueba) los dibujos.
    await probar('Ordenativos: el texto del manual de procedimiento, su dibujo y el glosario', async () => {
      await ir('consulta');
      const ord = pc.locator('#panel-consulta');
      await ord.locator('#cons-buscar').fill('34');
      await pc.waitForTimeout(500);
      await ord.locator('[role="option"]').filter({ hasText: /^\s*34(?!\d)/ }).first().click();
      await ord.locator('.bloque-multa').waitFor({ timeout: 10000 });
      const texto = plano(await ord.locator('article').innerText());
      const titulos = (await ord.locator('article h4').allInnerTexts()).map(plano);
      const dibujo = await ord.locator('#fotos-codigo').getByText('Dibujo explicativo').count();
      afirmar((conBaseDePrueba ? /Manual de ejemplo v1\.\d/i : /Manual de procedimiento de lectura v1\.\d/i).test(texto) && /Contexto: \S/.test(texto) && !/Minuta de controles/i.test(texto), `la sección: ${texto.slice(0, 300)}`);
      if (conBaseDePrueba) {
        afirmar(titulos.includes('Submotivos') && /Contexto: El visor está empañado/.test(texto) && !/Visor empañado que no deja ver/.test(texto), `partes: ${titulos.join(' | ')}`);
        afirmar(dibujo > 0, 'sin el dibujo explicativo en las fotos');
      }
      // El glosario, en la lista; buscando una sigla aparece y la resalta.
      // Una sigla del glosario (la de la base de prueba es inventada).
      const sigla = 'EQM';
      await ord.locator('#cons-buscar').fill(sigla.toLowerCase());
      await pc.waitForTimeout(500);
      await ord.locator('[role="option"]').filter({ hasText: 'Glosario' }).first().click();
      await ord.locator('#glosario').waitFor({ timeout: 10000 });
      const glosario = plano(await ord.locator('#glosario').innerText());
      const marcas = await ord.locator('#glosario mark').count();
      await foto('pc-ordenativos-glosario');
      await ord.locator('#cons-buscar').fill('');
      afirmar(/^Aa Glosario/.test(glosario) && glosario.includes(sigla) && marcas > 0, `glosario: ${glosario.slice(0, 200)}`);
      if (conBaseDePrueba) afirmar(/EQM Equipo de mano/.test(glosario) && !/ZORZAL/.test(glosario), `glosario: ${glosario}`);
      return `el 34 con el texto del manual (${titulos.length} títulos)${conBaseDePrueba ? ' y su dibujo' : ''}; glosario: ${glosario.slice(0, 60)}`;
    });
    await probar('Ordenativos: las fotos de ejemplo de la minuta y de las auditorías', async () => {
      await ir('consulta');
      const ord = pc.locator('#panel-consulta');
      // Un codigo con varias clasificaciones de fotos: el 23 de la base de prueba (la primera foto sin subtitulo,
      // "Ejemplos", las otras dos de la minuta en "Casos mal informados" y al final la de una auditoria); en la real, el 40.
      const codigo = conBaseDePrueba ? '23' : '40';
      await ord.locator('#cons-buscar').fill(codigo);
      await pc.waitForTimeout(500);
      await ord.locator('[role="option"]').filter({ hasText: new RegExp(`^\\s*${codigo}(?!\\d)`) }).first().click();
      // Cada clasificacion es un desplegable, cerrado al abrir el codigo.
      const seccion = plano((await ord.locator('#fotos-titulo').textContent({ timeout: 20000 }).catch(() => '')) ?? '');
      const total = Number(/\((\d+)\)$/.exec(seccion)?.[1] ?? 0);
      const titulos = ord.locator('#fotos-codigo .titulo-grupo');
      await titulos.first().waitFor({ timeout: 20000 });
      const subtitulos = (await titulos.allInnerTexts()).map(plano);
      const fotos = ord.locator('#fotos-codigo .foto-codigo');
      const cerradas = await fotos.count();
      await foto('pc-ordenativos-fotos-cerradas');
      // Abrir una sola muestra solo las suyas ("Casos mal informados 2 fotos": 2); "Abrir todas", todas.
      // Por su lugar: el nombre y "N fotos" van en dos renglones y un texto con espacio no los encuentra.
      const iPrimera = Math.max(0, subtitulos.findIndex((t) => /mal informados/i.test(t)));
      const primera = subtitulos[iPrimera] ?? '';
      const deLaPrimera = Number(/(\d+) fotos?$/.exec(primera)?.[1] ?? -1);
      await titulos.nth(iPrimera).click();
      const deUna = await fotos.count();
      await ord.locator('#fotos-todas').click();
      await fotos.nth(Math.max(0, total - 1)).waitFor({ timeout: 10000 });
      const n = await fotos.count();
      // Las miniaturas se ven (la imagen cargo, no quedo rota). Se cargan al verse (loading="lazy"): primero a la vista.
      for (const i of [0, Math.floor(n / 2), n - 1]) await fotos.nth(i).scrollIntoViewIfNeeded();
      await pc
        .waitForFunction(() => [...document.querySelectorAll('#fotos-codigo img')].every((i) => (i as HTMLImageElement).complete && (i as HTMLImageElement).naturalWidth > 0), null, { timeout: 10000 })
        .catch(() => undefined);
      const cargadas = await ord.locator('#fotos-codigo img').evaluateAll((imgs) => imgs.filter((i) => (i as HTMLImageElement).naturalWidth > 0).length);
      // Cada foto dice que muestra.
      const epigrafes = (await ord.locator('#fotos-codigo .epigrafe-foto').allInnerTexts()).map(plano);
      await foto('pc-ordenativos-fotos');
      await fotos.first().click();
      const grande = pc.locator('#foto-codigo-grande');
      await grande.waitFor({ timeout: 10000 });
      const dialogo = pc.locator('[role="dialog"]', { has: grande });
      const antes = plano(await dialogo.getAttribute('aria-label') ?? '');
      await dialogo.getByRole('button', { name: 'Siguiente' }).click();
      const despues = plano(await dialogo.getAttribute('aria-label') ?? '');
      const epigrafeGrande = plano(await pc.locator('#epigrafe-grande').innerText().catch(() => ''));
      // Y se lee sin bajar: entra entero en la parte de la hoja que se ve.
      const seLee = await pc
        .locator('#epigrafe-grande')
        .evaluate((el) => {
          let caja = el.parentElement;
          while (caja && getComputedStyle(caja).overflowY !== 'auto') caja = caja.parentElement;
          return !!caja && el.getBoundingClientRect().bottom <= caja.getBoundingClientRect().bottom + 1;
        })
        .catch(() => false);
      await foto('pc-ordenativos-foto-grande');
      await pc.goBack();
      await pc.waitForTimeout(500);
      const cerrada = !(await grande.isVisible().catch(() => false));
      if (conBaseDePrueba) {
        afirmar(
          subtitulos.join(' | ') === 'Ejemplos 1 foto | Casos mal informados 2 fotos | Auditoría interna · No informado 1 foto',
          `clasificaciones: ${subtitulos.join(' | ')}`,
        );
        afirmar(seccion === 'Fotos de ejemplo (4)', `la sección se llama "${seccion}"`);
        afirmar(/Casos mal informados/.test(epigrafeGrande), `la foto grande dice: ${epigrafeGrande}`);
      }
      afirmar(total > 1 && subtitulos.length > 1, `la sección "${seccion}" con ${subtitulos.length} clasificaciones`);
      afirmar(cerradas === 0 && deUna === deLaPrimera, `cerradas al entrar: ${cerradas} fotos a la vista; abriendo "${primera}": ${deUna}`);
      afirmar(n === total && cargadas === total, `${n} fotos de ${total}, ${cargadas} cargadas`);
      afirmar(epigrafes.length === total && epigrafes.every(Boolean), `epígrafes: ${epigrafes.join(' | ')}`);
      afirmar(antes === `Código ${codigo} · foto 1 de ${total}` && despues === `Código ${codigo} · foto 2 de ${total}`, `${antes} -> ${despues}`);
      afirmar(epigrafeGrande.includes(epigrafes[1] ?? '-'), `la foto grande dice: ${epigrafeGrande}`);
      afirmar(seLee, 'el epígrafe de la foto grande queda abajo, hay que bajar para leerlo');
      afirmar(cerrada, '"atrás" no cerró la foto');
      return `${seccion}: ${subtitulos.join(' | ')}, cerradas; ${n} fotos del ${codigo} al abrirlas, cada una con su epígrafe; ${antes} -> ${despues}: "${epigrafeGrande}"; "atrás" la cierra`;
    });
    await probar('Ordenativos: lo largo plegado y los atajos de arriba', async () => {
      // El usuario, 2026-10-10: "da pereza bajar tanto con el mouse para llegar a las fotos". Arriba, atajos a cada parte.
      // En el 23 de prueba, lo que sigue a la multa desde "Casos frecuentes" va plegado; en la real, el 40 (con fotos)
      // y, si tiene una parte plegada, que el atajo la abra.
      const codigo = conBaseDePrueba ? '23' : '40';
      const ord = pc.locator('#panel-consulta');
      await ord.locator('#cons-buscar').fill(codigo);
      await pc.waitForTimeout(500);
      await ord.locator('[role="option"]').filter({ hasText: new RegExp(`^\\s*${codigo}(?!\\d)`) }).first().click();
      const atajos = ord.locator('#atajos-codigo');
      await atajos.waitFor({ timeout: 10000 });
      const nombres = plano(await atajos.innerText());
      const plegada = ord.locator('.parte-plegada .titulo-plegada').first();
      const conPlegada = (await plegada.count()) > 0;
      let detallePlegada = 'sin parte plegada';
      if (conPlegada) {
        const cerrada = (await plegada.getAttribute('aria-expanded')) === 'false';
        const titulo = plano(await plegada.innerText());
        const oculto = conBaseDePrueba ? !(await ord.getByText('Andamio con lona y vereda levantada.').isVisible().catch(() => false)) : true;
        // El atajo de la parte plegada la abre. El boton se llama como la parte, sin "1 renglón" (un texto busca por lo que contiene).
        const nombre = titulo.replace(/\s+\d+\s+rengl[oó]n(es)?$/i, '');
        await atajos.getByRole('button', { name: nombre }).first().click();
        await pc.waitForTimeout(600);
        const abierta = (await plegada.getAttribute('aria-expanded')) === 'true' && (conBaseDePrueba ? await ord.getByText('Andamio con lona y vereda levantada.').isVisible() : true);
        if (conBaseDePrueba) afirmar(/^Casos frecuentes 1 renglón$/.test(titulo), `la parte plegada: ${titulo}`);
        afirmar(cerrada && oculto, `la parte plegada: ${titulo}; cerrada ${cerrada}; oculto ${oculto}`);
        afirmar(abierta, 'el atajo no abrió la parte plegada');
        detallePlegada = `"${titulo}" plegado y el atajo lo abre`;
      } else afirmar(!conBaseDePrueba, 'el 23 de prueba no tiene la parte plegada');
      // El de las fotos lleva a las fotos.
      await atajos.getByRole('button', { name: /Fotos/ }).click();
      await pc.waitForTimeout(900);
      // Arriba de todo, o (si lo de abajo es corto y no se puede bajar mas) a la vista, con la hoja bajada hasta el final.
      const fotosArriba = await ord.locator('#fotos-titulo').evaluate((el) => {
        let c = el.parentElement;
        while (c && getComputedStyle(c).overflowY !== 'auto') c = c.parentElement;
        if (!c) return false;
        const r = el.getBoundingClientRect();
        const caja = c.getBoundingClientRect();
        const arriba = r.top >= caja.top - 2 && r.top < caja.top + 120;
        const alFinal = c.scrollTop > 0 && c.scrollTop + c.clientHeight >= c.scrollHeight - 2 && r.top >= caja.top - 2 && r.bottom <= caja.bottom;
        return arriba || alFinal;
      });
      await foto('pc-ordenativos-atajos');
      if (conBaseDePrueba) afirmar(/^Ir a Procedimiento Multa Casos frecuentes Criterios agregados Fotos 4$/i.test(nombres), `atajos: ${nombres}`);
      else afirmar(/^Ir a Procedimiento Multa .*Fotos \d+$/i.test(nombres), `atajos: ${nombres}`);
      afirmar(fotosArriba, 'el atajo de las fotos no las llevó arriba');
      return `${nombres}; ${detallePlegada}; "Fotos" lleva a las fotos`;
    });
    await probar('Ordenativos: cada antes arriba de su después', async () => {
      const ord = pc.locator('#panel-consulta');
      await ord.locator('#cons-buscar').fill('40');
      await pc.waitForTimeout(500);
      await ord.locator('[role="option"]').filter({ hasText: /^\s*40(?!\d)/ }).first().click();
      // Las dos clasificaciones de "Auditoría interna" van juntas, en una categoria que se despliega.
      const categoria = ord.locator('#fotos-codigo .titulo-categoria', { hasText: 'Auditoría interna' });
      await categoria.waitFor({ timeout: 20000 });
      const filas = (await ord.locator('#fotos-codigo .titulo-categoria, #fotos-codigo > .grupo-fotos .titulo-grupo').allInnerTexts()).map(plano);
      // Con la base real las pruebas de antes ya abrieron el 40 con "Abrir todas": la categoria puede estar abierta.
      if ((await categoria.getAttribute('aria-expanded')) !== 'true') await categoria.click();
      // Adentro, sin mas desplegables (el usuario, 2026-10-10: "exceso de desplegables"): cada clasificacion con su
      // titulo fijo y sus fotos ya a la vista.
      await ord.locator('#fotos-codigo .categoria-fotos .subtitulo-grupo').first().waitFor({ timeout: 10000 });
      const adentro = (await ord.locator('#fotos-codigo .categoria-fotos .subtitulo-grupo').allInnerTexts()).map(plano);
      const plegables = await ord.locator('#fotos-codigo .categoria-fotos .titulo-grupo').count();
      const aLaVista = await ord.locator('#fotos-codigo .categoria-fotos .foto-codigo').count();
      const enCategoria = filas.find((f) => /^Auditoría interna/.test(f)) ?? '';
      const deCategoria = Number(/(\d+) fotos?$/.exec(enCategoria)?.[1] ?? -1);
      if (conBaseDePrueba) {
        afirmar(
          filas.join(' | ') === 'Ejemplos 1 foto | Auditoría interna 2 clasificaciones · 5 fotos' && adentro.join(' | ') === 'No informado: antes y después del arreglo (2 casos) 4 fotos | Mal informado 1 foto',
          `arriba: ${filas.join(' | ')}; en la categoría: ${adentro.join(' | ')}`,
        );
      }
      afirmar(/^Auditoría interna \d+ clasificaciones · \d+ fotos$/.test(enCategoria) && adentro.length > 1, `arriba: ${filas.join(' | ')}; en la categoría: ${adentro.join(' | ')}`);
      afirmar(plegables === 0 && aLaVista === deCategoria, `en la categoría: ${plegables} desplegables, ${aLaVista} fotos a la vista de ${deCategoria}`);
      const fotos = ord.locator('#fotos-codigo .antes-despues .foto-codigo');
      await fotos.nth(3).waitFor({ timeout: 10000 });
      // En el orden de los datos: antes A, despues A, antes B, despues B.
      const cajas = await fotos.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: Math.round(r.left), y: Math.round(r.top) })));
      const [a1, d1, a2, d2] = cajas;
      await foto('pc-ordenativos-antes-despues');
      afirmar(cajas.length === 4 && !!a1 && !!d1 && !!a2 && !!d2, `${cajas.length} fotos en pares`);
      afirmar(a1!.x === d1!.x && d1!.y > a1!.y && a2!.x === d2!.x && d2!.y > a2!.y, `el después no queda abajo de su antes: ${JSON.stringify(cajas)}`);
      afirmar(a1!.y === a2!.y && a2!.x > a1!.x, `los antes no quedan en la misma fila: ${JSON.stringify(cajas)}`);
      return 'en "Auditoría interna" (2 clasificaciones, sin desplegables adentro): arriba los antes de los 2 casos, abajo sus después, en la misma columna';
    });
    await probar('Ordenativos: "¿Qué código uso?", pregunta por pregunta hasta el código', async () => {
      // El usuario, 2026-10-10: "a prueba de tontos". Es lo primero de la lista (sin buscar nada).
      const ord = pc.locator('#panel-consulta');
      await ord.locator('#cons-buscar').fill('');
      await pc.waitForTimeout(400);
      const primero = plano(await ord.locator('[role="option"]').first().innerText());
      await ord.locator('[role="option"]').first().click();
      const asistente = ord.locator('#asistente-codigo');
      await asistente.waitFor({ timeout: 10000 });
      const pregunta = (): Promise<string> => asistente.locator('#asistente-pregunta').innerText().then(plano);
      const p1 = await pregunta();
      // El aviso de que es solo una ayuda (el usuario, 2026-11-11), al empezar y con la respuesta.
      const avisoAlEmpezar = plano(await asistente.locator('#asistente-aviso').innerText().catch(() => ''));
      await asistente.locator('.asistente-opcion', { hasText: 'No: algo en el camino' }).click();
      const p2 = await pregunta();
      await asistente.locator('.asistente-opcion', { hasText: 'Una obra en la vereda' }).click();
      const resultado = plano(await asistente.locator('#asistente-resultado').innerText());
      const avisoConRespuesta = await asistente.locator('#asistente-aviso').isVisible();
      const camino =(await asistente.locator('.asistente-camino button').allInnerTexts()).map(plano);
      await foto('pc-ordenativos-asistente');
      // "Elegir otra respuesta" vuelve a la ultima pregunta, sin dejar la respuesta vieja en el camino.
      await asistente.getByRole('button', { name: /Elegir otra respuesta/i }).click();
      const otra = await pregunta();
      const caminoOtra = await asistente.locator('.asistente-camino button').count();
      await asistente.locator('.asistente-opcion', { hasText: 'Una obra en la vereda' }).click();
      await asistente.getByRole('button', { name: /Ver el código 23/i }).click();
      await pc.waitForTimeout(500);
      const elegido = plano(await ord.locator('[role="option"][aria-selected="true"]').innerText());
      const sinAsistente = !(await asistente.isVisible().catch(() => false));
      afirmar(/^\? ¿Qué código uso\?/.test(primero), `lo primero de la lista: ${primero}`);
      afirmar(p1 === '¿Llegaste al gabinete?' && p2 === '¿Qué encontraste?', `preguntas: "${p1}", "${p2}"`);
      afirmar(/no reemplaza el criterio/.test(avisoAlEmpezar) && avisoConRespuesta, `el aviso: "${avisoAlEmpezar}", con la respuesta: ${avisoConRespuesta}`);
      afirmar(/\b23\b/.test(resultado) && (conBaseDePrueba ? /Lugar en obra/ : /Lugar en obra/).test(resultado) && /Texto de ejemplo/.test(resultado), `resultado: ${resultado}`);
      afirmar(camino.length === 2 && /algo en el camino/i.test(camino[0] ?? '') && /Una obra/.test(camino[1] ?? ''), `camino: ${camino.join(' | ')}`);
      afirmar(otra === '¿Qué encontraste?' && caminoOtra === 1, `"Elegir otra respuesta": "${otra}", camino con ${caminoOtra}`);
      afirmar(/^23\b/.test(elegido) && sinAsistente, `"Ver el código 23" eligió: ${elegido}`);
      return `"${p1}" → "${p2}" → ${resultado.slice(0, 90)}…; "Ver el código 23" lo abre`;
    });
    await probar('Ordenativos: buscar por lo que pasa, con el porqué de cada código', async () => {
      // "zanja" no esta en el texto del 23 de prueba: lo encuentra por la situacion del asistente.
      const ord = pc.locator('#panel-consulta');
      await ord.locator('#cons-buscar').fill('zanja');
      await pc.waitForTimeout(500);
      const opcion = ord.locator('[role="option"]').first();
      const primero = plano(await opcion.innerText());
      const porque = plano(await opcion.locator('.porque-codigo').innerText().catch(() => ''));
      const conAsistente = await ord.locator('[role="option"]', { hasText: '¿Qué código uso?' }).count();
      await foto('pc-ordenativos-situacion');
      // Una campaña terminada (el 506 de prueba, "Campaña de invierno") ya no esta en la lista, ni buscandola por numero o por nombre.
      await ord.locator('#cons-buscar').fill('506');
      await pc.waitForTimeout(400);
      const campanaNumero = await ord.locator('[role="option"]').count();
      await ord.locator('#cons-buscar').fill('invierno');
      await pc.waitForTimeout(400);
      const campanaNombre = await ord.locator('[role="option"]').count();
      await ord.locator('#cons-buscar').fill('');
      afirmar(campanaNumero === 0 && campanaNombre === 0, `la campaña terminada sigue en la lista: ${campanaNumero} por número, ${campanaNombre} por nombre`);
      // El 31, el 32 y el 531 salen solos con consumo cero: el asistente pregunta que se ve en el lugar.
      await pc.waitForTimeout(400);
      await ord.locator('[role="option"]').first().click();
      const asistente = ord.locator('#asistente-codigo');
      await asistente.locator('.asistente-opcion', { hasText: 'Sí, y anoté el dato' }).click();
      await asistente.locator('.asistente-opcion', { hasText: 'mucho menor' }).click();
      const preguntaCero = plano(await asistente.locator('#asistente-pregunta').innerText());
      await asistente.locator('.asistente-opcion', { hasText: 'Hay gente' }).click();
      const resultadoCero = plano(await asistente.locator('#asistente-resultado').innerText());
      afirmar(preguntaCero === '¿Cómo está el lugar?' && /\b32\b/.test(resultadoCero), `consumo cero: "${preguntaCero}" -> ${resultadoCero.slice(0, 80)}`);
      afirmar(/^23\b/.test(primero) && /^Una obra en la vereda: .*zanja/.test(porque), `buscando "zanja": ${primero}; porqué: ${porque}`);
      afirmar(conAsistente === 0, 'buscando, el asistente sigue en la lista');
      return `"zanja": ${primero}`;
    });
  }
  await probar('Errores de bolsón: un Word por lector elegido, con las tablas del Excel de cada caso y las fechas en el nombre', async () => {
    afirmar(await hay('informes'), 'no está la pestaña Errores de bolsón');
    await ir('informes');
    const panel = pc.locator('#panel-informes');
    afirmar(/no se sube a ningún servidor/.test(plano(await panel.locator('#informes-privacidad').innerText())), 'falta el aviso de privacidad');
    await pc.setInputFiles('#informes-archivo', { name: 'prueba.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: excelDeInformes() });
    await pc.waitForSelector('#informes-generar:not([disabled])', { timeout: 30000 });
    const solapas = `${await pc.inputValue('#informes-solapa-semana')} / ${await pc.inputValue('#informes-solapa-anual')}`;
    const periodo = await pc.inputValue('#informes-periodo');
    const avisos = plano(await pc.locator('#informes-avisos').innerText());
    // Los Excel de los casos, en un .zip (como en el celular), con el Acumulado de mas: ese no se usa.
    await pc.setInputFiles('#informes-casos-input', { name: 'Octubre.zip', mimeType: 'application/zip', buffer: await zipCon({ 'semana/Reporte de lecturas por Cuenta_20260920-1234567890.xlsx': excelDeUnCaso(), 'semana/Acumulado.xlsx': excelDeInformes() }) });
    await pc.waitForSelector('#informes-casos-detalle', { timeout: 30000 });
    const casos = plano(await pc.locator('#informes-casos-detalle').innerText());
    await pc.fill('#informes-elaborado', 'Prueba Supervisor');
    const antes = plano(await pc.locator('#informes-elegidos').innerText());
    await pc.uncheck('#informes-lector-1');
    const elegidos = plano(await pc.locator('#informes-elegidos').innerText());
    const aMedias = await pc.locator('#informes-todos').evaluate((el) => (el as HTMLInputElement).indeterminate);
    let bajadas = 0;
    const contar = (): void => {
      bajadas += 1;
    };
    pc.on('download', contar);
    await pc.click('#informes-generar');
    await pc.waitForSelector('#informes-zip:not([disabled])', { timeout: 30000 });
    await pc.waitForTimeout(500);
    pc.off('download', contar);
    const fuera = plano(await pc.locator('#informes-lista tbody tr').nth(1).innerText());
    // Lo generado queda abajo, en "Generados antes" (solo en este navegador): el periodo, los lectores y sus casos.
    const antesBolson = plano(await pc.locator('#informes-anteriores li').first().innerText());
    // El resumen en PDF (el usuario, 2026-11-10): el de recien generado y el mismo desde "Generados antes"; sin datos de clientes.
    const pdfBolson = await bajar(() => pc.click('#informes-pdf'));
    const textoBolson = textoDePdf(readFileSync(await pdfBolson.path()));
    const pdfBolsonAntes = await bajar(() => pc.locator('#informes-anteriores li').first().getByRole('button', { name: 'PDF' }).click());
    // El mismo resumen en imagen (el usuario, 2026-11-20): un PNG por hoja, de 1191 x 1684 (una A4 al doble).
    const imagenBolson = await bajar(() => pc.click('#informes-imagen'));
    const pngBolson = readFileSync(await imagenBolson.path());
    const medidasPng = (b: Buffer): string => (b.subarray(1, 4).toString() === 'PNG' ? `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}` : 'no es un PNG');
    const imagenBolsonAntes = await bajar(() => pc.locator('#informes-anteriores li').first().getByRole('button', { name: 'Imagen' }).click());
    if (capturas) await imagenBolson.saveAs(join(capturas, 'resumen-bolson.png'));
    const d = await bajar(() => pc.click('#informes-zip'));
    const suelto = await bajar(() => pc.locator('#informes-lista tbody tr').first().getByRole('button', { name: 'Descargar' }).click());
    const zip = abrirZip(await d.path());
    const words = zip.nombres().sort();
    const word = abrirZip(zip.datos(words[0] ?? '') ?? Buffer.alloc(0));
    // El de Perez Ana: su primer caso (la cuenta 1234567890) con las tablas de su Excel y la lectura del error en amarillo.
    const ana = abrirZip(zip.datos(words[1] ?? '') ?? Buffer.alloc(0)).texto('word/document.xml') ?? '';
    const detalle = ana.slice(ana.indexOf('>3. Detalle<'), ana.indexOf('>4. Observaciones<'));
    const conTablas = detalle.includes('>CLIENTE INVENTADO<') && detalle.includes('w:fill="FFFF00"') && ana.slice(ana.indexOf('>4. Observaciones<')).includes('>texto_adicional<');
    const grafico = word.datos('word/media/grafico.png');
    const elaborado = word.texto('word/document.xml')?.includes('>Prueba Supervisor<') ?? false;
    const logo = word.datos('word/media/logo.jpeg');
    const exportar = await pc.locator('#btn-descargar').count();
    await foto('pc-informes');
    afirmar(solapas === 'Octubre / acumulado 2026', `solapas por defecto: ${solapas}`);
    afirmar(periodo === '21-09 al 24-09', `las fechas del nombre: "${periodo}"`);
    afirmar(/hay 1 fila que no se contó, porque no se entiende su mes \(«xx»\)/.test(avisos), `el aviso de la solapa anual: ${avisos}`);
    afirmar(/21-09 al 24-09/.test(antesBolson) && /2 lectores/.test(antesBolson) && /casos/.test(antesBolson) && /Prueba Supervisor/.test(antesBolson), `lo generado antes (bolsón): ${antesBolson.slice(0, 300)}`);
    afirmar(pdfBolson.suggestedFilename() === 'Resumen_Errores_Bolson_21-09 al 24-09.pdf' && pdfBolsonAntes.suggestedFilename() === pdfBolson.suggestedFilename(), `el resumen en PDF (bolsón) se llama "${pdfBolson.suggestedFilename()}" / "${pdfBolsonAntes.suggestedFilename()}"`);
    afirmar(/Resumen de errores de bolsón/.test(textoBolson) && /Casos por tipo de multa/.test(textoBolson) && /Casos por lector/.test(textoBolson) && /Prueba Supervisor/.test(textoBolson) && /P[eé]rez Ana/i.test(textoBolson), `el resumen en PDF (bolsón) dice: ${textoBolson.slice(0, 300)}`);
    afirmar(!/1234567890|CALLE FALSA|CLIENTE INVENTADO/i.test(textoBolson), 'el resumen en PDF (bolsón) tiene datos de clientes');
    afirmar(
      imagenBolson.suggestedFilename() === 'Resumen_Errores_Bolson_21-09 al 24-09.png' && medidasPng(pngBolson) === '1191x1684' && imagenBolsonAntes.suggestedFilename() === imagenBolson.suggestedFilename(),
      `el resumen en imagen (bolsón): "${imagenBolson.suggestedFilename()}", ${medidasPng(pngBolson)}; desde los generados antes: "${imagenBolsonAntes.suggestedFilename()}"`,
    );
    afirmar(/Octubre\.zip · 1 Excel de un caso · 1 de 4 casos con su Excel/.test(casos), `los Excel de los casos: ${casos}`);
    afirmar(conTablas, 'el Word de Perez Ana no trae las tablas de su caso (o sin el amarillo)');
    afirmar(antes === '3 de 3 elegidos' && elegidos === '2 de 3 elegidos' && aMedias, `elegidos: ${antes} -> ${elegidos}${aMedias ? '' : ' (la casilla de todos no quedó a medias)'}`);
    afirmar(bajadas === 0, `Generar bajó ${bajadas} archivos solo`);
    afirmar(/No elegido/.test(fuera), `el desmarcado dice "${fuera}"`);
    afirmar(d.suggestedFilename() === 'Errores_Bolson_21-09 al 24-09.zip' && words.join(',') === 'Gomez_Luis_Errores_Bolson_21-09 al 24-09.docx,Perez_Ana_Errores_Bolson_21-09 al 24-09.docx', `bajó ${d.suggestedFilename()}: ${words.join(', ')}`);
    afirmar(suelto.suggestedFilename() === 'Gomez_Luis_Errores_Bolson_21-09 al 24-09.docx', `el Word suelto: ${suelto.suggestedFilename()}`);
    afirmar(grafico && grafico.subarray(1, 4).toString() === 'PNG', 'el Word no trae el gráfico');
    afirmar(logo && logo[0] === 0xff && logo[1] === 0xd8, 'el Word no trae el logo');
    afirmar(elaborado, 'el Word no dice quién lo elaboró');
    afirmar(!exportar, 'Descargar a la vista: Informes no tiene tabla para descargar');
    return `2 de 3 lectores elegidos: ${words.length} Word en ${d.suggestedFilename()} (sin bajar nada al generar) y uno suelto, con el logo, Elaborado por y las tablas del caso del .zip; sin Descargar arriba`;
  });
  await probar('Auditorías internas: un Word por auditoría, como el ejemplo', async () => {
    afirmar(await hay('auditoria'), 'no está la pestaña Auditorías internas');
    await ir('auditoria');
    const panel = pc.locator('#panel-auditoria');
    afirmar(/no se sube a ningún servidor/.test(plano(await panel.locator('#auditoria-privacidad').innerText())), 'falta el aviso de privacidad');
    await pc.setInputFiles('#auditoria-archivo', { name: 'Auditorias_Internas_Octubre.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: excelDeAuditorias() });
    await pc.waitForSelector('#auditoria-lista', { timeout: 30000 });
    // El auditor de cada ruta (el usuario, 2026-12-10: "ES IMPORTANTE"): el de Ana sale del Excel, escrito, sin campo; el
    // de Gomez falta y no se puede generar hasta escribirlo en su fila de la lista.
    const auditorDeAna = plano(await pc.locator('#auditoria-auditor-1').innerText());
    const sinAuditor = await pc.locator('#auditoria-generar').isDisabled();
    const faltaAuditor = plano(await panel.innerText()).includes('El Excel no dice quién auditó una ruta');
    await pc.fill('#auditoria-auditor-0', 'Lopez Carla');
    await pc.waitForSelector('#auditoria-generar:not([disabled])', { timeout: 30000 });
    const solapa = await pc.inputValue('#auditoria-solapa');
    // El periodo, el rango y el maximo, solos (el usuario, 2026-12-24): sin campos para escribirlos.
    const campos = await pc.locator('#auditoria-periodo, #auditoria-rango, #auditoria-maximo, #auditoria-auditor').count();
    const periodo = `${plano(await pc.locator('#auditoria-informe').innerText())}${campos ? ` (con ${campos} campos)` : ''}`;
    const elegidas = plano(await pc.locator('#auditoria-elegidas').innerText());
    // Las fotos (el usuario, 2026-10-20: "que no haya nada manual"): un .zip como el de OneDrive, con el caso en el nombre
    // de cada foto, como las suyas (capturas de la pagina como fotos). Ana: tres medidores (uno con -A y -B, uno con antes
    // y despues); Gomez: dos; y uno de una ruta que no esta en la solapa.
    const png = await pc.screenshot({ clip: { x: 0, y: 0, width: 60, height: 80 } });
    const fotosZip = await zipCon({
      'Octubre/132000/Ruta 132000 sec 500 cuenta 11 no inf 40-47 caja baja-A.png': png,
      'Octubre/132000/Ruta 132000 sec 500 cuenta 11 no inf 40-47 caja baja-B.png': png,
      'Octubre/132000/Ruta 132000 sec 700 cuenta 12 no inf 40 informar 45-Antes.png': png,
      'Octubre/132000/Ruta 132000 sec 700 cuenta 12 no inf 40, informar 45-Despues.png': png,
      'Octubre/132000/Ruta 132000 sec 900 cuenta 14 no informa 40 informar 45.png': png,
      'Octubre/140000/Ruta 140000 sec 10 cuenta 15 mal inf 31 va 32 persianas entreabiertas.png': png,
      'Octubre/140000/Ruta 140000 sec 20 cuenta 16 31 mal inf.png': png,
      'Octubre/999999/Ruta 999999 sec 1 cuenta 13 no inf 24.png': png,
    });
    await pc.setInputFiles('#auditoria-fotos-zip-input', { name: 'Auditorias Octubre.zip', mimeType: 'application/zip', buffer: fotosZip });
    await pc.waitForSelector('#auditoria-fotos-detalle', { timeout: 20000 });
    const detalleFotos = plano(await pc.locator('#auditoria-fotos-detalle').innerText());
    const avisosFotos = plano(await pc.locator('#auditoria-fotos-avisos').textContent());
    let bajadas = 0;
    const contar = (): void => {
      bajadas += 1;
    };
    pc.on('download', contar);
    await pc.click('#auditoria-generar');
    await pc.waitForSelector('#auditoria-zip:not([disabled])', { timeout: 30000 });
    await pc.waitForTimeout(500);
    pc.off('download', contar);
    const antesAuditoria = plano(await pc.locator('#auditoria-anteriores li').first().innerText());
    const pdfAuditoria = await bajar(() => pc.click('#auditoria-pdf'));
    const textoAuditoria = textoDePdf(readFileSync(await pdfAuditoria.path()));
    const imagenAuditoria = await bajar(() => pc.click('#auditoria-imagen'));
    const pngAuditoria = readFileSync(await imagenAuditoria.path());
    if (capturas) await imagenAuditoria.saveAs(join(capturas, 'resumen-auditorias.png'));
    const d = await bajar(() => pc.click('#auditoria-zip'));
    const zip = abrirZip(await d.path());
    const words = zip.nombres().sort();
    const word = abrirZip(zip.datos('Perez_Ana_Auditoria_Interna_Ruta_132000_28-09-2026.docx') ?? Buffer.alloc(0));
    const texto = (word.texto('word/document.xml') ?? '').replace(/<[^>]+>/g, '');
    const textoGomez = (abrirZip(zip.datos('Gomez_Luis_Auditoria_Interna_Ruta_140000_21-09-2026.docx') ?? Buffer.alloc(0)).texto('word/document.xml') ?? '').replace(/<[^>]+>/g, '');
    const logo = word.datos('word/media/logo.jpeg');
    await foto('pc-auditoria');
    // De entrada, la solapa mensual mas reciente con auditorias ("Nov int 26" esta vacia), y el periodo de su nombre.
    afirmar(solapa === 'Oct int 26' && periodo === 'Período OCTUBRE, del 16-09 al 15-10 · máximo permitido por el cliente 1% · auditor de cada fila del Excel', `${solapa}: ${periodo}`);
    afirmar(elegidas === '2 de 2 elegidas', `elegidas: ${elegidas}`);
    afirmar(auditorDeAna === 'Martinez Jorge' && sinAuditor && faltaAuditor, `el auditor: Ana "${auditorDeAna}", sin el de Gomez ${sinAuditor ? 'no se genera' : 'se genera igual'}${faltaAuditor ? '' : ' (y no dice que falta)'}`);
    afirmar(texto.includes('Auditor: Martinez Jorge') && textoGomez.includes('Auditor: Lopez Carla'), 'los Word no dicen quién auditó cada ruta');
    afirmar(/auditaron Lopez Carla y Martinez Jorge/.test(antesAuditoria), `lo generado antes no dice los auditores: ${antesAuditoria.slice(0, 300)}`);
    afirmar(/Rutas por auditor/.test(textoAuditoria) && textoAuditoria.includes('Martinez Jorge') && textoAuditoria.includes('Lopez Carla'), 'el resumen en PDF no dice quién auditó cada ruta');
    afirmar(/2 auditorías/.test(antesAuditoria) && /Oct int 26 · OCTUBRE/.test(antesAuditoria) && /excedida/.test(antesAuditoria), `lo generado antes (auditorías): ${antesAuditoria.slice(0, 300)}`);
    afirmar(pdfAuditoria.suggestedFilename() === 'Resumen_Auditorias_Internas_.pdf', `el resumen en PDF (auditorías) se llama "${pdfAuditoria.suggestedFilename()}"`);
    afirmar(
      imagenAuditoria.suggestedFilename() === 'Resumen_Auditorias_Internas_.png' && pngAuditoria.subarray(1, 4).toString() === 'PNG' && pngAuditoria.readUInt32BE(16) === 1191,
      `el resumen en imagen (auditorías): "${imagenAuditoria.suggestedFilename()}"`,
    );
    afirmar(/Resumen de auditorías internas/.test(textoAuditoria) && /P[eé]rez Ana/i.test(textoAuditoria) && /132000/.test(textoAuditoria) && textoAuditoria.includes('28/09/2026') && textoAuditoria.includes('1,50%') && /Errores por tipo/.test(textoAuditoria), `el resumen en PDF (auditorías) dice: ${textoAuditoria.slice(0, 300)}`);
    afirmar(bajadas === 0, `Generar bajó ${bajadas} archivos solo`);
    afirmar(
      d.suggestedFilename() === 'Auditorias_Internas_Octubre.zip' && words.join(',') === 'Gomez_Luis_Auditoria_Interna_Ruta_140000_21-09-2026.docx,Perez_Ana_Auditoria_Interna_Ruta_132000_28-09-2026.docx',
      `bajó ${d.suggestedFilename()}: ${words.join(', ')}`,
    );
    afirmar(/AUDITORIAS INTERNAS PERIODO OCTUBRE/.test(texto) && /Porcentaje obtenido: 1,50%/.test(texto) && /Resultado EXCEDIDO/.test(texto) && /ERROR 3/.test(texto), `el Word dice: ${texto.slice(0, 200)}`);
    afirmar(logo && logo[0] === 0xff && logo[1] === 0xd8, 'el Word no trae el logo');
    // Con las fotos: una hoja por medidor, completa (secuencia, cuenta, ordenativos, Detalle, fotos en JPEG y Observaciones).
    afirmar(detalleFotos === 'Auditorias Octubre.zip · 8 fotos · 6 medidores · de 2 auditorías', `las fotos: ${detalleFotos}`);
    afirmar(/^1 cosa para revisar/.test(avisosFotos) && /Ruta 999999: hay fotos de 1 medidor pero la ruta no está en la solapa/.test(avisosFotos), `los avisos de las fotos: ${avisosFotos}`);
    const fotosWord = word.nombres().filter((n) => n.startsWith('word/media/foto-')).sort();
    const foto1 = word.datos('word/media/foto-1-1.jpeg');
    afirmar(fotosWord.join(',') === 'word/media/foto-1-1.jpeg,word/media/foto-1-2.jpeg,word/media/foto-2-1.jpeg,word/media/foto-2-2.jpeg,word/media/foto-3-1.jpeg' && foto1?.[0] === 0xff && foto1[1] === 0xd8, `las fotos del Word: ${fotosWord.join(', ')}`);
    afirmar(
      /Nº Secuencia medidor500N° Cuenta11Tipo de errorOmisiónOrdenativo\/s40-47DetalleNo informa 40 y 47: caja baja\./.test(texto) &&
        /Ordenativo\/s40-45DetalleNo informa 40[^.]*\. Se colocó etiqueta de aviso \(45\)\.Foto:\s*Observaciones: Fotos del antes y después de la corrección\./.test(texto) &&
        /OMISIÓN DE ORDENATIVOS \(3\)/.test(texto) &&
        !/ERROR 4/.test(texto),
      `las hojas de los errores: ${texto.slice(texto.indexOf('DETALLE'), texto.indexOf('DETALLE') + 400)}`,
    );
    // Otra solapa elegida a mano: el periodo sale de su nombre.
    await pc.selectOption('#auditoria-solapa', 'Sep int 26');
    await pc.waitForFunction(() => document.querySelector('#auditoria-informe')?.textContent?.includes('SEPTIEMBRE'), null, { timeout: 20000 }).catch(() => {});
    const otra = plano(await pc.locator('#auditoria-informe').innerText()).replace(/ · máximo.*/, '');
    const deSeptiembre = plano(await pc.locator('#auditoria-elegidas').innerText());
    afirmar(otra === 'Período SEPTIEMBRE, del 16-08 al 15-09' && /^1 de 1/.test(deSeptiembre), `con "Sep int 26": ${otra}, ${deSeptiembre}`);
    return `${solapa} de entrada: ${periodo}; ${words.length} Word en ${d.suggestedFilename()} (sin bajar nada al generar), con ${fotosWord.length} fotos en el de Ana; a mano "Sep int 26": ${otra}`;
  });

  // Revision de pantallas (2026-11-26): sin la onda de MUI, con Tab no se veia el foco en 25 de 40 pasos.
  await probar('PC: con el teclado se ve dónde está el foco', async () => {
    await pc.keyboard.press('Escape');
    await pc.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    const vistos: string[] = [];
    const sinMarca: string[] = [];
    for (let i = 0; i < 14; i++) {
      await pc.keyboard.press('Tab');
      const f = await pc.evaluate(() => {
        const e = document.activeElement as HTMLElement | null;
        if (!e || e === document.body) return null;
        const s = getComputedStyle(e);
        return {
          nombre: (e.getAttribute('aria-label') || e.innerText || e.tagName).trim().split('\n')[0]!.slice(0, 24),
          campo: /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName),
          marca: s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0,
        };
      });
      // Los campos de texto marcan el foco con su borde.
      if (!f || f.campo) continue;
      vistos.push(f.nombre);
      if (!f.marca) sinMarca.push(f.nombre);
    }
    await pc.keyboard.press('Escape');
    afirmar(vistos.length >= 5 && !sinMarca.length, `sin marca: ${sinMarca.join(', ')} (de ${vistos.length}: ${vistos.join(', ')})`);
    return `${vistos.length} pasos con marca: ${vistos.slice(0, 6).join(', ')}…`;
  });
  // ---------------- celular ----------------
  const ctxCel = await contexto({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    geolocation: AQUI,
    permissions: ['geolocation'],
  });
  const cel = await abrir(ctxCel, 'celular');
  const c = ayudantes(cel);
  const abajo = 'nav[aria-label="Pestañas"]';
  const tarjeta = (i = 0) => cel.locator('#table-scroll article').nth(i);
  /** La hoja (o el menu) que esta abierta. */
  const hoja = () => cel.locator('[role="dialog"]:visible');
  await probar('Celular: barra de abajo', async () => {
    const t = (await cel.locator(`${abajo} [data-tab]`).allInnerTexts()).map(plano);
    afirmar(t[0] === 'Mapa' && t.at(-1) === 'Más', t.join(', '));
    // Las pestanas que no se usaban se borraron (2026-12-20 y 2026-12-21).
    afirmar(!t.includes('Cierres con I') && !t.includes('Errores') && !t.includes('Multas'), t.join(', '));
    return t.join(' | ');
  });
  await probar('Celular: fecha de los datos', async () => {
    const t = plano(await c.texto('#datos-al'));
    afirmar(/Datos al/.test(t), `dice: ${t}`);
    return t;
  });
  await probar('Celular: la tarjeta dice dónde está el medidor', async () => {
    await cel.locator('#vista-bar button:has-text("Lista")').tap();
    await cel.waitForTimeout(1200);
    // Con la vista de consulta: la direccion con las entre calles ("e/ ...") y abajo la ruta.
    const textos = (await cel.locator('#table-scroll article').allInnerTexts()).map(plano);
    const conEntre = textos.find((x) => / e\/ /.test(x)) ?? '';
    afirmar(textos.length > 0 && !!conEntre && /Ruta \d+/.test(conEntre), `tarjetas: ${textos.slice(0, 2).join(' | ')}`);
    return conEntre.slice(0, 90);
  });
  await probar('Celular: ficha y últimos consultados', async () => {
    await cel.locator('#vista-bar button:has-text("Lista")').tap();
    await cel.waitForTimeout(1200);
    await tarjeta().tap();
    await cel.locator('#detail').getByText('Datos principales').waitFor({ timeout: 20000 });
    const titulo = plano((await cel.locator('#detail').innerText()).split('\n').slice(0, 2).join(' '));
    await cel.goBack();
    await cel.waitForTimeout(500);
    await cel.locator('#global-search').tap();
    await cel.locator('#sugerencias [role="option"]').first().waitFor({ timeout: 5000 });
    const primero = plano(await cel.locator('#sugerencias [role="option"]').first().innerText());
    await c.foto('celular-recientes');
    // Elegido apenas se escribio algo: la ficha no se cierra sola cuando se aplica lo escrito (300 ms despues).
    await cel.keyboard.type('1');
    await cel.locator('#sugerencia-0').dispatchEvent('mousedown');
    await cel.waitForTimeout(1000);
    const sigueAbierta = await cel.locator('#detail').getByText('Datos principales').isVisible();
    if (sigueAbierta) await cel.goBack();
    await cel.locator('#global-search').fill('');
    await cel.waitForTimeout(1000);
    await cel.keyboard.press('Escape');
    await cel.locator('#global-search').blur();
    afirmar(sigueAbierta, 'la ficha abierta desde los últimos consultados se cerró sola');
    const numeroAbierto = titulo.match(/\d{5,}/)?.[0] ?? '';
    afirmar(numeroAbierto && primero.includes(numeroAbierto), `abrí ${titulo}, el primero de la lista es ${primero}`);
    return `${titulo} quedó primero`;
  });
  await probar('Celular: ficha de una ruta', async () => {
    await tarjeta(1).tap();
    await cel.locator('#ficha-ver-ruta').tap();
    const medidores = cel.locator('#detail button[aria-expanded]', { hasText: /^Medidores/i });
    await cel.locator('#detail .route-rows .ruta-medidor, #detail button[aria-expanded]').first().waitFor({ timeout: 30000 });
    await cel.waitForTimeout(1200);
    await c.foto('celular-ficha-ruta-cerrada');
    // Con la vista de consulta, la lista de medidores va directo (sin desplegable ni el avance del dia).
    if ((await medidores.count()) && (await medidores.getAttribute('aria-expanded')) !== 'true') await medidores.tap();
    await cel.waitForTimeout(800);
    const t = (await cel.locator('#detail').innerText()).split('\n').map(plano);
    const titulo = `${t[0]} ${t[1]}`;
    const n = await cel.locator('#detail .route-rows .ruta-medidor').count();
    const avance = t.find((x) => /leído/.test(x)) ?? `${n} medidores`;
    const buscador = await cel.locator('#ruta-buscar').isVisible();
    await c.foto('celular-ficha-ruta');
    // Tocar un medidor de la lista lo marca en el mapa: la ficha se baja para ver el mapa (pasa de la Lista al mapa) y
    // "Volver a la ruta" la sube como estaba, con la fila marcada.
    await cel.locator('#detail .route-rows .marcar-medidor').nth(2).tap();
    await cel.waitForTimeout(900);
    const bajada = !(await cel.locator('#detail').isVisible());
    const volver = cel.locator('#volver-a-la-ficha');
    const textoVolver = plano(await volver.innerText().catch(() => ''));
    const mapaVisible = await cel.locator('canvas.mapa-lienzo').isVisible();
    await c.foto('celular-ruta-medidor-marcado');
    // A los costados, el anterior y el siguiente: se recorre la ruta sin subir la ficha.
    const flechas = (await cel.locator('#nav-anterior').count()) + (await cel.locator('#nav-siguiente').count());
    const vistaCel = (): Promise<{ lat: number; lng: number }> => cel.evaluate(() => JSON.parse(localStorage.getItem('visualizador.mapa') ?? '{}').view);
    const antesSiguiente = await vistaCel();
    await cel.locator('#nav-siguiente').tap();
    await cel.waitForTimeout(700);
    const textoSiguiente = plano(await volver.innerText().catch(() => ''));
    const despuesSiguiente = await vistaCel();
    const sigueBajada = !(await cel.locator('#detail').isVisible());
    await volver.tap();
    await cel.waitForTimeout(600);
    const subida = await cel.locator('#detail').isVisible();
    const marcadas = await cel.locator('#detail .ruta-medidor[data-marcado]').count();
    // "El más cercano a mí" (solo en el celular): con el lector parado donde esta el primer medidor que se toco, marca
    // ese (y no el siguiente, que es el que quedo marcado).
    const filaTocada = await cel.locator('#detail .ruta-medidor').nth(2).getAttribute('id');
    await cel.context().setGeolocation({ latitude: antesSiguiente.lat, longitude: antesSiguiente.lng });
    await cel.locator('#ruta-cercano').tap();
    await cel.waitForFunction(() => /El más cercano/.test(document.querySelector('[role="status"][aria-live]')?.textContent ?? ''), null, { timeout: 10000 });
    const avisoCercano = plano(await cel.locator('[role="status"][aria-live]').innerText());
    await cel.waitForTimeout(500);
    const textoCercano = plano(await volver.innerText().catch(() => ''));
    await c.foto('celular-ruta-el-mas-cercano');
    await volver.tap();
    await cel.waitForTimeout(600);
    const filaCercana = await cel.locator('#detail .ruta-medidor[data-marcado]').getAttribute('id');
    await cel.context().setGeolocation(AQUI);
    await cel.goBack();
    await cel.waitForTimeout(400);
    // Las pruebas que siguen son de la Lista.
    await cel.locator('#vista-bar button:has-text("Lista")').first().tap();
    await cel.waitForTimeout(800);
    afirmar(/^Ruta \d+/i.test(titulo) && /leído|medidor/.test(avance) && n > 0 && buscador, `${titulo}: ${avance}; buscador ${buscador}`);
    afirmar(bajada && mapaVisible && /^Ruta \d+ · \d+ de \d+$/.test(textoVolver), `tocando un medidor: ficha bajada ${bajada}, mapa ${mapaVisible}, botón "${textoVolver}"`);
    const enRuta = (t: string): number => Number(t.match(/· (\d+) de/)?.[1] ?? NaN);
    afirmar(flechas === 2 && enRuta(textoSiguiente) === enRuta(textoVolver) + 1 && sigueBajada, `flechas ${flechas}; con ▶: "${textoVolver}" -> "${textoSiguiente}", ficha bajada ${sigueBajada}`);
    afirmar(despuesSiguiente.lat !== antesSiguiente.lat || despuesSiguiente.lng !== antesSiguiente.lng, 'con ▶ el mapa no se movió');
    afirmar(subida && marcadas === 1, `"Volver a la ruta": ficha ${subida}, filas marcadas ${marcadas}`);
    afirmar(
      filaCercana === filaTocada && textoCercano === textoVolver && /^El más cercano: secuencia \S+, a [0-4] m\.$/.test(avisoCercano),
      `el más cercano: ${filaCercana} (esperaba ${filaTocada}); botón "${textoCercano}"; "${avisoCercano}"`,
    );
    return `${titulo}: ${avance}; tocando un medidor, la ficha se baja y el mapa lo marca; ◀ "${textoVolver}" ▶ pasa a "${textoSiguiente}" y lo sube; "${avisoCercano}"`;
  });
  await probar('Celular: filtrar la Lista por una columna', async () => {
    const antes = await c.filas();
    await cel.locator('#lista-columnas button', { hasText: 'Localidad' }).first().tap();
    const valores = hoja().locator('[role="group"][aria-label="Valores de Localidad"] label');
    await valores.first().waitFor({ timeout: 20000 });
    const casilla = valores.filter({ hasNotText: '(vacío)' }).first();
    const valor = plano(await casilla.innerText()).replace(/\s*[\d.]+$/, '');
    await casilla.tap();
    await cel.waitForTimeout(1500);
    await c.foto('celular-filtro-columna');
    await hoja().getByRole('button', { name: 'Listo' }).tap();
    await cel.waitForTimeout(500);
    const despues = await c.filas();
    const ficha = plano(await cel.locator('#lista-columnas button[aria-pressed="true"]').first().innerText().catch(() => ''));
    afirmar(despues > 0 && despues < antes, `de ${antes} quedaron ${despues}`);
    afirmar(ficha.includes(valor), `la ficha dice: ${ficha}`);
    return `${ficha}: ${despues.toLocaleString('es-AR')} de ${antes.toLocaleString('es-AR')}`;
  });
  /** Quita la busqueda y los filtros con "Quitar todos" de su franja (el menu ya no tiene "Limpiar": el usuario, 2026-10-07). */
  const limpiarCel = async () => {
    const quitar = cel.locator('#btn-quitar-filtros');
    if (await quitar.isVisible().catch(() => false)) await quitar.tap();
    await cel.waitForTimeout(800);
  };
  await probar('Celular: fecha de lectura en la Lista', async () => {
    await limpiarCel();
    const antes = await c.filas();
    // Una base vieja (la de prueba, o la real sin cargar hace dias) no tiene lecturas de los ultimos 7 dias:
    // se prueba el periodo siguiente hasta encontrar uno con lecturas, y la ficha tiene que decir el elegido.
    let n = 0;
    let ficha = '';
    let elegido = '';
    for (const p of ['Últimos 7 días', 'Este mes', 'Mes pasado']) {
      await cel.locator('#lista-columnas button', { hasText: /Fecha de lectura|últimos 7 días|este mes/i }).first().tap();
      const periodo = hoja().locator('select[aria-label="Período"]');
      await periodo.waitFor({ timeout: 20000 });
      await periodo.selectOption({ label: p });
      await cel.waitForTimeout(1500);
      if (!elegido) await c.foto('celular-fecha-columna');
      await hoja().getByRole('button', { name: 'Listo' }).tap();
      await cel.waitForTimeout(500);
      n = await c.filas();
      ficha = plano(await cel.locator('#lista-columnas button[aria-pressed="true"]').first().innerText().catch(() => ''));
      elegido = p;
      if (n > 0) break;
    }
    await limpiarCel();
    afirmar(n > 0 && n < antes && ficha.toLowerCase().includes(elegido.toLowerCase()), `${ficha}: ${n} de ${antes}`);
    return `${ficha}: ${n.toLocaleString('es-AR')}`;
  });
  await probar('Celular: ordenar la Lista', async () => {
    await cel.locator('#lista-columnas button').first().tap();
    await hoja().getByText('Dirección', { exact: true }).first().waitFor({ timeout: 5000 });
    // El renglon de Direccion (el mas adentro que tiene el nombre y los botones): Z -> A.
    const fila = hoja().locator('div', { has: cel.locator('span', { hasText: /^Dirección$/ }) }).filter({ has: cel.locator('button') }).last();
    await fila.locator('button').nth(1).tap();
    await cel.waitForTimeout(1200);
    if (await hoja().count()) await cel.goBack();
    await cel.waitForTimeout(400);
    const ficha = plano(await cel.locator('#lista-columnas button').first().innerText());
    await c.foto('celular-orden');
    await limpiarCel();
    afirmar(/Dirección/.test(ficha), `la ficha dice: ${ficha}`);
    return ficha;
  });
  await probar('Celular: Cerca mío', async () => {
    await cel.locator('#vista-bar button:has-text("Mapa")').first().tap();
    await cel.waitForTimeout(800);
    await cel.locator('button:has-text("Cerca mío")').first().tap();
    const lista = cel.locator('.cerca');
    await lista.locator('button').first().waitFor({ timeout: 30000 });
    const n = await lista.locator('button').count();
    const nota = plano((await lista.innerText()).split('\n')[0]);
    await c.foto('celular-cerca');
    await cel.goBack();
    afirmar(n > 0, nota);
    return `${n} cerca · ${nota}`;
  });
  await probar('Celular: unas coordenadas pegadas', async () => {
    // Las mismas de "Cerca mío" (el usuario, 2026-12-18): el punto en el mapa, su ventanita abajo a lo ancho y
    // "Medidores cerca", la lista desde ese punto (sin pedir la ubicación).
    await cel.locator('#global-search').fill(AQUI_TEXTO);
    await cel.locator('#global-search').press('Enter');
    const vent = cel.locator('.mapa-vent:visible');
    await vent.getByText('Punto buscado').waitFor({ timeout: 30000 });
    await vent.getByRole('button', { name: 'Medidores cerca' }).waitFor({ timeout: 30000 });
    const caja = (await vent.boundingBox())!;
    const ventanita = plano(await vent.innerText());
    // Sin filtrar: los medidores de alrededor se ven (antes de esta prueba se entro en una ruta, desde su ficha, que
    // dejaba el mapa mostrando solo los de esa ruta: "0 en pantalla").
    const conMedidores = await cel
      .waitForFunction(() => /^[1-9][\d.]* en pantalla/.test(document.querySelector('.mapa-pie-info')?.textContent ?? ''), null, { timeout: 30000 })
      .then(() => true, () => false);
    const pie = plano(await c.texto('.mapa-pie-info'));
    await c.foto('celular-punto-pegado');
    await vent.getByRole('button', { name: 'Medidores cerca' }).tap();
    const lista = hoja().locator('.cerca');
    await lista.locator('button').first().waitFor({ timeout: 30000 });
    const titulo = plano(await hoja().locator('strong').first().innerText());
    const n = await lista.locator('button').count();
    await cel.goBack();
    await cel.waitForTimeout(400);
    await cel.locator('#global-search').fill('');
    await cel.locator('#global-search').press('Enter');
    await cel.waitForFunction(() => !document.querySelector<HTMLElement>('canvas.mapa-lienzo')?.dataset['punto'], null, { timeout: 10000 });
    afirmar(caja.width > 330 && caja.y + caja.height <= 844, `la ventanita mide ${Math.round(caja.width)} px y llega a ${Math.round(caja.y + caja.height)}`);
    afirmar(ventanita.startsWith(`${AQUI.latitude.toFixed(5)}, ${AQUI.longitude.toFixed(5)}`) && /El medidor más cercano/.test(ventanita), `la ventanita: ${ventanita}`);
    afirmar(conMedidores, `alrededor del punto, el pie dice ${pie}`);
    afirmar(titulo === 'Cerca del punto' && n > 0, `la hoja "${titulo}" con ${n} medidores`);
    return `${ventanita.slice(0, 90)}…; ${pie}; "${titulo}": ${n} medidores`;
  });
  // Android con letra grande o "tamano de pantalla" deja 280 a 320 px: Filtros quedaba afuera (revision de pantallas, 2026-11-26).
  await probar('Celular de 320 y 280 px: Filtros entra en la pantalla', async () => {
    const medidas: string[] = [];
    try {
      for (const ancho of [320, 280]) {
        await cel.setViewportSize({ width: ancho, height: 640 });
        await cel.waitForTimeout(600);
        const b = await cel.locator('#vista-bar button:has-text("Filtros")').first().boundingBox();
        const pagina = await cel.evaluate(() => document.documentElement.scrollWidth);
        afirmar(b && b.x >= 0 && b.x + b.width <= ancho + 0.5 && pagina <= ancho, `en ${ancho} px Filtros va de ${b?.x} a ${b ? b.x + b.width : '?'}; la página mide ${pagina}`);
        medidas.push(`${ancho} px: hasta ${Math.round(b!.x + b!.width)}`);
      }
      await c.foto('celular-280');
    } finally {
      await cel.setViewportSize({ width: 390, height: 844 });
    }
    return medidas.join(' · ');
  });
  // Acostado (o la PC con zoom alto) las barras fijas ocupaban 290 de 360 px y el mapa quedaba en 149 (revision de pantallas, 2026-11-26).
  await probar('Celular acostado (640 x 360): las barras se achican y el mapa tiene lugar', async () => {
    try {
      await cel.setViewportSize({ width: 640, height: 360 });
      await cel.waitForTimeout(600);
      const mapa = (await cel.locator('.mapa').first().boundingBox())?.height ?? 0;
      const abajo = (await cel.locator('nav[aria-label="Pestañas"]').boundingBox())?.height ?? 0;
      const nombres = plano(await cel.locator('nav[aria-label="Pestañas"] [data-tab="mapa"]').getAttribute('aria-label').catch(() => '')) || plano(await cel.locator('nav[aria-label="Pestañas"] [data-tab="mapa"]').textContent());
      // Los botones de la derecha no se pisan con el de pantalla completa (antes se tapaban).
      const arriba = await cel.locator('.mapa-pantalla').first().boundingBox();
      const primero = await cel.locator('.mapa-controles > :visible').first().boundingBox();
      const pisados = !!arriba && !!primero && (await cel.locator('.mapa-pantalla').first().isVisible()) && primero.y < arriba.y + arriba.height;
      await c.foto('celular-acostado');
      afirmar(!pisados, `los botones del mapa se pisan: pantalla completa hasta ${arriba ? Math.round(arriba.y + arriba.height) : '?'}, el siguiente desde ${primero ? Math.round(primero.y) : '?'}`);
      afirmar(mapa >= 190 && abajo <= 46 && /Mapa/.test(nombres), `mapa de ${Math.round(mapa)} px, barra de abajo de ${Math.round(abajo)} px, nombre: ${nombres}`);
      return `mapa de ${Math.round(mapa)} px (antes 149), barra de abajo de ${Math.round(abajo)} px`;
    } finally {
      await cel.setViewportSize({ width: 390, height: 844 });
    }
  });
} catch (err) {
  resultados.push({ ok: false, nombre: 'La prueba no pudo seguir', detalle: String((err as Error | null)?.message ?? err).split('\n')[0] });
} finally {
  await navegador?.close().catch(() => {});
  servidor.kill();
}

// ---------------- Pagina web (modo prueba) ----------------
if (existsSync(join(raiz, 'dist', 'paquetes', 'manifiesto.json'))) await probarWeb();
else resultados.push({ ok: true, nombre: 'Página web', detalle: 'salteada: faltan los paquetes de prueba (npm run publicar -- --probar)' });

/**
 * La pagina web como la de Firebase, con los paquetes de dist/paquetes y sin
 * Firebase (build --web --prueba, servida por servir-web.ts en un puerto
 * libre). El trabajador que la guarda para abrir sin senal queda bloqueado:
 * sus pedidos no pasarian por el corte de lo que no es local (el fondo del
 * mapa). Abrir sin conexion se prueba a mano (npm run web:probar).
 */
async function probarWeb(): Promise<void> {
  const armado = spawnSync(process.execPath, ['server/herramientas/build.ts', '--web', '--prueba'], { cwd: raiz, encoding: 'utf8' });
  if (armado.status !== 0) {
    resultados.push({ ok: false, nombre: 'Página web: armado', detalle: `${armado.stderr || armado.stdout}`.trim().split('\n')[0] });
    return;
  }
  const puertoWeb = await puertoLibre();
  const baseWeb = `http://127.0.0.1:${puertoWeb}/`;
  const web = spawn(process.execPath, ['server/herramientas/servir-web.ts', '--port', String(puertoWeb)], { cwd: raiz, stdio: 'ignore' });
  let nav: Browser | undefined;
  try {
    for (let i = 0; i < 80; i++) {
      try {
        if ((await fetch(baseWeb)).ok) break;
      } catch {
        /* todavia arrancando */
      }
      await esperar(250);
    }
    const navWeb = await abrirNavegador();
    nav = navWeb;
    /** Los paquetes que pidio cada pagina (para ver que un lector no baje lo de gestion). */
    const pedidos = new Map<Page, string[]>();
    const abrirWeb = async (opts: BrowserContextOptions, nombre: string, busqueda = '') => {
      const ctx = await navWeb.newContext({ locale: 'es-AR', ...opts, serviceWorkers: 'block' });
      await ctx.route('**/*', (r) => (r.request().url().startsWith(baseWeb) ? r.continue() : r.abort()));
      await ctx.route('**/paquetes/mis-rutas.json', (r) => r.fulfill({ json: RUTAS_DE_PRUEBA }));
      const p = await ctx.newPage();
      pedidos.set(p, []);
      p.on('request', (r) => {
        const m = /\/paquetes\/([^/?]+)\.gz/.exec(r.url());
        if (m) pedidos.get(p)!.push(m[1]!);
      });
      p.on('pageerror', (e) => errores.push(`${nombre}: ${e.message}`));
      p.on('console', (m) => {
        if (m.type() === 'error' && !/ERR_FAILED|net::/.test(m.text())) errores.push(`${nombre}: ${m.text()}`);
      });
      await p.goto(baseWeb + busqueda, { waitUntil: 'load' });
      // La franja del Mapa o, un lector, sus rutas (es donde entra).
      await p.waitForSelector(busqueda.startsWith('?rol=lector') ? '#rutas-estado' : '#vista-bar', { timeout: 120000 });
      await p.waitForTimeout(1000);
      return p;
    };
    const pestanasWeb = (p: Page) => p.$$eval('nav[aria-label="Pestañas"] [data-tab]', (bs) => bs.filter((b) => (b as HTMLElement).offsetParent).map((b) => b.getAttribute('aria-label') ?? ''));
    const pcw = await abrirWeb({ viewport: { width: 1440, height: 850 } }, 'Web PC');
    const w = ayudantes(pcw);
    // Los paquetes son los de la base de prueba o los de medidores.db: el codigo con fotos y el medidor salen de lo que haya.
    const conFotos = existsSync(join(raiz, 'dist', 'paquetes', 'fotos-23.gz')) ? '23' : '40';
    /** El numero de un medidor con ordenativos (lo busca la ficha de un supervisor, entre las primeras filas). */
    let medidor = '';
    await probar('Web: arranca con los paquetes publicados', async () => {
      const modo = plano(await w.texto('header .sesion-rol'));
      // El rol (no el mail), a la derecha de todo (el usuario, 2026-10-07; la de prueba no tiene Cerrar sesión).
      const xRol = (await pcw.locator('header .sesion-rol').boundingBox())?.x ?? 0;
      const xTema = (await pcw.locator('#btn-tema').boundingBox())?.x ?? 0;
      await pcw.locator('#vista-bar button:has-text("Lista")').click();
      await pcw.waitForTimeout(1200);
      const n = await w.filas();
      afirmar(modo === 'Modo prueba · Administrador' && xRol > xTema && n > 0, `dice "${modo}" (x ${xRol} vs el tema ${xTema}), ${n} medidores`);
      // La de prueba es del admin (sin ?rol): ve todo, tambien los informes.
      const tabs = await pestanasWeb(pcw);
      // Errores y Multas, ocultas desde el 2026-11-19; los informes siguen.
      afirmar(!tabs.includes('Multas') && !tabs.includes('Errores') && tabs.includes('Auditorías internas') && pedidos.get(pcw)!.includes('gestion'), `admin: ${tabs.join(', ')}; bajó ${pedidos.get(pcw)!.join(', ')}`);
      return `${n.toLocaleString('es-AR')} medidores, sin servidor; admin: ${tabs.join(', ')}`;
    });
    await probar('Web: Cargar reportes lee el reporte crudo (en la de prueba no sube nada)', async () => {
      // Solo el admin y solo en la pagina web (el usuario, 2026-11-19); la subida a Firestore se probo contra el emulador.
      await pcw.click('nav[aria-label="Pestañas"] [data-tab="cargar"]');
      await pcw.setInputFiles('#cargar-archivos', { name: 'Reporte de lecturas por Zona-Contratista_26-11-18.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: excelDeReporte() });
      await pcw.locator('#cargar-leidos tbody tr').first().waitFor({ timeout: 20000 });
      const fila = plano(await pcw.locator('#cargar-leidos tbody tr').first().innerText());
      const deshabilitado = await pcw.locator('#cargar-subir').isDisabled();
      // Dos visitas con lector (la de sin lector no va al historial), del 18/11.
      afirmar(/18\/11\/2026/.test(fila) && /\b2$/.test(fila) && deshabilitado, `fila: ${fila}; subir deshabilitado: ${deshabilitado}`);
      await pcw.click('nav[aria-label="Pestañas"] [data-tab="mapa"]');
      return fila;
    });
    await probar('Web: un supervisor ve todo menos los informes', async () => {
      const sup = await abrirWeb({ viewport: { width: 1440, height: 850 } }, 'Web supervisor', '?rol=supervisor');
      const tabs = await pestanasWeb(sup);
      const sesion = plano(await sup.locator('header .sesion-rol').first().innerText().catch(() => ''));
      const exporta = await sup.locator('#btn-descargar').count();
      const bajo = pedidos.get(sup)!;
      await sup.context().close();
      // Los automatizadores de informes, solo el admin (el usuario, 2026-10-07); lo demas, todo.
      afirmar(tabs.join('|') === 'Mapa|Ordenativos', `pestañas: ${tabs.join(', ')}`);
      afirmar(/Supervisor$/.test(sesion) && exporta > 0 && bajo.includes('gestion'), `arriba "${sesion}"; exportar ${exporta}; bajó ${bajo.join(', ')}`);
      return `${tabs.join(' | ')}; con exportar y lo de gestion`;
    });
    await probar('Web: la ficha de un supervisor trae los ordenativos (de la ficha de gestión)', async () => {
      // Un medidor con ordenativos (sin ninguno, la seccion no va: el usuario, 2026-10-15), entre las primeras filas.
      let texto = '';
      let meses = '';
      let quienSuper = 0;
      for (let i = 0; i < 8 && !/^ORDENATIVOS|^Ordenativos$/m.test(texto); i++) {
        const fila = pcw.locator('#table-scroll [role="row"]:has([role="cell"])').nth(i);
        medidor = /\d{5,}/.exec(await fila.innerText())?.[0] ?? '';
        await fila.click();
        const historial = pcw.locator('#detail button[aria-expanded]', { hasText: /Historial/i });
        await historial.waitFor({ timeout: 30000 });
        // El titulo solo (sin la cuenta) es que todavia carga: si el medidor no tiene ninguno, despues la seccion se va.
        await pcw.locator('#detail button[aria-expanded]', { hasText: /^\s*Ordenativos\s*$/i }).waitFor({ state: 'detached', timeout: 30000 });
        texto = await pcw.locator('#detail').innerText();
        // La pagina web lleva los ultimos 6 meses de historia (el usuario, 2026-11-21) y la ficha lo dice.
        if (!meses) {
          await historial.click();
          meses = plano(await pcw.locator('#visitas-meses').innerText({ timeout: 10000 }).catch(() => ''));
          // Un supervisor si ve quien hizo cada visita.
          quienSuper = await pcw.locator('#detail .ficha-visita-quien').count();
        }
        await pcw.goBack();
        await pcw.waitForTimeout(500);
      }
      const fichas = pedidos.get(pcw)!.filter((x) => /ficha-/.test(x));
      afirmar(/^ORDENATIVOS/m.test(texto) || /^Ordenativos$/m.test(texto), 'la ficha no tiene la sección Ordenativos');
      afirmar(fichas.length > 0 && fichas.every((x) => x.startsWith('gestion-ficha-')), `bajó ${fichas.join(', ')}`);
      afirmar(meses === 'Últimos 6 meses.', `el historial no dice de cuántos meses es: "${meses}"`);
      afirmar(quienSuper > 0, 'el historial no dice quién hizo cada visita');
      return `con Ordenativos, quién leyó y "${meses}"; bajó ${fichas.join(', ')}`;
    });
    await probar('Web: la ficha arma la imagen para pasarle a un lector (PNG)', async () => {
      // Ubicacion y ultimos ordenativos en una imagen (el usuario, 2026-11-25). Aca sin el fondo del mapa (no sale nada).
      await pcw.locator('#table-scroll [role="row"]:has([role="cell"])').first().click();
      await pcw.locator('#ficha-imagen-descargar').waitFor({ timeout: 30000 });
      const copiar = await pcw.locator('#ficha-imagen-copiar').count();
      const d = await w.bajar(() => pcw.locator('#ficha-imagen-descargar').click());
      const png = readFileSync((await d.path())!);
      await pcw.goBack();
      await pcw.waitForTimeout(500);
      const ancho = png.length > 24 ? png.readUInt32BE(16) : 0;
      const alto = png.length > 24 ? png.readUInt32BE(20) : 0;
      afirmar(png.subarray(1, 4).toString('latin1') === 'PNG' && ancho === 1200 && alto > 800, `bajó ${d.suggestedFilename()}: ${png.length} bytes, ${ancho} x ${alto}`);
      afirmar(/^Medidor_[\d-]+\.png$/.test(d.suggestedFilename()) && copiar === 1, `archivo ${d.suggestedFilename()}; copiar: ${copiar}`);
      return `${d.suggestedFilename()}, ${ancho} x ${alto}; en la PC también "Copiar imagen"`;
    });
    await probar('Web: en la PC la sugerencia de un medidor abre su ficha; la ficha recuerda lo abierto y el historial va sin códigos', async () => {
      // El medidor con ordenativos de recien: con su numero menos la ultima cifra, salen varios que empiezan igual.
      const inicio = medidor.slice(0, -1);
      const buscador = pcw.locator('#global-search');
      await buscador.click();
      await buscador.fill('');
      await pcw.keyboard.type(inicio, { delay: 20 });
      // Las sugerencias, con su titulo (no los ultimos consultados, que se ven mientras llegan y no lo tienen).
      await pcw.locator('#sugerencias [role="presentation"]').first().waitFor({ timeout: 10000 });
      await pcw.waitForTimeout(300);
      // Cada tipo, un solo grupo (antes salian dos "Medidor" con "Placa" en el medio).
      const grupos = (await pcw.locator('#sugerencias [role="presentation"]').allInnerTexts()).map(plano);
      await pcw.keyboard.type(medidor.slice(-1), { delay: 20 });
      await pcw.locator('#sugerencias [role="option"]', { hasText: medidor }).first().click();
      const ordenativos = pcw.locator('#detail button[aria-expanded]', { hasText: /Ordenativos/i });
      const historial = pcw.locator('#detail button[aria-expanded]', { hasText: /Historial/i });
      await ordenativos.waitFor({ timeout: 30000 });
      for (const b of [ordenativos, historial]) if ((await b.getAttribute('aria-expanded')) !== 'true') await b.click();
      await pcw.locator('#detail .ficha-visita').first().waitFor({ timeout: 20000 });
      const conCodigos = await pcw.locator('#detail .ficha-visita-detalle', { hasText: 'Ordenativos:' }).count();
      // Ordenativos se vuelve a cerrar aca (el siguiente puede no tenerlos); el historial queda abierto.
      await ordenativos.click();
      // Otro medidor (el siguiente de la ruta): el historial, abierto como se lo dejo.
      await pcw.locator('#ficha-siguiente').click();
      await pcw.waitForTimeout(1200);
      const sigueAbierto = await pcw.locator('#detail button[aria-expanded="true"]', { hasText: /Historial/i }).count();
      // Se deja todo cerrado otra vez, como de entrada.
      if (sigueAbierto) await historial.click();
      await pcw.goBack();
      await pcw.waitForTimeout(500);
      afirmar(grupos.length > 0 && new Set(grupos).size === grupos.length, `grupos de las sugerencias: ${grupos.join(', ') || 'ninguno'}`);
      afirmar(conCodigos === 0, `el historial repite los códigos en ${conCodigos} visitas`);
      afirmar(sigueAbierto === 1, 'el historial no quedó abierto en el medidor siguiente');
      return `grupos ${grupos.join(', ')}; la ficha se abrió desde la sugerencia; el historial sin códigos y abierto en el siguiente`;
    });
    await probar('Web celular: el copiar de las coordenadas, a la vista', async () => {
      const c = await abrirWeb({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 'Web coordenadas');
      await c.locator('#global-search').tap();
      await c.keyboard.type(medidor, { delay: 30 });
      await c.locator('#sugerencias [role="option"]').first().tap();
      const datos = c.locator('#detail button[aria-expanded]', { hasText: /Datos principales/i });
      await datos.waitFor({ timeout: 30000 });
      await datos.tap();
      const fila = c.locator('#detail div', { hasText: /^Coordenadas/ }).last();
      await fila.waitFor({ timeout: 10000 });
      const copiar = c.locator('#detail button[title="Copiar al portapapeles"]:visible');
      const n = await copiar.count();
      const texto = n ? plano(await copiar.first().innerText()) : '';
      await c.context().close();
      afirmar(n === 1 && texto === 'copiar', `${n} botones de copiar a la vista ("${texto}")`);
      return 'sin tocar la fila';
    });
    await probar('Web: una cuenta de lector ve sus rutas, el Mapa y los Ordenativos', async () => {
      const lec = await abrirWeb({ viewport: { width: 1440, height: 850 } }, 'Web lector', '?rol=lector');
      const tabs = await pestanasWeb(lec);
      const sesion = plano(await lec.locator('header .sesion-rol').first().innerText().catch(() => ''));
      // Sin descargas (el usuario, 2026-10-06: "es una web solo de consultas").
      const deMas = (await Promise.all(['#btn-descargar', '#btn-csv', '#btn-excel', '#btn-pdf', '#btn-parte'].map(async (b) => ((await lec.locator(b).count()) ? b : '')))).filter(Boolean);
      // Mis rutas: abre en el ultimo dia (probable), con los pendientes primero; el dia anterior, confirmado y por quien.
      const rutas = lec.locator('#panel-rutas');
      const probable = plano(await rutas.innerText());
      const llegar = await rutas.locator('a[href*="destination=-34.66,-58.61"]').count();
      // El mapa: solo sus rutas (con contorno o, si no tiene, un punto); al tocar una se acerca y dice cual es.
      const mapa = rutas.locator('#rutas-mapa');
      const enMapa = await mapa.locator('svg [role="button"]').evaluateAll((gs) => gs.map((g) => `${g.getAttribute('aria-label')} ${g.querySelector('.forma')?.tagName}`));
      const anchoDe = async () => (await mapa.locator('svg [aria-label^="Ruta 123451"] .forma').boundingBox())?.width ?? 0;
      const deLejos = await anchoDe();
      // El numero de cada ruta, a la vista sin tocar nada (el usuario, 2026-12-25).
      const numeros = (await mapa.locator('svg text').allTextContents()).sort().join('|');
      // force: en el medio esta el numero, que tambien la elige.
      await mapa.locator('svg [aria-label^="Ruta 123451"]').click({ force: true });
      const elegida = plano(await mapa.innerText());
      const deCerca = await anchoDe();
      await mapa.getByRole('button', { name: 'Ver todas' }).click();
      const deVuelta = await anchoDe();
      // Con el teclado, lo mismo.
      await mapa.locator('svg [aria-label^="Ruta 123452"]').press('Enter');
      const conTeclado = plano(await mapa.innerText());
      // Desde la lista: tocar una ruta la elige y lleva al mapa.
      await rutas.getByRole('button', { name: /^123453/ }).click();
      await mapa.locator('[role="status"]').filter({ hasText: '123453' }).waitFor({ timeout: 5000 });
      const desdeLaLista = await mapa.evaluate((m) => m.getBoundingClientRect().top < innerHeight && m.getBoundingClientRect().bottom > 0);
      // Sin permiso para la ubicacion: lo dice, y el boton vuelve a quedar apagado.
      const donde = mapa.locator('button[aria-pressed]');
      await donde.click();
      const sinPermiso = plano(await mapa.locator('[role="alert"]').innerText({ timeout: 20000 }));
      const apagado = (await donde.getAttribute('aria-pressed')) === 'false' && !(await mapa.locator('.yo').count());
      await rutas.getByRole('button', { name: 'Día anterior' }).click();
      const confirmada = plano(await rutas.innerText());
      // Ordenativos: que es cada codigo, sin cuantas veces se cargo ni "Ver en el mapa" (los ordenativos cargados no le llegan).
      await lec.locator('nav[aria-label="Pestañas"] [data-tab="consulta"]').click();
      const ord = lec.locator('#panel-consulta');
      await ord.locator('[role="option"]').first().waitFor({ timeout: 20000 });
      // El primer codigo (arriba van "¿Qué código uso?" y los criterios generales).
      await ord.locator('[role="option"]').filter({ hasText: /^\s*\d/ }).first().click();
      await lec.waitForTimeout(500);
      const codigo = plano(await ord.innerText());
      // Las fotos de ejemplo (de la minuta y de las auditorias) tambien las ve un lector (del paquete fotos-NN, que es de todos).
      await ord.locator('#cons-buscar').fill(conFotos);
      await lec.waitForTimeout(500);
      await ord.locator('[role="option"]').filter({ hasText: new RegExp(`^\\s*${conFotos}(?!\\d)`) }).first().click();
      await ord.locator('#fotos-todas').click({ timeout: 20000 });
      await ord.locator('#fotos-codigo .foto-codigo').first().waitFor({ timeout: 20000 });
      const fotosLector = await ord.locator('#fotos-codigo .foto-codigo').count();
      // El Mapa (el usuario, 2026-12-28), sin la Lista ni la vista Reincidentes (2026-11-05).
      await lec.locator('nav[aria-label="Pestañas"] [data-tab="mapa"]').click();
      await lec.locator('#vista-bar').waitFor({ timeout: 30000 });
      const vistasDeMas = await lec.locator('#vista-bar button', { hasText: /Lista|Reincidentes/ }).count();
      const bajo = pedidos.get(lec)!;
      await lec.context().close();
      // En el celular, con el link de un medidor reincidente: su ficha, con las fechas y nada de como se cerro cada visita.
      const reincidentes = desempaquetar(gunzipSync(readFileSync(join(raiz, 'dist', 'paquetes', 'analisis.gz')))).tablas.get('reincidentes')!;
      const [placaReinc, vecesReinc] = [reincidentes.column('placa').value(0), reincidentes.column('veces').value(0)];
      const cl = await abrirWeb({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, geolocation: AQUI_LECTOR, permissions: ['geolocation'] }, 'Web lector celular', `?rol=lector#medidor=${placaReinc}`);
      await cl.locator('#detail [role="note"]', { hasText: 'visitas sin lectura' }).waitFor({ timeout: 30000 });
      const ficha = plano(await cl.locator('#detail').innerText());
      const imagenLector = await cl.locator('#ficha-imagen').count();
      if (capturas) {
        mkdirSync(capturas, { recursive: true });
        await cl.screenshot({ path: join(capturas, 'web-lector-ficha.png') });
      }
      await cl.goBack();
      await cl.waitForTimeout(500);
      const seSale = await cl.evaluate(() => document.documentElement.scrollWidth > innerWidth);
      await cl.locator('#rutas-mapa svg [aria-label^="Ruta 123451"]').tap({ force: true });
      const conElDedo = await cl.locator('#rutas-mapa').getByRole('button', { name: 'Ver todas' }).count();
      // "Dónde estoy": el punto azul, adentro del mapa y con la ruta elegida a la vista; al tocarlo otra vez se va.
      const dondeCel = cl.locator('#rutas-mapa button[aria-pressed]');
      await dondeCel.tap();
      const yo = cl.locator('#rutas-mapa .yo circle').last();
      await yo.waitFor({ timeout: 20000 });
      const [punto, marco] = [await yo.boundingBox(), await cl.locator('#rutas-mapa svg').first().boundingBox()];
      const adentro = !!punto && !!marco && punto.x >= marco.x && punto.y >= marco.y && punto.x + punto.width <= marco.x + marco.width && punto.y + punto.height <= marco.y + marco.height;
      if (capturas) {
        mkdirSync(capturas, { recursive: true });
        await cl.screenshot({ path: join(capturas, 'web-lector-donde-estoy.png') });
      }
      await dondeCel.tap();
      const seFue = (await cl.locator('#rutas-mapa .yo').count()) === 0;
      const tabsCel = await cl.$$eval('nav[aria-label="Pestañas"] [data-tab]', (bs) => bs.map((b) => b.getAttribute('data-tab')));
      if (capturas) {
        mkdirSync(capturas, { recursive: true });
        await cl.screenshot({ path: join(capturas, 'web-lector.png') });
      }
      // Buscar desde Mis rutas lleva al Mapa: unas coordenadas se marcan; la sugerencia de un medidor abre su ficha, y de
      // ahi la de su ruta, sin el filtro de los reincidentes.
      await cl.locator('#global-search').fill(AQUI_TEXTO);
      await cl.locator('#global-search').press('Enter');
      const puntoLector = await cl.locator('.mapa-vent:visible').getByText('Punto buscado').waitFor({ timeout: 30000 }).then(() => true, () => false);
      await cl.locator('nav[aria-label="Pestañas"] [data-tab="rutas"]').tap();
      await cl.locator('#global-search').tap();
      await cl.locator('#global-search').fill('');
      await cl.keyboard.type(medidor, { delay: 30 });
      await cl.locator('#sugerencias [role="option"]', { hasText: /medidor/i }).first().tap();
      await cl.locator('#ficha-ver-ruta').waitFor({ timeout: 30000 });
      const buscado = plano(await cl.locator('#detail').innerText());
      const enElMapa = await cl.locator('#panel-mapa').isVisible();
      await cl.locator('#ficha-ver-ruta').tap();
      await cl.locator('#detail .route-rows .ruta-medidor').first().waitFor({ timeout: 30000 });
      const reincRuta = await cl.locator('#detail button', { hasText: /reincidentes|prioridad/i }).count();
      bajo.push(...pedidos.get(cl)!);
      await cl.context().close();
      const prohibido = /Historial|Ordenativo|Motivo|Qué hacer|lector|Cerrado con I|Leído/i;
      afirmar(tabs.join('|') === 'Mis rutas|Mapa|Ordenativos' && tabsCel.join('|') === 'rutas|mapa|consulta', `pestañas: ${tabs.join(', ')}; celular: ${tabsCel.join(', ')}`);
      afirmar(!deMas.length, `un lector tiene ${deMas.join(', ')}`);
      afirmar(/Jueves 24\/12.*Probable.*3 rutas · 1\.303 medidores.*Pendientes.*123453.*Pendiente del 19\/12.*123451.*Pendiente del 22\/12.*1 medidor T1.*Zona peligrosa.*Lectura del día.*123452/.test(probable) && llegar === 1, `mis rutas: ${probable}`);
      afirmar([...enMapa].sort().join('|') === 'Ruta 123451, Pendiente del 22/12, zona peligrosa: acercar path|Ruta 123452, Lectura del día: acercar circle|Ruta 123453, Pendiente del 19/12: acercar circle', `en el mapa: ${enMapa.join(', ')}`);
      afirmar(numeros === '123452|123453|\u26a0\ufe0e 123451', `los números en el mapa: ${numeros}`);
      afirmar(/123451.*Pendiente del 22\/12 · 1 medidor T1.*Zona peligrosa.*Cómo llegar.*Ver todas/.test(elegida) && deCerca > deLejos * 2 && deVuelta === deLejos && /123452.*Lectura del día/.test(conTeclado) && conElDedo === 1, `al tocar una ruta: "${elegida}", de ${deLejos} a ${deCerca} px y de vuelta ${deVuelta}; con el teclado: "${conTeclado}"; con el dedo: ${conElDedo}`);
      afirmar(desdeLaLista, 'al tocar una ruta de la lista, el mapa no queda a la vista');
      afirmar(/permití la ubicación/.test(sinPermiso) && apagado, `sin permiso para la ubicación: "${sinPermiso}"; apagado: ${apagado}`);
      afirmar(adentro && seFue, `Dónde estoy: el punto en ${JSON.stringify(punto)} de ${JSON.stringify(marco)}; se va al tocarlo otra vez: ${seFue}`);
      afirmar(/Miércoles 23\/12.*Confirmada.*La confirmó Supervisor Inventado, martes 22\/12, 18:32.*123459/.test(confirmada), `el día anterior: ${confirmada}`);
      afirmar(!/Ver en el mapa|Veces en el reporte/.test(codigo), `el código muestra lo cargado: ${codigo.slice(0, 160)}`);
      afirmar((conFotos === '23' ? fotosLector === 4 : fotosLector > 0) && bajo.includes(`fotos-${conFotos}`), `fotos del ${conFotos} para un lector: ${fotosLector}; bajó ${bajo.join(', ')}`);
      afirmar(/Lector$/.test(sesion), `arriba dice "${sesion}"`);
      afirmar(bajo.includes('principal') && bajo.every((x) => x === 'principal' || x === 'analisis' || x.startsWith('fotos-')), `bajó ${bajo.join(', ')}`);
      afirmar(!vistasDeMas && !reincRuta, `un lector tiene ${vistasDeMas} vistas y ${reincRuta} filtros de más`);
      afirmar(new RegExp(`Última lectura el \\d\\d/\\d\\d/\\d{4}.*Reincidente.*${vecesReinc} visitas sin lectura en los últimos 4 meses: \\d\\d/\\d\\d · \\d\\d/\\d\\d`).test(ficha) && !imagenLector && !seSale, `la ficha del ${placaReinc}: ${ficha}; imagen: ${imagenLector}; se sale de la pantalla: ${seSale}`);
      afirmar(!prohibido.test(ficha) && !prohibido.test(buscado), `la ficha de un lector muestra de más: ${prohibido.exec(ficha)?.[0] ?? prohibido.exec(buscado)?.[0]}`);
      afirmar(puntoLector && enElMapa && buscado.includes(medidor), `buscar desde Mis rutas: punto ${puntoLector}, Mapa ${enElMapa}, ficha ${buscado.slice(0, 80)}`);
      return `${tabs.join(' | ')}; la ficha con la última lectura y las fechas de reincidencia, sin historial ni ordenativos; un día probable y uno confirmado, con el mapa de sus rutas; bajó solo ${[...new Set(bajo)].join(', ')}`;
    });
    await probar('Web: Privacidad y uso desde el escudo de arriba', async () => {
      afirmar(await pcw.isVisible('#btn-privacidad'), 'no se ve el escudo');
      await pcw.click('#btn-privacidad');
      const hoja = pcw.locator('[role="dialog"]', { hasText: 'Privacidad' });
      await hoja.waitFor({ timeout: 10000 });
      const secciones = (await hoja.locator('h3').allInnerTexts()).map(plano);
      const texto = await hoja.innerText();
      await w.foto('web-privacidad');
      await pcw.goBack();
      await pcw.waitForTimeout(500);
      const cerrada = !(await hoja.isVisible());
      afirmar(secciones.length >= 8 && /12 meses/.test(texto) && cerrada, `${secciones.length} secciones; cerrada con "atrás": ${cerrada}`);
      return secciones.join(' · ');
    });
    const celw = await abrirWeb({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, 'Web celular');
    await probar('Web celular: Privacidad y uso en el menú', async () => {
      await celw.locator('#btn-menu').tap();
      await celw.locator('[role="dialog"]:visible').getByText('Privacidad y uso').first().tap();
      const hoja = celw.locator('[role="dialog"]', { hasText: '12 meses' });
      await hoja.waitFor({ timeout: 10000 });
      await ayudantes(celw).foto('web-celular-privacidad');
      await celw.goBack();
      await celw.waitForTimeout(500);
      afirmar(!(await hoja.isVisible()), '"atrás" no la cerró');
      return 'se abre desde el menú y "atrás" la cierra';
    });
  } catch (err) {
    resultados.push({ ok: false, nombre: 'La prueba de la página web no pudo seguir', detalle: String((err as Error | null)?.message ?? err).split('\n')[0] });
  } finally {
    await nav?.close().catch(() => {});
    web.kill();
  }
}

/** Un reporte de lecturas por Zona-Contratista crudo, chico: dos visitas con lector (una con ordenativos) y una sin lector. */
function excelDeReporte(): Buffer {
  const XLSX = sheetJs();
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    libro,
    XLSX.utils.aoa_to_sheet([
      ['Lector', 'Nº Legajo', 'Número Medidor', 'Fecha de Lectura', 'Horario de Lectura', 'Tipo Actividad', 'Modo Lectura', 'Cliente', 'KWH', 'Latitud', 'Longitud'],
      ['LECTOR INVENTADO', '1', '2000000-200', '2026-11-18', '08:00:00', 'lectura', '', 'CLIENTE INVENTADO', '1234', '-34.6', '-58.5'],
      ['LECTOR INVENTADO', '1', '2000001-200', '2026-11-18', '08:05:00', 'lectura', 'I', 'CLIENTE INVENTADO', '', '-34.6', '-58.5'],
      ['', '', '2000002-200', '2026-11-18', '08:10:00', 'lectura', '', 'CLIENTE INVENTADO', '5', '-34.6', '-58.5'],
    ]),
    'Total Lecturas',
  );
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([['Nº Placa', 'Fecha Lectura', 'Horario Lectura', 'Ordenativo', 'Orden', 'Desc Dato', 'Valor'], ['2000000-200', '2026-11-18', '08:00:00', '6', '1', '', '']]), 'Ordenativos');
  return Buffer.from(XLSX.write(libro, { type: 'array', bookType: 'xlsx' }));
}

/** Lo que usa la prueba de SheetJS (la de la pagina de informes, vendor/). */
/** SheetJS, el mismo archivo de vendor/ que usa la pagina (una vez: deja XLSX en globalThis). */
function sheetJs(): SheetJS {
  const g = globalThis as unknown as { XLSX?: SheetJS };
  if (!g.XLSX) {
    const ruta = join(raiz, 'web', 'vendor', 'xlsx-0.20.3.full.min.js');
    runInThisContext(readFileSync(ruta, 'utf8'), { filename: ruta });
  }
  return g.XLSX!;
}

interface SheetJS {
  utils: { book_new(): unknown; aoa_to_sheet(filas: unknown[][]): unknown; book_append_sheet(libro: unknown, hoja: unknown, nombre: string): void };
  write(libro: unknown, opciones: { type: 'array'; bookType: 'xlsx' }): ArrayBuffer;
}

/** Un .zip con estos archivos (camino -> bytes), con el JSZip de web/vendor (el mismo que usa la pagina). */
async function zipCon(archivos: Record<string, Buffer>): Promise<Buffer> {
  type Zip = { file(nombre: string, datos: Buffer): void; generateAsync(o: { type: 'nodebuffer' }): Promise<Buffer> };
  const g = globalThis as unknown as { JSZip?: new () => Zip };
  if (!g.JSZip) {
    const ruta = join(raiz, 'web', 'vendor', 'jszip-3.10.2.min.js');
    runInThisContext(readFileSync(ruta, 'utf8'), { filename: ruta });
  }
  const zip = new g.JSZip!();
  for (const [camino, bytes] of Object.entries(archivos)) zip.file(camino, bytes);
  return zip.generateAsync({ type: 'nodebuffer' });
}

/**
 * Un Excel inventado para la pagina de informes de bolson, armado con la misma
 * SheetJS que la pagina: Octubre (4 casos de 3 lectores, con una fila sin
 * cuenta), el acumulado (con una fila de un mes que no se entiende) y una
 * solapa despues (por defecto va Octubre igual).
 */
function excelDeInformes(): Buffer {
  const XLSX = sheetJs();
  const columnas = ['cuenta', 'Ruta', 'lector', 'Nombre', 'convenio', 'tipomulta', 'detallemulta', 'fechapenal', 'fechaerror', 'estadoerr', 'ordenaterr', 'fechapost', 'estadopost', 'tipomedi', 'observac', 'ciclo', 'direccion', 'partido', 'placa'];
  const caso = (cuenta: number | null, lector: number, nombre: string, fechapenal: number) => {
    const o: Record<string, unknown> = {
      cuenta, Ruta: 123459, lector, Nombre: nombre, convenio: 'Uocra', tipomulta: 'Error de lectura', detallemulta: 'Error de estado en activa', fechapenal,
      fechaerror: 46280, estadoerr: 1000, ordenaterr: '06', fechapost: '18/9/2026', estadopost: 1100, tipomedi: 'MECANICO', observac: 'se multa por error_x000D_\r\nde lectura',
      ciclo: 'CB12', direccion: 'CALLE FALSA Nro:123', partido: 'Ombu', placa: '1000000-100',
    };
    return columnas.map((c) => o[c] ?? null);
  };
  const semana = [columnas, caso(1234567890, 990001, 'PÉREZ ANA', 46289.5), caso(9876543210, 990002, 'GOMEZ LUIS', 46287.4), caso(1234567891, 990001, 'PÉREZ ANA', 46286.3), caso(1111111111, 990003, 'NUÑEZ JOSÉ', 46288), caso(null, 990009, 'SIN CUENTA', 46288)];
  const anual = [['cuenta', 'lector', 'periodo'], [1, 990001, 'Enero'], [2, 990001, 'Octubre'], [3, 990002, 'Mayo'], [4, 990001, 'xx']];
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(anual), 'acumulado 2026');
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(semana), 'Octubre');
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([['nada']]), 'Noviembre');
  // 'array' (un ArrayBuffer): con 'buffer', fuera del navegador da un Uint8Array y no un Buffer de Node.
  return Buffer.from(XLSX.write(libro, { type: 'array', bookType: 'xlsx' }));
}

/**
 * El Excel inventado de un caso, como el "Reporte de lecturas por Cuenta" del
 * portal: la hoja Lecturas (la cuenta 1234567890 de Perez Ana, con la lectura
 * del 15/09, su fecha error) y la de Ordenativos.
 */
function excelDeUnCaso(): Buffer {
  const XLSX = sheetJs();
  const titulos = ['Código', 'Lector', 'N° Legajo', 'Tipo Actividad', 'Origen Lectura', 'Fecha Lectura', 'TPL', 'Número Medidor', 'Tipo Medidor', 'Cuenta', 'Cliente', 'Calle', 'Número', 'Ciclo', 'Recorrido', 'Ruta', 'Zona', 'Tarifa', 'Modo Lectura', 'Consulta Lect. Ant.', 'KWH'];
  const fila = (legajo: number, nombre: string, fecha: string, kwh: number) => [legajo, nombre, legajo, 'lectura', 'TPL', fecha, 1038, '2000000-200', 'ME1NUM', 1234567890, 'CLIENTE INVENTADO', 'CALLE FALSA', 123, 'CB12', 8690, 123459, 'OMBU', 'T1R', 'M', 'No', kwh];
  const lecturas = [titulos, fila(990002, 'GOMEZ LUIS', '14-08-2026 10:00:00', 1000), fila(990001, 'PÉREZ ANA', '15-09-2026 09:02:11', 1460), fila(990003, 'NUÑEZ JOSÉ', '14-10-2026 11:00:00', 1380)];
  const ordenativos = [['N° Placa', 'Fecha Lectura', 'Ordenativo', 'Orden', 'Desc. Dato', 'Valor'], ['2000000-200', '15-09-2026 09:02:11', '99', 1, 'texto_adicional', 'vecino']];
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(lecturas), 'Lecturas');
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(ordenativos), 'Ordenativos');
  return Buffer.from(XLSX.write(libro, { type: 'array', bookType: 'xlsx' }));
}

/**
 * Un Excel inventado de auditorias internas, como el acumulado del usuario (una
 * fila por tipo de error de cada auditoria; una solapa por mes, "Oct int 26",
 * con un resumen de las cruzadas antes y el mes que recien empieza vacio).
 */
function excelDeAuditorias(): Buffer {
  const XLSX = sheetJs();
  const columnas = ['LEGAJO', 'APELLIDO Y NOMBRES', 'DISTRIBUIDORA', 'Fecha realizada', 'Ruta', 'Muestra', 'Errores', 'Ordenativo', 'Fecha Auditoria', '%', 'CANT'];
  // Octubre con la columna del auditor: el de Ana solo en su primera fila, el de Gomez vacio.
  const octubre = [
    [...columnas, 'Auditor'],
    [99001, 'PÉREZ ANA', 990001, 46283, 132000, 200, 1, 'no inf 40-47', 46293, 0.015, 3, 'MARTINEZ JORGE'],
    [99001, 'PÉREZ ANA', 990001, 46283, 132000, 200, 2, 'no inf 40 - se coloca 45', 46293, 0.015, 3, null],
    [99002, 'GOMEZ LUIS', 990002, 46280, 140000, 400, 2, 'mal inf 31 va 32', 46286, 0.005, 2, null],
  ];
  const septiembre = [columnas, [99003, 'DÍAZ EVA', 990003, 46250, 150000, 100, 0, '-', 46260, 0, 0]];
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([['Lector', 'Total'], ['PÉREZ ANA', 3]]), 'Auditor Cruzadas');
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(septiembre), 'Sep int 26');
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet(octubre), 'Oct int 26');
  XLSX.utils.book_append_sheet(libro, XLSX.utils.aoa_to_sheet([columnas]), 'Nov int 26');
  return Buffer.from(XLSX.write(libro, { type: 'array', bookType: 'xlsx' }));
}

console.log('');
for (const r of resultados) console.log(`${r.ok ? 'ok   ' : 'FALLA'}  ${r.nombre}${r.detalle ? `: ${r.detalle}` : ''}`);
console.log(errores.length ? `\nErrores en la consola:\n  ${errores.join('\n  ')}` : '\nSin errores en la consola.');
if (capturas) console.log(`Capturas en ${capturas}`);
const fallas = resultados.filter((r) => !r.ok).length + errores.length;
console.log(fallas ? `\n${fallas} ${fallas === 1 ? 'problema' : 'problemas'}.` : '\nTodo anduvo.');
process.exit(fallas ? 1 : 0);
