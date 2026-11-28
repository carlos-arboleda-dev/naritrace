import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface LoginResponse {
  token: string;
}

export interface Lote {
  id: number;
  codigo: string | null;
  producto_nombre: string;
  productor_nombre: string;
  finca_nombre: string;
  cantidad: string;
  unidad: string;
  estado: string;
  estado_display: string;
  fecha_cosecha: string;
  variedad?: string;
}

export interface Pagina<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

export interface FiltrosLotes {
  page?: number;
  page_size?: number;
  search?: string;
  estado?: string;
  producto?: string | number;
}

export interface Usuario {
  id: number;
  codigo?: string;
  username: string;
  first_name: string;
  last_name: string;
  rol: string;
  rol_display: string;
  municipio?: string;
  verificado?: boolean;
  solicitud?: { rol_solicitado: string; rol_solicitado_display: string; estado: string; nota: string } | null;
}

export interface Producto {
  id: number;
  nombre: string;
  categoria?: string;
  categoria_display: string;
}

export interface Finca {
  id: number;
  nombre: string;
  municipio: string;
  vereda?: string;
  departamento?: string;
  latitud?: string | null;
  longitud?: string | null;
  area_hectareas?: string | null;
  poligono_geojson?: any;
  poligono_origen?: '' | 'aproximado' | 'medido';
  solicitud_pendiente?: { id: number; fecha: string } | null;
  total_lotes?: number;
}

export interface CampoCambio { campo: string; etiqueta: string; antes: any; despues: any; }

export interface SolicitudCambioFinca {
  id: number;
  finca: number;
  finca_nombre: string;
  finca_municipio: string;
  solicitante_nombre: string;
  cambios: Record<string, any>;
  valores_anteriores: Record<string, any>;
  campos: CampoCambio[];
  motivo: string;
  estado: 'pendiente' | 'aprobada' | 'rechazada' | 'cancelada';
  estado_display: string;
  nota_admin: string;
  revisada_por_nombre: string;
  fecha_solicitud: string;
  fecha_resolucion: string | null;
}

export interface Movimiento {
  id: number;
  lote: number;
  lote_codigo: string | null;
  producto_nombre: string;
  tipo: string;
  tipo_display: string;
  actor_nombre: string;
  origen: string;
  destino: string;
  descripcion: string;
  hash_blockchain: string;
  fecha: string;
}

export interface Documento {
  id: number;
  finca: number | null;
  finca_nombre: string;
  lote: number | null;
  lote_codigo: string;
  tipo: string;
  tipo_display: string;
  entidad_certificadora: string;
  numero_certificado: string;
  fecha_emision: string | null;
  fecha_vencimiento: string | null;
  tiene_documento: boolean;
  activa: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class ApiService {
  private API_URL = 'http://127.0.0.1:8000/api';

  constructor(private http: HttpClient) {}

  // ==================== AUTENTICACIÓN ====================
  private getHeaders(): HttpHeaders {
    const token = localStorage.getItem('token');
    return new HttpHeaders({
      'Content-Type': 'application/json',
      'Authorization': token ? `Token ${token}` : ''
    });
  }

  login(username: string, password: string): Observable<LoginResponse> {
    return this.http.post<LoginResponse>(`${this.API_URL}/token/`, { username, password });
  }

  logout(): void {
    localStorage.removeItem('token');
    localStorage.removeItem('rol');
  }

  isLoggedIn(): boolean {
    return !!localStorage.getItem('token');
  }

  // ==================== LOTES ====================
  getLotes(): Observable<Lote[]> {
    return this.http.get<Lote[]>(`${this.API_URL}/lotes/`, { headers: this.getHeaders() });
  }

  getLote(id: number): Observable<any> {
    return this.http.get<any>(`${this.API_URL}/lotes/${id}/`, { headers: this.getHeaders() });
  }

  crearLote(data: any): Observable<any> {
    return this.http.post<any>(`${this.API_URL}/lotes/`, data, { headers: this.getHeaders() });
  }

  actualizarLote(id: number, data: any): Observable<any> {
    return this.http.patch<any>(`${this.API_URL}/lotes/${id}/`, data, { headers: this.getHeaders() });
  }

  publicarLote(id: number): Observable<any> {
    return this.http.post<any>(`${this.API_URL}/lotes/${id}/publicar/`, {}, { headers: this.getHeaders() });
  }


  /** Lotes paginados y filtrados (usado por el resumen del productor). */
  getLotesPagina(filtros: FiltrosLotes = {}): Observable<Pagina<Lote & { total_movimientos: number }>> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(filtros)) {
      if (v !== undefined && v !== null && v !== '') params = params.set(k, String(v));
    }
    return this.http.get<Pagina<Lote & { total_movimientos: number }>>(
      `${this.API_URL}/lotes/`, { headers: this.getHeaders(), params });
  }

  // ==================== PERFIL ====================
  getMe(): Observable<Usuario> {
    return this.http.get<Usuario>(`${this.API_URL}/me/`, { headers: this.getHeaders() });
  }

  // ==================== PRODUCTOS Y FINCAS ====================
  getProductos(): Observable<Producto[]> {
    return this.http.get<Producto[]>(`${this.API_URL}/productos/`, { headers: this.getHeaders() });
  }

  getProductosLista(): Observable<Pagina<Producto>> {
    return this.http.get<Pagina<Producto>>(`${this.API_URL}/productos/?page_size=200`, { headers: this.getHeaders() });
  }

  getFincas(): Observable<Finca[]> {
    return this.http.get<Finca[]>(`${this.API_URL}/fincas/`, { headers: this.getHeaders() });
  }

  crearFinca(finca: any): Observable<any> {
    return this.http.post<any>(`${this.API_URL}/fincas/`, finca, { headers: this.getHeaders() });
  }

  getFinca(id: number): Observable<Finca> {
    return this.http.get<Finca>(`${this.API_URL}/fincas/${id}/`, { headers: this.getHeaders() });
  }

  /** El productor no edita la finca directamente: envía una solicitud que aprueba un administrador. */
  solicitarCambioFinca(id: number, cambios: any): Observable<SolicitudCambioFinca> {
    return this.http.post<SolicitudCambioFinca>(`${this.API_URL}/fincas/${id}/solicitar-cambio/`, cambios, { headers: this.getHeaders() });
  }

  getSolicitudesFinca(id: number): Observable<SolicitudCambioFinca[]> {
    return this.http.get<SolicitudCambioFinca[]>(`${this.API_URL}/fincas/${id}/solicitudes/`, { headers: this.getHeaders() });
  }

  cancelarSolicitudFinca(id: number): Observable<SolicitudCambioFinca> {
    return this.http.post<SolicitudCambioFinca>(`${this.API_URL}/solicitudes-finca/${id}/cancelar/`, {}, { headers: this.getHeaders() });
  }

  // ==================== DOCUMENTOS (certificaciones) ====================
  private headersArchivo(): HttpHeaders {
    const token = localStorage.getItem('token');
    return new HttpHeaders({ 'Authorization': token ? `Token ${token}` : '' });   // sin Content-Type: lo pone el navegador
  }

  getDocumentos(filtros: { page?: number; page_size?: number; finca?: number | string; lote?: number | string } = {}): Observable<Pagina<Documento>> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(filtros)) if (v !== undefined && v !== null && v !== '') params = params.set(k, String(v));
    return this.http.get<Pagina<Documento>>(`${this.API_URL}/certificaciones/`, { headers: this.getHeaders(), params });
  }

  subirDocumento(datos: FormData): Observable<Documento> {
    return this.http.post<Documento>(`${this.API_URL}/certificaciones/`, datos, { headers: this.headersArchivo() });
  }

  eliminarDocumento(id: number): Observable<void> {
    return this.http.delete<void>(`${this.API_URL}/certificaciones/${id}/`, { headers: this.getHeaders() });
  }

  descargarDocumento(id: number) {
    return this.http.get(`${this.API_URL}/certificaciones/${id}/descargar/`, { headers: this.headersArchivo(), responseType: 'blob', observe: 'response' });
  }

  // ==================== TRAZABILIDAD PÚBLICA ====================
  getTrazabilidadPublica(codigo: string): Observable<any> {
    // Este no lleva headers porque es público
    return this.http.get<any>(`${this.API_URL}/publico/trazabilidad/${codigo}/`);
  }

    // ==================== REGISTRO ====================
  registrarUsuario(data: any): Observable<any> {
    return this.http.post<any>(`${this.API_URL}/usuarios/registro/`, data);
  }

    // ==================== MOVIMIENTOS ====================
  crearMovimiento(data: any): Observable<any> {
    return this.http.post<any>(`${this.API_URL}/movimientos/`, data, { headers: this.getHeaders() });
  }

  getMovimientos(loteId: number): Observable<any[]> {
    return this.http.get<any[]>(`${this.API_URL}/movimientos/?lote=${loteId}`, { headers: this.getHeaders() });
  }

  /** Movimientos de los lotes del productor (paginados y filtrables). */
  getMovimientosPagina(filtros: { page?: number; page_size?: number; tipo?: string; lote?: number | string; search?: string } = {}): Observable<Pagina<Movimiento>> {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(filtros)) if (v !== undefined && v !== null && v !== '') params = params.set(k, String(v));
    return this.http.get<Pagina<Movimiento>>(`${this.API_URL}/movimientos/`, { headers: this.getHeaders(), params });
  }

    // ==================== ESTADÍSTICAS (Admin) ====================
  getEstadisticas(): Observable<any> {
    return this.http.get<any>(`${this.API_URL}/estadisticas/`, { headers: this.getHeaders() });
  }

  // Guardar el rol del usuario al hacer login
  setUserRole(rol: string) {
    localStorage.setItem('rol', rol);
  }
  
  getUserRole(): string {
    return localStorage.getItem('rol') || 'cliente';
  }
}