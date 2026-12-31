import { useState } from 'react';
import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { cerrarDetalle, mostrarDetalle } from '../../estado/detalle';
import { estado } from '../../estado/estado';
import { fmt, nombrePropio } from '../../lib/formato';
import { Hoja } from '../../armazon/Hoja';
import { Estado, Marca } from '../../componentes/controles';
import { cercanosEscalonados, distancia } from '../../mapa/cercanos';
import type { Cercano } from '../../mapa/cercanos';
import { ubicarmeEnElMapa } from './MapaPrincipal';
import { consultaDelMapa, describirVista, esReincidente, vistaActiva } from './vistas';

/*
 * Cerca mio (celular): con la ubicacion del celular, los medidores de
 * alrededor, del mas cercano al mas lejano, con la vista y los filtros del
 * Mapa (por ejemplo, "Sin leer" cerca de donde estoy). Se buscan primero a
 * 500 m y, si hay pocos, a 1,5 km. La ubicacion no sale del celular: la
 * cuenta se hace aca, con los datos que ya estan en el navegador (o en la PC).
 * Tocar uno abre su ficha, con "‹ Cerca" para volver a la lista.
 *
 * La misma lista, desde un punto pegado en el buscador ("Medidores cerca" en
 * su ventanita del mapa, en la PC y en el celular; el usuario, 2026-12-18):
 * sin pedir la ubicacion.
 */

const MOSTRAR = 40;

type Resultado = { tipo: 'mensaje'; texto: string } | { tipo: 'lista'; lista: Cercano[]; radio: number; precision: number; desde: 'yo' | 'punto' };

/** El boton "Cerca mio" abre esto (desde donde esta el celular) y la ventanita del punto pegado (desde ese punto). */
export function useCerca(): { abrir: (desde?: { lat: number; lng: number }) => void; hoja: ReactNode } {
  const [abierta, setAbierta] = useState(false);
  const [titulo, setTitulo] = useState('Cerca tuyo');
  const [resultado, setResultado] = useState<Resultado>({ tipo: 'mensaje', texto: '' });

  const abrir = (punto?: { lat: number; lng: number }): void => {
    // Solo un punto de verdad (un boton que pasara su evento de clic no cuenta: es Cerca mio).
    const desde = punto && Number.isFinite(punto.lat) && Number.isFinite(punto.lng) ? { lat: punto.lat, lng: punto.lng } : undefined;
    const { meta } = estado();
    setTitulo(desde ? 'Cerca del punto' : 'Cerca tuyo');
    if (!meta.lat || !meta.lng) {
      setResultado({ tipo: 'mensaje', texto: 'Estos datos no tienen coordenadas.' });
      setAbierta(true);
      return;
    }
    setResultado({ tipo: 'mensaje', texto: desde ? 'Buscando los medidores de alrededor…' : 'Buscando dónde estás…' });
    setAbierta(true);
    void (async () => {
      let aca: { lat: number; lng: number; precision: number };
      try {
        aca = desde ? { ...desde, precision: 0 } : await ubicarmeEnElMapa();
      } catch (err) {
        setResultado({ tipo: 'mensaje', texto: (err as Error).message });
        return;
      }
      setResultado({ tipo: 'mensaje', texto: 'Buscando los medidores de alrededor…' });
      try {
        const { lista, radio } = await cercanosEscalonados(consultaDelMapa(), meta, aca.lat, aca.lng);
        setResultado({ tipo: 'lista', lista, radio, precision: aca.precision, desde: desde ? 'punto' : 'yo' });
      } catch (err) {
        setResultado({ tipo: 'mensaje', texto: `No se pudieron buscar: ${(err as Error).message}` });
      }
    })();
  };

  const tocar = (c: Cercano): void => {
    setAbierta(false);
    // "‹ Cerca" en la ficha vuelve a la misma lista, sin volver a buscar.
    mostrarDetalle({
      tipo: 'medidor',
      rowId: c.rowId,
      values: c.values,
      volverEtiqueta: 'Cerca',
      volver: () => {
        cerrarDetalle();
        setAbierta(true);
      },
    });
  };

  const hoja = (
    <Hoja titulo={titulo} abierta={abierta} onCerrar={() => setAbierta(false)}>
      {resultado.tipo === 'mensaje' ? <Box sx={{ p: 2, color: 'var(--tx2)', font: '14px var(--sans)' }}>{resultado.texto}</Box> : <ListaCerca r={resultado} alTocar={tocar} />}
    </Hoja>
  );
  return { abrir, hoja };
}

function ListaCerca({ r, alTocar }: { r: Extract<Resultado, { tipo: 'lista' }>; alTocar: (c: Cercano) => void }) {
  const { meta } = estado();
  const col = (n: string): number => meta.columns.find((c) => c.name === n)?.index ?? -1;
  const [iPlaca, iMed, iDir, iEstado, iRuta] = ['placa', 'medidor', 'direccion', 'estado', 'ruta'].map(col) as [number, number, number, number, number];
  const vista = describirVista();
  const delPunto = r.desde === 'punto' ? ' del punto' : '';
  const nota = [
    r.lista.length ? `${fmt(r.lista.length)} ${r.lista.length === 1 ? 'medidor' : 'medidores'} a menos de ${distancia(r.radio)}${delPunto}` : `Ningún medidor a menos de ${distancia(r.radio)}${delPunto}`,
    vistaActiva() && vista.length ? `· ${vista.join(' · ')}` : '',
    r.precision > 100 ? `(tu ubicación tiene un margen de ${distancia(r.precision)})` : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <Box className="cerca">
      <Box sx={{ px: 2, py: 1.25, font: '13px var(--sans)', color: 'var(--tx2)', borderBottom: '1px solid var(--bd)' }}>{nota}</Box>
      {r.lista.slice(0, MOSTRAR).map((c) => {
        const v = c.values;
        const placa = v[iPlaca] || v[iMed] || '';
        return (
          <ButtonBase
            key={c.rowId}
            onClick={() => alTocar(c)}
            sx={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', gap: 1.5, width: '100%', minHeight: 56, px: 2, py: 1, textAlign: 'left', borderBottom: '1px solid var(--bd)', '&:hover': { background: 'var(--hov)' } }}
          >
            <Box component="span" sx={{ width: 56, flexShrink: 0, font: '600 13px var(--mono)', color: 'var(--ac)' }}>
              {distancia(c.metros)}
            </Box>
            <Box component="span" sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '2px' }}>
              <Box component="b" sx={{ font: '600 14.5px var(--mono)', color: 'var(--tx)' }}>
                {placa}
              </Box>
              <Box component="span" sx={{ font: '14px var(--sans)', color: 'var(--tx)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {nombrePropio(v[iDir] ?? '')}
              </Box>
              {v[iRuta] ? <Box component="span" sx={{ font: '12.5px var(--sans)', color: 'var(--ap)' }}>{`Ruta ${v[iRuta]}`}</Box> : null}
            </Box>
            <Box component="span" sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px', flexShrink: 0 }}>
              {v[iEstado] ? <Estado valor={v[iEstado]!} fs="13px" /> : null}
              {esReincidente(placa) ? (
                <Marca tono="run" luz={false}>
                  Reincidente
                </Marca>
              ) : null}
            </Box>
          </ButtonBase>
        );
      })}
      {r.lista.length > MOSTRAR ? <Box sx={{ p: 2, font: '13px var(--sans)', color: 'var(--ap)' }}>{`y ${fmt(r.lista.length - MOSTRAR)} más: acercá el mapa para verlos.`}</Box> : null}
    </Box>
  );
}
