import type { Meta } from '@visualizador/shared/contrato';
import { hayServidor } from '../api/api';
import type { NombreIcono } from '../tema/Icono';
import { conMapa, estado, useEstado } from '../estado/estado';
import type { Rol, TabName } from '../estado/estado';

/*
 * Las pestanas, en el orden que pidio el usuario (2026-10-06): Mapa (un
 * lector, en su lugar, Mis rutas: 2026-12-24) | Ordenativos | y abajo de todo los Informes (primero los de bolson y despues
 * los de auditoria interna) y Cargar reportes. La pagina es de consulta de
 * medidores, rutas, zonas, ciclos y ubicaciones: las pestanas que estaban
 * ocultas (Tabla, No leidos, Reincidentes, Consumos, Lectores, Jornadas,
 * Rendimiento, Errores, Multas y los ordenativos del reporte mensual) y Cierres
 * con I se borraron (el usuario, 2026-12-20 y 2026-12-21).
 */

export interface Pestana {
  id: TabName;
  nombre: string;
  /** Nombre en la barra de abajo del celular. */
  corto: string;
  icono: NombreIcono;
  grupo: 'Medidores' | 'Calidad' | 'Informes';
  /** Lo que muestra (al pasar el mouse y en "Más"). */
  ayuda: string;
  /** En la barra de abajo del celular (las demas, en "Más"). */
  principal?: boolean;
}

export const PESTANAS: Pestana[] = [
  { id: 'mapa', nombre: 'Mapa', corto: 'Mapa', icono: 'mapa', grupo: 'Medidores', ayuda: 'Los medidores en el mapa o en la lista', principal: true },
  { id: 'rutas', nombre: 'Mis rutas', corto: 'Mis rutas', icono: 'ruta', grupo: 'Medidores', ayuda: 'Las rutas que tenés asignadas y si ya están confirmadas', principal: true },
  { id: 'consulta', nombre: 'Ordenativos', corto: 'Ordenativos', icono: 'ordenativos', grupo: 'Calidad', principal: true, ayuda: 'Qué significa cada código de ordenativo: planilla y minuta de controles de calidad' },
  {
    id: 'informes',
    // Los dos informes con nombres parejos, bajo el separador INFORMES (el usuario, 2026-10-07).
    nombre: 'Errores de bolsón',
    corto: 'Errores de bolsón',
    icono: 'informes',
    grupo: 'Informes',
    ayuda: 'Informes de errores de bolsón: un Word por lector (la semana y el acumulado del año) a partir del Excel. El Excel no sale de tu navegador'
  },
  {
    id: 'auditoria',
    nombre: 'Auditorías internas',
    corto: 'Auditorías internas',
    icono: 'check',
    grupo: 'Informes',
    ayuda: 'Informes de auditorías internas: un Word por auditoría (lector, ruta y día) a partir del Excel de las auditorías del período. El Excel no sale de tu navegador',
  },
  {
    // Solo el admin y solo en la pagina web (el usuario, 2026-11-19): en la PC se actualiza con npm run actualizar.
    id: 'cargar',
    nombre: 'Cargar reportes',
    corto: 'Cargar reportes',
    icono: 'subir',
    grupo: 'Informes',
    ayuda: 'Sumá al historial de cada medidor las lecturas de los reportes de lecturas por Zona-Contratista, sin pasar por la PC',
  },
];

/**
 * Lo de gestion: no para un lector (el usuario, 2026-09-29). Los informes (de bolson y de auditoria interna) no usan
 * datos publicados (leen el Excel que se elige), pero arman los informes de los lectores.
 */
export const DE_GESTION: TabName[] = ['informes', 'auditoria', 'cargar'];
/** Los automatizadores de informes (de bolson y de auditoria interna) y Cargar reportes: solo el admin (el usuario, 2026-10-07 y 2026-11-19). */
export const SOLO_ADMIN: TabName[] = ['informes', 'auditoria', 'cargar'];
/** Solo en la pagina web: en la PC los reportes se cargan con npm run actualizar. */
const SOLO_WEB: TabName[] = ['cargar'];

/** Ve lo de gestion (quien leyo cada visita, los ordenativos cargados): un supervisor o el admin. */
export const esSupervisor = (): boolean => estado().rol !== 'lector';
export const esAdmin = (): boolean => estado().rol === 'admin';

/** Las pestanas que se ven con estos datos y este rol. */
export function pestanasVisibles(meta: Meta, rol: Rol): Pestana[] {
  return PESTANAS.filter((p) => {
    if (p.id === 'mapa' && !conMapa({ rol })) return false;
    if (p.id === 'rutas' && rol !== 'lector') return false;
    if (p.id === 'consulta' && !meta.codigos) return false;
    if (rol === 'lector' && DE_GESTION.includes(p.id)) return false;
    if (rol !== 'admin' && SOLO_ADMIN.includes(p.id)) return false;
    if (hayServidor() && SOLO_WEB.includes(p.id)) return false;
    return true;
  });
}

/** Cambia de pestana: una de gestion (para un lector) o un informe (si no es el admin) va al Mapa (un lector, de ahi a Mis rutas: soloLoDelRol). */
export function cambiarPestana(pedida: TabName): void {
  const tab = (!esSupervisor() && DE_GESTION.includes(pedida)) || (!esAdmin() && SOLO_ADMIN.includes(pedida)) ? 'mapa' : pedida;
  useEstado.setState({ tab });
}
