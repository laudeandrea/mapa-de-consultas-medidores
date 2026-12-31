import { pedir } from '../api/api';
import { avisar } from '../estado/avisos';
import { mostrarDetalle } from '../estado/detalle';
import { tieneColumna } from '../estado/estado';

/*
 * Abrir la ficha de un medidor desde cualquier lado (una tabla de analisis,
 * los ultimos consultados, un link compartido). Por placa si se sabe: el
 * numero puede ser de dos medidores distintos.
 */
export async function abrirMedidor(medidor: string, placa?: string, volver?: () => void, volverEtiqueta?: string): Promise<void> {
  try {
    const porPlaca = !!placa && tieneColumna('placa');
    const res = await pedir('rows', {
      filters: [{ col: porPlaca ? 'placa' : 'medidor', kind: 'in', values: [porPlaca ? placa : medidor] }],
      search: '',
      sort: [],
      offset: 0,
      limit: 1,
    });
    const values = res.rows[0];
    if (values) mostrarDetalle({ tipo: 'medidor', rowId: res.rowIds[0]!, values, ...(volver ? { volver } : {}), ...(volverEtiqueta ? { volverEtiqueta } : {}) });
    else avisar(`El medidor ${placa || medidor} no está en la vista del portal.`, true);
  } catch (err) {
    avisar(`No se pudo abrir el medidor: ${(err as Error).message}`, true);
  }
}
