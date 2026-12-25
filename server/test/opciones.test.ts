import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { ErrorDeOpciones, leerOpciones } from '../pipeline/opciones.ts';

/* Una opcion mal escrita o sin el -- del medio no se ignora (opciones.ts): antes llevaba a extraer al portal de la distribuidora. */

const DEF = {
  vistas: { type: 'boolean' },
  'solo-nuevas': { type: 'boolean' },
  lupas: { type: 'string' },
} as const;

const error = (argv: string[], entorno: NodeJS.ProcessEnv = {}) => {
  try {
    leerOpciones('extraer', DEF, argv, entorno);
  } catch (e) {
    expect(e).toBeInstanceOf(ErrorDeOpciones);
    return (e as Error).message;
  }
  throw new Error('no corto');
};

test('lee las opciones conocidas y los argumentos sueltos', () => {
  const r = leerOpciones('extraer', DEF, ['--solo-nuevas', '--lupas', '200', 'suelto'], {});
  expect(r.valores).toEqual({ 'solo-nuevas': true, lupas: '200' });
  expect(r.posicionales).toEqual(['suelto']);
  expect(leerOpciones('extraer', DEF, [], {}).valores).toEqual({});
});

test('una opcion desconocida corta y sugiere la parecida', () => {
  expect(error(['--vista'])).toMatch(/no conozco la opcion --vista \(quisiste decir --vistas\?\)/);
  expect(error(['--solonuevas'])).toMatch(/quisiste decir --solo-nuevas/);
  expect(error(['--cualquiera'])).not.toMatch(/quisiste/);
  expect(error(['-vistas'])).toMatch(/no conozco la opcion -v/);
});

test('una opcion de texto sin valor, o una de si/no con valor, corta', () => {
  expect(error(['--solo-nuevas', '--lupas'])).toMatch(/--lupas necesita un valor/);
  expect(error(['--vistas=no'])).toMatch(/--vistas no lleva valor/);
});

test('si npm se quedo con la opcion (falta el --), corta y muestra como escribirlo', () => {
  expect(error([], { npm_config_vistas: 'true' })).toMatch(/npm se quedo con --vistas.*npm run extraer -- --vistas/);
  expect(error([], { npm_config_solo_nuevas: 'true', npm_config_lupas: '5' })).toMatch(/npm run extraer -- --solo-nuevas --lupas <valor>/);
  // Otras variables de npm no molestan.
  expect(leerOpciones('extraer', DEF, ['--vistas'], { npm_config_cache: 'x', npm_lifecycle_event: 'extraer' }).valores).toEqual({ vistas: true });
});

/** Corre el comando en una carpeta vacia: tiene que terminar con ese error, sin haber hecho nada ahi. */
function cortaAntesDeEmpezar(script: string, argv: readonly string[], espera: RegExp, entorno: NodeJS.ProcessEnv = {}): void {
  const carpeta = mkdtempSync(join(tmpdir(), 'opciones-'));
  try {
    // Sin token ni proyecto: aunque el chequeo fallara, no podria ir al portal ni a Firebase.
    const env = { ...process.env, PORTAL_TOKEN: '', PORTAL_UTILITY_ID: '', FIREBASE_PROYECTO: '', FIREBASE_CLAVE: '', ...entorno };
    const r = spawnSync(process.execPath, [fileURLToPath(new URL(`../${script}`, import.meta.url)), ...argv], { cwd: carpeta, encoding: 'utf8', env, timeout: 30_000 });
    expect(r.stderr).toMatch(espera);
    expect(r.status).toBe(1);
    // No abrio ni creo ninguna base.
    expect(readdirSync(carpeta)).toEqual([]);
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
}

test.each([
  ['pipeline/extraer-medidores.ts', ['--vista'], /no conozco la opcion --vista/],
  ['pipeline/extraer-medidores.ts', ['--rutas', 'cinco'], /--rutas N/],
  ['pipeline/publicar.ts', ['--probra'], /quisiste decir --probar/],
  ['pipeline/publicar.ts', ['probar'], /publicar no lleva argumentos sueltos \(probar\)/],
  ['pipeline/actualizar.ts', ['reporte.xlsx', '--sin-publicarr'], /quisiste decir --sin-publicar/],
  ['pipeline/importar-reporte.ts', ['reporte.xlsx', '--rearmar'], /no conozco la opcion --rearmar/],
  ['pipeline/importar-codigos.ts', ['minuta.docx', '--foto'], /quisiste decir --fotos/],
  ['pipeline/respaldo.ts', ['--podar', '--prober'], /quisiste decir --probar/],
  ['pipeline/respaldo.ts', ['--probar'], /--probar va con --podar/],
  ['herramientas/desplegar.ts', ['--previo'], /quisiste decir --previa/],
])('%s %j termina con error antes de hacer nada', (script, argv, espera) => cortaAntesDeEmpezar(script, argv, espera));

test.each([
  ['pipeline/extraer-medidores.ts', 'vistas'],
  // La exportacion a CSV se saco: sin el --, npm se queda con la opcion y extraer no tiene que ir al portal.
  ['pipeline/extraer-medidores.ts', 'solo_csv'],
  ['pipeline/publicar.ts', 'probar'],
  ['pipeline/respaldo.ts', 'probar'],
  ['herramientas/desplegar.ts', 'previa'],
])('%s sin el -- del medio (npm se queda con %s) termina con error', (script, opcion) =>
  cortaAntesDeEmpezar(script, [], /falta el -- del medio/, { [`npm_config_${opcion}`]: 'true' }),
);
