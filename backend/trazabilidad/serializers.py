import os
from decimal import Decimal, ROUND_HALF_EVEN, InvalidOperation

from rest_framework import serializers
from . import geo
from .models import Producto, Finca, Lote, Movimiento, Certificacion, SolicitudCambioFinca
from usuarios.models import Usuario


# ============================================
# PRODUCTO
# ============================================
class ProductoSerializer(serializers.ModelSerializer):
    categoria_display = serializers.CharField(
        source='get_categoria_display', read_only=True
    )

    class Meta:
        model = Producto
        fields = [
            'id', 'nombre', 'categoria', 'categoria_display',
            'descripcion', 'unidad_medida', 'activo', 'fecha_creacion'
        ]
        read_only_fields = ['fecha_creacion']


# ============================================
# FINCA
# ============================================
class CoordenadaField(serializers.DecimalField):
    """Latitud/longitud sin el límite de 12 decimales.

    - Acepta texto o número, con punto o coma decimal, y cualquier cantidad de decimales.
    - Solo si llegan más de 15 decimales (menos de un nanómetro) se ajustan al decimal 15
      en lugar de rechazar el dato.
    - Se devuelve sin ceros de relleno ("1.3833" y no "1.383300000000000").
    """

    def __init__(self, limite, **kwargs):
        kwargs.setdefault('required', False)
        kwargs.setdefault('allow_null', True)
        super().__init__(max_digits=20, decimal_places=15,
                         min_value=Decimal(-limite), max_value=Decimal(limite), **kwargs)

    def to_internal_value(self, data):
        if isinstance(data, str):
            data = data.strip().replace(',', '.')
            if data == '':
                return None
        if isinstance(data, float):
            data = repr(data)           # repr() conserva todos los dígitos del número recibido
        return super().to_internal_value(data)

    def validate_precision(self, value):
        try:
            if value.as_tuple().exponent < -self.decimal_places:
                value = value.quantize(Decimal(1).scaleb(-self.decimal_places), rounding=ROUND_HALF_EVEN)
        except InvalidOperation:
            self.fail('invalid')
        return super().validate_precision(value)

    def to_representation(self, value):
        texto = super().to_representation(value)
        if isinstance(texto, str) and '.' in texto:
            texto = texto.rstrip('0').rstrip('.')
        return texto


CAMPOS_GEO = ('latitud', 'longitud', 'area_hectareas', 'poligono_geojson', 'poligono_origen')


class FincaSerializer(serializers.ModelSerializer):
    productor_nombre = serializers.CharField(
        source='productor.username', read_only=True
    )
    total_lotes = serializers.IntegerField(
        source='lotes.count', read_only=True
    )
    latitud = CoordenadaField(90)
    longitud = CoordenadaField(180)
    solicitud_pendiente = serializers.SerializerMethodField()

    class Meta:
        model = Finca
        fields = [
            'id', 'productor', 'productor_nombre', 'nombre',
            'municipio', 'vereda', 'departamento',
            'latitud', 'longitud', 'area_hectareas', 'poligono_geojson', 'poligono_origen',
            'activa', 'fecha_registro', 'total_lotes', 'solicitud_pendiente'
        ]
        read_only_fields = ['productor', 'fecha_registro']

    def get_solicitud_pendiente(self, obj):
        s = obj.solicitudes_cambio.filter(estado='pendiente').first() if obj.pk else None
        return {'id': s.id, 'fecha': s.fecha_solicitud} if s else None

    def validate_area_hectareas(self, valor):
        if valor is not None and valor < 0:
            raise serializers.ValidationError('El área no puede ser negativa.')
        return valor

    def validate(self, attrs):
        """Mantiene coherentes el punto, el área y el polígono.

        - Polígono medido (vértices): se valida, el área se calcula desde el polígono
          y, si falta el punto, se usa el centro del polígono.
        - Sin vértices: el polígono es el octágono aproximado a partir del punto y las hectáreas,
          y se recalcula en el servidor cada vez que cambian.
        """
        attrs = super().validate(attrs)
        if not any(k in attrs for k in CAMPOS_GEO):
            return attrs                       # p. ej. solo cambió el nombre

        inst = self.instance

        def actual(campo):
            return attrs[campo] if campo in attrs else (getattr(inst, campo) if inst else None)

        lat, lon = actual('latitud'), actual('longitud')
        if (lat is None) != (lon is None):
            raise serializers.ValidationError({'latitud': 'Ingresa latitud y longitud juntas, o deja ambas vacías.'})

        if 'poligono_origen' in attrs:
            origen = attrs['poligono_origen']
        elif attrs.get('poligono_geojson'):
            origen = 'medido'                  # llegaron vértices sin indicar el origen
        else:
            origen = (inst.poligono_origen if inst else '') or 'aproximado'

        poligono = actual('poligono_geojson')
        if origen == 'medido':
            if not poligono:
                raise serializers.ValidationError({'poligono_geojson': 'Ingresa los vértices del polígono.'})
            try:
                poligono = geo.normalizar_poligono(poligono)
            except geo.PoligonoInvalido as e:
                raise serializers.ValidationError({'poligono_geojson': str(e)})
            hectareas = geo.area_hectareas(poligono)
            if hectareas < 0.0001:
                raise serializers.ValidationError({'poligono_geojson': 'El polígono no encierra ningún área.'})
            attrs['poligono_geojson'] = poligono
            attrs['area_hectareas'] = Decimal(str(round(hectareas, 2)))
            if lat is None:
                c_lat, c_lon = geo.centro(poligono)
                attrs['latitud'] = self.fields['latitud'].to_internal_value(repr(c_lat))
                attrs['longitud'] = self.fields['longitud'].to_internal_value(repr(c_lon))
            attrs['poligono_origen'] = 'medido'
        else:
            area = actual('area_hectareas')
            if lat is not None and area:
                attrs['poligono_geojson'] = geo.poligono_aproximado(lat, lon, area)
                attrs['poligono_origen'] = 'aproximado'
            else:
                attrs['poligono_geojson'] = None
                attrs['poligono_origen'] = ''
        return attrs


def instantanea_geo(finca):
    """Copia de la ubicación de la finca que queda guardada en el lote al publicarlo."""
    datos = FincaSerializer(finca).data
    return {k: datos[k] for k in ('nombre', 'municipio', 'vereda', 'departamento', *CAMPOS_GEO)}


CAMPOS_SOLICITABLES = ('nombre', 'municipio', 'vereda', *CAMPOS_GEO)
ETIQUETAS_CAMPOS = {
    'nombre': 'Nombre', 'municipio': 'Municipio', 'vereda': 'Vereda',
    'latitud': 'Latitud', 'longitud': 'Longitud', 'area_hectareas': 'Hectáreas',
    'poligono_geojson': 'Polígono', 'poligono_origen': 'Tipo de polígono',
}


class SolicitudCambioFincaSerializer(serializers.ModelSerializer):
    finca_nombre = serializers.CharField(source='finca.nombre', read_only=True)
    finca_municipio = serializers.CharField(source='finca.municipio', read_only=True)
    solicitante_nombre = serializers.SerializerMethodField()
    revisada_por_nombre = serializers.SerializerMethodField()
    estado_display = serializers.CharField(source='get_estado_display', read_only=True)
    campos = serializers.SerializerMethodField()

    class Meta:
        model = SolicitudCambioFinca
        fields = [
            'id', 'finca', 'finca_nombre', 'finca_municipio', 'solicitante_nombre',
            'cambios', 'valores_anteriores', 'campos', 'motivo', 'estado', 'estado_display',
            'nota_admin', 'revisada_por_nombre', 'fecha_solicitud', 'fecha_resolucion',
        ]
        read_only_fields = fields

    def get_solicitante_nombre(self, obj):
        return obj.solicitante.nombre_completo if obj.solicitante else ''

    def get_revisada_por_nombre(self, obj):
        return obj.revisada_por.nombre_completo if obj.revisada_por else ''

    def get_campos(self, obj):
        """Lista legible de lo que cambia: [{campo, etiqueta, antes, despues}].
        (En `cambios` el punto, el área y el polígono viajan juntos; aquí solo se listan los que cambian.)"""
        return [{'campo': k, 'etiqueta': ETIQUETAS_CAMPOS.get(k, k),
                 'antes': obj.valores_anteriores.get(k), 'despues': v}
                for k, v in obj.cambios.items() if obj.valores_anteriores.get(k) != v]


# ============================================
# MOVIMIENTO
# ============================================
class MovimientoSerializer(serializers.ModelSerializer):
    tipo_display = serializers.CharField(
        source='get_tipo_display', read_only=True
    )
    actor_nombre = serializers.CharField(
        source='actor.username', read_only=True
    )

    lote_codigo = serializers.CharField(source='lote.codigo', read_only=True)
    producto_nombre = serializers.CharField(source='lote.producto.nombre', read_only=True)

    class Meta:
        model = Movimiento
        fields = [
            'id', 'lote', 'lote_codigo', 'producto_nombre', 'tipo', 'tipo_display',
            'actor', 'actor_nombre', 'origen', 'destino',
            'descripcion', 'latitud', 'longitud',
            'hash_blockchain', 'fecha'
        ]
        read_only_fields = ['actor', 'fecha', 'hash_blockchain']


# ============================================
# CERTIFICACIÓN
# ============================================
EXTENSIONES_DOCUMENTO = ('.pdf', '.jpg', '.jpeg', '.png')
TAMANO_MAX_DOCUMENTO = 10 * 1024 * 1024     # 10 MB


class CertificacionSerializer(serializers.ModelSerializer):
    tipo_display = serializers.CharField(
        source='get_tipo_display', read_only=True
    )
    # El archivo es privado: se sube aquí pero se descarga por /certificaciones/<id>/descargar/
    documento = serializers.FileField(write_only=True, required=False, allow_null=True)
    tiene_documento = serializers.SerializerMethodField()
    finca_nombre = serializers.CharField(source='finca.nombre', read_only=True, default='')
    lote_codigo = serializers.CharField(source='lote.codigo', read_only=True, default='')

    class Meta:
        model = Certificacion
        fields = [
            'id', 'finca', 'finca_nombre', 'lote', 'lote_codigo', 'tipo', 'tipo_display',
            'entidad_certificadora', 'numero_certificado',
            'fecha_emision', 'fecha_vencimiento',
            'documento', 'tiene_documento', 'activa'
        ]

    def get_tiene_documento(self, obj):
        return bool(obj.documento)

    def validate_documento(self, archivo):
        if not archivo:
            return archivo
        if os.path.splitext(archivo.name)[1].lower() not in EXTENSIONES_DOCUMENTO:
            raise serializers.ValidationError('Formato no permitido. Sube un PDF, JPG o PNG.')
        if archivo.size > TAMANO_MAX_DOCUMENTO:
            raise serializers.ValidationError('El archivo supera los 10 MB.')
        return archivo

    def validate(self, attrs):
        attrs = super().validate(attrs)
        inst = self.instance
        finca = attrs.get('finca', inst.finca if inst else None)
        lote = attrs.get('lote', inst.lote if inst else None)
        emision = attrs.get('fecha_emision', inst.fecha_emision if inst else None)
        vence = attrs.get('fecha_vencimiento', inst.fecha_vencimiento if inst else None)
        if not finca and not lote:
            raise serializers.ValidationError({'finca': 'Asocia el documento a una finca o a un lote.'})
        if finca and lote and lote.finca_id != finca.id:
            raise serializers.ValidationError({'lote': 'Ese lote no pertenece a la finca seleccionada.'})
        if emision and vence and vence < emision:
            raise serializers.ValidationError({'fecha_vencimiento': 'El vencimiento no puede ser anterior a la emisión.'})

        request = self.context.get('request')
        user = getattr(request, 'user', None)
        if user and getattr(user, 'rol', None) == 'productor':
            if finca and finca.productor_id != user.id:
                raise serializers.ValidationError({'finca': 'Esa finca no pertenece a tu cuenta.'})
            if lote and lote.productor_id != user.id:
                raise serializers.ValidationError({'lote': 'Ese lote no pertenece a tu cuenta.'})
        return attrs


# ============================================
# LOTE (con anidamiento)
# ============================================
class LoteListSerializer(serializers.ModelSerializer):
    """Versión resumida para listas"""
    producto_nombre = serializers.CharField(
        source='producto.nombre', read_only=True
    )
    productor_nombre = serializers.CharField(
        source='productor.username', read_only=True
    )
    finca_nombre = serializers.CharField(
        source='finca.nombre', read_only=True
    )
    estado_display = serializers.CharField(
        source='get_estado_display', read_only=True
    )
    total_movimientos = serializers.IntegerField(
        source='movimientos.count', read_only=True
    )

    class Meta:
        model = Lote
        fields = [
            'id', 'codigo', 'producto', 'producto_nombre',
            'productor', 'productor_nombre', 'finca', 'finca_nombre',
            'variedad', 'cantidad', 'unidad', 'fecha_cosecha',
            'proceso', 'notas_produccion',
            'estado', 'estado_display', 'total_movimientos',
            'fecha_creacion'
        ]
        # El estado solo cambia con la acción /publicar/, nunca por edición directa
        read_only_fields = ['productor', 'codigo', 'estado', 'fecha_creacion']

    def validate_finca(self, finca):
        request = self.context.get('request')
        user = getattr(request, 'user', None)
        if user and user.is_authenticated and getattr(user, 'rol', None) == 'productor' \
                and finca.productor_id != user.id:
            raise serializers.ValidationError('Esa finca no pertenece a tu cuenta.')
        return finca


class LoteDetailSerializer(serializers.ModelSerializer):
    """Versión completa con movimientos y certificaciones anidados"""
    producto = ProductoSerializer(read_only=True)
    finca = FincaSerializer(read_only=True)
    productor_nombre = serializers.CharField(
        source='productor.username', read_only=True
    )
    estado_display = serializers.CharField(
        source='get_estado_display', read_only=True
    )
    movimientos = MovimientoSerializer(many=True, read_only=True)
    certificaciones = CertificacionSerializer(many=True, read_only=True)

    class Meta:
        model = Lote
        fields = [
            'id', 'codigo', 'uuid',
            'producto', 'finca', 'productor', 'productor_nombre',
            'variedad', 'cantidad', 'unidad', 'fecha_cosecha',
            'proceso', 'notas_produccion',
            'estado', 'estado_display',
            'qr_codigo', 'hash_blockchain',
            'fecha_creacion', 'fecha_publicacion', 'origen_geo',
            'movimientos', 'certificaciones'
        ]
        read_only_fields = [
            'codigo', 'uuid', 'qr_codigo',
            'hash_blockchain', 'fecha_creacion', 'origen_geo'
        ]


# ============================================
# TRAZABILIDAD PÚBLICA (lo que ve el cliente al escanear QR)
# ============================================
class CertificacionPublicaSerializer(serializers.ModelSerializer):
    """Certificación sin el archivo adjunto (los documentos son privados)."""
    tipo_display = serializers.CharField(source='get_tipo_display', read_only=True)

    class Meta:
        model = Certificacion
        fields = [
            'id', 'finca', 'lote', 'tipo', 'tipo_display',
            'entidad_certificadora', 'numero_certificado',
            'fecha_emision', 'fecha_vencimiento', 'activa'
        ]


class TrazabilidadPublicaSerializer(serializers.ModelSerializer):
    """
    Información pública que se muestra al escanear un QR.
    No requiere autenticación.
    """
    producto = ProductoSerializer(read_only=True)
    productor = serializers.SerializerMethodField()
    finca = serializers.SerializerMethodField()
    linea_tiempo = serializers.SerializerMethodField()
    certificaciones = CertificacionPublicaSerializer(many=True, read_only=True)

    class Meta:
        model = Lote
        fields = [
            'codigo', 'producto', 'variedad', 'cantidad', 'unidad',
            'fecha_cosecha', 'proceso', 'notas_produccion',
            'productor', 'finca', 'linea_tiempo', 'certificaciones',
            'fecha_publicacion', 'hash_blockchain'
        ]

    def get_productor(self, obj):
        return {
            'nombre': f"{obj.productor.first_name} {obj.productor.last_name}".strip() or obj.productor.username,
            'municipio': obj.productor.municipio,
            'verificado': obj.productor.verificado,
        }

    def get_finca(self, obj):
        return {
            'nombre': obj.finca.nombre,
            'municipio': obj.finca.municipio,
            'vereda': obj.finca.vereda,
            'departamento': obj.finca.departamento,
            # Las coordenadas exactas son privadas: no se publican.
        }

    def get_linea_tiempo(self, obj):
        movimientos = obj.movimientos.all().order_by('fecha')
        return [
            {
                'tipo': m.get_tipo_display(),
                'actor': m.actor.username,
                'origen': m.origen,
                'destino': m.destino,
                'descripcion': m.descripcion,
                'fecha': m.fecha,
                'latitud': str(m.latitud) if m.latitud else None,
                'longitud': str(m.longitud) if m.longitud else None,
            }
            for m in movimientos
        ]