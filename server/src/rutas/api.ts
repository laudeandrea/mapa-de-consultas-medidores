import { Router } from 'express';
import type { Ruta } from '@visualizador/shared/contrato';
import { HttpError } from '@visualizador/shared/motor/query';
import type { ServicioMotor } from '../motor.js';
import { RUTAS_ANALISIS, rutasAnalisis } from './analisis.js';
import { RUTAS_CAMBIOS, rutasCambios } from './cambios.js';
import { RUTAS_CONSULTA, rutasConsulta } from './consulta.js';
import { rutasExportar } from './exportar.js';
import { RUTAS_MAPA, rutasMapa } from './mapa.js';
import { RUTAS_ORDENATIVOS, rutasOrdenativos } from './ordenativos.js';
import { RUTAS_SISTEMA, rutasSistema } from './sistema.js';

/*
 * La API del servidor (/api/...): las rutas del contrato, por area, mas las
 * que son solo del servidor (volver a leer la base y exportar el CSV). Lo que
 * no es ninguna de esas es un 404 en JSON.
 */

type Atendidas =
  | (typeof RUTAS_CONSULTA)[number]
  | (typeof RUTAS_MAPA)[number]
  | (typeof RUTAS_ANALISIS)[number]
  | (typeof RUTAS_ORDENATIVOS)[number]
  | (typeof RUTAS_CAMBIOS)[number]
  | (typeof RUTAS_SISTEMA)[number];

/** Si una ruta del contrato no esta en ninguna area, esto no compila: el servidor tiene que atenderlas todas. */
export const TODAS_ATENDIDAS: [Exclude<Ruta, Atendidas>] extends [never] ? true : never = true;

export function crearApi(servicio: ServicioMotor): Router {
  const api = Router();
  api.use(
    rutasSistema(servicio),
    rutasConsulta(servicio),
    rutasMapa(servicio),
    rutasAnalisis(servicio),
    rutasOrdenativos(servicio),
    rutasCambios(servicio),
    rutasExportar(servicio),
  );
  api.use((_req, _res, next) => next(new HttpError(404, 'Ruta no encontrada')));
  return api;
}
