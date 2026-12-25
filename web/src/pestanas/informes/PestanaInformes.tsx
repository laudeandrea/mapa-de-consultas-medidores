import { useMemo, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import Box from '@mui/material/Box';
import { archivoConPeriodo } from './bolson/datos';
import type { Datos } from './bolson/datos';
import { archivosDeCasos, armarWord, elaboradoGuardado, guardarElaborado, leerHistoriales, leerLaSemana, nombreDelZip, solapasPorDefecto, tablasDelInforme } from './bolson/generar';
import { avisosDeCasos } from './bolson/historial';
import type { Historial } from './bolson/historial';
import { Boton, Campo, Desplegable, Etiqueta } from '../../componentes/controles';
import { Franja } from '../../componentes/Franja';
import { fold } from '../../lib/formato';
import { useMovil } from '../../lib/movil';
import { AvanceYError, AvisoPrivacidad, bajar, bajarImagenes, BotonImagen, Casilla, ElegirExcel, librerias, mensaje, Panel, Paso, pintar, plural, Resumen, Titulo } from './comun';
import { useGenerador } from './useGenerador';
import { Anteriores } from './Anteriores';
import { contarTipos, contarValores } from './registro';
import type { FilaBolson, Uso } from './registro';
import { useRegistro } from './useRegistro';
import { TIPO_PDF } from './pdf';
import { lienzoBolson, pdfDeBolson, resumenBolson } from './resumen';

/*
 * Errores de bolson (bajo INFORMES, solo el admin): los informes de errores de bolson, un Word por
 * lector a partir del Excel del acumulado (la version web de
 * generar_informe_semanal.py; bolson/generar.ts). Se elige el Excel (o se suelta en la
 * pestana), las dos solapas, los Excel de cada caso (la carpeta, un .zip o
 * los archivos: sus lecturas y ordenativos van como tablas en Detalle y
 * Observaciones, historial.ts), las fechas del nombre (de la fechapenal) y
 * quien lo elabora (se recuerda en el navegador), y aparecen los lectores,
 * todos marcados: se marcan o desmarcan de a uno o todos juntos. "Generar"
 * arma el Word de cada marcado (Apellido_Nombre_Errores_Bolson_05-10 al
 * 15-10.docx) sin bajar nada: despues se baja "Descargar todo (.zip)"
 * (Errores_Bolson_<fechas>.zip, solo los marcados) o cada Word desde la lista.
 *
 * El Excel tiene datos de clientes: se lee aca, en el navegador, y no se manda
 * a ningun lado (tampoco al registro de errores: los mensajes se muestran en la
 * pestana, no como avisos). SheetJS y JSZip (1 MB) se cargan recien al usarla,
 * desde los mismos archivos de vendor/, y no se guardan para abrir sin senal
 * (vite.config.ts). Lo que comparte con Auditoria interna esta en comun.tsx (la
 * pantalla) y en useGenerador.ts (elegir, marcar, generar y bajar).
 */

/** Los lectores de las solapas elegidas (y la anual, para el resumen). */
interface Lectores {
  datos: Datos;
  solapaAnual: string;
}

/** Los Excel de los casos elegidos: de donde (la carpeta, el .zip o "N archivos") y los que son de un caso. */
interface ExcelDeCasos {
  nombre: string;
  historiales: Historial[];
}

/** Baja el resumen en PDF de un uso (el recien generado o uno de antes): resumen.ts. */
const bajarResumen = (u: Uso<FilaBolson>): void => bajar(new Blob([resumenBolson(u) as BlobPart], { type: TIPO_PDF }), pdfDeBolson(u));
/** El mismo resumen en imagenes, una por hoja (imagen.ts; el usuario, 2026-11-20): en el celular, para compartir. */
const imagenResumen = (u: Uso<FilaBolson>): Promise<number> => bajarImagenes(lienzoBolson(u), pdfDeBolson(u), 'Resumen de errores de bolsón');

/** Cuantos avisos se muestran (el resto, "y N mas"). */
const AVISOS = 30;

export function PestanaInformes() {
  const movil = useMovil();
  /** Las fechas del nombre de los Word ("05-10 al 15-10", de la fechapenal; se pueden corregir). */
  const [periodo, setPeriodo] = useState('');
  const g = useGenerador<Lectores>((l) => l.datos.informes.map((inf) => ({ archivo: archivoConPeriodo(inf.archivo, periodo), titulo: inf.nombre })));
  const [semana, setSemana] = useState('');
  const [anual, setAnual] = useState('');
  const [elaborado, setElaborado] = useState(elaboradoGuardado);
  const [marcar, setMarcar] = useState(true);
  const [casos, setCasos] = useState<ExcelDeCasos | null>(null);
  const [errorCasos, setErrorCasos] = useState('');
  const [leyendoCasos, setLeyendoCasos] = useState('');
  const registro = useRegistro('bolson');
  /** Lo de recien generado, para "Resumen (PDF)". */
  const [ultimo, setUltimo] = useState<Uso<FilaBolson> | null>(null);
  const inputCarpeta = useRef<HTMLInputElement | null>(null);
  const inputArchivos = useRef<HTMLInputElement | null>(null);
  const { archivo, ocupado, marcados, words } = g;
  const quieto = ocupado || Boolean(leyendoCasos);

  /**
   * Lee las solapas y muestra los lectores, todos marcados; las fechas del
   * nombre salen de la solapa. semanas: la elegida o, al elegir el Excel, las
   * de mes de la ultima para atras (la primera con casos).
   */
  const leer = async (bytes: Uint8Array, semanas: string[], solapaAnual: string): Promise<Lectores | null> => {
    const l = await g.leer(`Leyendo las solapas "${semanas[0] ?? ''}" y "${solapaAnual}"…`, (XLSX) => ({ datos: leerLaSemana(XLSX, bytes, semanas, solapaAnual), solapaAnual }));
    if (l) {
      setSemana(l.datos.solapa);
      setPeriodo(l.datos.periodoNombre);
    }
    return l;
  };

  /** Lee los Excel de los casos (la carpeta, un .zip o los archivos elegidos); los Word ya armados quedan viejos. */
  const elegirCasos = async (lista: File[], nombre: string): Promise<void> => {
    if (!lista.length || quieto) return;
    setErrorCasos('');
    setLeyendoCasos('Leyendo los Excel de los casos…');
    try {
      const { XLSX, JSZip } = await librerias();
      await pintar();
      const archivos = await archivosDeCasos(JSZip, lista);
      const historiales = await leerHistoriales(XLSX, archivos, async (n, total) => {
        setLeyendoCasos(`Leyendo los Excel de los casos: ${n} de ${total}…`);
        await pintar();
      });
      if (!historiales.length) {
        setErrorCasos(`En ${nombre} no hay ningún Excel de un caso (los «Reporte de lecturas por Cuenta», con la hoja Lecturas).`);
        return;
      }
      g.cambiarInforme(() => setCasos({ nombre, historiales }));
    } catch (e) {
      setErrorCasos(mensaje(e, 'No se pudieron leer los Excel de los casos'));
    } finally {
      setLeyendoCasos('');
    }
  };
  const alElegirCasos = (ev: ChangeEvent<HTMLInputElement>, carpeta: boolean): void => {
    const lista = [...(ev.currentTarget.files ?? [])];
    ev.currentTarget.value = '';
    const primero = lista[0];
    const nombre = carpeta ? primero?.webkitRelativePath.split('/')[0] || 'la carpeta' : lista.length === 1 ? (primero?.name ?? '') : plural(lista.length, 'archivo', 'archivos');
    void elegirCasos(lista, nombre);
  };

  const elegir = (f: File | undefined): Promise<void> =>
    g.elegir(f, (a) => {
      const porDefecto = solapasPorDefecto(a.solapas);
      setSemana(porDefecto.semana);
      setAnual(porDefecto.anual);
      return leer(a.bytes, porDefecto.semanas, porDefecto.anual);
    });

  const cambiarSolapa = (cual: 'semana' | 'anual', valor: string): void => {
    if (!archivo || ocupado) return;
    const s = cual === 'semana' ? valor : semana;
    const a = cual === 'anual' ? valor : anual;
    setSemana(s);
    setAnual(a);
    g.ocupar(() => leer(archivo.bytes, [s], a));
  };

  /** Arma el Word de cada lector marcado; no baja nada (se baja con "Descargar todo" o de a uno). */
  const generar = (): Promise<void> => {
    const elaboradoPor = elaborado.trim();
    guardarElaborado(elaboradoPor);
    const d0 = g.datos?.datos;
    const nombre = archivo?.nombre ?? '';
    const fechas = periodo.trim();
    return g
      .generar((JSZip, l, i) => {
        const informe = l.datos.informes[i]!;
        return armarWord(JSZip, l.datos, informe, { elaboradoPor, casos: casos ? tablasDelInforme(casos.historiales, informe, marcar) : [] });
      })
      .then((hechos) => {
        // Lo generado queda en el historial de la pestana (registro.ts): lector, legajo, sus casos por tipo y por motivo y el acumulado, sin datos de clientes.
        if (!hechos?.length || !d0) return;
        const filas = hechos.flatMap((i) => {
          const inf = d0.informes[i];
          return inf ? [{ nombre: inf.nombre, legajo: inf.legajo, casos: inf.casos.length, tipos: contarTipos(inf.tipos, inf.casos), detalles: contarValores(inf.casos.map((c) => c.detalleMulta)), ...(inf.total === null ? {} : { acumulado: inf.total }) }] : [];
        });
        const uso = { cuando: new Date().toISOString(), archivo: nombre, solapa: d0.solapa, periodo: fechas || d0.penalizaciones, penalizaciones: d0.penalizaciones, anio: d0.anio, ...(elaboradoPor ? { elaborado: elaboradoPor } : {}), filas };
        setUltimo(uso);
        registro.anotar(uso);
      });
  };

  const lectores = g.datos;
  const datos = lectores?.datos;
  const meses = datos?.meses ?? [];
  const total = datos?.informes.length ?? 0;
  const resumen: [string, string][] = datos
    ? [
        ['Casos', String(datos.casos)],
        ['Lectores', String(total)],
        ['Penalizaciones del', datos.penalizaciones],
        // Los meses; la solapa, solo si no se llama como el titulo ("acumulado 2026" ya lo dice).
        [`Acumulado ${datos.anio}`, [fold(lectores?.solapaAnual ?? '').trim() === `acumulado ${datos.anio}` ? '' : (lectores?.solapaAnual ?? ''), meses.length === 1 ? meses[0] : `${meses[0]} a ${meses[meses.length - 1]}`].filter(Boolean).join(' · ')],
      ]
    : [];
  const celda = { p: '3px 8px', height: movil ? 44 : 30, borderBottom: '1px solid var(--bd)' } as const;
  const campo = { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 } as const;

  // Que Excel le toca a cada caso, y lo que no cierra (sin su Excel, o sin la lectura de la fecha error).
  const cobertura = useMemo(() => {
    if (!datos || !casos) return null;
    const porLector = datos.informes.map((inf) => tablasDelInforme(casos.historiales, inf, marcar));
    const avisos = datos.informes.flatMap((inf, i) => avisosDeCasos(inf.nombre, inf.casos, porLector[i] ?? [], marcar));
    const con = porLector.map((t) => t.filter(Boolean).length);
    return { con, total: con.reduce((a, b) => a + b, 0), avisos };
  }, [datos, casos, marcar]);

  return (
    <>
      <Franja titulo="Informes de errores de bolsón" />
      <Box id="informes" {...g.arrastre((f) => void elegir(f))} sx={{ flex: 1, minHeight: 0, overflow: 'auto', p: movil ? '12px 12px 24px' : '20px 20px 32px' }}>
        <Box sx={{ maxWidth: 860, mx: 'auto', display: 'flex', flexDirection: 'column', gap: '16px', font: `${movil ? 14 : 13}px/1.4 var(--sans)`, color: 'var(--tx)' }}>
          <Panel>
            <Box sx={{ color: 'var(--tx2)' }}>Un documento de Word por lector, con sus errores de la semana, el acumulado del año y, de cada caso, sus lecturas y ordenativos, a partir del Excel del acumulado de errores del bolsón y del Excel de cada caso.</Box>
            <AvisoPrivacidad id="informes-privacidad" />

            <Paso n={1}>Excel</Paso>
            <ElegirExcel prefijo="informes" detalle={archivo?.detalle ?? null} ayuda=".xlsx con la solapa de la semana o el mes y la del acumulado anual" encima={g.encima} ocupado={ocupado} onElegir={(f) => void elegir(f)} />

            <Paso n={2}>Solapas</Paso>
            <Box sx={{ display: 'grid', gridTemplateColumns: movil ? '1fr' : '1fr 1fr', gap: '12px' }}>
              {(
                [
                  ['semana', 'Semana / mes', semana],
                  ['anual', 'Acumulado anual', anual],
                ] as const
              ).map(([cual, titulo, valor]) => (
                <Box key={cual} component="label" sx={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
                  <Etiqueta>{titulo}</Etiqueta>
                  <Desplegable id={`informes-solapa-${cual}`} ancho="100%" value={archivo ? valor : ''} disabled={!archivo || ocupado} onChange={(ev) => cambiarSolapa(cual, ev.currentTarget.value)}>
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
              ))}
            </Box>

            {datos?.avisos.length ? (
              <Box component="ul" id="informes-avisos" role="status" sx={{ m: 0, p: '8px 10px 8px 26px', border: '1px solid var(--mal)', background: 'var(--malbg)', borderRadius: '3px', overflowWrap: 'anywhere' }}>
                {datos.avisos.map((t) => (
                  <li key={t}>{t}</li>
                ))}
              </Box>
            ) : null}

            <Paso n={3}>Excel de cada caso</Paso>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              <Box sx={{ color: 'var(--tx2)', fontSize: 12 }}>
                La carpeta con los «Reporte de lecturas por Cuenta» (o «por Medidor-Tipo») de los casos, un .zip o esos Excel sueltos. Cada caso toma el suyo por la cuenta y en el Word van sus lecturas (3. Detalle) y sus ordenativos (4. Observaciones). Lo demás que haya (el acumulado, el de la distribuidora, los Word) no se usa.
              </Box>
              <Box sx={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                {/* Elegir una carpeta no anda en el celular: ahi, el .zip o los archivos. */}
                {movil ? null : (
                  <Boton id="informes-casos-carpeta" icono="subir" disabled={quieto} onClick={() => inputCarpeta.current?.click()}>
                    Elegir carpeta
                  </Boton>
                )}
                <Boton id="informes-casos-archivos" icono="subir" disabled={quieto} onClick={() => inputArchivos.current?.click()}>
                  Elegir .zip o archivos
                </Boton>
                {casos ? (
                  <Boton id="informes-casos-quitar" icono="cerrar" disabled={quieto} onClick={() => g.cambiarInforme(() => setCasos(null))}>
                    Quitar
                  </Boton>
                ) : null}
                <input
                  ref={(el) => {
                    inputCarpeta.current = el;
                    el?.setAttribute('webkitdirectory', '');
                  }}
                  id="informes-casos-carpeta-input"
                  type="file"
                  multiple
                  hidden
                  onChange={(ev) => alElegirCasos(ev, true)}
                />
                <input ref={inputArchivos} id="informes-casos-input" type="file" multiple accept=".zip,.xlsx,.xls,.xlsm,application/zip" hidden onChange={(ev) => alElegirCasos(ev, false)} />
              </Box>
              {leyendoCasos ? (
                <Box id="informes-casos-leyendo" role="status" sx={{ color: 'var(--tx2)', fontSize: 12 }}>
                  {leyendoCasos}
                </Box>
              ) : null}
              {casos ? (
                <Box id="informes-casos-detalle" sx={{ color: 'var(--tx2)', fontSize: 12, overflowWrap: 'anywhere', fontVariantNumeric: 'tabular-nums' }}>
                  {[casos.nombre, plural(casos.historiales.length, 'Excel de un caso', 'Excel de casos'), ...(cobertura && datos ? [`${cobertura.total} de ${plural(datos.casos, 'caso', 'casos')} con su Excel`] : [])].join(' · ')}
                </Box>
              ) : datos ? (
                <Box id="informes-casos-falta" sx={{ color: 'var(--mal)', fontSize: 12 }}>
                  Sin los Excel de los casos, Detalle y Observaciones salen con un renglón en blanco para pegar las capturas.
                </Box>
              ) : null}
              {cobertura?.avisos.length ? (
                <Box component="details" id="informes-casos-avisos" sx={{ p: '6px 10px', border: '1px solid var(--bd2)', borderRadius: '3px', fontSize: 12, '& summary': { cursor: 'pointer', color: 'var(--tx2)' } }}>
                  <summary>{`${plural(cobertura.avisos.length, 'cosa para revisar', 'cosas para revisar')} (los Word igual se generan)`}</summary>
                  <Box component="ul" sx={{ m: '6px 0 0', pl: '18px', overflowWrap: 'anywhere' }}>
                    {cobertura.avisos.slice(0, AVISOS).map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                    {cobertura.avisos.length > AVISOS ? <li>{`y ${cobertura.avisos.length - AVISOS} más.`}</li> : null}
                  </Box>
                </Box>
              ) : null}
              {errorCasos ? (
                <Box id="informes-casos-error" role="alert" sx={{ p: '8px 10px', border: '1px solid var(--mal)', background: 'var(--malbg)', borderRadius: '3px' }}>
                  {errorCasos}
                </Box>
              ) : null}
            </Box>

            <Paso n={4}>Informe</Paso>
            <Box sx={{ display: 'grid', gridTemplateColumns: movil ? '1fr' : '1fr 1fr', gap: '12px' }}>
              <Box component="label" sx={campo}>
                <Etiqueta>Fechas en el nombre del archivo</Etiqueta>
                <Campo
                  id="informes-periodo"
                  ancho="100%"
                  maxLength={40}
                  placeholder="05-10 al 15-10"
                  value={periodo}
                  disabled={quieto}
                  onChange={(ev) => {
                    const v = ev.currentTarget.value;
                    g.cambiarInforme(() => setPeriodo(v));
                  }}
                />
              </Box>
              <Box component="label" sx={campo}>
                <Etiqueta>Elaborado por</Etiqueta>
                <Campo
                  id="informes-elaborado"
                  ancho="100%"
                  maxLength={80}
                  autoComplete="name"
                  placeholder="Nombre y apellido"
                  value={elaborado}
                  disabled={ocupado}
                  // Los Word armados tienen el nombre anterior.
                  onChange={(ev) => {
                    const v = ev.currentTarget.value;
                    g.cambiarInforme(() => setElaborado(v));
                  }}
                  onBlur={(ev) => guardarElaborado(ev.currentTarget.value)}
                />
              </Box>
            </Box>
            <Box component="label" htmlFor="informes-amarillo" sx={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: quieto ? 'default' : 'pointer', color: 'var(--tx2)' }}>
              <Casilla id="informes-amarillo" titulo="Marcar en amarillo la lectura del error" marcada={marcar} disabled={quieto} onCambio={(si) => g.cambiarInforme(() => setMarcar(si))} />
              Marcar en amarillo y negrita en Detalle y Observaciones: las celdas pintadas en el Excel del caso (en Observaciones, la fila entera) o, si no tiene, una celda de la lectura del error (la de la fecha error)
            </Box>

            {lectores && datos ? (
              <>
                <Paso n={5} derecha={<span id="informes-elegidos">{`${marcados.size} de ${plural(total, 'elegido', 'elegidos')}`}</span>}>
                  Lectores
                </Paso>
                <Resumen datos={resumen} />
              </>
            ) : null}

            {/* Los botones, el avance y los avisos arriba de la lista: con muchos lectores no hay que bajar hasta el final.
                A la derecha (el usuario, 2026-10-06), Generar al final: no se corre cuando aparece Descargar todo. */}
            <Box sx={{ display: 'flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              {g.listo && ultimo ? (
                <Boton id="informes-pdf" icono="bajar" titulo="El resumen de lo generado, para pasar (sin datos de clientes)" disabled={ocupado} onClick={() => bajarResumen(ultimo)} lleno={movil}>
                  Resumen (PDF)
                </Boton>
              ) : null}
              {g.listo && ultimo ? (
                <BotonImagen id="informes-imagen" texto="Resumen (imagen)" titulo="El mismo resumen en imagen, una por hoja: en el celular, para compartir por WhatsApp" disabled={ocupado} lleno={movil} armar={() => imagenResumen(ultimo)} />
              ) : null}
              {g.listo ? (
                <Boton id="informes-zip" icono="bajar" disabled={ocupado} onClick={() => void g.descargarZip(nombreDelZip(datos?.solapa ?? '', periodo))} lleno={movil}>
                  Descargar todo (.zip)
                </Boton>
              ) : null}
              <Boton id="informes-generar" primario icono="informes" disabled={!lectores || !marcados.size || quieto} onClick={() => void generar()} lleno={movil}>
                {lectores && marcados.size ? `Generar ${marcados.size} Word` : 'Generar'}
              </Boton>
            </Box>

            <AvanceYError prefijo="informes" avance={g.avance} error={g.error} />

            {lectores && datos ? (
              <>
                <Box component="table" id="informes-lista" sx={{ width: '100%', borderCollapse: 'collapse', fontSize: movil ? 14 : 12.5 }}>
                  <thead>
                    <tr>
                      <Box component="th" sx={{ width: 36, pl: '10px', background: 'var(--s2)', borderBottom: '1px solid var(--bd2)', textAlign: 'left' }}>
                        <Casilla id="informes-todos" titulo="Marcar o desmarcar a todos" marcada={total > 0 && marcados.size === total} aMedias={marcados.size > 0 && marcados.size < total} disabled={ocupado} onCambio={(si) => g.cambiarMarcas(si ? g.todos(lectores) : new Set())} />
                      </Box>
                      <Titulo>Lector</Titulo>
                      <Titulo alinear="center">Casos</Titulo>
                      <Titulo alinear="right">Word</Titulo>
                    </tr>
                  </thead>
                  <tbody>
                    {datos.informes.map((inf, i) => {
                      const marcado = marcados.has(i);
                      const word = words.get(i);
                      const apagado = marcado ? 'var(--tx)' : 'var(--ap)';
                      return (
                        <Box component="tr" key={inf.archivo} sx={{ '&:nth-of-type(even)': { background: 'var(--alt)' } }}>
                          <Box component="td" sx={{ ...celda, width: 36, pl: '10px', pr: 0 }}>
                            <Casilla id={`informes-lector-${i}`} titulo={`Elegir a ${inf.nombre}`} marcada={marcado} disabled={ocupado} onCambio={(si) => g.marcar(i, si)} />
                          </Box>
                          <Box component="td" sx={celda}>
                            <Box component="label" htmlFor={`informes-lector-${i}`} sx={{ display: 'block', cursor: 'pointer' }}>
                              <Box component="span" sx={{ fontWeight: 600, color: apagado }}>
                                {inf.nombre}
                              </Box>
                              <Box component="span" sx={{ display: movil ? 'block' : 'inline', ml: movil ? 0 : '8px', font: '11px var(--mono)', color: 'var(--ap)' }}>
                                {[`legajo ${inf.legajo}`, ...(cobertura ? [`${cobertura.con[i] ?? 0} de ${inf.casos.length} con Excel`] : [])].join(' · ')}
                              </Box>
                            </Box>
                          </Box>
                          <Box component="td" sx={{ ...celda, width: 60, textAlign: 'center', fontFamily: 'var(--mono)', color: apagado }}>
                            {inf.casos.length}
                          </Box>
                          <Box component="td" sx={{ ...celda, width: 120, textAlign: 'right' }}>
                            {word ? (
                              <Boton titulo={inf.archivo} disabled={ocupado} onClick={() => g.descargarWord(i)}>
                                Descargar
                              </Boton>
                            ) : (
                              <Box component="span" sx={{ color: 'var(--ap)', fontSize: 12 }}>
                                {!marcado ? 'No elegido' : ocupado ? 'En espera' : 'Sin generar'}
                              </Box>
                            )}
                          </Box>
                        </Box>
                      );
                    })}
                  </tbody>
                </Box>
              </>
            ) : null}
          </Panel>

          <Anteriores
            prefijo="informes"
            registro={registro}
            que={['lector', 'lectores']}
            resumen={(u) => [plural(u.filas.reduce((s, f) => s + f.casos, 0), 'caso', 'casos'), ...(u.elaborado ? [`elaborado por ${u.elaborado}`] : [])]}
            onPdf={bajarResumen}
            onImagen={imagenResumen}
          />
        </Box>
      </Box>
    </>
  );
}
