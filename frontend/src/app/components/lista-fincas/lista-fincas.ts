import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../services/api';
import { FincaMapaComponent } from '../finca-mapa/finca-mapa';

@Component({
  selector: 'app-lista-fincas',
  standalone: true,
  imports: [CommonModule, RouterLink, FincaMapaComponent],
  template: `
    <div class="p-4">
      <div class="d-flex justify-content-between align-items-center mb-4">
        <h2>Mis Fincas</h2>
        <a routerLink="/dashboard/fincas/nueva" class="btn btn-success">+ Nueva Finca</a>
      </div>

      <div *ngIf="cargando" class="text-center py-5 text-muted">
        Cargando fincas...
      </div>

      <div class="row" *ngIf="!cargando">
        <div class="col-md-4 mb-3" *ngFor="let finca of fincas">
          <div class="card shadow-sm h-100 border-0">
            <div class="card-body">
              <h5 class="card-title text-success fw-bold">{{ finca.nombre }}</h5>
              <p class="card-text mb-1"><strong>{{ finca.municipio }}</strong></p>
              <p class="card-text text-muted small">{{ finca.departamento }}<span *ngIf="finca.area_hectareas"> · {{ finca.area_hectareas }} ha</span></p>
              <app-finca-mapa [latitud]="finca.latitud" [longitud]="finca.longitud" [area]="finca.area_hectareas"
                              [poligono]="finca.poligono_geojson" [origen]="finca.poligono_origen" [alto]="220"></app-finca-mapa>
              <div class="d-flex justify-content-between align-items-center">
                <span *ngIf="finca.solicitud_pendiente" class="badge bg-warning text-dark">Cambio pendiente de aprobación</span>
                <a [routerLink]="['/dashboard/fincas', finca.id, 'editar']" class="btn btn-sm btn-outline-success ms-auto">
                  {{ finca.solicitud_pendiente ? 'Ver solicitud' : 'Solicitar cambio' }}
                </a>
              </div>
            </div>
          </div>
        </div>

        <div *ngIf="fincas.length === 0" class="col-12 text-center py-5">
          <p class="text-muted">No tienes fincas registradas aún.</p>
        </div>
      </div>
    </div>
  `
})
export class ListaFincasComponent implements OnInit {
  fincas: any[] = [];
  cargando = true;

  constructor(private api: ApiService, private cdr: ChangeDetectorRef) {}

  ngOnInit() {
    this.cargarFincas();
  }

  cargarFincas() {
    this.cargando = true;
    this.api.getFincas().subscribe({
      next: (data: any) => {
        // Extraemos el array si viene paginado
        this.fincas = data.results ? data.results : data;
        this.cargando = false;
        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('Error cargando fincas', err);
        this.cargando = false;
        this.cdr.detectChanges();
      }
    });
  }
}
