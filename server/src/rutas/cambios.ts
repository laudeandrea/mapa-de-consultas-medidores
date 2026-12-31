import { Router } from 'express';
import type { Ruta } from '@visualizador/shared/contrato';
import { soloJsonCon } from '../middlewares/solo-json.js';
import type { ServicioMotor } from '../motor.js';
import { rutasDelMotor } from './del-motor.js';

/**
 * Los cambios de ruta o secuencia hechos a mano (la ficha del medidor, un
 * admin): verlos y guardarlos en medidores.db (tabla cambios_ruta). El que
 * escribe, solo en JSON (ver solo-json.ts).
 */
export const RUTAS_CAMBIOS = ['cambio-ruta', 'cambio-ruta/ver'] as const satisfies readonly Ruta[];

export function rutasCambios(servicio: ServicioMotor): Router {
  const router = Router();
  router.use(rutasDelMotor(['cambio-ruta/ver'], servicio), rutasDelMotor(['cambio-ruta'], servicio, [soloJsonCon('El cambio se manda como JSON.')]));
  return router;
}
