import { Component, Input, OnChanges } from '@angular/core';
import { prepararMapa } from './finca-geo';

@Component({
  selector: 'app-finca-mapa',
  standalone: true,
  templateUrl: './finca-mapa.html',
  styleUrl: './finca-mapa.css',
})
export class FincaMapaComponent implements OnChanges {
  @Input() latitud: string | number | null | undefined;
  @Input() longitud: string | number | null | undefined;
  @Input() area: string | number | null | undefined;
  mapa: ReturnType<typeof prepararMapa> | null = null;

  ngOnChanges() {
    const lat = Number(this.latitud);
    const lon = Number(this.longitud);
    const area = Number(this.area);
    if (this.latitud === '' || this.latitud === null || this.latitud === undefined
        || this.longitud === '' || this.longitud === null || this.longitud === undefined
        || !Number.isFinite(lat) || !Number.isFinite(lon)
        || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
      this.mapa = null;
      return;
    }
    this.mapa = prepararMapa(lat, lon, Number.isFinite(area) && area > 0 ? area : null);
  }
}
