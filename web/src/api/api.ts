import { METODOS } from '@visualizador/shared/contrato';
import type { Pedido, QuerySpec, Respuesta, Ruta } from '@visualizador/shared/contrato';

/*
 * El unico cliente de la API de la pagina (nada mas hace pedidos de datos).
 * En la PC le pide al servidor (server/) por /api, con el metodo que dice el
 * contrato; en la pagina web (Firebase) no hay servidor: responde el motor en
 * el navegador (plataforma/web lo instala con usarMotor). Cada pedido se puede
 * cancelar con un AbortSignal (uno nuevo cancela al anterior).
 */

/** El motor del navegador (pagina web): responde las mismas rutas y arma el CSV. */
export interface MotorLocal {
  api: (ruta: string, cuerpo: Record<string, unknown>) => Promise<unknown>;
  descargar: (spec: QuerySpec, cols?: string[]) => void;
}

let motor: MotorLocal | null = null;

export function usarMotor(m: MotorLocal): void {
  motor = m;
}

/** En la PC hay servidor (se puede recargar la base y guardar cambios de ruta); en la pagina web, no. */
export const hayServidor = (): boolean => motor === null;

const abortado = (): DOMException => new DOMException('Se canceló el pedido.', 'AbortError');

/** Si un error es de un pedido cancelado (no se avisa). */
export const esCancelado = (err: unknown): boolean => err instanceof DOMException && err.name === 'AbortError';

async function mensajeDeError(res: Response): Promise<string> {
  const texto = await res.text().catch(() => '');
  try {
    return (JSON.parse(texto) as { error?: string }).error ?? texto;
  } catch {
    return texto || `Error ${res.status}`;
  }
}

/** Un pedido de la API, tipado por el contrato: la ruta, lo que se pide y lo que responde. */
export async function pedir<R extends Ruta>(ruta: R, pedido: Pedido<R>, signal?: AbortSignal): Promise<Respuesta<R>> {
  if (motor) {
    // Primero deja pasar lo que esta esperando: asi un pedido nuevo cancela al anterior.
    await new Promise((r) => setTimeout(r, 0));
    if (signal?.aborted) throw abortado();
    const out = await motor.api(ruta, (pedido ?? {}) as Record<string, unknown>);
    if (signal?.aborted) throw abortado();
    return out as Respuesta<R>;
  }
  let res: Response;
  if (METODOS[ruta] === 'GET') {
    const datos = Object.entries((pedido ?? {}) as Record<string, unknown>)
      .filter(([, v]) => v !== undefined && v !== null)
      .map(([k, v]): [string, string] => [k, typeof v === 'string' ? v : JSON.stringify(v)]);
    const q = new URLSearchParams(datos).toString();
    res = await fetch(`api/${ruta}${q ? `?${q}` : ''}`, signal ? { signal } : {});
  } else {
    res = await fetch(`api/${ruta}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(pedido ?? {}),
      ...(signal ? { signal } : {}),
    });
  }
  if (!res.ok) throw new Error(await mensajeDeError(res));
  return (await res.json()) as Respuesta<R>;
}

/**
 * Baja el CSV de la vista principal con la consulta de la pantalla. En la PC,
 * con un formulario oculto: la consulta viaja en el cuerpo, asi no hay limite
 * de largo aunque haya cientos de valores elegidos. En la pagina web lo arma
 * el motor.
 */
export function descargarCsv(spec: QuerySpec, cols?: string[]): void {
  if (motor) {
    motor.descargar(spec, cols);
    return;
  }
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = 'api/export';
  form.style.display = 'none';
  const campo = (name: string, value: string): void => {
    const input = document.createElement('input');
    input.type = 'hidden';
    input.name = name;
    input.value = value;
    form.appendChild(input);
  };
  campo('spec', JSON.stringify(spec));
  if (cols?.length) campo('cols', cols.join(','));
  document.body.appendChild(form);
  form.submit();
  form.remove();
}

/**
 * Vuelve a leer los datos: el servidor relee la base (despues de importar un
 * reporte); en la pagina web se recarga y trae lo ultimo publicado.
 */
export async function recargar(): Promise<void> {
  if (!motor) {
    // En JSON: el servidor no acepta recargar de otra forma (solo-json.ts).
    const res = await fetch('api/reload', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    if (!res.ok) throw new Error(await mensajeDeError(res));
  }
  location.reload();
}
