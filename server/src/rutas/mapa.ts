import type { Router } from 'express';
import type { Ruta } from '@visualizador/shared/contrato';
import type { ServicioMotor } from '../motor.js';
import { rutasDelMotor } from './del-motor.js';

/** El mapa: la densidad, los puntos de lo que se ve, las zonas de las rutas */
export const RUTAS_MAPA = ['map', 'points', 'areas'] as const satisfies readonly Ruta[];

export const rutasMapa = (servicio: ServicioMotor): Router => rutasDelMotor(RUTAS_MAPA, servicio);
