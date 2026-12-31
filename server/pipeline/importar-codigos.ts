#!/usr/bin/env node
// importar-codigos.ts
//
// Arma el catalogo de codigos de ordenativos en medidores.db (tabla
// `codigos_ordenativos`) juntando dos archivos y, si esta, un tercero:
//
//   la planilla   "anomalias ord.xlsx": la lista de codigos con su descripcion.
//   la minuta     "MINUTA Controles de calidad Ordenativos.docx": el manual de
//                 controles de calidad, con los criterios generales y, por
//                 codigo, su nombre, para que se usa, el procedimiento, la
//                 multa y notas, y sus fotos de ejemplo (el usuario,
//                 2026-10-06: "usa las fotos de ejemplo de la minuta", para la
//                 pestana Ordenativos). Las fotos se achican a JPEG (hasta
//                 1000 px de lado; con lo que trae Windows, System.Drawing:
//                 las 140 fotos de la minuta pasan de 59 MB a 6 MB) y van a la
//                 tabla `fotos_codigos`, reemplazando las de la minuta anterior.
//
//   epigrafes-fotos.json (en la raiz del proyecto, opcional): que muestra cada
//                 foto de la minuta (el usuario, 2026-10-07: "es super confuso",
//                 "que sea super descriptible cada caso"), escrito mirando cada
//                 foto con el texto de su codigo. Cada foto se reconoce por su
//                 huella (el sha1 de la imagen original del .docx, 12 letras),
//                 asi que sirve aunque otra minuta cambie el orden. Dice su
//                 codigo (si no es el que se estaba leyendo: el texto del 39
//                 esta pegado como imagen, sin titulo, y sus fotos quedaban en
//                 el 38), su grupo (el subtitulo de la minuta, si tiene) y el
//                 epigrafe, y si hace falta un "recorte" ([x, y, ancho, alto] en
//                 fracciones de la foto: las del 09 son capturas de PowerPoint y
//                 se deja solo la diapositiva; el usuario, 2026-10-10). Ejemplo:
//                 [{ "huella": "0123456789ab", "codigo": "24", "grupo": "Casos mal informados", "texto": "..." }]
//                 Con "omitir": true la imagen no se guarda como foto: es el
//                 texto del 39, pegado como imagen y transcripto en
//                 correcciones-codigos.json (el usuario, 2026-10-14).
//
//   fotos-auditorias.json (en la raiz del proyecto, opcional): fotos de casos
//                 reales de las auditorias internas que se suman a las de la
//                 minuta como ejemplo (el usuario, 2026-10-10: "usarlas y
//                 ponerlas como ejemplo de foto de las minutas de los
//                 ordenativos"). Las fotos vienen en la carpeta (o el .zip) de
//                 las auditorias, nombradas "Ruta R sec S cuenta C no inf 24
//                 persiana-A.jfif"; el archivo elige cuales se usan y dice, por
//                 huella (el sha1 del archivo, 12 letras), su codigo, su grupo
//                 y que muestran, en el orden en que van despues de las de la
//                 minuta. "foto" es solo para ubicarla a mano (sin la cuenta).
//                 Ejemplo:
//                 [{ "huella": "0123456789ab", "codigo": "24", "grupo": "Auditoría interna · Persiana baja no informada",
//                    "texto": "...", "foto": "Octubre/125510 sec 1440-A" }]
//
//   criterios-agregados.json (en la raiz del proyecto, opcional): criterios que
//                 no estan en esos dos archivos y se agregan a mano, cada uno
//                 con titulo, texto y de donde sale. Con "codigo" es de ese
//                 codigo; sin "codigo" es un criterio general, y "relacionados"
//                 dice con que codigos suele ir. Ejemplo:
//                 [{ "codigo": "99", "titulo": "...", "texto": "...", "fuente": "..." },
//                  { "relacionados": ["52"], "titulo": "...", "texto": "...", "fuente": "..." }]
//
//   correcciones-codigos.json (en la raiz del proyecto, opcional): la
//                 ortografia corregida de los nombres (planilla), los titulos y
//                 los textos (minuta) y los criterios generales (el usuario,
//                 2026-10-10: "arregla todos los errores de ortografia... sin
//                 cambiar mucho el texto original"), y los nombres que el
//                 usuario dicto ("Campaña" en 500-502, los rubros 507, 511 y
//                 512). Cada correccion dice de que original sale (el texto tal
//                 cual o su huella): si la minuta o la planilla cambian, no se
//                 aplica y se avisa; con "de" vacio, la minuta no lo tiene como
//                 texto (el titulo y el texto del 39, pegados como imagen, van
//                 transcriptos). Con "a" vacio en "criterios", los generales de
//                 la minuta no van, sea cual sea la minuta (el usuario,
//                 2026-12-25: son de como se hacen y se pagan los controles, y la
//                 pestana es para los lectores). "manual" es lo que se saca (o
//                 se cambia) del texto del manual en cada codigo, por lo mismo:
//                 "de" es el pedazo tal cual y "a" lo que queda en su lugar
//                 (vacio: nada), y "glosario", los terminos del glosario que no
//                 van; los dos se aplican cada vez que se carga el manual
//                 (--manual). Ejemplo:
//                 { "nombres": [{ "codigo": "500", "de": "Campania", "a": "Campaña" }],
//                   "titulos": [{ "codigo": "12", "de": "Numero de medidor no coincide", "a": "Número de medidor no coincide" }],
//                   "textos": [{ "codigo": "01", "de": "0123456789ab", "a": "..." }],
//                   "criterios": { "de": "0123456789ab", "a": "..." },
//                   "manual": [{ "codigo": "01", "de": "; el revisor saca una foto", "a": "" }],
//                   "glosario": ["Planilla de revision"] }
//
// Cada codigo queda una sola vez, con lo que traiga cada archivo: descripcion
// (planilla), titulo y texto (minuta), los criterios agregados (`agregado`)
// y de donde sale (`fuente`). Los criterios generales de la minuta van a la
// tabla meta (clave minuta_criterios), y los agregados generales tambien
// (clave criterios_agregados). Despues pone los nombres nuevos en las tablas
// que los copian (`ordenativos` y los analisis: refrescarNombres, segundos;
// con --rearmar, el rearmado entero, una hora). Se puede correr con
// uno solo de los dos archivos: lo que no se pasa queda como estaba. Sin
// archivos, carga solo los criterios agregados y las correcciones.
//
// Uso (desde la raiz del proyecto, donde esta medidores.db):
//
//   npm run codigos -- "C:\...\anomalias ord.xlsx" "C:\...\MINUTA Controles de calidad Ordenativos..docx"
//   npm run codigos        (solo criterios-agregados.json)
//
// Con --probar muestra lo que leyo de cada archivo, sin guardar nada. Con
// --fotos (y la minuta) guarda solo las fotos (con los epigrafes), sin tocar
// el texto ni rearmar los ordenativos y los analisis; es lo que hay que correr
// despues de cambiar epigrafes-fotos.json:
//
//   npm run codigos -- --fotos "C:\...\MINUTA Controles de calidad Ordenativos..docx"
//
// Con --auditorias y la carpeta (o el .zip) de las auditorias internas (y el
// .docx del relevamiento de rubros, que tambien tiene fotos elegidas) guarda
// solo las fotos que elige fotos-auditorias.json, en lugar de las de
// auditorias que habia; las de la minuta quedan como estaban (y cargar la
// minuta no toca las de auditorias):
//
//   npm run codigos -- --auditorias "C:\...\Downloads\OneDrive_1_9-10-2026.zip" "C:\...\Downloads\Relevamiento de rubros comerciales 10_2026.docx"
//
// Con --manual y el manual de procedimiento de lectura (.docx) guarda solo lo
// del manual: el texto de cada codigo (que la pagina muestra en lugar del de la
// minuta), el glosario y los dibujos explicativos (manual.ts); la minuta, la
// planilla y las fotos quedan como estaban:
//
//   npm run codigos -- --manual "C:\...\Manual de procedimiento de lectura v1.2.docx"
//
// Es documentacion interna de la empresa: queda solo en la base local.

import { DatabaseSync } from 'node:sqlite';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, extname, join, relative } from 'node:path';
import { armarAnalisis, refrescarNombres } from './analisis.ts';
import { armarOrdenativos } from './ordenativos.ts';
import { abrirZip, decodificar, filas, hojasDelLibro, slug, textosCompartidos } from './xlsx.ts';
import { cerrarBase } from './base.ts';
import { leerManual, retocar, type Retoque } from './manual.ts';
import { opcionesOSalir } from './opciones.ts';

const DB_PATH = 'medidores.db';
const AGREGADOS = 'criterios-agregados.json';
const EPIGRAFES = 'epigrafes-fotos.json';
const AUDITORIAS = 'fotos-auditorias.json';
const CORRECCIONES = 'correcciones-codigos.json';

/** "1" -> "01", "531" -> "531": dos cifras como minimo, como en la minuta y en los reportes. */
const codigo = (v: unknown) => String(Number.parseInt(String(v).trim(), 10)).padStart(2, '0');

// ---------- planilla ----------

/** Codigo -> descripcion, de la primera hoja (columnas CODIGO y DESCRIPCION). */
async function leerPlanilla(path: string): Promise<Map<string, string>> {
  const zip = abrirZip(path);
  const [, parte] = [...hojasDelLibro(zip)][0] ?? [];
  if (!parte) throw new Error(`${basename(path)} no tiene hojas.`);
  const out = new Map<string, string>();
  let iCod = -1;
  let iDesc = -1;
  for await (const fila of filas(zip, parte, textosCompartidos(zip))) {
    if (iCod < 0) {
      iCod = fila.findIndex((t) => slug(t ?? '').startsWith('codigo'));
      iDesc = fila.findIndex((t) => slug(t ?? '').startsWith('descripcion'));
      if (iCod < 0 || iDesc < 0) throw new Error(`${basename(path)}: no encuentro las columnas CODIGO y DESCRIPCION.`);
      continue;
    }
    const cod = (fila[iCod] ?? '').trim();
    const desc = (fila[iDesc] ?? '').trim();
    if (/^\d+$/.test(cod) && desc) out.set(codigo(cod), desc);
  }
  return out;
}

// ---------- minuta ----------

/**
 * Los parrafos del documento, en orden, con su texto y si son un item de
 * lista. Los de un cuadro de texto (los epigrafes de las fotos) salen antes
 * que el parrafo que los contiene. Lo que Word repite para versiones viejas
 * (mc:Fallback) se saltea.
 */
/** Un parrafo de la minuta: su texto y si es un item de lista. */
type Parrafo = { texto: string; lista: boolean };

/** Marca una foto en el texto de un parrafo: un renglon "\u0001rIdN" (leerMinuta la saca y la deja en su codigo). */
const FOTO = '\u0001';

function parrafos(xml: string): Parrafo[] {
  const out: Parrafo[] = [];
  const pila: Parrafo[] = [];
  let enTexto = false;
  let saltear = 0;
  let desde = 0;
  const re = /<(\/?)([A-Za-z0-9]+:[A-Za-z0-9]+)([^>]*?)(\/?)>/g;
  for (let m; (m = re.exec(xml)); ) {
    const [, cierre = '', tag = '', attrs = '', sola = ''] = m;
    if (enTexto && !saltear && pila.length) pila[pila.length - 1]!.texto += decodificar(xml.slice(desde, m.index));
    desde = re.lastIndex;
    if (tag === 'mc:Fallback') {
      if (!sola) saltear += cierre ? -1 : 1;
      continue;
    }
    if (saltear) continue;
    const p = pila[pila.length - 1];
    if (tag === 'w:p') {
      if (sola) continue;
      if (!cierre) pila.push({ texto: '', lista: false });
      else if (p) out.push(pila.pop()!);
    } else if (tag === 'w:t') {
      enTexto = !cierre && !sola;
    } else if (!p || cierre) {
      continue;
    } else if (tag === 'w:tab') {
      p.texto += ' ';
    } else if (tag === 'w:br' || tag === 'w:cr') {
      p.texto += '\n';
    } else if (tag === 'w:numPr' || (tag === 'w:pStyle' && /w:val="[^"]*(lista|List)/i.test(attrs))) {
      p.lista = true;
    } else if (tag === 'a:blip') {
      // Una foto, en su lugar del texto: queda en el codigo que se esta leyendo.
      const id = /r:embed="([^"]+)"/.exec(attrs)?.[1];
      if (id) p.texto += `\n${FOTO}${id}\n`;
    }
  }
  return out;
}

/** "  01.-  Cambio de medidor.  " -> "Cambio de medidor". */
const titulo = (s: string) => s.replace(/\s+/g, ' ').trim().replace(/[\s.:]+$/, '');

/**
 * Parte la minuta por codigo. Un titulo es "NN.- Nombre" (o "NN.Nombre"),
 * "Observacion NN" o "NNN “NOMBRE”", y los codigos van en orden: un numero que
 * no es mayor que el anterior (como el "1." de una lista dentro del texto) no
 * es un titulo. Lo de antes del primer codigo son los criterios generales.
 */
/** Lo que dice la minuta de un codigo: su nombre, sus parrafos y sus fotos (las rutas dentro del .docx, "word/media/image5.png"). */
type Seccion = { titulo: string; lineas: string[]; fotos: string[] };

function leerMinuta(path: string): { criterios: string[]; secciones: Map<string, Seccion>; zip: ReturnType<typeof abrirZip> } {
  const zip = abrirZip(path);
  const xml = zip.texto('word/document.xml');
  if (!xml) throw new Error(`${basename(path)} no parece un documento de Word (.docx).`);
  // A que archivo apunta cada foto (rId -> media/imageN.png).
  const destinos = new Map<string, string>();
  for (const m of (zip.texto('word/_rels/document.xml.rels') ?? '').matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /\bId="([^"]+)"/.exec(m[0])?.[1];
    const destino = /\bTarget="([^"]+)"/.exec(m[0])?.[1];
    if (id && destino && !/TargetMode="External"/.test(m[0])) destinos.set(id, `word/${destino.replace(/^\/?word\//, '')}`);
  }
  const criterios: string[] = [];
  const secciones = new Map<string, Seccion>();
  let actual: Seccion | null = null;
  let ultimo = 0;
  // Un salto de linea dentro de un parrafo cuenta como otro parrafo: algunos
  // titulos vienen despues de una foto, en el mismo parrafo.
  const lineas = parrafos(xml).flatMap((p) => p.texto.split('\n').map((texto) => ({ texto, lista: p.lista })));
  for (const p of lineas) {
    const linea = p.texto.replace(/[ \t\u00a0\u202f]+/g, ' ').trim();
    if (!linea) continue;
    // Una foto: la del codigo que se esta leyendo (antes del primero no hay: son los criterios generales).
    if (linea.startsWith(FOTO)) {
      const destino = destinos.get(linea.slice(1));
      if (actual && destino && !actual.fotos.includes(destino)) actual.fotos.push(destino);
      continue;
    }
    const m =
      /^(\d{1,3})\s*\.\s*-?\s*(\S.*)$/.exec(linea) ??
      /^(\d{3})\s+[“"](.+?)[”"]?$/.exec(linea) ??
      /utilizaci[oó]n de la observaci[oó]n\s+(\d{1,3})\s*$/i.exec(linea);
    const n = m ? Number(m[1]) : 0;
    if (m && n > ultimo) {
      ultimo = n;
      actual = { titulo: m[2] ? titulo(m[2]) : '', lineas: [], fotos: [] };
      secciones.set(codigo(n), actual);
      continue;
    }
    // "Observacion 100." justo despues de su titulo: no hace falta repetirlo.
    const obs = /^observaci[oó]n\s+(\d{1,3})\s*\.?$/i.exec(linea);
    if (obs && Number(obs[1]) === ultimo) continue;
    const texto = p.lista ? `• ${linea}` : linea;
    (actual ? actual.lineas : criterios).push(texto);
  }
  return { criterios, secciones, zip };
}

// ---------- fotos de la minuta ----------

/** Una foto lista para guardar. */
type Foto = { tipo: string; ancho: number; alto: number; datos: Buffer };

/** Lado mas largo y calidad de las fotos achicadas: se ven bien en el celular y la PC, y pesan unos 40 KB. */
const LADO_FOTO = 1000;
const CALIDAD_FOTO = 72;

/**
 * El script de PowerShell que achica cada foto a JPEG (System.Drawing, de Windows): de entrada/ a salida/, con medidas.txt.
 * recortes.txt (opcional) dice, por foto, que parte de la original se usa: "i x y ancho alto", en fracciones de la original.
 */
const ACHICAR = `param([string]$dir, [int]$lado, [int]$calidad)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() | Where-Object { $_.MimeType -eq 'image/jpeg' }
$par = New-Object System.Drawing.Imaging.EncoderParameters 1
$par.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter ([System.Drawing.Imaging.Encoder]::Quality), ([long]$calidad)
$cultura = [System.Globalization.CultureInfo]::InvariantCulture
$recortes = @{}
$archivoRecortes = Join-Path $dir 'recortes.txt'
if (Test-Path $archivoRecortes) {
  foreach ($l in Get-Content $archivoRecortes) {
    $p = $l.Trim().Split(' ')
    if ($p.Count -eq 5) { $recortes[$p[0]] = @([double]::Parse($p[1], $cultura), [double]::Parse($p[2], $cultura), [double]::Parse($p[3], $cultura), [double]::Parse($p[4], $cultura)) }
  }
}
$medidas = @()
foreach ($f in Get-ChildItem (Join-Path $dir 'entrada')) {
  try {
    $img = [System.Drawing.Image]::FromFile($f.FullName)
    $src = New-Object System.Drawing.Rectangle 0, 0, $img.Width, $img.Height
    $r = $recortes[$f.BaseName]
    if ($r) { $src = New-Object System.Drawing.Rectangle ([int]($r[0] * $img.Width)), ([int]($r[1] * $img.Height)), ([int]($r[2] * $img.Width)), ([int]($r[3] * $img.Height)) }
    $k = [Math]::Min(1.0, $lado / [Math]::Max($src.Width, $src.Height))
    $w = [int][Math]::Max(1, [Math]::Round($src.Width * $k)); $h = [int][Math]::Max(1, [Math]::Round($src.Height * $k))
    $bmp = New-Object System.Drawing.Bitmap $w, $h
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.Clear([System.Drawing.Color]::White)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.DrawImage($img, (New-Object System.Drawing.Rectangle 0, 0, $w, $h), $src, [System.Drawing.GraphicsUnit]::Pixel)
    $bmp.Save((Join-Path (Join-Path $dir 'salida') ($f.BaseName + '.jpg')), $codec, $par)
    $g.Dispose(); $bmp.Dispose(); $img.Dispose()
    $medidas += "$($f.BaseName) $w $h"
  } catch { }
}
Set-Content -Path (Join-Path $dir 'medidas.txt') -Value $medidas -Encoding ascii
`;

/** Ancho y alto de un PNG (de su encabezado) o 0 si no es un PNG. */
function medidasPng(b: Buffer): { ancho: number; alto: number } {
  const esPng = b.length > 24 && b.readUInt32BE(0) === 0x89504e47 && b.toString('latin1', 12, 16) === 'IHDR';
  return esPng ? { ancho: b.readUInt32BE(16), alto: b.readUInt32BE(20) } : { ancho: 0, alto: 0 };
}

const TIPOS_IMAGEN: Record<string, string> = { '.png': 'image/png', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.jfif': 'image/jpeg', '.gif': 'image/gif' };

/**
 * Las fotos achicadas a JPEG (en Windows, con PowerShell), recortadas si
 * traen `recorte` ([x, y, ancho, alto] en fracciones de la original). Si no se
 * puede (otro sistema, o una foto que System.Drawing no lee), queda la
 * original entera, si es una imagen que el navegador muestra; si no, se saltea.
 */
function achicar(originales: { ruta: string; datos: Buffer; recorte?: Recorte | null }[], lado = LADO_FOTO): (Foto | null)[] {
  const salida = new Map<number, Foto>();
  if (process.platform === 'win32' && originales.length) {
    const dir = mkdtempSync(join(tmpdir(), 'minuta-fotos-'));
    try {
      mkdirSync(join(dir, 'entrada'));
      mkdirSync(join(dir, 'salida'));
      originales.forEach((o, i) => writeFileSync(join(dir, 'entrada', `${i}${extname(o.ruta)}`), o.datos));
      const recortes = originales.flatMap((o, i) => (o.recorte ? [`${i} ${o.recorte.join(' ')}`] : []));
      if (recortes.length) writeFileSync(join(dir, 'recortes.txt'), recortes.join('\n'));
      writeFileSync(join(dir, 'achicar.ps1'), ACHICAR);
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', join(dir, 'achicar.ps1'), dir, String(lado), String(CALIDAD_FOTO)], { stdio: 'pipe' });
      for (const l of readFileSync(join(dir, 'medidas.txt'), 'utf8').split(/\r?\n/)) {
        const [i, ancho, alto] = l.trim().split(' ').map(Number);
        if (i === undefined || !Number.isInteger(i) || !ancho || !alto) continue;
        salida.set(i, { tipo: 'image/jpeg', ancho, alto, datos: readFileSync(join(dir, 'salida', `${i}.jpg`)) });
      }
    } catch (err) {
      console.log(`  No se pudieron achicar las fotos (${(err as Error).message.split('\n')[0]}): quedan como vienen en la minuta.`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  return originales.map((o, i) => {
    const hecha = salida.get(i);
    if (hecha) return hecha;
    const tipo = TIPOS_IMAGEN[extname(o.ruta).toLowerCase()];
    return tipo ? { tipo, ...medidasPng(o.datos), datos: o.datos } : null;
  });
}

/** La huella de una foto de la minuta: el sha1 de la imagen original (como esta en el .docx), 12 letras. */
const huella = (datos: Buffer) => createHash('sha1').update(datos).digest('hex').slice(0, 12);

/** La parte de la foto original que se usa: [x, y, ancho, alto], en fracciones de la original (0 a 1). */
type Recorte = [number, number, number, number];

/** Lee un "recorte" de un json: null si no hay; error si no son cuatro fracciones que entran en la foto. */
function leerRecorte(v: unknown, donde: string): Recorte | null {
  if (v === undefined || v === null) return null;
  const ok = Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === 'number' && n >= 0 && n <= 1) && v[0] + v[2] <= 1 && v[1] + v[3] <= 1 && v[2] > 0 && v[3] > 0;
  if (!ok) throw new Error(`${donde}: "recorte" tiene que ser [x, y, ancho, alto] en fracciones de la foto (0 a 1).`);
  return v as Recorte;
}

/**
 * Lo que dice epigrafes-fotos.json de una foto: de que codigo es, bajo que subtitulo, que muestra y, si hace falta, que
 * parte se usa. Con `omitir`, la foto no se guarda: es texto de la minuta pegado como imagen, que ya esta escrito en
 * correcciones-codigos.json (el titulo y el texto del 39; el usuario, 2026-10-14).
 */
type Epigrafe = { codigo: string; grupo: string; texto: string; recorte: Recorte | null; omitir: boolean };

/** Los epigrafes de epigrafes-fotos.json, por huella (null si el archivo no esta). */
function leerEpigrafes(): Map<string, Epigrafe> | null {
  if (!existsSync(EPIGRAFES)) return null;
  let lista;
  try {
    lista = JSON.parse(readFileSync(EPIGRAFES, 'utf8'));
  } catch (err) {
    throw new Error(`${EPIGRAFES} no es un JSON valido: ${(err as Error).message}`);
  }
  if (!Array.isArray(lista)) throw new Error(`${EPIGRAFES} tiene que ser una lista.`);
  const out = new Map<string, Epigrafe>();
  for (const e of lista) {
    const h = String(e?.huella ?? '');
    if (!/^[0-9a-f]{12}$/.test(h)) throw new Error(`${EPIGRAFES}: "huella" tiene que ser de 12 letras (0-9, a-f): ${h || '(vacia)'}.`);
    if (!/^\d+$/.test(String(e.codigo ?? '').trim())) throw new Error(`${EPIGRAFES}: "codigo" tiene que ser un numero (huella ${h}).`);
    if (!String(e.texto ?? '').trim()) throw new Error(`${EPIGRAFES}: falta "texto" (huella ${h}).`);
    if (out.has(h)) throw new Error(`${EPIGRAFES}: la huella ${h} esta dos veces.`);
    if (e.omitir !== undefined && typeof e.omitir !== 'boolean') throw new Error(`${EPIGRAFES}: "omitir" tiene que ser true o false (huella ${h}).`);
    out.set(h, {
      codigo: codigo(e.codigo),
      grupo: String(e.grupo ?? '').trim(),
      texto: String(e.texto).trim(),
      recorte: leerRecorte(e.recorte, `${EPIGRAFES} (huella ${h})`),
      omitir: e.omitir === true,
    });
  }
  return out;
}

/** Lo que dejo guardarFotos: cuantas fotos, de cuantos codigos, cuanto pesan y como les fue con los epigrafes. */
type FotosGuardadas = {
  fotos: number;
  codigos: number;
  bytes: number;
  originales: number;
  /** null: no hay epigrafes-fotos.json. */
  epigrafes: { con: number; sin: string[]; movidas: string[]; sobran: number; omitidas: string[] } | null;
};

/**
 * Las fotos de las auditorias van despues de las de la minuta: su orden
 * empieza aca (1001, 1002...), asi cargar una no renumera ni pisa la otra.
 */
const ORDEN_AUDITORIAS = 1000;

/**
 * Lado mas largo de las fotos de las auditorias: son verticales, del celular,
 * y el visor las muestra de menos de 800 px de alto; asi pesan un tercio menos
 * que a 1000 px.
 */
const LADO_AUDITORIA = 800;

/**
 * Crea `fotos_codigos` si no esta, con las columnas que le falten a una base
 * de antes. `origen` dice de donde salio cada foto: 'minuta' (o vacio, en una
 * base de antes del 2026-10-10) o 'auditoria'.
 */
function tablaFotos(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS fotos_codigos (
    codigo   TEXT,
    orden    INTEGER,  -- el orden en la minuta (desde 1); las de auditorias, desde ORDEN_AUDITORIAS + 1
    tipo     TEXT,     -- image/jpeg (o el de la original, si no se pudo achicar)
    ancho    INTEGER,
    alto     INTEGER,
    datos    BLOB,
    huella   TEXT,     -- sha1 de la imagen original del .docx o del archivo de la auditoria (12 letras)
    grupo    TEXT,     -- el subtitulo de la minuta (epigrafes-fotos.json) o el de fotos-auditorias.json
    epigrafe TEXT,     -- que muestra (epigrafes-fotos.json o fotos-auditorias.json)
    origen   TEXT,     -- 'minuta', 'auditoria' o 'manual' (los dibujos explicativos del manual de procedimiento)
    PRIMARY KEY (codigo, orden)
  )`);
  // Una base de antes del 2026-10-07 tiene la tabla sin huella, grupo ni epigrafe; una de antes del 2026-10-10, sin origen.
  const columnas = new Set((db.prepare('PRAGMA table_info(fotos_codigos)').all() as { name: string }[]).map((c) => c.name));
  for (const col of ['huella', 'grupo', 'epigrafe', 'origen']) if (!columnas.has(col)) db.exec(`ALTER TABLE fotos_codigos ADD COLUMN ${col} TEXT`);
}

/**
 * Guarda las fotos de cada codigo de la minuta en `fotos_codigos`, en lugar de
 * las de la minuta que habia (las de las auditorias quedan), en el orden de la
 * minuta, cada una con su huella y, si epigrafes-fotos.json la tiene, en su
 * codigo, con su grupo y su epigrafe.
 */
function guardarFotos(db: DatabaseSync, minuta: ReturnType<typeof leerMinuta>): FotosGuardadas {
  const epigrafes = leerEpigrafes();
  const lista: { codigo: string; ruta: string; datos: Buffer; huella: string; epigrafe: Epigrafe | null; recorte: Recorte | null }[] = [];
  const omitidas: string[] = [];
  const vistas = new Set<string>();
  for (const [c, s] of minuta.secciones) {
    for (const ruta of s.fotos) {
      const datos = minuta.zip.datos(ruta);
      if (!datos) continue;
      const h = huella(datos);
      const epigrafe = epigrafes?.get(h) ?? null;
      vistas.add(h);
      if (epigrafe?.omitir) {
        omitidas.push(`${epigrafe.codigo} (${h})`);
        continue;
      }
      lista.push({ codigo: c, ruta, datos, huella: h, epigrafe, recorte: epigrafe?.recorte ?? null });
    }
  }
  const fotos = achicar(lista);
  tablaFotos(db);
  const guardar = db.prepare(
    "INSERT INTO fotos_codigos (codigo, orden, tipo, ancho, alto, datos, huella, grupo, epigrafe, origen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'minuta')",
  );
  const orden = new Map<string, number>();
  const sin: string[] = [];
  const movidas: string[] = [];
  let bytes = 0;
  db.exec('BEGIN');
  try {
    db.exec("DELETE FROM fotos_codigos WHERE origen IS NULL OR origen NOT IN ('auditoria', 'manual')");
    fotos.forEach((f, i) => {
      const l = lista[i]!;
      if (!f) return;
      const c = l.epigrafe?.codigo ?? l.codigo;
      const n = (orden.get(c) ?? 0) + 1;
      orden.set(c, n);
      if (c !== l.codigo) movidas.push(`${l.codigo} -> ${c}`);
      if (epigrafes && !l.epigrafe) sin.push(`${c}-${n} (${l.huella})`);
      guardar.run(c, n, f.tipo, f.ancho, f.alto, f.datos, l.huella, l.epigrafe?.grupo || null, l.epigrafe?.texto ?? null);
      bytes += f.datos.length;
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return {
    fotos: [...orden.values()].reduce((a, b) => a + b, 0),
    codigos: orden.size,
    bytes,
    originales: lista.reduce((t, l) => t + l.datos.length, 0),
    epigrafes: epigrafes && { con: lista.filter((l) => l.epigrafe).length, sin, movidas, sobran: [...epigrafes.keys()].filter((h) => !vistas.has(h)).length, omitidas },
  };
}

/** "6,1 MB". */
const mb = (n: number) => `${(n / 1024 ** 2).toFixed(1).replace('.', ',')} MB`;

/** Lo que se muestra de las fotos guardadas: cuantas, cuanto pesan y los epigrafes. */
function contarFotos(f: FotosGuardadas, sangria: string): void {
  console.log(`${sangria}fotos de la minuta: ${f.fotos} de ${f.codigos} codigos, ${mb(f.bytes)} (en la minuta, ${mb(f.originales)})`);
  const e = f.epigrafes;
  if (!e) {
    console.log(`${sangria}  sin ${EPIGRAFES}: las fotos quedan sin epigrafe`);
    return;
  }
  console.log(`${sangria}  epigrafes: ${e.con} de ${f.fotos} fotos`);
  if (e.movidas.length) {
    const veces = new Map<string, number>();
    for (const m of e.movidas) veces.set(m, (veces.get(m) ?? 0) + 1);
    console.log(`${sangria}  pasan a otro codigo (lo dice ${EPIGRAFES}): ${[...veces].map(([m, n]) => `${m} (${n})`).join(', ')}`);
  }
  if (e.sin.length) console.log(`${sangria}  sin epigrafe (agregalas a ${EPIGRAFES}): ${e.sin.join(', ')}`);
  if (e.omitidas.length) console.log(`${sangria}  omitidas (texto pegado como imagen, escrito en ${CORRECCIONES}): ${e.omitidas.join(', ')}`);
  if (e.sobran) console.log(`${sangria}  ${e.sobran} epigrafe(s) de ${EPIGRAFES} no son de ninguna foto de esta minuta`);
}

// ---------- fotos de las auditorias internas ----------

/** Una foto elegida en fotos-auditorias.json: de que codigo es, bajo que grupo, que muestra y cual es (para ubicarla a mano). */
type FotoAuditoria = { huella: string; codigo: string; grupo: string; texto: string; foto: string };

/** Las fotos de fotos-auditorias.json, en su orden. */
function leerFotosAuditorias(): FotoAuditoria[] {
  if (!existsSync(AUDITORIAS)) throw new Error(`Falta ${AUDITORIAS} (en la raiz del proyecto): dice que fotos de las auditorias se usan.`);
  let lista;
  try {
    lista = JSON.parse(readFileSync(AUDITORIAS, 'utf8'));
  } catch (err) {
    throw new Error(`${AUDITORIAS} no es un JSON valido: ${(err as Error).message}`);
  }
  if (!Array.isArray(lista)) throw new Error(`${AUDITORIAS} tiene que ser una lista.`);
  const vistas = new Set<string>();
  return lista.map((e) => {
    const h = String(e?.huella ?? '');
    if (!/^[0-9a-f]{12}$/.test(h)) throw new Error(`${AUDITORIAS}: "huella" tiene que ser de 12 letras (0-9, a-f): ${h || '(vacia)'}.`);
    if (!/^\d+$/.test(String(e.codigo ?? '').trim())) throw new Error(`${AUDITORIAS}: "codigo" tiene que ser un numero (huella ${h}).`);
    if (!String(e.texto ?? '').trim()) throw new Error(`${AUDITORIAS}: falta "texto" (huella ${h}).`);
    const c = codigo(e.codigo);
    if (vistas.has(`${h} ${c}`)) throw new Error(`${AUDITORIAS}: la huella ${h} esta dos veces en el codigo ${c}.`);
    vistas.add(`${h} ${c}`);
    return { huella: h, codigo: c, grupo: String(e.grupo ?? '').trim(), texto: String(e.texto).trim(), foto: String(e.foto ?? '').trim() };
  });
}

/** Las extensiones de las fotos de las auditorias (las de WhatsApp vienen como .jfif). */
const ES_FOTO = /\.(jfif|jpe?g|png)$/i;

/**
 * Las fotos de las carpetas de las auditorias (con sus subcarpetas), de su .zip
 * o de un .docx (un Word tambien es un zip: sus imagenes estan en word/media;
 * asi entran las del relevamiento de rubros), por huella.
 */
function fotosDeAuditorias(origenes: string[]): Map<string, { ruta: string; datos: Buffer }> {
  const out = new Map<string, { ruta: string; datos: Buffer }>();
  for (const origen of origenes) sumarFotos(origen, out);
  return out;
}

function sumarFotos(origen: string, out: Map<string, { ruta: string; datos: Buffer }>): void {
  const sumar = (ruta: string, datos: Buffer) => {
    const h = huella(datos);
    if (!out.has(h)) out.set(h, { ruta, datos });
  };
  if (statSync(origen).isDirectory()) {
    const recorrer = (dir: string): void => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const ruta = join(dir, e.name);
        if (e.isDirectory()) recorrer(ruta);
        else if (ES_FOTO.test(e.name)) sumar(relative(origen, ruta), readFileSync(ruta));
      }
    };
    recorrer(origen);
  } else {
    const zip = abrirZip(origen);
    for (const nombre of zip.nombres()) {
      const datos = ES_FOTO.test(nombre) ? zip.datos(nombre) : null;
      if (datos) sumar(nombre, datos);
    }
  }
}

/** Lo que dejo guardarFotosAuditorias: cuantas fotos, de cuantos codigos, cuanto pesan y cuales no se encontraron. */
type AuditoriasGuardadas = { fotos: number; codigos: number; bytes: number; enCarpeta: number; faltan: string[] };

/**
 * Guarda en `fotos_codigos` las fotos de las auditorias que elige
 * fotos-auditorias.json, en lugar de las de auditorias que habia, en su orden
 * y despues de las de la minuta (orden desde ORDEN_AUDITORIAS + 1), con su
 * grupo y su epigrafe. Las de la minuta no se tocan.
 */
function guardarFotosAuditorias(db: DatabaseSync, origenes: string[]): AuditoriasGuardadas {
  const elegidas = leerFotosAuditorias();
  const enCarpeta = fotosDeAuditorias(origenes);
  const faltan = elegidas.filter((e) => !enCarpeta.has(e.huella)).map((e) => `${e.codigo} ${e.foto || e.huella}`);
  const lista = elegidas.filter((e) => enCarpeta.has(e.huella)).map((e) => ({ ...e, ...enCarpeta.get(e.huella)! }));
  const fotos = achicar(lista, LADO_AUDITORIA);
  tablaFotos(db);
  const guardar = db.prepare(
    "INSERT INTO fotos_codigos (codigo, orden, tipo, ancho, alto, datos, huella, grupo, epigrafe, origen) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'auditoria')",
  );
  const orden = new Map<string, number>();
  let bytes = 0;
  db.exec('BEGIN');
  try {
    db.exec("DELETE FROM fotos_codigos WHERE origen = 'auditoria'");
    fotos.forEach((f, i) => {
      const l = lista[i]!;
      if (!f) return;
      const n = (orden.get(l.codigo) ?? 0) + 1;
      orden.set(l.codigo, n);
      guardar.run(l.codigo, ORDEN_AUDITORIAS + n, f.tipo, f.ancho, f.alto, f.datos, l.huella, l.grupo || null, l.texto);
      bytes += f.datos.length;
    });
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  return { fotos: [...orden.values()].reduce((a, b) => a + b, 0), codigos: orden.size, bytes, enCarpeta: enCarpeta.size, faltan };
}

// ---------- criterios agregados ----------

/**
 * Los criterios agregados a mano de criterios-agregados.json: `porCodigo`
 * (codigo -> [{ titulo, texto, fuente }]) y `generales` (los que no tienen
 * codigo, con los codigos `relacionados`).
 */
/** Un criterio agregado a mano (criterios-agregados.json). */
type Criterio = { titulo: string; texto: string; fuente: string };

function leerAgregados(): { porCodigo: Map<string, Criterio[]>; generales: (Criterio & { relacionados: string[] })[] } | null {
  if (!existsSync(AGREGADOS)) return null;
  let lista;
  try {
    lista = JSON.parse(readFileSync(AGREGADOS, 'utf8'));
  } catch (err) {
    throw new Error(`${AGREGADOS} no es un JSON valido: ${(err as Error).message}`);
  }
  if (!Array.isArray(lista)) throw new Error(`${AGREGADOS} tiene que ser una lista.`);
  const esCodigo = (v: unknown) => /^\d+$/.test(String(v ?? '').trim());
  const porCodigo = new Map<string, Criterio[]>();
  const generales: (Criterio & { relacionados: string[] })[] = [];
  for (const a of lista) {
    if (!a?.texto) throw new Error(`${AGREGADOS}: cada criterio necesita "texto".`);
    const criterio = { titulo: a.titulo ?? '', texto: String(a.texto), fuente: a.fuente ?? '' };
    if (a.codigo !== undefined && a.codigo !== null && a.codigo !== '') {
      if (!esCodigo(a.codigo)) throw new Error(`${AGREGADOS}: "codigo" tiene que ser un numero (${a.codigo}).`);
      const c = codigo(a.codigo);
      porCodigo.set(c, [...(porCodigo.get(c) ?? []), criterio]);
      continue;
    }
    const relacionados = a.relacionados ?? [];
    if (!Array.isArray(relacionados) || !relacionados.every(esCodigo)) {
      throw new Error(`${AGREGADOS}: "relacionados" tiene que ser una lista de codigos.`);
    }
    generales.push({ ...criterio, relacionados: relacionados.map(codigo) });
  }
  return { porCodigo, generales };
}

// ---------- correcciones de ortografia ----------

/**
 * Lo que dice correcciones-codigos.json: el texto corregido de cada campo y de
 * cual sale. Un nombre (de la planilla) o un titulo (de la minuta) dice el
 * original tal cual (`de`; vacio en un codigo que la planilla no tiene); un
 * texto de la minuta y los criterios generales, su huella (`de`: sha1 de 12
 * letras del texto original) y, si la correccion se cambio despues, las
 * huellas de las versiones corregidas anteriores (`previos`): una base que ya
 * tiene una de esas toma la nueva sin volver a importar la minuta (que rearma
 * todo y tarda una hora). Un titulo o un texto con `de` vacio es uno que la
 * minuta no tiene como texto: el del 39 esta pegado como imagen (el usuario,
 * 2026-10-14: "como es una foto no lo pudiste leer"); va lo transcripto, si
 * el campo sigue vacio. Con `a` vacio, los criterios generales de la minuta no
 * van, diga lo que diga la minuta (el usuario, 2026-12-25).
 */
type Correcciones = {
  nombres: { codigo: string; de: string; a: string }[];
  titulos: { codigo: string; de: string; a: string }[];
  textos: { codigo: string; de: string; a: string; previos: string[] }[];
  criterios: { de: string; a: string; previos: string[] } | null;
  /** Lo que se saca o se cambia del texto del manual (retocar, en manual.ts). */
  manual: Retoque[];
  /** Los terminos del glosario del manual que no van: tampoco son para los lectores. */
  glosario: string[];
  /**
   * Los codigos que ya no se usan, con el motivo (el usuario, 2026-10-14: las campañas de la distribuidora terminadas, 500-506 y
   * 508-510, "son únicas, así que una vez que se terminan no sirven más", y el 900 y el 999). No se borran: sus
   * ordenativos viejos conservan el nombre; la pagina no los lista y donde aparecen dice "(ya no vigente)".
   */
  noVigentes: { codigo: string; motivo: string }[];
};

/** La huella de un texto: el sha1 de 12 letras (como las fotos). */
const huellaTexto = (t: string) => huella(Buffer.from(t, 'utf8'));

/** Las huellas de las versiones corregidas anteriores de un texto ("previos"): lista de huellas de 12 letras. */
function leerPrevios(v: unknown, donde: string): string[] {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || !v.every((h) => typeof h === 'string' && /^[0-9a-f]{12}$/.test(h))) throw new Error(`${CORRECCIONES}: "previos" tiene que ser una lista de huellas (${donde}).`);
  return v as string[];
}

/** Las correcciones de correcciones-codigos.json (null si el archivo no esta). */
function leerCorrecciones(): Correcciones | null {
  if (!existsSync(CORRECCIONES)) return null;
  let j;
  try {
    j = JSON.parse(readFileSync(CORRECCIONES, 'utf8'));
  } catch (err) {
    throw new Error(`${CORRECCIONES} no es un JSON valido: ${(err as Error).message}`);
  }
  const lista = (clave: string, deEsHuella: boolean, aVacio = false) => {
    const v = j?.[clave] ?? [];
    if (!Array.isArray(v)) throw new Error(`${CORRECCIONES}: "${clave}" tiene que ser una lista.`);
    return v.map((e: { codigo?: unknown; de?: unknown; a?: unknown; previos?: unknown }) => {
      if (!/^\d+$/.test(String(e?.codigo ?? '').trim())) throw new Error(`${CORRECCIONES}: en "${clave}", "codigo" tiene que ser un numero (${e?.codigo}).`);
      if (typeof e.a !== 'string' || (!aVacio && !e.a.trim())) throw new Error(`${CORRECCIONES}: en "${clave}", falta "a" (codigo ${e.codigo}).`);
      if (aVacio && !e.de) throw new Error(`${CORRECCIONES}: en "${clave}", falta "de" (codigo ${e.codigo}).`);
      if (deEsHuella && !/^([0-9a-f]{12})?$/.test(String(e.de ?? ''))) throw new Error(`${CORRECCIONES}: en "${clave}", "de" tiene que ser la huella del original, o vacio si la minuta no lo tiene como texto (codigo ${e.codigo}).`);
      return { codigo: codigo(e.codigo), de: String(e.de ?? ''), a: e.a, previos: leerPrevios(e.previos, `codigo ${e.codigo}`) };
    });
  };
  const c = j?.criterios;
  if (c && (!/^[0-9a-f]{12}$/.test(String(c.de ?? '')) || typeof c.a !== 'string')) throw new Error(`${CORRECCIONES}: "criterios" tiene que tener "de" (huella) y "a".`);
  const glosario = j?.glosario ?? [];
  if (!Array.isArray(glosario) || !glosario.every((x) => typeof x === 'string' && x)) throw new Error(`${CORRECCIONES}: "glosario" tiene que ser una lista de terminos.`);
  const nv = j?.noVigentes ?? [];
  if (!Array.isArray(nv)) throw new Error(`${CORRECCIONES}: "noVigentes" tiene que ser una lista.`);
  const noVigentes = nv.map((e: { codigo?: unknown; motivo?: unknown }) => {
    if (!/^\d+$/.test(String(e?.codigo ?? '').trim())) throw new Error(`${CORRECCIONES}: en "noVigentes", "codigo" tiene que ser un numero (${e?.codigo}).`);
    if (typeof e.motivo !== 'string' || !e.motivo.trim()) throw new Error(`${CORRECCIONES}: en "noVigentes", falta "motivo" (codigo ${e.codigo}).`);
    return { codigo: codigo(e.codigo), motivo: e.motivo.trim() };
  });
  return {
    nombres: lista('nombres', false),
    titulos: lista('titulos', false),
    textos: lista('textos', true),
    criterios: c ? { de: c.de, a: c.a, previos: leerPrevios(c.previos, 'criterios') } : null,
    manual: lista('manual', false, true),
    glosario,
    noVigentes,
  };
}

/** Lo que hizo marcarNoVigentes: los codigos marcados y los de la lista que el catalogo no tiene. */
type NoVigentesMarcados = { marcados: string[]; faltan: string[] };

/** Marca en `codigos_ordenativos` los que ya no se usan (y desmarca los que salieron de la lista). */
function marcarNoVigentes(db: DatabaseSync, lista: Correcciones['noVigentes']): NoVigentesMarcados {
  db.exec('UPDATE codigos_ordenativos SET no_vigente = NULL WHERE no_vigente IS NOT NULL');
  const marcar = db.prepare('UPDATE codigos_ordenativos SET no_vigente = ? WHERE codigo = ?');
  const out: NoVigentesMarcados = { marcados: [], faltan: [] };
  for (const n of lista) (Number(marcar.run(n.motivo, n.codigo).changes) ? out.marcados : out.faltan).push(n.codigo);
  return out;
}

/** Lo que hizo aplicarCorrecciones: cuantos campos corrigio y cuales no pudo (el original cambio). */
type Corregidos = { nombres: number; titulos: number; textos: number; criterios: boolean; cambiaron: string[] };

/**
 * Pone en `codigos_ordenativos` (y en los criterios generales de `meta`) el
 * texto corregido de cada campo cuyo valor es el original del archivo (o, en
 * un texto, una version corregida anterior); uno que ya esta corregido queda
 * igual. Si el original cambio (otra minuta u otra
 * planilla), no lo toca y lo avisa: hay que revisar esa correccion. Un nombre
 * con `de` vacio es un codigo que la planilla no tiene (los rubros del
 * relevamiento de octubre de 2026): se agrega si no esta.
 */
function aplicarCorrecciones(db: DatabaseSync, cs: Correcciones): Corregidos {
  const out: Corregidos = { nombres: 0, titulos: 0, textos: 0, criterios: false, cambiaron: [] };
  const fila = db.prepare('SELECT descripcion, titulo, texto FROM codigos_ordenativos WHERE codigo = ?');
  const ahora = new Date().toISOString();
  for (const n of cs.nombres) {
    const r = fila.get(n.codigo) as { descripcion: string | null } | undefined;
    const actual = r?.descripcion ?? '';
    if (actual === n.a) continue;
    if (actual !== n.de) {
      out.cambiaron.push(`nombre del ${n.codigo} ("${actual}")`);
      continue;
    }
    if (r) db.prepare('UPDATE codigos_ordenativos SET descripcion = ?, actualizado = ? WHERE codigo = ?').run(n.a, ahora, n.codigo);
    else db.prepare('INSERT INTO codigos_ordenativos (codigo, descripcion, actualizado) VALUES (?, ?, ?)').run(n.codigo, n.a, ahora);
    out.nombres++;
  }
  for (const t of cs.titulos) {
    const actual = (fila.get(t.codigo) as { titulo: string | null } | undefined)?.titulo ?? '';
    if (actual === t.a) continue;
    if (actual !== t.de) {
      out.cambiaron.push(`titulo del ${t.codigo}`);
      continue;
    }
    db.prepare('UPDATE codigos_ordenativos SET titulo = ?, actualizado = ? WHERE codigo = ?').run(t.a, ahora, t.codigo);
    out.titulos++;
  }
  for (const t of cs.textos) {
    const actual = (fila.get(t.codigo) as { texto: string | null } | undefined)?.texto ?? '';
    if (actual === t.a) continue;
    const h = huellaTexto(actual);
    // Con `de` vacio, el original es "no hay texto" (estaba como imagen).
    if ((t.de ? h !== t.de : actual !== '') && !t.previos.includes(h)) {
      out.cambiaron.push(`texto del ${t.codigo}`);
      continue;
    }
    db.prepare('UPDATE codigos_ordenativos SET texto = ?, actualizado = ? WHERE codigo = ?').run(t.a, ahora, t.codigo);
    out.textos++;
  }
  if (cs.criterios) {
    const actual = (db.prepare("SELECT value FROM meta WHERE key = 'minuta_criterios'").get() as { value: string } | undefined)?.value ?? '';
    if (actual === cs.criterios.a) {
      // ya estan corregidos
    } else if (cs.criterios.a && huellaTexto(actual) !== cs.criterios.de && !cs.criterios.previos.includes(huellaTexto(actual))) {
      out.cambiaron.push('criterios generales');
    } else {
      db.prepare("UPDATE meta SET value = ? WHERE key = 'minuta_criterios'").run(cs.criterios.a);
      out.criterios = true;
    }
  }
  return out;
}

// ---------- base ----------

// ---------- el manual de procedimiento ----------

/** Los dibujos explicativos del manual van primero en las fotos de su codigo (su orden, desde ORDEN_DIBUJOS + 1). */
const ORDEN_DIBUJOS = -100;
/** Lado mas largo de un dibujo (px): tienen letra chica, van mas grandes que las fotos. */
const LADO_DIBUJO = 1400;

/**
 * Guarda el manual de procedimiento en la base: el texto de cada codigo (tabla
 * `manual_codigos`, que la pagina muestra en lugar del de la minuta), el
 * glosario y de que manual sale (meta: manual_glosario, manual_nombre) y los
 * dibujos explicativos (fotos_codigos, origen 'manual', antes de las demas).
 * El texto va con los retoques de correcciones-codigos.json (`manual`) y el
 * glosario sin los terminos que dice ahi (`glosario`). Cada carga reemplaza la
 * anterior; la minuta y la planilla quedan como estaban.
 */
function guardarManual(db: DatabaseSync, path: string): void {
  const m = leerManual(path);
  if (!m.codigos.size) throw new Error(`${basename(path)} no tiene codigos (tablas "ORDENATIVO NN"): no parece el manual de procedimiento.`);
  // Todo como viene, sin los cortes, solo para que la copia publica siga reconociendo una cita del manual (comparar.ts).
  const original = [...[...m.codigos.values()].flatMap((x) => x.lineas), ...m.glosario.map((g) => g.definicion)].join('\n');
  const correcciones = leerCorrecciones();
  const retoques = correcciones?.manual ?? [];
  const sinUsar = retocar(m.codigos, retoques);
  const fuera = correcciones?.glosario ?? [];
  const glosario = m.glosario.filter((g) => !fuera.includes(g.termino));
  const dibujos: { codigo: string; ruta: string; datos: Buffer }[] = [];
  for (const [c, x] of m.codigos) for (const ruta of x.dibujos) {
    const datos = m.zip.datos(ruta);
    if (datos) dibujos.push({ codigo: c, ruta, datos });
  }
  const fotos = achicar(dibujos, LADO_DIBUJO);
  tablaFotos(db);
  db.exec(`CREATE TABLE IF NOT EXISTS manual_codigos (codigo TEXT PRIMARY KEY, titulo TEXT, texto TEXT);
           CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);`);
  const nombre = `Manual de procedimiento de lectura${m.version ? ` v${m.version}` : ''}`;
  const meta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  const texto = db.prepare('INSERT INTO manual_codigos (codigo, titulo, texto) VALUES (?, ?, ?)');
  const foto = db.prepare(
    "INSERT INTO fotos_codigos (codigo, orden, tipo, ancho, alto, datos, huella, grupo, epigrafe, origen) VALUES (?, ?, ?, ?, ?, ?, ?, 'Dibujo explicativo', NULL, 'manual')",
  );
  let conTexto = 0;
  let bytes = 0;
  const orden = new Map<string, number>();
  db.exec('BEGIN');
  try {
    db.exec("DELETE FROM manual_codigos; DELETE FROM fotos_codigos WHERE origen = 'manual'");
    for (const [c, x] of m.codigos) {
      if (!x.lineas.length) continue;
      texto.run(c, x.titulo || null, x.lineas.join('\n'));
      conTexto++;
    }
    fotos.forEach((f, i) => {
      const d = dibujos[i]!;
      if (!f) return;
      const n = (orden.get(d.codigo) ?? 0) + 1;
      orden.set(d.codigo, n);
      foto.run(d.codigo, ORDEN_DIBUJOS + n, f.tipo, f.ancho, f.alto, f.datos, huella(d.datos));
      bytes += f.datos.length;
    });
    meta.run('manual_nombre', nombre);
    meta.run('manual_glosario', JSON.stringify(glosario));
    meta.run('manual_fecha', m.fecha);
    meta.run('manual_original', original);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
  const sinTexto = [...m.codigos].filter(([, x]) => !x.lineas.length).map(([c]) => c);
  console.log(`${nombre}: ${conTexto} codigos con texto, ${glosario.length} terminos del glosario y ${[...orden.values()].reduce((a, b) => a + b, 0)} dibujos explicativos (${[...orden.keys()].join(', ')}; ${mb(bytes)}).`);
  if (sinTexto.length) console.log(`  sin texto en el manual (queda el de la minuta): ${sinTexto.join(', ')}`);
  console.log(`  lo que no es para los lectores (${CORRECCIONES}): ${retoques.length - sinUsar.length} de ${retoques.length} retoques y ${m.glosario.length - glosario.length} de ${fuera.length} terminos del glosario`);
  for (const r of sinUsar) console.log(`  ojo, el manual ya no lo dice asi (revisa el ${r.codigo}): "${r.de}"`);
  for (const x of fuera) if (!m.glosario.some((g) => g.termino === x)) console.log(`  ojo, el glosario ya no tiene "${x}"`);
}

async function main() {
  const { valores: op, posicionales: archivos } = opcionesOSalir('codigos', {
    manual: { type: 'boolean' },
    auditorias: { type: 'boolean' },
    fotos: { type: 'boolean' },
    probar: { type: 'boolean' },
    rearmar: { type: 'boolean' },
  });
  // --manual: solo el manual de procedimiento (su texto de cada codigo, el glosario y los dibujos).
  if (op.manual) {
    const archivo = archivos.find((a) => extname(a).toLowerCase() === '.docx');
    if (!archivo || !existsSync(archivo)) {
      console.error('--manual necesita el manual de procedimiento (.docx), y que exista.');
      process.exit(1);
    }
    const db = new DatabaseSync(DB_PATH);
    db.exec('PRAGMA journal_mode = WAL;');
    guardarManual(db, archivo);
    cerrarBase(db);
    return;
  }
  // --auditorias lleva una o mas carpetas, .zip o .docx de donde salen las fotos: no son la planilla ni la minuta.
  if (op.auditorias) {
    const falta = archivos.find((o) => !existsSync(o));
    if (!archivos.length || falta) {
      console.error(`--auditorias necesita la carpeta (o el .zip) de las auditorias internas, y el .docx del relevamiento si tiene fotos elegidas, y que existan${falta ? ` (no esta: ${falta})` : ''}.`);
      process.exit(1);
    }
    const db = new DatabaseSync(DB_PATH);
    db.exec('PRAGMA journal_mode = WAL;');
    const a = guardarFotosAuditorias(db, archivos);
    cerrarBase(db);
    console.log(`Fotos de las auditorias: ${a.fotos} de ${a.codigos} codigos, ${mb(a.bytes)} (elegidas en ${AUDITORIAS}; en lo que se paso hay ${a.enCarpeta}).`);
    if (a.faltan.length) console.log(`  no estan en la carpeta (quedan afuera): ${a.faltan.join(', ')}`);
    return;
  }
  const agregados = leerAgregados();
  const correcciones = leerCorrecciones();
  if (!archivos.length && !agregados && !correcciones) {
    console.log('Uso: npm run codigos -- "<anomalias ord.xlsx>" "<MINUTA ... .docx>"');
    console.log(`     (sin archivos carga solo ${AGREGADOS} y ${CORRECCIONES}, que no estan)`);
    process.exit(1);
  }
  let planilla: Map<string, string> | null = null;
  let minuta: ReturnType<typeof leerMinuta> | null = null;
  for (const a of archivos) {
    if (!existsSync(a)) {
      console.error(`No existe el archivo: ${a}`);
      process.exit(1);
    }
    const ext = extname(a).toLowerCase();
    if (ext === '.xlsx') planilla = await leerPlanilla(a);
    else if (ext === '.docx') minuta = leerMinuta(a);
    else {
      console.error(`No se que hacer con ${basename(a)}: tiene que ser la planilla (.xlsx) o la minuta (.docx).`);
      process.exit(1);
    }
  }

  if (op.probar) {
    if (minuta) console.log(`Criterios generales: ${minuta.criterios.length} parrafos. ${minuta.criterios[0] ?? ''}`);
    const todos = [...new Set([...(planilla?.keys() ?? []), ...(minuta?.secciones.keys() ?? [])])].sort((a, b) => Number(a) - Number(b));
    for (const c of todos) {
      const s = minuta?.secciones.get(c);
      const deMinuta = s ? `${s.titulo || '(sin titulo)'} [${s.lineas.length} parrafos${s.fotos.length ? `, ${s.fotos.length} fotos` : ''}]` : '-';
      console.log(`${c.padStart(3)} | planilla: ${planilla?.get(c) ?? '-'} | minuta: ${deMinuta}`);
    }
    return;
  }

  if (op.fotos) {
    if (!minuta) {
      console.error('--fotos necesita la minuta (.docx).');
      process.exit(1);
    }
    const db = new DatabaseSync(DB_PATH);
    db.exec('PRAGMA journal_mode = WAL;');
    contarFotos(guardarFotos(db, minuta), '');
    cerrarBase(db);
    return;
  }

  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(`
    CREATE TABLE IF NOT EXISTS codigos_ordenativos (
      codigo      TEXT PRIMARY KEY,
      descripcion TEXT,  -- de la planilla
      titulo      TEXT,  -- de la minuta
      texto       TEXT,  -- de la minuta: uso, procedimiento, multa... (un parrafo por linea)
      fuente      TEXT,  -- 'planilla', 'minuta' o 'planilla y minuta'
      actualizado TEXT,
      agregado    TEXT,  -- criterios agregados a mano: JSON [{ titulo, texto, fuente }]
      no_vigente  TEXT   -- por que ya no se usa (correcciones-codigos.json, noVigentes); NULL si se usa
    );
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
  `);
  const columnas = new Set((db.prepare('PRAGMA table_info(codigos_ordenativos)').all() as { name: string }[]).map((c) => c.name));
  if (!columnas.has('agregado')) db.exec('ALTER TABLE codigos_ordenativos ADD COLUMN agregado TEXT');
  if (!columnas.has('no_vigente')) db.exec('ALTER TABLE codigos_ordenativos ADD COLUMN no_vigente TEXT');
  // Una base de antes guardaba los codigos de una cifra sin el cero ("6"): pasan a "06".
  db.exec(`UPDATE OR IGNORE codigos_ordenativos SET codigo = printf('%02d', CAST(codigo AS INTEGER)) WHERE codigo GLOB '[0-9]'`);
  db.exec(`DELETE FROM codigos_ordenativos WHERE codigo GLOB '[0-9]'`);
  const ahora = new Date().toISOString();
  const guardar = db.prepare(`
    INSERT INTO codigos_ordenativos (codigo, descripcion, titulo, texto, actualizado) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (codigo) DO UPDATE SET
      descripcion = COALESCE(excluded.descripcion, descripcion),
      titulo = COALESCE(excluded.titulo, titulo),
      texto = COALESCE(excluded.texto, texto),
      actualizado = excluded.actualizado
  `);
  const codigos = new Set([...(planilla?.keys() ?? []), ...(minuta?.secciones.keys() ?? [])]);
  let corregidos: Corregidos | null = null;
  let noVigentes: NoVigentesMarcados | null = null;
  db.exec('BEGIN');
  try {
    for (const c of codigos) {
      const s = minuta?.secciones.get(c);
      guardar.run(c, planilla?.get(c) ?? null, s?.titulo || null, s?.lineas.length ? s.lineas.join('\n') : null, ahora);
    }
    // Los agregados se reemplazan enteros por lo que diga el json (si esta).
    if (agregados) {
      db.exec('UPDATE codigos_ordenativos SET agregado = NULL');
      const agregar = db.prepare(`
        INSERT INTO codigos_ordenativos (codigo, agregado, actualizado) VALUES (?, ?, ?)
        ON CONFLICT (codigo) DO UPDATE SET agregado = excluded.agregado, actualizado = excluded.actualizado`);
      for (const [c, lista] of agregados.porCodigo) agregar.run(c, JSON.stringify(lista), ahora);
      // Un codigo que solo estaba por un agregado que ya no esta, se va.
      db.exec('DELETE FROM codigos_ordenativos WHERE descripcion IS NULL AND titulo IS NULL AND texto IS NULL AND agregado IS NULL');
      const meta = db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
      if (agregados.generales.length) meta.run('criterios_agregados', JSON.stringify(agregados.generales));
      else db.exec("DELETE FROM meta WHERE key = 'criterios_agregados'");
    }
    if (minuta?.criterios.length) {
      db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
        .run('minuta_criterios', minuta.criterios.join('\n'));
    }
    // La ortografia corregida, sobre lo que acaban de traer la planilla y la minuta (o lo que ya estaba).
    if (correcciones) corregidos = aplicarCorrecciones(db, correcciones);
    // Los que ya no se usan: quedan (sus ordenativos viejos conservan el nombre), marcados; la lista de la pagina no los muestra.
    if (correcciones) noVigentes = marcarNoVigentes(db, correcciones.noVigentes);
    // Los codigos que la planilla no tiene (su nombre sale de las correcciones) son agregados.
    const nuevos = (correcciones?.nombres ?? []).filter((n) => !n.de).map((n) => `'${n.codigo}'`);
    db.exec(`UPDATE codigos_ordenativos SET fuente = CASE
               ${nuevos.length ? `WHEN codigo IN (${nuevos.join(', ')}) AND titulo IS NULL AND texto IS NULL THEN 'agregado'` : ''}
               WHEN descripcion IS NOT NULL AND (titulo IS NOT NULL OR texto IS NOT NULL) THEN 'planilla y minuta'
               WHEN descripcion IS NOT NULL THEN 'planilla'
               WHEN titulo IS NOT NULL OR texto IS NOT NULL THEN 'minuta' ELSE 'agregado' END`);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  const total = (db.prepare('SELECT count(*) AS n FROM codigos_ordenativos').get() as { n: number }).n;
  const porFuente = db.prepare('SELECT fuente, count(*) AS n FROM codigos_ordenativos GROUP BY fuente ORDER BY n DESC').all() as { fuente: string; n: number }[];
  console.log(`Catalogo: ${total} codigos (${porFuente.map((r) => `${r.n} de ${r.fuente}`).join(', ')}).`);
  if (planilla) console.log(`  planilla: ${planilla.size} codigos`);
  if (minuta) console.log(`  minuta: ${minuta.secciones.size} codigos con texto y ${minuta.criterios.length} parrafos de criterios generales`);
  if (minuta) contarFotos(guardarFotos(db, minuta), '  ');
  if (agregados) {
    const n = [...agregados.porCodigo.values()].reduce((t, l) => t + l.length, 0);
    if (n) console.log(`  agregados: ${n} criterio(s) en ${[...agregados.porCodigo.keys()].join(', ')}`);
    const g = agregados.generales;
    if (g.length) console.log(`  agregados generales: ${g.map((a) => a.titulo || '(sin titulo)').join(' · ')}`);
  }
  const soloMinuta = db.prepare("SELECT codigo, titulo FROM codigos_ordenativos WHERE fuente = 'minuta'").all() as { codigo: string; titulo: string | null }[];
  if (soloMinuta.length) console.log(`  solo en la minuta: ${soloMinuta.map((r) => `${r.codigo} (${r.titulo})`).join(', ')}`);
  if (noVigentes) {
    const n = noVigentes;
    if (n.marcados.length) console.log(`  ya no vigentes (fuera de la lista de Ordenativos): ${n.marcados.join(', ')}`);
    if (n.faltan.length) console.log(`  no vigentes que no estan en el catalogo (${CORRECCIONES}): ${n.faltan.join(', ')}`);
  }
  if (corregidos) {
    const c = corregidos;
    const hechas = [c.nombres && `${c.nombres} nombre(s)`, c.titulos && `${c.titulos} titulo(s)`, c.textos && `${c.textos} texto(s)`, c.criterios && 'los criterios generales'].filter(Boolean);
    console.log(`  ortografia (${CORRECCIONES}): ${hechas.length ? `corregidos ${hechas.join(', ')}` : 'ya estaba todo corregido'}`);
    if (c.cambiaron.length) console.log(`  el original cambio, no se corrigio (revisa ${CORRECCIONES}): ${c.cambiaron.join(', ')}`);
  }

  // El catalogo solo pone nombres en las demas tablas: se cambian ahi (segundos) en lugar de rearmarlas (una hora;
  // el usuario, 2026-10-10). Con --rearmar, el rearmado entero de antes.
  if (op.rearmar) {
    console.log('Rearmando los ordenativos por medidor con las descripciones...');
    const n = armarOrdenativos(db);
    if (n !== null) {
      console.log(`La tabla ordenativos tiene ${n.toLocaleString('es-AR')}.`);
      console.log('Rearmando los analisis...');
      armarAnalisis(db);
    }
  } else {
    const t0 = Date.now();
    const cambiadas = Object.entries(refrescarNombres(db)).filter(([, n]) => n > 0);
    const seg = ((Date.now() - t0) / 1000).toFixed(1);
    console.log(cambiadas.length
      ? `Nombres de los codigos puestos en ${cambiadas.map(([t, n]) => `${t} (${n.toLocaleString('es-AR')})`).join(', ')}, en ${seg} s.`
      : `Los nombres de los codigos ya estaban al dia en las demas tablas (${seg} s).`);
  }
  if (db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ordenativos'").get()) {
    const sin = db
      .prepare(`SELECT ordenativo, count(*) AS n FROM ordenativos WHERE descripcion IS NULL GROUP BY 1 ORDER BY n DESC`)
      .all() as { ordenativo: string; n: number }[];
    if (sin.length) console.log(`  codigos del reporte que no estan en el catalogo: ${sin.map((r) => `${r.ordenativo} (${r.n})`).join(', ')}`);
  }
  cerrarBase(db);
}

await main();
