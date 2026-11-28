import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { ApiService, Documento, Finca, Lote } from '../../services/api';
import { IconComponent } from '../icon/icon';

export const TIPOS_DOCUMENTO = [
  { v: 'organica', t: 'Orgánica' }, { v: 'comercio_justo', t: 'Comercio Justo' },
  { v: 'rainforest', t: 'Rainforest Alliance' }, { v: 'utz', t: 'UTZ Certified' },
  { v: 'libre_deforestacion', t: 'Libre de deforestación' }, { v: 'otra', t: 'Otro documento' },
];
const EXTENSIONES = ['.pdf', '.jpg', '.jpeg', '.png'];
const MAX_MB = 10;

/** Documentos y certificaciones del productor, asociados a sus fincas o lotes. Los archivos son privados. */
@Component({
  selector: 'app-documentos',
  standalone: true,
  imports: [ReactiveFormsModule, IconComponent],
  templateUrl: './documentos.html',
  styleUrl: './documentos.css'
})
export class DocumentosComponent implements OnInit {
  private api = inject(ApiService);
  private fb = inject(FormBuilder);

  readonly tipos = TIPOS_DOCUMENTO;
  filas = signal<Documento[]>([]);
  fincas = signal<Finca[]>([]);
  lotes = signal<Lote[]>([]);
  cargando = signal(true);
  guardando = signal(false);
  ocupado = signal<number | null>(null);
  error = signal('');
  mensaje = signal('');
  archivo = signal<File | null>(null);
  pagina = signal(1);
  total = signal(0);
  porPagina = 20;
  totalPaginas = computed(() => Math.max(Math.ceil(this.total() / this.porPagina), 1));

  form = this.fb.group({
    asociar: ['finca' as 'finca' | 'lote'],
    finca: [''],
    lote: [''],
    tipo: ['otra', Validators.required],
    entidad_certificadora: ['', Validators.maxLength(150)],
    numero_certificado: ['', Validators.maxLength(100)],
    fecha_emision: [''],
    fecha_vencimiento: [''],
  });

  ngOnInit() {
    this.api.getFincas().subscribe({
      next: (r: any) => {
        const lista: Finca[] = r.results ?? r;
        this.fincas.set(lista);
        if (lista.length === 1) this.form.patchValue({ finca: String(lista[0].id) });
      },
      error: () => {}
    });
    this.api.getLotesPagina({ page_size: 500 }).subscribe({ next: r => this.lotes.set(r.results.filter(l => l.codigo)), error: () => {} });
    this.cargar();
  }

  cargar() {
    this.cargando.set(true);
    this.api.getDocumentos({ page: this.pagina(), page_size: this.porPagina }).subscribe({
      next: r => { this.filas.set(r.results); this.total.set(r.count); this.cargando.set(false); },
      error: () => { this.error.set('No pudimos cargar los documentos.'); this.cargando.set(false); }
    });
  }

  irA(n: number) { if (n >= 1 && n <= this.totalPaginas()) { this.pagina.set(n); this.cargar(); } }

  elegirArchivo(evento: Event) {
    this.error.set('');
    const input = evento.target as HTMLInputElement;
    const f = input.files?.[0] ?? null;
    if (f) {
      const ext = f.name.slice(f.name.lastIndexOf('.')).toLowerCase();
      if (!EXTENSIONES.includes(ext)) { this.error.set('Formato no permitido. Sube un PDF, JPG o PNG.'); input.value = ''; this.archivo.set(null); return; }
      if (f.size > MAX_MB * 1024 * 1024) { this.error.set(`El archivo supera los ${MAX_MB} MB.`); input.value = ''; this.archivo.set(null); return; }
    }
    this.archivo.set(f);
  }

  subir(input: HTMLInputElement) {
    this.error.set(''); this.mensaje.set('');
    const v = this.form.getRawValue();
    const destino = v.asociar === 'lote' ? v.lote : v.finca;
    if (!destino) { this.error.set(v.asociar === 'lote' ? 'Elige el lote.' : 'Elige la finca.'); return; }
    if (!this.archivo()) { this.error.set('Adjunta el archivo del documento (PDF, JPG o PNG).'); return; }
    if (v.fecha_emision && v.fecha_vencimiento && v.fecha_vencimiento < v.fecha_emision) {
      this.error.set('El vencimiento no puede ser anterior a la emisión.'); return;
    }
    const datos = new FormData();
    datos.append(v.asociar === 'lote' ? 'lote' : 'finca', String(destino));
    datos.append('tipo', v.tipo ?? 'otra');
    datos.append('entidad_certificadora', (v.entidad_certificadora ?? '').trim());
    datos.append('numero_certificado', (v.numero_certificado ?? '').trim());
    if (v.fecha_emision) datos.append('fecha_emision', v.fecha_emision);
    if (v.fecha_vencimiento) datos.append('fecha_vencimiento', v.fecha_vencimiento);
    datos.append('documento', this.archivo()!);

    this.guardando.set(true);
    this.api.subirDocumento(datos).subscribe({
      next: d => {
        this.guardando.set(false);
        this.mensaje.set(`Documento "${d.tipo_display}" guardado.`);
        this.archivo.set(null); input.value = '';
        this.form.patchValue({ entidad_certificadora: '', numero_certificado: '', fecha_emision: '', fecha_vencimiento: '' });
        this.pagina.set(1); this.cargar();
      },
      error: err => {
        this.guardando.set(false);
        const d = err?.error ?? {};
        const p = (x: any) => Array.isArray(x) ? x[0] : x;
        this.error.set(p(d.documento) ?? p(d.finca) ?? p(d.lote) ?? p(d.fecha_vencimiento) ?? p(d.detail) ?? 'No pudimos guardar el documento.');
      }
    });
  }

  descargar(d: Documento) {
    this.ocupado.set(d.id);
    this.api.descargarDocumento(d.id).subscribe({
      next: r => {
        const cabecera = r.headers.get('Content-Disposition') ?? '';
        const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(cabecera)?.[1];
        const simple = /filename="?([^";]+)"?/i.exec(cabecera)?.[1];
        const nombre = utf8 ? decodeURIComponent(utf8) : (simple ?? `documento-${d.id}`);
        const url = URL.createObjectURL(r.body!);
        const a = document.createElement('a'); a.href = url; a.download = nombre; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.ocupado.set(null);
      },
      error: () => { this.error.set('No pudimos descargar el archivo.'); this.ocupado.set(null); }
    });
  }

  eliminar(d: Documento) {
    if (!window.confirm(`¿Eliminar el documento "${d.tipo_display}"${d.numero_certificado ? ' ' + d.numero_certificado : ''}? Esta acción no se puede deshacer.`)) return;
    this.ocupado.set(d.id);
    this.api.eliminarDocumento(d.id).subscribe({
      next: () => { this.ocupado.set(null); this.mensaje.set('Documento eliminado.'); this.cargar(); },
      error: () => { this.error.set('No se pudo eliminar el documento.'); this.ocupado.set(null); }
    });
  }

  vencido(d: Documento) { return !!d.fecha_vencimiento && d.fecha_vencimiento < new Date().toISOString().slice(0, 10); }
  fecha(iso: string | null) {
    if (!iso) return '—';
    const [a, m, dd] = iso.split('-');
    return `${dd}/${m}/${a}`;
  }
}
