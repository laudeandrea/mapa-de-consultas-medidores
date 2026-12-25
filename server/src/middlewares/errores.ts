import type { ErrorRequestHandler } from 'express';
import { HttpError } from '@visualizador/shared/motor/query';

/*
 * Lo que sale mal, como respuesta: en la API, { error } en JSON con el codigo
 * que corresponda (el motor dice cual con HttpError); en lo demas, el texto.
 * Un error que no es del pedido (500) tambien queda en la consola.
 */

/** El codigo y el mensaje de un error, tambien los de Express al leer el cuerpo. */
function traducir(err: unknown): { status: number; mensaje: string } {
  if (err instanceof HttpError) return { status: err.status, mensaje: err.message };
  const e = err as { type?: unknown; status?: unknown; message?: unknown };
  if (e?.type === 'entity.parse.failed') return { status: 400, mensaje: 'JSON inválido.' };
  if (e?.type === 'entity.too.large') return { status: 413, mensaje: 'Cuerpo de la peticion demasiado grande.' };
  if (typeof e?.status === 'number' && e.status >= 400 && e.status < 500) {
    return { status: e.status, mensaje: e.status === 403 ? 'Ruta inválida' : e.status === 404 ? 'No encontrado' : String(e.message ?? 'Pedido inválido.') };
  }
  return { status: 500, mensaje: String(e?.message ?? err) };
}

export const errores: ErrorRequestHandler = (err, req, res, _next) => {
  const { status, mensaje } = traducir(err);
  if (status >= 500) console.error(err);
  if (res.headersSent) {
    res.end();
    return;
  }
  if (req.originalUrl.startsWith('/api/')) {
    res.status(status).set('cache-control', 'no-store').json({ error: mensaje });
    return;
  }
  res.status(status).type('text/plain; charset=utf-8').send(mensaje);
};
