import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import type { Filter } from '@visualizador/shared/contrato';
import { marcaExportacion as marca, QUIEN_EN_LA_PC, sinFormula } from '@visualizador/shared/reglas/exportacion';
import { rangoEnTexto } from '@visualizador/shared/reglas/fechas';
import { avisar } from '../estado/avisos';
import { estado } from '../estado/estado';
import type { TabName } from '../estado/estado';
import { esMovil } from '../lib/movil';
import type { ColumnaPdf } from './pdf';

/*
 * Exportar lo que se esta viendo, en CSV, Excel (.xlsx) o PDF (igual que la
 * version anterior, src/client/exportar.ts). Los botones de arriba exportan la
 * pestana abierta: cada pestana registra como arma su tabla (con los mismos
 * filtros, busqueda y orden que en pantalla). El CSV lleva ";" y BOM para que
 * Excel lo abra en columnas; el Excel se arma en xlsx.ts y el PDF en pdf.ts.
 * Todo se genera en el navegador. Cada archivo dice quien lo bajo y cuando (la
 * primera linea del CSV y del Excel, el pie de cada pagina del PDF): son datos
 * personales. El armado del Excel y del PDF (xlsx.ts, pdf.ts) se baja recien al
 * exportar: no va en lo que carga la pagina al abrir.
 */

export interface TablaExportable {
  /** Nombre del archivo, sin extension ni fecha ("precontrol"). */
  nombre: string;
  titulo: string;
  /** Filtros y totales, para el detalle bajo el titulo del PDF. */
  detalle: string[];
  columnas: ColumnaPdf[];
  filas: string[][];
  /** La ultima fila es el total: en el PDF va en negrita. */
  conTotal?: boolean;
}

/** Mas filas que esto no entran en un PDF razonable: se exportan las primeras y se avisa. */
export const LIMITE_PDF = 5000;

export type Formato = 'csv' | 'xlsx' | 'pdf';

/** Como se llama cada formato en los avisos. */
export const NOMBRE_FORMATO: Record<Formato, string> = { csv: 'CSV', xlsx: 'Excel', pdf: 'PDF' };

/**
 * Como arma cada pestana su tabla. Devuelve 'hecho' si ese formato lo resolvio
 * de otra forma (el CSV de la vista principal lo arma el servidor o el motor),
 * o null si no tiene nada para exportar.
 */
export type Exportador = (formato: Formato) => Promise<TablaExportable | 'hecho' | null>;
const exportadores = new Map<TabName, Exportador>();
/** Cambia con cada pestana que se registra, para prender los botones de exportar. */
const useRegistrados = create<{ n: number }>()(() => ({ n: 0 }));

/** Cada pestana dice como arma su tabla para exportar. */
export function registrarExportador(tab: TabName, fn: Exportador): void {
  exportadores.set(tab, fn);
  useRegistrados.setState((s) => ({ n: s.n + 1 }));
}

/**
 * Lo mismo desde un componente: registra la pestana al montarse (quedan
 * montadas: no se borra) y siempre llama a la ultima version de `fn`, con los
 * filtros de ese momento.
 */
export function useExportador(tab: TabName, fn: Exportador): void {
  const ultima = useRef(fn);
  ultima.current = fn;
  useEffect(() => registrarExportador(tab, (formato) => ultima.current(formato)), [tab]);
}

/** Si la pestana tiene una tabla para exportar (se actualiza cuando se registra). */
export function usePuedeExportar(tab: TabName): boolean {
  useRegistrados((s) => s.n);
  return exportadores.has(tab);
}

/** Quien usa la pagina (en la pagina web, su mail): lo pone la sesion. */
let quienExporta = (): string => QUIEN_EN_LA_PC;
export function ponerQuienExporta(fn: () => string): void {
  quienExporta = fn;
}

/** "2026-09-25_1430", para el nombre del archivo. */
function sello(): string {
  const d = new Date();
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

/** "25/09/2026 14:30", para el detalle del PDF. */
export function ahora(): string {
  const d = new Date();
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** "Exportado por ana@mail.com el 26/09/2026 10:15. Datos personales: no compartir." */
export const marcaExportacion = (): string => marca(quienExporta(), ahora());

/**
 * Una cuenta de lector no descarga nada (el usuario, 2026-10-06: "es una web
 * solo de consultas"): sus botones no estan y, si igual se llega aca, no baja.
 */
export const puedeDescargar = (): boolean => estado().rol !== 'lector';
const NO_DESCARGA = 'Las cuentas de lector solo consultan: no se puede descargar.';

function descargar(datos: BlobPart, tipo: string, archivo: string): void {
  if (!puedeDescargar()) {
    avisar(NO_DESCARGA, true);
    return;
  }
  const url = URL.createObjectURL(new Blob([datos], { type: tipo }));
  const a = document.createElement('a');
  a.href = url;
  a.download = archivo;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Baja un archivo ya armado (la imagen de un medidor); una cuenta de lector no baja nada. */
export const descargarArchivo = (datos: Blob, archivo: string): void => descargar(datos, datos.type, archivo);

/** Para que Excel lea el CSV como UTF-8. */
const BOM = String.fromCharCode(0xfeff);

const campoCsv = (texto: string): string => {
  const v = sinFormula(texto);
  return /[;"\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
};

export function descargarCsv(t: TablaExportable): void {
  const lineas = [campoCsv(marcaExportacion()), t.columnas.map((c) => campoCsv(c.titulo)).join(';'), ...t.filas.map((f) => f.map((v) => campoCsv(v ?? '')).join(';'))];
  descargar(BOM + lineas.join('\r\n') + '\r\n', 'text/csv;charset=utf-8', `${t.nombre}_${sello()}.csv`);
}

/** La planilla de Excel: las mismas filas que el CSV, con fechas y numeros de verdad y los filtros de Excel. */
export async function descargarXlsx(t: TablaExportable): Promise<void> {
  const { armarXlsx } = await import('./xlsx');
  const bytes = await armarXlsx({ hoja: t.titulo, marca: marcaExportacion(), columnas: t.columnas, filas: t.filas });
  descargar(bytes as BlobPart, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `${t.nombre}_${sello()}.xlsx`);
}

async function pdfDe(t: TablaExportable): Promise<Uint8Array> {
  const { armarPdf } = await import('./pdf');
  return armarPdf({ titulo: t.titulo, detalle: [...t.detalle, `Generado el ${ahora()}`], columnas: t.columnas, filas: t.filas, conTotal: t.conTotal ?? false, marca: marcaExportacion() });
}

export async function descargarPdf(t: TablaExportable): Promise<void> {
  descargar((await pdfDe(t)) as BlobPart, 'application/pdf', `${t.nombre}_${sello()}.pdf`);
}

/**
 * Un PDF para mandar (el parte del dia): en el celular, con el menu de
 * compartir de Android (WhatsApp, mail...); si no se puede, se descarga.
 */
export async function compartirPdf(t: TablaExportable): Promise<'compartido' | 'descargado'> {
  const bytes = await pdfDe(t);
  const nombre = `${t.nombre}_${sello()}.pdf`;
  const archivo = new File([bytes as BlobPart], nombre, { type: 'application/pdf' });
  if (esMovil() && navigator.canShare?.({ files: [archivo] })) {
    try {
      await navigator.share({ files: [archivo], title: t.titulo });
      return 'compartido';
    } catch (err) {
      if ((err as Error).name === 'AbortError') return 'compartido';
    }
  }
  descargar(bytes as BlobPart, 'application/pdf', nombre);
  return 'descargado';
}

/**
 * Exporta la pestana abierta y avisa como le fue: cuantas filas, o que esa
 * pestana no tiene una tabla para exportar.
 */
export async function exportarPestana(tab: TabName, formato: Formato): Promise<void> {
  if (!puedeDescargar()) {
    avisar(NO_DESCARGA, true);
    return;
  }
  const fn = exportadores.get(tab);
  if (!fn) {
    avisar('Esta pestaña no tiene una tabla para exportar.', true);
    return;
  }
  avisar(`Armando el ${NOMBRE_FORMATO[formato]}…`);
  try {
    // 'hecho': la pestana lo resolvio sola (el CSV de la vista principal lo arma el servidor o el motor) y ya aviso.
    const t = await fn(formato);
    if (t === 'hecho') return;
    if (!t) {
      avisar('Esta pestaña no tiene una tabla para exportar.', true);
      return;
    }
    if (formato === 'csv') descargarCsv(t);
    else if (formato === 'xlsx') await descargarXlsx(t);
    else await descargarPdf(t);
    avisar(`Listo: ${t.filas.length.toLocaleString('es-AR')} ${t.filas.length === 1 ? 'fila' : 'filas'} en ${NOMBRE_FORMATO[formato]}.`);
  } catch (err) {
    avisar(`No se pudo exportar: ${(err as Error).message}`, true);
  }
}

/** Los filtros de la tabla principal y la busqueda, en palabras (para el detalle del PDF). */
export function describirFiltros(filters: Filter[], search: string | undefined, etiquetas: Map<string, string> = new Map()): string[] {
  const out: string[] = [];
  for (const f of filters) {
    const col = etiquetas.get(f.col) ?? f.col;
    if (f.kind === 'in') out.push(`${col}${f.negate ? ' (sin)' : ''}: ${f.values.map((v) => v || '(vacío)').join(', ')}`);
    else if (f.kind === 'text') out.push(`${col}${f.negate ? ' no' : ''} contiene "${f.value}"`);
    else if (f.kind === 'range') out.push(`${col} entre ${f.min ?? '…'} y ${f.max ?? '…'}`);
    else if (f.kind === 'fecha') out.push(`${col}: ${rangoEnTexto(f.desde ?? '', f.hasta ?? '')}`);
    else if (f.kind === 'lista') continue;
    else out.push(`${col}: ${f.only === 'empty' ? 'vacío' : 'con dato'}`);
  }
  const busqueda = search?.trim();
  if (busqueda) out.push(`Búsqueda: "${busqueda}"`);
  return out;
}
