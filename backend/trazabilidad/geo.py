"""Utilidades geográficas para el polígono de la finca (GeoJSON).

- Se aceptan coordenadas con cualquier cantidad de decimales; no se redondean.
- El área se calcula sobre el elipsoide WGS84 (misma fórmula que usan Leaflet/Turf),
  para que las hectáreas guardadas sean coherentes con el polígono que se ve en el mapa.
"""
import math

RADIO_TIERRA = 6378137.0          # WGS84, metros
MAX_VERTICES = 5000


class PoligonoInvalido(ValueError):
    pass


def _numero(valor, nombre):
    if isinstance(valor, bool) or not isinstance(valor, (int, float)):
        try:
            valor = float(str(valor).replace(',', '.'))
        except (TypeError, ValueError):
            raise PoligonoInvalido(f"La {nombre} de un vértice no es un número.")
    if not math.isfinite(valor):
        raise PoligonoInvalido(f"La {nombre} de un vértice no es un número válido.")
    return valor


def _extraer_geometria(dato):
    """Acepta Polygon, Feature o FeatureCollection con un único polígono."""
    if not isinstance(dato, dict):
        raise PoligonoInvalido("El polígono debe ser un objeto GeoJSON.")
    tipo = dato.get('type')
    if tipo == 'FeatureCollection':
        features = dato.get('features') or []
        if len(features) != 1:
            raise PoligonoInvalido("El archivo debe contener un solo polígono (una sola finca).")
        return _extraer_geometria(features[0])
    if tipo == 'Feature':
        return _extraer_geometria(dato.get('geometry'))
    if tipo == 'MultiPolygon':
        coords = dato.get('coordinates') or []
        if len(coords) == 1:
            return {'type': 'Polygon', 'coordinates': coords[0]}
        raise PoligonoInvalido("La finca debe ser un único polígono (no varios separados).")
    if tipo != 'Polygon':
        raise PoligonoInvalido("El GeoJSON debe ser de tipo Polygon.")
    return dato


def _segmentos_se_cruzan(a, b, c, d):
    def orient(p, q, r):
        v = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
        return 0 if abs(v) < 1e-20 else (1 if v > 0 else -1)
    o1, o2, o3, o4 = orient(a, b, c), orient(a, b, d), orient(c, d, a), orient(c, d, b)
    return o1 != o2 and o3 != o4 and 0 not in (o1, o2, o3, o4)


def _se_autointersecta(anillo):
    n = len(anillo) - 1            # el último repite al primero
    if n > 400:                    # polígonos muy densos: se omite la comprobación O(n²)
        return False
    for i in range(n):
        for j in range(i + 1, n):
            if abs(i - j) <= 1 or (i == 0 and j == n - 1):
                continue           # segmentos vecinos comparten un vértice
            if _segmentos_se_cruzan(anillo[i], anillo[i + 1], anillo[j], anillo[j + 1]):
                return True
    return False


def normalizar_poligono(dato):
    """Valida y devuelve {'type': 'Polygon', 'coordinates': [...]} con los anillos cerrados.

    Las coordenadas conservan exactamente el valor numérico recibido ([longitud, latitud]).
    """
    geom = _extraer_geometria(dato)
    anillos = geom.get('coordinates')
    if not isinstance(anillos, list) or not anillos:
        raise PoligonoInvalido("El polígono no tiene coordenadas.")
    salida = []
    total = 0
    for k, anillo in enumerate(anillos):
        if not isinstance(anillo, list):
            raise PoligonoInvalido("Las coordenadas del polígono no tienen el formato GeoJSON.")
        puntos = []
        for pos in anillo:
            if not isinstance(pos, (list, tuple)) or len(pos) < 2:
                raise PoligonoInvalido("Cada vértice debe tener longitud y latitud.")
            lon, lat = _numero(pos[0], 'longitud'), _numero(pos[1], 'latitud')
            if not (-180 <= lon <= 180):
                raise PoligonoInvalido(f"Longitud fuera de rango: {pos[0]}.")
            if not (-90 <= lat <= 90):
                raise PoligonoInvalido(f"Latitud fuera de rango: {pos[1]}.")
            # Se descartan vértices repetidos consecutivos (no cambian la forma)
            if not puntos or puntos[-1] != [lon, lat]:
                puntos.append([lon, lat])
        if len(puntos) > 1 and puntos[0] == puntos[-1]:
            puntos.pop()
        if len(set(map(tuple, puntos))) < 3:
            raise PoligonoInvalido("El polígono necesita al menos 3 vértices distintos.")
        puntos.append(list(puntos[0]))        # anillo cerrado, como exige GeoJSON
        total += len(puntos)
        if total > MAX_VERTICES:
            raise PoligonoInvalido(f"El polígono tiene demasiados vértices (máximo {MAX_VERTICES}).")
        if k == 0 and _se_autointersecta(puntos):
            raise PoligonoInvalido("Los linderos se cruzan entre sí. Revisa el orden de los vértices.")
        salida.append(puntos)
    return {'type': 'Polygon', 'coordinates': salida}


def _area_anillo(anillo):
    """Área (m²) de un anillo [lon, lat] sobre la esfera. Algoritmo de Chamberlain & Duquette."""
    n = len(anillo)
    if n < 4:
        return 0.0
    total = 0.0
    for i in range(n - 1):
        p1, p2 = anillo[i], anillo[i + 1]
        total += math.radians(p2[0] - p1[0]) * (2 + math.sin(math.radians(p1[1])) + math.sin(math.radians(p2[1])))
    return abs(total * RADIO_TIERRA * RADIO_TIERRA / 2.0)


def area_hectareas(poligono):
    anillos = poligono['coordinates']
    m2 = _area_anillo(anillos[0]) - sum(_area_anillo(a) for a in anillos[1:])
    return max(m2, 0.0) / 10_000


def centro(poligono):
    """Centroide del anillo exterior (en grados), útil cuando no se dio un punto."""
    anillo = poligono['coordinates'][0][:-1]
    a = cx = cy = 0.0
    n = len(anillo)
    for i in range(n):
        x1, y1 = anillo[i]
        x2, y2 = anillo[(i + 1) % n]
        f = x1 * y2 - x2 * y1
        a += f
        cx += (x1 + x2) * f
        cy += (y1 + y2) * f
    if abs(a) < 1e-18:
        return sum(p[1] for p in anillo) / n, sum(p[0] for p in anillo) / n
    a *= 0.5
    return cy / (6 * a), cx / (6 * a)   # (latitud, longitud)


def poligono_aproximado(latitud, longitud, hectareas):
    """Octágono centrado en el punto cuya área (sobre el elipsoide) es la declarada.

    Se ajusta el radio una vez con el área real calculada para que hectáreas y polígono
    coincidan (el frontend usa exactamente el mismo cálculo).
    """
    lados = 8
    area_m2 = float(hectareas) * 10_000
    lat, lon = float(latitud), float(longitud)
    lat_rad = math.radians(lat)

    def octagono(radio):
        anillo = []
        for i in range(lados):
            ang = (2 * math.pi * i) / lados
            norte, este = radio * math.sin(ang), radio * math.cos(ang)
            anillo.append([lon + este / (111_320 * max(math.cos(lat_rad), 0.01)), lat + norte / 110_574])
        anillo.append(list(anillo[0]))
        return anillo

    radio = math.sqrt(area_m2 / ((lados / 2) * math.sin((2 * math.pi) / lados)))
    anillo = octagono(radio)
    real = _area_anillo(anillo)
    if real > 0:
        anillo = octagono(radio * math.sqrt(area_m2 / real))
    return {'type': 'Polygon', 'coordinates': [anillo]}
