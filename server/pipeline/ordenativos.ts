// ordenativos.ts
//
// Arma la tabla `ordenativos` de medidores.db con lo que trae el reporte
// mensual importado (server/pipeline/importar-reporte.ts): una fila por ordenativo de
// cada lectura, es decir por medidor, fecha y hora de lectura y codigo, con
// sus datos juntos en `detalle` ("situacion detectada: Industrial · texto
// adicional: persiana baja") y los de esa lectura (lector, actividad, ruta,
// secuencia, ciclo, zona, direccion y partido). Si ya se cargo el catalogo de
// codigos (server/pipeline/importar-codigos.ts), cada fila lleva tambien la
// descripcion de su codigo. Es lo que muestran la pestana Ordenativos y el
// detalle de cada medidor en el visualizador.
//
// Se rearma entera al importar un reporte y con `npm run extraer -- --vistas`.
// Sale de reporte_ordenativos y reporte_lecturas, que no se tocan: ahi queda
// cada dato tal cual vino en el Excel.
//
// El ordenativo se une a su lectura por placa, fecha y hora. Algunos dias del
// reporte traen la hora de la lectura sin los segundos (el 06 y el 07/08/2026,
// en la hoja "Total Masivo": "17:02:00" contra "17:02:48" del ordenativo);
// entonces se toma la lectura de ese minuto, y el ordenativo queda con la hora
// de su lectura, asi el recorrido, la ficha y los analisis los encuentran.

import type { DatabaseSync } from 'node:sqlite';
import { empezarRearmado } from './rearmado.ts';

/** Nombre legible de cada dato de un ordenativo (el resto: los guiones bajos pasan a espacios). */
const DATOS = {
  situacion_detectada: 'situación detectada',
  texto_adicional: 'texto adicional',
  texto_adicional_opcion: 'opción',
  numero_ruta: 'número de ruta',
  numero: 'número',
  entrecalle_1: 'entre calle 1',
  entrecalle_2: 'entre calle 2',
  fecha_retiro: 'fecha de retiro',
  estado_oblea: 'estado de la oblea',
  fecha_instalacion: 'fecha de instalación',
  ubicacion_medidor: 'ubicación del medidor',
  tipo_medidor: 'tipo de medidor',
  fabricacion: 'fabricación',
};

/** Valores que vienen pegados. */
const VALORES = { nosepuededetectar: 'no se puede detectar' };

const texto = (s: string) => `'${s.replace(/'/g, "''")}'`;
const existe = (db: DatabaseSync, nombre: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nombre);

/**
 * Rearma la tabla. Devuelve cuantos ordenativos tiene, o null si todavia no
 * se importo ningun reporte. Con `dias` (una tabla con la columna dia, la de
 * rearmarDias en incremental.ts), solo rearma los ordenativos de esos dias:
 * borra los que tenia y los vuelve a armar igual que el rearmado entero.
 */
export function armarOrdenativos(db: DatabaseSync, dias?: string): number | null {
  if (!existe(db, 'reporte_ordenativos')) return null;
  // Despues de esto siempre viene armarAnalisis, que saca la marca al terminar (rearmado.ts).
  empezarRearmado(db, 'ordenativos');
  const select = sqlOrdenativos(db, dias ? `WHERE fecha_lectura IN (SELECT dia FROM ${dias})` : '');
  db.exec('BEGIN');
  try {
    if (dias) {
      db.exec(`DELETE FROM ordenativos WHERE fecha_lectura IN (SELECT dia FROM ${dias})`);
      db.exec(`INSERT INTO ordenativos ${select}`);
    } else {
      db.exec('DROP TABLE IF EXISTS ordenativos');
      db.exec(`CREATE TABLE ordenativos AS ${select}`);
      db.exec('CREATE INDEX ordenativos_medidor ON ordenativos (medidor)');
      // Para buscar los ordenativos de una lectura (el recorrido de un lector, los analisis).
      db.exec('CREATE INDEX ordenativos_lectura ON ordenativos (placa, fecha_lectura, hora_lectura)');
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return (db.prepare('SELECT count(*) AS n FROM ordenativos').get() as { n: number }).n;
}

/** La consulta que arma las filas de la tabla, de los ordenativos del reporte que pasan `filtro` (un WHERE o ''). */
function sqlOrdenativos(db: DatabaseSync, filtro: string): string {
  const dato = `CASE desc_dato ${Object.entries(DATOS).map(([k, v]) => `WHEN ${texto(k)} THEN ${texto(v)}`).join(' ')}
                ELSE replace(desc_dato, '_', ' ') END`;
  // Varias opciones vienen separadas (y terminadas) con "|".
  const valor = `CASE valor ${Object.entries(VALORES).map(([k, v]) => `WHEN ${texto(k)} THEN ${texto(v)}`).join(' ')}
                 ELSE TRIM(replace(COALESCE(valor, ''), '|', ', '), ', ') END`;
  // De la lectura: la primera fila de esa placa, fecha y hora (la misma
  // lectura puede venir repetida con otra coordenada); si no hay, la de ese
  // minuto sin segundos (ver arriba).
  const hayLecturas = existe(db, 'reporte_lecturas');
  const lectura = hayLecturas
    ? `LEFT JOIN reporte_lecturas l ON l.rowid = COALESCE(
         (SELECT m.rowid FROM reporte_lecturas m
          WHERE m.placa = i.placa AND m.fecha_lectura = i.fecha_lectura AND m.horario_lectura = i.horario_lectura
          ORDER BY m.rowid LIMIT 1),
         (SELECT m.rowid FROM reporte_lecturas m
          WHERE m.placa = i.placa AND m.fecha_lectura = i.fecha_lectura AND m.horario_lectura = substr(i.horario_lectura, 1, 6) || '00'
          ORDER BY m.rowid LIMIT 1))`
    : '';
  const de = (col: string) => (hayLecturas ? `l.${col}` : 'NULL');
  // La descripcion de cada codigo, del catalogo ("531" -> "Visita sin dato con o sin movimiento").
  const hayCodigos = existe(db, 'codigos_ordenativos');
  const codigo = hayCodigos
    ? `LEFT JOIN codigos_ordenativos c ON CAST(c.codigo AS INTEGER) = CAST(i.ordenativo AS INTEGER)`
    : '';

  return `
      WITH i AS (
        SELECT medidor, placa, fecha_lectura, horario_lectura, ordenativo,
               group_concat(CASE WHEN desc_dato IS NOT NULL THEN ${dato} || ': ' || ${valor} END,
                            ' · ' ORDER BY CAST(orden AS INTEGER)) AS detalle
        FROM reporte_ordenativos ${filtro}
        GROUP BY placa, fecha_lectura, horario_lectura, ordenativo
      )
      SELECT i.medidor, i.placa, i.fecha_lectura, ${hayLecturas ? 'COALESCE(l.horario_lectura, i.horario_lectura)' : 'i.horario_lectura'} AS hora_lectura,
             -- Con dos cifras, como en la minuta: "06" (el 24 o el 531 quedan igual).
             CASE WHEN i.ordenativo GLOB '[0-9]*' AND i.ordenativo NOT GLOB '*[^0-9]*'
                  THEN printf('%02d', CAST(i.ordenativo AS INTEGER)) ELSE i.ordenativo END AS ordenativo,
             ${hayCodigos ? 'COALESCE(c.descripcion, c.titulo)' : 'NULL'} AS descripcion, i.detalle,
             ${de('lector')} AS lector, ${de('tipo_actividad')} AS tipo_actividad,
             ${de('ruta')} AS ruta, ${de('recorrido')} AS secuencia, ${de('ciclo')} AS ciclo,
             ${de('zona')} AS zona,
             ${hayLecturas ? `NULLIF(TRIM(COALESCE(l.calle, '') || ' ' || COALESCE(l.numero, '')), '')` : 'NULL'} AS direccion,
             ${de('localidad')} AS partido
      FROM i ${lectura} ${codigo}
      ORDER BY i.fecha_lectura DESC, i.horario_lectura DESC, i.medidor, CAST(i.ordenativo AS INTEGER)`;
}
