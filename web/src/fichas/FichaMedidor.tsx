import { useEffect, useMemo, useState } from 'react';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ColumnMeta } from '@visualizador/shared/contrato';
import { esFecha, fechaVisible } from '@visualizador/shared/reglas/fechas';
import { MESES_EN_LA_PAGINA } from '@visualizador/shared/reglas/formato';
import { hayServidor, pedir } from '../api/api';
import { esSupervisor } from '../app/pestanas';
import { descargarArchivo, puedeDescargar } from '../exportar/exportar';
import { armarImagenMedidor, lecturasParaLaImagen, nombreDeLaImagen, textoParaCompartir } from './imagenMedidor';
import type { DatosImagen } from './imagenMedidor';
import { avisar } from '../estado/avisos';
import { cerrarDetalle, mostrarDetalle, useDetalle } from '../estado/detalle';
import { filtrarPorValor, useEstado } from '../estado/estado';
import { fmt, lugarDe, mismoLugar, nombrePropio } from '../lib/formato';
import { colorDeCiclo, esColumnaCiclo } from '../lib/ciclos';
import { esColumnaEstado } from '../lib/estados';
import { useMovil } from '../lib/movil';
import { anotarReciente } from '../lib/recientes';
import { Boton, BotonIcono, Ciclo, Estado } from '../componentes/controles';
import { centrarEnMedidor, verEnMapaPrincipal } from '../pestanas/mapa/MapaPrincipal';
import { elegirCodigo } from '../pestanas/ordenativos/catalogo';
import { cambiarPestana } from '../app/pestanas';
import { MiniMapa } from './MiniMapa';
import { CabezaFicha } from './CabezaFicha';
import { CambioDeRuta } from './CambioDeRuta';
import { consultaRuta, secuenciaDe } from './ruta';
import { AvisoReincidencia, OrdenativosDelMedidor, Plegable, ResumenFicha, SeccionLecturas } from './secciones';
import { Icono } from '../tema/Icono';

/*
 * La ficha de un medidor (la lupa de la Lista, una fila, "Ver todos los
 * datos" del mapa, un medidor de una ruta...): arriba lo esencial (su
 * estado, si es reincidente, el mapa chico y como llegar), despues los datos
 * principales, sus ordenativos, su historial de visitas y el resto de las
 * columnas.
 */

async function copiar(texto: string, listo: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(texto);
    avisar(listo);
  } catch {
    avisar('No se pudo copiar.', true);
  }
}

/** Comparte el link de un medidor (#medidor=placa): el menu de compartir o, si no hay, lo copia. Solo va el numero. */
function compartirMedidor(id: string): void {
  const url = `${location.origin}${location.pathname}#medidor=${encodeURIComponent(id)}`;
  if (navigator.share) void navigator.share({ title: `Medidor ${id}`, text: `Medidor ${id}`, url }).catch(() => {});
  else void copiar(url, 'Link copiado.');
}

/** La coordenada de la fila, si es valida (ni vacia, ni 0,0, ni fuera de rango). */
function coordenadaDe(meta: { columns: ColumnMeta[]; lat: string; lng: string }, values: string[]): { lat: number; lng: number } | null {
  const latCol = meta.columns.find((c) => c.name === meta.lat);
  const lngCol = meta.columns.find((c) => c.name === meta.lng);
  const lat = latCol ? Number((values[latCol.index] ?? '').replace(',', '.') || NaN) : NaN;
  const lng = lngCol ? Number((values[lngCol.index] ?? '').replace(',', '.') || NaN) : NaN;
  const valida = Number.isFinite(lat) && Number.isFinite(lng) && !(lat === 0 && lng === 0) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  return valida ? { lat, lng } : null;
}

/**
 * Latitud y longitud juntas, "lat, lng", como las pega Google Maps en su buscador (el usuario, 2026-11-24: "que
 * aparezcan juntas asi se pueden copiar directamente"). '' si la fila no tiene una coordenada valida.
 */
function coordenadasTexto(meta: { columns: ColumnMeta[]; lat: string; lng: string }, values: string[]): string {
  const c = coordenadaDe(meta, values);
  return c ? `${c.lat}, ${c.lng}` : '';
}

/**
 * Un dato: su nombre, el valor (con su luz o su color) y, al pasar el mouse o tocarlo, filtrar y copiar. Con
 * `copiarALaVista`, "copiar" se ve siempre, tambien en el celular (las coordenadas, lo que mas se pasa: 2026-11-25).
 */
function Dato({ col, valor, sinFiltro = false, copiarALaVista = false }: { col: ColumnMeta; valor: string; sinFiltro?: boolean; copiarALaVista?: boolean }) {
  const movil = useMovil();
  const [abierto, setAbierto] = useState(false);
  const mini = { font: `600 ${movil ? 13 : 11.5}px var(--sans)`, color: 'var(--ac)', px: '3px', borderRadius: '2px', '&:hover': { textDecoration: 'underline' } } as const;
  const mostrado =
    valor === '' ? (
      <Box component="span" sx={{ color: 'var(--ap)' }}>
        (vacío)
      </Box>
    ) : esColumnaEstado(col.name) ? (
      <Estado valor={valor} />
    ) : esColumnaCiclo(col.name) ? (
      <Ciclo valor={valor} color={colorDeCiclo(valor)} />
    ) : (
      <span title={esFecha(valor) ? valor : undefined}>{['direccion', 'entre_calles', 'calle', 'localidad', 'zona'].includes(col.name) ? nombrePropio(valor) : fechaVisible(valor)}</span>
    );
  return (
    <Box
      onClick={(ev) => {
        if (!(ev.target as HTMLElement).closest('button')) setAbierto(!abierto);
      }}
      sx={{
        display: 'grid',
        gridTemplateColumns: movil ? '128px minmax(0, 1fr)' : '136px minmax(0, 1fr)',
        gap: '10px',
        py: movil ? '9px' : '5px',
        borderBottom: '1px solid var(--bd)',
        font: `${movil ? 14.5 : 12.5}px/1.4 var(--sans)`,
        '& .acciones': { opacity: copiarALaVista || (movil && abierto) ? 1 : 0 },
        '&:hover .acciones': { opacity: 1 },
      }}
    >
      <Box component="span" title={col.name} sx={{ color: 'var(--ap)' }}>
        {col.label}
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', gap: '4px 8px', minWidth: 0, color: 'var(--tx)', overflowWrap: 'anywhere' }}>
        <Box component="span" sx={{ flex: '1 1 auto', minWidth: 0 }}>
          {mostrado}
        </Box>
        {/* La ruta: su ficha (avance, lectores, dias y todos sus medidores). */}
        {col.name === 'ruta' && valor ? (
          <ButtonBase className="toque" title="Ver la ficha de la ruta" onClick={() => mostrarDetalle({ tipo: 'ruta', ruta: valor, soloPendientes: false })} sx={{ ...mini, opacity: 1 }}>
            ver ruta ›
          </ButtonBase>
        ) : null}
        <Box className="acciones" component="span" sx={{ display: movil && !abierto && !copiarALaVista ? 'none' : 'inline-flex', gap: '4px', transition: 'opacity .1s' }}>
          {sinFiltro ? null : (
            <ButtonBase
              title="Filtrar por este valor"
              onClick={() => {
                filtrarPorValor(col.name, valor);
                avisar(`Filtrando por ${col.label}: ${valor || '(vacío)'}`);
              }}
              sx={mini}
            >
              filtrar
            </ButtonBase>
          )}
          <ButtonBase
            className={copiarALaVista ? 'toque' : undefined}
            title="Copiar al portapapeles"
            onClick={() => void copiar(valor, copiarALaVista ? 'Coordenadas copiadas: pegalas en Google Maps.' : 'Copiado.')}
            sx={copiarALaVista ? { ...mini, gap: '3px' } : mini}
          >
            {copiarALaVista ? <Icono nombre="copiar" t={movil ? 15 : 13} /> : null}
            copiar
          </ButtonBase>
          {/* Las coordenadas: tambien el link de Google Maps listo para pasar (el usuario, 2026-11-27: lo armaba a mano
              pegandolas en Maps y tocando Compartir). El link corto de Compartir (maps.app.goo.gl) solo lo da Google
              Maps; este abre la app en el mismo punto, sin pedirle nada a Google desde la pagina. */}
          {copiarALaVista ? (
            <ButtonBase
              className="toque"
              title="Copiar el link de Google Maps de este punto"
              onClick={() => void copiar(`https://www.google.com/maps/search/?api=1&query=${valor.replace(/\s+/g, '')}`, 'Link de Google Maps copiado.')}
              sx={{ ...mini, gap: '3px' }}
            >
              <Icono nombre="enlace" t={movil ? 15 : 13} />
              link de Maps
            </ButtonBase>
          ) : null}
        </Box>
      </Box>
    </Box>
  );
}

/** Si el mismo numero es de otros medidores (de otro tipo y en otra direccion): un aviso con cada uno. */
function OtrosConElNumero({ medidor, placa }: { medidor: string; placa: string }) {
  const meta = useEstado((e) => e.meta);
  const d = useDetalle();
  const movil = useMovil();
  const r = useQuery({ queryKey: ['otros-numero', medidor], queryFn: () => pedir('rows', { filters: [{ col: 'medidor', kind: 'in', values: [medidor] }], search: '', sort: [], offset: 0, limit: 10 }) });
  if (!r.data) return null;
  const iPlaca = meta.columns.find((c) => c.name === 'placa')?.index ?? -1;
  const iDir = meta.columns.find((c) => c.name === 'direccion')?.index ?? -1;
  const otros = r.data.rows.map((v, i) => ({ v, id: r.data.rowIds[i]! })).filter((o) => o.v[iPlaca] !== placa);
  if (!otros.length) return null;
  const volver = d.contenido?.tipo === 'medidor' ? d.contenido.volver : undefined;
  const etiqueta = d.contenido?.tipo === 'medidor' ? d.contenido.volverEtiqueta : undefined;
  return (
    <Box role="note" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px', p: '8px 10px', border: '1px solid var(--run)', background: 'var(--runbg)', borderRadius: '3px', font: `${movil ? 14 : 12.5}px/1.4 var(--sans)` }}>
      <span>{`El número ${medidor} es de ${r.data.total} medidores. Este es el ${placa}; ${otros.length === 1 ? 'el otro:' : 'los otros:'}`}</span>
      {otros.map((o) => (
        <Boton key={o.id} onClick={() => mostrarDetalle({ tipo: 'medidor', rowId: o.id, values: o.v, ...(volver ? { volver } : {}), ...(etiqueta ? { volverEtiqueta: etiqueta } : {}) })}>
          {`${o.v[iPlaca] ?? ''} · ${o.v[iDir] ?? ''}`}
        </Boton>
      ))}
    </Box>
  );
}

/**
 * El mapa chico, Como llegar y Ver en el mapa (si la fila tiene coordenadas
 * validas).
 */
function MapaDeLaFicha({ rowId, values }: { rowId: number; values: string[] }) {
  const meta = useEstado((e) => e.meta);
  const movil = useMovil();
  const coord = coordenadaDe(meta, values);
  if (!coord) return null;
  const { lat, lng } = coord;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
      <MiniMapa lat={lat} lng={lng} alto={150} />
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Boton primario lleno icono="llegar" href={`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`} target="_blank" titulo="Abre Google Maps con el camino hasta el medidor" sx={movil ? { minHeight: 44 } : {}}>
          Cómo llegar
        </Boton>
        <Boton
          lleno
          icono="mapa"
          onClick={() => {
            cerrarDetalle();
            verEnMapaPrincipal(lat, lng, rowId);
          }}
          sx={movil ? { minHeight: 44 } : {}}
        >
          Ver en el mapa
        </Boton>
      </Box>
    </Box>
  );
}

/** Lo que se esta armando o lo ya armado, para compartirlo sin volver a armarlo (ver ImagenParaElLector). */
interface ImagenArmada {
  blob: Blob;
  d: DatosImagen;
}

/**
 * La imagen del medidor para pasarle a un lector (el usuario, 2026-11-25): ubicacion y ultimos ordenativos, sin quien
 * leyo. Solo el admin y los supervisores (un lector no ve los ordenativos cargados: por eso los pide). En el celular,
 * el menu de compartir (WhatsApp, con el link de Google Maps de texto); en la PC se copia para pegar con Ctrl+V en
 * WhatsApp Web. Y en los dos, descargar el PNG.
 */
function ImagenParaElLector({ dato, values }: { dato: (col: string) => string; values: string[] }) {
  const meta = useEstado((e) => e.meta);
  const movil = useMovil();
  const cliente = useQueryClient();
  const [armando, setArmando] = useState(false);
  // Android pide que se comparta enseguida del toque: si el armado tardo (el mapa), queda lista para el segundo toque.
  const [lista, setLista] = useState<ImagenArmada | null>(null);
  const medidor = dato('medidor');
  const placa = dato('placa');
  useEffect(() => setLista(null), [medidor, placa]);
  if (!medidor || !esSupervisor() || !puedeDescargar()) return null;

  const armar = async (): Promise<ImagenArmada> => {
    const ord = meta.ordenativos
      ? await cliente.fetchQuery({
          queryKey: ['ordenativos-medidor', medidor, placa],
          queryFn: () => pedir('ordenativos', { medidor, placa, filters: [], search: '', sort: [], offset: 0, limit: 1 }),
        })
      : null;
    const lugar = lugarDe(nombrePropio(dato('localidad')), nombrePropio(dato('partido')));
    const d: DatosImagen = {
      medidor,
      placa,
      direccion: nombrePropio(dato('direccion')),
      lugar,
      entreCalles: nombrePropio(dato('entre_calles')),
      ruta: dato('ruta'),
      secuencia: secuenciaDe(dato('orden')),
      ciclo: dato('ciclo'),
      colorCiclo: colorDeCiclo(dato('ciclo')),
      coordenada: coordenadaDe(meta, values),
      lecturas: lecturasParaLaImagen(ord?.items[0]?.lecturas ?? []),
      sinOrdenativos: hayServidor() || !meta.ordenativos ? 'No tiene ordenativos cargados.' : `No tiene ordenativos en los últimos ${MESES_EN_LA_PAGINA} meses.`,
    };
    return { blob: await armarImagenMedidor(d), d };
  };

  const conAviso = async (hacer: () => Promise<void>): Promise<void> => {
    setArmando(true);
    try {
      await hacer();
    } catch (err) {
      avisar(`No se pudo armar la imagen: ${(err as Error).message}`, true);
    } finally {
      setArmando(false);
    }
  };

  const descargarla = (): Promise<void> =>
    conAviso(async () => {
      const r = lista ?? (await armar());
      descargarArchivo(r.blob, nombreDeLaImagen(r.d));
    });

  const compartir = (): Promise<void> =>
    conAviso(async () => {
      const r = lista ?? (await armar());
      const archivo = new File([r.blob], nombreDeLaImagen(r.d), { type: 'image/png' });
      if (navigator.canShare?.({ files: [archivo] })) {
        try {
          await navigator.share({ files: [archivo], text: textoParaCompartir(r.d) });
          setLista(null);
          return;
        } catch (err) {
          const nombre = (err as Error).name;
          if (nombre === 'AbortError') return;
          if (nombre === 'NotAllowedError' && !lista) {
            setLista(r);
            avisar('La imagen está lista: tocá Compartir otra vez.');
            return;
          }
        }
      }
      descargarArchivo(r.blob, nombreDeLaImagen(r.d));
      avisar('Imagen descargada.');
    });

  // En la PC, al portapapeles: el ClipboardItem recibe la imagen por armar, asi el navegador la acepta aunque tarde.
  const copiarImagen = (): Promise<void> =>
    conAviso(async () => {
      if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
        const r = await armar();
        descargarArchivo(r.blob, nombreDeLaImagen(r.d));
        avisar('Este navegador no copia imágenes: se descargó.');
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': armar().then((r) => r.blob) })]);
      avisar('Imagen copiada: pegala con Ctrl+V en WhatsApp.');
    });

  const boton = movil ? { minHeight: 44 } : {};
  return (
    <Box id="ficha-imagen" role="group" aria-label="Imagen para pasar a un lector" sx={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
      <Box component="span" sx={{ font: `${movil ? 13 : 12}px/1.3 var(--sans)`, color: 'var(--ap)' }}>
        {armando ? 'Armando la imagen…' : 'Imagen para pasar a un lector: ubicación y últimos ordenativos.'}
      </Box>
      <Box sx={{ display: 'flex', gap: 1 }}>
        {movil ? (
          <Boton id="ficha-imagen-compartir" lleno icono="compartir" disabled={armando} onClick={() => void compartir()} sx={boton}>
            {lista ? 'Compartir (lista)' : 'Compartir imagen'}
          </Boton>
        ) : (
          <Boton id="ficha-imagen-copiar" lleno icono="copiar" disabled={armando} onClick={() => void copiarImagen()} titulo="Copia la imagen para pegarla con Ctrl+V (en WhatsApp Web, por ejemplo)">
            Copiar imagen
          </Boton>
        )}
        <Boton id="ficha-imagen-descargar" lleno icono="bajar" disabled={armando} onClick={() => void descargarla()} sx={boton}>
          {movil ? 'Descargar' : 'Descargar imagen'}
        </Boton>
      </Box>
    </Box>
  );
}

/**
 * La ruta y la secuencia del medidor, con el medidor anterior y el siguiente de la ruta en el orden de lectura (el
 * usuario, 2026-11-16: "medidor siguiente y medidor anterior... asi facilita e imita las solicitudes por ruta y
 * secuencia"). Pasar a otro abre su ficha en el lugar de esta (con el mismo "‹ Ruta" para volver) y, si el mapa del
 * Mapa esta a la vista (en la PC, al lado de la ficha), lo marca ahi. Tocar la ruta abre su ficha.
 */
function VecinosEnLaRuta({ rowId, dato }: { rowId: number; dato: (col: string) => string }) {
  const meta = useEstado((e) => e.meta);
  const movil = useMovil();
  const contenido = useDetalle((d) => d.contenido);
  const ruta = dato('ruta');
  const conOrden = meta.columns.some((c) => c.name === 'orden');
  const r = useQuery({ ...consultaRuta(meta, ruta), enabled: !!ruta && conOrden });
  const res = r.data;
  const k = useMemo(() => (res ? res.rowIds.indexOf(rowId) : -1), [res, rowId]);
  if (!ruta || !conOrden) return null;
  const iOrden = meta.columns.find((c) => c.name === 'orden')?.index ?? -1;
  const ordenDe = (v: string[] | undefined): string => secuenciaDe(v?.[iOrden] ?? '');
  const sec = secuenciaDe(dato('orden'));
  const total = res?.rows.length ?? 0;
  const vecino = (j: number): { v: string[]; id: number } | null => (res && k >= 0 && j >= 0 && j < total ? { v: res.rows[j]!, id: res.rowIds[j]! } : null);
  const anterior = vecino(k - 1);
  const siguiente = vecino(k + 1);
  const latCol = meta.columns.find((c) => c.name === meta.lat);
  const lngCol = meta.columns.find((c) => c.name === meta.lng);
  const ir = (f: { v: string[]; id: number }): void => {
    const volver = contenido?.tipo === 'medidor' ? contenido.volver : undefined;
    const etiqueta = contenido?.tipo === 'medidor' ? contenido.volverEtiqueta : undefined;
    mostrarDetalle({ tipo: 'medidor', rowId: f.id, values: f.v, ...(volver ? { volver } : {}), ...(etiqueta ? { volverEtiqueta: etiqueta } : {}) });
    // En la PC, con el mapa del Mapa al lado de la ficha, el medidor queda marcado en su lugar (sin cambiar el zoom).
    const lat = Number(latCol ? (f.v[latCol.index] ?? '') : '');
    const lng = Number(lngCol ? (f.v[lngCol.index] ?? '') : '');
    const e = useEstado.getState();
    if (!movil && e.tab === 'mapa' && e.modo === 'mapa' && lat && lng && Number.isFinite(lat) && Number.isFinite(lng)) centrarEnMedidor(lat, lng);
  };
  const boton = { minHeight: movil ? 44 : 30, flexShrink: 0, px: movil ? '10px' : '8px' } as const;
  return (
    <Box id="ficha-vecinos" role="group" aria-label="Ruta y secuencia" sx={{ display: 'flex', alignItems: 'center', gap: 1, p: movil ? '6px' : '4px', border: '1px solid var(--bd2)', borderRadius: '3px', background: 'var(--s2)' }}>
      <Boton id="ficha-anterior" disabled={!anterior} onClick={() => anterior && ir(anterior)} titulo={anterior ? `El medidor anterior de la ruta (secuencia ${ordenDe(anterior.v) || 'sin dato'})` : 'Es el primero de la ruta'} sx={boton}>
        <Icono nombre="izquierda" t={16} />
        {anterior && ordenDe(anterior.v) ? `Sec. ${ordenDe(anterior.v)}` : 'Anterior'}
      </Boton>
      <ButtonBase
        id="ficha-ver-ruta"
        className="toque-alto"
        title="Ver la ficha de la ruta"
        onClick={() => mostrarDetalle({ tipo: 'ruta', ruta, soloPendientes: false })}
        sx={{ flex: 1, minWidth: 0, flexDirection: 'column', gap: '1px', py: '2px', borderRadius: '2px', '&:hover b, &:focus-visible b': { color: 'var(--ac)', textDecoration: 'underline' } }}
      >
        <Box component="b" sx={{ font: `600 ${movil ? 15 : 13.5}px var(--sans)`, color: 'var(--tx)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%' }}>
          {`Ruta ${ruta}${sec ? ` · Sec. ${sec}` : ''}`}
        </Box>
        <Box component="span" sx={{ font: `${movil ? 12.5 : 11.5}px var(--sans)`, color: 'var(--ap)', fontVariantNumeric: 'tabular-nums' }}>
          {res ? (k >= 0 ? `${fmt(k + 1)} de ${fmt(total)} en la ruta` : `${fmt(total)} en la ruta`) : r.error ? '' : 'Cargando la ruta…'}
        </Box>
      </ButtonBase>
      <Boton id="ficha-siguiente" disabled={!siguiente} onClick={() => siguiente && ir(siguiente)} titulo={siguiente ? `El medidor siguiente de la ruta (secuencia ${ordenDe(siguiente.v) || 'sin dato'})` : 'Es el último de la ruta'} sx={boton}>
        {siguiente && ordenDe(siguiente.v) ? `Sec. ${ordenDe(siguiente.v)}` : 'Siguiente'}
        <Icono nombre="derecha" t={16} />
      </Boton>
    </Box>
  );
}

export function FichaMedidor({ rowId, values }: { rowId: number; values: string[] }) {
  const meta = useEstado((e) => e.meta);
  const movil = useMovil();
  const dato = (nombre: string): string => {
    const col = meta.columns.find((c) => c.name === nombre);
    return col ? (values[col.index] ?? '') : '';
  };
  const medidor = dato('medidor');
  const placa = dato('placa');
  const donde = [nombrePropio(dato('direccion')), nombrePropio(dato('localidad'))].filter(Boolean).join(', ');
  const tablas = meta.analisis ?? [];

  // Para volver a el desde el buscador (los ultimos consultados).
  useEffect(() => {
    if (medidor || placa) anotarReciente({ placa, medidor, texto: donde });
  }, [medidor, placa, donde]);

  // Los principales, sin lo que ya dicen el titulo y el resumen (numero, direccion y localidad, estado, fecha de lectura;
  // el usuario, 2026-10-07: sin datos repetidos). Quedan en "Todos los demas datos".
  // Fijos (desde el 2026-10-15 la Lista no muestra de entrada el partido ni la zona, pero la ficha si).
  // La zona que se llama como el partido ("OMBU" y "Ombú", 2026-11-11) no se repite: queda en los demas datos.
  // Latitud y longitud van en una sola fila, "Coordenadas" (lista para pegar en Google Maps), al final de los Datos
  // principales (el usuario, 2026-11-24).
  const juntas = !!meta.lat && !!meta.lng && meta.columns.some((c) => c.name === meta.lat) && meta.columns.some((c) => c.name === meta.lng);
  const principales = [...['entre_calles', 'partido', 'ruta', 'ciclo', 'zona', 'lector', 'estado_ruta'].filter((n) => n !== 'zona' || !mismoLugar(dato('zona'), dato('partido'))), ...(juntas ? [meta.lat, meta.lng] : [])];
  const claves = principales.map((n) => meta.columns.find((c) => c.name === n)).filter((c): c is ColumnMeta => !!c);
  const resto = meta.columns.filter((c) => !principales.includes(c.name));
  const coordenadas = coordenadasTexto(meta, values);
  const lista = (cols: ColumnMeta[]) => (
    <Box>
      {cols.map((c) =>
        juntas && c.name === meta.lng ? null : juntas && c.name === meta.lat ? (
          <Dato key="coordenadas" col={{ ...c, label: 'Coordenadas' }} valor={coordenadas} sinFiltro copiarALaVista={!!coordenadas} />
        ) : (
          <Dato key={c.name} col={c} valor={values[c.index] ?? ''} />
        ),
      )}
    </Box>
  );
  const todosLosDatos = meta.columns
    .filter((c) => !(juntas && c.name === meta.lng))
    .map((c) => (juntas && c.name === meta.lat ? `Coordenadas: ${coordenadas}` : `${c.label}: ${values[c.index] ?? ''}`))
    .join('\n');
  // Tocar un codigo de ordenativo abre su explicacion en la pestana Ordenativos.
  const verCodigo = meta.codigos
    ? (codigo: string): void => {
        elegirCodigo(codigo);
        cerrarDetalle();
        cambiarPestana('consulta');
      }
    : undefined;

  return (
    <>
      <CabezaFicha
        etiqueta="Medidor"
        titulo={medidor || `Fila ${rowId + 1}`}
        // La direccion, que es lo que busca un lector en la calle, en su linea y bien legible; la placa debajo, chica
        // (el usuario, 2026-11-11: "muy amigable con el usuario de movil").
        sub={
          donde || (placa && placa !== medidor) ? (
            <>
              {donde ? (
                <Box component="span" id="ficha-direccion" sx={{ display: 'block', font: `500 ${movil ? 16 : 14}px/1.3 var(--sans)`, color: 'var(--tx)' }}>
                  {donde}
                </Box>
              ) : null}
              {placa && placa !== medidor ? <Box component="span" sx={{ display: 'block', mt: donde ? '3px' : 0 }}>{`Placa ${placa}`}</Box> : null}
            </>
          ) : undefined
        }
        derecha={
          // En la pagina web, un link a este medidor para pasarle a otro consultor (entra con su cuenta).
          !hayServidor() && (placa || medidor) ? <BotonIcono icono="compartir" nombre="Compartir el link de este medidor" onClick={() => compartirMedidor(placa || medidor)} sx={{ border: 0, background: 'transparent' }} /> : undefined
        }
      />
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: movil ? 2 : 1.75, p: movil ? '14px 16px 24px' : '14px 16px 24px' }}>
        <ResumenFicha dato={dato} />
        <VecinosEnLaRuta rowId={rowId} dato={dato} />
        {medidor && placa ? <OtrosConElNumero medidor={medidor} placa={placa} /> : null}
        <AvisoReincidencia placa={placa} tablas={tablas} />
        <MapaDeLaFicha rowId={rowId} values={values} />
        <ImagenParaElLector dato={dato} values={values} />
        {claves.length ? (
          <>
            {/* Todo lo que se despliega, cerrado de entrada: el usuario elige que ver (el usuario, 2026-11-16). */}
            {/* El orden, del usuario (2026-11-24): Datos principales (con las coordenadas), Ordenativos, Historial,
                Todos los demas datos y, al final, Corregir ruta o secuencia. Los dibujos explicativos del manual, solo en la pestana Ordenativos (el usuario,
                2026-12-08: "solo tienen que estar en el apartado ordenativos, no en el mapa de consultas"). */}
            <Plegable titulo="Datos principales" recordar="datos" ayuda={`Entre calles, partido, ruta, ciclo y zona${juntas ? ', y las coordenadas para pegar en Google Maps' : ''}: tocá para abrir o cerrar`}>
              {() => lista(claves)}
            </Plegable>
            {medidor && meta.ordenativos ? <OrdenativosDelMedidor medidor={medidor} placa={placa} alVerCodigo={verCodigo} /> : null}
            {/* Un lector no ve como se cerro cada visita (el usuario, 2026-12-28), y no le llega: firestore.rules, leeLaParte. */}
            {placa && esSupervisor() ? <SeccionLecturas placa={placa} /> : null}
            <Plegable titulo="Todos los demás datos" recordar="resto">{() => lista(resto)}</Plegable>
            {/* Solo el admin (y la PC): corregir a mano lo que la distribuidora tiene mal (2026-11-16). */}
            <CambioDeRuta placa={placa} dato={dato} />
          </>
        ) : (
          lista(meta.columns)
        )}
        <Boton icono="copiar" onClick={() => void copiar(todosLosDatos, 'Datos copiados.')} sx={{ alignSelf: 'stretch', mt: 1 }}>
          Copiar todos los datos
        </Boton>
      </Box>
    </>
  );
}
