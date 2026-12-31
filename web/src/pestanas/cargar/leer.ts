import { historialDeReporte, horasDeLectura, leerHoja, tipoDeHoja } from '@visualizador/shared/reglas/reporte';
import type { FilaHistorial, Registro } from '@visualizador/shared/reglas/reporte';
import { librerias } from '../informes/librerias';

/*
 * Lee en el navegador un "Reporte de lecturas por Zona-Contratista" (el
 * archivo crudo, como lo baja el portal) y arma el historial de visitas que
 * va a la ficha de cada medidor, con las mismas reglas que la PC
 * (shared/src/reglas/reporte.ts). Lo que no va al historial (cliente,
 * cuenta, consumos, coordenadas) no sale del navegador.
 */

export interface ReporteLeido {
  archivo: string;
  visitas: FilaHistorial[];
  /** Los dias del reporte (AAAA-MM-DD), en orden. */
  dias: string[];
  medidores: number;
}

/** Una celda como texto, como la lee el importador de la PC (los numeros tal cual: fechas y horas de Excel). */
const texto = (v: unknown): string => (v == null ? '' : typeof v === 'string' ? v : String(v));

export async function leerReporte(archivo: File): Promise<ReporteLeido> {
  const { XLSX } = await librerias();
  const libro = XLSX.read(await archivo.arrayBuffer(), { type: 'array', dense: true, cellHTML: false, cellFormula: false, cellText: false });
  const hojas = (tipo: 'lecturas' | 'ordenativos'): [string, string[][]][] =>
    libro.SheetNames.filter((n) => tipoDeHoja(n) === tipo).map((n) => [n, XLSX.utils.sheet_to_json(libro.Sheets[n], { header: 1, raw: true, defval: '' }).map((f) => f.map(texto))]);
  const deLecturas = hojas('lecturas');
  if (!deLecturas.length) throw new Error(`${archivo.name}: no parece un reporte de lecturas por Zona-Contratista (no tiene la hoja "Total Lecturas").`);
  const lecturas: Registro[] = [];
  for (const [nombre, filas] of deLecturas) lecturas.push(...leerHoja(filas, 'lecturas', nombre));
  const horaDe = horasDeLectura(lecturas);
  const ordenativos: Registro[] = [];
  for (const [nombre, filas] of hojas('ordenativos')) ordenativos.push(...leerHoja(filas, 'ordenativos', nombre, horaDe));
  const visitas = historialDeReporte(lecturas, ordenativos);
  if (!visitas.length) throw new Error(`${archivo.name}: no tiene lecturas con lector.`);
  return {
    archivo: archivo.name,
    visitas,
    dias: [...new Set(visitas.map((v) => v.dia))].sort(),
    medidores: new Set(visitas.map((v) => v.placa)).size,
  };
}
