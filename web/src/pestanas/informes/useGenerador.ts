import { useState } from 'react';
import { leerSolapas } from './bolson/generar';
import { mensaje, plural, soltarArchivo } from './comun';
import { armarZip, esExcel, tamanoLegible, TIPO_DOCX } from './docx';
import { bajar, librerias, pintar } from './librerias';
import type { JSZip, SheetJS } from './librerias';

/*
 * Lo que hacen igual las pestanas de informes (Informes de bolson y Auditoria
 * interna): elegir el Excel (o soltarlo) y leer sus solapas, leer lo elegido
 * y mostrar la lista (todos marcados), marcar y desmarcar, "Generar" un Word
 * por cada marcado (sin bajar nada), "Descargar todo (.zip)" o cada Word, el
 * avance y los errores (en la pestana, no como avisos: asi nada del Excel va
 * al registro de errores de la pagina). Cada pestana pone sus solapas, sus
 * campos (Elaborado por, el periodo...) y como se arma cada Word.
 */

/** El Excel elegido: su nombre, lo que se muestra de el, sus bytes (se leen una vez) y sus solapas. */
export interface ArchivoExcel {
  nombre: string;
  detalle: string;
  bytes: Uint8Array;
  solapas: string[];
}

/** Cada Word de la lista: su archivo y como se lo nombra en el avance. */
export interface Elemento {
  archivo: string;
  titulo: string;
}

export function useGenerador<D>(elementos: (d: D) => Elemento[]) {
  const [archivo, setArchivo] = useState<ArchivoExcel | null>(null);
  const [datos, setDatos] = useState<D | null>(null);
  const [marcados, setMarcados] = useState<Set<number>>(new Set());
  /** Los Word armados, por indice en la lista (solo los de los marcados). */
  const [words, setWords] = useState<Map<number, Uint8Array>>(new Map());
  const [listo, setListo] = useState(false);
  const [zip, setZip] = useState<Blob | null>(null);
  const [avance, setAvance] = useState<{ texto: string; parte: number } | null>(null);
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [encima, setEncima] = useState(false);
  const lista = datos ? elementos(datos) : [];
  const todos = (d: D): Set<number> => new Set(elementos(d).map((_, i) => i));

  /** Descarta los Word y el zip armados (cambio lo marcado, un campo o la solapa): hay que generar de nuevo. */
  const olvidarWords = (): void => {
    setWords(new Map());
    setListo(false);
    setZip(null);
  };

  /** Lee lo elegido del Excel (armar, con SheetJS) y muestra la lista, todos marcados; null si no se pudo. */
  const leer = async (texto: string, armar: (XLSX: SheetJS) => D): Promise<D | null> => {
    setDatos(null);
    olvidarWords();
    setError('');
    setAvance({ texto, parte: 0.1 });
    try {
      const { XLSX } = await librerias();
      await pintar();
      const d = armar(XLSX);
      setDatos(d);
      setMarcados(todos(d));
      setAvance(null);
      return d;
    } catch (e) {
      setAvance(null);
      setError(mensaje(e, 'No se pudo leer el Excel'));
      return null;
    }
  };

  /** Elige el Excel: lee sus solapas y sigue con lo de la pestana (elegir las solapas por defecto y leer). */
  const elegir = async (f: File | undefined, seguir: (a: ArchivoExcel) => Promise<unknown>): Promise<void> => {
    if (!f || ocupado) return;
    setError('');
    setDatos(null);
    olvidarWords();
    setArchivo(null);
    if (!esExcel(f.name)) {
      setError('Elegí un archivo de Excel (.xlsx).');
      return;
    }
    setOcupado(true);
    setAvance({ texto: 'Leyendo las solapas del Excel…', parte: 0.05 });
    try {
      const [{ XLSX }, bytes] = await Promise.all([librerias(), f.arrayBuffer().then((b) => new Uint8Array(b))]);
      await pintar();
      const solapas = leerSolapas(XLSX, bytes);
      const a = { nombre: f.name, detalle: `${f.name} · ${tamanoLegible(f.size)} · ${plural(solapas.length, 'solapa', 'solapas')}`, bytes, solapas };
      setArchivo(a);
      await seguir(a);
    } catch (e) {
      setAvance(null);
      setError(mensaje(e, 'No se pudo leer el Excel'));
    } finally {
      setOcupado(false);
    }
  };

  /** Algo que tarda con todo bloqueado (volver a leer al cambiar una solapa). */
  const ocupar = (fn: () => Promise<unknown>): void => {
    if (ocupado) return;
    setOcupado(true);
    void fn().finally(() => setOcupado(false));
  };

  const cambiarMarcas = (nuevos: Set<number>): void => {
    if (ocupado) return;
    setMarcados(nuevos);
    olvidarWords();
    setAvance(null);
    setError('');
  };

  const marcar = (i: number, si: boolean): void => {
    const nuevos = new Set(marcados);
    if (si) nuevos.add(i);
    else nuevos.delete(i);
    cambiarMarcas(nuevos);
  };

  /** Cambia algo que va en los Word (Elaborado por, el periodo): los armados quedan viejos. */
  const cambiarInforme = (fn: () => void): void => {
    fn();
    if (words.size) {
      olvidarWords();
      setAvance(null);
    }
  };

  /** Arma el Word de cada marcado (armar: el de uno, por su indice en la lista); no baja nada. Devuelve los indices armados (null si no termino bien). */
  const generar = async (armar: (JSZip: JSZip, d: D, i: number) => Promise<Uint8Array>): Promise<number[] | null> => {
    if (!datos || ocupado || !marcados.size) return null;
    setOcupado(true);
    setError('');
    olvidarWords();
    const elegidos = [...marcados].sort((a, b) => a - b);
    const hechos = new Map<number, Uint8Array>();
    try {
      const { JSZip } = await librerias();
      for (const [n, i] of elegidos.entries()) {
        const el = lista[i];
        if (!el) continue;
        setAvance({ texto: `Armando el Word ${n + 1} de ${elegidos.length}: ${el.titulo}…`, parte: 0.05 + (0.95 * n) / elegidos.length });
        await pintar();
        hechos.set(i, await armar(JSZip, datos, i));
        setWords(new Map(hechos));
      }
      setListo(true);
      setAvance({ texto: `Listo: ${plural(elegidos.length, 'documento', 'documentos')} de Word. Bajalos todos en un .zip o de a uno desde la lista; el resumen para pasar, con Resumen (PDF).`, parte: 1 });
      return elegidos;
    } catch (e) {
      olvidarWords();
      setAvance(null);
      setError(mensaje(e, 'No se pudieron generar los informes'));
      return null;
    } finally {
      setOcupado(false);
    }
  };

  /** El zip con los Word armados, en el orden de la lista (se arma una vez). */
  const descargarZip = async (nombre: string): Promise<void> => {
    if (!datos || !listo || ocupado) return;
    if (zip) {
      bajar(zip, nombre);
      return;
    }
    setOcupado(true);
    try {
      const { JSZip } = await librerias();
      const archivos = [...words.entries()].sort(([a], [b]) => a - b).map(([i, bytes]) => ({ nombre: lista[i]?.archivo ?? `${i}.docx`, bytes }));
      const blob = await armarZip(JSZip, archivos);
      setZip(blob);
      bajar(blob, nombre);
    } catch (e) {
      setError(mensaje(e, 'No se pudo armar el .zip'));
    } finally {
      setOcupado(false);
    }
  };

  /** Baja un Word ya armado. */
  const descargarWord = (i: number): void => {
    const w = words.get(i);
    const el = lista[i];
    if (w && el) bajar(new Blob([w as BlobPart], { type: TIPO_DOCX }), el.archivo);
  };

  return {
    archivo,
    datos,
    lista,
    marcados,
    words,
    listo,
    avance,
    error,
    ocupado,
    encima,
    todos,
    leer,
    elegir,
    ocupar,
    cambiarMarcas,
    marcar,
    cambiarInforme,
    generar,
    descargarZip,
    descargarWord,
    /** Soltar el Excel en cualquier parte de la pestana. */
    arrastre: (alSoltar: (f: File | undefined) => void) => soltarArchivo(ocupado, setEncima, alSoltar),
  };
}
