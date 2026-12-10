-- =========================================================
-- RepairFlow 1.0 - Migración opcional
-- =========================================================
-- Esta migración agrega columnas y tablas opcionales para el catálogo y el
-- histórico de inventario. Si no se ejecuta, las bajas se guardan en localStorage.
--
-- Ejecutar en Supabase > SQL Editor. Es seguro volver a ejecutarlo.
-- =========================================================

-- 1. Bajas lógicas de personal y productos -----------------
ALTER TABLE public.usuarios
    ADD COLUMN IF NOT EXISTS activo boolean NOT NULL DEFAULT true;

ALTER TABLE public.refacciones
    ADD COLUMN IF NOT EXISTS activo boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_usuarios_activo
    ON public.usuarios (activo);

CREATE INDEX IF NOT EXISTS idx_refacciones_activo
    ON public.refacciones (activo);

-- 2. Comentarios de referencia ------------------------------
COMMENT ON COLUMN public.usuarios.activo IS
    'Baja lógica de técnicos/ingenieros. Un técnico con órdenes no debe eliminarse.';
COMMENT ON COLUMN public.refacciones.activo IS
    'Baja lógica de productos. Un producto con movimientos no debe eliminarse.';

-- 3. Catálogo sincronizado de estados de órdenes ----------------
-- El técnico solo consulta el estado. Administración y recepción gestionan
-- las transiciones; los estados personalizados se clasifican por grupo.
CREATE TABLE IF NOT EXISTS public.estados_orden (
    nombre text PRIMARY KEY,
    grupo text NOT NULL DEFAULT 'proceso'
        CHECK (grupo IN ('proceso', 'listo', 'entregado', 'cancelado', 'resguardo')),
    orden integer NOT NULL DEFAULT 100,
    activo boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.estados_orden ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "estados_orden_repairflow_acceso" ON public.estados_orden;
CREATE POLICY "estados_orden_repairflow_acceso"
    ON public.estados_orden
    FOR ALL
    USING (true)
    WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.estados_orden TO anon, authenticated;

INSERT INTO public.estados_orden (nombre, grupo, orden)
VALUES
    ('Recibido', 'proceso', 10),
    ('En proceso', 'proceso', 20),
    ('En diagnóstico', 'proceso', 30),
    ('En reparación', 'proceso', 40),
    ('En pruebas', 'proceso', 50),
    ('Listo para entrega', 'listo', 60),
    ('Entregado', 'entregado', 70),
    ('Cancelado', 'cancelado', 80),
    ('En resguardo', 'resguardo', 90)
ON CONFLICT (nombre) DO NOTHING;

COMMENT ON TABLE public.estados_orden IS
    'Estados configurables de órdenes; solo recepción/administración actualizan el estado.';

-- 4. Histórico diario de inventario ----------------------------
-- Permite comparar el valor del stock por día, mes y año desde que se habilita.
CREATE TABLE IF NOT EXISTS public.inventario_snapshots (
    fecha date NOT NULL,
    refaccion_id text NOT NULL,
    sku text,
    nombre text,
    categoria text,
    proveedor text,
    compatibilidad text,
    stock integer NOT NULL DEFAULT 0,
    precio_compra numeric(12, 2) NOT NULL DEFAULT 0,
    precio_venta numeric(12, 2) NOT NULL DEFAULT 0,
    valor_compra numeric(14, 2) NOT NULL DEFAULT 0,
    valor_venta numeric(14, 2) NOT NULL DEFAULT 0,
    PRIMARY KEY (fecha, refaccion_id)
);

CREATE INDEX IF NOT EXISTS idx_inventario_snapshots_fecha
    ON public.inventario_snapshots (fecha DESC);

ALTER TABLE public.inventario_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "inventario_snapshots_repairflow_acceso" ON public.inventario_snapshots;
CREATE POLICY "inventario_snapshots_repairflow_acceso"
    ON public.inventario_snapshots
    FOR ALL
    USING (true)
    WITH CHECK (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.inventario_snapshots TO anon, authenticated;

COMMENT ON TABLE public.inventario_snapshots IS
    'Instantánea del valor de inventario por refacción; histórico disponible desde la migración.';
