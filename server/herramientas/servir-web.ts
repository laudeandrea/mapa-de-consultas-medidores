#!/usr/bin/env node
// servir-web.ts
//
// Sirve dist/web en http://127.0.0.1:8090 para probar la pagina web en la PC
// antes de desplegarla (npm run web:probar la arma en modo prueba: los datos
// de dist/paquetes, sin Firebase ni login). Solo archivos estaticos, como
// Firebase Hosting: no hay /api, todo lo resuelve el navegador.
//
// Responde como Firebase Hosting segun firebase.json: las mismas cabeceras
// (la CSP incluida; si dos reglas dan la misma, la ultima, como en Firebase) y
// los mismos `rewrites` (lo que no existe fuera de /assets/ es la pagina;
// dentro, 404). Asi un cambio que la CSP de Firebase bloquearia se rompe ya en
// npm run probar-pagina, no recien desplegado. El `ignore` no se aplica: el
// modo prueba lleva sus paquetes en dist/web/paquetes.
//
// Uso:  npm run web:probar            (o: node server/herramientas/servir-web.ts --port 8091)
//       --raiz <carpeta>                otra carpeta (por defecto dist/web)
//       --port 0                        un puerto libre (se muestra al arrancar)

import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const r = process.argv.indexOf('--raiz');
const raiz = r > 0 ? resolve(process.argv[r + 1] ?? '') : resolve('dist', 'web');
const i = process.argv.indexOf('--port');
const puerto = i > 0 ? Number(process.argv[i + 1]) : 8090;
const TIPOS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.gz': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

/** Lo que se usa de firebase.json: las cabeceras y los rewrites de Hosting. */
type Hosting = {
  headers?: { source: string; headers: { key: string; value: string }[] }[];
  rewrites?: { source: string; destination: string }[];
};
const hosting = (JSON.parse(readFileSync(fileURLToPath(new URL('../../firebase.json', import.meta.url)), 'utf8')) as { hosting: Hosting }).hosting;

/**
 * Un `source` de firebase.json como prueba sobre la ruta: `**` cualquier cosa,
 * `*` dentro de un tramo, `!` al principio lo niega. Otra sintaxis de glob
 * (llaves, ?, corchetes) corta al arrancar: mejor avisar que responder
 * distinto que Firebase.
 */
function comoPrueba(source: string): (ruta: string) => boolean {
  const negada = source.startsWith('!');
  const glob = negada ? source.slice(1) : source;
  if (/[?{}[\]]/.test(glob)) throw new Error(`servir-web no entiende el source "${source}" de firebase.json: sumalo en comoPrueba.`);
  const literal = (s: string) => s.replace(/[.+^$()|\\]/g, '\\$&');
  const expresion = new RegExp(`^${glob.split('**').map((tramo) => tramo.split('*').map(literal).join('[^/]*')).join('.*')}$`);
  return (ruta) => expresion.test(ruta) !== negada;
}

const reglasDeCabeceras = (hosting.headers ?? []).map((regla) => ({ coincide: comoPrueba(regla.source), cabeceras: regla.headers }));
const reescrituras = (hosting.rewrites ?? []).map((regla) => ({ coincide: comoPrueba(regla.source), destino: regla.destination }));

/** Las cabeceras de Firebase para una ruta: las de cada regla que coincide, en orden (si dos dan la misma, la ultima). */
function cabecerasPara(ruta: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const regla of reglasDeCabeceras) {
    if (!regla.coincide(ruta)) continue;
    for (const c of regla.cabeceras) out[c.key.toLowerCase()] = c.value;
  }
  return out;
}

if (!existsSync(join(raiz, 'index.html'))) {
  console.error(r > 0 ? `Falta ${raiz}/index.html.` : 'Falta dist/web: npm run web:probar la arma.');
  process.exit(1);
}

const servidor = createServer((req, res) => {
  let ruta: string;
  try {
    ruta = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  let archivo = normalize(join(raiz, ruta));
  if (!archivo.startsWith(raiz + sep) && archivo !== raiz) {
    res.writeHead(400).end();
    return;
  }
  const cabeceras = cabecerasPara(ruta);
  // Una carpeta con su index.html se sirve como en Firebase; lo que no existe, segun los rewrites (sin ninguno que coincida, 404).
  if (existsSync(archivo) && statSync(archivo).isDirectory() && existsSync(join(archivo, 'index.html'))) archivo = join(archivo, 'index.html');
  if (!existsSync(archivo) || statSync(archivo).isDirectory()) {
    const destino = reescrituras.find((regla) => regla.coincide(ruta))?.destino;
    if (destino === undefined) {
      res.writeHead(404, { ...cabeceras, 'content-type': 'text/plain; charset=utf-8' }).end('No existe.');
      return;
    }
    archivo = join(raiz, destino);
  }
  res.writeHead(200, { 'cache-control': 'no-cache', ...cabeceras, 'content-type': TIPOS[extname(archivo)] ?? 'application/octet-stream' });
  createReadStream(archivo).pipe(res);
});
servidor.listen(puerto, '127.0.0.1', () => {
  const { port } = servidor.address() as AddressInfo;
  console.log(`Pagina web de prueba en http://127.0.0.1:${port}/  (Ctrl+C para cortar)`);
});
