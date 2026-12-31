import type { RequestHandler } from 'express';
import { HttpError } from '@visualizador/shared/motor/query';

/*
 * Lo que escribe en la base (un cambio de ruta a mano) o la recarga solo se acepta en JSON: un
 * formulario de otra pagina puede mandar un pedido a 127.0.0.1 sin permiso,
 * pero no con ese tipo (el navegador lo frena, por CORS).
 */
export const soloJsonCon =
  (mensaje: string): RequestHandler =>
  (req, _res, next) => {
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
      next(new HttpError(415, mensaje));
      return;
    }
    next();
  };
