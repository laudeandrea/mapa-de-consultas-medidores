/*
 * exe.ts: arma dist/visualizador.exe, un unico ejecutable con Node, el
 * servidor y la pagina adentro (Single Executable Application de Node). Se
 * corre con `npm run exe`, que antes compila todo (npm run build).
 *
 * Pasos: juntar el servidor (con Express y el motor) en un solo archivo
 * CommonJS con esbuild, armar el paquete de SEA con los archivos de la pagina
 * (dist/public) como assets, copiar el Node que esta corriendo e inyectarle
 * el paquete con postject. Los archivos intermedios quedan en build/ (fuera de
 * git).
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const intermedios = join(raiz, 'build');
const publica = join(raiz, 'dist', 'public');
const exe = join(raiz, 'dist', 'visualizador.exe');
/** Tiene que coincidir con PREFIJO_PAGINA de server/src/entorno.ts. */
const PREFIJO_PAGINA = 'pagina/';

const paso = (n: number, texto: string): void => console.log(`[${n}/5] ${texto}`);

function correr(args: string[], que: string): void {
  const r = spawnSync(process.execPath, args, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  if (r.status !== 0) {
    console.error(`\nFallo ${que}:`);
    console.error(r.stdout || '');
    console.error(r.stderr || '');
    process.exit(r.status ?? 1);
  }
}

/** Los archivos de una carpeta (con subcarpetas), en rutas relativas con "/". */
function archivos(carpeta: string): string[] {
  const lista: string[] = [];
  for (const e of readdirSync(carpeta, { withFileTypes: true, recursive: true })) {
    if (e.isFile()) lista.push(relative(carpeta, join(e.parentPath, e.name)).split(sep).join('/'));
  }
  return lista.sort();
}

if (!existsSync(join(publica, 'index.html'))) {
  console.error('Falta dist/public. Ejecuta primero:  npm run build');
  process.exit(1);
}
const postject = join(raiz, 'node_modules', 'postject', 'dist', 'cli.js');
if (!existsSync(postject)) {
  console.error('Falta postject. Ejecuta:  npm install');
  process.exit(1);
}
// Desde cero: build/cjs era de la version anterior (el servidor compilado con tsc).
rmSync(intermedios, { recursive: true, force: true });
mkdirSync(intermedios, { recursive: true });

// ------------------------------------------------------------------ 1. juntar
paso(1, 'Juntando el servidor en un solo archivo...');
const principal = join(intermedios, 'visualizador.cjs');
const juntado = await build({
  entryPoints: [join(raiz, 'server', 'src', 'main.ts')],
  outfile: principal,
  bundle: true,
  platform: 'node',
  target: 'node22',
  // El ejecutable arranca un script CommonJS, y su require solo trae los modulos de Node:
  // todo lo demas (Express, el motor) tiene que ir adentro.
  format: 'cjs',
  // import('node:sqlite') como require: en el ejecutable no hay import() de modulos.
  supported: { 'dynamic-import': false },
  // Solo se usa fuera del ejecutable (la carpeta de la pagina), pero que valga algo.
  define: { 'import.meta.url': '__urlDelPrograma' },
  banner: { js: "const __urlDelPrograma = require('node:url').pathToFileURL(__filename).href;" },
  legalComments: 'none',
  logLevel: 'error',
  metafile: true,
});
const modulos = Object.keys(juntado.metafile.inputs).length;
console.log(`      ${modulos} modulos, ${(statSync(principal).size / 1024).toFixed(0)} kB`);

// ---------------------------------------------------------------- 2. pagina
paso(2, 'Sumando los archivos de la pagina...');
const assets: Record<string, string> = {};
let bytes = 0;
for (const archivo of archivos(publica)) {
  if (archivo.endsWith('.map')) continue; // sin los fuentes al lado no sirven de nada
  const completo = join(publica, archivo);
  assets[PREFIJO_PAGINA + archivo] = completo;
  bytes += statSync(completo).size;
}
console.log(`      ${Object.keys(assets).length} archivos, ${(bytes / 1024).toFixed(0)} kB`);

// ------------------------------------------------------------- 3. paquete
paso(3, 'Armando el paquete de SEA...');
const configuracion = join(intermedios, 'sea-config.json');
const paquete = join(intermedios, 'visualizador.blob');
writeFileSync(
  configuracion,
  JSON.stringify({ main: principal, output: paquete, disableExperimentalSEAWarning: true, useSnapshot: false, useCodeCache: false, assets }, null, 2),
);
correr(['--experimental-sea-config', configuracion], 'el armado del paquete');

// ------------------------------------------------------- 4. copiar node.exe
paso(4, 'Copiando Node...');
mkdirSync(dirname(exe), { recursive: true });
rmSync(exe, { force: true });
copyFileSync(process.execPath, exe);

// --------------------------------------------------------------- 5. inyectar
paso(5, 'Inyectando el paquete en el ejecutable...');
correr([postject, exe, 'NODE_SEA_BLOB', paquete, '--sentinel-fuse', 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2'], 'la inyeccion');

console.log(`\nListo: dist/visualizador.exe (${(statSync(exe).size / 1048576).toFixed(0)} MB)`);
console.log('Arrastra un archivo .csv o .db sobre el, o dejalo en la misma carpeta y hace doble clic.');
