import { Suspense, useState } from 'react';
import Box from '@mui/material/Box';
import { descargarCsv, pedir } from '../../api/api';
import { avisar } from '../../estado/avisos';
import { armarConsulta, conLista, estado, useEstado } from '../../estado/estado';
import { describirFiltros, LIMITE_PDF, useExportador } from '../../exportar/exportar';
import type { TablaExportable } from '../../exportar/exportar';
import { esColumnaCiclo } from '../../lib/ciclos';
import { esColumnaEstado } from '../../lib/estados';
import { fmt } from '../../lib/formato';
import { precargada } from '../../app/precarga';
import { FichasFiltros } from '../../armazon/FichasFiltros';
import { FranjaVista } from './FranjaVista';
import { MapaPrincipal } from './MapaPrincipal';
import { useCerca } from './Cerca';
import { consultaDelMapa, describirVista, verDireccionesCercanas } from './vistas';

/*
 * La pestana Mapa: la franja (Mapa | Lista, las vistas, Filtros), los filtros
 * puestos y los medidores en el mapa o en la lista. Lo que ya se abrio queda
 * armado al pasar de uno a otro (el mapa no pierde donde estaba).
 *
 * La Lista va aparte (2026-11-05): el arranque procesa unos 40 KB menos (la
 * Lista y su lista virtual). Quien la tiene la prepara en un rato libre
 * despues de arrancar (precarga.tsx); un lector no la tiene y nunca la baja.
 */
const Lista = precargada(() => import('./Lista').then((m) => m.Lista), () => conLista());

/** La tabla principal para el PDF y el Excel: las columnas visibles, con los filtros de la pantalla, hasta `tope` filas. */
async function exportablePrincipal(tope: number): Promise<TablaExportable> {
  const e = estado();
  const spec = consultaDelMapa();
  const visibles = e.meta.columns.filter((c) => e.visible.includes(c.name));
  const indices = visibles.map((c) => e.meta.columns.indexOf(c));
  const filas: string[][] = [];
  let total = 0;
  for (let offset = 0; offset < tope; offset = filas.length) {
    const res = await pedir('rows', { ...spec, offset, limit: Math.min(5000, tope - offset) });
    total = res.total;
    for (const r of res.rows) filas.push(indices.map((i) => r[i] ?? ''));
    if (!res.rows.length || filas.length >= total) break;
  }
  const etiquetas = new Map(e.meta.columns.map((c) => [c.name, c.label]));
  // La vista en palabras (no la lista de placas que la arma) y los filtros puestos.
  const base = armarConsulta(e);
  const filtros = [...describirVista(), ...describirFiltros(base.filters ?? [], base.search, etiquetas)];
  const recorte = filas.length < total ? ` (en el PDF, las primeras ${fmt(filas.length)}: filtrá para ver el resto; el CSV y el Excel traen todas)` : '';
  return {
    nombre: 'medidores',
    titulo: 'Medidores',
    detalle: [filtros.length ? filtros.join(' · ') : 'Sin filtros', `${fmt(total)} ${total === 1 ? 'fila' : 'filas'}${recorte}`],
    columnas: visibles.map((c) => ({ titulo: c.label, ancho: e.widths[c.name] ?? 140, num: c.numericRatio > 0.9 && !esColumnaCiclo(c.name) && !esColumnaEstado(c.name) })),
    filas,
  };
}

export function PestanaMapa() {
  const modo = useEstado((e) => e.modo);
  const tab = useEstado((e) => e.tab);
  const cerca = useCerca();
  // Lo que ya se mostro queda armado (oculto) al pasar de mapa a lista y al reves.
  const [vistos, setVistos] = useState<Array<'mapa' | 'lista'>>(() => [modo]);
  if (!vistos.includes(modo)) setVistos([...vistos, modo]);

  // El CSV de la lista lo arma el servidor (o el motor) de una; el PDF lleva hasta LIMITE_PDF filas y el Excel, todas.
  useExportador('mapa', async (formato) => {
    if (formato === 'csv') {
      const e = estado();
      const cols = e.meta.columns.filter((c) => e.visible.includes(c.name)).map((c) => c.name);
      const spec = consultaDelMapa();
      const total = (await pedir('rows', { ...spec, offset: 0, limit: 1 })).total;
      avisar(`Descargando ${fmt(total)} filas…`);
      descargarCsv(spec, cols.length === e.meta.columns.length ? undefined : cols);
      return 'hecho';
    }
    return exportablePrincipal(formato === 'pdf' ? LIMITE_PDF : Number.POSITIVE_INFINITY);
  });

  return (
    <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      {/* Sin pasarle el clic: abrir() con un punto busca desde ese punto en vez de la ubicacion. */}
      <FranjaVista onCerca={() => cerca.abrir()} />
      {/* Una sola franja de filtros en la pagina: en las demas pestanas la pone App. */}
      {tab === 'mapa' ? <FichasFiltros /> : null}
      {vistos.includes('lista') ? (
        <Box id="vista-lista" sx={{ flex: 1, minHeight: 0, display: modo === 'lista' ? 'flex' : 'none', flexDirection: 'column' }}>
          <Suspense fallback={null}>
            <Lista onCercanas={verDireccionesCercanas} />
          </Suspense>
        </Box>
      ) : null}
      {vistos.includes('mapa') ? (
        <Box id="vista-mapa" sx={{ flex: 1, minHeight: 0, display: modo === 'mapa' ? 'flex' : 'none' }}>
          <MapaPrincipal visible={tab === 'mapa' && modo === 'mapa'} onCercanos={(lat, lng) => cerca.abrir({ lat, lng })} />
        </Box>
      ) : null}
      {cerca.hoja}
    </Box>
  );
}
