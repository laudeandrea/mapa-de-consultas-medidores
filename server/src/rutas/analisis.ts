import type { Router } from 'express';
import type { Ruta } from '@visualizador/shared/contrato';
import type { ServicioMotor } from '../motor.js';
import { rutasDelMotor } from './del-motor.js';

/** Las tablas de analisis (dias de cada ruta, reincidentes) y el historial de un medidor. */
export const RUTAS_ANALISIS = ['analisis', 'lecturas', 'ultima-lectura'] as const satisfies readonly Ruta[];

export const rutasAnalisis = (servicio: ServicioMotor): Router => rutasDelMotor(RUTAS_ANALISIS, servicio);
