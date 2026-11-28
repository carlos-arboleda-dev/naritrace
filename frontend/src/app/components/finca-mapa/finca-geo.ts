export interface CoordenadaGeo { lat: number; lon: number; }
export interface PoligonoGeo { type: 'Polygon'; coordinates: number[][][]; }
export type OrigenPoligono = 'aproximado' | 'medido' | '';

const RADIO_TIERRA = 6378137; // WGS84 (igual que el backend)

/** Área en m² de un anillo [lon, lat] sobre la esfera (misma fórmula que el backend). */
function areaAnillo(anillo: number[][]): number {
  if (anillo.length < 4) return 0;
  let total = 0;
  for (let i = 0; i < anillo.length - 1; i++) {
    const [lon1, lat1] = anillo[i];
    const [lon2, lat2] = anillo[i + 1];
    total += ((lon2 - lon1) * Math.PI / 180) * (2 + Math.sin(lat1 * Math.PI / 180) + Math.sin(lat2 * Math.PI / 180));
  }
  return Math.abs(total * RADIO_TIERRA * RADIO_TIERRA / 2);
}

export function areaHectareas(poligono: PoligonoGeo): number {
  const [exterior, ...huecos] = poligono.coordinates;
  const m2 = areaAnillo(exterior) - huecos.reduce((s, h) => s + areaAnillo(h), 0);
  return Math.max(m2, 0) / 10_000;
}

/** Centro del anillo exterior → { lat, lon }. */
export function centroPoligono(poligono: PoligonoGeo): CoordenadaGeo {
  const anillo = poligono.coordinates[0].slice(0, -1);
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < anillo.length; i++) {
    const [x1, y1] = anillo[i];
    const [x2, y2] = anillo[(i + 1) % anillo.length];
    const f = x1 * y2 - x2 * y1;
    a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
  }
  if (Math.abs(a) < 1e-18) {
    return { lat: anillo.reduce((s, p) => s + p[1], 0) / anillo.length, lon: anillo.reduce((s, p) => s + p[0], 0) / anillo.length };
  }
  a *= 0.5;
  return { lat: cy / (6 * a), lon: cx / (6 * a) };
}

/** Octágono centrado en el punto registrado cuya área es la declarada (igual al backend). */
export function poligonoAproximado(latitud: number, longitud: number, hectareas: number): PoligonoGeo {
  const lados = 8;
  const areaM2 = hectareas * 10_000;
  const latRad = (latitud * Math.PI) / 180;
  const octagono = (radio: number) => {
    const anillo: number[][] = [];
    for (let i = 0; i < lados; i++) {
      const angulo = (2 * Math.PI * i) / lados;
      const norte = radio * Math.sin(angulo);
      const este = radio * Math.cos(angulo);
      anillo.push([
        longitud + este / (111_320 * Math.max(Math.cos(latRad), 0.01)),
        latitud + norte / 110_574,
      ]);
    }
    anillo.push([...anillo[0]]);
    return anillo;
  };
  const radio = Math.sqrt(areaM2 / ((lados / 2) * Math.sin((2 * Math.PI) / lados)));
  let anillo = octagono(radio);
  const real = areaAnillo(anillo);
  if (real > 0) anillo = octagono(radio * Math.sqrt(areaM2 / real));
  return { type: 'Polygon', coordinates: [anillo] };
}

/** Devuelve el polígono si el dato es un GeoJSON Polygon (o Feature/FeatureCollection con uno) válido. */
export function comoPoligono(dato: unknown): PoligonoGeo | null {
  let g: any = dato;
  if (typeof g === 'string') { try { g = JSON.parse(g); } catch { return null; } }
  if (!g || typeof g !== 'object') return null;
  if (g.type === 'FeatureCollection') g = g.features?.length === 1 ? g.features[0] : null;
  if (g?.type === 'Feature') g = g.geometry;
  if (g?.type === 'MultiPolygon' && g.coordinates?.length === 1) g = { type: 'Polygon', coordinates: g.coordinates[0] };
  if (g?.type !== 'Polygon' || !Array.isArray(g.coordinates) || !g.coordinates.length) return null;
  const anillos: number[][][] = [];
  for (const anillo of g.coordinates) {
    if (!Array.isArray(anillo)) return null;
    const puntos: number[][] = [];
    for (const p of anillo) {
      if (!Array.isArray(p) || p.length < 2) return null;
      const lon = Number(p[0]), lat = Number(p[1]);
      if (!Number.isFinite(lon) || !Number.isFinite(lat) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
      puntos.push([lon, lat]);
    }
    if (puntos.length && (puntos[0][0] !== puntos[puntos.length - 1][0] || puntos[0][1] !== puntos[puntos.length - 1][1])) {
      puntos.push([...puntos[0]]);
    }
    if (new Set(puntos.map(p => p.join(','))).size < 3) return null;
    anillos.push(puntos);
  }
  return { type: 'Polygon', coordinates: anillos };
}

/** Número escrito por la persona: acepta punto o coma decimal. No recorta decimales. */
export function textoANumero(texto: string): number {
  return Number(String(texto).trim().replace(',', '.'));
}

export interface LecturaVertices { poligono: PoligonoGeo | null; error: string; invertido: boolean; }

/**
 * Lee los vértices pegados por el productor:
 *  - un GeoJSON (Polygon, Feature o FeatureCollection), o
 *  - una línea por vértice con "latitud, longitud" (también "lat; lon" o "lat lon", con punto o coma decimal).
 */
export function leerVertices(texto: string): LecturaVertices {
  const limpio = (texto ?? '').trim();
  if (!limpio) return { poligono: null, error: '', invertido: false };
  if (limpio.startsWith('{')) {
    const p = comoPoligono(limpio);
    return p ? { poligono: p, error: '', invertido: false }
      : { poligono: null, error: 'El GeoJSON no es un polígono válido (debe ser un único Polygon).', invertido: false };
  }
  const puntos: number[][] = [];
  const lineas = limpio.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  for (const [i, linea] of lineas.entries()) {
    let partes: string[];
    if (/[;\t]/.test(linea)) partes = linea.split(/[;\t]/);
    else if ((linea.match(/,/g) ?? []).length === 1 || /,\s/.test(linea)) partes = linea.split(/,\s*/);
    else partes = linea.split(/\s+/);
    partes = partes.map(p => p.trim()).filter(Boolean);
    if (partes.length < 2) return { poligono: null, error: `Línea ${i + 1}: escribe latitud y longitud separadas por coma.`, invertido: false };
    const a = textoANumero(partes[0]), b = textoANumero(partes[1]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return { poligono: null, error: `Línea ${i + 1}: "${linea}" no son números.`, invertido: false };
    puntos.push([a, b]);
  }
  // Se espera "latitud, longitud"; si la primera cifra no cabe como latitud, venían al revés.
  const invertido = puntos.some(([a]) => Math.abs(a) > 90) && puntos.every(([, b]) => Math.abs(b) <= 90);
  const anillo = puntos.map(([a, b]) => invertido ? [a, b] : [b, a]);   // GeoJSON: [lon, lat]
  if (anillo.some(([lon, lat]) => Math.abs(lat) > 90 || Math.abs(lon) > 180)) {
    return { poligono: null, error: 'Hay coordenadas fuera de rango (latitud entre -90 y 90, longitud entre -180 y 180).', invertido };
  }
  const p = comoPoligono({ type: 'Polygon', coordinates: [anillo] });
  return p ? { poligono: p, error: '', invertido } : { poligono: null, error: 'Se necesitan al menos 3 vértices distintos.', invertido };
}

/** Texto "latitud, longitud" por línea a partir del polígono guardado (sin perder dígitos). */
export function verticesATexto(poligono: PoligonoGeo): string {
  if (poligono.coordinates.length > 1) return JSON.stringify(poligono);   // con huecos: se conserva el GeoJSON
  return poligono.coordinates[0].slice(0, -1).map(([lon, lat]) => `${lat}, ${lon}`).join('\n');
}

function worldPixel(lat: number, lon: number, zoom: number) {
  const size = 256 * 2 ** zoom;
  const safeLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const sin = Math.sin((safeLat * Math.PI) / 180);
  return {
    x: ((lon + 180) / 360) * size,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size,
  };
}

export interface OpcionesMapa {
  latitud: number | null;
  longitud: number | null;
  poligono: PoligonoGeo | null;
  width: number;
  height: number;
}

/** Calcula teselas y figuras para que el polígono completo quepa en la ventana. */
export function prepararMapa({ latitud, longitud, poligono, width, height }: OpcionesMapa) {
  const puntos = poligono ? poligono.coordinates[0].map(([lon, lat]) => ({ lat, lon })) : [];
  const hayPunto = latitud !== null && longitud !== null;
  if (hayPunto) puntos.push({ lat: latitud!, lon: longitud! });
  if (!puntos.length) return null;

  // Zoom más alto (máx. 18) en el que todo cabe dejando margen
  let zoom = 18;
  for (; zoom > 2; zoom--) {
    const px = puntos.map(p => worldPixel(p.lat, p.lon, zoom));
    const ancho = Math.max(...px.map(p => p.x)) - Math.min(...px.map(p => p.x));
    const alto = Math.max(...px.map(p => p.y)) - Math.min(...px.map(p => p.y));
    if (ancho <= width * 0.8 && alto <= height * 0.8) break;
  }
  if (!poligono) zoom = Math.min(zoom, 17);

  // Se centra en el conjunto (polígono y punto) para que todo quede a la vista
  const base = puntos.map(p => worldPixel(p.lat, p.lon, zoom));
  const centroX = (Math.min(...base.map(p => p.x)) + Math.max(...base.map(p => p.x))) / 2;
  const centroY = (Math.min(...base.map(p => p.y)) + Math.max(...base.map(p => p.y))) / 2;
  const left = centroX - width / 2;
  const top = centroY - height / 2;

  const tiles = [];
  const n = 2 ** zoom;
  for (let x = Math.floor(left / 256); x <= Math.floor((left + width) / 256); x++) {
    for (let y = Math.floor(top / 256); y <= Math.floor((top + height) / 256); y++) {
      if (y < 0 || y >= n) continue;
      const xx = ((x % n) + n) % n;
      tiles.push({ key: `${zoom}-${x}-${y}`, url: `https://tile.openstreetmap.org/${zoom}/${xx}/${y}.png`, left: x * 256 - left, top: y * 256 - top });
    }
  }

  // Trazado SVG del polígono (anillo exterior + huecos) con las coordenadas guardadas
  const ruta = poligono
    ? poligono.coordinates.map(anillo => anillo.map(([lon, lat], i) => {
        const p = worldPixel(lat, lon, zoom);
        return `${i ? 'L' : 'M'}${(p.x - left).toFixed(2)},${(p.y - top).toFixed(2)}`;
      }).join(' ') + ' Z').join(' ')
    : '';
  const punto = hayPunto ? (() => { const p = worldPixel(latitud!, longitud!, zoom); return { x: p.x - left, y: p.y - top }; })() : null;

  return { width, height, zoom, tiles, ruta, punto };
}
