/* =========================================================
   Gestión de Costos - Esquema SQL Server
   Ejecutar en SSMS / Azure Data Studio / sqlcmd.
   Idempotente: se puede correr varias veces.
   ========================================================= */
IF DB_ID(N'GestionCostos') IS NULL
    CREATE DATABASE GestionCostos;
GO
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
GO
USE GestionCostos;
GO

/* Categorías y subcategorías (un nivel: padre -> hijo) */
IF OBJECT_ID(N'dbo.Categorias', N'U') IS NULL
CREATE TABLE dbo.Categorias (
    Id               INT IDENTITY(1,1) CONSTRAINT PK_Categorias PRIMARY KEY,
    Nombre           NVARCHAR(80)  NOT NULL,
    CategoriaPadreId INT           NULL CONSTRAINT FK_Categorias_Padre REFERENCES dbo.Categorias(Id),
    Color            CHAR(7)       NULL,          -- #RRGGBB para gráficos
    Activa           BIT           NOT NULL CONSTRAINT DF_Categorias_Activa DEFAULT (1),
    CreadoEn         DATETIME2(0)  NOT NULL CONSTRAINT DF_Categorias_CreadoEn DEFAULT (SYSDATETIME()),
    CONSTRAINT CK_Categorias_Nombre CHECK (LEN(LTRIM(RTRIM(Nombre))) > 0)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'UX_Categorias_Nombre_Padre')
    CREATE UNIQUE INDEX UX_Categorias_Nombre_Padre
        ON dbo.Categorias (Nombre, CategoriaPadreId) WHERE Activa = 1;
GO

/* Salario por mes */
IF OBJECT_ID(N'dbo.Salarios', N'U') IS NULL
CREATE TABLE dbo.Salarios (
    Id       INT IDENTITY(1,1) CONSTRAINT PK_Salarios PRIMARY KEY,
    Anio     SMALLINT      NOT NULL,
    Mes      TINYINT       NOT NULL CONSTRAINT CK_Salarios_Mes CHECK (Mes BETWEEN 1 AND 12),
    Monto    DECIMAL(12,2) NOT NULL CONSTRAINT CK_Salarios_Monto CHECK (Monto >= 0),
    CreadoEn DATETIME2(0)  NOT NULL CONSTRAINT DF_Salarios_CreadoEn DEFAULT (SYSDATETIME()),
    CONSTRAINT UX_Salarios_Periodo UNIQUE (Anio, Mes)
);
GO

/* Gastos */
IF OBJECT_ID(N'dbo.Gastos', N'U') IS NULL
CREATE TABLE dbo.Gastos (
    Id          INT IDENTITY(1,1) CONSTRAINT PK_Gastos PRIMARY KEY,
    Fecha       DATE          NOT NULL,
    Monto       DECIMAL(12,2) NOT NULL CONSTRAINT CK_Gastos_Monto CHECK (Monto > 0),
    CategoriaId INT           NOT NULL CONSTRAINT FK_Gastos_Categoria REFERENCES dbo.Categorias(Id),
    Descripcion NVARCHAR(200) NULL,
    CreadoEn    DATETIME2(0)  NOT NULL CONSTRAINT DF_Gastos_CreadoEn DEFAULT (SYSDATETIME())
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'IX_Gastos_Fecha')
    CREATE INDEX IX_Gastos_Fecha ON dbo.Gastos (Fecha) INCLUDE (Monto, CategoriaId);
GO

/* Presupuesto mensual por categoría principal (para alertas) */
IF OBJECT_ID(N'dbo.Presupuestos', N'U') IS NULL
CREATE TABLE dbo.Presupuestos (
    Id          INT IDENTITY(1,1) CONSTRAINT PK_Presupuestos PRIMARY KEY,
    CategoriaId INT           NOT NULL CONSTRAINT FK_Presupuestos_Categoria REFERENCES dbo.Categorias(Id),
    Anio        SMALLINT      NOT NULL,
    Mes         TINYINT       NOT NULL CONSTRAINT CK_Presupuestos_Mes CHECK (Mes BETWEEN 1 AND 12),
    Monto       DECIMAL(12,2) NOT NULL CONSTRAINT CK_Presupuestos_Monto CHECK (Monto >= 0),
    CONSTRAINT UX_Presupuestos UNIQUE (CategoriaId, Anio, Mes)
);
GO

/* Metas de ahorro */
IF OBJECT_ID(N'dbo.MetasAhorro', N'U') IS NULL
CREATE TABLE dbo.MetasAhorro (
    Id            INT IDENTITY(1,1) CONSTRAINT PK_MetasAhorro PRIMARY KEY,
    Nombre        NVARCHAR(100) NOT NULL,
    MontoObjetivo DECIMAL(12,2) NOT NULL CONSTRAINT CK_Metas_Objetivo CHECK (MontoObjetivo > 0),
    FechaObjetivo DATE          NULL,
    CreadoEn      DATETIME2(0)  NOT NULL CONSTRAINT DF_Metas_CreadoEn DEFAULT (SYSDATETIME())
);
GO

/* Aportes a metas (historial; el ahorrado es la suma) */
IF OBJECT_ID(N'dbo.AportesMeta', N'U') IS NULL
CREATE TABLE dbo.AportesMeta (
    Id       INT IDENTITY(1,1) CONSTRAINT PK_AportesMeta PRIMARY KEY,
    MetaId   INT           NOT NULL CONSTRAINT FK_Aportes_Meta REFERENCES dbo.MetasAhorro(Id) ON DELETE CASCADE,
    Monto    DECIMAL(12,2) NOT NULL CONSTRAINT CK_Aportes_Monto CHECK (Monto <> 0),
    Fecha    DATE          NOT NULL CONSTRAINT DF_Aportes_Fecha DEFAULT (CAST(SYSDATETIME() AS DATE))
);
GO
