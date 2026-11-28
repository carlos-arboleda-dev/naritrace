import { Component, ChangeDetectorRef, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators, FormGroup, AbstractControl, ValidationErrors } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService, Finca, SolicitudCambioFinca } from '../../services/api';
import { FincaMapaComponent } from '../finca-mapa/finca-mapa';
import { LecturaVertices, PoligonoGeo, areaHectareas, comoPoligono, leerVertices, poligonoAproximado, textoANumero, verticesATexto } from '../finca-mapa/finca-geo';
import { MUNICIPIOS_NARINO } from '../../data/municipios-narino';

/** Coordenada escrita como texto (sin pasar por número para no perder decimales). */
function coordenada(limite: number) {
  return (c: AbstractControl): ValidationErrors | null => {
    const v = String(c.value ?? '').trim();
    if (!v) return null;
    if (!/^-?\d{1,3}([.,]\d+)?$/.test(v)) return { formato: true };
    return Math.abs(textoANumero(v)) > limite ? { rango: true } : null;
  };
}

/**
 * Registro de finca y, con /fincas/:id/editar, solicitud de cambio de una finca existente.
 * El productor no modifica la finca directamente: el cambio queda pendiente hasta que
 * un administrador lo aprueba.
 */
@Component({
  selector: 'app-crear-finca',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, FincaMapaComponent],
  templateUrl: './crear-finca.html',
  styleUrl: './crear-finca.css'
})
export class CrearFincaComponent implements OnInit {
  readonly municipios = MUNICIPIOS_NARINO;

  form: FormGroup;
  enviando = false;
  error = '';
  exito = '';

  /** Modo edición (solicitud de cambio) */
  fincaId: number | null = null;
  finca: Finca | null = null;
  solicitudes: SolicitudCambioFinca[] = [];
  cargando = false;

  constructor(
    private fb: FormBuilder,
    private api: ApiService,
    private router: Router,
    private route: ActivatedRoute,
    private cdr: ChangeDetectorRef
  ) {
    this.form = this.fb.group({
      nombre: ['', Validators.required],
      municipio: ['', Validators.required],
      vereda: [''],
      departamento: ['Nariño', Validators.required],
      area_hectareas: ['', [Validators.required, Validators.min(0)]],
      latitud: ['', coordenada(90)],
      longitud: ['', coordenada(180)],
      modo_poligono: ['aproximado'],
      vertices: [''],
      motivo: [''],
    });
    // Con linderos medidos el área sale del polígono (no se escribe a mano)
    this.form.valueChanges.subscribe(() => { this.actualizarVista(); this.sincronizarArea(); });
  }

  get esSolicitud() { return this.fincaId !== null; }
  get medido() { return this.form.value.modo_poligono === 'medido'; }
  get pendiente() { return this.solicitudes.find(s => s.estado === 'pendiente') ?? null; }

  /** Lectura de los vértices, polígono de vista previa (el mismo que se guardará) y área calculada.
   *  Se recalculan solo cuando cambia el formulario. */
  lectura: LecturaVertices = { poligono: null, error: '', invertido: false };
  poligonoVista: PoligonoGeo | null = null;
  areaCalculada: number | null = null;

  private actualizarVista() {
    const v = this.form.getRawValue();
    this.lectura = leerVertices(v.vertices ?? '');
    this.areaCalculada = this.medido && this.lectura.poligono ? areaHectareas(this.lectura.poligono) : null;
    if (this.medido) {
      this.poligonoVista = this.lectura.poligono;
    } else {
      const a = textoANumero(v.area_hectareas);
      const okCoords = v.latitud && v.longitud && !this.form.get('latitud')!.errors && !this.form.get('longitud')!.errors;
      this.poligonoVista = okCoords && a > 0 ? poligonoAproximado(textoANumero(v.latitud), textoANumero(v.longitud), a) : null;
    }
  }

  ngOnInit() {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    if (!id) return;
    this.fincaId = id;
    this.form.get('motivo')!.setValidators([Validators.required, Validators.minLength(5)]);
    this.cargando = true;
    this.api.getFinca(id).subscribe({
      next: f => {
        this.finca = f;
        const pol = comoPoligono(f.poligono_geojson);
        const medido = f.poligono_origen === 'medido' && !!pol;
        this.form.patchValue({
          nombre: f.nombre, municipio: f.municipio, vereda: f.vereda ?? '', departamento: f.departamento ?? 'Nariño',
          area_hectareas: f.area_hectareas ?? '', latitud: f.latitud ?? '', longitud: f.longitud ?? '',
          modo_poligono: medido ? 'medido' : 'aproximado', vertices: medido && pol ? verticesATexto(pol) : '',
        });
        this.cargando = false;
        this.cdr.detectChanges();
      },
      error: () => { this.error = 'No pudimos cargar la finca.'; this.cargando = false; this.cdr.detectChanges(); }
    });
    this.cargarSolicitudes();
  }

  private cargarSolicitudes() {
    if (!this.fincaId) return;
    this.api.getSolicitudesFinca(this.fincaId).subscribe({
      next: s => { this.solicitudes = s; this.cdr.detectChanges(); },
      error: () => {}
    });
  }

  private sincronizarArea() {
    const area = this.form.get('area_hectareas')!;
    if (this.medido) {
      const a = this.areaCalculada;
      area.setValue(a !== null ? a.toFixed(2) : '', { emitEvent: false });
      area.disable({ emitEvent: false });
    } else if (area.disabled) {
      area.enable({ emitEvent: false });
    }
  }

  /** Carga un archivo .geojson/.json/.txt con los vértices. */
  leerArchivo(evento: Event) {
    const archivo = (evento.target as HTMLInputElement).files?.[0];
    if (!archivo) return;
    archivo.text().then(t => {
      this.form.patchValue({ modo_poligono: 'medido', vertices: t.trim() });
      this.cdr.detectChanges();
    });
  }

  private texto(v: unknown): string | null {
    const t = String(v ?? '').trim().replace(',', '.');
    return t === '' ? null : t;
  }

  onSubmit() {
    this.actualizarVista();
    this.error = ''; this.exito = '';
    if (this.form.invalid) {
      Object.keys(this.form.controls).forEach(key => this.form.get(key)?.markAsTouched());
      if (this.form.get('latitud')!.errors || this.form.get('longitud')!.errors) {
        this.error = 'Revisa las coordenadas: usa números decimales (ej. 1.213612345678901) dentro del rango permitido.';
      }
      return;
    }
    const v = this.form.getRawValue();
    const latitud = this.texto(v.latitud), longitud = this.texto(v.longitud);
    if ((latitud === null) !== (longitud === null)) {
      this.error = 'Ingresa latitud y longitud juntas, o deja ambas vacías.';
      return;
    }

    let poligono: any = null;
    if (this.medido) {
      const l = this.lectura;
      if (!l.poligono) { this.error = l.error || 'Ingresa los vértices del polígono.'; return; }
      poligono = l.poligono;
    } else if (latitud !== null && Number(v.area_hectareas) > 0) {
      poligono = poligonoAproximado(Number(latitud), Number(longitud), Number(v.area_hectareas));
    }

    // Las coordenadas viajan como texto para no recortar ni alterar los decimales
    const payload: any = {
      nombre: v.nombre, municipio: v.municipio, vereda: v.vereda, departamento: v.departamento,
      area_hectareas: this.medido ? null : (this.texto(v.area_hectareas)),
      latitud, longitud,
      poligono_geojson: poligono,
      poligono_origen: poligono ? v.modo_poligono : '',
    };

    this.enviando = true;
    if (this.esSolicitud) {
      delete payload.departamento;
      payload.motivo = v.motivo;
      this.api.solicitarCambioFinca(this.fincaId!, payload).subscribe({
        next: () => {
          this.enviando = false;
          this.exito = 'Solicitud enviada. Un administrador revisará el cambio; mientras tanto la finca conserva sus datos actuales.';
          this.form.patchValue({ motivo: '' });
          this.form.get('motivo')!.markAsUntouched();
          this.cargarSolicitudes();
          this.cdr.detectChanges();
        },
        error: err => this.mostrarError(err, 'No pudimos enviar la solicitud.')
      });
      return;
    }

    this.api.crearFinca(payload).subscribe({
      next: () => this.router.navigate(['/dashboard/fincas']),
      error: err => this.mostrarError(err, 'Error al crear la finca. Revisa los datos.')
    });
  }

  cancelarSolicitud(s: SolicitudCambioFinca) {
    this.api.cancelarSolicitudFinca(s.id).subscribe({
      next: () => this.cargarSolicitudes(),
      error: err => this.mostrarError(err, 'No se pudo cancelar la solicitud.')
    });
  }

  private mostrarError(err: any, defecto: string) {
    console.error(err);
    const d = err?.error ?? {};
    const primero = (x: any) => Array.isArray(x) ? x[0] : x;
    this.error = d.error ?? primero(d.detail) ?? primero(d.poligono_geojson) ?? primero(d.latitud) ?? primero(d.longitud)
      ?? primero(d.area_hectareas) ?? primero(d.motivo) ?? primero(d.nombre) ?? defecto;
    this.enviando = false;
    this.cdr.detectChanges();
  }

  /** Valor legible de un campo en el historial de solicitudes. */
  valor(campo: string, v: any): string {
    if (v === null || v === undefined || v === '') return '—';
    if (campo === 'poligono_geojson') {
      const p = comoPoligono(v);
      return p ? `${p.coordinates[0].length - 1} vértices` : '—';
    }
    if (campo === 'poligono_origen') return v === 'medido' ? 'Linderos medidos' : 'Aproximado';
    if (campo === 'area_hectareas') return `${v} ha`;
    return String(v);
  }
}
