import { COLUMNAS_HISTORIAL } from '../reglas/reporte.js';
import type { FilaHistorial } from '../reglas/reporte.js';
import { Column, Dataset } from './dataset.js';
import { paqueteFicha, sinContactos, tablaDesdeFilas } from './paquete.js';

/*
 * El historial cargado desde la pagina (Cargar reportes, solo el admin): las
 * visitas de los reportes diarios que todavia no pasaron por la PC, en
 * paquetes chicos repartidos por placa como las fichas (historial-NNN para
 * todos, sin los ordenativos ni quien leyo; gestion-historial-NNN para los supervisores, con
 * ellos). La pagina los suma al historial de la ficha (fuente-web.ts); npm
 * run publicar saca de ahi lo que la PC ya tiene (publicar.ts). El indice de
 * esos paquetes esta en Firestore, en datos/historial; los reportes cargados
 * (quien y que archivo), en CARGAS_HISTORIAL, que lee solo el admin.
 */

/** El paquete de historial de un medidor (como su ficha: "historial-005", "gestion-historial-005"). */
export function nombreHistorial(placa: string, fragmentos: number, gestion: boolean): string {
  return `${gestion ? 'gestion-' : ''}${paqueteFicha(placa, fragmentos).replace(/^ficha-/, 'historial-')}`;
}

/** Si un paquete es del historial cargado desde la pagina. */
export const esHistorial = (nombre: string): boolean => /^(gestion-)?historial-\d+$/.test(nombre);

/**
 * La tabla `lecturas` de un paquete de historial: la de gestion, entera; la de todos, sin los ordenativos ni quien
 * leyo (como las fichas: publicar.ts). Con los mails y telefonos tapados, como lo publicado.
 */
export function tablaHistorial(filas: FilaHistorial[], deGestion: boolean): Dataset {
  const nombres = COLUMNAS_HISTORIAL.filter((c) => deGestion || (c !== 'ordenativos' && c !== 'lector'));
  const base = new Dataset('historial', ',', nombres.map((n, i) => new Column(n, i, [''], new Int32Array(0))), 0, 0, 0, new Date(0), []);
  const ordenadas = [...filas].sort((a, b) => (a.placa + a.dia + a.hora + a.actividad < b.placa + b.dia + b.hora + b.actividad ? -1 : 1));
  return sinContactos(tablaDesdeFilas(base, ordenadas.map((f) => nombres.map((n) => f[n])))).ds;
}

/** Las visitas de una tabla de historial (la de la ficha de la PC o la de un paquete de historial). */
export function filasDeHistorial(ds: Dataset): FilaHistorial[] {
  const v = (c: string, r: number): string => (ds.byName.has(c) ? ds.column(c).value(r) : '');
  const out: FilaHistorial[] = [];
  for (let r = 0; r < ds.rowCount; r++) {
    out.push({ placa: v('placa', r), dia: v('dia', r), hora: v('hora', r), lector: v('lector', r), con_valor: v('con_valor', r), actividad: v('actividad', r), ordenativos: v('ordenativos', r), modo: v('modo', r) });
  }
  return out;
}

/** Un reporte cargado desde la pagina: que archivo, que dias, cuanto sumo, quien (su mail) y cuando (ISO). */
export interface CargaHistorial {
  archivo: string;
  /** Los dias del reporte (AAAA-MM-DD). */
  dias: string[];
  /** Visitas nuevas o cambiadas que sumo al historial. */
  lecturas: number;
  medidores: number;
  usuario: string;
  cuando: string;
}

/**
 * Donde se anotan los reportes cargados desde la pagina (Firestore): solo lo lee el admin (firestore.rules). Hasta
 * 2026-12-17 iban en datos/historial, que leen todos los permitidos, tambien los lectores (con el mail de quien cargo
 * y el nombre del archivo); npm run publicar y Cargar reportes pasan las que encuentran ahi (juntarCargas).
 */
export const CARGAS_HISTORIAL = 'cargas/historial';

/** Los reportes cargados que quedan anotados. */
export const CARGAS_ANOTADAS = 200;

/** Las cargas de un documento de Firestore (lo que no tiene la forma de una carga, fuera). */
export function cargasDe(v: unknown): CargaHistorial[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((c: unknown) => {
    if (!c || typeof c !== 'object') return [];
    const o = c as Record<string, unknown>;
    if (typeof o['archivo'] !== 'string' || typeof o['cuando'] !== 'string') return [];
    return [
      {
        archivo: o['archivo'],
        dias: Array.isArray(o['dias']) ? o['dias'].map(String) : [],
        lecturas: Number(o['lecturas']) || 0,
        medidores: Number(o['medidores']) || 0,
        usuario: String(o['usuario'] ?? ''),
        cuando: o['cuando'],
      },
    ];
  });
}

/** Varias listas de cargas en una: cada carga una vez (por archivo, cuando y quien), la mas nueva primero, hasta CARGAS_ANOTADAS. */
export function juntarCargas(...listas: readonly (readonly CargaHistorial[])[]): CargaHistorial[] {
  const unicas = new Map<string, CargaHistorial>();
  for (const lista of listas) {
    for (const c of lista) {
      const clave = `${c.archivo}|${c.cuando}|${c.usuario}`;
      if (!unicas.has(clave)) unicas.set(clave, c);
    }
  }
  return [...unicas.values()].sort((a, b) => (a.cuando < b.cuando ? 1 : a.cuando > b.cuando ? -1 : 0)).slice(0, CARGAS_ANOTADAS);
}
