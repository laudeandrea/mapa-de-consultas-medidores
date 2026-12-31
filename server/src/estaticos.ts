import { createHash } from 'node:crypto';
import { extname, join } from 'node:path';
import express, { Router } from 'express';
import type { RequestHandler } from 'express';
import { HttpError } from '@visualizador/shared/motor/query';
import { archivoIncrustado } from './entorno.js';

/*
 * Los archivos de la pagina: del disco (lo que arma npm run build) o, en el
 * .exe, de adentro del ejecutable. Cualquier otra direccion que no sea de la
 * API devuelve la pagina (index.html). Sin cache fuerte: el navegador pregunta
 * siempre si cambio (no-cache, con ETag), asi una version nueva se ve al
 * recargar.
 */

const TIPOS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

const soloLectura = (metodo: string): boolean => metodo === 'GET' || metodo === 'HEAD';

/** La pagina desde una carpeta del disco. */
function delDisco(carpeta: string): Router {
  const router = Router();
  router.use(
    express.static(carpeta, {
      index: 'index.html',
      cacheControl: false,
      dotfiles: 'ignore',
      setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache'),
    }),
  );
  const pagina = join(carpeta, 'index.html');
  router.use((req, res, next) => {
    if (!soloLectura(req.method)) {
      next();
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(pagina, (err) => {
      if (err) next(err);
    });
  });
  return router;
}

/** La pagina desde adentro del .exe (ver herramientas/exe.ts). */
const incrustados: RequestHandler = (req, res, next) => {
  if (!soloLectura(req.method)) {
    next();
    return;
  }
  let ruta: string;
  try {
    ruta = decodeURIComponent(req.path).replace(/^\/+/, '');
  } catch {
    next(new HttpError(400, 'Ruta inválida'));
    return;
  }
  if (ruta.split(/[/\\]/).includes('..')) {
    next(new HttpError(403, 'Ruta inválida'));
    return;
  }
  if (ruta === '') ruta = 'index.html';
  let cuerpo = archivoIncrustado(ruta);
  if (!cuerpo) {
    ruta = 'index.html';
    cuerpo = archivoIncrustado(ruta);
  }
  if (!cuerpo) {
    next();
    return;
  }
  const etag = `W/"${createHash('sha1').update(cuerpo).digest('hex').slice(0, 16)}"`;
  if (req.headers['if-none-match'] === etag) {
    res.status(304).end();
    return;
  }
  res.writeHead(200, {
    'content-type': TIPOS[extname(ruta).toLowerCase()] ?? 'application/octet-stream',
    'content-length': String(cuerpo.length),
    etag,
    'cache-control': 'no-cache',
  });
  res.end(req.method === 'HEAD' ? undefined : cuerpo);
};

/** La pagina: de esa carpeta, o de adentro del .exe si no hay carpeta. */
export function estaticos(carpeta: string | null): Router {
  if (carpeta) return delDisco(carpeta);
  const router = Router();
  router.use(incrustados);
  return router;
}
