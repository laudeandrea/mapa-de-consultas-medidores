import type { Router } from 'express';
import type { Ruta } from '@visualizador/shared/contrato';
import type { ServicioMotor } from '../motor.js';
import { rutasDelMotor } from './del-motor.js';

/** Los ordenativos: el catalogo de codigos (con sus fotos de ejemplo), los de cada medidor, los medidores con un codigo y cuantas veces aparece cada uno. */
export const RUTAS_ORDENATIVOS = ['ordenativos', 'lista-ordenativo', 'conteo-ordenativos', 'codigos', 'fotos-codigo'] as const satisfies readonly Ruta[];

export const rutasOrdenativos = (servicio: ServicioMotor): Router => rutasDelMotor(RUTAS_ORDENATIVOS, servicio);
