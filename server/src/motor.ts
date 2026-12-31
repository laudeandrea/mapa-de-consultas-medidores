import { Motor } from '@visualizador/shared/motor/motor';
import { abrirFuente } from './datos/fuente-sqlite.js';

/*
 * El motor del servidor: carga la vista principal de medidores.db (o el CSV)
 * en memoria y responde con ella cada pedido de la API. Recargar vuelve a
 * leer la base (despues de importar un reporte, sin reiniciar); mientras
 * tanto, los pedidos los sigue atendiendo el motor de antes. Una carga a la
 * vez: tocar Recargar dos veces (o en dos pestanas) espera la que ya esta en
 * curso, en vez de tener dos copias de la vista principal en memoria.
 */
export class ServicioMotor {
  private actual: Motor | null = null;
  /** La carga en curso, si hay una. */
  private cargando: Promise<Motor> | null = null;
  readonly archivo: string;
  private readonly tabla: string | undefined;
  /** Cuanto avanza la carga; en la consola, "12.345 filas...". */
  private readonly avisar: (texto: string) => void;

  constructor(archivo: string, tabla: string | undefined, avisar: (texto: string) => void = (texto) => process.stdout.write(texto)) {
    this.archivo = archivo;
    this.tabla = tabla;
    this.avisar = avisar;
  }

  /** El motor cargado (se usa despues de cargar()). */
  get motor(): Motor {
    if (!this.actual) throw new Error('Los datos todavía no se cargaron.');
    return this.actual;
  }

  /** Lee el archivo y arma el motor; el anterior sigue respondiendo hasta que este listo. Si ya se esta cargando, espera esa carga. */
  cargar(): Promise<Motor> {
    this.cargando ??= this.leer().finally(() => {
      this.cargando = null;
    });
    return this.cargando;
  }

  private async leer(): Promise<Motor> {
    const t0 = Date.now();
    this.avisar(`Cargando ${this.archivo}${this.tabla ? ` (${this.tabla})` : ''} ...\n`);
    const fuente = await abrirFuente(this.archivo, this.tabla, (filas) => this.avisar(`\r  ${filas.toLocaleString('es-AR')} filas...`));
    this.avisar('\r');
    const ds = fuente.principal;
    const mb = (process.memoryUsage().heapUsed / 1048576).toFixed(0);
    this.avisar(
      `Listo: ${ds.rowCount.toLocaleString('es-AR')} filas x ${ds.columns.length} columnas ` +
        `en ${((Date.now() - t0) / 1000).toFixed(1)}s (separador "${ds.delimiter}", ${mb} MB en memoria).\n`,
    );
    for (const w of ds.warnings) console.warn(`Aviso: ${w}`);
    this.actual = new Motor(fuente);
    return this.actual;
  }
}
