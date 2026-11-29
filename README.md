<div align="center">

<img src="docs/banner.svg" alt="NariTrace — Trazabilidad agropecuaria desde el campo hasta tu mesa" width="100%"/>

<br/>

![Django](https://img.shields.io/badge/Django-6.1-092E20?style=for-the-badge&logo=django&logoColor=white)
![DRF](https://img.shields.io/badge/DRF-3.18-A30000?style=for-the-badge&logo=django&logoColor=white)
![Angular](https://img.shields.io/badge/Angular-22-DD0031?style=for-the-badge&logo=angular&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?style=for-the-badge&logo=python&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-dev-003B57?style=for-the-badge&logo=sqlite&logoColor=white)
![SHA-256](https://img.shields.io/badge/Registro-SHA--256-074832?style=for-the-badge)

### 🌱 Cada lote cuenta una historia. Escanéala.

**NariTrace** registra, sigue y verifica el recorrido de productos agropecuarios de Nariño
(café, cacao y más) desde la finca hasta el consumidor, con **códigos QR** y **registros inmutables**.

[El problema](#-el-problema) ·
[La solución](#-la-solución) ·
[Características](#-características) ·
[Arquitectura](#-arquitectura) ·
[Instalación](#-puesta-en-marcha) ·
[API](#-api-en-resumen) ·
[Equipo](#-equipo)

</div>

---

## 🎯 El problema

En Colombia **no existe una forma estandarizada de verificar el origen de un producto agropecuario**.
El ICA reconoce que su sistema de trazabilidad vegetal está incompleto, y la regulación europea
**EUDR** exigirá geolocalización exacta y prueba de no deforestación para poder exportar.

El pequeño productor nariñense queda sin una herramienta sencilla para **demostrar de dónde viene lo que cultiva**.

## 💡 La solución

```
   🌾 Productor            🚚 Cadena                📱 Cliente
 registra el lote  ───►  recibe · despacha  ───►  escanea el QR
 y lo publica             · entrega                y ve todo el recorrido
        │                       │                        │
        └───────────── 🔗 registro encadenado SHA-256 ───┘
              (si alguien altera un dato, se detecta)
```

Cada lote publicado recibe un **código único** (`NT-AAMMDD-NNN`) y un **QR**. Al escanearlo, cualquiera
ve quién lo produjo, en qué finca (municipio y vereda; la ubicación exacta permanece **privada**),
qué procesos tuvo y por dónde pasó, junto con un sello de **“Registro protegido”**.

---

## ✨ Características

<table>
<tr>
<td width="50%" valign="top">

### 🌾 Productor
- Asistente de **registro de lote en 4 pasos** (datos → origen → revisión → QR)
- **Borradores** que se retoman después
- Publicación con código y **QR descargable** (etiqueta imprimible/PDF)
- Registro de **fincas** con coordenadas y área
- Resumen con **KPIs y consultas QR** por mes
- Línea de tiempo de eventos del lote

</td>
<td width="50%" valign="top">

### 🛡️ Administrador
- Portada regional: lotes y productores **por municipio**
- Aprobación/rechazo de **solicitudes de rol**
- **Verificación** de productores y de la integridad de cada lote
- **Auditoría** filtrable y exportable a CSV
- Indicador de preparación **EUDR** (fincas con coordenadas/polígono)
- Alertas de “Requiere atención”

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🚚 Distribuidor · Acopiador · Transportador
- **Operación rápida**: pega el código o enlace del QR
- **Recibir · Despachar · Entregar** con un clic
- Tablero por etapas (*por recibir · en custodia · en tránsito*)
- Inventario e historial filtrables
- Sello de integridad de cada ficha

</td>
<td width="50%" valign="top">

### 📱 Cliente / consumidor
- Página **pública** sin iniciar sesión (`/trazabilidad/<código>`)
- Línea de tiempo completa del lote
- **Verificación de integridad** del registro en vivo
- Certificaciones visibles (los archivos adjuntos son privados)

</td>
</tr>
</table>

### 🔐 Seguridad y confianza

| Medida | Qué hace |
|---|---|
| 🔗 **Registro encadenado** | Cada lote y movimiento se sella con SHA-256 que incluye el hash del bloque anterior |
| 🧱 **Inmutabilidad** | Un lote publicado no se edita ni se elimina; los movimientos, bloques y la bitácora son de solo lectura |
| 🕵️ **Detección de manipulación** | Alterar la BD por SQL o borrar un bloque rompe la cadena y se señala el primer bloque afectado |
| 👥 **Roles con aprobación** | Todo registro entra como `cliente`; un administrador aprueba el rol. Nadie se registra como admin |
| 🧾 **Bitácora de auditoría** | Quién hizo qué y cuándo, incluidos accesos fallidos |
| 🚫 **Anti fuerza bruta** | Bloqueo temporal tras 5 intentos de login fallidos en 10 minutos |
| 🙈 **Privacidad** | La vista pública nunca expone coordenadas exactas ni documentos |

> ⚠️ **Honestidad técnica:** es una cadena **privada**, no una red distribuida. Quien controle el servidor
> *y* reescriba toda la cadena podría hacerlo sin que se note. El siguiente paso previsto es **anclar**
> periódicamente el último hash en una red pública (OpenTimestamps / Polygon).

---

## 🏗️ Arquitectura

```mermaid
flowchart LR
    subgraph Front["🖥️ Frontend · Angular 22"]
        A[Landing / Login / Registro]
        B[Dashboard por rol]
        C[Vista pública QR]
    end
    subgraph Back["⚙️ Backend · Django 6 + DRF"]
        D[usuarios<br/>roles y solicitudes]
        E[trazabilidad<br/>fincas · lotes · movimientos]
        F[ledger.py<br/>registro SHA-256]
        G[auditoria.py<br/>bitácora]
    end
    DB[(🗄️ SQLite<br/>→ PostgreSQL)]

    A & B & C -- "REST + Token" --> E
    B --> D
    E --> F
    E --> G
    D & E & F & G --> DB
```

### Flujo de custodia

```mermaid
stateDiagram-v2
    [*] --> Borrador
    Borrador --> Publicado: Productor publica<br/>(código + QR + sello)
    Publicado --> EnTransito: Distribuidor DESPACHA
    EnTransito --> Publicado: Otro actor RECIBE<br/>(nuevo custodio)
    Publicado --> Entregado: Custodio ENTREGA
    Entregado --> [*]
```

### Roles

| Rol | Panel | Puede |
|---|---|---|
| `productor` | Resumen · Mis lotes · Mi finca · Movimientos · Documentos | Registrar y publicar lotes, añadir eventos propios |
| `administrador` | Resumen regional · Productores · Lotes · Municipios · Auditoría · Solicitudes | Ver todo el territorio, aprobar roles, verificar la cadena |
| `distribuidor` `acopiador` `transportador` | Centro de operaciones · Inventario · Historial | Buscar un lote, **recibir, despachar, entregar** |
| `cliente` | “Tu solicitud está en revisión” | Consultar la trazabilidad pública |

### Estructura del repositorio

```
naritrace/
├── backend/                     # Django + DRF
│   ├── naritrace/               # settings y urls raíz
│   ├── usuarios/                # Usuario (roles), SolicitudRol, registro
│   └── trazabilidad/
│       ├── models.py            # Producto · Finca · Lote · Movimiento · Certificacion · Ledger · Auditoría
│       ├── ledger.py            # sellado SHA-256 encadenado + verificación
│       ├── operaciones.py       # recibir / despachar / entregar
│       ├── views.py             # API del productor + pública
│       ├── views_admin.py       # API del panel de administración
│       ├── views_operaciones.py # API del distribuidor
│       └── management/commands/ # cargar_catalogo · cargar_demo · sellar_existentes · hacer_admin
├── frontend/                    # Angular (standalone + signals)
│   └── src/app/
│       ├── components/          # dashboard, crear-lote, admin-*, distribuidor-*, trazabilidad-publica…
│       ├── guards/rol.guard.ts  # acceso por rol
│       └── services/            # api · panel-api · sesion
├── docs/                        # PROGRESO.md (documento vivo) y banner
└── openspec/                    # especificaciones del proyecto
```

---

## 🚀 Puesta en marcha

### Requisitos

| Herramienta | Versión |
|---|---|
| 🐍 Python | 3.12+ |
| 🟢 Node.js | 22+ (con npm) |
| 🔧 Git | cualquiera reciente |

### 1️⃣ Clonar

```bash
git clone <url-del-repositorio> naritrace
cd naritrace
```

### 2️⃣ Backend (Django)

```bash
cd backend

# Entorno virtual
python3 -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate

# Dependencias
pip install -r requirements.txt

# Variables de entorno
cp .env.example .env                 # y cambia SECRET_KEY por una clave propia

# Base de datos y catálogo de productos de Nariño
python manage.py migrate
python manage.py cargar_catalogo

# Servidor → http://127.0.0.1:8000
python manage.py runserver
```

### 3️⃣ Frontend (Angular)

En **otra terminal**:

```bash
cd frontend
npm install
npm start                            # → http://localhost:4200
```

### 4️⃣ Crear tu administrador

1. Entra a `http://localhost:4200/registro` y crea una cuenta.
2. Conviértela en administrador:

```bash
cd backend && source .venv/bin/activate
python manage.py hacer_admin TU_USUARIO
```

### 5️⃣ ¿Quieres verlo lleno de datos? 🎬

Con una base de datos **nueva** (`rm db.sqlite3 && python manage.py migrate`):

```bash
python manage.py cargar_demo
```

| Usuario | Rol | Contraseña |
|---|---|---|
| `laura` | Administradora | `demo12345` |
| `maria` | Productora | `demo12345` |
| `andres` | Distribuidor | `demo12345` |
| `sofia` | Acopiadora | `demo12345` |
| `pedro` | Transportador | `demo12345` |
| `solicitante1…7` | Cuentas en revisión | `demo12345` |

> Si ya tenías lotes antes de activar el registro encadenado, ejecuta `python manage.py sellar_existentes`.

### 🧪 Pruebas y build

```bash
# Backend
cd backend && python manage.py test

# Frontend
cd frontend && npm test              # Vitest
npm run build                        # build de producción (necesita internet para la fuente)
```

### 🔧 Variables de entorno (`backend/.env`)

| Variable | Ejemplo | Para qué |
|---|---|---|
| `SECRET_KEY` | `una-clave-larga-y-secreta` | Firma de Django |
| `DEBUG` | `True` | Solo `True` en desarrollo |
| `ALLOWED_HOSTS` | `localhost,127.0.0.1` | Hosts permitidos |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:4200` | Orígenes del frontend |
| `FRONTEND_URL` | `http://localhost:4200` | Base de los enlaces/QR públicos |

### 📚 Documentación interactiva de la API

Con el backend corriendo:

| Recurso | URL |
|---|---|
| Swagger UI | http://127.0.0.1:8000/api/docs/ |
| ReDoc | http://127.0.0.1:8000/api/redoc/ |
| Panel de Django | http://127.0.0.1:8000/admin/ |

---

## 🔌 API en resumen

| Grupo | Endpoints |
|---|---|
| 🔑 Sesión | `POST /api/token/` · `POST /api/usuarios/registro/` · `GET /api/me/` |
| 🌾 Productor | `/api/lotes/` (+ `publicar/`, `verificar/`) · `/api/fincas/` · `/api/movimientos/` · `/api/productos/` · `/api/estadisticas/` |
| 📱 Público (QR) | `GET /api/publico/trazabilidad/<código>/` · `…/<código>/verificar/` |
| 🛡️ Admin | `/api/admin/` → `resumen/` · `auditoria/` · `productores/` · `lotes/` · `municipios/` · `solicitudes/` · `cadena/` |
| 🚚 Operaciones | `/api/distribuidor/` → `resumen/` · `lotes/` · `historial/` · `/api/operaciones/buscar/<código>/` · `/api/operaciones/operar/` |

La autenticación usa **Token** (`Authorization: Token <token>`).

---

## 🎨 Diseño

Interfaz en **Manrope** con un sistema de tokens propio y componentes compartidos `.nt-*`.

| | Color | Hex |
|---|---|---|
| 🟢 | Verde NariTrace | `#074832` |
| 🌿 | Verde activo | `#09714e` |
| 🍃 | Menta | `#83deb1` |
| 🍦 | Crema | `#f5f2e7` |
| 🪵 | Borde | `#d9dccb` |
| 🔷 | Distribuidor (azul petróleo) | `#0c3c45` · acento ámbar `#f2b84b` |

---

## 🗺️ Hoja de ruta

- [x] Registro de lotes con QR y vista pública
- [x] Registro encadenado SHA-256 + verificación de integridad
- [x] Roles con aprobación del administrador
- [x] Panel del administrador y centro de operaciones del distribuidor
- [x] Bitácora de auditoría
- [ ] 🗺️ Mapas reales con polígonos de finca dibujables (EUDR)
- [ ] 📋 Pantallas de **Movimientos** y **Documentos** del productor
- [ ] 📷 Escáner de QR con la cámara para el distribuidor
- [ ] 🛰️ Verificación satelital de no deforestación y “paquete de diligencia debida”
- [ ] ⛓️ Anclaje del hash en una red pública (OpenTimestamps / Polygon)
- [ ] 🐘 Migración de SQLite a PostgreSQL, tokens con expiración y rate-limit global
- [ ] 📧 Avisos por correo al aprobar solicitudes

El detalle vivo del proyecto está en [`docs/PROGRESO.md`](docs/PROGRESO.md).

---

## 👨‍💻 Equipo

<div align="center">

<table>
<tr>
<td align="center" width="260">
<h3>🧑‍💻 Carlos Arboleda</h3>
<sub><b>Desarrollador</b></sub>
</td>
<td align="center" width="260">
<h3>🧑‍💻 Byoron Coronel</h3>
<sub><b>Desarrollador</b></sub>
</td>
</tr>
</table>

Hecho con 💚 en **Nariño, Colombia**

*Para que cada grano cuente de dónde viene.*

</div>
