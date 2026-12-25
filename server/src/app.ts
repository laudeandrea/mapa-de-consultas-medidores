import express from 'express';
import type { Express } from 'express';
import { estaticos } from './estaticos.js';
import { errores } from './middlewares/errores.js';
import { seguridad } from './middlewares/seguridad.js';
import { soloLocal } from './middlewares/solo-local.js';
import type { ServicioMotor } from './motor.js';
import { crearApi } from './rutas/api.js';

/*
 * El servidor de la PC, sin ponerlo a escuchar (asi las pruebas lo usan
 * entero): las cabeceras de seguridad, la API en /api (del contrato de
 * @visualizador/shared) y la pagina. Lo pone a escuchar main.ts, solo en
 * 127.0.0.1 salvo que se pida otra cosa.
 */
export interface OpcionesApp {
  servicio: ServicioMotor;
  /** La carpeta de la pagina; null: la que viaja adentro del .exe. */
  carpetaPublica: string | null;
  /** false si el servidor se abrio a la red a proposito (--host 0.0.0.0): no se controla el Host (solo-local.ts). */
  controlarHost?: boolean;
}

export function crearApp({ servicio, carpetaPublica, controlarHost = true }: OpcionesApp): Express {
  const app = express();
  app.disable('x-powered-by');
  // Las respuestas de la API no se guardan (no-store): no hace falta ETag.
  app.set('etag', false);
  app.use(seguridad);
  // Solo pedidos hechos a esta PC, y ninguna escritura desde otra pagina (DNS rebinding, CSRF).
  app.use(soloLocal({ controlarHost }));
  app.use('/api', crearApi(servicio));
  app.use(estaticos(carpetaPublica));
  app.use(errores);
  return app;
}
