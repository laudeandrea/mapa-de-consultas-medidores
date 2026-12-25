import { spawn } from 'node:child_process';
import type { Server } from 'node:http';

/*
 * Poner el servidor a escuchar (por defecto solo en 127.0.0.1) y abrir el
 * navegador. Si el puerto esta ocupado y no se eligio a mano, prueba con los
 * siguientes (hasta 20).
 */

/** Escucha en el puerto pedido; si esta ocupado, en los siguientes. Devuelve el puerto. */
export function escuchar(servidor: Server, puerto: number, host: string, puertoElegido: boolean): Promise<number> {
  return new Promise((listo, fallo) => {
    let actual = puerto;
    const alFallar = (err: NodeJS.ErrnoException): void => {
      if (err.code === 'EADDRINUSE' && !puertoElegido && actual - puerto < 20) {
        console.log(`El puerto ${actual} esta ocupado, probando con ${actual + 1}...`);
        actual++;
        intentar();
        return;
      }
      if (err.code === 'EADDRINUSE') {
        fallo(new Error(`El puerto ${actual} esta ocupado. Proba con --port ${actual + 1}`));
        return;
      }
      fallo(err);
    };
    const intentar = (): void => {
      servidor.once('error', alFallar);
      servidor.listen(actual, host, () => {
        servidor.removeListener('error', alFallar);
        listo(actual);
      });
    };
    intentar();
  });
}

/** Abre la direccion en el navegador predeterminado (si no se puede, queda escrita en la consola). */
export function abrirNavegador(url: string): void {
  try {
    // `start` de cmd es lo que respeta el navegador predeterminado en Windows.
    const [programa, args] =
      process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [url]];
    const hijo = spawn(programa, args, { detached: true, stdio: 'ignore' });
    // Sin el programa (un Linux sin xdg-open) el error llega despues: que no corte el servidor.
    hijo.on('error', () => {});
    hijo.unref();
  } catch {
    /* la direccion esta en pantalla */
  }
}
