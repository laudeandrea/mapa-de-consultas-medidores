import express from 'express';
import type { Request } from 'express';

/*
 * El cuerpo de los pedidos. Las consultas van en JSON (hasta 4 MB: con cientos
 * de valores elegidos no entran en una direccion) y la exportacion a CSV, en
 * un formulario. Los dos se leen aunque el pedido no diga de que tipo es, como
 * antes; lo que escribe (un cambio de ruta) solo se acepta en JSON (ver solo-json.ts).
 */

export const LIMITE_CUERPO = '4mb';

export const cuerpoJson = express.json({ limit: LIMITE_CUERPO, type: () => true });

export const cuerpoFormulario = express.urlencoded({ extended: false, limit: LIMITE_CUERPO, type: () => true });

/**
 * Los datos de un pedido: el cuerpo JSON de un POST o los parametros de la
 * direccion de un GET (como texto: el motor los convierte y los controla).
 */
export function datosDelPedido(req: Request): Record<string, unknown> {
  if (req.method === 'GET' || req.method === 'HEAD') return Object.fromEntries(new URL(req.originalUrl, 'http://localhost').searchParams);
  const cuerpo: unknown = req.body;
  return cuerpo && typeof cuerpo === 'object' && !Array.isArray(cuerpo) ? (cuerpo as Record<string, unknown>) : {};
}
