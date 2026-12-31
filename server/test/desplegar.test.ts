// Los controles de git de web:desplegar (herramientas/desplegar.ts), en un repositorio de prueba: npm, el armado y la
// herramienta de Firebase son de mentira, asi que no sube nada ni sale de la PC.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';

const SERVER = fileURLToPath(new URL('..', import.meta.url));

/** Despliega de mentira; `mientras` es lo que hace otra sesion en la carpeta mientras se arma la pagina. */
function desplegar(mientras: string, argv: string[]) {
  const carpeta = mkdtempSync(join(tmpdir(), 'desplegar-'));
  const repo = join(carpeta, 'repo');
  const escribir = (archivo: string, texto: string) => {
    mkdirSync(dirname(join(repo, archivo)), { recursive: true });
    writeFileSync(join(repo, archivo), texto);
  };
  try {
    for (const f of ['herramientas/desplegar.ts', 'pipeline/opciones.ts']) cpSync(join(SERVER, f), join(repo, 'server', f));
    escribir('package.json', '{ "type": "module" }');
    escribir('.gitignore', 'node_modules/\n');
    escribir('server/herramientas/build.ts', `import { execSync } from 'node:child_process';\nimport { writeFileSync } from 'node:fs';\n${mientras}\n`);
    escribir('node_modules/firebase-tools/lib/bin/firebase.js', "require('node:fs').writeFileSync('../subido', '');");
    writeFileSync(join(carpeta, 'npm.cjs'), '');
    writeFileSync(join(carpeta, 'gitconfig'), '[user]\n\tname = Prueba\n\temail = prueba@prueba.local\n');
    // Vitest en Windows pasa los nombres a mayusculas: sin sacar el de antes, quedarian dos npm_execpath y ganaria el npm de verdad.
    const propias = Object.fromEntries(Object.entries(process.env).filter(([k]) => k.toLowerCase() !== 'npm_execpath'));
    const env = { ...propias, FIREBASE_PROYECTO: 'prueba', npm_execpath: join(carpeta, 'npm.cjs'), GIT_CONFIG_GLOBAL: join(carpeta, 'gitconfig') };
    const git = (...args: string[]) => {
      const r = spawnSync('git', args, { cwd: repo, encoding: 'utf8', env });
      expect(r.status, r.stderr).toBe(0);
    };
    git('init', '--quiet', '--bare', '-b', 'main', '../origin.git');
    git('init', '--quiet', '-b', 'main');
    git('remote', 'add', 'origin', '../origin.git');
    git('add', '.');
    git('commit', '--quiet', '-m', 'Uno');
    git('push', '--quiet', 'origin', 'main');
    const r = spawnSync(process.execPath, ['server/herramientas/desplegar.ts', ...argv], { cwd: repo, encoding: 'utf8', env, timeout: 30_000 });
    return { subio: existsSync(join(carpeta, 'subido')), status: r.status, stderr: r.stderr };
  } finally {
    rmSync(carpeta, { recursive: true, force: true, maxRetries: 5 });
  }
}

const SUELTO = "writeFileSync('a-medio-hacer.ts', '');";
const COMMIT = "execSync('git commit --quiet --allow-empty -m Dos');";
const PUSH = "execSync('git push --quiet origin main');";

test.each([
  ['un archivo suelto', SUELTO, /a-medio-hacer\.ts/],
  ['un commit sin pushear', COMMIT, /no es el de main en GitHub/],
  ['un commit ya pusheado', COMMIT + PUSH, /paso a otro commit/],
])('si mientras se arma la pagina aparece %s, no sube nada', { timeout: 60_000 }, (_nombre, mientras, espera) => {
  const r = desplegar(mientras, []);
  expect(r.stderr).toMatch(espera);
  expect(r).toMatchObject({ subio: false, status: 1 });
});

test.each([
  ['si nada cambia', '', []],
  ['con --forzar, aunque haya algo suelto', SUELTO, ['--forzar']],
])('sube %s', { timeout: 60_000 }, (_nombre, mientras, argv) => {
  expect(desplegar(mientras, argv)).toMatchObject({ subio: true, status: 0 });
});
