/* =========================================================
   Categorías iniciales (idempotente)
   ========================================================= */
USE GestionCostos;
GO
SET NOCOUNT ON;
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;

DECLARE @Principales TABLE (Nombre NVARCHAR(80), Color CHAR(7));
INSERT INTO @Principales VALUES
    (N'Estudios',       '#4F46E5'),
    (N'Comida',         '#16A34A'),
    (N'Servicios',      '#0891B2'),
    (N'Salidas',        '#EA580C'),
    (N'Juegos',         '#9333EA'),
    (N'Gustos propios', '#DB2777');

INSERT INTO dbo.Categorias (Nombre, Color)
SELECT p.Nombre, p.Color
FROM @Principales p
WHERE NOT EXISTS (SELECT 1 FROM dbo.Categorias c
                  WHERE c.Nombre = p.Nombre AND c.CategoriaPadreId IS NULL AND c.Activa = 1);

DECLARE @Subs TABLE (Padre NVARCHAR(80), Nombre NVARCHAR(80));
INSERT INTO @Subs VALUES
    (N'Comida', N'Pollo'),
    (N'Comida', N'Carne'),
    (N'Comida', N'Verduras'),
    (N'Comida', N'Frutas'),
    (N'Comida', N'Lácteos'),
    (N'Comida', N'Abarrotes'),
    (N'Servicios', N'Luz'),
    (N'Servicios', N'Agua'),
    (N'Servicios', N'Internet'),
    (N'Servicios', N'Teléfono');

INSERT INTO dbo.Categorias (Nombre, CategoriaPadreId)
SELECT s.Nombre, p.Id
FROM @Subs s
JOIN dbo.Categorias p ON p.Nombre = s.Padre AND p.CategoriaPadreId IS NULL AND p.Activa = 1
WHERE NOT EXISTS (SELECT 1 FROM dbo.Categorias c
                  WHERE c.Nombre = s.Nombre AND c.CategoriaPadreId = p.Id AND c.Activa = 1);
GO
