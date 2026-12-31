// candado.ts
//
// Un solo npm run publicar a la vez (el consejo de revision, 2026-11-21): dos
// a la vez (uno a mano y la actualizacion automatica, o uno por Remote
// Control) suben partes y manifiestos cruzados, y el barrido de uno puede
// borrar las partes que el otro acaba de subir. El candado es un archivo con
// el numero de proceso y la hora; si quedo de un publicar que se corto (el
// proceso ya no existe), se saca solo.

import { readFileSync, rmSync, writeFileSync } from 'node:fs';

export type Candado = { soltar: () => void };

/** Si el proceso sigue vivo (en Windows y en Linux: la senal 0 solo pregunta). */
function vivo(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    // EPERM: existe, pero es de otro usuario.
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Toma el candado `archivo`, o devuelve quien lo tiene (con desde cuando) si
 * otro proceso vivo lo tiene. `pid` es para los tests.
 */
export function tomarCandado(archivo: string, pid = process.pid): Candado | { ocupado: string } {
  for (let intento = 0; intento < 2; intento++) {
    try {
      writeFileSync(archivo, JSON.stringify({ pid, desde: new Date().toISOString() }), { flag: 'wx' });
      let suelto = false;
      const soltar = () => {
        if (suelto) return;
        suelto = true;
        rmSync(archivo, { force: true });
      };
      process.once('exit', soltar);
      return { soltar };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err;
    }
    let otro: { pid?: number; desde?: string } = {};
    try {
      otro = JSON.parse(readFileSync(archivo, 'utf8')) as typeof otro;
    } catch {
      // A medio escribir o roto: se trata como de un proceso que ya no esta.
    }
    if (typeof otro.pid === 'number' && vivo(otro.pid)) return { ocupado: `proceso ${otro.pid}, desde ${otro.desde ?? '?'}` };
    // De un publicar que se corto: se saca y se vuelve a intentar una vez.
    rmSync(archivo, { force: true });
  }
  return { ocupado: 'no se pudo tomar el candado' };
}
