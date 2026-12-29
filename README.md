# Mis Costos — gestión de salario y gastos

Landing simple (sin login ni sesiones) para registrar tu salario mensual y tus gastos por categoría, con **presupuestos y alertas**, **metas de ahorro** y **gráficos**. Los datos viven en **SQL Server**.

## Stack

| Capa | Tecnología |
|---|---|
| Frontend | HTML + CSS + JavaScript (sin framework) + Chart.js 4 (servido localmente) |
| Backend | Node.js 18+ y Express 4 |
| Base de datos | SQL Server 2019/2022 (también Express/Developer o Azure SQL) con el driver `mssql` |

## Funciones

- **Salario por mes**: un monto por mes; cambia de mes con el selector superior.
- **Gastos**: monto, fecha, categoría o subcategoría y descripción opcional.
- **Categorías y subcategorías**: vienen cargadas Estudios, Comida (Pollo, Carne, Verduras, Frutas, Lácteos, Abarrotes), Servicios (Luz, Agua, Internet, Teléfono), Salidas, Juegos y Gustos propios. Puedes agregar u ocultar las que quieras; al ocultar una categoría, los gastos históricos se conservan.
- **Presupuesto por categoría**: tope mensual por categoría principal (incluye lo gastado en sus subcategorías).
- **Alertas**: aviso al llegar al 80% del presupuesto o del salario (configurable con `ALERTA_UMBRAL`) y alerta roja al superarlo.
- **Metas de ahorro**: objetivo, fecha opcional, aportes y retiros (monto negativo) y cálculo de cuánto ahorrar por mes.
- **Gráficos**: distribución por categoría, avance de cada presupuesto y salario vs. gastos de los últimos 6 meses.
- **Score crediticio estimado**: puntaje propio de 0 a 100 con nivel y recomendaciones, a partir de tus deudas, líneas de crédito, historial y salario. **No es el score oficial** de Equifax (Infocorp), Experian ni Sentinel; ese lo puedes anotar a mano.

## Instalación

### 1. Base de datos

Ejecuta los scripts en orden con SSMS, Azure Data Studio o `sqlcmd` (como administrador):

```bash
sqlcmd -S localhost -U sa -C -i sql/01_schema.sql   # crea la BD GestionCostos y las tablas
sqlcmd -S localhost -U sa -C -i sql/02_seed.sql     # categorías iniciales
sqlcmd -S localhost -U sa -C -i sql/03_usuario_app.sql  # usuario con permisos mínimos
sqlcmd -S localhost -U sa -C -i sql/04_score_crediticio.sql  # deudas y perfil crediticio
```

Los scripts son idempotentes (se pueden correr más de una vez). **Antes de ejecutar `03_usuario_app.sql`, cambia la contraseña** que trae.

> ¿No tienes SQL Server? Una opción rápida es Docker:
> ```bash
> docker run -d --name mssql -e ACCEPT_EULA=Y -e "MSSQL_SA_PASSWORD=TuClaveFuerte_123" -p 1433:1433 mcr.microsoft.com/mssql/server:2022-latest
> ```

### 2. Aplicación

```bash
npm install
cp .env.example .env     # en Windows: copy .env.example .env
# edita .env con tu servidor, usuario y contraseña
npm start
```

Abre http://127.0.0.1:3000

### Variables de entorno (`.env`)

| Variable | Descripción | Por defecto |
|---|---|---|
| `HOST` / `PORT` | Dirección y puerto del servidor | `127.0.0.1` / `3000` |
| `DB_SERVER` / `DB_PORT` | Servidor SQL Server | `localhost` / `1433` |
| `DB_NAME` | Base de datos | `GestionCostos` |
| `DB_USER` / `DB_PASSWORD` | Credenciales del usuario de la app | — |
| `DB_ENCRYPT` | Cifrar la conexión (obligatorio en Azure SQL) | `true` |
| `DB_TRUST_CERT` | Aceptar certificado autofirmado (SQL Server local) | `false` |
| `ALERTA_UMBRAL` | Fracción para la alerta de aviso | `0.8` |

La moneda se cambia en `public/app.js` (constante `MONEDA`, por defecto `PEN`).

> **¿Ya tenías la base creada?** Ejecuta solo `sql/04_score_crediticio.sql` y reinicia la app. No modifica tus datos.

## Score crediticio estimado

El cálculo está en `src/score.js`. Cada factor aporta puntos según su peso:

| Factor | Peso | Cómo se mide |
|---|---|---|
| Puntualidad | 35 | Mayor atraso de los últimos 12 meses, en los tramos de la SBS para consumo |
| Uso de tarjetas | 20 | Saldo usado ÷ línea de crédito (ideal: menos de 30%) |
| Carga de deuda | 15 | Pagos mensuales ÷ salario (ideal: menos de 30 a 35%) |
| Antigüedad | 15 | Tiempo desde tu primer crédito |
| Solicitudes recientes | 10 | Créditos pedidos en 6 meses |
| Variedad | 5 | Tipos de crédito vigentes |

- Niveles: bajo (menos de 50), medio (50 a 74) y alto (75 o más).
- Si un factor no aplica o falta el dato, su peso se reparte entre los demás.
- Un atraso de más de 8 días limita el puntaje máximo: 74, 60, 45 o 30 según el tramo.
- Usa el salario del mes elegido o, si falta, el último registrado antes.
- Los pesos se inspiran en los que publica FICO. Los niveles, curvas y topes son criterio propio: las centrales peruanas no publican su fórmula.

## Seguridad y buenas prácticas aplicadas

- **Sin datos sensibles**: no hay usuarios, contraseñas, cuentas bancarias ni datos personales; solo montos, fechas y categorías.
- **Sin login**, por eso el servidor escucha por defecto **solo en `127.0.0.1`** (tu PC). Si lo publicas en internet, cualquiera con la URL podría ver y cargar datos: en ese caso ponlo detrás de una VPN o de un proxy con autenticación.
- **Consultas 100% parametrizadas** (`request.input`), sin concatenar SQL → protegido contra inyección SQL.
- **Validación** de todos los datos en el servidor y restricciones `CHECK`/`UNIQUE`/`FOREIGN KEY` en la base.
- **Usuario de BD con permisos mínimos** (`db_datareader` + `db_datawriter`); no uses `sa` en la app.
- **Credenciales en `.env`**, excluido de git por `.gitignore`.
- **Frontend sin `innerHTML`** con datos del usuario (evita XSS) y cabeceras `Content-Security-Policy`, `X-Frame-Options` y `nosniff`.
- Los errores internos no se muestran al cliente; se registran en la consola del servidor.

## Estructura

```
gestion-costos/
├── public/            # landing (index.html, styles.css, app.js)
├── sql/               # 01_schema.sql, 02_seed.sql, 03_usuario_app.sql, 04_score_crediticio.sql
├── src/
│   ├── server.js      # Express, cabeceras de seguridad, manejo de errores
│   ├── routes.js      # API REST
│   ├── credito.js     # API de deudas y perfil crediticio
│   ├── score.js       # cálculo del score estimado
│   ├── db.js          # pool de conexión y helper de consultas parametrizadas
│   └── validate.js    # validaciones de entrada
├── .env.example
└── package.json
```

## Modelo de datos

```
Categorias (Id, Nombre, CategoriaPadreId → Categorias, Color, Activa)
Salarios   (Id, Anio, Mes, Monto)                 UNIQUE (Anio, Mes)
Gastos     (Id, Fecha, Monto, CategoriaId → Categorias, Descripcion)
Presupuestos (Id, CategoriaId → Categorias, Anio, Mes, Monto)  UNIQUE (CategoriaId, Anio, Mes)
MetasAhorro (Id, Nombre, MontoObjetivo, FechaObjetivo)
AportesMeta (Id, MetaId → MetasAhorro, Monto, Fecha)
Deudas (Id, Nombre, Tipo, Saldo, LineaCredito, PagoMensual)
PerfilCrediticio (Id = 1, PrimerCredito, PeorAtraso, Solicitudes6m, ScoreReal, ScoreRealCentral, ScoreRealFecha)
```

## API

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/api/categorias` | Árbol de categorías activas |
| POST | `/api/categorias` | `{ nombre, padreId?, color? }` |
| DELETE | `/api/categorias/:id` | Oculta la categoría y sus subcategorías |
| GET / PUT | `/api/salario?anio&mes` | Consultar / guardar `{ anio, mes, monto }` |
| GET | `/api/gastos?anio&mes` | Gastos del mes |
| POST | `/api/gastos` | `{ fecha, monto, categoriaId, descripcion? }` |
| DELETE | `/api/gastos/:id` | Eliminar gasto |
| PUT | `/api/presupuestos` | `{ anio, mes, categoriaId, monto }` (0 = sin tope) |
| GET / POST | `/api/metas` | Listar / crear `{ nombre, objetivo, fechaObjetivo? }` |
| POST | `/api/metas/:id/aportes` | `{ monto }` (negativo = retiro) |
| DELETE | `/api/metas/:id` | Eliminar meta |
| GET | `/api/resumen?anio&mes` | KPIs, alertas y datos de los gráficos |
| GET | `/api/credito?anio&mes` | Perfil, deudas y score estimado |
| PUT | `/api/credito/perfil` | `{ peorAtraso (0-5), primerCredito? (AAAA-MM), solicitudes6m }` |
| PUT | `/api/credito/score-real` | `{ score, central, fecha }` (score vacío = borrar) |
| POST / PUT | `/api/deudas` · `/api/deudas/:id` | `{ nombre, tipo, saldo, linea (solo tarjeta), pagoMensual }` |
| DELETE | `/api/deudas/:id` | Eliminar deuda |
| GET | `/api/health` | Estado de la conexión a la BD |

## Próximos pasos sugeridos

- Editar gastos (hoy se elimina y se vuelve a cargar).
- Gastos recurrentes (servicios mensuales automáticos).
- Exportar a Excel/CSV.
