import type { Router } from 'express';
import type { Ruta, RutasServidor } from '@visualizador/shared/contrato';
import type { ServicioMotor } from '../motor.js';
import { soloJsonCon } from '../middlewares/solo-json.js';
import { rutasDelMotor } from './del-motor.js';

/**
 * Lo que se cargo (meta: columnas, filas, tablas de analisis, hasta cuando
 * llegan los datos) y volver a leer la base sin reiniciar (reload, solo del
 * servidor: despues de importar un reporte, el boton Recargar).
 */
export const RUTAS_SISTEMA = ['meta'] as const satisfies readonly Ruta[];

export function rutasSistema(servicio: ServicioMotor): Router {
  const router = rutasDelMotor(RUTAS_SISTEMA, servicio);
  // Solo en JSON, como lo demas que no es leer (solo-json.ts): un formulario de otra pagina no puede forzar la
  // recarga de una base de 10 GB.
  router.post('/reload', soloJsonCon('Recargar se pide como JSON.'), async (_req, res) => {
    await servicio.cargar();
    const respuesta: RutasServidor['reload']['respuesta'] = { rows: servicio.motor.ds.rowCount };
    res.set('cache-control', 'no-store').json(respuesta);
  });
  return router;
}
