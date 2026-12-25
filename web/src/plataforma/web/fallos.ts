/*
 * Registro de errores de la pagina web (como src/client/web/fallos.ts): si
 * algo falla en el celular o la PC de un consultor (un error del programa o
 * un aviso rojo en pantalla), se anota en Firestore (`fallos`), como la
 * entrada del registro de accesos: quien, cuando, en que pestana, desde que
 * equipo y el mensaje, sin ningun dato de la pagina (se quitan los mails y
 * los numeros largos). Asi se sabe si algo se rompe en un telefono que no se
 * puede revisar: npm run usuario -- --fallos. Como mucho MAXIMO por vez que se
 * abre la pagina, y cada mensaje una vez.
 *
 * Sin imports: lo prueban las pruebas de web/ (web/test/fallos.test.ts).
 */

const MAXIMO = 10;
/** El largo que aceptan las reglas de Firestore (firestore.rules). */
export const LARGO_FALLO = 300;

/** El mensaje sin datos: sin mails ni numeros de 6 cifras o mas (medidores, cuentas), en un renglon y corto. */
export function limpiarMensaje(m: string): string {
  return m
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '(mail)')
    .replace(/\d{6,}/g, '(número)')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, LARGO_FALLO);
}

/** Un pedido cancelado a proposito (al cambiar de filtro) no es un error. */
const esCancelado = (e: unknown): boolean => (e as { name?: string } | null)?.name === 'AbortError';

/**
 * Escucha los errores de la pagina y los anota con `anotar` (mensaje ya
 * limpio y la pestana abierta, que da `pestana`). Devuelve la funcion para
 * avisar uno a mano (los avisos rojos de la pantalla).
 */
export function instalarRegistroDeFallos(anotar: (mensaje: string, pestana: string) => void, pestana: () => string): (mensaje: unknown) => void {
  const vistos = new Set<string>();
  const avisar = (crudo: unknown): void => {
    if (vistos.size >= MAXIMO || esCancelado(crudo)) return;
    const texto = crudo instanceof Error ? crudo.message : String(crudo ?? '');
    const mensaje = limpiarMensaje(texto) || 'Error sin mensaje';
    if (vistos.has(mensaje)) return;
    vistos.add(mensaje);
    try {
      anotar(mensaje, pestana().slice(0, 20));
    } catch {
      // Sin conexion o sin permiso: no se anota.
    }
  };
  window.addEventListener('error', (ev) => avisar(ev.error ?? ev.message));
  window.addEventListener('unhandledrejection', (ev) => avisar(ev.reason));
  return avisar;
}
