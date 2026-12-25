import { createReadStream } from 'node:fs';
import { StringDecoder } from 'node:string_decoder';

const QUOTE = 34; // "
const CR = 13;
const LF = 10;

export interface CsvOptions {
  /** Separador de campos. Por defecto se detecta entre ; , tab y |. */
  delimiter?: string;
  encoding?: BufferEncoding;
  /** Tamano del bloque de lectura. */
  highWaterMark?: number;
}

/**
 * Analizador de CSV incremental segun RFC 4180 (comillas dobles escapadas como
 * `""`, saltos de linea admitidos dentro de campos entrecomillados).
 *
 * Trabaja por bloques para no materializar el archivo entero como una unica
 * cadena, y copia los campos por tramos (`slice`) en vez de caracter a
 * caracter, que es lo que permite leer decenas de MB en pocos segundos.
 */
export class CsvParser {
  private readonly delim: number;
  private field = '';
  private row: string[] = [];
  private inQuotes = false;
  /** Dentro de comillas y acabamos de ver una `"`: falta decidir si cierra o escapa. */
  private quotePending = false;
  /** El campo actual comenzo con comillas (distingue `""` de un campo vacio). */
  private quoted = false;
  /** Venimos de un CR: si sigue un LF es el mismo fin de linea (CRLF). */
  private skipLF = false;
  private atStart = true;
  private readonly onRow: (row: string[]) => void;

  constructor(delimiter: string, onRow: (row: string[]) => void) {
    this.delim = delimiter.charCodeAt(0);
    this.onRow = onRow;
  }

  write(chunk: string): void {
    let i = 0;
    const n = chunk.length;

    if (this.atStart) {
      this.atStart = false;
      if (n > 0 && chunk.charCodeAt(0) === 0xfeff) i = 1; // BOM de UTF-8
    }

    let fieldStart = i;
    const flush = (end: number): void => {
      if (end > fieldStart) this.field += chunk.slice(fieldStart, end);
    };

    while (i < n) {
      const c = chunk.charCodeAt(i);

      if (this.skipLF) {
        this.skipLF = false;
        if (c === LF) {
          i++;
          fieldStart = i;
          continue;
        }
        fieldStart = i;
      }

      if (this.quotePending) {
        this.quotePending = false;
        if (c === QUOTE) {
          this.field += '"'; // `""` dentro de comillas -> comilla literal
          i++;
          fieldStart = i;
          continue;
        }
        this.inQuotes = false;
        fieldStart = i;
        // Cae al analisis normal con este mismo caracter.
      }

      if (this.inQuotes) {
        if (c === QUOTE) {
          flush(i);
          this.quotePending = true;
          i++;
          fieldStart = i;
        } else {
          i++;
        }
        continue;
      }

      if (c === this.delim) {
        flush(i);
        this.endField();
        i++;
        fieldStart = i;
      } else if (c === LF) {
        flush(i);
        this.endField();
        this.endRow();
        i++;
        fieldStart = i;
      } else if (c === CR) {
        flush(i);
        this.endField();
        this.endRow();
        this.skipLF = true;
        i++;
        fieldStart = i;
      } else if (c === QUOTE && i === fieldStart && this.field === '' && !this.quoted) {
        // Comilla de apertura: solo cuenta al inicio absoluto del campo.
        this.inQuotes = true;
        this.quoted = true;
        i++;
        fieldStart = i;
      } else {
        i++;
      }
    }

    flush(n);
  }

  end(): void {
    this.quotePending = false;
    this.inQuotes = false;
    if (this.field !== '' || this.quoted || this.row.length > 0) {
      this.endField();
      this.endRow();
    }
  }

  private endField(): void {
    this.row.push(this.field);
    this.field = '';
    this.quoted = false;
  }

  private endRow(): void {
    const row = this.row;
    this.row = [];
    if (row.length === 1 && row[0] === '') return; // linea vacia
    this.onRow(row);
  }
}

/** Detecta el separador mirando la primera linea del archivo. */
export function detectDelimiter(sample: string): string {
  const line = sample.split(/\r?\n/, 1)[0] ?? '';
  const candidates = [';', ',', '\t', '|'];
  let best = ';';
  let bestCount = -1;
  for (const d of candidates) {
    let count = 0;
    for (let i = 0; i < line.length; i++) if (line[i] === d) count++;
    if (count > bestCount) {
      bestCount = count;
      best = d;
    }
  }
  return best;
}

/**
 * Lee un CSV completo entregando cada fila al callback.
 * Devuelve la cantidad de filas leidas (incluido el encabezado).
 */
export async function readCsv(
  path: string,
  onRow: (row: string[]) => void,
  options: CsvOptions = {},
): Promise<{ rows: number; delimiter: string; bytes: number }> {
  const encoding = options.encoding ?? 'utf8';
  const stream = createReadStream(path, { highWaterMark: options.highWaterMark ?? 1 << 22 });
  const decoder = new StringDecoder(encoding);

  let parser: CsvParser | null = null;
  let delimiter = options.delimiter ?? '';
  let rows = 0;
  let bytes = 0;
  let pending = '';

  const emit = (row: string[]): void => {
    rows++;
    onRow(row);
  };

  /** Arranca el analizador con lo acumulado en `pending`. */
  const startParser = (): CsvParser => {
    const text = pending.charCodeAt(0) === 0xfeff ? pending.slice(1) : pending;
    if (!delimiter) delimiter = detectDelimiter(text);
    const p = new CsvParser(delimiter, emit);
    p.write(pending);
    pending = '';
    return p;
  };

  for await (const chunk of stream as AsyncIterable<Buffer>) {
    bytes += chunk.length;
    const text = decoder.write(chunk);
    if (parser === null) {
      pending += text;
      // Espera a tener una linea completa para poder detectar el separador.
      if (!delimiter && !/\r|\n/.test(pending) && pending.length < 1 << 20) continue;
      parser = startParser();
      continue;
    }
    parser.write(text);
  }

  const tail = decoder.end();
  if (parser === null) {
    pending += tail;
    parser = startParser();
  } else if (tail) {
    parser.write(tail);
  }
  parser.end();

  return { rows, delimiter, bytes };
}
