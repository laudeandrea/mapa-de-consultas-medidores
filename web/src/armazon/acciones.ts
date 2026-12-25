import { useState } from 'react';
import { hayServidor, recargar } from '../api/api';
import { avisar } from '../estado/avisos';
import { alternarTema, conMapa, useEstado } from '../estado/estado';
import type { NombreIcono } from '../tema/Icono';
import { esSupervisor } from '../app/pestanas';
import { exportarPestana, puedeDescargar, usePuedeExportar } from '../exportar/exportar';
import { esMovil } from '../lib/movil';
import { useHoy } from '../pestanas/mapa/hoy';
import { linkDeVista } from '../pestanas/mapa/vistas';
import type { Formato } from '../exportar/exportar';
import { useSesionPagina } from '../plataforma/pagina';
import { abrirPrivacidad } from './Privacidad';

/*
 * Los botones de la barra de arriba (en el celular, el menu ⋮): recargar (en
 * la pagina web, solo en el menu del celular), el parte del dia, compartir la
 * vista (pagina web), descargar la pestana abierta (Excel, PDF o CSV; no para
 * una cuenta de lector, ni en una pestana sin tabla), privacidad y uso
 * (pagina web), el tema y, al final, cerrar la sesion (pagina web; en la PC,
 * a la derecha de todo). Limpiar los filtros esta en su franja ("Quitar
 * todos"): el usuario, 2026-10-07, sin botones repetidos.
 */

/** Comparte la vista del Mapa: el menu del celular o, en la PC, copia el link. */
function compartirVista(): void {
  const url = linkDeVista();
  if (navigator.share && esMovil()) void navigator.share({ title: 'Vista del mapa', url }).catch(() => {});
  else
    void navigator.clipboard?.writeText(url).then(
      () => avisar('Link copiado: pegalo donde quieras.'),
      () => avisar('No se pudo copiar el link.', true),
    );
}
export interface Accion {
  id: string;
  /** El texto del boton en la PC. */
  texto: string;
  /** El renglon en el menu del celular. */
  menu: string;
  icono: NombreIcono;
  titulo: string;
  visible: boolean;
  disabled?: boolean;
  /** En la PC va en el menu de Descargar. */
  exportar?: boolean;
  /** Solo en el menu del celular: en la barra de la PC no va. */
  soloMenu?: boolean;
  onClick: () => void;
}

export function useAcciones(): Accion[] {
  const tab = useEstado((e) => e.tab);
  const datosAl = useEstado((e) => e.meta.datosAl);
  useEstado((e) => e.rol);
  const hayHoy = useHoy((h) => h.info !== null);
  const [recargando, setRecargando] = useState(false);
  const exportable = usePuedeExportar(tab);
  const tituloExportar = (nombre: string): string => `Descargar en ${nombre} lo que muestra esta pestaña, con sus filtros`;
  // Una cuenta de lector no descarga nada (el usuario, 2026-10-06) y una pestaña sin tabla no tiene qué descargar: ahí no aparece.
  const descarga = puedeDescargar() && exportable;
  const exportar = (formato: Formato): void => void exportarPestana(tab, formato);
  const sesion = useSesionPagina();
  return [
    {
      id: 'recargar',
      texto: recargando ? 'Recargando…' : 'Recargar',
      menu: 'Recargar los datos',
      icono: 'recargar',
      titulo: 'Volver a leer los datos (por ejemplo, después de correr el extractor)',
      visible: true,
      // En la pagina web los datos se traen al entrar (F5 hace lo mismo): solo en el menu del celular, donde no hay F5.
      soloMenu: !hayServidor(),
      disabled: recargando,
      onClick: () => {
        setRecargando(true);
        // El servidor vuelve a leer el archivo (en la pagina web, se trae lo ultimo publicado); los filtros quedan guardados.
        recargar().catch((err: unknown) => {
          avisar(`No se pudo recargar: ${(err as Error).message}`, true);
          setRecargando(false);
        });
      },
    },
    {
      id: 'parte',
      texto: 'Parte del día',
      menu: 'Parte del día (para mandar)',
      icono: 'parte',
      titulo: 'Un PDF con lo del día: lo asignado, lo leído y lo que falta. En el celular se comparte por WhatsApp, mail…',
      // Solo supervisores (dice que rutas faltan), y si hay lo asignado de algun dia.
      visible: hayHoy && esSupervisor(),
      // El parte (solo supervisores) se baja recien al pedirlo.
      onClick: () => void import('../parte/parte').then((m) => m.parteDelDia(datosAl)),
    },
    {
      id: 'compartir',
      texto: 'Compartir vista',
      menu: 'Compartir esta vista del mapa',
      icono: 'compartir',
      titulo: 'Un link con la vista y los filtros del Mapa (sin la búsqueda), para mandar a otro consultor',
      visible: !hayServidor() && conMapa(),
      onClick: compartirVista,
    },
    { id: 'excel', texto: 'Excel (.xlsx)', menu: 'Descargar en Excel (.xlsx)', icono: 'excel', titulo: tituloExportar('Excel (.xlsx)'), visible: descarga, exportar: true, onClick: () => exportar('xlsx') },
    { id: 'pdf', texto: 'PDF', menu: 'Descargar en PDF', icono: 'bajar', titulo: tituloExportar('PDF'), visible: descarga, exportar: true, onClick: () => exportar('pdf') },
    { id: 'csv', texto: 'CSV', menu: 'Descargar en CSV', icono: 'bajar', titulo: tituloExportar('CSV'), visible: descarga, exportar: true, onClick: () => exportar('csv') },
    {
      id: 'privacidad',
      texto: '',
      menu: 'Privacidad y uso',
      icono: 'escudo',
      titulo: 'Privacidad y uso: qué datos muestra la página, qué se registra y las condiciones de uso',
      // Solo en la pagina web: describe lo que la pagina guarda y anota.
      visible: !hayServidor(),
      onClick: abrirPrivacidad,
    },
    { id: 'tema', texto: '', menu: 'Cambiar entre tema claro y oscuro', icono: 'tema', titulo: 'Cambiar entre tema claro y oscuro', visible: true, onClick: alternarTema },
    {
      id: 'salir',
      texto: 'Cerrar sesión',
      menu: 'Cerrar sesión',
      icono: 'salir',
      titulo: 'Cerrar la sesión y borrar de este navegador los datos bajados',
      // En la pagina web con Firebase (la de prueba no tiene sesion).
      visible: !!sesion.salir,
      onClick: () => sesion.salir?.(),
    },
  ];
}
