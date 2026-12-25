#!/usr/bin/env node
// build.ts
//
// Arma todo: el motor (shared/) y el servidor (server/) con tsc, y la pagina
// (web/: React, MUI) con Vite. El servidor usa el motor como paquete
// (@visualizador/shared, en shared/dist) y queda en server/dist. La pagina:
//
//   dist/public  la de la PC: le pide los datos al servidor (npm start) y va
//                adentro del .exe (npm run exe);
//   dist/web     con --web, la de Firebase Hosting (npm run web:desplegar):
//                sin servidor, el motor corre en el navegador con lo publicado
//                (npm run publicar). Con --prueba, sin Firebase ni login: los
//                datos salen de dist/paquetes (npm run publicar -- --probar) y
//                es solo para probarla en la PC (npm run web:probar); nunca se
//                despliega.
//
// Lo que la pagina web lleva ademas (config-web.json, el service worker y la
// lista de lo que guarda para abrir sin conexion) lo suma web/vite.config.ts.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// La raiz del proyecto (este archivo esta en server/herramientas/).
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tsc = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
const vite = join(root, 'node_modules', 'vite', 'bin', 'vite.js');

if (!existsSync(tsc) || !existsSync(vite)) {
  console.error('Faltan las herramientas (TypeScript, Vite). Ejecuta primero:  npm install');
  process.exit(1);
}

// Dos modulos que solo cambian en mayusculas (DatosAl.tsx y datosAl.ts) en
// Linux son dos archivos, pero en Windows son el mismo nombre: un import sin
// extension agarra el que no es y el armado falla (o, peor, arma algo roto).
const MODULO = /\.(ts|tsx|js|mjs)$/;
const porNombre = new Map<string, string>();
const chocan: string[] = [];
for (const carpeta of ['shared/src', 'server/src', 'server/pipeline', 'server/herramientas', 'web/src']) {
  const dir = join(root, carpeta);
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    if (!MODULO.test(f)) continue;
    const ruta = `${carpeta}/${f.replaceAll('\\', '/')}`;
    const clave = ruta.replace(MODULO, '').toLowerCase();
    const otro = porNombre.get(clave);
    if (otro) chocan.push(`${otro} y ${ruta}`);
    else porNombre.set(clave, ruta);
  }
}
if (chocan.length) {
  console.error(`Estos archivos solo cambian en mayusculas (en Windows chocan): ${chocan.join('; ')}. Cambiale el nombre a uno.`);
  process.exit(1);
}

function correr(nombre: string, args: string[], cwd = root): void {
  process.stdout.write(`${nombre} ... `);
  const r = spawnSync(process.execPath, args, { cwd, stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
  if (r.status !== 0) {
    console.error(`\nFallo: ${nombre}.\n${r.stdout ?? ''}`);
    process.exit(r.status ?? 1);
  }
  console.log('ok');
}

// El motor y el servidor, desde cero: que no queden modulos que ya no existen.
// dist/shared y dist/server son donde quedaban antes de ser paquetes: ya no se usan.
for (const viejo of ['shared/dist', 'server/dist', 'dist/shared', 'dist/server']) {
  rmSync(join(root, viejo), { recursive: true, force: true });
}
correr('tsc -p shared/tsconfig.build.json', [tsc, '-p', join(root, 'shared', 'tsconfig.build.json')]);
correr('tsc -p server/tsconfig.build.json', [tsc, '-p', join(root, 'server', 'tsconfig.build.json')]);

// La pagina (Vite vacia la carpeta antes: no quedan, ni se incrustan en el .exe, archivos viejos).
correr('pagina (web/) -> dist/public', [vite, 'build', '--logLevel', 'warn'], join(root, 'web'));
if (process.argv.includes('--web')) {
  const prueba = process.argv.includes('--prueba');
  correr(`pagina web${prueba ? ' (prueba, sin Firebase)' : ''} -> dist/web`, [vite, 'build', '--mode', prueba ? 'prueba' : 'web', '--logLevel', 'warn'], join(root, 'web'));
}
