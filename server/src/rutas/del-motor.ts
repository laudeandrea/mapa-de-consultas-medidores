import { Router } from 'express';
import type { Request, RequestHandler, Response } from 'express';
import { METODOS } from '@visualizador/shared/contrato';
import type { Ruta } from '@visualizador/shared/contrato';
import { cuerpoJson, datosDelPedido } from '../middlewares/cuerpo.js';
import type { ServicioMotor } from '../motor.js';

/*
 * Las rutas que responde el motor, armadas desde el contrato de la API: cada
 * una con su metodo (GET o POST, ver METODOS en @visualizador/shared/contrato)
 * en /api/<ruta>. El servidor no decide nada del pedido: se lo pasa al motor,
 * que lo controla, y devuelve lo que responde (sin guardar en cache).
 */
export function rutasDelMotor(rutas: readonly Ruta[], servicio: ServicioMotor, antes: RequestHandler[] = []): Router {
  const router = Router();
  for (const ruta of rutas) {
    const responder = async (req: Request, res: Response): Promise<void> => {
      const respuesta = await servicio.motor.api(ruta, datosDelPedido(req));
      res.set('cache-control', 'no-store').json(respuesta);
    };
    if (METODOS[ruta] === 'GET') router.get(`/${ruta}`, ...antes, responder);
    else router.post(`/${ruta}`, ...antes, cuerpoJson, responder);
  }
  return router;
}
