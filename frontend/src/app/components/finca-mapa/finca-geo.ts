export interface CoordenadaGeo { lat: number; lon: number; }

/** Estima un octágono centrado en el punto registrado y con el área declarada. */
export function poligonoAproximado(latitud: number, longitud: number, hectareas: number) {
  const lados = 8;
  const areaM2 = hectareas * 10_000;
  const radio = Math.sqrt(areaM2 / ((lados / 2) * Math.sin((2 * Math.PI) / lados)));
  const latRad = (latitud * Math.PI) / 180;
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

  return { type: 'Polygon', coordinates: [anillo] };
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

export function prepararMapa(latitud: number, longitud: number, hectareas: number | null) {
  const width = 720;
  const height = 320;
  const zoom = 17;
  const centro = worldPixel(latitud, longitud, zoom);
  const left = centro.x - width / 2;
  const top = centro.y - height / 2;
  const minX = Math.floor(left / 256);
  const maxX = Math.floor((left + width) / 256);
  const minY = Math.floor(top / 256);
  const maxY = Math.floor((top + height) / 256);
  const tiles = [];

  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      tiles.push({
        key: `${x}-${y}`,
        url: `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`,
        left: x * 256 - left,
        top: y * 256 - top,
      });
    }
  }

  let polygonPoints = '';
  if (hectareas && hectareas > 0) {
    const polygon = poligonoAproximado(latitud, longitud, hectareas) as { coordinates: number[][][] };
    polygonPoints = polygon.coordinates[0].slice(0, -1).map(([lon, lat]) => {
      const p = worldPixel(lat, lon, zoom);
      return `${p.x - left},${p.y - top}`;
    }).join(' ');
  }

  return { width, height, tiles, polygonPoints, centro: { x: width / 2, y: height / 2 } };
}
