import { Router } from 'express';
import type { Request, Response } from 'express';
import { asSpec } from '@visualizador/shared/motor/motor';
import { HttpError } from '@visualizador/shared/motor/query';
import type { QuerySpec } from '@visualizador/shared/contrato';
import { marcaExportacion, QUIEN_EN_LA_PC } from '@visualizador/shared/reglas/exportacion';
import { fechaHoraAR } from '@visualizador/shared/reglas/fechas';
import { cuerpoFormulario } from '../middlewares/cuerpo.js';
import type { ServicioMotor } from '../motor.js';

/*
 * Exportar a CSV la vista principal con la consulta de la pantalla (/api/export,
 * solo del servidor). Acepta GET (comodo para scripts) y POST desde un
 * formulario: con muchos valores elegidos, la consulta no entra en una
 * direccion. El CSV sale por partes (sin armarlo entero en memoria), con ";",
 * BOM para Excel y, en la primera linea, quien lo bajo y cuando.
 */
export function rutasExportar(servicio: ServicioMotor): Router {
  const router = Router();
  const exportar = (req: Request, res: Response): void => {
    const datos =
      req.method === 'POST'
        ? new URLSearchParams(Object.entries((req.body ?? {}) as Record<string, unknown>).map(([k, v]): [string, string] => [k, String(Array.isArray(v) ? v[0] : v)]))
        : new URL(req.originalUrl, 'http://localhost').searchParams;
    let spec: QuerySpec;
    try {
      spec = asSpec(JSON.parse(datos.get('spec') ?? '{}'));
    } catch {
      throw new HttpError(400, 'Parámetro "spec" inválido.');
    }
    const { motor } = servicio;
    const { filas, columnas } = motor.exportar(spec, (datos.get('cols') ?? '').split(',').filter(Boolean));
    volcar(res, motor.csv(filas, columnas, marcaExportacion(QUIEN_EN_LA_PC, fechaHoraAR(new Date()))));
  };
  router.get('/export', exportar);
  router.post('/export', cuerpoFormulario, exportar);
  return router;
}

/**
 * Manda el CSV por bloques, esperando al navegador cuando se llena lo que tiene pendiente. Si el navegador corta
 * (cancelo la descarga), deja de armarlo; si armarlo falla a mitad de camino (ya salieron las cabeceras), corta la
 * respuesta: el error de un bloque que se arma esperando al navegador ('drain') ya no lo ve Express y tiraba el servidor.
 */
function volcar(res: Response, bloques: Generator<string>): void {
  const sello = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  res.writeHead(200, {
    'content-type': 'text/csv; charset=utf-8',
    'content-disposition': `attachment; filename="seleccion-${sello}.csv"`,
    'cache-control': 'no-store',
  });
  let cortado = false;
  res.once('close', () => {
    cortado = true;
  });
  const escribir = (): void => {
    try {
      for (let b = bloques.next(); !b.done; b = bloques.next()) {
        if (cortado) return;
        if (!res.write(b.value)) {
          res.once('drain', escribir);
          return;
        }
      }
      res.end();
    } catch (err) {
      console.error('Exportar CSV:', err);
      res.destroy(err as Error);
    }
  };
  escribir();
}
