#!/usr/bin/env node
// desplegar.ts
//
// Sube la pagina web a Firebase: arma dist/web (server/herramientas/build.ts --web) y la
// despliega en Hosting junto con las reglas de Firestore (firestore.rules), con
// la herramienta de Firebase (firebase-tools, instalada en el proyecto con npm
// install, con la version fija de package.json). Antes hay que entrar una vez con  npm run web:login.
//
// Los datos no van aca: se suben con npm run publicar (y se pueden publicar
// seguido sin volver a desplegar la pagina).
//
// Uso:  npm run web:desplegar
//       npm run web:desplegar -- --probar   revisa todo (la pagina y las reglas)
//                                           sin subir nada
//       npm run web:desplegar -- --previa   la sube a una direccion aparte (un canal
//                                           de vista previa de Hosting, por 7 dias)
//                                           sin tocar la pagina de todos ni las
//                                           reglas: entra con la misma cuenta y ve
//                                           los mismos datos publicados
//       npm run web:desplegar -- --forzar   sin los controles de abajo (solo en una urgencia)
//
// Controles antes de subir la pagina de todos (2026-11-21; el 20/11 la pagina y
// las reglas vivas salieron de cambios sin commitear, y un push a main por
// el CI las habria vuelto atras sin aviso): no puede haber cambios sin
// commitear, lo que se sube tiene que ser exactamente origin/main recien
// consultado en GitHub (git fetch; lo mismo que despliega el CI) y tienen que pasar npm run typecheck, npm test y
// npm run reglas (las reglas de Firestore contra el emulador). Lo de git se
// revisa otra vez con la pagina ya armada, justo antes de subirla (2026-12-25:
// otra sesion toco la carpeta mientras corrian los tests). El
// mensaje de la version de Hosting dice el commit, para saber que esta vivo
// (consola de Firebase > Hosting > historial). --previa no los pide: es para
// probar antes de commitear.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { soloOpciones } from '../pipeline/opciones.ts';

// Antes que nada: una opcion mal escrita (--previas) desplegaria la pagina de todos (opciones.ts).
const { probar, previa, forzar } = soloOpciones('web:desplegar', { probar: { type: 'boolean' }, previa: { type: 'boolean' }, forzar: { type: 'boolean' } });
if (probar && previa) {
  console.error('Elegi una: --probar (revisar sin subir) o --previa (subirla a una direccion aparte).');
  process.exit(1);
}

/** El canal de vista previa (la direccion queda https://<proyecto>--nueva-<algo>.web.app). */
const CANAL = 'nueva';
/** Cuanto dura la vista previa: despues Firebase la borra sola (se vuelve a subir con el mismo comando). */
const DURA = '7d';
/**
 * La herramienta de Firebase, la del proyecto (devDependencies, version fija y
 * verificada por package-lock.json): antes se bajaba con npx en cada uso; con
 * @latest dos despliegues del mismo commit podian usar herramientas distintas,
 * y una version nueva con la clave de despliegue cargada es un riesgo.
 */
const FIREBASE = fileURLToPath(new URL('../../node_modules/firebase-tools/lib/bin/firebase.js', import.meta.url));
if (!existsSync(FIREBASE)) {
  console.error('Falta la herramienta de Firebase: correr  npm install  en la carpeta del proyecto.');
  process.exit(1);
}

const proyecto = process.env['FIREBASE_PROYECTO'] ?? '';
if (!proyecto) {
  console.error('Falta FIREBASE_PROYECTO en .env.');
  process.exit(1);
}

const correr = (cmd: string, args: string[]) => terminar(cmd, spawnSync(cmd, args, { stdio: 'inherit' }));

function terminar(cmd: string, r: ReturnType<typeof spawnSync>): void {
  if (r.error) {
    console.error(`No se pudo ejecutar ${cmd}: ${r.error.message}`);
    process.exit(1);
  }
  if (r.status !== 0) process.exit(r.status ?? 1);
}

/** La herramienta de Firebase con este mismo Node, sin la terminal. */
const firebase = (args: string[]) => correr(process.execPath, [FIREBASE, ...args]);

/** npm run <script>, sin la terminal: el npm-cli.js de npm_execpath con este Node, o la terminal. */
function npmRun(script: string): void {
  const npm = process.env['npm_execpath'] ?? '';
  if (npm && existsSync(npm)) correr(process.execPath, [npm, 'run', script]);
  else terminar('npm', spawnSync(`npm run ${script}`, { stdio: 'inherit', shell: true }));
}

/** Lo que dice git (sin la terminal), o null si git no esta. */
function git(args: string[]): string | null {
  const r = spawnSync('git', args, { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

const commit = git(['rev-parse', '--short', 'HEAD']) ?? 'sin git';

/** El commit de la carpeta, si no hay nada suelto y es el de main en GitHub; si no, dice que hacer y termina. */
function commitParaSubir(): string {
  const cambios = git(['status', '--porcelain']);
  if (cambios === null) {
    console.error('No se pudo leer git: la pagina se sube solo desde un commit (o con -- --forzar).');
    process.exit(1);
  }
  if (cambios) {
    console.error(`Hay cambios sin commitear:\n${cambios}\n\nCommitealos (y pushealos) antes de subir la pagina de todos: si no, lo vivo no queda en git y`);
    console.error('el proximo push a main (el CI) lo volveria atras. Para probarla antes: npm run web:desplegar -- --previa');
    process.exit(1);
  }
  // Lo que hay en GitHub ahora, no lo que esta PC vio la ultima vez (el consejo de revision, 2026-11-21): si algo
  // se subio desde otro lado (el celular), origin/main de aca estaba atrasado y se desplegaba una pagina vieja.
  if (git(['fetch', '--quiet', 'origin', 'main']) === null) {
    console.error('No se pudo consultar GitHub (git fetch origin main): sin saber que hay en main no se sube la pagina. Revisa la conexion.');
    process.exit(1);
  }
  const head = git(['rev-parse', 'HEAD']);
  const main = git(['rev-parse', 'origin/main']);
  if (!head || head !== main) {
    console.error(
      `Este commit (${commit}) no es el de main en GitHub: si main tiene cambios que no estan aca, traelos (git pull); ` +
        'si este commit es nuevo, pushealo (git push). Asi la pagina viva es la de main.',
    );
    process.exit(1);
  }
  return head;
}

const revisado = previa || forzar ? null : commitParaSubir();
if (revisado) {
  console.log('== Revisando tipos y tests antes de subir (npm run typecheck, npm test, npm run reglas)');
  npmRun('typecheck');
  npmRun('test');
  // Tambien se suben las reglas de Firestore: sus tests contra el emulador (Java; server/test/reglas-firestore.test.ts).
  npmRun('reglas');
}
// Node directo, sin la terminal de Windows: su ruta ("C:\Program Files\...")
// tiene un espacio y la terminal la cortaria ahi.
correr(process.execPath, ['server/herramientas/build.ts', '--web']);
if (revisado) {
  console.log('== Revisando que nada haya cambiado mientras tanto');
  if (commitParaSubir() !== revisado) {
    console.error(`La carpeta paso a otro commit mientras se revisaba el ${commit}: no se subio nada. Volve a correr npm run web:desplegar.`);
    process.exit(1);
  }
}
if (previa) {
  // Solo la pagina, en su canal: las reglas de Firestore son unas para todo el proyecto y no cambian.
  firebase(['hosting:channel:deploy', CANAL, '--expires', DURA, '--project', proyecto]);
  console.log(`\nVista previa subida: la direccion es la "Channel URL" de arriba (dura ${DURA.replace('d', ' dias')}).`);
  console.log(`La pagina de todos (https://${proyecto}.web.app) no cambio. Para reemplazarla: npm run web:desplegar`);
  process.exit(0);
}
firebase(['deploy', '--only', 'hosting,firestore:rules', '--project', proyecto, '--message', `commit-${commit}${forzar ? '-forzado' : ''}`, ...(probar ? ['--dry-run'] : [])]);
if (probar) {
  console.log('\nPrueba terminada: no se subio nada. Para subir la pagina: npm run web:desplegar');
  process.exit(0);
}
console.log(`\nPagina publicada en https://${proyecto}.web.app (y https://${proyecto}.firebaseapp.com).`);
console.log('Si todavia no subiste los datos: npm run publicar');
