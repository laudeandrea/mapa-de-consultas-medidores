import type { Tono } from '../tema/tokens';
import { fold } from './formato';

/*
 * El tono de cada estado (de la ruta y del pedido de lectura), el mismo
 * significado de siempre: completado (verde), en curso (ambar), pendiente
 * (indigo, con un aro hueco: todavia no empezo), cancelado o vencido (rojo) y
 * otro (gris). El motor ya los pasa a castellano al cargar; igual se reconocen
 * los valores en ingles de la API por si llegan tal cual.
 */
const TONOS: Record<string, Tono> = {
  finished: 'ok',
  finalizada: 'ok',
  finalizado: 'ok',
  completed: 'ok',
  completada: 'ok',
  completado: 'ok',
  in_progress: 'run',
  en_curso: 'run',
  paused: 'run',
  pausada: 'run',
  pausado: 'run',
  pending: 'todo',
  pendiente: 'todo',
  not_started: 'todo',
  sin_iniciar: 'todo',
  assigned: 'todo',
  asignada: 'todo',
  asignado: 'todo',
  unassigned: 'todo',
  sin_asignar: 'todo',
  cancelled: 'mal',
  canceled: 'mal',
  cancelada: 'mal',
  cancelado: 'mal',
  expired: 'mal',
  vencida: 'mal',
  vencido: 'mal',
};

/** Columnas que se muestran como estado, con su luz. */
export const esColumnaEstado = (nombre: string): boolean => nombre === 'estado_ruta' || nombre === 'estado';

export const tonoDe = (valor: string): Tono => TONOS[fold(valor).trim().replace(/[\s-]+/g, '_')] ?? 'neu';
