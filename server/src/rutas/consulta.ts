import type { Router } from 'express';
import type { Ruta } from '@visualizador/shared/contrato';
import type { ServicioMotor } from '../motor.js';
import { rutasDelMotor } from './del-motor.js';

/** Consultar la vista principal: filas, una fila, valores de una columna, resumenes, el buscador y las direcciones parecidas. */
export const RUTAS_CONSULTA = ['rows', 'row', 'facets', 'groups', 'suggest', 'direcciones'] as const satisfies readonly Ruta[];

export const rutasConsulta = (servicio: ServicioMotor): Router => rutasDelMotor(RUTAS_CONSULTA, servicio);
