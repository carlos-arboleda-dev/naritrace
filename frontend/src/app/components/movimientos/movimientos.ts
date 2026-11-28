import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ReactiveFormsModule, FormBuilder, Validators } from '@angular/forms';
import { ApiService, Lote, Movimiento } from '../../services/api';
import { IconComponent } from '../icon/icon';
import { fechaCorta } from '../admin-resumen/admin-resumen';

/** Eventos que registra el propio productor (el transporte y la entrega los registran los intermediarios). */
export const TIPOS_PRODUCTOR = [
  { v: 'cosecha', t: 'Cosecha' }, { v: 'beneficio', t: 'Beneficio' },
  { v: 'certificacion', t: 'Certificación' }, { v: 'otro', t: 'Otro' },
];
const TODOS_LOS_TIPOS = [
  ...TIPOS_PRODUCTOR, { v: 'acopio', t: 'Acopio' }, { v: 'transporte', t: 'Transporte' },
  { v: 'distribucion', t: 'Distribución' }, { v: 'entrega', t: 'Entrega al cliente' },
];

/** Movimientos del productor: historial de eventos de todos sus lotes y registro de eventos propios. */
@Component({
  selector: 'app-movimientos',
  standalone: true,
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  templateUrl: './movimientos.html',
  styleUrl: './movimientos.css'
})
export class MovimientosComponent implements OnInit {
  private api = inject(ApiService);
  private fb = inject(FormBuilder);

  readonly tiposProductor = TIPOS_PRODUCTOR;
  readonly tipos = TODOS_LOS_TIPOS;
  fechaCorta = fechaCorta;

  filas = signal<Movimiento[]>([]);
  lotes = signal<Lote[]>([]);
  cargando = signal(true);
  guardando = signal(false);
  error = signal('');
  mensaje = signal('');
  tipo = signal('');
  lote = signal('');
  buscar = signal('');
  pagina = signal(1);
  total = signal(0);
  porPagina = 20;
  totalPaginas = computed(() => Math.max(Math.ceil(this.total() / this.porPagina), 1));
  private temporizador: ReturnType<typeof setTimeout> | undefined;

  form = this.fb.group({
    lote: ['', Validators.required],
    tipo: ['beneficio', Validators.required],
    descripcion: ['', [Validators.required, Validators.maxLength(1000)]],
    origen: ['', Validators.maxLength(200)],
    destino: ['', Validators.maxLength(200)],
  });

  ngOnInit() {
    // Solo los lotes publicados admiten eventos (los borradores aún no están en la cadena)
    this.api.getLotesPagina({ page_size: 500 }).subscribe({
      next: r => this.lotes.set(r.results.filter(l => l.estado !== 'borrador')),
      error: () => {}
    });
    this.cargar();
  }

  cargar() {
    this.cargando.set(true); this.error.set('');
    this.api.getMovimientosPagina({ page: this.pagina(), page_size: this.porPagina, tipo: this.tipo(), lote: this.lote(), search: this.buscar() })
      .subscribe({
        next: r => { this.filas.set(r.results); this.total.set(r.count); this.cargando.set(false); },
        error: () => { this.error.set('No pudimos cargar los movimientos.'); this.cargando.set(false); }
      });
  }

  alFiltrarTipo(v: string) { this.tipo.set(v); this.pagina.set(1); this.cargar(); }
  alFiltrarLote(v: string) { this.lote.set(v); this.pagina.set(1); this.cargar(); }
  alBuscar(v: string) {
    this.buscar.set(v);
    clearTimeout(this.temporizador);
    this.temporizador = setTimeout(() => { this.pagina.set(1); this.cargar(); }, 300);
  }
  irA(n: number) { if (n >= 1 && n <= this.totalPaginas()) { this.pagina.set(n); this.cargar(); } }

  registrar() {
    this.mensaje.set(''); this.error.set('');
    if (this.form.invalid) { this.form.markAllAsTouched(); return; }
    const v = this.form.getRawValue();
    this.guardando.set(true);
    this.api.crearMovimiento({
      lote: Number(v.lote), tipo: v.tipo, descripcion: (v.descripcion ?? '').trim(),
      origen: (v.origen ?? '').trim(), destino: (v.destino ?? '').trim(),
    }).subscribe({
      next: m => {
        this.guardando.set(false);
        this.mensaje.set(`Evento "${m.tipo_display}" registrado y sellado en el lote ${m.lote_codigo ?? ''}.`);
        this.form.reset({ lote: v.lote, tipo: v.tipo, descripcion: '', origen: '', destino: '' });
        this.pagina.set(1); this.cargar();
      },
      error: err => {
        this.guardando.set(false);
        const d = err?.error ?? {};
        this.error.set(d.detail ?? d.lote?.[0] ?? d.tipo?.[0] ?? d.descripcion?.[0] ?? 'No pudimos registrar el evento.');
      }
    });
  }

  invalido(campo: string) { const c = this.form.get(campo); return !!c && c.invalid && c.touched; }
}
