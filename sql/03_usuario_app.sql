/* =========================================================
   Usuario de la aplicación con permisos mínimos (no usar "sa").
   Cambia la contraseña antes de ejecutar y úsala en tu .env
   ========================================================= */
USE master;
GO
IF NOT EXISTS (SELECT 1 FROM sys.server_principals WHERE name = N'gestion_app')
    CREATE LOGIN gestion_app WITH PASSWORD = N'Cambia_Esta_Clave_123!', CHECK_POLICY = ON;
GO
USE GestionCostos;
GO
IF NOT EXISTS (SELECT 1 FROM sys.database_principals WHERE name = N'gestion_app')
    CREATE USER gestion_app FOR LOGIN gestion_app;
GO
-- Solo lectura/escritura de datos: no puede crear ni borrar tablas
ALTER ROLE db_datareader ADD MEMBER gestion_app;
ALTER ROLE db_datawriter ADD MEMBER gestion_app;
GO
