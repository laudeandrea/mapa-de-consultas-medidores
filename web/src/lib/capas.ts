/*
 * El boton "atras" (Android) cierra lo que esta abierto (la ficha, una hoja,
 * los filtros) en lugar de salir de la pagina, como en la version anterior
 * (src/client/movil.ts). Cada capa abierta agrega un paso al historial del
 * navegador: "atras" lo saca y cierra la capa de arriba. Si la capa se cierra
 * desde la pantalla (la cruz, Listo, tocar afuera), se saca su paso a mano y
 * se ignora el aviso que eso genera. La direccion de la pagina no cambia.
 *
 * Sacar el paso del historial se hace un instante despues: si en el mismo
 * toque se abre otra capa (de la ficha se vuelve a la lista de "Cerca tuyo"),
 * la nueva usa ese mismo paso. Y si se abre mientras el navegador todavia
 * vuelve, su paso espera a que llegue (agregado en el medio se pierde). Asi el
 * historial nunca queda con un paso de menos, que haria que "atras" saliera de
 * la pagina.
 */

const pila: Array<() => void> = [];
/** Avisos del historial que se generaron a mano (no son el boton "atras"). */
let ignorar = 0;
/** Pasos del historial que quedaron sin capa y hay que sacar. */
let sobrantes = 0;
/** Pasos de capas abiertas mientras el navegador volvia: se agregan cuando llega. */
let porAgregar = 0;
let programado = false;

function sacarSobrantes(): void {
  programado = false;
  const n = sobrantes;
  sobrantes = 0;
  if (n <= 0) return;
  ignorar++;
  history.go(-n);
}

export function abrirCapa(cerrar: () => void): void {
  pila.push(cerrar);
  // Si hay un paso sin capa (se cerro otra en este mismo toque), se usa ese.
  if (sobrantes > 0) {
    sobrantes--;
    return;
  }
  if (ignorar > 0) porAgregar++;
  else history.pushState({ capa: pila.length }, '');
}

/** La capa se cerro desde la pantalla: se saca su paso del historial. */
export function cerrarCapa(cerrar: () => void): void {
  const i = pila.lastIndexOf(cerrar);
  if (i < 0) return;
  pila.splice(i, 1);
  if (porAgregar > 0) {
    porAgregar--;
    return;
  }
  sobrantes++;
  if (!programado) {
    programado = true;
    setTimeout(sacarSobrantes, 0);
  }
}

window.addEventListener('popstate', () => {
  if (ignorar > 0) {
    ignorar--;
    if (!ignorar) for (; porAgregar > 0; porAgregar--) history.pushState({ capa: pila.length }, '');
    return;
  }
  pila.pop()?.();
});
