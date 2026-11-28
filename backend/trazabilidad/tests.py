import shutil
import tempfile
from datetime import date
from decimal import Decimal

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from rest_framework.test import APITestCase

from usuarios.models import Usuario
from . import geo, ledger
from .models import Certificacion, Finca, Lote, Movimiento, Producto, SolicitudCambioFinca

MEDIA_PRUEBAS = tempfile.mkdtemp()

# Cuadrado de ~100 m x ~100 m cerca de Buesaco, con coordenadas de 16 decimales
VERTICES = [
    [-77.1561234567890123, 1.3812345678901234],
    [-77.1552234567890123, 1.3812345678901234],
    [-77.1552234567890123, 1.3821345678901234],
    [-77.1561234567890123, 1.3821345678901234],
]


def poligono(vertices=VERTICES):
    return {'type': 'Polygon', 'coordinates': [vertices + [vertices[0]]]}


@override_settings(MEDIA_ROOT=MEDIA_PRUEBAS)
class BaseAPI(APITestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA_PRUEBAS, ignore_errors=True)

    def setUp(self):
        self.prod = Usuario.objects.create_user('maria', password='x12345678', rol='productor')
        self.otro = Usuario.objects.create_user('jose', password='x12345678', rol='productor')
        self.admin = Usuario.objects.create_user('laura', password='x12345678', rol='administrador')
        self.dist = Usuario.objects.create_user('andres', password='x12345678', rol='distribuidor')
        self.producto, _ = Producto.objects.get_or_create(nombre='Café', defaults={'categoria': 'cafe'})

    def como(self, usuario):
        self.client.force_authenticate(usuario)

    def crear_finca(self, **extra):
        datos = {'nombre': 'El Mirador', 'municipio': 'Buesaco', 'departamento': 'Nariño',
                 'area_hectareas': '2.5', 'latitud': '1.3833', 'longitud': '-77.15', **extra}
        self.como(self.prod)
        r = self.client.post('/api/fincas/', datos, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        return r.data


class CoordenadasYPoligonoTests(BaseAPI):
    def test_acepta_coordenadas_con_mas_de_12_decimales(self):
        d = self.crear_finca(latitud='1.383312345678901', longitud='-77.150012345678901')
        self.assertEqual(d['latitud'], '1.383312345678901')
        self.assertEqual(d['longitud'], '-77.150012345678901')

    def test_acepta_numero_json_con_muchos_decimales_y_coma(self):
        d = self.crear_finca(latitud=1.2136000000000124, longitud='-77,28123456789012')
        self.assertEqual(Decimal(d['latitud']), Decimal('1.213600000000012'))   # 16º decimal ajustado, no rechazado
        self.assertEqual(d['longitud'], '-77.28123456789012')

    def test_rechaza_coordenadas_fuera_de_rango(self):
        self.como(self.prod)
        r = self.client.post('/api/fincas/', {'nombre': 'X', 'municipio': 'Pasto', 'latitud': '95', 'longitud': '-77'}, format='json')
        self.assertEqual(r.status_code, 400)

    def test_poligono_medido_calcula_area_y_centro(self):
        d = self.crear_finca(latitud='', longitud='', area_hectareas='', poligono_geojson=poligono(), poligono_origen='medido')
        self.assertEqual(d['poligono_origen'], 'medido')
        # Los vértices se guardan con el mismo valor numérico recibido
        self.assertEqual(d['poligono_geojson']['coordinates'][0][0], [VERTICES[0][0], VERTICES[0][1]])
        self.assertEqual(len(d['poligono_geojson']['coordinates'][0]), 5)
        esperado = geo.area_hectareas(geo.normalizar_poligono(poligono()))
        self.assertAlmostEqual(float(d['area_hectareas']), round(esperado, 2), places=2)
        self.assertTrue(0.9 < esperado < 1.1)            # ~1 ha
        self.assertAlmostEqual(float(d['latitud']), 1.38168, places=4)
        self.assertAlmostEqual(float(d['longitud']), -77.15567, places=4)
        # Se recupera exactamente lo mismo al consultar
        r = self.client.get(f"/api/fincas/{d['id']}/")
        self.assertEqual(r.data['poligono_geojson'], d['poligono_geojson'])

    def test_poligono_acepta_feature_y_anillo_abierto(self):
        feature = {'type': 'Feature', 'properties': {}, 'geometry': {'type': 'Polygon', 'coordinates': [VERTICES]}}
        d = self.crear_finca(poligono_geojson=feature, poligono_origen='medido')
        anillo = d['poligono_geojson']['coordinates'][0]
        self.assertEqual(anillo[0], anillo[-1])

    def test_rechaza_poligono_que_se_cruza(self):
        moño = [VERTICES[0], VERTICES[2], VERTICES[1], VERTICES[3]]
        self.como(self.prod)
        r = self.client.post('/api/fincas/', {'nombre': 'X', 'municipio': 'Pasto',
                                              'poligono_geojson': poligono(moño), 'poligono_origen': 'medido'}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertIn('poligono_geojson', r.data)

    def test_sin_vertices_genera_octagono_coherente(self):
        d = self.crear_finca()
        self.assertEqual(d['poligono_origen'], 'aproximado')
        self.assertEqual(len(d['poligono_geojson']['coordinates'][0]), 9)
        area = geo.area_hectareas(d['poligono_geojson'])
        self.assertAlmostEqual(area, 2.5, delta=0.0001)

    def test_una_sola_coordenada_es_error(self):
        self.como(self.prod)
        r = self.client.post('/api/fincas/', {'nombre': 'X', 'municipio': 'Pasto', 'latitud': '1.2'}, format='json')
        self.assertEqual(r.status_code, 400)


class LoteConservaPoligonoTests(BaseAPI):
    def test_publicar_guarda_el_poligono_y_no_cambia_si_la_finca_cambia(self):
        d = self.crear_finca(poligono_geojson=poligono(), poligono_origen='medido')
        r = self.client.post('/api/lotes/', {'producto': self.producto.id, 'finca': d['id'], 'variedad': 'Castillo',
                                             'cantidad': '100', 'unidad': 'kg', 'fecha_cosecha': '2026-11-01'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        lote_id = r.data['id']
        r = self.client.post(f'/api/lotes/{lote_id}/publicar/')
        self.assertEqual(r.status_code, 200, r.data)
        detalle = self.client.get(f'/api/lotes/{lote_id}/').data
        self.assertEqual(detalle['origen_geo']['poligono_geojson'], d['poligono_geojson'])
        self.assertEqual(detalle['origen_geo']['area_hectareas'], d['area_hectareas'])

        # La finca cambia (solicitud aprobada) y el lote conserva su polígono de origen
        nuevo = [[x - 0.001, y] for x, y in VERTICES]
        r = self.client.post(f"/api/fincas/{d['id']}/solicitar-cambio/",
                             {'poligono_geojson': poligono(nuevo), 'poligono_origen': 'medido', 'motivo': 'Medición nueva GPS'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.como(self.admin)
        r = self.client.post(f"/api/admin/solicitudes-finca/{r.data['id']}/resolver/", {'decision': 'aprobar'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(Finca.objects.get(pk=d['id']).poligono_geojson['coordinates'][0][0], nuevo[0])

        self.como(self.prod)
        detalle2 = self.client.get(f'/api/lotes/{lote_id}/').data
        self.assertEqual(detalle2['origen_geo'], detalle['origen_geo'])
        # El sello del lote sigue íntegro
        self.assertTrue(ledger.verificar_lote(Lote.objects.get(pk=lote_id))['valida'])


class SolicitudesCambioFincaTests(BaseAPI):
    def setUp(self):
        super().setUp()
        self.finca = self.crear_finca()

    def test_productor_no_edita_ni_elimina_directamente(self):
        self.como(self.prod)
        self.assertEqual(self.client.patch(f"/api/fincas/{self.finca['id']}/", {'nombre': 'Otra'}, format='json').status_code, 403)
        self.assertEqual(self.client.put(f"/api/fincas/{self.finca['id']}/", {'nombre': 'Otra', 'municipio': 'Pasto'}, format='json').status_code, 403)
        self.assertEqual(self.client.delete(f"/api/fincas/{self.finca['id']}/").status_code, 403)
        self.assertEqual(Finca.objects.get(pk=self.finca['id']).nombre, 'El Mirador')

    def test_flujo_aprobacion(self):
        self.como(self.prod)
        url = f"/api/fincas/{self.finca['id']}/solicitar-cambio/"
        self.assertEqual(self.client.post(url, {'nombre': 'Nuevo'}, format='json').status_code, 400)   # sin motivo
        r = self.client.post(url, {'nombre': 'La Esperanza', 'area_hectareas': '3', 'motivo': 'Compré el lote vecino'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(set(r.data['cambios']), {'nombre', 'latitud', 'longitud', 'area_hectareas', 'poligono_geojson', 'poligono_origen'})
        self.assertEqual(r.data['valores_anteriores']['nombre'], 'El Mirador')
        sid = r.data['id']
        # Nada cambia hasta la aprobación
        self.assertEqual(Finca.objects.get(pk=self.finca['id']).nombre, 'El Mirador')
        # Una sola pendiente por finca
        self.assertEqual(self.client.post(url, {'nombre': 'Otra', 'motivo': 'otra vez'}, format='json').status_code, 409)
        self.assertTrue(self.client.get(f"/api/fincas/{self.finca['id']}/").data['solicitud_pendiente'])
        # Otro productor ni la ve ni puede pedir cambios en esa finca
        self.como(self.otro)
        self.assertEqual(self.client.post(url, {'nombre': 'Robada', 'motivo': 'intento'}, format='json').status_code, 404)
        self.assertEqual(self.client.get('/api/solicitudes-finca/').data['count'], 0)
        # Un productor no puede resolver
        self.como(self.prod)
        self.assertEqual(self.client.post(f'/api/admin/solicitudes-finca/{sid}/resolver/', {'decision': 'aprobar'}, format='json').status_code, 403)
        # El administrador aprueba
        self.como(self.admin)
        pendientes = self.client.get('/api/admin/solicitudes-finca/').data
        self.assertEqual(len(pendientes), 1)
        r = self.client.post(f'/api/admin/solicitudes-finca/{sid}/resolver/', {'decision': 'aprobar'}, format='json')
        self.assertEqual(r.status_code, 200, r.data)
        f = Finca.objects.get(pk=self.finca['id'])
        self.assertEqual((f.nombre, f.area_hectareas), ('La Esperanza', Decimal('3.00')))
        self.assertAlmostEqual(geo.area_hectareas(f.poligono_geojson), 3, delta=0.01)   # área y polígono coherentes
        self.assertEqual(self.client.post(f'/api/admin/solicitudes-finca/{sid}/resolver/', {'decision': 'aprobar'}, format='json').status_code, 409)

    def test_rechazo_y_cancelacion(self):
        self.como(self.prod)
        url = f"/api/fincas/{self.finca['id']}/solicitar-cambio/"
        sid = self.client.post(url, {'nombre': 'A', 'motivo': 'error de digitación'}, format='json').data['id']
        self.como(self.admin)
        r = self.client.post(f'/api/admin/solicitudes-finca/{sid}/resolver/', {'decision': 'rechazar', 'nota': 'Adjunta escritura'}, format='json')
        self.assertEqual(r.data['estado'], 'rechazada')
        self.assertEqual(Finca.objects.get(pk=self.finca['id']).nombre, 'El Mirador')
        self.como(self.prod)
        sid = self.client.post(url, {'nombre': 'B', 'motivo': 'error de digitación'}, format='json').data['id']
        r = self.client.post(f'/api/solicitudes-finca/{sid}/cancelar/')
        self.assertEqual(r.data['estado'], 'cancelada')

    def test_no_aplica_si_la_finca_cambio_despues(self):
        self.como(self.prod)
        sid = self.client.post(f"/api/fincas/{self.finca['id']}/solicitar-cambio/",
                               {'nombre': 'A', 'motivo': 'cambio de nombre'}, format='json').data['id']
        Finca.objects.filter(pk=self.finca['id']).update(nombre='Cambiada por admin')
        self.como(self.admin)
        r = self.client.post(f'/api/admin/solicitudes-finca/{sid}/resolver/', {'decision': 'aprobar'}, format='json')
        self.assertEqual(r.status_code, 409)

    def test_sin_diferencias_no_crea_solicitud(self):
        self.como(self.prod)
        r = self.client.post(f"/api/fincas/{self.finca['id']}/solicitar-cambio/",
                             {'nombre': 'El Mirador', 'latitud': '1.3833', 'longitud': '-77.15', 'area_hectareas': '2.5',
                              'poligono_origen': 'aproximado', 'motivo': 'nada nuevo'}, format='json')
        self.assertEqual(r.status_code, 400)
        self.assertFalse(SolicitudCambioFinca.objects.exists())


class MovimientosYDocumentosTests(BaseAPI):
    def setUp(self):
        super().setUp()
        f = self.crear_finca()
        self.finca = Finca.objects.get(pk=f['id'])
        self.lote = Lote.objects.create(finca=self.finca, producto=self.producto, productor=self.prod,
                                        cantidad=10, fecha_cosecha=date(2026, 11, 1))
        self.client.post(f'/api/lotes/{self.lote.id}/publicar/')
        self.lote.refresh_from_db()
        finca_otro = Finca.objects.create(productor=self.otro, nombre='Ajena', municipio='Pasto')
        self.lote_otro = Lote.objects.create(finca=finca_otro, producto=self.producto, productor=self.otro,
                                             cantidad=5, fecha_cosecha=date(2026, 11, 1), estado='publicado')

    def test_movimientos_del_productor(self):
        self.como(self.prod)
        r = self.client.post('/api/movimientos/', {'lote': self.lote.id, 'tipo': 'beneficio', 'descripcion': 'Secado'}, format='json')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(self.client.post('/api/movimientos/', {'lote': self.lote_otro.id, 'tipo': 'beneficio'}, format='json').status_code, 403)
        r = self.client.get('/api/movimientos/?tipo=beneficio')
        self.assertEqual(r.data['count'], 1)
        self.assertEqual(r.data['results'][0]['lote_codigo'], self.lote.codigo)
        self.como(self.otro)
        self.assertEqual(self.client.get('/api/movimientos/').data['count'], 0)

    def test_documentos_del_productor(self):
        self.como(self.prod)
        pdf = SimpleUploadedFile('cert.pdf', b'%PDF-1.4 prueba', content_type='application/pdf')
        r = self.client.post('/api/certificaciones/', {'finca': self.finca.id, 'tipo': 'organica', 'numero_certificado': 'ORG-1',
                                                       'documento': pdf}, format='multipart')
        self.assertEqual(r.status_code, 201, r.data)
        self.assertTrue(r.data['tiene_documento'])
        self.assertNotIn('documento', r.data)          # la ruta del archivo no se expone
        cid = r.data['id']
        r = self.client.get(f'/api/certificaciones/{cid}/descargar/')
        self.assertEqual(r.status_code, 200)
        self.assertEqual(b''.join(r.streaming_content), b'%PDF-1.4 prueba')
        # No puede asociarlo a lotes o fincas ajenas
        r = self.client.post('/api/certificaciones/', {'lote': self.lote_otro.id, 'tipo': 'otra'}, format='multipart')
        self.assertEqual(r.status_code, 400)
        # Formato no permitido
        exe = SimpleUploadedFile('virus.exe', b'MZ', content_type='application/octet-stream')
        r = self.client.post('/api/certificaciones/', {'finca': self.finca.id, 'tipo': 'otra', 'documento': exe}, format='multipart')
        self.assertEqual(r.status_code, 400)
        # Otro productor no lo ve ni lo descarga
        self.como(self.otro)
        self.assertEqual(self.client.get('/api/certificaciones/').data['count'], 0)
        self.assertEqual(self.client.get(f'/api/certificaciones/{cid}/descargar/').status_code, 404)
        self.assertEqual(self.client.delete(f'/api/certificaciones/{cid}/').status_code, 404)
        # Un distribuidor no sube documentos
        self.como(self.dist)
        r = self.client.post('/api/certificaciones/', {'finca': self.finca.id, 'tipo': 'otra'}, format='multipart')
        self.assertEqual(r.status_code, 403)
        # El dueño puede eliminarlo
        self.como(self.prod)
        self.assertEqual(self.client.delete(f'/api/certificaciones/{cid}/').status_code, 204)
        self.assertFalse(Certificacion.objects.exists())

    def test_vista_publica_sigue_igual(self):
        Certificacion.objects.create(lote=self.lote, tipo='organica', entidad_certificadora='ICA')
        self.client.force_authenticate(None)
        r = self.client.get(f'/api/publico/trazabilidad/{self.lote.codigo}/')
        self.assertEqual(r.status_code, 200)
        self.assertNotIn('documento', r.data['certificaciones'][0])
        self.assertNotIn('latitud', r.data['finca'])
