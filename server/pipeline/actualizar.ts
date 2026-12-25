#!/usr/bin/env node
// actualizar.ts
//
// Actualiza todo con uno o mas reportes en Excel, en un solo paso:
//
//   1. la copia de seguridad de hoy (npm run respaldo), por si hay que volver atras;
//   2. importa cada reporte (npm run importar), que rearma los ordenativos,
//      el padron y los analisis;
//   3. rehace el plano de rutas (npm run plano, plano-rutas.kml);
//   4. publica en la pagina web (npm run publicar), que sube solo lo que cambio.
//
// Solo lee los archivos que se le pasan y escribe en medidores.db; lo unico
// que sale de la PC es la publicacion a Firebase (el proyecto propio). No se
// conecta al portal de la distribuidora.
//
// Uso (desde la raiz del proyecto):
//
//   npm run actualizar -- "C:\Users\...\Downloads\Reporte de lecturas por Zona-Contratista_20260925-25-09.xlsx"
//   npm run actualizar -- archivo1.xlsx archivo2.xlsx     varios a la vez (se rearma una sola vez)
//   npm run actualizar -- "<carpeta>"                       todos los .xlsx de la carpeta y sus subcarpetas,
//                                                          salvo las que empiezan con "_" (_revisar); los ya
//                                                          importados sin cambios se saltean (importar-reporte.ts)
//   npm run actualizar -- archivo.xlsx --sin-publicar      solo la base de la PC
//   npm run actualizar -- archivo.xlsx --rearmar-todo      rearma todo aunque alcance con lo nuevo (incremental.ts)

import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { basename } from 'node:path';
import { opcionesOSalir } from './opciones.ts';
import { respaldar } from './respaldo.ts';

const { valores: op, posicionales: archivos } = opcionesOSalir('actualizar', { 'sin-publicar': { type: 'boolean' }, 'rearmar-todo': { type: 'boolean' } });

if (!archivos.length) {
  console.log('Uso: npm run actualizar -- "<reporte.xlsx o carpeta>" [mas] [--sin-publicar]');
  process.exit(1);
}
for (const a of archivos) {
  if (!existsSync(a)) {
    console.error(`No encuentro: ${a}`);
    process.exit(1);
  }
  if (statSync(a).isFile() && !/\.xlsx$/i.test(a)) {
    console.error(`${basename(a)} no es un .xlsx: el reporte de lecturas viene en Excel.`);
    process.exit(1);
  }
}

const correr = (titulo: string, script: string, extra: string[] = []) => {
  console.log(`\n== ${titulo}`);
  const r = spawnSync(process.execPath, [...extra, script], { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`\nFallo: ${titulo}. No se siguio con lo demas.`);
    process.exit(r.status ?? 1);
  }
};

const t0 = Date.now();
console.log('== Copia de seguridad');
const copia = await respaldar();
console.log(`Copia: ${copia.archivo} (y ${copia.aMano.length} archivos a mano)`);
if (copia.borradas.length) console.log(`Copias viejas borradas: ${copia.borradas.join(', ')}`);

// Todos en una sola importacion: se rearma una sola vez (solo lo de los dias nuevos, o entero si hace falta).
console.log(`\n== Importando ${archivos.map((a) => basename(a)).join(', ')}`);
// Rearma solo lo de los dias nuevos si puede (incremental.ts); --rearmar-todo lo fuerza entero.
const importacion = spawnSync(process.execPath, ['server/pipeline/importar-reporte.ts', ...archivos, ...(op['rearmar-todo'] ? ['--rearmar-todo'] : [])], { stdio: 'inherit' });
if (importacion.status !== 0) {
  console.error(`\nNo se pudo importar. Lo ya importado quedo en la base (se saltea la proxima vez); la copia de hoy esta en ${copia.archivo}.`);
  process.exit(importacion.status ?? 1);
}

// El plano de rutas (plano-rutas.ts) con el padron nuevo; si falla, no frena la publicacion.
console.log('\n== Plano de rutas');
if (spawnSync(process.execPath, ['server/pipeline/plano-rutas.ts'], { stdio: 'inherit' }).status !== 0) {
  console.log('No se pudo rehacer el plano de rutas (sigue el de antes).');
}

if (op['sin-publicar']) {
  console.log('\nListo (sin publicar). Para la pagina web: npm run publicar');
} else {
  correr('Compilando', 'server/herramientas/build.ts');
  correr('Publicando en la pagina web', 'server/pipeline/publicar.ts', ['--env-file-if-exists=.env']);
}
console.log(`\nTodo listo en ${Math.round((Date.now() - t0) / 1000)} s. En el visualizador abierto, toca Recargar.`);
