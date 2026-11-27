import { Component, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormBuilder, Validators, FormGroup } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../services/api';
import { FincaMapaComponent } from '../finca-mapa/finca-mapa';
import { poligonoAproximado } from '../finca-mapa/finca-geo';

@Component({
  selector: 'app-crear-finca',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, RouterLink, FincaMapaComponent],
  templateUrl: './crear-finca.html',
  styleUrl: './crear-finca.css'
})
export class CrearFincaComponent {
  readonly municipios = [
    'Albán', 'Aldana', 'Ancuya', 'Arboleda', 'Barbacoas', 'Belén', 'Buesaco',
    'Chachagüí', 'Colón', 'Consacá', 'Contadero', 'Córdoba', 'Cuaspud Carlosama',
    'Cumbal', 'Cumbitara', 'El Charco', 'El Peñol', 'El Rosario', 'El Tablón de Gómez',
    'El Tambo', 'Francisco Pizarro', 'Funes', 'Guachucal', 'Guaitarilla', 'Gualmatán',
    'Iles', 'Imués', 'Ipiales', 'La Cruz', 'La Florida', 'La Llanada', 'La Tola',
    'La Unión', 'Leiva', 'Linares', 'Los Andes', 'Magüí Payán', 'Mallama', 'Mosquera',
    'Nariño', 'Olaya Herrera', 'Ospina', 'Pasto', 'Policarpa', 'Potosí', 'Providencia',
    'Puerres', 'Pupiales', 'Ricaurte', 'Roberto Payán', 'Samaniego', 'Sandoná',
    'San Bernardo', 'San Lorenzo', 'San Pablo', 'San Pedro de Cartago', 'Santa Bárbara',
    'Santacruz', 'Sapuyes', 'Taminango', 'Tangua', 'Tumaco', 'Túquerres', 'Yacuanquer',
  ];

  form: FormGroup;
  enviando = false;
  error = '';

  constructor(
    private fb: FormBuilder,
    private api: ApiService,
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {
    this.form = this.fb.group({
      nombre: ['', Validators.required],
      municipio: ['', Validators.required],
      vereda: [''],
      departamento: ['Nariño', Validators.required],
      area_hectareas: ['', [Validators.required, Validators.min(0)]],
      latitud: ['', [Validators.min(-90), Validators.max(90)]],
      longitud: ['', [Validators.min(-180), Validators.max(180)]]
    });
  }

  onSubmit() {
    if (this.form.invalid) {
      Object.keys(this.form.controls).forEach(key => {
        this.form.get(key)?.markAsTouched();
      });
      return;
    }

    this.enviando = true;
    this.error = '';

    // Convertir los valores vacíos a null (Django lo espera así para los decimales)
    const latitud = this.form.value.latitud;
    const longitud = this.form.value.longitud;
    const area = Number(this.form.value.area_hectareas);
    const ubicacionValida = latitud !== '' && latitud !== null && latitud !== undefined
      && longitud !== '' && longitud !== null && longitud !== undefined;
    const tieneUnaSolaCoordenada = (latitud === '' || latitud === null || latitud === undefined)
      !== (longitud === '' || longitud === null || longitud === undefined);
    if (tieneUnaSolaCoordenada) {
      this.error = 'Ingresa latitud y longitud juntas, o deja ambas vacías.';
      this.enviando = false;
      return;
    }
    const payload = {
      ...this.form.value,
      area_hectareas: this.form.value.area_hectareas || null,
      latitud: ubicacionValida ? latitud : null,
      longitud: ubicacionValida ? longitud : null,
      poligono_geojson: ubicacionValida && area > 0
        ? poligonoAproximado(Number(latitud), Number(longitud), area)
        : null,
    };

    this.api.crearFinca(payload).subscribe({
      next: () => {
        this.router.navigate(['/dashboard/fincas']);
      },
      error: (err) => {
        console.error(err);
        this.error = 'Error al crear la finca. Revisa los datos.';
        this.enviando = false;
        this.cdr.detectChanges();
      }
    });
  }
}
