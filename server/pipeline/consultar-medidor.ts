// consultar-medidor.ts
//
// Muestra todo lo que hay en medidores.db sobre uno o varios medidores: sus
// datos actuales, los de su ruta (zona, ciclo, contratista...), el historial
// completo de pedidos de lectura y sus ordenativos del reporte mensual. No
// llama a la API.
//
//   npm run medidor -- 10002302               (todos los medidores con ese numero)
//   npm run medidor -- 1000234-340            (la placa completa: ese medidor)
//   npm run medidor -- 10002302 10002303

import { DatabaseSync } from 'node:sqlite';
import type { SQLOutputValue } from 'node:sqlite';
import { existsSync } from 'node:fs';

/** Una fila de la base, con todas sus columnas. */
type Fila = Record<string, SQLOutputValue>;
type Medidor = Fila & { placa: string; routes_to_read_id: number | null; route_external_id: string | null; meter_number: string; meter_type: string | null };
type Ruta = Fila & { id: number; external_id: string | null; read_cycle: string | null; route_type: string | null };

const DB_PATH = 'medidores.db';
const numeros = process.argv.slice(2).filter((a) => !a.startsWith('-'));

if (numeros.length === 0) {
  console.error('Indica uno o mas numeros de medidor:  npm run medidor -- 10002302');
  process.exit(1);
}
if (!existsSync(DB_PATH)) {
  console.error(`No existe ${DB_PATH}. Primero corre: npm run extraer`);
  process.exit(1);
}

const db = new DatabaseSync(DB_PATH, { readOnly: true });

/** Imprime un objeto como "campo: valor", salteando los vacios. */
function bloque(titulo: string, fila: Fila, omitir: string[] = []): void {
  console.log(`\n== ${titulo} ==`);
  const campos = Object.entries(fila).filter(([k, v]) => v !== null && v !== '' && !omitir.includes(k));
  const ancho = Math.max(...campos.map(([k]) => k.length));
  for (const [k, v] of campos) console.log(`  ${k.padEnd(ancho)}  ${v}`);
}

const hayOrdenativos = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ordenativos'").get();

/** Ordenativos del reporte mensual de una placa, de la lectura mas nueva a la mas vieja. */
function ordenativos(placa: string): void {
  if (!hayOrdenativos) return;
  const filas = db.prepare(`
    SELECT fecha_lectura AS fecha, hora_lectura AS hora, ordenativo, descripcion, detalle, lector, tipo_actividad AS actividad
    FROM ordenativos WHERE placa = ?
    ORDER BY fecha_lectura DESC, hora_lectura DESC, CAST(ordenativo AS INTEGER)
  `).all(placa);
  console.log(`\n== Ordenativos del reporte mensual (${filas.length}) ==`);
  if (filas.length) console.table(filas.map((f) => ({ ...f })));
}

const hayPadron = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'padron'").get();

for (const pedido of numeros) {
  // Un numero ("1000234") puede ser de varios medidores; la placa ("1000234-340"), de uno.
  const [numero = '', tipo] = pedido.split('-');
  const medidores = db
    .prepare(`SELECT * FROM medidores WHERE meter_number = ? ${tipo ? 'AND meter_type = ?' : ''} ORDER BY meter_type`)
    .all(...(tipo ? [numero, tipo] : [numero])) as Medidor[];
  // Medidores que solo estan en el reporte (el padron los tiene a todos).
  const soloReporte = hayPadron
    ? db
        .prepare(`SELECT * FROM padron WHERE medidor = ? ${tipo ? 'AND placa = ?' : ''} AND fuente = 'reporte' ORDER BY placa`)
        .all(...(tipo ? [numero, pedido] : [numero])) as (Fila & { placa: string })[]
    : [];
  const total = medidores.length + soloReporte.length;
  if (!total) {
    console.log(`\nMedidor ${pedido}: no esta en la base.`);
    continue;
  }
  if (total > 1) console.log(`\nEl numero ${numero} es de ${total} medidores distintos: ${[...medidores.map((m) => m.placa), ...soloReporte.map((m) => m.placa)].join(', ')}.`);

  for (const medidor of medidores) {
    console.log(`\n############ Medidor ${medidor.placa} ############`);
    bloque('Pedido mas reciente', medidor, ['n', 'zone_name', 'zone_code', 'contractor', 'district', 'ruta_city',
      'density', 'risk', 'route_type', 'ruta_status', 'ruta_lector', 'cycle_end_date', 'telemetry', 'prorogued']);

    // La instancia de ruta del pedido; si no vino en el listado, todas las del mismo numero.
    const propia = db.prepare('SELECT * FROM rutas WHERE id = ?').get(medidor.routes_to_read_id) as Ruta | undefined;
    const rutas = propia
      ? [propia]
      : (db.prepare('SELECT * FROM rutas WHERE external_id = ? ORDER BY cycle_end_date DESC').all(medidor.route_external_id) as Ruta[]);
    for (const r of rutas) bloque(`Ruta ${r.external_id} (instancia ${r.id}, ciclo ${r.read_cycle}, tipo ${r.route_type})`, r);

    const pedidos = db.prepare(`
      SELECT id, corrida, read_at AS fecha_lectura, request_type_label AS tipo, status AS estado,
             assigned_to AS lector, route_external_id AS ruta, read_cycle AS ciclo,
             read_latitude AS latitud, read_longitude AS longitud, fotos
      FROM pedidos WHERE meter_number = ? AND meter_type = ?
      ORDER BY read_at IS NULL, read_at DESC, id DESC
    `).all(medidor.meter_number, medidor.meter_type);
    console.log(`\n== Historial de pedidos (${pedidos.length}) ==`);
    console.table(pedidos.map((p) => ({ ...p })));
    ordenativos(medidor.placa);
  }
  for (const m of soloReporte) {
    console.log(`\n############ Medidor ${m.placa} (solo en el reporte) ############`);
    bloque('Padron', m);
    ordenativos(m.placa);
  }
}

db.close();
