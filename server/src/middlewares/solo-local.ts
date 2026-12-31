import type { RequestHandler } from 'express';
import { HttpError } from '@visualizador/shared/motor/query';

/*
 * El servidor de la PC solo atiende pedidos hechos a el mismo (el consejo de
 * revision, 2026-11-21).
 *
 *   - Host: 127.0.0.1, localhost o [::1] (con cualquier puerto). Una pagina
 *     de internet abierta en el navegador puede hacer que su nombre apunte a
 *     127.0.0.1 ("DNS rebinding") y leer /api como si fuera de aca: sus pedidos
 *     llegan con el Host de esa pagina, y aca se rechazan. Si el servidor se
 *     abre a la red a proposito (--host 0.0.0.0), no se controla el Host
 *     (main.ts ya avisa que los datos quedan en la red).
 *   - Lo que no es GET ni HEAD (recargar, una revision, un cambio de ruta):
 *     si el navegador dice que viene de otro sitio (Sec-Fetch-Site:
 *     cross-site, u Origin de otro lado), se rechaza.
 */

const LOCALES = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

/** El nombre de un Host ("127.0.0.1:8080" -> "127.0.0.1", "[::1]:8080" -> "[::1]"), en minusculas. */
export function nombreDeHost(host: string): string {
  const h = host.trim().toLowerCase();
  if (h.startsWith('[')) return h.slice(0, h.indexOf(']') + 1);
  const i = h.lastIndexOf(':');
  return i >= 0 && h.indexOf(':') === i ? h.slice(0, i) : h;
}

export const esLocal = (host: string): boolean => LOCALES.has(nombreDeHost(host));

/** `controlarHost`: false cuando el servidor se abrio a la red a proposito (--host 0.0.0.0 u otra IP). */
export function soloLocal({ controlarHost = true }: { controlarHost?: boolean } = {}): RequestHandler {
  return (req, _res, next) => {
    if (controlarHost && !esLocal(String(req.headers.host ?? ''))) {
      next(new HttpError(403, 'Este servidor solo atiende en esta PC (127.0.0.1).'));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      const sitio = String(req.headers['sec-fetch-site'] ?? '');
      const origen = String(req.headers.origin ?? '');
      let deOtroLado = sitio === 'cross-site';
      // "null": la propia pagina manda Referrer-Policy no-referrer, y con eso el navegador pone Origin: null en sus
      // formularios (la descarga del CSV y del Excel). Ahi decide Sec-Fetch-Site, que el navegador pone siempre.
      if (origen && origen !== 'null') {
        try {
          const o = new URL(origen);
          deOtroLado ||= controlarHost ? !esLocal(o.host) : o.host !== String(req.headers.host ?? '');
        } catch {
          deOtroLado = true;
        }
      }
      if (deOtroLado) {
        next(new HttpError(403, 'Pedido de otra página: rechazado.'));
        return;
      }
    }
    next();
  };
}
