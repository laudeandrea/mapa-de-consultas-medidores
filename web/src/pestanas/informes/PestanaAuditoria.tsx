import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import Box from '@mui/material/Box';
import type { SheetJS } from './librerias';
import { Boton, Campo, Desplegable, Etiqueta } from '../../componentes/controles';
import { Franja } from '../../componentes/Franja';
import { useMovil } from '../../lib/movil';
import { armarAuditorias, erroresPorTipo, excedido, maximoTexto, multables, porcentajeTexto, resultadoDe, SolapaVacia, solapasPorDefecto, zipDeAuditorias } from './auditoria/datos';
import type { DatosAuditorias } from './auditoria/datos';
import { crearDocxAuditoria } from './auditoria/docx';
import type { HojaDeError } from './auditoria/docx';
import { casosDeFotos, detalleDe, fotosDeAuditorias, leerNombreDeFoto, observacionesDe, ordenativosDeCaso } from './auditoria/fotos';
import type { CasoConFoto } from './auditoria/fotos';
import { cargarCodigos, nombreCodigo } from '../ordenativos/catalogo';
import { fotosDeCarpeta, fotosDeZip, prepararFoto } from './auditoria/imagenes';
import type { FuenteDeFotos } from './auditoria/imagenes';
import { ErrorDeDatos } from './bolson/datos';
import { AvanceYError, AvisoPrivacidad, bajar, bajarImagenes, BotonImagen, Casilla, ElegirExcel, librerias, mensaje, Panel, Paso, plural, Resumen, Titulo } from './comun';
import { useGenerador } from './useGenerador';
import { Anteriores } from './Anteriores';
import type { FilaAuditoria, Uso } from './registro';
import { useRegistro } from './useRegistro';
import { TIPO_PDF } from './pdf';
import { lienzoAuditorias, pdfDeAuditorias, resumenAuditorias } from './resumen';

/*
 * Auditoria interna (solo supervisores; el usuario, 2026-10-06): los informes
 * de auditoria interna de los lectores, un Word por auditoria (un lector, una
 * ruta y un dia), a partir del Excel de las auditorias del periodo (formato
 * de base de datos: una fila por tipo de error; ver auditoria/datos.ts) y con
 * el diseno del Word de ejemplo del usuario (auditoria/docx.ts). Como
 * Informes de bolson: se elige el Excel (o se suelta en la pestana) y la
 * solapa (de entrada, la mensual de auditorias internas mas reciente que
 * tenga datos: "Oct int 26"; solapasPorDefecto). Lo demas es automatico (el
 * usuario, 2026-12-24): el periodo ("Ene Int 27" es ENERO, del 16-12 al 15-01)
 * sale del nombre de la solapa (o del archivo; solo si ninguno lo dice se
 * escribe), el maximo permitido por el cliente es siempre 1 % y el auditor,
 * el de cada fila del Excel. Aparecen las auditorias, todas
 * marcadas; "Generar" arma el Word de cada marcada sin bajar nada; despues
 * "Descargar todo (.zip)" o cada Word desde la lista (useGenerador.ts, lo
 * mismo que Informes de bolson).
 *
 * El auditor de cada ruta (el usuario, 2026-12-10: "Añadir a los resumenes y
 * a los informes, el auditor que audito cada ruta. ES IMPORTANTE"): el de la
 * columna Auditor del Excel (esColumnaAuditor); solo a la que no lo tiene (un
 * Excel viejo) se le escribe en la lista. Va en el Word, en Generados antes y
 * en el resumen; sin auditor no se genera.
 *
 * Multables (el usuario, 2026-12-24, el Excel nuevo con Tipo de error y Multable): el % y el resultado son de los
 * multables; los no multables se cuentan aparte (la lista, el resumen de arriba, Generados antes y el PDF). Las filas
 * con el mismo Caso (40-45, se multa cada uno) son un medidor: una hoja del Word y una foto.
 *
 * Fotos (el usuario, 2026-10-20: "que no haya nada manual"; "SIEMPRE voy a
 * tener foto sobre las auditorias"): la carpeta de las auditorias (la del
 * mes, con una subcarpeta por ruta, o la de una ruta) o el .zip que baja
 * OneDrive. Del nombre de cada foto salen la ruta, la secuencia, la cuenta,
 * el error y el detalle (auditoria/fotos.ts): cada medidor es una hoja del
 * detalle, completa (el Detalle con los nombres del catalogo de codigos, si
 * la foto no dice mas). Lo que no cierra (una ruta sin fotos o que no esta en
 * la solapa) se avisa abajo del paso. Sin fotos, las hojas salen de las
 * filas del Excel, para completar a mano.
 *
 * El Excel y las fotos tienen datos personales: se leen en el navegador y no
 * se mandan a ningun lado (comun.tsx).
 */

/** Las hojas del detalle de una auditoria con sus medidores con foto: las fotos abiertas y achicadas, y lo que dice cada una. */
async function hojasConFotos(fuente: FuenteDeFotos, casos: CasoConFoto[]): Promise<HojaDeError[]> {
  const hojas: HojaDeError[] = [];
  for (const c of casos) {
    const renglones = [];
    for (const renglon of c.renglones) {
      const imagenes = [];
      for (const camino of renglon) {
        try {
          imagenes.push(await prepararFoto(await fuente.abrir(camino)));
        } catch (e) {
          const por = e instanceof Error && e.message ? ` (${e.message})` : '';
          throw new ErrorDeDatos(`No se pudo abrir la foto "${camino}"${por}. ¿Está dañada o no es una imagen? Sacala de la carpeta y elegí las fotos de nuevo.`);
        }
      }
      renglones.push(imagenes);
    }
    hojas.push({
      tipo: c.tipo,
      secuencia: c.secuencia,
      cuenta: c.cuenta,
      medidor: c.medidor,
      ordenativos: ordenativosDeCaso(c),
      detalle: detalleDe(c, nombreCodigo),
      observaciones: observacionesDe(c),
      renglones,
      multable: c.multable,
      caso: c.caso,
    });
  }
  return hojas;
}

/** Baja el resumen en PDF de un uso (el recien generado o uno de antes): resumen.ts. */
const bajarResumen = (u: Uso<FilaAuditoria>): void => bajar(new Blob([resumenAuditorias(u) as BlobPart], { type: TIPO_PDF }), pdfDeAuditorias(u));
/** El mismo resumen en imagenes, una por hoja (imagen.ts; el usuario, 2026-11-20): en el celular, para compartir. */
const imagenResumen = (u: Uso<FilaAuditoria>): Promise<number> => bajarImagenes(lienzoAuditorias(u), pdfDeAuditorias(u), 'Resumen de auditorías internas');

/** Cuantos se muestran de una lista de avisos larga (el resto, "y N más"). */
const AVISOS = 8;

/** Por que una foto no se pudo poner en ninguna hoja (casosDeFotos). */
function loQueNoDice(camino: string): string {
  const f = leerNombreDeFoto(camino);
  return !f.secuencia ? 'la secuencia' : !f.ruta ? 'la ruta' : 'el tipo de error (no inf, mal inf o error de lectura)';
}

/** Los auditores de lo generado, para el renglon de Generados antes: "auditó Pérez Juan", "auditaron Pérez Juan y Gómez Ana". */
function auditoresDe(u: Uso<FilaAuditoria>): string[] {
  const nombres = [...new Set(u.filas.map((f) => f.auditor?.trim() ?? '').filter(Boolean))];
  if (!nombres.length) return [];
  if (nombres.length === 1) return [`auditó ${nombres[0]!}`];
  return [`auditaron ${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]!}`];
}

/** El maximo permitido por el cliente: siempre 1 % (el usuario, 2026-12-24). */
const MAXIMO = 1;

/** Lee una solapa del Excel (no el libro entero) y arma las auditorias. */
function leerAuditorias(XLSX: SheetJS, bytes: Uint8Array, solapa: string, archivo: string): DatosAuditorias {
  const libro = XLSX.read(bytes, { type: 'array', sheets: [solapa], dense: true, cellHTML: false, cellFormula: false, cellText: false });
  const hoja = libro.Sheets[solapa];
  if (!hoja) throw new Error(`no se encontró la solapa "${solapa}"`);
  const matriz = XLSX.utils.sheet_to_json(hoja, { header: 1, raw: true, defval: null, blankrows: false });
  return armarAuditorias({ matriz, solapa, archivo, fecha1904: Boolean(libro.Workbook?.WBProps?.date1904) });
}

/** De entrada: la primera de las solapas de solapasPorDefecto que tenga auditorias (una vacia se saltea). */
function leerLaPrimera(XLSX: SheetJS, bytes: Uint8Array, solapas: string[], archivo: string): DatosAuditorias {
  for (const [i, s] of solapas.entries()) {
    try {
      return leerAuditorias(XLSX, bytes, s, archivo);
    } catch (e) {
      if (!(e instanceof SolapaVacia) || i === solapas.length - 1) throw e;
    }
  }
  throw new Error('el Excel no tiene solapas');
}

export function PestanaAuditoria() {
  const movil = useMovil();
  const g = useGenerador<DatosAuditorias>((d) => d.auditorias.map((a) => ({ archivo: a.archivo, titulo: `${a.nombre}, ruta ${a.ruta}` })));
  const [solapa, setSolapa] = useState('');
  const [periodo, setPeriodo] = useState('');
  const [rango, setRango] = useState('');
  /** El auditor escrito en la lista, por indice: solo para las que el Excel no lo dice. */
  const [auditores, setAuditores] = useState<Map<number, string>>(new Map());
  const { archivo, datos, ocupado, encima, words, listo, avance, error, cambiarInforme } = g;
  const marcadas = g.marcados;
  const max = MAXIMO;
  const [fuente, setFuente] = useState<FuenteDeFotos | null>(null);
  const [errorFotos, setErrorFotos] = useState('');
  const registro = useRegistro('auditorias');
  /** Lo de recien generado, para "Resumen (PDF)". */
  const [ultimo, setUltimo] = useState<Uso<FilaAuditoria> | null>(null);
  const inputCarpeta = useRef<HTMLInputElement | null>(null);
  const inputZip = useRef<HTMLInputElement | null>(null);
  const fotos = useMemo(() => (fuente ? casosDeFotos(fuente.caminos) : null), [fuente]);
  const asignadas = useMemo(() => (datos && fotos ? fotosDeAuditorias(datos.auditorias, fotos.casos) : null), [datos, fotos]);

  // El catalogo de codigos, para el Detalle de las hojas ("No informa 39 (alimentación eléctrica...)"); sin el, los numeros.
  useEffect(() => {
    cargarCodigos().catch(() => {});
  }, []);

  /** Toma las fotos elegidas (la carpeta o el .zip); los Word ya armados quedan viejos. */
  const elegirFotos = async (leer: () => Promise<FuenteDeFotos>): Promise<void> => {
    setErrorFotos('');
    try {
      const f = await leer();
      if (!f.caminos.length) {
        setErrorFotos(`En ${f.nombre} no hay fotos (.jfif, .jpg, .png).`);
        return;
      }
      cambiarInforme(() => setFuente(f));
    } catch (e) {
      setErrorFotos(mensaje(e, 'No se pudieron leer las fotos'));
    }
  };

  /** Lee la solapa elegida (de entrada, la primera con auditorias de varias) y muestra las auditorias, todas marcadas; el periodo sale de la solapa o del archivo. */
  const leer = async (bytes: Uint8Array, solapas: string[], nombre: string): Promise<void> => {
    const d = await g.leer(`Leyendo la solapa "${solapas[0] ?? ''}"…`, (XLSX) => leerLaPrimera(XLSX, bytes, solapas, nombre));
    if (d) {
      setAuditores(new Map());
      setSolapa(d.solapa);
      setPeriodo(d.periodo);
      setRango(d.rango);
    }
  };

  const elegir = (f: File | undefined): Promise<void> =>
    g.elegir(f, (a) => {
      const solapas = solapasPorDefecto(a.solapas);
      setSolapa(solapas[0] ?? '');
      return leer(a.bytes, solapas, a.nombre);
    });

  const cambiarSolapa = (s: string): void => {
    if (!archivo || ocupado) return;
    setSolapa(s);
    g.ocupar(() => leer(archivo.bytes, [s], archivo.nombre));
  };

  const marcar = g.marcar;
  const cambiarMarcas = g.cambiarMarcas;

  /** Quien audito una: el del Excel; si no lo dice, lo escrito en la lista. */
  const auditorDe = (i: number): string => (datos?.auditorias[i]?.auditor || auditores.get(i) || '').trim();
  const cambiarAuditor = (i: number, texto: string): void =>
    cambiarInforme(() =>
      setAuditores((antes) => {
        const nuevos = new Map(antes);
        nuevos.set(i, texto);
        return nuevos;
      }),
    );

  /** Arma el Word de cada auditoria marcada; no baja nada. */
  const generar = (): Promise<void> => {
    if (!periodo.trim() || !datos || !archivo) return Promise.resolve();
    const d0 = datos;
    const nombre = archivo.nombre;
    return g
      .generar(async (JSZip, d, i) => {
        const casos = fuente ? asignadas?.porAuditoria.get(i) : undefined;
        const opciones = { periodo, rango, maximo: max, auditor: auditorDe(i) };
        return casos ? crearDocxAuditoria(JSZip, d.auditorias[i]!, opciones, await hojasConFotos(fuente!, casos)) : crearDocxAuditoria(JSZip, d.auditorias[i]!, opciones);
      })
      .then((hechos) => {
        // Lo generado queda en el historial de la pestana (registro.ts), sin datos de clientes.
        if (!hechos?.length) return;
        const filas = hechos.flatMap((i) => {
          const a = d0.auditorias[i];
          return a ? [{ nombre: a.nombre, legajo: a.legajoEmpresa, ruta: a.ruta, fecha: a.fechaAuditoria, errores: multables(a), ...(a.noMultables ? { noMultables: a.noMultables } : {}), fotos: fotosDe(i), porcentaje: a.porcentaje, excedido: excedido(a, max), lectura: a.fechaLectura, muestra: a.muestra, tipos: erroresPorTipo(a), auditor: auditorDe(i) }] : [];
        });
        const uso = { cuando: new Date().toISOString(), archivo: nombre, solapa: d0.solapa, periodo: [periodo.trim(), rango.trim()].filter(Boolean).join(' '), maximo: max, filas };
        setUltimo(uso);
        registro.anotar(uso);
      });
  };

  const descargarZip = (): Promise<void> => g.descargarZip(zipDeAuditorias(periodo));

  const arrastre = g.arrastre((f) => void elegir(f));
  const total = datos?.auditorias.length ?? 0;
  const pasadas = datos ? datos.auditorias.filter((a) => excedido(a, max)).length : 0;
  const resumen: [string, string][] = datos
    ? [
        ['Auditorías', String(total)],
        ['Lectores', String(datos.lectores)],
        ['Errores', String(datos.errores)],
        ...(datos.noMultables ? [['No multables', String(datos.noMultables)] as [string, string]] : []),
        ['Excedidas', `${pasadas} de ${total}`],
      ]
    : [];
  const celda = { p: '3px 8px', height: movil ? 44 : 30, borderBottom: '1px solid var(--bd)' } as const;
  const campo = { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 } as const;
  const sinAuditor = datos ? [...marcadas].filter((i) => !auditorDe(i)).length : 0;
  const falta = !periodo.trim()
    ? 'El nombre de la solapa no dice el mes: escribí el período (por ejemplo, ENERO).'
    : sinAuditor
      ? `El Excel no dice quién auditó ${sinAuditor === 1 ? 'una ruta' : `${sinAuditor} rutas`}: escribilo en la lista.`
      : '';
  /** El periodo salio de la solapa o del archivo: no se escribe. */
  const periodoLeido = Boolean(datos?.periodo);

  // Las fotos: cuantas, cuantos medidores, de cuantas auditorias, y lo que no cierra.
  const conFotos = asignadas?.porAuditoria.size ?? 0;
  const avisos = [...(asignadas?.avisos ?? []), ...(fotos?.sinDatos.map((c) => `${c}: el nombre no dice ${loQueNoDice(c)}.`) ?? [])];
  const fotosDe = (i: number): number => asignadas?.porAuditoria.get(i)?.length ?? 0;
  // Sin fotos, las hojas de los errores quedan para completar a mano: se avisa.
  const sinFotos = Boolean(datos && !fuente && datos.auditorias.some((a) => a.total > 0));
  const elegirCarpeta = (ev: ChangeEvent<HTMLInputElement>): void => {
    const lista = [...(ev.currentTarget.files ?? [])];
    ev.currentTarget.value = '';
    if (lista.length) void elegirFotos(async () => fotosDeCarpeta(lista));
  };
  const elegirZip = (ev: ChangeEvent<HTMLInputElement>): void => {
    const f = ev.currentTarget.files?.[0];
    ev.currentTarget.value = '';
    if (f) void elegirFotos(async () => fotosDeZip((await librerias()).JSZip, f));
  };

  return (
    <>
      <Franja titulo="Informes de auditorías internas" />
      <Box id="auditoria" {...arrastre} sx={{ flex: 1, minHeight: 0, overflow: 'auto', p: movil ? '12px 12px 24px' : '20px 20px 32px' }}>
        <Box sx={{ maxWidth: 860, mx: 'auto', display: 'flex', flexDirection: 'column', gap: '16px', font: `${movil ? 14 : 13}px/1.4 var(--sans)`, color: 'var(--tx)' }}>
          <Panel>
            <Box sx={{ color: 'var(--tx2)' }}>Un documento de Word por auditoría (un lector, una ruta y un día), a partir del Excel de las auditorías internas del período: los errores, el porcentaje contra el máximo del cliente y una hoja por error, agrupados por tipo, con la foto si elegís la carpeta de las fotos.</Box>
            <AvisoPrivacidad id="auditoria-privacidad" />

            <Paso n={1}>Excel</Paso>
            <ElegirExcel prefijo="auditoria" detalle={archivo?.detalle ?? null} ayuda=".xlsx con una fila por error: legajo, apellido y nombres, legajo de la distribuidora, fecha realizada, ruta, muestra, errores, ordenativo, fecha de auditoría y, si las tiene, tipo de error, multable, auditor y caso (el mismo en las filas de un medidor con dos errores, como 40-45)" encima={encima} ocupado={ocupado} onElegir={(f) => void elegir(f)} />

            <Paso n={2}>Solapa</Paso>
            <Box component="label" sx={campo}>
              <Etiqueta>Auditorías</Etiqueta>
              <Desplegable id="auditoria-solapa" ancho="100%" value={archivo ? solapa : ''} disabled={!archivo || ocupado} onChange={(ev) => cambiarSolapa(ev.currentTarget.value)}>
                {archivo ? (
                  archivo.solapas.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))
                ) : (
                  <option value="">Primero elegí el Excel</option>
                )}
              </Desplegable>
            </Box>

            <Paso n={3}>Informe</Paso>
            {/* Todo sale de la solapa (el usuario, 2026-12-24); el periodo se escribe solo si su nombre no dice el mes. */}
            {datos && !periodoLeido ? (
              <Box sx={{ display: 'grid', gridTemplateColumns: movil ? '1fr' : '1fr 1fr', gap: '12px' }}>
                <Box component="label" sx={campo}>
                  <Etiqueta>Período</Etiqueta>
                  <Campo id="auditoria-periodo" ancho="100%" maxLength={30} placeholder="ENERO" value={periodo} disabled={ocupado} onChange={(ev) => cambiarInforme(() => setPeriodo(ev.currentTarget.value))} />
                </Box>
                <Box component="label" sx={campo}>
                  <Etiqueta>Del</Etiqueta>
                  <Campo id="auditoria-rango" ancho="100%" maxLength={40} placeholder="16-12 al 15-01" value={rango} disabled={ocupado} onChange={(ev) => cambiarInforme(() => setRango(ev.currentTarget.value))} />
                </Box>
              </Box>
            ) : null}
            <Box id="auditoria-informe" sx={{ color: 'var(--tx2)', fontVariantNumeric: 'tabular-nums' }}>
              {datos && periodoLeido
                ? `Período ${periodo}${rango ? `, del ${rango}` : ''} · máximo permitido por el cliente ${maximoTexto(MAXIMO)} · auditor de cada fila del Excel`
                : `Sale solo de la solapa: el período («Ene Int 27» es ENERO, del 16-12 al 15-01) y el auditor de cada fila; el máximo permitido por el cliente es ${maximoTexto(MAXIMO)}.`}
            </Box>

            <Paso n={4}>Fotos</Paso>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <Box sx={{ color: 'var(--tx2)', fontSize: 12 }}>
                La carpeta de las auditorías (la del mes, con una subcarpeta por ruta, o la de una ruta) o el .zip de OneDrive. Cada foto con el caso en el nombre, como «Ruta 132915 sec 750 cuenta 999900007 no inf 24 local de ropa» (-A, -B o -Antes, -Despues si son varias): cada medidor es una hoja del detalle, completa, con sus fotos.
              </Box>
              <Box sx={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                {/* Elegir una carpeta no anda en el celular: ahi, el .zip. */}
                {movil ? null : (
                  <Boton id="auditoria-fotos-carpeta" icono="subir" disabled={ocupado} onClick={() => inputCarpeta.current?.click()}>
                    Elegir carpeta
                  </Boton>
                )}
                <Boton id="auditoria-fotos-zip" icono="subir" disabled={ocupado} onClick={() => inputZip.current?.click()}>
                  Elegir .zip
                </Boton>
                {fuente ? (
                  <Boton id="auditoria-fotos-quitar" icono="cerrar" disabled={ocupado} onClick={() => cambiarInforme(() => setFuente(null))}>
                    Quitar
                  </Boton>
                ) : null}
                <input
                  ref={(el) => {
                    inputCarpeta.current = el;
                    el?.setAttribute('webkitdirectory', '');
                  }}
                  id="auditoria-fotos-carpeta-input"
                  type="file"
                  multiple
                  hidden
                  onChange={elegirCarpeta}
                />
                <input ref={inputZip} id="auditoria-fotos-zip-input" type="file" accept=".zip,application/zip" hidden onChange={elegirZip} />
              </Box>
              {fuente && fotos ? (
                <Box id="auditoria-fotos-detalle" sx={{ color: 'var(--tx2)', fontSize: 12, overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums' }}>
                  {[fuente.nombre, plural(fuente.caminos.length, 'foto', 'fotos'), plural(fotos.casos.length, 'medidor', 'medidores'), ...(asignadas ? [`de ${plural(conFotos, 'auditoría', 'auditorías')}`] : [])].join(' · ')}
                </Box>
              ) : null}
              {datos && avisos.length ? (
                <Box component="details" id="auditoria-fotos-avisos" sx={{ p: '6px 10px', border: '1px solid var(--bd2)', borderRadius: '3px', fontSize: 12, '& summary': { cursor: 'pointer', color: 'var(--tx2)' } }}>
                  <summary>{`${plural(avisos.length, 'cosa para revisar', 'cosas para revisar')} (los Word igual se generan)`}</summary>
                  <Box component="ul" sx={{ m: '6px 0 0', pl: '18px', overflowWrap: 'anywhere' }}>
                    {avisos.slice(0, AVISOS).map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                    {avisos.length > AVISOS ? <li>{`y ${avisos.length - AVISOS} más.`}</li> : null}
                  </Box>
                </Box>
              ) : null}
              {sinFotos ? (
                <Box id="auditoria-fotos-falta" sx={{ color: 'var(--mal)', fontSize: 12 }}>
                  Sin las fotos, las hojas de los errores salen en blanco, para completar a mano.
                </Box>
              ) : null}
              {errorFotos ? (
                <Box id="auditoria-fotos-error" role="alert" sx={{ p: '8px 10px', border: '1px solid var(--mal)', background: 'var(--malbg)', borderRadius: '3px' }}>
                  {errorFotos}
                </Box>
              ) : null}
            </Box>

            {datos ? (
              <>
                <Paso n={5} derecha={<span id="auditoria-elegidas">{`${marcadas.size} de ${plural(total, 'elegida', 'elegidas')}`}</span>}>
                  Auditorías
                </Paso>
                <Resumen datos={resumen} />
              </>
            ) : null}

            <Box sx={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end', alignItems: 'center' }}>
              {datos && falta ? (
                <Box component="span" sx={{ mr: 'auto', color: 'var(--mal)', fontSize: 12 }}>
                  {falta}
                </Box>
              ) : null}
              {listo && ultimo ? (
                <Boton id="auditoria-pdf" icono="bajar" titulo="El resumen de lo generado, para pasar (sin datos de clientes)" disabled={ocupado} onClick={() => bajarResumen(ultimo)} lleno={movil}>
                  Resumen (PDF)
                </Boton>
              ) : null}
              {listo && ultimo ? (
                <BotonImagen id="auditoria-imagen" texto="Resumen (imagen)" titulo="El mismo resumen en imagen, una por hoja: en el celular, para compartir por WhatsApp" disabled={ocupado} lleno={movil} armar={() => imagenResumen(ultimo)} />
              ) : null}
              {listo ? (
                <Boton id="auditoria-zip" icono="bajar" disabled={ocupado} onClick={() => void descargarZip()} lleno={movil}>
                  Descargar todo (.zip)
                </Boton>
              ) : null}
              <Boton id="auditoria-generar" primario icono="informes" disabled={!datos || !marcadas.size || ocupado || !!falta} onClick={() => void generar()} lleno={movil}>
                {datos && marcadas.size ? `Generar ${marcadas.size} Word` : 'Generar'}
              </Boton>
            </Box>

            <AvanceYError prefijo="auditoria" avance={avance} error={error} />

            {datos ? (
              <Box component="table" id="auditoria-lista" sx={{ width: '100%', borderCollapse: 'collapse', fontSize: movil ? 14 : 12.5 }}>
                <thead>
                  <tr>
                    <Box component="th" sx={{ width: 36, pl: '10px', background: 'var(--s2)', borderBottom: '1px solid var(--bd2)', textAlign: 'left' }}>
                      <Casilla id="auditoria-todas" titulo="Marcar o desmarcar todas" marcada={total > 0 && marcadas.size === total} aMedias={marcadas.size > 0 && marcadas.size < total} disabled={ocupado} onCambio={(si) => cambiarMarcas(si ? g.todos(datos) : new Set())} />
                    </Box>
                    <Titulo>Lector</Titulo>
                    {movil ? null : <Titulo alinear="center">Ruta</Titulo>}
                    {movil ? null : <Titulo alinear="center">Auditoría</Titulo>}
                    {movil ? null : <Titulo>Auditor</Titulo>}
                    <Titulo alinear="center">%</Titulo>
                    <Titulo alinear="right">Word</Titulo>
                  </tr>
                </thead>
                <tbody>
                  {datos.auditorias.map((a, i) => {
                    const marcada = marcadas.has(i);
                    const word = words.get(i);
                    const apagado = marcada ? 'var(--tx)' : 'var(--ap)';
                    const pasa = excedido(a, max);
                    // El del Excel, escrito; solo si no lo dice, un campo para escribirlo.
                    const campoAuditor = a.auditor ? (
                      <Box component="span" id={`auditoria-auditor-${i}`} sx={{ color: apagado }}>
                        {a.auditor}
                      </Box>
                    ) : (
                      <Campo
                        id={`auditoria-auditor-${i}`}
                        aria-label={`Quién auditó la ruta ${a.ruta} de ${a.nombre}`}
                        ancho="100%"
                        maxLength={60}
                        placeholder="Auditor"
                        value={auditores.get(i) ?? ''}
                        disabled={ocupado}
                        sx={marcada && !auditorDe(i) ? { borderColor: 'var(--mal)' } : {}}
                        onChange={(ev) => cambiarAuditor(i, ev.currentTarget.value)}
                      />
                    );
                    return (
                      <Box component="tr" key={a.archivo} sx={{ '&:nth-of-type(even)': { background: 'var(--alt)' } }}>
                        <Box component="td" sx={{ ...celda, width: 36, pl: '10px', pr: 0 }}>
                          <Casilla id={`auditoria-${i}`} titulo={`Elegir la auditoría de ${a.nombre}, ruta ${a.ruta}`} marcada={marcada} disabled={ocupado} onCambio={(si) => marcar(i, si)} />
                        </Box>
                        <Box component="td" sx={celda}>
                          <Box component="label" htmlFor={`auditoria-${i}`} sx={{ display: 'block', cursor: 'pointer' }}>
                            <Box component="span" sx={{ fontWeight: 600, color: apagado }}>
                              {a.nombre}
                            </Box>
                            <Box component="span" sx={{ display: movil ? 'block' : 'inline', ml: movil ? 0 : '8px', font: '11px var(--mono)', color: 'var(--ap)' }}>
                              {[...(movil ? [`ruta ${a.ruta}`, a.fechaAuditoria] : [`legajo ${a.legajoEmpresa}`]), plural(multables(a), 'error', 'errores'), ...(a.noMultables ? [plural(a.noMultables, 'no multable', 'no multables')] : []), ...(fotosDe(i) ? [`${fotosDe(i)} con foto`] : [])].join(' · ')}
                            </Box>
                          </Box>
                          {movil ? <Box sx={{ mt: '4px', mb: '4px' }}>{campoAuditor}</Box> : null}
                        </Box>
                        {movil ? null : (
                          <Box component="td" sx={{ ...celda, width: 80, textAlign: 'center', fontFamily: 'var(--mono)', color: apagado }}>
                            {a.ruta}
                          </Box>
                        )}
                        {movil ? null : (
                          <Box component="td" sx={{ ...celda, width: 96, textAlign: 'center', fontFamily: 'var(--mono)', color: apagado }}>
                            {a.fechaAuditoria}
                          </Box>
                        )}
                        {movil ? null : (
                          <Box component="td" sx={{ ...celda, width: 170 }}>
                            {campoAuditor}
                          </Box>
                        )}
                        <Box component="td" title={resultadoDe(a, max)} sx={{ ...celda, width: 72, textAlign: 'center', fontFamily: 'var(--mono)', fontWeight: 600, color: marcada ? (pasa ? 'var(--mal)' : 'var(--ok)') : 'var(--ap)' }}>
                          {porcentajeTexto(a.porcentaje)}
                        </Box>
                        <Box component="td" sx={{ ...celda, width: 120, textAlign: 'right' }}>
                          {word ? (
                            <Boton titulo={a.archivo} disabled={ocupado} onClick={() => g.descargarWord(i)}>
                              Descargar
                            </Boton>
                          ) : (
                            <Box component="span" sx={{ color: 'var(--ap)', fontSize: 12 }}>
                              {!marcada ? 'No elegida' : ocupado ? 'En espera' : 'Sin generar'}
                            </Box>
                          )}
                        </Box>
                      </Box>
                    );
                  })}
                </tbody>
              </Box>
            ) : null}
          </Panel>

          <Anteriores
            prefijo="auditoria"
            registro={registro}
            que={['auditoría', 'auditorías']}
            resumen={(u) => [plural(u.filas.filter((f) => f.excedido).length, 'excedida', 'excedidas'), ...(u.maximo === undefined ? [] : [`máximo ${String(u.maximo).replace('.', ',')} %`]), ...auditoresDe(u)]}
            onPdf={bajarResumen}
            onImagen={imagenResumen}
          />
        </Box>
      </Box>
    </>
  );
}
