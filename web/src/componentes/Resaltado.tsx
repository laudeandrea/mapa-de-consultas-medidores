import { tramosResaltados } from '../lib/formato';
import './controles.css';

/** Un texto con lo buscado resaltado (la marca, con la clase c-resaltado de controles.css). */
export function Resaltado({ texto, buscado }: { texto: string; buscado: string[] }) {
  if (!buscado.length) return <>{texto}</>;
  return (
    <>
      {tramosResaltados(texto, buscado).map((t, i) =>
        t.marca ? (
          <mark key={i} className="c-resaltado">
            {t.t}
          </mark>
        ) : (
          <span key={i}>{t.t}</span>
        ),
      )}
    </>
  );
}

