/*
 * El "Reporte de lecturas por Zona-Contratista" leido como lo lee la PC, y el
 * historial de visitas de cada medidor que sale de el, para la pagina web
 * (Cargar reportes, solo el admin; el usuario, 2026-11-19: "que figure toda la
 * info de zona contratista lista para consulta", "solo lo que ya se venia
 * mostrando").
 *
 * Como se lee cada hoja (que hojas son, el encabezado a nombres de columna, las
 * fechas y horas de Excel, las coordenadas sin punto, los codigos con dos
 * cifras, la hora de un ordenativo que no la trae) esta solo aca: lo usan la
 * pagina (leerHoja) y npm run importar (server/pipeline/importar-reporte.ts,
 * con columnasDeHoja y corrector), asi la misma fila tiene la misma clave en
 * los dos (server/test/importar-reporte.test.ts lo prueba con un Excel).
 *
 * El historial copia en cambio las reglas de la PC:
 *   - lecturas_todas (server/pipeline/analisis.ts): una visita por medidor,
 *     dia, hora y tipo de actividad (la primera), con el lector sin espacios,
 *     si se leyo el estado y el modo de lectura;
 *   - la tabla ordenativos (server/pipeline/ordenativos.ts) y el historial de
 *     la ficha (consultaHistorial en server/src/datos/fuente-sqlite.ts): los
 *     codigos de cada visita, unidos con " · ", y solo las visitas con lector.
 *
 * server/test/historial-web.test.ts compara este historial con el que arma la
 * PC en la base de prueba: si cambia una de esas reglas, cambiar esta tambien.
 * Sin Node ni DOM: lo usan la pagina y las pruebas.
 */

/** Un valor de una fila (null: la celda vacia, como la guarda el importador). */
export type Registro = Record<string, string | null>;

/** "Nº Legajo" -> "n_legajo", "Pto. Servicio" -> "pto_servicio" (como server/pipeline/xlsx.ts). */
export function slug(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Hora de Excel (fraccion del dia) o h:mm[:ss] -> hh:mm:ss. */
export function hora(v: string): string {
  if (/^\d*\.?\d+(e-?\d+)?$/i.test(v)) {
    const s = Math.min(86399, Math.round((Number(v) % 1) * 86400));
    return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((x) => String(x).padStart(2, '0')).join(':');
  }
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(v);
  return m ? `${m[1]!.padStart(2, '0')}:${m[2]}:${m[3] ?? '00'}` : v;
}

/**
 * Fecha (y hora, si viene pegada) de una celda: numero de Excel, aaaa-mm-dd,
 * dd/mm/aaaa o dd-mm-aaaa. La fecha como aaaa-mm-dd y la hora como hh:mm:ss
 * ('' si no la trae).
 */
export function fechaHora(v: string): { fecha: string; hora: string } {
  if (/^\d+(\.\d+)?$/.test(v)) {
    const n = Number(v);
    const dia = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000).toISOString().slice(0, 10);
    return { fecha: dia, hora: n % 1 ? hora(String(n % 1)) : '' };
  }
  let m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}:\d{2}(?::\d{2})?))?/.exec(v);
  if (m) return { fecha: `${m[1]}-${m[2]}-${m[3]}`, hora: m[4] ? hora(m[4]) : '' };
  m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}:\d{2}(?::\d{2})?))?$/.exec(v);
  if (m) return { fecha: `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`, hora: m[4] ? hora(m[4]) : '' };
  return { fecha: v, hora: '' };
}

/** Las columnas de coordenadas: en algunos dias del reporte vienen sin el punto decimal. */
export const COLUMNAS_COORDENADAS = ['latitud', 'longitud'] as const;

/** "-346372189" -> "-34.6372189": la zona siempre tiene dos cifras enteras (-34..., -58...). */
export function coordenada(v: string): string {
  const m = /^(-?)(\d{2})(\d{3,})$/.exec(v);
  return m ? `${m[1]}${m[2]}.${m[3]}` : v;
}

/** "6" -> "06", "006" -> "06", "531" -> "531": un codigo numerico con al menos dos cifras. */
export function dosCifras(v: string): string {
  return /^\d+$/.test(v) ? String(Number(v)).padStart(2, '0') : v;
}

/** "2026-08-26" y "05:53:34" -> "2026-08-26T05:53:34.000-03:00", como las fechas de la API (null si falta alguna). */
export function momento(f: string | null, h: string | null): string | null {
  return /^\d{4}-\d{2}-\d{2}$/.test(f ?? '') && /^\d{2}:\d{2}:\d{2}$/.test(h ?? '') ? `${f}T${h}.000-03:00` : null;
}

/** Una de las dos hojas que se leen: sus nombres posibles, los nombres de columna corregidos, la clave y los codigos. */
export interface HojaDelReporte {
  hojas: readonly string[];
  /** slug del titulo -> nombre de la columna, para los que no quedan claros. */
  nombres: Readonly<Record<string, string>>;
  /** Las columnas que identifican una fila: la misma clave, la misma fila (nunca se duplica). */
  clave: readonly string[];
  /** Columnas de codigos que se guardan con dos cifras. */
  codigos: readonly string[];
}

export const HOJA_LECTURAS: HojaDelReporte = {
  // "Lecturas": asi se llamaba en los reportes de antes. "Total Masivo" y "Total Ac": las lecturas
  // separadas en dos hojas (con Piso, Dpto y entre calles de mas). Se leen todas las que haya.
  hojas: ['Total Lecturas', 'Lecturas', 'Total Masivo', 'Total Ac'],
  nombres: { numero_medidor: 'placa', n_legajo: 'legajo', fecha_de_lectura: 'fecha_lectura', horario_de_lectura: 'horario_lectura' },
  // La misma lectura puede venir en dos filas que solo cambian la coordenada: son datos distintos y quedan las dos.
  clave: ['placa', 'fecha_lectura', 'horario_lectura', 'tipo_actividad', 'latitud', 'longitud'],
  codigos: [],
};

export const HOJA_ORDENATIVOS: HojaDelReporte = {
  hojas: ['Ordenativos'],
  nombres: { n_placa: 'placa', fecha_lectura: 'fecha_lectura', horario_lectura: 'horario_lectura' },
  clave: ['placa', 'fecha_lectura', 'horario_lectura', 'ordenativo', 'orden', 'desc_dato'],
  // Los reportes diarios traen "06" y el mensual "6": van con dos cifras, como en la minuta ("06"; el 24 o el 531 quedan igual).
  codigos: ['ordenativo'],
};

/** Si el nombre de una hoja es de lecturas, de ordenativos o de ninguna. */
export function tipoDeHoja(nombre: string): 'lecturas' | 'ordenativos' | null {
  const s = slug(nombre);
  if (HOJA_LECTURAS.hojas.map(slug).includes(s)) return 'lecturas';
  if (HOJA_ORDENATIVOS.hojas.map(slug).includes(s)) return 'ordenativos';
  return null;
}

/**
 * El encabezado de una hoja como nombres de columna: el slug del titulo (o el
 * nombre corregido), sin repetir (`_2`, `_3`...) ni pisar las columnas propias
 * del importador. Si la hora no viene en una columna aparte (reportes de antes
 * y diarios: pegada a la fecha), se suma `horario_lectura` sin celda (i -1) y
 * `sinHora` es true.
 */
export function columnasDeHoja(encabezado: readonly (string | undefined)[], def: HojaDelReporte): { cols: { i: number; nombre: string }[]; sinHora: boolean } {
  const usados = new Set(['clave', 'medidor', 'fecha_hora', 'archivo', 'importado']);
  const cols: { i: number; nombre: string }[] = [];
  for (let i = 0; i < encabezado.length; i++) {
    const titulo = (encabezado[i] ?? '').trim();
    if (!titulo) continue;
    const base = def.nombres[slug(titulo)] ?? (slug(titulo) || `columna_${i + 1}`);
    let nombre = base;
    for (let k = 2; usados.has(nombre); k++) nombre = `${base}_${k}`;
    usados.add(nombre);
    cols.push({ i, nombre });
  }
  const sinHora = !cols.some((c) => c.nombre === 'horario_lectura');
  if (sinHora) cols.push({ i: -1, nombre: 'horario_lectura' });
  return { cols, sinHora };
}

/**
 * Corrige en el lugar los valores de una fila (en el orden de `nombres`; ''
 * la celda vacia): la fecha como aaaa-mm-dd (y su hora pegada, si la de la
 * columna esta vacia), la hora como hh:mm:ss, las coordenadas con su punto y
 * los codigos con dos cifras. Con `horaDe`, una fila sin hora toma la de la
 * lectura del medidor ese dia (los ordenativos sin columna de hora).
 */
export function corrector(nombres: readonly string[], def: HojaDelReporte, horaDe?: (placa: string, dia: string) => string): (valores: string[]) => void {
  const iFecha = nombres.indexOf('fecha_lectura');
  const iHora = nombres.indexOf('horario_lectura');
  const iPlaca = nombres.indexOf('placa');
  const iCoords = COLUMNAS_COORDENADAS.map((c) => nombres.indexOf(c)).filter((i) => i >= 0);
  const iCodigos = def.codigos.map((c) => nombres.indexOf(c)).filter((i) => i >= 0);
  return (valores) => {
    if (iFecha >= 0 && valores[iFecha]) {
      const fh = fechaHora(valores[iFecha]!);
      valores[iFecha] = fh.fecha;
      if (fh.hora && iHora >= 0 && !valores[iHora]) valores[iHora] = fh.hora;
    }
    if (iHora >= 0 && valores[iHora]) valores[iHora] = hora(valores[iHora]!);
    for (const i of iCoords) if (valores[i]) valores[i] = coordenada(valores[i]!);
    for (const i of iCodigos) if (valores[i]) valores[i] = dosCifras(valores[i]!);
    if (horaDe && iFecha >= 0 && iHora >= 0 && !valores[iHora]) valores[iHora] = horaDe(iPlaca >= 0 ? (valores[iPlaca] ?? '') : '', valores[iFecha] ?? '');
  };
}

/**
 * Las filas de una hoja (la primera es el encabezado; cada celda como texto)
 * como registros con los nombres de columna del importador, ya corregidas.
 * `horaDe` da la hora de la lectura de un medidor un dia, para los
 * ordenativos que no la traen. Si falta una columna de la clave, error (como
 * el importador: no se puede guardar sin duplicar).
 */
export function leerHoja(filas: string[][], tipo: 'lecturas' | 'ordenativos', nombreHoja: string, horaDe?: (placa: string, dia: string) => string): Registro[] {
  const def = tipo === 'lecturas' ? HOJA_LECTURAS : HOJA_ORDENATIVOS;
  const encabezado = filas[0];
  if (!encabezado) return [];
  const { cols, sinHora } = columnasDeHoja(encabezado, def);
  const nombres = cols.map((c) => c.nombre);
  for (const k of def.clave) {
    if (!nombres.includes(k)) throw new Error(`La hoja "${nombreHoja}" no tiene la columna ${k}: no tiene el formato del reporte.`);
  }
  // La hora de la lectura solo para los ordenativos sin columna de hora (como el importador).
  const corregir = corrector(nombres, def, sinHora && tipo === 'ordenativos' ? horaDe : undefined);
  const out: Registro[] = [];
  for (let f = 1; f < filas.length; f++) {
    const fila = filas[f]!;
    const valores = cols.map((c) => (c.i < 0 ? '' : String(fila[c.i] ?? '').trim()));
    if (valores.every((v) => v === '')) continue;
    corregir(valores);
    const r: Registro = {};
    nombres.forEach((n, i) => (r[n] = valores[i] === '' ? null : valores[i]!));
    r['fecha_hora'] = momento(r['fecha_lectura'] ?? null, r['horario_lectura'] ?? null);
    out.push(r);
  }
  return out;
}

/** La hora de la lectura de cada medidor cada dia, si hubo una sola (para los ordenativos sin hora). */
export function horasDeLectura(lecturas: Registro[]): (placa: string, dia: string) => string {
  const horas = new Map<string, Set<string>>();
  for (const l of lecturas) {
    const k = `${l['placa'] ?? ''}|${l['fecha_lectura'] ?? ''}`;
    const s = horas.get(k) ?? new Set<string>();
    s.add(l['horario_lectura'] ?? '');
    horas.set(k, s);
  }
  return (placa, dia) => {
    const s = horas.get(`${placa}|${dia}`);
    return s && s.size === 1 ? [...s][0]! : '';
  };
}

/** Una visita del historial de un medidor, con las columnas que publica la PC (ficha-NNN; con_valor "1" o "0"). */
export interface FilaHistorial {
  placa: string;
  dia: string;
  hora: string;
  lector: string;
  con_valor: string;
  actividad: string;
  /** Los codigos de esa visita ("06 · 99"): solo van a la ficha de los supervisores. */
  ordenativos: string;
  modo: string;
}

/** Las columnas del historial, como en la ficha que publica la PC (consultaHistorial en server/src/datos/fuente-sqlite.ts). */
export const COLUMNAS_HISTORIAL = ['placa', 'dia', 'hora', 'lector', 'con_valor', 'actividad', 'ordenativos', 'modo'] as const;

/** La clave de una visita: una por medidor, dia, hora y tipo de actividad (como lecturas_todas). */
export const claveVisita = (f: { placa: string; dia: string; hora: string; actividad: string }): string => `${f.placa}|${f.dia}|${f.hora}|${f.actividad}`;

/** Las columnas que dicen si se leyo el estado (las que haya). */
const VALORES = ['kwh', 'kvarh', 'kwh2', 'kwh_punta'];

/** El codigo como numero para ordenar (CAST de SQLite: lo que no es numero es 0). */
const comoNumero = (v: string): number => {
  const m = /^\s*[+-]?\d+/.exec(v);
  return m ? Number(m[0]) : 0;
};

/**
 * El historial de visitas (solo las que tienen lector, como la ficha) de las
 * lecturas y los ordenativos de un reporte, ya leidos con leerHoja.
 */
export function historialDeReporte(lecturas: Registro[], ordenativos: Registro[]): FilaHistorial[] {
  // lecturas_todas: la primera fila de cada medidor, dia, hora y tipo de actividad, con fecha y hora.
  const visitas = new Map<string, Registro>();
  for (const l of lecturas) {
    if (l['fecha_hora'] == null) continue;
    const k = `${l['placa'] ?? ''}|${l['fecha_lectura'] ?? ''}|${l['horario_lectura'] ?? ''}|${l['tipo_actividad'] ?? ''}`;
    if (!visitas.has(k)) visitas.set(k, l);
  }
  // ordenativos.ts: un codigo por medidor, fecha, hora y codigo, con la hora de su lectura (la misma, o la de ese minuto).
  const primeraLectura = new Map<string, Registro>();
  for (const l of lecturas) {
    const k = `${l['placa'] ?? ''}|${l['fecha_lectura'] ?? ''}|${l['horario_lectura'] ?? ''}`;
    if (!primeraLectura.has(k)) primeraLectura.set(k, l);
  }
  const grupos = new Map<string, { placa: string; dia: string; horaOriginal: string; codigo: string }>();
  for (const o of ordenativos) {
    const placa = o['placa'] ?? '';
    const dia = o['fecha_lectura'] ?? '';
    const h = o['horario_lectura'] ?? '';
    const codigo = o['ordenativo'] ?? '';
    const k = `${placa}|${dia}|${h}|${codigo}`;
    if (!grupos.has(k)) grupos.set(k, { placa, dia, horaOriginal: h, codigo });
  }
  type Codigo = { horaOriginal: string; codigo: string };
  const porVisita = new Map<string, Codigo[]>();
  for (const g of grupos.values()) {
    const l = primeraLectura.get(`${g.placa}|${g.dia}|${g.horaOriginal}`) ?? primeraLectura.get(`${g.placa}|${g.dia}|${g.horaOriginal.slice(0, 6)}00`);
    const horaLectura = l?.['horario_lectura'] ?? g.horaOriginal;
    const codigo = /^\d+$/.test(g.codigo) ? String(Number(g.codigo)).padStart(2, '0') : g.codigo;
    const k = `${g.placa}|${g.dia}|${horaLectura}`;
    const lista = porVisita.get(k) ?? [];
    lista.push({ horaOriginal: g.horaOriginal, codigo });
    porVisita.set(k, lista);
  }
  const out: FilaHistorial[] = [];
  for (const l of visitas.values()) {
    const lector = (l['lector'] ?? '').trim();
    const placa = l['placa'] ?? '';
    if (!lector || !placa) continue;
    const dia = l['fecha_lectura'] ?? '';
    const h = l['horario_lectura'] ?? '';
    // Como la tabla ordenativos: de la hora original mas nueva a la mas vieja y, en cada una, por numero de codigo.
    const codigos = [...(porVisita.get(`${placa}|${dia}|${h}`) ?? [])].sort(
      (a, b) => (a.horaOriginal < b.horaOriginal ? 1 : a.horaOriginal > b.horaOriginal ? -1 : 0) || comoNumero(a.codigo) - comoNumero(b.codigo),
    );
    out.push({
      placa,
      dia,
      hora: h,
      lector,
      con_valor: VALORES.some((c) => l[c] != null) ? '1' : '0',
      actividad: l['tipo_actividad'] ?? '',
      ordenativos: codigos.map((c) => c.codigo).join(' · '),
      modo: (l['modo_lectura'] ?? '').trim(),
    });
  }
  return out;
}
