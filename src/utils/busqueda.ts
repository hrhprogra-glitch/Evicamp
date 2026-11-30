// =========================================================================
// 🔍 MOTOR DE BÚSQUEDA UNIVERSAL DE EVICAMP
// Normaliza tildes, mayúsculas y colapsa espacios múltiples ("lenteja  bebe" <-> "lenteja bebe")
// Permite encontrar coincidencias sin importar espacios accidentales ni tildes.
// Tolerante: completo o incompleto, sin coma/espacio/símbolo, y con alguna letra faltante.
// =========================================================================

export function normalizarTexto(texto: any): string {
  if (texto === null || texto === undefined) return '';
  return String(texto)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // Quitar tildes y diéresis
    .toLowerCase()
    .replace(/\s+/g, ' ') // Colapsar múltiples espacios internos a uno solo
    .trim();
}

// Solo letras y números: ignora coma, espacio, guion, punto, paréntesis, etc.
// Los llamadores ya entregan el texto normalizado (normalizarTexto): aquí no se repite.
function compactar(texto: string): string {
  return texto.replace(/[^a-z0-9]+/g, '');
}

// Distancia de edición acotada: solo calcula si vale la pena (evita costo alto).
// Devuelve 0..max+1 (max+1 significa "más lejos que max").
function distanciaAcotada(a: string, b: string, max: number): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > max) return max + 1;
  // DP por filas (O(la*lb), pero con strings cortos y max pequeño es barato)
  let prev = new Array(lb + 1);
  let curr = new Array(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    let filaMin = curr[0];
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= lb; j++) {
      const costo = ca === b.charCodeAt(j - 1) ? 0 : 1;
      const val = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + costo);
      curr[j] = val;
      if (val < filaMin) filaMin = val;
    }
    if (filaMin > max) return max + 1;
    const tmp = prev; prev = curr; curr = tmp;
  }
  return prev[lb];
}

// ¿El texto contiene el término permitiendo hasta "tol" errores de edición?
// Sirve para "sin alguna letra" / letra cambiada / letra de más.
//
// Antes se probaba la distancia de edición en TODAS las posiciones y largos posibles del
// texto (con un texto largo eran miles de cálculos por palabra y el tecleo se trababa).
// Este cálculo hace lo mismo pero en una sola pasada texto × término: se permite empezar
// en cualquier posición (fila 0 del término = 0) y se avisa cuando el término completo
// queda a "tol" errores o menos de algún pedazo del texto.
function contieneAprox(texto: string, termino: string, tol: number, codigosTermino?: number[]): boolean {
  if (!termino) return true;
  if (tol <= 0) return texto.includes(termino);
  if (texto.includes(termino)) return true;
  const lt = termino.length;
  const lb = texto.length;
  if (lb === 0) return false;
  if (lt > lb + tol) return false;

  const codigos = codigosTermino && codigosTermino.length === lt
    ? codigosTermino
    : Array.from(termino, (ch) => ch.charCodeAt(0));

  // Fila del término: distancias para cada largo del término contra el texto leído.
  let prev = new Array<number>(lt + 1);
  let curr = new Array<number>(lt + 1);
  for (let j = 0; j <= lt; j++) prev[j] = j;

  for (let i = 0; i < lb; i++) {
    curr[0] = 0; // empezar el pedazo donde sea, sin costo
    const cod = texto.charCodeAt(i);
    for (let j = 1; j <= lt; j++) {
      const costo = cod === codigos[j - 1] ? 0 : 1;
      const borrar = prev[j] + 1;        // letra de más en el texto
      const insertar = curr[j - 1] + 1;  // letra del término que falta
      const cambiar = prev[j - 1] + costo;
      curr[j] = borrar < insertar ? (borrar < cambiar ? borrar : cambiar) : (insertar < cambiar ? insertar : cambiar);
    }
    // El término completo (con los errores permitidos) aparece terminando aquí
    if (curr[lt] <= tol) return true;
    const tmp = prev; prev = curr; curr = tmp;
  }
  return false;
}

function camposNorm(campos: (string | null | undefined)[] | string | null | undefined): string[] {
  const lista = Array.isArray(campos) ? campos : [campos];
  return lista.map((c) => normalizarConCache(c)).filter(Boolean);
}

// Al escribir, las mismas palabras se normalizan una y otra vez (miles de filas por letra).
// Guardar el resultado por texto hace que solo la primera vez cueste; luego es instantáneo.
// El tope evita que la memoria crezca sin control; si se llena, se empieza de nuevo.
const TOPE_CACHE_TEXTO = 120_000;
const cacheNormalizado = new Map<string, string>();
const cacheCompacto = new Map<string, string>();

function textoDe(campo: any): string {
  return campo === null || campo === undefined ? '' : String(campo);
}

function normalizarConCache(campo: any): string {
  const texto = textoDe(campo);
  const guardado = cacheNormalizado.get(texto);
  if (guardado !== undefined) return guardado;
  const normalizado = normalizarTexto(texto);
  if (cacheNormalizado.size >= TOPE_CACHE_TEXTO) cacheNormalizado.clear();
  cacheNormalizado.set(texto, normalizado);
  return normalizado;
}

function compactarConCache(texto: string): string {
  const guardado = cacheCompacto.get(texto);
  if (guardado !== undefined) return guardado;
  const compacto = compactar(texto);
  if (cacheCompacto.size >= TOPE_CACHE_TEXTO) cacheCompacto.clear();
  cacheCompacto.set(texto, compacto);
  return compacto;
}

/**
 * Coincidencia flexible de búsqueda:
 * - Ignora tildes, mayúsculas/minúsculas, comas, espacios extra y símbolos.
 * - Encuentra completo o incompleto, y palabras en cualquier orden.
 * - Tolera alguna letra faltante/cambiada cuando el término es suficientemente largo.
 *
 * @param campos Campo o lista de campos donde buscar (ej. [p.name, p.code, p.barcode])
 * @param termino Lo que escribió el usuario en el buscador
 */
export function coincideBusqueda(
  campos: (string | null | undefined)[] | string | null | undefined,
  termino: string
): boolean {
  return puntajeBusqueda(campos, termino) > 0;
}

/**
 * Puntaje de relevancia (mayor = mejor coincidencia, 0 = no coincide).
 * Permite ordenar resultados para que lo más parecido aparezca primero.
 */
export function puntajeBusqueda(
  campos: (string | null | undefined)[] | string | null | undefined,
  termino: string
): number {
  const prep = prepararTermino(termino);
  return prep ? puntuarConPreparado(campos, prep) : 1;
}

// El término se prepara UNA vez por búsqueda (no una vez por fila): al escribir en una
// lista de miles de filas eso era trabajo repetido en cada letra.
type TerminoPreparado = {
  terminoNorm: string;
  terminoCompacto: string;
  codigosTermino: number[];
  palabrasCompactas: string[];
  tol: number;
  vacio: boolean;
};

function prepararTermino(termino: string): TerminoPreparado | null {
  if (!termino || !termino.trim()) return null;
  const terminoNorm = normalizarTexto(termino);
  if (!terminoNorm) return null;
  const terminoCompacto = compactar(terminoNorm);
  if (!terminoCompacto) return null;
  return {
    terminoNorm,
    terminoCompacto,
    codigosTermino: Array.from(terminoCompacto, (ch) => ch.charCodeAt(0)),
    palabrasCompactas: terminoNorm.split(' ').map(compactar).filter(Boolean),
    tol: terminoCompacto.length <= 3 ? 0 : terminoCompacto.length <= 6 ? 1 : 2,
    vacio: false,
  };
}

function puntuarConPreparado(
  campos: (string | null | undefined)[] | string | null | undefined,
  prep: TerminoPreparado
): number {
  const textosNorm = camposNorm(campos);
  if (textosNorm.length === 0) return 0;

  const textoCombinado = textosNorm.join(' ');
  const compactoCombinado = compactarConCache(textoCombinado);
  const terminoCompacto = prep.terminoCompacto;
  const terminoNorm = prep.terminoNorm;
  const tol = prep.tol;
  const palabrasCompactas = prep.palabrasCompactas;
  const codigosTermino = prep.codigosTermino;

  let mejor = 0;
  for (let i = 0; i < textosNorm.length; i++) {
    const t = textosNorm[i];
    const c = compactarConCache(t);
    if (!c) continue;
    let p = 0;

    if (c === terminoCompacto) p = 1200; // exacto sin símbolos
    else if (t === terminoNorm) p = 1180;
    else if (c.startsWith(terminoCompacto)) p = 1100;
    else if (t.startsWith(terminoNorm)) p = 1080;
    else if (t.includes(terminoNorm)) p = 1000 - Math.min(200, t.indexOf(terminoNorm));
    else if (c.includes(terminoCompacto)) p = 950 - Math.min(200, c.indexOf(terminoCompacto));
    else if (palabrasCompactas.length > 1 && palabrasCompactas.every((pc) => c.includes(pc))) p = 900;
    else if (palabrasCompactas.length > 1 && palabrasCompactas.every((pc) => compactoCombinado.includes(pc))) p = 850;
    else if (tol > 0 && c.length >= terminoCompacto.length && distanciaAcotada(c, terminoCompacto, tol) <= tol) p = 780;
    else if (tol > 0 && contieneAprox(c, terminoCompacto, tol, codigosTermino)) p = 700;

    // Bono leve por campos de identidad (código/barras suelen venir primero en los callers)
    if (p > 0 && i <= 2) p += 5;
    if (p > mejor) mejor = p;
  }

  // Fallback combinado (por si el término se reparte entre campos). Solo coincidencia exacta:
  // el "con errores" sobre el texto combinado (muy largo) era lo que trababa el tecleo; cada
  // campo ya se revisa arriba con tolerancia a letras faltantes.
  if (mejor === 0) {
    if (compactoCombinado.includes(terminoCompacto)) mejor = 640;
    else if (palabrasCompactas.length > 1 && palabrasCompactas.every((pc) => compactoCombinado.includes(pc))) mejor = 620;
  }

  return mejor;
}

/**
 * Filtra y ordena una lista por relevancia calculando el puntaje UNA SOLA VEZ por elemento.
 *
 * Antes cada pantalla hacía `.filter(coincide).sort((a, b) => puntaje(b) - puntaje(a))`:
 * el puntaje se recalculaba 2 veces en CADA comparación del ordenamiento (y otra vez al
 * filtrar). Con listas largas (salidas, clientes, productos) cada letra tardaba segundos y
 * el tecleo se sentía torpe. Esto da el mismo resultado con mucho menos trabajo.
 *
 * @param desempate Orden para los que empatan en puntaje (opcional). Sin él se conserva el
 *                  orden original de la lista, igual que el `sort` estable del navegador.
 */
export function buscarYOrdenar<T>(
  lista: readonly T[],
  termino: string,
  camposDe: (item: T) => (string | null | undefined)[] | string | null | undefined,
  desempate?: (a: T, b: T) => number
): T[] {
  const prep = prepararTermino(termino);
  if (!prep) {
    return desempate ? [...lista].sort(desempate) : [...lista];
  }

  const puntuados: { item: T; puntos: number }[] = [];
  for (const item of lista) {
    const puntos = puntuarConPreparado(camposDe(item), prep);
    if (puntos > 0) puntuados.push({ item, puntos });
  }
  puntuados.sort((a, b) => (b.puntos - a.puntos) || (desempate ? desempate(a.item, b.item) : 0));
  return puntuados.map((x) => x.item);
}
