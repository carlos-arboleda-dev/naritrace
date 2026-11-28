import { AfterViewInit, ChangeDetectorRef, Component, ElementRef, Input, OnChanges, OnDestroy, inject } from '@angular/core';
import { OrigenPoligono, PoligonoGeo, comoPoligono, poligonoAproximado, prepararMapa } from './finca-geo';

/**
 * Mapa de la finca. Dibuja exactamente el polígono guardado (`poligono`).
 * Si la finca no tiene polígono, muestra el área aproximada a partir del punto y las hectáreas
 * (comportamiento anterior).
 */
@Component({
  selector: 'app-finca-mapa',
  standalone: true,
  templateUrl: './finca-mapa.html',
  styleUrl: './finca-mapa.css',
})
export class FincaMapaComponent implements OnChanges, AfterViewInit, OnDestroy {
  @Input() latitud: string | number | null | undefined;
  @Input() longitud: string | number | null | undefined;
  @Input() area: string | number | null | undefined;
  @Input() poligono: unknown = null;
  @Input() origen: OrigenPoligono | string | null | undefined = '';
  @Input() alto = 320;
  @Input() mostrarNota = true;

  private host = inject(ElementRef<HTMLElement>);
  private cdr = inject(ChangeDetectorRef);
  private observador?: ResizeObserver;
  private ancho = 720;

  mapa: ReturnType<typeof prepararMapa> = null;
  tipo: 'medido' | 'aproximado' | 'guardado' | 'estimado' = 'estimado';
  vertices = 0;

  ngAfterViewInit() {
    const medir = () => {
      const w = Math.round(this.host.nativeElement.getBoundingClientRect().width);
      if (w > 0 && w !== this.ancho) { this.ancho = w; this.calcular(); this.cdr.detectChanges(); }
    };
    medir();
    if (typeof ResizeObserver !== 'undefined') {
      this.observador = new ResizeObserver(() => medir());
      this.observador.observe(this.host.nativeElement);
    }
  }

  ngOnDestroy() { this.observador?.disconnect(); }

  ngOnChanges() { this.calcular(); }

  private numero(v: string | number | null | undefined): number | null {
    if (v === '' || v === null || v === undefined) return null;
    const n = Number(String(v).trim().replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  private calcular() {
    let lat = this.numero(this.latitud);
    let lon = this.numero(this.longitud);
    if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) { lat = null; lon = null; }
    const area = this.numero(this.area);

    let poligono: PoligonoGeo | null = comoPoligono(this.poligono);
    if (poligono) {
      this.tipo = this.origen === 'medido' ? 'medido' : this.origen === 'aproximado' ? 'aproximado' : 'guardado';
    } else if (lat !== null && lon !== null && area && area > 0) {
      poligono = poligonoAproximado(lat, lon, area);
      this.tipo = 'estimado';
    }
    this.vertices = poligono ? poligono.coordinates[0].length - 1 : 0;
    this.mapa = prepararMapa({ latitud: lat, longitud: lon, poligono, width: this.ancho, height: this.alto });
  }

  get textoCoordenadas(): string {
    const lat = this.numero(this.latitud), lon = this.numero(this.longitud);
    return lat !== null && lon !== null ? `${String(this.latitud).trim()}, ${String(this.longitud).trim()}` : '';
  }
}
