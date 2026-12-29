/* =========================================================
   Score crediticio estimado: deudas y perfil crediticio.
   Requiere 01_schema.sql. Idempotente: se puede correr varias veces.
   No modifica las tablas existentes. El usuario gestion_app ya tiene
   permisos sobre estas tablas por sus roles de lectura/escritura.
   ========================================================= */
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO
USE GestionCostos;
GO

/* Deudas vigentes. Solo un nombre de referencia y montos:
   nunca números de tarjeta ni de cuenta. */
IF OBJECT_ID(N'dbo.Deudas', N'U') IS NULL
CREATE TABLE dbo.Deudas (
    Id           INT IDENTITY(1,1) CONSTRAINT PK_Deudas PRIMARY KEY,
    Nombre       NVARCHAR(80)  NOT NULL CONSTRAINT CK_Deudas_Nombre CHECK (LEN(LTRIM(RTRIM(Nombre))) > 0),
    Tipo         VARCHAR(12)   NOT NULL CONSTRAINT CK_Deudas_Tipo
                 CHECK (Tipo IN ('tarjeta', 'personal', 'vehicular', 'hipotecario', 'otro')),
    Saldo        DECIMAL(12,2) NOT NULL CONSTRAINT CK_Deudas_Saldo CHECK (Saldo >= 0),
    LineaCredito DECIMAL(12,2) NULL,            -- solo tarjetas
    PagoMensual  DECIMAL(12,2) NOT NULL CONSTRAINT CK_Deudas_Pago CHECK (PagoMensual >= 0),
    CreadoEn     DATETIME2(0)  NOT NULL CONSTRAINT DF_Deudas_CreadoEn DEFAULT (SYSDATETIME()),
    CONSTRAINT CK_Deudas_Linea CHECK (
        (Tipo = 'tarjeta' AND LineaCredito IS NOT NULL AND LineaCredito > 0)
        OR (Tipo <> 'tarjeta' AND LineaCredito IS NULL))
);
GO

/* Perfil crediticio: una sola fila (la app es de un solo usuario) */
IF OBJECT_ID(N'dbo.PerfilCrediticio', N'U') IS NULL
CREATE TABLE dbo.PerfilCrediticio (
    Id               TINYINT      NOT NULL CONSTRAINT PK_PerfilCrediticio PRIMARY KEY
                     CONSTRAINT CK_Perfil_UnaFila CHECK (Id = 1),
    PrimerCredito    DATE         NULL,          -- mes del primer crédito (NULL = sin dato)
    PeorAtraso       TINYINT      NULL CONSTRAINT CK_Perfil_Atraso CHECK (PeorAtraso BETWEEN 0 AND 5),
    Solicitudes6m    TINYINT      NOT NULL CONSTRAINT DF_Perfil_Solicitudes DEFAULT (0),
    ScoreReal        SMALLINT     NULL CONSTRAINT CK_Perfil_ScoreReal CHECK (ScoreReal BETWEEN 0 AND 999),
    ScoreRealCentral NVARCHAR(40) NULL,
    ScoreRealFecha   DATE         NULL
);
GO
