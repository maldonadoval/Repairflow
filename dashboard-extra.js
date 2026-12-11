// dashboard-extra.js
// Módulo administrativo complementario: clientes, proveedores, reportes con filtros,
// exportación completa a Excel, bajas lógicas y control de personal.
// Funciona con el esquema actual de Supabase y usa respaldos locales cuando alguna
// columna opcional (por ejemplo "activo") todavía no existe.

(function () {
    'use strict';

    const CLAVE_TEC_INACTIVOS = 'repairflow_admin_tecnicos_inactivos';
    const CLAVE_PROD_INACTIVOS = 'repairflow_admin_productos_inactivos';
    const CLAVE_PROVEEDORES_ADMIN = 'repairflow_admin_proveedores';

    let ordenesExtra = [];
    let refaccionesExtra = [];
    let tecnicosExtra = [];

    let clientesExtra = [];
    let proveedoresExtra = [];

    let historialClienteActual = null;
    let proveedorActual = null;

    let ordenesListas = false;
    let refaccionesListas = false;
    let tecnicosListos = false;

    const enCurso = { ordenes: null, refacciones: null, tecnicos: null };

    let timerToastAdmin = null;

    // =========================================================
    // UTILIDADES GENERALES
    // =========================================================
    function normalizar(texto) {
        return String(texto || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .trim();
    }

    function esc(valor) {
        return String(valor == null ? '' : valor).replace(/[&<>"']/g, (c) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;'
        }[c]));
    }

    function codAttr(valor) {
        return encodeURIComponent(String(valor == null ? '' : valor));
    }

    function dinero(valor) {
        const n = Number(valor) || 0;
        return '$' + n.toLocaleString('es-MX', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
    }

    function numero(valor) {
        return Number(valor) || 0;
    }

    function isoLocal(fechaObj) {
        const anio = fechaObj.getFullYear();
        const mes = String(fechaObj.getMonth() + 1).padStart(2, '0');
        const dia = String(fechaObj.getDate()).padStart(2, '0');
        return `${anio}-${mes}-${dia}`;
    }

    function hoyISO() {
        return isoLocal(new Date());
    }

    function mostrarFecha(valor) {
        if (!valor) return '-';
        const txt = String(valor).slice(0, 10);
        const partes = txt.split('-');
        if (partes.length !== 3) return txt;
        return `${partes[2]}/${partes[1]}/${partes[0]}`;
    }

    function fechaRegistroOrden(orden) {
        const cruda = orden.fecha || orden.created_at || orden.fecha_cita || '';
        return String(cruda).slice(0, 10);
    }

    function fechaCitaOrden(orden) {
        const cruda = orden.fecha_cita || orden.fecha || orden.created_at || '';
        return String(cruda).slice(0, 10);
    }

    function leerCacheGlobal(nombre) {
        try {
            if (nombre === 'cacheOrdenes' && typeof cacheOrdenes !== 'undefined' && Array.isArray(cacheOrdenes)) {
                return cacheOrdenes;
            }
            if (nombre === 'cacheRefacciones' && typeof cacheRefacciones !== 'undefined' && Array.isArray(cacheRefacciones)) {
                return cacheRefacciones;
            }
            if (nombre === 'cacheTecnicos' && typeof cacheTecnicos !== 'undefined' && Array.isArray(cacheTecnicos)) {
                return cacheTecnicos;
            }
        } catch (_) {
            // La variable global aún no existe.
        }
        return [];
    }

    function leerSet(clave) {
        try {
            const crudo = JSON.parse(localStorage.getItem(clave) || '[]');
            return new Set(Array.isArray(crudo) ? crudo.map(String) : []);
        } catch (_) {
            return new Set();
        }
    }

    function guardarSet(clave, set) {
        try {
            localStorage.setItem(clave, JSON.stringify(Array.from(set)));
        } catch (_) {
            // Almacenamiento no disponible.
        }
    }

    function leerProveedoresAdministrados() {
        try {
            const lista = JSON.parse(localStorage.getItem(CLAVE_PROVEEDORES_ADMIN) || '[]');
            return Array.isArray(lista) ? lista.filter(Boolean).map(String) : [];
        } catch (_) {
            return [];
        }
    }

    function guardarProveedoresAdministrados(lista) {
        try {
            localStorage.setItem(CLAVE_PROVEEDORES_ADMIN, JSON.stringify([...new Set(lista.map(String))]));
        } catch (_) {
            mostrarToastAdmin('No se pudo guardar', 'El navegador no permitió actualizar el catálogo de proveedores.', 'error');
        }
    }

    function valorActivoBooleano(valor) {
        if (valor === undefined || valor === null || valor === '') return null;
        if (valor === false || valor === 0 || valor === '0') return false;
        const txt = normalizar(valor);
        if (txt === 'false' || txt === 'inactivo' || txt === 'no') return false;
        return true;
    }

    function claveRegistro(item) {
        if (!item) return '';
        return String(item.id != null ? item.id : (item.sku || item.nombre || item.correo || ''));
    }

    function productoActivo(item) {
        const flag = valorActivoBooleano(item.activo);
        if (flag === true) return true;
        if (flag === false) return false;
        return !leerSet(CLAVE_PROD_INACTIVOS).has(claveRegistro(item));
    }

    function tecnicoActivo(item) {
        const flag = valorActivoBooleano(item.activo);
        if (flag === true) return true;
        if (flag === false) return false;
        return !leerSet(CLAVE_TEC_INACTIVOS).has(claveRegistro(item));
    }

    function nombreProducto(item) {
        return item.nombre || item.descripcion || 'Sin descripción';
    }

    function ordenFinalizada(orden) {
        if (orden.estatus && typeof window.repairflowEstadoFinalizado === 'function') return window.repairflowEstadoFinalizado(orden.estatus);
        const est = normalizar(orden.estatus);
        if (est === 'cancelado' || est === 'abandonado' || est === 'resguardo') return false;
        return est === 'entregado'
            || est === 'listo para entrega'
            || est === 'listo'
            || numero(orden.etapa_index) >= 5;
    }

    function cobradoOrden(orden) {
        const total = numero(orden.costo);
        const anticipo = numero(orden.anticipo);
        return ordenFinalizada(orden) ? Math.max(total, anticipo) : anticipo;
    }

    function saldoOrden(orden) {
        return Math.max(0, numero(orden.costo) - numero(orden.anticipo));
    }

    function categoriaMetodo(metodo) {
        const txt = normalizar(metodo);
        if (txt.includes('tarjeta')) return 'Tarjeta';
        if (txt.includes('transfer') || txt.includes('digital') || txt.includes('deposito')) return 'Transferencia';
        return 'Efectivo';
    }

    function etiquetaPrioridad(prioridad) {
        const p = normalizar(prioridad);
        if (p === 'urgente') return 'Urgente';
        if (p === 'garantia' || p === 'reingreso') return 'Garantía / reingreso';
        return 'Normal';
    }

    function badgePrioridad(prioridad) {
        const p = normalizar(prioridad);
        if (p === 'urgente') return '<span class="badge-tag tag-danger">Urgente</span>';
        if (p === 'garantia' || p === 'reingreso') return '<span class="badge-tag tag-warning">Garantía</span>';
        return '<span class="badge-inactivo">Normal</span>';
    }

    function badgeEstatus(estatus, orden) {
        if (orden && window.repairflowOrdenVencida?.(orden)) return window.repairflowChipVencida(orden);
        const est = normalizar(estatus);
        const esFinal = typeof window.repairflowEstadoFinalizado === 'function'
            ? window.repairflowEstadoFinalizado(estatus)
            : est === 'entregado' || est === 'listo para entrega' || est === 'listo';
        return `<span class="status ${esFinal ? 'status-ready' : 'status-process'}">${esc(estatus || 'Recibido')}</span>`;
    }

    function mostrarToastAdmin(titulo, mensaje, tipo) {
        const toast = document.getElementById('adminToast');
        const elTitulo = document.getElementById('adminToastTitulo');
        const elMensaje = document.getElementById('adminToastMensaje');
        if (!toast || !elTitulo || !elMensaje) {
            console.log(`[Admin] ${titulo}: ${mensaje}`);
            return;
        }

        elTitulo.textContent = titulo || 'Listo';
        elMensaje.textContent = mensaje || '';
        const icono = toast.querySelector('i');
        if (icono) {
            if (tipo === 'error') {
                icono.className = 'fa-solid fa-circle-exclamation';
                icono.style.color = '#f87171';
            } else if (tipo === 'aviso') {
                icono.className = 'fa-solid fa-triangle-exclamation';
                icono.style.color = '#fbbf24';
            } else {
                icono.className = 'fa-solid fa-circle-check';
                icono.style.color = '#4ade80';
            }
        }

        toast.style.display = 'flex';
        clearTimeout(timerToastAdmin);
        timerToastAdmin = setTimeout(() => {
            toast.style.display = 'none';
        }, 4600);
    }

    function abrirModal(id) {
        const modal = document.getElementById(id);
        if (modal) modal.style.display = 'flex';
    }

    function cerrarModal(id) {
        const modal = document.getElementById(id);
        if (modal) modal.style.display = 'none';
    }

    function datosEmpresa() {
        return {
            nombre: document.getElementById('cfg-nombre')?.value || 'RepairFlow Taller Central',
            rfc: document.getElementById('cfg-rfc')?.value || 'DPR240315XX1',
            telefono: document.getElementById('cfg-telefono')?.value || '+52 (664) 123-4567'
        };
    }

    function abrirVentanaImpresion(titulo, subtitulo, contenidoHTML) {
        const empresa = datosEmpresa();
        let frame = document.getElementById('repairflowAdminPrintFrame');
        if (!frame) {
            frame = document.createElement('iframe');
            frame.id = 'repairflowAdminPrintFrame';
            frame.setAttribute('aria-hidden', 'true');
            frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:900px;height:700px;border:0;opacity:0;pointer-events:none;';
            document.body.appendChild(frame);
        }
        const ventana = frame.contentWindow;
        const documento = ventana.document;

        const fecha = new Date().toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' });
        documento.open();
        documento.write(`<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<title>${esc(titulo)}</title>
<style>
    * { box-sizing: border-box; }
    body { font-family: Arial, Helvetica, sans-serif; color: #0f172a; margin: 24px; font-size: 11px; }
    header { border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 16px; display: flex; justify-content: space-between; gap: 18px; }
    header h1 { margin: 0 0 3px 0; font-size: 17px; text-transform: uppercase; letter-spacing: .04em; }
    header p { margin: 0; color: #475569; font-size: 10px; }
    h2 { margin: 0 0 4px 0; font-size: 14px; }
    .subtitulo { color: #475569; margin: 0 0 14px 0; font-size: 10.5px; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #94a3b8; padding: 5px 6px; text-align: left; vertical-align: top; }
    th { background: #e2e8f0; font-size: 9.5px; text-transform: uppercase; letter-spacing: .02em; }
    td { font-size: 10px; }
    tbody tr:nth-child(even) td { background: #f8fafc; }
    .num { text-align: right; white-space: nowrap; }
    .centro { text-align: center; }
    footer { margin-top: 18px; border-top: 1px solid #cbd5e1; padding-top: 7px; font-size: 9px; color: #64748b; display: flex; justify-content: space-between; }
    .kpis { display: flex; gap: 10px; flex-wrap: wrap; margin: 12px 0 4px 0; }
    .kpi { border: 1px solid #cbd5e1; border-left: 4px solid #1e40af; padding: 6px 10px; min-width: 130px; }
    .kpi span { display: block; color: #475569; font-size: 8.5px; text-transform: uppercase; font-weight: bold; }
    .kpi strong { font-size: 13px; }
    @page { size: auto; margin: 12mm; }
</style>
</head>
<body>
    <header>
        <div>
            <h1>${esc(empresa.nombre)}</h1>
            <p>RFC: ${esc(empresa.rfc)} • Tel: ${esc(empresa.telefono)} • Sistema RepairFlow</p>
        </div>
        <div style="text-align:right;">
            <h2>${esc(titulo)}</h2>
            <p>${esc(subtitulo || '')}</p>
            <p>Emitido: ${esc(fecha)}</p>
        </div>
    </header>
    ${contenidoHTML}
    <footer>
        <span>RepairFlow • Digital Processes S.A. de C.V.</span>
        <span>${esc(fecha)}</span>
    </footer>
</body>
</html>`);
        documento.close();
        setTimeout(() => {
            try {
                ventana.focus();
                ventana.print();
            } catch (error) {
                mostrarToastAdmin('No se pudo imprimir', 'Vuelve a intentarlo desde el reporte.', 'error');
            }
        }, 300);
    }

    // =========================================================
    // CARGA DE DATOS (CON RESPALDO EN CACHÉS DEL DASHBOARD)
    // =========================================================
    async function cargarOrdenes(force) {
        if (!force && ordenesListas) return ordenesExtra;
        if (enCurso.ordenes) return enCurso.ordenes;

        enCurso.ordenes = (async () => {
            if (typeof supabaseClient === 'undefined') {
                ordenesExtra = leerCacheGlobal('cacheOrdenes');
                ordenesListas = true;
                return ordenesExtra;
            }

            try {
                const { data, error } = await supabaseClient
                    .from('ordenes')
                    .select('*');

                if (!error && Array.isArray(data)) {
                    ordenesExtra = data;
                    ordenesListas = true;
                    return ordenesExtra;
                }
            } catch (e) {
                console.warn('No se pudieron cargar las órdenes para el panel extra:', e);
            }

            const respaldo = leerCacheGlobal('cacheOrdenes');
            if (respaldo.length) ordenesExtra = respaldo;
            ordenesListas = true;
            return ordenesExtra;
        })();

        try {
            return await enCurso.ordenes;
        } finally {
            enCurso.ordenes = null;
        }
    }

    function obtenerOrdenesBase() {
        if (ordenesExtra.length) return ordenesExtra;
        const respaldo = leerCacheGlobal('cacheOrdenes');
        if (respaldo.length) ordenesExtra = respaldo;
        return ordenesExtra;
    }

    async function cargarRefacciones(force) {
        if (!force && refaccionesListas) return refaccionesExtra;
        if (enCurso.refacciones) return enCurso.refacciones;

        enCurso.refacciones = (async () => {
            if (typeof supabaseClient === 'undefined') {
                refaccionesExtra = leerCacheGlobal('cacheRefacciones');
                refaccionesListas = true;
                return refaccionesExtra;
            }

            try {
                const { data, error } = await supabaseClient.rpc('obtener_inventario_admin');
                if (!error && Array.isArray(data)) {
                    refaccionesExtra = data;
                    refaccionesListas = true;
                    return refaccionesExtra;
                }
            } catch (e) {
                console.warn('RPC de inventario no disponible para el panel extra:', e);
            }

            try {
                const { data, error } = await supabaseClient
                    .from('refacciones')
                    .select('*');
                if (!error && Array.isArray(data)) {
                    refaccionesExtra = data;
                    refaccionesListas = true;
                    return refaccionesExtra;
                }
            } catch (_) {
                // Se intenta el respaldo local.
            }

            const respaldo = leerCacheGlobal('cacheRefacciones');
            if (respaldo.length) refaccionesExtra = respaldo;
            refaccionesListas = true;
            return refaccionesExtra;
        })();

        try {
            const resultado = await enCurso.refacciones;
            sincronizarCacheRefacciones();
            sincronizarProveedoresEnSelectores();
            return resultado;
        } finally {
            enCurso.refacciones = null;
        }
    }

    function sincronizarCacheRefacciones() {
        try {
            if (typeof cacheRefacciones === 'undefined' || !Array.isArray(cacheRefacciones)) return;
            const ids = new Set(cacheRefacciones.map((item) => String(item.id)));
            refaccionesExtra.forEach((item) => {
                if (!ids.has(String(item.id))) {
                    cacheRefacciones.push(item);
                    ids.add(String(item.id));
                }
            });
        } catch (_) {
            // El caché global no está disponible.
        }
    }

    function obtenerRefaccionesBase() {
        if (refaccionesExtra.length) return refaccionesExtra;
        const respaldo = leerCacheGlobal('cacheRefacciones');
        if (respaldo.length) refaccionesExtra = respaldo;
        return refaccionesExtra;
    }

    async function cargarTecnicos(force) {
        if (!force && tecnicosListos) return tecnicosExtra;
        if (enCurso.tecnicos) return enCurso.tecnicos;

        enCurso.tecnicos = (async () => {
            if (typeof supabaseClient === 'undefined') {
                tecnicosExtra = leerCacheGlobal('cacheTecnicos');
                tecnicosListos = true;
                return tecnicosExtra;
            }

            try {
                const { data, error } = await supabaseClient
                    .from('usuarios')
                    .select('*')
                    .or('rol.ilike.%tecnico%,rol.ilike.%ingeniero%');

                if (!error && Array.isArray(data)) {
                    tecnicosExtra = data;
                    tecnicosListos = true;
                    return tecnicosExtra;
                }
            } catch (e) {
                console.warn('No se pudieron cargar los técnicos para el panel extra:', e);
            }

            const respaldo = leerCacheGlobal('cacheTecnicos');
            if (respaldo.length) tecnicosExtra = respaldo;
            tecnicosListos = true;
            return tecnicosExtra;
        })();

        try {
            return await enCurso.tecnicos;
        } finally {
            enCurso.tecnicos = null;
        }
    }

    // =========================================================
    // INVENTARIO: ORDEN, BAJAS Y ELIMINACIÓN SEGURA
    // =========================================================
    function ordenarInventario(items, criterio) {
        const lista = [...items];
        const porTexto = (a, b, campo) => normalizar(campo(a)).localeCompare(normalizar(campo(b)), 'es');

        switch (criterio) {
            case 'nombre_asc':
                return lista.sort((a, b) => porTexto(a, b, nombreProducto));
            case 'stock_asc':
                return lista.sort((a, b) => numero(a.stock) - numero(b.stock));
            case 'stock_desc':
                return lista.sort((a, b) => numero(b.stock) - numero(a.stock));
            case 'proveedor_asc':
                return lista.sort((a, b) => porTexto(a, b, (x) => x.proveedor || 'Sin proveedor'));
            case 'valor_desc':
                return lista.sort((a, b) => (numero(b.precio_compra) * numero(b.stock)) - (numero(a.precio_compra) * numero(a.stock)));
            default:
                return lista.sort((a, b) => {
                    const cat = porTexto(a, b, (x) => obtenerNombreCategoriaLegible(x.categoria));
                    return cat !== 0 ? cat : porTexto(a, b, nombreProducto);
                });
        }
    }

    function renderizarInventarioAdmin(items) {
        const tbody = document.getElementById('tablaInventario');
        if (!tbody) return;

        const lista = Array.isArray(items) ? items : [];
        if (!lista.length) {
            tbody.innerHTML = '<tr><td colspan="4" class="admin-empty">No se encontraron coincidencias con estos filtros.</td></tr>';
            document.getElementById('paginadorInventarioAdmin')?.replaceChildren();
            return;
        }

        const criterio = document.getElementById('ordenInventarioAdmin')?.value || 'categoria_asc';
        const ordenados = ordenarInventario(lista, criterio);
        const visibles = window.repairflowPaginar('admin-inventory', ordenados, 5, 'paginadorInventarioAdmin', () => renderizarInventarioAdmin(items));

        tbody.innerHTML = visibles.map((item) => {
            const activo = productoActivo(item);
            const stock = numero(item.stock);
            let estatusBadge = '<span class="status status-ready">En stock</span>';
            if (stock === 0) {
                estatusBadge = '<span class="badge-tag tag-danger">Agotado</span>';
            } else if (stock <= 3) {
                estatusBadge = '<span class="badge-tag tag-warning">Stock bajo</span>';
            }
            if (!activo) {
                estatusBadge = '<span class="badge-inactivo">Inactivo</span>';
            }

            const idAttr = esc(item.id);
            const toggle = activo
                ? `<button type="button" class="btn-mini btn-mini-danger" data-admin-action="desactivar-producto" data-id="${idAttr}">Desactivar</button>`
                : `<button type="button" class="btn-mini btn-mini-success" data-admin-action="reactivar-producto" data-id="${idAttr}">Reactivar</button>`;

            return `
                <tr class="${activo ? '' : 'fila-inactiva'} order-summary-row">
                    <td><strong class="table-primary-line">${esc(nombreProducto(item))}</strong><small class="table-secondary-line">${esc(item.sku || 'Sin SKU')}</small></td>
                    <td>${esc(obtenerNombreCategoriaLegible(item.categoria))}</td>
                    <td class="stock-status-cell"><strong class="mono-text stock-count">${stock} pza${stock === 1 ? '' : 's'}.</strong>${estatusBadge}</td>
                    <td><button type="button" class="btn-expand-row" data-open-label="Más acciones" data-close-label="Ocultar" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i><span class="expand-label">Más acciones</span></button></td>
                </tr>
                <tr class="order-detail-row" hidden>
                    <td colspan="4">
                        <div class="order-detail-grid">
                            <span><b>Proveedor:</b> ${esc(item.proveedor || 'Sin proveedor')}</span>
                            <span><b>Compatibilidad:</b> ${esc(item.compatibilidad || 'Universal')}</span>
                            <span><b>Precio de compra:</b> ${dinero(item.precio_compra)}</span>
                            <span><b>Precio de venta:</b> ${dinero(item.precio_venta)}</span>
                        </div>
                        <div class="order-detail-actions">
                            <button class="btn-action" data-id="${idAttr}">Editar</button>
                            ${toggle}
                            <button type="button" class="btn-mini btn-mini-danger" data-admin-action="eliminar-producto" data-id="${idAttr}">Eliminar</button>
                        </div>
                    </td>
                </tr>`;
        }).join('');
    }

    // Listas de los desplegables con búsqueda de Stock (se leen al abrirlos)
    const contarPiezas = n => `${n} pieza${n === 1 ? '' : 's'}`;
    function opcionesEquipoStockAdmin() {
        const conteo = new Map();
        obtenerRefaccionesBase().forEach(item => {
            const modelo = String(item.compatibilidad || '').trim();
            if (modelo && !/^seg[uú]n /i.test(modelo)) conteo.set(modelo, (conteo.get(modelo) || 0) + 1);
        });
        return [...conteo].map(([valor, n]) => ({ valor, detalle: contarPiezas(n) }));
    }
    function opcionesCategoriaStockAdmin() {
        const conteo = new Map();
        obtenerRefaccionesBase().forEach(item => {
            const etiqueta = obtenerNombreCategoriaLegible(item.categoria);
            conteo.set(etiqueta, (conteo.get(etiqueta) || 0) + 1);
        });
        // También las categorías del catálogo aunque aún no tengan piezas
        [...(document.getElementById('filtro-categoria')?.options || [])].filter(o => o.value).forEach(o => {
            const etiqueta = obtenerNombreCategoriaLegible(o.value);
            if (!conteo.has(etiqueta)) conteo.set(etiqueta, 0);
        });
        return [...conteo].map(([valor, n]) => ({ valor, detalle: contarPiezas(n) }));
    }
    function opcionesProveedorStockAdmin() {
        const conteo = new Map();
        obtenerRefaccionesBase().forEach(item => {
            const nombre = String(item.proveedor || '').trim();
            if (nombre) conteo.set(nombre, (conteo.get(nombre) || 0) + 1);
        });
        // Proveedores dados de alta en el catálogo (aunque no tengan piezas)
        leerProveedoresAdministrados().forEach(nombre => {
            const n = String(nombre || '').trim();
            if (n && ![...conteo.keys()].some(k => normalizar(k) === normalizar(n))) conteo.set(n, 0);
        });
        return [...conteo].map(([valor, n]) => ({ valor, detalle: contarPiezas(n) }));
    }

    function filtrosInventarioActuales() {
        // SKU: solo los que EMPIEZAN con lo escrito (como el folio en Resumen y Finanzas)
        const sku = normalizar(document.getElementById('buscar-refaccion')?.value || '').replace(/\s+/g, '');
        const equipo = normalizar(document.getElementById('invEquipo')?.value || '');
        const cat = normalizar(document.getElementById('invCategoria')?.value || '');
        const prov = normalizar(document.getElementById('invProveedor')?.value || '');
        const estado = document.getElementById('invEstado')?.value || '';
        const rango = rangoPeriodoAdmin('inv');

        return obtenerRefaccionesBase().filter((item) => {
            const skuItem = normalizar(item.sku || '').replace(/\s+/g, '');
            const equipoItem = normalizar(`${item.compatibilidad || ''} ${nombreProducto(item)}`);
            const catRaw = normalizar(item.categoria || '');
            const catLegible = normalizar(obtenerNombreCategoriaLegible(item.categoria));
            const provItem = normalizar(item.proveedor || '');
            return (!sku || skuItem.startsWith(sku))
                && (!equipo || equipoItem.includes(equipo))
                && (!cat || catRaw.includes(cat) || catLegible.includes(cat))
                && (!prov || provItem.includes(prov))
                && coincideEstadoStockAdmin(item, estado)
                && rango.dentro(fechaAltaRefaccion(item));
        });
    }

    // Estado del stock de una pieza (mismo criterio en Stock y Proveedores)
    function coincideEstadoStockAdmin(item, estado) {
        if (!estado) return true;
        const stock = numero(item.stock);
        const activo = productoActivo(item);
        return (estado === 'bajo' && activo && stock > 0 && stock <= 3)
            || (estado === 'agotado' && stock === 0)
            || (estado === 'inactivo' && !activo);
    }

    // Categoría escrita o elegida: coincide con el nombre interno o el legible
    function coincideCategoriaAdmin(item, cat) {
        if (!cat) return true;
        return normalizar(item.categoria || '').includes(cat) || normalizar(obtenerNombreCategoriaLegible(item.categoria)).includes(cat);
    }

    function repintarInventario() {
        window.repairflowResetPagina('admin-inventory');
        renderizarInventarioAdmin(filtrosInventarioActuales());
        if (typeof window.renderizarValorStockAdmin === 'function') window.renderizarValorStockAdmin();
    }
    window.RFStockFiltradas = () => filtrosInventarioActuales();

    function obtenerInventarioParaReporteAdmin() {
        const criterio = document.getElementById('ordenInventarioAdmin')?.value || 'categoria_asc';
        return ordenarInventario(filtrosInventarioActuales(), criterio);
    }

    // ---------------------------------------------------------
    // Reportes formales (Excel + PDF) con lo filtrado en pantalla
    // ---------------------------------------------------------
    const filtroTxt = (id, vacio) => window.RFReporte.textoFiltro(id, vacio);

    function generarReporteAdmin(formato, spec, etiqueta) {
        if (!window.RFReporte) {
            mostrarToastAdmin('Reporte no disponible', 'No se cargó el generador de reportes.', 'error');
            return;
        }
        const ok = formato === 'pdf' ? window.RFReporte.pdf(spec) : window.RFReporte.excel(spec);
        if (ok && formato !== 'pdf') mostrarToastAdmin('Reporte generado', `${spec.filas.length} ${etiqueta} con los filtros actuales.`);
    }

    function specInventarioAdmin() {
        const lista = obtenerInventarioParaReporteAdmin();
        const estatusDe = item => {
            const stock = numero(item.stock);
            if (!productoActivo(item)) return 'Inactivo';
            return stock === 0 ? 'Agotado' : (stock <= 3 ? 'Stock bajo' : 'Disponible');
        };
        const valorCompra = lista.reduce((t, i) => t + numero(i.stock) * numero(i.precio_compra), 0);
        const valorVenta = lista.reduce((t, i) => t + numero(i.stock) * numero(i.precio_venta), 0);
        return {
            titulo: 'Reporte de stock',
            descripcion: 'Existencias, proveedor y valor del inventario de refacciones según los filtros de la pantalla Stock.',
            archivo: 'RepairFlow_Stock',
            filtros: [
                ...(filtroTxt('buscar-refaccion', '') ? [['SKU (empieza con)', filtroTxt('buscar-refaccion', '')]] : []),
                ...(filtroTxt('invEquipo', '') ? [['Equipo / modelo', filtroTxt('invEquipo', '')]] : []),
                ['Categoría', filtroTxt('invCategoria', 'Todas')],
                ['Proveedor', filtroTxt('invProveedor', 'Todos')],
                ['Estado del stock', filtroTxt('invEstado')],
                ['Fecha de alta', rangoPeriodoAdmin('inv').etiqueta.replace(/^Alta: /, '')],
                ['Orden', filtroTxt('ordenInventarioAdmin')]
            ],
            resumen: [
                { etiqueta: 'Refacciones', valor: lista.length, tipo: 'numero' },
                { etiqueta: 'Unidades en stock', valor: lista.reduce((t, i) => t + numero(i.stock), 0), tipo: 'numero' },
                { etiqueta: 'Por reordenar (≤3)', valor: lista.filter(i => numero(i.stock) <= 3).length, tipo: 'numero' },
                { etiqueta: 'Valor a costo', valor: valorCompra, tipo: 'moneda' },
                { etiqueta: 'Valor a precio de venta', valor: valorVenta, tipo: 'moneda' },
                { etiqueta: 'Utilidad potencial', valor: valorVenta - valorCompra, tipo: 'moneda' }
            ],
            columnas: [
                { titulo: 'SKU', tipo: 'texto', ancho: 13 },
                { titulo: 'Refacción', tipo: 'texto', ancho: 34 },
                { titulo: 'Categoría', tipo: 'texto', ancho: 20 },
                { titulo: 'Proveedor', tipo: 'texto', ancho: 20 },
                { titulo: 'Compatibilidad', tipo: 'texto', ancho: 22, pdf: false },
                { titulo: 'Stock', tipo: 'numero', ancho: 9, total: true },
                { titulo: 'Estatus', tipo: 'texto', ancho: 12 },
                { titulo: 'Precio compra', tipo: 'moneda', ancho: 14 },
                { titulo: 'Precio venta', tipo: 'moneda', ancho: 14 },
                { titulo: 'Valor en stock', tipo: 'moneda', ancho: 16, total: true }
            ],
            filas: lista.map(item => [
                item.sku || '', nombreProducto(item), obtenerNombreCategoriaLegible(item.categoria), item.proveedor || 'Sin proveedor',
                item.compatibilidad || 'Universal', numero(item.stock), estatusDe(item), numero(item.precio_compra), numero(item.precio_venta),
                numero(item.stock) * numero(item.precio_compra)
            ]),
            agruparPor: 2
        };
    }

    function exportarInventarioAdmin() { generarReporteAdmin('excel', specInventarioAdmin(), 'refacción(es)'); }
    function imprimirInventarioAdmin() { generarReporteAdmin('pdf', specInventarioAdmin()); }

    async function cambiarActivoProducto(item, activo) {
        if (!item) return;
        let guardadoEnBD = false;

        if (typeof supabaseClient !== 'undefined' && item.id != null) {
            try {
                const { error } = await supabaseClient
                    .from('refacciones')
                    .update({ activo })
                    .eq('id', item.id);
                guardadoEnBD = !error;
            } catch (_) {
                guardadoEnBD = false;
            }
        }

        const set = leerSet(CLAVE_PROD_INACTIVOS);
        const clave = claveRegistro(item);
        if (activo) {
            set.delete(clave);
            item.activo = true;
        } else {
            set.add(clave);
            item.activo = false;
        }
        guardarSet(CLAVE_PROD_INACTIVOS, set);

        mostrarToastAdmin(
            activo ? 'Producto reactivado' : 'Producto desactivado',
            `${nombreProducto(item)} ${activo ? 'vuelve a estar disponible.' : 'queda fuera del catálogo activo.'}${guardadoEnBD ? '' : ' (respaldo local)'}`
        );
        repintarInventario();
    }

    async function eliminarProducto(item) {
        if (!item) return;
        await cargarOrdenes();

        const stock = numero(item.stock);
        const sku = normalizar(item.sku);
        const nombre = normalizar(nombreProducto(item));
        const referencias = obtenerOrdenesBase().filter((o) => {
            const texto = normalizar([
                o.equipo, o.falla, o.diagnostico, o.notas_tecnicas, o.observaciones
            ].join(' '));
            return (sku && texto.includes(sku)) || (nombre && texto.includes(nombre));
        });

        const datos = [];
        if (stock > 0) datos.push(`${stock} pza(s) en stock con valor de ${dinero(stock * numero(item.precio_compra))}`);
        if (referencias.length) datos.push(`Aparece en ${referencias.length} orden(es) del historial`);
        const respuesta = await window.rfConfirmarEliminar({
            tipo: 'producto',
            nombre: nombreProducto(item),
            datos,
            consecuencia: 'se borrará del inventario junto con sus piezas en stock. Las órdenes conservan su texto, pero el producto ya no aparecerá en ventas, stock ni reportes.',
            alternativa: productoActivo(item) ? 'Mejor desactivarlo' : ''
        });
        if (respuesta === 'alternativa') { await cambiarActivoProducto(item, false); return; }
        if (respuesta !== 'eliminar') return;

        let eliminado = false;
        let motivo = '';
        if (typeof supabaseClient !== 'undefined' && item.id != null) {
            try {
                const { data, error } = await supabaseClient.rpc('eliminar_refaccion_admin', { p_id: Number(item.id) });
                if (error) motivo = error.code === 'PGRST202'
                    ? 'Falta activar la eliminación en la base de datos (archivo activar_eliminar_refacciones.sql).'
                    : error.message;
                eliminado = !error && data === true;
                if (!error && !eliminado) motivo = 'La pieza ya no existe en la base de datos.';
            } catch (e) {
                motivo = e && e.message ? e.message : 'Error de conexión.';
            }
        }

        if (!eliminado) {
            mostrarToastAdmin('No se pudo eliminar', motivo || 'La base de datos no permitió borrarlo.', 'error');
            return;
        }

        refaccionesExtra = refaccionesExtra.filter((r) => String(r.id) !== String(item.id));
        try {
            if (typeof cacheRefacciones !== 'undefined' && Array.isArray(cacheRefacciones)) {
                const idx = cacheRefacciones.findIndex((r) => String(r.id) === String(item.id));
                if (idx >= 0) cacheRefacciones.splice(idx, 1);
            }
        } catch (_) {
            // Caché global no disponible.
        }
        mostrarToastAdmin('Producto eliminado', `${nombreProducto(item)} se eliminó del inventario.`);
        repintarInventario();
    }

    // =========================================================
    // STOCK BAJO: VER E IMPRIMIR
    // =========================================================
    function obtenerStockBajo() {
        return obtenerRefaccionesBase()
            .filter((item) => productoActivo(item) && numero(item.stock) <= 3)
            .sort((a, b) => numero(a.stock) - numero(b.stock) || normalizar(nombreProducto(a)).localeCompare(normalizar(nombreProducto(b)), 'es'));
    }

    // Ventana de stock bajo: vista paginada (8 filas) + Excel y PDF, igual que los demás reportes
    async function abrirStockBajoAdmin() {
        await cargarRefacciones();
        const lista = obtenerStockBajo();
        const resumen = document.getElementById('adminStockBajoResumen');

        if (resumen) {
            const agotadas = lista.filter(i => numero(i.stock) === 0).length;
            resumen.textContent = lista.length
                ? `${lista.length} refacción(es) con 3 piezas o menos · ${agotadas} agotada(s).`
                : 'Sin alertas de stock por el momento.';
        }
        window.repairflowResetPagina?.('admin-stock-bajo');
        renderStockBajoAdmin();
        abrirModal('modalStockBajoAdmin');
    }

    function renderStockBajoAdmin() {
        const lista = obtenerStockBajo();
        const tbody = document.getElementById('adminListaStockBajo');
        if (tbody) {
            if (!lista.length) {
                tbody.innerHTML = '<tr><td colspan="7" class="admin-empty">No hay refacciones con stock bajo.</td></tr>';
                document.getElementById('paginadorStockBajoAdmin')?.replaceChildren();
            } else {
                const visibles = window.repairflowPaginar
                    ? window.repairflowPaginar('admin-stock-bajo', lista, 8, 'paginadorStockBajoAdmin', renderStockBajoAdmin)
                    : lista;
                tbody.innerHTML = visibles.map((item) => {
                    const stock = numero(item.stock);
                    const sugerido = Math.max(1, 5 - stock);
                    return `
                        <tr>
                            <td><span class="folio-chip">${esc(item.sku || 'N/A')}</span></td>
                            <td><strong>${esc(nombreProducto(item))}</strong></td>
                            <td>${esc(obtenerNombreCategoriaLegible(item.categoria))}</td>
                            <td>${esc(item.proveedor || 'Sin proveedor')}</td>
                            <td class="mono-text"><strong style="color:${stock === 0 ? '#dc2626' : '#d97706'};">${stock}</strong></td>
                            <td class="mono-text">${sugerido}</td>
                            <td class="mono-text">${dinero(item.precio_compra)}</td>
                        </tr>`;
                }).join('');
            }
        }
    }

    function specStockBajoAdmin() {
        const lista = obtenerStockBajo();
        const filas = lista.map(item => {
            const stock = numero(item.stock);
            const sugerido = Math.max(1, 5 - stock);
            return [item.sku || '', nombreProducto(item), obtenerNombreCategoriaLegible(item.categoria), item.proveedor || 'Sin proveedor',
                stock, stock === 0 ? 'Agotado' : 'Stock bajo', sugerido, numero(item.precio_compra), sugerido * numero(item.precio_compra)];
        });
        return {
            titulo: 'Refacciones por reordenar',
            descripcion: 'Piezas con 3 unidades o menos. La cantidad sugerida repone hasta 5 unidades por pieza.',
            archivo: 'RepairFlow_Stock_Bajo',
            filtros: [['Criterio', 'Stock menor o igual a 3 unidades']],
            resumen: [
                { etiqueta: 'Piezas por reordenar', valor: lista.length, tipo: 'numero' },
                { etiqueta: 'Agotadas', valor: lista.filter(i => numero(i.stock) === 0).length, tipo: 'numero' },
                { etiqueta: 'Unidades sugeridas', valor: filas.reduce((s, f) => s + f[6], 0), tipo: 'numero' },
                { etiqueta: 'Inversión estimada', valor: filas.reduce((s, f) => s + f[8], 0), tipo: 'moneda' }
            ],
            columnas: [
                { titulo: 'SKU', tipo: 'texto' }, { titulo: 'Refacción', tipo: 'texto' }, { titulo: 'Categoría', tipo: 'texto' },
                { titulo: 'Proveedor', tipo: 'texto' }, { titulo: 'Stock', tipo: 'numero', total: true }, { titulo: 'Estatus', tipo: 'texto' },
                { titulo: 'Sugerido', tipo: 'numero', total: true }, { titulo: 'Precio compra', tipo: 'moneda' }, { titulo: 'Inversión', tipo: 'moneda', total: true }
            ],
            filas,
            agruparPor: 3
        };
    }

    // El PDF abre la vista previa del sistema (desde ahí se descarga o imprime); se cierra la ventana de stock primero
    function imprimirStockBajoAdmin() {
        cerrarModal('modalStockBajoAdmin');
        generarReporteAdmin('pdf', specStockBajoAdmin());
    }
    function exportarStockBajoAdmin() { generarReporteAdmin('excel', specStockBajoAdmin(), 'pieza(s)'); }

    // =========================================================
    // CLIENTES: AGRUPACIÓN, BÚSQUEDA, ORDEN E HISTORIAL
    // =========================================================
    function construirClientes() {
        const mapa = new Map();

        obtenerOrdenesBase().forEach((orden) => {
            const nombre = String(orden.cliente_nombre || '').trim() || 'Cliente sin nombre';
            const telefono = String(orden.cliente_telefono || '').trim();
            const correo = String(orden.cliente_correo || '').trim();
            const clave = normalizar(nombre) || normalizar(telefono) || `folio-${orden.folio}`;

            let grupo = mapa.get(clave);
            if (!grupo) {
                grupo = {
                    key: clave,
                    nombre,
                    telefono,
                    correo,
                    visitas: 0,
                    cotizado: 0,
                    cobrado: 0,
                    saldo: 0,
                    ultima: '',
                    ordenes: []
                };
                mapa.set(clave, grupo);
            }

            if (!grupo.telefono && telefono) grupo.telefono = telefono;
            if (!grupo.correo && correo) grupo.correo = correo;

            const fecha = fechaRegistroOrden(orden);
            grupo.visitas += 1;
            grupo.cotizado += numero(orden.costo);
            grupo.cobrado += cobradoOrden(orden);
            grupo.saldo += saldoOrden(orden);
            if (fecha && fecha > grupo.ultima) grupo.ultima = fecha;
            grupo.ordenes.push(orden);
        });

        clientesExtra = Array.from(mapa.values()).map((cliente) => {
            cliente.ordenes.sort((a, b) => String(fechaRegistroOrden(b)).localeCompare(String(fechaRegistroOrden(a))));
            return cliente;
        });

        return clientesExtra;
    }

    // Rango de fechas de un selector de periodo (todo, hoy, semana, mes, mes anterior, año o rango)
    function rangoPeriodoAdmin(prefijo) {
        const periodo = document.getElementById(`${prefijo}Periodo`)?.value || 'todo';
        const hoy = new Date();
        const iso = d => isoLocal(d);
        let desde = '', hasta = '';
        if (periodo === 'hoy') { desde = hasta = iso(hoy); }
        else if (periodo === 'semana') { const d = new Date(hoy); d.setDate(d.getDate() - 6); desde = iso(d); hasta = iso(hoy); }
        else if (periodo === 'mes') { desde = iso(new Date(hoy.getFullYear(), hoy.getMonth(), 1)); hasta = iso(hoy); }
        else if (periodo === 'mes_anterior') { desde = iso(new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1)); hasta = iso(new Date(hoy.getFullYear(), hoy.getMonth(), 0)); }
        else if (periodo === 'anio') { desde = iso(new Date(hoy.getFullYear(), 0, 1)); hasta = iso(hoy); }
        else if (periodo === 'rango') {
            // Si el periodo es un panel de fecha (.rf-pop-fecha), se usa el rango ya aplicado
            const aplicado = document.getElementById(`${prefijo}Periodo`)?.rfRango;
            desde = aplicado ? aplicado.desde : (document.getElementById(`${prefijo}Desde`)?.value || '');
            hasta = aplicado ? aplicado.hasta : (document.getElementById(`${prefijo}Hasta`)?.value || '');
        }
        else if (typeof window.rangoFechasPeriodoAdmin === 'function' && ['ayer', 'semana_actual', 'mes_pasado'].includes(periodo)) {
            // Mismos atajos que Resumen y Finanzas
            ({ desde, hasta } = window.rangoFechasPeriodoAdmin(periodo));
        }
        const etiqueta = periodo === 'todo' ? 'Todo el historial'
            : periodo === 'rango' ? `${desde ? mostrarFecha(desde) : 'Inicio'} a ${hasta ? mostrarFecha(hasta) : 'hoy'}`
            : `${filtroTxt(`${prefijo}Periodo`)} (${mostrarFecha(desde)} a ${mostrarFecha(hasta)})`;
        const dentro = fecha => {
            const f = String(fecha || '').slice(0, 10);
            if (!desde && !hasta) return true;
            if (!f) return false;
            return (!desde || f >= desde) && (!hasta || f <= hasta);
        };
        return { periodo, desde, hasta, etiqueta, dentro };
    }

    function fechaAltaRefaccion(item) {
        const c = item && item.created_at;
        if (!c) return '';
        const d = new Date(c);
        return isNaN(d) ? String(c).slice(0, 10) : isoLocal(d);
    }

    // Opciones del buscador de clientes: nombre arriba, teléfono y correo abajo.
    // Solo los clientes con visitas en la fecha y tipo de equipo elegidos, para que elegir uno nunca deje la tabla vacía.
    function opcionesBuscadorClientesAdmin() {
        const rango = rangoPeriodoAdmin('cli');
        const equipo = document.getElementById('cliEquipo')?.value || '';
        return construirClientes().filter(c => c.ordenes.some(o => rango.dentro(fechaRegistroOrden(o)) && (!equipo || o.tipo_dispositivo === equipo))).map(c => ({
            valor: String(c.nombre || '').trim(),
            detalle: [c.telefono, c.correo].map(v => String(v || '').trim()).filter(Boolean).join(' · ') || 'Sin teléfono ni correo'
        })).filter(o => o.valor);
    }

    function clientesFiltrados() {
        const texto = normalizar(document.getElementById('buscadorClientesAdmin')?.value || '');
        const orden = document.getElementById('ordenClientesAdmin')?.value || 'nombre_asc';
        const tipo = document.getElementById('cliTipo')?.value || '';
        const equipo = document.getElementById('cliEquipo')?.value || '';
        const rango = rangoPeriodoAdmin('cli');

        // Primera visita de cada cliente en todo el historial (para saber si es nuevo en el periodo)
        const todos = construirClientes();
        const primeraVisita = new Map(todos.map(c => [c.key, c.ordenes.reduce((m, o) => { const f = fechaRegistroOrden(o); return f && (!m || f < m) ? f : m; }, '')]));

        // Cada cliente se recalcula solo con las visitas que caen en el periodo y el tipo de equipo
        let lista = todos.map(c => {
            const ordenes = c.ordenes.filter(o => rango.dentro(fechaRegistroOrden(o)) && (!equipo || o.tipo_dispositivo === equipo));
            if (!ordenes.length) return null;
            return {
                ...c,
                ordenes,
                visitas: ordenes.length,
                visitasTotales: c.ordenes.length,
                cotizado: ordenes.reduce((s, o) => s + numero(o.costo), 0),
                cobrado: ordenes.reduce((s, o) => s + cobradoOrden(o), 0),
                saldo: ordenes.reduce((s, o) => s + saldoOrden(o), 0),
                ultima: ordenes.reduce((m, o) => { const f = fechaRegistroOrden(o); return f > m ? f : m; }, ''),
                primera: primeraVisita.get(c.key) || ''
            };
        }).filter(Boolean);

        lista = lista.filter(c => {
            if (texto) {
                const textoCliente = normalizar(`${c.nombre} ${c.telefono} ${c.correo}`);
                const soloDigitos = String(c.telefono || '').replace(/\D/g, '');
                const digitos = texto.replace(/\D/g, '');
                if (!(textoCliente.includes(texto) || (digitos && soloDigitos.includes(digitos)))) return false;
            }
            if (tipo === 'nuevos' && !rango.dentro(c.primera)) return false;
            if (tipo === 'recurrentes' && c.visitas < 2) return false;
            if (tipo === 'con_saldo' && !(c.saldo > 0)) return false;
            if (tipo === 'al_corriente' && c.saldo > 0) return false;
            if (tipo === 'sin_correo' && c.correo) return false;
            return true;
        });

        const porNombre = (a, b) => a.nombre.localeCompare(b.nombre, 'es');
        switch (orden) {
            case 'nombre_asc': return lista.sort(porNombre);
            case 'primera_desc': return lista.sort((a, b) => String(b.primera).localeCompare(String(a.primera)) || porNombre(a, b));
            case 'visitas_desc': return lista.sort((a, b) => b.visitas - a.visitas || porNombre(a, b));
            case 'cobrado_desc': return lista.sort((a, b) => b.cobrado - a.cobrado || porNombre(a, b));
            case 'saldo_desc': return lista.sort((a, b) => b.saldo - a.saldo || b.visitas - a.visitas);
            default: return lista.sort((a, b) => String(b.ultima).localeCompare(String(a.ultima)) || porNombre(a, b));
        }
    }

    function poblarEquiposClientesAdmin() {
        const sel = document.getElementById('cliEquipo');
        if (!sel) return;
        const actual = sel.value;
        const tipos = [...new Set(obtenerOrdenesBase().map(o => o.tipo_dispositivo).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
        sel.innerHTML = '<option value="">Todo tipo de equipo</option>' + tipos.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
        if (tipos.includes(actual)) sel.value = actual;
    }
    function renderizarClientesAdmin(reiniciarVista = true) {
        const tbody = document.getElementById('tablaClientesAdmin');
        if (!tbody) return;
        if (reiniciarVista) window.repairflowResetPagina('admin-clients');

        poblarEquiposClientesAdmin();
        const lista = clientesFiltrados();
        const totalVisitas = lista.reduce((total, cliente) => total + cliente.visitas, 0);
        const rangoCli = rangoPeriodoAdmin('cli');
        const saldoPendiente = lista.reduce((total, cliente) => total + cliente.saldo, 0);
        const setTexto = (id, valor) => {
            const elemento = document.getElementById(id);
            if (elemento) elemento.textContent = valor;
        };
        setTexto('adminClientesTotal', String(lista.length));
        setTexto('adminClientesVisitas', String(totalVisitas));
        setTexto('adminClientesSaldo', dinero(saldoPendiente));
        setTexto('adminClientesNuevos', String(lista.filter(c => rangoCli.dentro(c.primera)).length));
        setTexto('adminClientesCobrado', dinero(lista.reduce((t, c) => t + c.cobrado, 0)));
        const envolturaCli = tbody.closest('.table-responsive');
        if (!lista.length) {
            envolturaCli?.classList.remove('rf-filas-llenas');
            tbody.innerHTML = '<tr><td colspan="6" class="admin-empty">No hay clientes que coincidan con los filtros.</td></tr>';
            document.getElementById('paginadorClientesAdmin')?.replaceChildren();
            return;
        }

        const visibles = window.repairflowPaginar('admin-clients', lista, 5, 'paginadorClientesAdmin', () => renderizarClientesAdmin(false));
        // Las filas que llenan el alto las maneja repairflowPaginar (script.js) para todas las tablas
        tbody.innerHTML = visibles.map((cliente) => `
            <tr class="order-summary-row">
                <td><strong>${esc(cliente.nombre)}</strong></td>
                <td class="mono-text">${esc(cliente.telefono || '—')}</td>
                <td class="td-num" title="${cliente.visitas} en el periodo filtrado">${cliente.visitasTotales || cliente.visitas}</td>
                <td>${mostrarFecha(cliente.ultima)}</td>
                <td class="td-num mono-text"${cliente.saldo > 0 ? ' style="color:#b45309;font-weight:700;"' : ''}>${dinero(cliente.saldo)}</td>
                <td><button type="button" class="btn-expand-row" data-open-label="Detalles" data-close-label="Ocultar" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i><span class="expand-label">Detalles</span></button></td>
            </tr>
            <tr class="order-detail-row" hidden>
                <td colspan="6"><div class="order-detail-grid">
                    <span><b>Correo:</b> ${esc(cliente.correo || '—')}</span>
                    <span><b>Cliente desde:</b> ${mostrarFecha(cliente.primera)}</span>
                    <span><b>Cotizado:</b> ${dinero(cliente.cotizado)}</span>
                    <span><b>Cobrado:</b> ${dinero(cliente.cobrado)}</span>
                </div>
                <div class="order-detail-actions"><button type="button" class="btn-mini" data-admin-action="ver-historial-cliente" data-key="${codAttr(cliente.key)}"><i class="fa-solid fa-clock-rotate-left"></i> Ver historial</button></div></td>
            </tr>`).join('');
    }

    function abrirHistorialClienteAdmin(claveCodificada) {
        let clave = claveCodificada;
        try {
            clave = decodeURIComponent(claveCodificada);
        } catch (_) {
            // Se usa el valor tal cual.
        }

        construirClientes();
        const cliente = clientesExtra.find((c) => c.key === clave);
        if (!cliente) {
            mostrarToastAdmin('Cliente no encontrado', 'Actualiza la lista e intenta de nuevo.', 'error');
            return;
        }

        historialClienteActual = cliente;

        const titulo = document.getElementById('adminHistorialClienteTitulo');
        const resumen = document.getElementById('adminHistorialClienteResumen');
        if (titulo) titulo.innerHTML = `<i class="fa-solid fa-clock-rotate-left"></i> ${esc(cliente.nombre)}`;
        if (resumen) { resumen.textContent = ''; resumen.hidden = true; }

        const tbody = document.getElementById('adminHistorialClienteTabla');
        if (tbody) {
            if (!cliente.ordenes.length) {
                tbody.innerHTML = '<tr><td colspan="8" class="admin-empty">Este cliente no tiene órdenes registradas.</td></tr>';
            } else {
                tbody.innerHTML = cliente.ordenes.map((orden) => `
                    <tr>
                        <td class="mono-text">${mostrarFecha(fechaRegistroOrden(orden))}</td>
                        <td><span class="folio-chip">#${esc(orden.folio)}</span></td>
                        <td>${esc([orden.tipo_dispositivo, orden.equipo, orden.falla || orden.diagnostico].filter(Boolean).join(' • '))}</td>
                        <td>${esc(orden.tecnico || 'Sin asignar')}</td>
                        <td>${badgeEstatus(orden.estatus, orden)}</td>
                        <td class="mono-text" style="text-align:right;">${dinero(orden.costo)}</td>
                        <td class="mono-text" style="text-align:right;color:#1d4ed8;">${dinero(cobradoOrden(orden))}</td>
                        <td class="mono-text" style="text-align:right;color:${saldoOrden(orden) > 0 ? '#d97706' : '#1d4ed8'};">${dinero(saldoOrden(orden))}</td>
                    </tr>`).join('');
            }
        }

        abrirModal('modalHistorialClienteAdmin');
    }

    function specClientesAdmin() {
        const lista = clientesFiltrados();
        const rango = rangoPeriodoAdmin('cli');
        const suma = campo => lista.reduce((t, c) => t + numero(c[campo]), 0);
        const visitas = lista.flatMap(c => c.ordenes.map(o => [fechaRegistroOrden(o), `#${o.folio}`, c.nombre,
            [o.tipo_dispositivo, o.equipo].filter(Boolean).join(' • ') || 'Equipo', o.tecnico || 'Sin asignar', o.estatus || 'Recibido',
            numero(o.costo), cobradoOrden(o), saldoOrden(o)]))
            .sort((a, b) => String(b[0]).localeCompare(String(a[0])));
        return {
            titulo: 'Directorio de clientes',
            descripcion: 'Clientes atendidos en el periodo, con sus visitas y estado de cuenta según los filtros de la pantalla Clientes.',
            archivo: `RepairFlow_Clientes_${rango.periodo}`,
            filtros: [
                ['Periodo de visitas', rango.etiqueta],
                ['Tipo de cliente', filtroTxt('cliTipo')],
                ['Tipo de equipo', filtroTxt('cliEquipo')],
                ['Búsqueda', filtroTxt('buscadorClientesAdmin', 'Sin búsqueda')],
                ['Orden', filtroTxt('ordenClientesAdmin')]
            ],
            resumen: [
                { etiqueta: 'Clientes', valor: lista.length, tipo: 'numero' },
                { etiqueta: 'Clientes nuevos', valor: lista.filter(c => rango.dentro(c.primera)).length, tipo: 'numero' },
                { etiqueta: 'Visitas en el periodo', valor: suma('visitas'), tipo: 'numero' },
                { etiqueta: 'Total cotizado', valor: suma('cotizado'), tipo: 'moneda' },
                { etiqueta: 'Total cobrado', valor: suma('cobrado'), tipo: 'moneda' },
                { etiqueta: 'Saldo pendiente', valor: suma('saldo'), tipo: 'moneda' }
            ],
            columnas: [
                { titulo: 'Cliente', tipo: 'texto', ancho: 28 },
                { titulo: 'Teléfono', tipo: 'texto', ancho: 15 },
                { titulo: 'Correo', tipo: 'texto', ancho: 26, pdf: false },
                { titulo: 'Cliente desde', tipo: 'fecha', ancho: 13 },
                { titulo: 'Visitas', tipo: 'numero', ancho: 9, total: true },
                { titulo: 'Última visita', tipo: 'fecha', ancho: 13 },
                { titulo: 'Cotizado', tipo: 'moneda', ancho: 14, total: true },
                { titulo: 'Cobrado', tipo: 'moneda', ancho: 14, total: true },
                { titulo: 'Saldo', tipo: 'moneda', ancho: 13, total: true }
            ],
            filas: lista.map(c => [c.nombre, c.telefono || '', c.correo || '', c.primera || '', c.visitas, c.ultima || '', c.cotizado, c.cobrado, c.saldo]),
            hojasExtra: [{
                nombre: 'Visitas',
                titulo: 'Visitas del periodo',
                columnas: [
                    { titulo: 'Fecha', tipo: 'fecha', ancho: 12 }, { titulo: 'Folio', tipo: 'texto', ancho: 10 },
                    { titulo: 'Cliente', tipo: 'texto', ancho: 26 }, { titulo: 'Equipo', tipo: 'texto', ancho: 24 },
                    { titulo: 'Técnico', tipo: 'texto', ancho: 18 }, { titulo: 'Estatus', tipo: 'texto', ancho: 14 },
                    { titulo: 'Costo', tipo: 'moneda', ancho: 12, total: true }, { titulo: 'Cobrado', tipo: 'moneda', ancho: 12, total: true },
                    { titulo: 'Saldo', tipo: 'moneda', ancho: 12, total: true }
                ],
                filas: visitas
            }]
        };
    }
    function imprimirClientesAdmin() { generarReporteAdmin('pdf', specClientesAdmin()); }
    function exportarClientesExcelAdmin() { generarReporteAdmin('excel', specClientesAdmin(), 'cliente(s)'); }

    function imprimirHistorialClienteAdmin() {
        const cliente = historialClienteActual;
        if (!cliente) return;
        generarReporteAdmin('pdf', {
            titulo: 'Historial del cliente',
            descripcion: 'Órdenes registradas para el cliente, con lo cotizado, cobrado y pendiente de cada una.',
            archivo: `RepairFlow_Historial_${cliente.nombre}`,
            filtros: [['Cliente', cliente.nombre], ['Teléfono', cliente.telefono || 'Sin teléfono'], ['Correo', cliente.correo || 'Sin correo']],
            resumen: [
                { etiqueta: 'Visitas', valor: cliente.visitas, tipo: 'numero' },
                { etiqueta: 'Cotizado', valor: cliente.cotizado, tipo: 'moneda' },
                { etiqueta: 'Cobrado', valor: cliente.cobrado, tipo: 'moneda' },
                { etiqueta: 'Saldo', valor: cliente.saldo, tipo: 'moneda' }
            ],
            columnas: [
                { titulo: 'Fecha', tipo: 'fecha' }, { titulo: 'Folio', tipo: 'texto' }, { titulo: 'Equipo / servicio', tipo: 'texto' },
                { titulo: 'Técnico', tipo: 'texto' }, { titulo: 'Estatus', tipo: 'texto' },
                { titulo: 'Costo', tipo: 'moneda', total: true }, { titulo: 'Cobrado', tipo: 'moneda', total: true }, { titulo: 'Saldo', tipo: 'moneda', total: true }
            ],
            filas: cliente.ordenes.map(orden => [
                fechaRegistroOrden(orden), `#${orden.folio}`,
                [orden.tipo_dispositivo, orden.equipo, orden.falla || orden.diagnostico].filter(Boolean).join(' • ') || 'Sin detalle',
                orden.tecnico || 'Sin asignar', orden.estatus || 'Recibido',
                numero(orden.costo), cobradoOrden(orden), saldoOrden(orden)
            ])
        });
    }
    // =========================================================
    // PROVEEDORES: CONCENTRADO, BÚSQUEDA Y PRODUCTOS
    // =========================================================
    // Un proveedor eliminado se conserva en sus piezas como "Nombre (eliminado)"
    const SUFIJO_PROV_ELIMINADO = ' (eliminado)';
    function proveedorEliminado(nombre) { return /\(eliminado\)\s*$/i.test(String(nombre || '')); }

    function sincronizarProveedoresEnSelectores() {
        const nombres = new Set([
            ...leerProveedoresAdministrados(),
            ...obtenerRefaccionesBase().map(item => String(item.proveedor || '').trim()).filter(Boolean)
        ]);
        ['filtro-proveedor', 'ref-proveedor'].forEach(id => {
            const select = document.getElementById(id);
            if (!select) return;
            const existentes = new Set(Array.from(select.options).map(option => normalizar(option.value)));
            nombres.forEach(nombre => {
                if (existentes.has(normalizar(nombre))) return;
                const opcion = document.createElement('option');
                opcion.value = nombre;
                opcion.textContent = nombre;
                select.appendChild(opcion);
                existentes.add(normalizar(nombre));
            });
            if (id === 'ref-proveedor') Array.from(select.options).forEach(o => { o.hidden = proveedorEliminado(o.value); });
        });
    }

    function construirProveedores() {
        const mapa = new Map();

        obtenerRefaccionesBase().forEach((item) => {
            const nombre = String(item.proveedor || '').trim() || 'Sin proveedor';
            const clave = normalizar(nombre) || 'sin-proveedor';

            let grupo = mapa.get(clave);
            if (!grupo) {
                grupo = {
                    key: clave,
                    nombre,
                    productos: 0,
                    unidades: 0,
                    valorCompra: 0,
                    valorVenta: 0,
                    stockBajo: 0,
                    categorias: new Set(),
                    items: []
                };
                mapa.set(clave, grupo);
            }

            const stock = numero(item.stock);
            grupo.productos += 1;
            grupo.unidades += stock;
            grupo.valorCompra += numero(item.precio_compra) * stock;
            grupo.valorVenta += numero(item.precio_venta) * stock;
            if (stock <= 3) grupo.stockBajo += 1;
            if (item.categoria) grupo.categorias.add(obtenerNombreCategoriaLegible(item.categoria));
            grupo.items.push(item);
        });

        leerProveedoresAdministrados().forEach(nombre => {
            const clave = normalizar(nombre) || 'sin-proveedor';
            if (mapa.has(clave)) return;
            mapa.set(clave, {
                key: clave,
                nombre,
                productos: 0,
                unidades: 0,
                valorCompra: 0,
                valorVenta: 0,
                stockBajo: 0,
                categorias: new Set(),
                items: []
            });
        });

        proveedoresExtra = Array.from(mapa.values()).map((grupo) => {
            grupo.items.sort((a, b) => normalizar(nombreProducto(a)).localeCompare(normalizar(nombreProducto(b)), 'es'));
            grupo.listaCategorias = Array.from(grupo.categorias).sort((a, b) => a.localeCompare(b, 'es'));
            return grupo;
        });

        return proveedoresExtra;
    }

    function proveedoresFiltrados() {
        const texto = normalizar(document.getElementById('buscadorProveedoresAdmin')?.value || '');
        const orden = document.getElementById('ordenProveedoresAdmin')?.value || 'nombre_asc';
        const categoria = normalizar(document.getElementById('provCategoria')?.value || '');
        const estado = document.getElementById('provEstado')?.value || '';
        const rango = rangoPeriodoAdmin('prov');
        const filtraPiezas = Boolean(categoria || estado || rango.periodo !== 'todo');

        // Cada proveedor se recalcula solo con las piezas que cumplen categoría, estado del stock y fecha de alta
        let lista = construirProveedores().map(p => {
            const items = p.items.filter(i => coincideCategoriaAdmin(i, categoria) && coincideEstadoStockAdmin(i, estado) && rango.dentro(fechaAltaRefaccion(i)));
            if (filtraPiezas && !items.length) return null;
            const grupo = { ...p, items, productos: items.length, unidades: 0, valorCompra: 0, valorVenta: 0, stockBajo: 0, agotados: 0, categorias: new Set() };
            items.forEach(i => {
                const stock = numero(i.stock);
                grupo.unidades += stock;
                grupo.valorCompra += numero(i.precio_compra) * stock;
                grupo.valorVenta += numero(i.precio_venta) * stock;
                if (stock <= 3) grupo.stockBajo += 1;
                if (stock === 0) grupo.agotados += 1;
                if (i.categoria) grupo.categorias.add(obtenerNombreCategoriaLegible(i.categoria));
            });
            grupo.listaCategorias = Array.from(grupo.categorias).sort((a, b) => a.localeCompare(b, 'es'));
            grupo.ultimaAlta = items.reduce((m, i) => { const f = fechaAltaRefaccion(i); return f > m ? f : m; }, '');
            return grupo;
        }).filter(Boolean);

        lista = lista.filter(p => {
            // Proveedor escrito o elegido de la lista
            if (texto && !normalizar(p.nombre).includes(texto)) return false;
            return true;
        });

        const porNombre = (a, b) => a.nombre.localeCompare(b.nombre, 'es');
        switch (orden) {
            case 'productos_desc': return lista.sort((a, b) => b.productos - a.productos || porNombre(a, b));
            case 'unidades_desc': return lista.sort((a, b) => b.unidades - a.unidades || porNombre(a, b));
            case 'valor_desc': return lista.sort((a, b) => b.valorCompra - a.valorCompra || b.unidades - a.unidades);
            case 'bajo_desc': return lista.sort((a, b) => b.stockBajo - a.stockBajo || porNombre(a, b));
            default: return lista.sort(porNombre);
        }
    }

    function poblarCategoriasProveedoresAdmin() {
        // La categoría ahora es un desplegable con búsqueda: sus opciones se leen al abrirlo
    }
    function opcionesProveedoresTablaAdmin() {
        return construirProveedores().map(p => ({ valor: p.nombre, detalle: `${p.productos} pieza${p.productos === 1 ? '' : 's'}` }));
    }
    function renderizarProveedoresAdmin(reiniciarVista = true) {
        const tbody = document.getElementById('tablaProveedoresAdmin');
        if (!tbody) return;
        if (reiniciarVista) window.repairflowResetPagina('admin-suppliers');

        sincronizarProveedoresEnSelectores();
        poblarCategoriasProveedoresAdmin();
        const lista = proveedoresFiltrados();
        const ponerTexto = (id, valor) => {
            const elemento = document.getElementById(id);
            if (elemento) elemento.textContent = valor;
        };
        ponerTexto('provResumenTotal', String(lista.length));
        ponerTexto('provResumenProductos', String(lista.reduce((t, p) => t + (Number(p.productos) || 0), 0)));
        ponerTexto('provResumenUnidades', String(lista.reduce((t, p) => t + (Number(p.unidades) || 0), 0)));
        ponerTexto('provResumenValor', dinero(lista.reduce((t, p) => t + (Number(p.valorCompra) || 0), 0)));
        ponerTexto('provResumenBajo', String(lista.reduce((t, p) => t + (Number(p.stockBajo) || 0), 0)));
        if (!lista.length) {
            tbody.innerHTML = '<tr><td colspan="5" class="admin-empty">No hay proveedores que coincidan con los filtros.</td></tr>';
            document.getElementById('paginadorProveedoresAdmin')?.replaceChildren();
            return;
        }

        const visibles = window.repairflowPaginar('admin-suppliers', lista, 5, 'paginadorProveedoresAdmin', () => renderizarProveedoresAdmin(false));
        tbody.innerHTML = visibles.map((proveedor) => {
            const key = codAttr(proveedor.key);
            const eliminado = proveedorEliminado(proveedor.nombre);
            const puedeEliminar = normalizar(proveedor.nombre) !== 'sin proveedor' && !eliminado;
            return `<tr class="order-summary-row">
                <td><strong>${esc(eliminado ? proveedor.nombre.replace(/\s*\(eliminado\)\s*$/i, '') : proveedor.nombre)}</strong>${eliminado ? ' <span class="badge-inactivo" title="Ya no está en el catálogo; sus piezas conservan el nombre">Eliminado</span>' : ''}<small class="table-secondary-line">${esc((proveedor.listaCategorias || []).slice(0, 3).join(', ') || 'Sin categorías')}</small></td>
                <td class="mono-text td-num">${proveedor.productos}</td>
                <td class="mono-text td-num">${proveedor.unidades}</td>
                <td class="mono-text td-num"${proveedor.stockBajo ? ' style="color:#b45309;font-weight:700;"' : ''}>${proveedor.stockBajo}</td>
                <td><button type="button" class="btn-expand-row" data-open-label="Más acciones" data-close-label="Ocultar" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i><span class="expand-label">Más acciones</span></button></td>
            </tr>
            <tr class="order-detail-row" hidden>
                <td colspan="5"><div class="order-detail-grid">
                    <span><b>Valor de stock (costo):</b> ${dinero(proveedor.valorCompra)}</span>
                    <span><b>Valor de venta:</b> ${dinero(proveedor.valorVenta)}</span>
                    <span><b>Stock bajo:</b> ${proveedor.stockBajo} pieza(s)${proveedor.agotados ? ` · ${proveedor.agotados} agotada(s)` : ''}</span>
                    <span><b>Última alta:</b> ${proveedor.ultimaAlta ? mostrarFecha(proveedor.ultimaAlta) : '—'}</span>
                    <span><b>Categorías:</b> ${esc((proveedor.listaCategorias || []).join(', ') || '—')}</span>
                </div>
                <div class="order-detail-actions">
                    <button type="button" class="btn-mini" data-admin-action="ver-productos-proveedor" data-key="${key}"><i class="fa-solid fa-boxes-stacked"></i> Ver productos</button>
                    ${puedeEliminar
                        ? `<button type="button" class="btn-mini btn-mini-danger" data-admin-action="eliminar-proveedor" data-key="${key}">Eliminar</button>`
                        : (eliminado ? '' : `<button type="button" class="btn-mini btn-mini-danger" disabled title="Agrupa las refacciones sin proveedor; no es un proveedor real">Eliminar</button>`)}
                </div></td>
            </tr>`;
        }).join('');
    }

    function abrirModalAgregarProveedorAdmin() {
        const input = document.getElementById('nuevoProveedorAdmin');
        if (input) input.value = '';
        abrirModal('modalAgregarProveedorAdmin');
        setTimeout(() => input?.focus(), 0);
    }

    function guardarProveedorAdmin(nombreCrudo) {
        const nombre = String(nombreCrudo || '').trim().replace(/\s+/g, ' ');
        if (!nombre) return;
        const existentes = [
            ...leerProveedoresAdministrados(),
            ...obtenerRefaccionesBase().map(item => String(item.proveedor || '').trim()).filter(Boolean)
        ];
        if (existentes.some(proveedor => normalizar(proveedor) === normalizar(nombre))) {
            mostrarToastAdmin('Proveedor existente', 'Ya existe un proveedor con ese nombre.', 'aviso');
            return;
        }
        guardarProveedoresAdministrados([...leerProveedoresAdministrados(), nombre]);
        sincronizarProveedoresEnSelectores();
        renderizarProveedoresAdmin();
        cerrarModal('modalAgregarProveedorAdmin');
        mostrarToastAdmin('Proveedor agregado', `${nombre} ya está disponible para asignarse a refacciones.`);
    }

    async function eliminarProveedorAdmin(claveCodificada) {
        let clave = claveCodificada || '';
        try { clave = decodeURIComponent(clave); } catch (_) {}
        const proveedor = construirProveedores().find(item => item.key === clave);
        if (!proveedor) return;

        const datos = [];
        if (proveedor.productos > 0) datos.push(`${proveedor.productos} refacción(es) registradas con este proveedor`);
        if (proveedor.unidades > 0) datos.push(`${proveedor.unidades} pza(s) en stock con valor de ${dinero(proveedor.valorCompra)}`);
        const respuesta = await window.rfConfirmarEliminar({
            tipo: 'proveedor',
            nombre: proveedor.nombre,
            datos,
            consecuencia: 'saldrá del catálogo y ya no podrás elegirlo en piezas nuevas. Sus refacciones no se mueven: conservan su stock, precios y el nombre del proveedor, marcado como "(eliminado)".'
        });
        if (respuesta !== 'eliminar') return;

        if (proveedor.items.length && typeof supabaseClient !== 'undefined') {
            const ids = proveedor.items.map(i => i.id).filter(id => id != null);
            const marcado = proveedor.nombre + SUFIJO_PROV_ELIMINADO;
            let fallo = null;
            const hechos = [];
            for (const i of proveedor.items.filter(x => x.id != null)) {
                const { error } = await supabaseClient.rpc('guardar_refaccion_admin', {
                    p_id: Number(i.id),
                    p_sku: i.sku || '',
                    p_nombre: i.nombre || i.descripcion || '',
                    p_categoria: i.categoria || '',
                    p_proveedor: marcado,
                    p_compatibilidad: i.compatibilidad || '',
                    p_stock: numero(i.stock),
                    p_precio_compra: numero(i.precio_compra),
                    p_precio_venta: numero(i.precio_venta)
                });
                if (error) { fallo = error; break; }
                i.proveedor = marcado;
                hechos.push(i);
            }
            if (fallo) {
                mostrarToastAdmin('No se pudo eliminar', `Se marcaron ${hechos.length} de ${ids.length} refacciones; error: ${fallo.message}`, 'error');
                renderizarProveedoresAdmin();
                return;
            }
            try {
                if (typeof cacheRefacciones !== 'undefined' && Array.isArray(cacheRefacciones)) {
                    cacheRefacciones.forEach(r => { if (ids.some(id => String(id) === String(r.id))) r.proveedor = marcado; });
                }
            } catch (_) {}
            sincronizarProveedoresEnSelectores();
        }
        guardarProveedoresAdministrados(leerProveedoresAdministrados().filter(nombre => normalizar(nombre) !== clave));
        ['filtro-proveedor', 'ref-proveedor'].forEach(id => {
            const select = document.getElementById(id);
            if (!select) return;
            Array.from(select.options).forEach(opcion => {
                if (opcion.value && normalizar(opcion.value) === clave) opcion.remove();
            });
        });
        renderizarProveedoresAdmin();
        if (typeof repintarInventario === 'function') repintarInventario();
        mostrarToastAdmin('Proveedor eliminado', `${proveedor.nombre} se quitó del catálogo.${proveedor.items.length ? ` Sus ${proveedor.items.length} refacción(es) conservan su nombre.` : ''}`);
    }

    function abrirProductosProveedorAdmin(claveCodificada) {
        let clave = claveCodificada;
        try {
            clave = decodeURIComponent(claveCodificada);
        } catch (_) {
            // Se usa el valor tal cual.
        }

        construirProveedores();
        const proveedor = proveedoresExtra.find((p) => p.key === clave);
        if (!proveedor) {
            mostrarToastAdmin('Proveedor no encontrado', 'Actualiza la lista e intenta de nuevo.', 'error');
            return;
        }

        proveedorActual = proveedor;

        const titulo = document.getElementById('adminProvModalTitulo');
        const resumen = document.getElementById('adminProvModalResumen');
        if (titulo) titulo.innerHTML = `<i class="fa-solid fa-truck-fast"></i> ${esc(proveedor.nombre)}`;
        if (resumen) {
                resumen.textContent = `${proveedor.productos} producto(s) • ${proveedor.unidades} unidad(es) • Valor compra ${dinero(proveedor.valorCompra)}`;
        }

        const tbody = document.getElementById('adminProvModalTabla');
        if (tbody) {
            if (!proveedor.items.length) {
                tbody.innerHTML = '<tr><td colspan="8" class="admin-empty">Este proveedor no tiene productos registrados.</td></tr>';
            } else {
                tbody.innerHTML = proveedor.items.map((item) => {
                    const stock = numero(item.stock);
                    const activo = productoActivo(item);
                    let estatus = '<span class="status status-ready">En stock</span>';
                    if (!activo) estatus = '<span class="badge-inactivo">Inactivo</span>';
                    else if (stock === 0) estatus = '<span class="badge-tag tag-danger">Agotado</span>';
                    else if (stock <= 3) estatus = '<span class="badge-tag tag-warning">Stock bajo</span>';

                    return `<tr class="${activo ? '' : 'fila-inactiva'}">
                        <td><span class="folio-chip">${esc(item.sku || 'N/A')}</span></td>
                        <td><strong>${esc(nombreProducto(item))}</strong></td>
                        <td>${esc(obtenerNombreCategoriaLegible(item.categoria))}</td>
                        <td>${esc(item.compatibilidad || 'Universal')}</td>
                        <td class="mono-text" style="text-align:center;">${stock}</td>
                        <td class="mono-text">${dinero(item.precio_compra)}</td>
                        <td class="mono-text">${dinero(item.precio_venta)}</td>
                        <td>${estatus}</td>
                    </tr>`;
                }).join('');
            }
        }

        abrirModal('modalProductosProveedorAdmin');
    }

    function specProveedoresAdmin() {
        const lista = proveedoresFiltrados();
        const rango = rangoPeriodoAdmin('prov');
        const suma = campo => lista.reduce((t, p) => t + numero(p[campo]), 0);
        const totalCompra = suma('valorCompra');
        const piezas = lista.flatMap(p => p.items.map(i => {
            const stock = numero(i.stock);
            return [p.nombre, i.sku || '', nombreProducto(i), obtenerNombreCategoriaLegible(i.categoria), fechaAltaRefaccion(i), stock,
                stock === 0 ? 'Agotado' : (stock <= 3 ? 'Stock bajo' : 'En stock'), numero(i.precio_compra), numero(i.precio_venta), stock * numero(i.precio_compra)];
        }));
        return {
            titulo: 'Concentrado de proveedores',
            descripcion: 'Productos, existencias y valor del inventario por proveedor según los filtros de la pantalla Proveedores.',
            archivo: `RepairFlow_Proveedores_${rango.periodo}`,
            filtros: [
                ['Alta de productos', rango.etiqueta],
                ['Proveedor', filtroTxt('buscadorProveedoresAdmin', 'Todos')],
                ['Categoría', filtroTxt('provCategoria', 'Todas')],
                ['Estado del stock', filtroTxt('provEstado')],
                ['Orden', filtroTxt('ordenProveedoresAdmin')]
            ],
            resumen: [
                { etiqueta: 'Proveedores', valor: lista.length, tipo: 'numero' },
                { etiqueta: 'Productos', valor: suma('productos'), tipo: 'numero' },
                { etiqueta: 'Unidades', valor: suma('unidades'), tipo: 'numero' },
                { etiqueta: 'Piezas en stock bajo', valor: suma('stockBajo'), tipo: 'numero' },
                { etiqueta: 'Valor a costo', valor: totalCompra, tipo: 'moneda' },
                { etiqueta: 'Utilidad potencial', valor: suma('valorVenta') - totalCompra, tipo: 'moneda' }
            ],
            columnas: [
                { titulo: 'Proveedor', tipo: 'texto', ancho: 26 },
                { titulo: 'Productos', tipo: 'numero', ancho: 10, total: true },
                { titulo: 'Unidades', tipo: 'numero', ancho: 10, total: true },
                { titulo: 'Stock bajo', tipo: 'numero', ancho: 10, total: true },
                { titulo: 'Agotados', tipo: 'numero', ancho: 10, total: true },
                { titulo: 'Valor a costo', tipo: 'moneda', ancho: 15, total: true },
                { titulo: 'Valor de venta', tipo: 'moneda', ancho: 15, total: true },
                { titulo: 'Participación', tipo: 'porcentaje', ancho: 12 },
                { titulo: 'Categorías', tipo: 'texto', ancho: 40, pdf: false }
            ],
            filas: lista.map(p => [p.nombre, p.productos, p.unidades, p.stockBajo, p.agotados, p.valorCompra, p.valorVenta,
                totalCompra ? numero(p.valorCompra) / totalCompra : 0, (p.listaCategorias || []).join(', ')]),
            hojasExtra: [{
                nombre: 'Productos',
                titulo: 'Productos por proveedor',
                columnas: [
                    { titulo: 'Proveedor', tipo: 'texto', ancho: 22 }, { titulo: 'SKU', tipo: 'texto', ancho: 13 },
                    { titulo: 'Producto', tipo: 'texto', ancho: 32 }, { titulo: 'Categoría', tipo: 'texto', ancho: 18 },
                    { titulo: 'Alta', tipo: 'fecha', ancho: 12 }, { titulo: 'Stock', tipo: 'numero', ancho: 8, total: true },
                    { titulo: 'Estado', tipo: 'texto', ancho: 11 }, { titulo: 'P. compra', tipo: 'moneda', ancho: 12 },
                    { titulo: 'P. venta', tipo: 'moneda', ancho: 12 }, { titulo: 'Valor a costo', tipo: 'moneda', ancho: 14, total: true }
                ],
                filas: piezas
            }]
        };
    }
    function imprimirProveedoresAdmin() { generarReporteAdmin('pdf', specProveedoresAdmin()); }
    function exportarProveedoresExcelAdmin() { generarReporteAdmin('excel', specProveedoresAdmin(), 'proveedor(es)'); }

    function imprimirProductosProveedorAdmin() {
        const proveedor = proveedorActual;
        if (!proveedor) return;
        const filas = proveedor.items.map(item => {
            const stock = numero(item.stock);
            return [item.sku || 'N/A', nombreProducto(item), obtenerNombreCategoriaLegible(item.categoria), item.compatibilidad || 'Universal',
                stock, numero(item.precio_compra), numero(item.precio_venta), stock * numero(item.precio_compra), productoActivo(item) ? 'Activo' : 'Inactivo'];
        });
        generarReporteAdmin('pdf', {
            titulo: 'Productos por proveedor',
            descripcion: 'Catálogo de refacciones surtidas por el proveedor, con existencias y valor a costo de compra.',
            archivo: `RepairFlow_Proveedor_${proveedor.nombre}`,
            filtros: [['Proveedor', proveedor.nombre]],
            resumen: [
                { etiqueta: 'Productos', valor: proveedor.productos, tipo: 'numero' },
                { etiqueta: 'Unidades', valor: proveedor.unidades, tipo: 'numero' },
                { etiqueta: 'Valor de stock (costo)', valor: filas.reduce((s, f) => s + f[7], 0), tipo: 'moneda' }
            ],
            columnas: [
                { titulo: 'SKU', tipo: 'texto' }, { titulo: 'Producto', tipo: 'texto' }, { titulo: 'Categoría', tipo: 'texto' },
                { titulo: 'Compatibilidad', tipo: 'texto' }, { titulo: 'Stock', tipo: 'numero', total: true },
                { titulo: 'P. compra', tipo: 'moneda' }, { titulo: 'P. venta', tipo: 'moneda' },
                { titulo: 'Valor stock', tipo: 'moneda', total: true }, { titulo: 'Estatus', tipo: 'texto' }
            ],
            filas,
            agruparPor: 2
        });
    }
    // =========================================================
    // REPORTES CON FILTROS, KPIs Y VISTA IMPRIMIBLE
    // =========================================================
    function nombresTecnicosDisponibles() {
        const set = new Set();
        tecnicosExtra.forEach((tec) => {
            if (tec.nombre) set.add(String(tec.nombre).trim());
        });
        obtenerOrdenesBase().forEach((orden) => {
            const nombre = String(orden.tecnico || '').trim();
            if (nombre && normalizar(nombre) !== 'sin asignar') set.add(nombre);
        });
        return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
    }

    function poblarFiltroTecnicosReporte() {
        const select = document.getElementById('repTecnico');
        if (!select) return;

        const actual = select.value;
        const nombres = nombresTecnicosDisponibles();
        select.innerHTML = '<option value="">Todos los técnicos</option>'
            + nombres.map((nombre) => `<option value="${esc(nombre)}">${esc(nombre)}</option>`).join('');

        if (actual && nombres.includes(actual)) select.value = actual;
    }

    function aplicarEstadoPeriodoReporte() {
        const periodo = document.getElementById('repPeriodo')?.value || 'mes';
        const desde = document.getElementById('repDesde');
        const hasta = document.getElementById('repHasta');
        const esPersonalizado = periodo === 'periodo';

        if (desde) desde.disabled = !esPersonalizado;
        if (hasta) hasta.disabled = !esPersonalizado;

        if (esPersonalizado) {
            const hoy = new Date();
            if (desde && !desde.value) desde.value = isoLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 1));
            if (hasta && !hasta.value) hasta.value = hoyISO();
        }
    }

    function rangoReporteActual() {
        const periodo = document.getElementById('repPeriodo')?.value || 'mes';
        const hoy = new Date();

        let desde = null;
        let hasta = null;

        if (periodo === 'hoy') {
            desde = hoyISO();
            hasta = hoyISO();
        } else if (periodo === 'semana') {
            const inicio = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() - 6, 12, 0, 0);
            desde = isoLocal(inicio);
            hasta = hoyISO();
        } else if (periodo === 'mes') {
            desde = isoLocal(new Date(hoy.getFullYear(), hoy.getMonth(), 1));
            hasta = hoyISO();
        } else if (periodo === 'anio') {
            desde = isoLocal(new Date(hoy.getFullYear(), 0, 1));
            hasta = hoyISO();
        } else if (periodo === 'periodo') {
            desde = document.getElementById('repDesde')?.value || null;
            hasta = document.getElementById('repHasta')?.value || null;
            if (desde && hasta && hasta < desde) [desde, hasta] = [hasta, desde];
        }

        let etiqueta = 'Histórico completo';
        if (desde && hasta) etiqueta = `${mostrarFecha(desde)} a ${mostrarFecha(hasta)}`;
        else if (desde) etiqueta = `Desde ${mostrarFecha(desde)}`;
        else if (hasta) etiqueta = `Hasta ${mostrarFecha(hasta)}`;

        return { desde, hasta, etiqueta, periodo };
    }

    function filtrarOrdenesReporte() {
        const rango = rangoReporteActual();
        const tecnico = normalizar(document.getElementById('repTecnico')?.value || '');
        const estatus = normalizar(document.getElementById('repEstatus')?.value || '');
        const prioridad = normalizar(document.getElementById('repPrioridad')?.value || '');
        const texto = normalizar(document.getElementById('repBusqueda')?.value || '');
        const orden = document.getElementById('repOrden')?.value || 'fecha_desc';

        let lista = obtenerOrdenesBase().filter((o) => {
            const fecha = fechaRegistroOrden(o);
            if (rango.desde && fecha < rango.desde) return false;
            if (rango.hasta && fecha > rango.hasta) return false;

            if (tecnico && !normalizar(o.tecnico || '').includes(tecnico)) return false;

            if (estatus) {
                const est = normalizar(o.estatus || 'recibido');
                if (est !== estatus) {
                    const grupoSeleccionado = window.repairflowGrupoEstado?.(estatus);
                    const grupoOrden = window.repairflowGrupoEstado?.(o.estatus);
                    if (!grupoSeleccionado || grupoSeleccionado !== grupoOrden || !['resguardo', 'cancelado'].includes(grupoSeleccionado)) return false;
                }
            }

            if (prioridad) {
                const p = normalizar(o.prioridad || 'normal');
                if (prioridad === 'garantia') {
                    if (!p.includes('garantia') && !p.includes('reingreso')) return false;
                } else if (p !== prioridad) {
                    return false;
                }
            }

            if (texto) {
                const contenido = normalizar([
                    o.folio, o.cliente_nombre, o.cliente_telefono, o.cliente_correo,
                    o.equipo, o.tipo_dispositivo, o.falla, o.diagnostico,
                    o.tecnico, o.estatus, o.observaciones, o.notas_tecnicas
                ].join(' '));
                if (!contenido.includes(texto)) return false;
            }

            return true;
        });

        switch (orden) {
            case 'fecha_asc':
                lista = lista.sort((a, b) => fechaRegistroOrden(a).localeCompare(fechaRegistroOrden(b)) || String(a.folio).localeCompare(String(b.folio), 'es', { numeric: true }));
                break;
            case 'folio_asc':
                lista = lista.sort((a, b) => String(a.folio).localeCompare(String(b.folio), 'es', { numeric: true }));
                break;
            case 'cliente_asc':
                lista = lista.sort((a, b) => normalizar(a.cliente_nombre).localeCompare(normalizar(b.cliente_nombre), 'es'));
                break;
            case 'costo_desc':
                lista = lista.sort((a, b) => numero(b.costo) - numero(a.costo));
                break;
            case 'saldo_desc':
                lista = lista.sort((a, b) => saldoOrden(b) - saldoOrden(a));
                break;
            default:
                lista = lista.sort((a, b) => fechaRegistroOrden(b).localeCompare(fechaRegistroOrden(a)) || String(b.folio).localeCompare(String(a.folio), 'es', { numeric: true }));
                break;
        }

        return { lista, rango };
    }

    function calcularKpisReporte(lista) {
        let cotizado = 0;
        let cobrado = 0;
        let saldo = 0;
        let efectivo = 0;
        let tarjeta = 0;
        let transferencia = 0;
        let conCobro = 0;

        lista.forEach((orden) => {
            const costo = numero(orden.costo);
            const monto = cobradoOrden(orden);
            cotizado += costo;
            cobrado += monto;
            saldo += saldoOrden(orden);

            if (monto > 0) {
                conCobro += 1;
                const metodo = categoriaMetodo(orden.metodo_pago);
                if (metodo === 'Tarjeta') tarjeta += monto;
                else if (metodo === 'Transferencia') transferencia += monto;
                else efectivo += monto;
            }
        });

        return {
            ordenes: lista.length,
            cotizado,
            cobrado,
            saldo,
            efectivo,
            tarjeta,
            transferencia,
            ticket: conCobro > 0 ? cobrado / conCobro : 0
        };
    }

    function renderizarReportesAdmin(reiniciarVista = true) {
        if (reiniciarVista) window.repairflowResetPagina('admin-reports');
        poblarFiltroTecnicosReporte();

        const { lista, rango } = filtrarOrdenesReporte();
        const kpis = calcularKpisReporte(lista);

        const setTexto = (id, valor) => {
            const el = document.getElementById(id);
            if (el) el.textContent = valor;
        };

        setTexto('repKpiOrdenes', String(kpis.ordenes));
        setTexto('repKpiCotizado', dinero(kpis.cotizado));
        setTexto('repKpiCobrado', dinero(kpis.cobrado));
        setTexto('repKpiSaldo', dinero(kpis.saldo));
        setTexto('repKpiEfectivo', dinero(kpis.efectivo));
        setTexto('repKpiTarjeta', dinero(kpis.tarjeta));
        setTexto('repKpiTransferencia', dinero(kpis.transferencia));
        setTexto('repKpiTicket', dinero(kpis.ticket));

        const resumen = document.getElementById('repResumenFiltros');
        const tbody = document.getElementById('tablaReportesAdmin');
        if (!tbody) return;

        if (!lista.length) {
            if (resumen) resumen.textContent = `0 órdenes • ${rango.etiqueta}`;
            window.repairflowPaginar('admin-reports', [], 8, 'paginadorReportesAdmin', renderizarReportesAdmin);
            tbody.innerHTML = '<tr><td colspan="5" class="admin-empty">No hay órdenes que coincidan con los filtros.</td></tr>';
            return;
        }

        const visibles = window.repairflowPaginar('admin-reports', lista, 8, 'paginadorReportesAdmin', () => renderizarReportesAdmin(false));
        if (resumen) resumen.textContent = `Mostrando ${visibles.length} de ${lista.length} orden(es) • ${rango.etiqueta}`;

        tbody.innerHTML = visibles.map((orden) => {
            const equipo = [orden.tipo_dispositivo, orden.equipo].filter(Boolean).join(' • ');
            const falla = orden.falla || orden.diagnostico || orden.observaciones || 'Sin detalle adicional';
            return `<tr class="order-summary-row">
                <td><small>${mostrarFecha(fechaRegistroOrden(orden))}</small> <span class="folio-chip">#${esc(orden.folio)}</span></td>
                <td><strong>${esc(orden.cliente_nombre || 'Cliente')}</strong><small class="table-secondary-line">${esc(equipo || 'Equipo sin detalle')}</small></td>
                <td>${badgeEstatus(orden.estatus, orden)}</td>
                <td class="mono-text report-cobrado">${dinero(cobradoOrden(orden))}</td>
                <td><button type="button" class="btn-expand-row" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i><span class="expand-label">Detalles</span></button></td>
            </tr>
            <tr class="order-detail-row" hidden>
                <td colspan="5"><div class="report-table-expanded">
                    <span><b>Equipo:</b> ${esc(equipo || 'Equipo sin detalle')}</span>
                    <span><b>Técnico:</b> ${esc(orden.tecnico || 'Sin asignar')}</span>
                    <span><b>Prioridad:</b> ${esc(etiquetaPrioridad(orden.prioridad))}</span>
                    <span><b>Costo:</b> ${dinero(orden.costo)}</span>
                    <span><b>Cobrado:</b> ${dinero(cobradoOrden(orden))}</span>
                    <span><b>Saldo:</b> ${dinero(saldoOrden(orden))}</span>
                    <span><b>Método de pago:</b> ${esc(orden.metodo_pago || 'No registrado')}</span>
                    ${orden.cliente_telefono ? `<span><b>Teléfono:</b> ${esc(orden.cliente_telefono)}</span>` : ''}
                    ${orden.cliente_correo ? `<span><b>Correo:</b> ${esc(orden.cliente_correo)}</span>` : ''}
                    <p><b>Falla / servicio:</b> ${esc(falla)}</p>
                    ${orden.notas_tecnicas ? `<p><b>Notas técnicas:</b> ${esc(orden.notas_tecnicas)}</p>` : ''}
                </div></td>
            </tr>`;
        }).join('');
    }

    function imprimirReporteAdmin() {
        const { lista, rango } = filtrarOrdenesReporte();
        const kpis = calcularKpisReporte(lista);
        const texto = id => (window.RFReporte ? window.RFReporte.textoFiltro(id) : (document.getElementById(id)?.value || 'Todos'));
        generarReporteAdmin('pdf', {
            titulo: 'Reporte de órdenes y cobros',
            descripcion: 'Órdenes que coinciden con los filtros de la pantalla, con lo cotizado, cobrado y pendiente.',
            archivo: 'RepairFlow_Ordenes_Cobros',
            filtros: [['Periodo', rango.etiqueta], ['Técnico', texto('repTecnico')], ['Estatus', texto('repEstatus')], ['Prioridad', texto('repPrioridad')], ['Búsqueda', document.getElementById('repBusqueda')?.value || 'Sin búsqueda']],
            resumen: [
                { etiqueta: 'Órdenes', valor: kpis.ordenes, tipo: 'numero' },
                { etiqueta: 'Cotizado', valor: kpis.cotizado, tipo: 'moneda' },
                { etiqueta: 'Cobrado', valor: kpis.cobrado, tipo: 'moneda' },
                { etiqueta: 'Saldo', valor: kpis.saldo, tipo: 'moneda' },
                { etiqueta: 'Ticket promedio', valor: kpis.ticket, tipo: 'moneda' }
            ],
            columnas: columnasOrdenesReporte(),
            filas: lista.map(filaOrdenReporte),
            agruparPor: 4
        });
    }

    function columnasOrdenesReporte() {
        return [
            { titulo: 'Fecha', tipo: 'fecha', ancho: 12 }, { titulo: 'Folio', tipo: 'texto', ancho: 10 },
            { titulo: 'Cliente', tipo: 'texto', ancho: 24 }, { titulo: 'Equipo / servicio', tipo: 'texto', ancho: 30 },
            { titulo: 'Técnico', tipo: 'texto', ancho: 20 }, { titulo: 'Estatus', tipo: 'texto', ancho: 14 },
            { titulo: 'Prioridad', tipo: 'texto', ancho: 14, pdf: false },
            { titulo: 'Costo', tipo: 'moneda', ancho: 13, total: true }, { titulo: 'Cobrado', tipo: 'moneda', ancho: 13, total: true },
            { titulo: 'Saldo', tipo: 'moneda', ancho: 13, total: true }
        ];
    }

    function filaOrdenReporte(orden) {
        return [
            fechaRegistroOrden(orden), `#${orden.folio}`, orden.cliente_nombre || 'Cliente',
            [orden.tipo_dispositivo, orden.equipo, orden.falla || orden.diagnostico].filter(Boolean).join(' • ') || 'Sin detalle',
            orden.tecnico || 'Sin asignar', orden.estatus || 'Recibido', etiquetaPrioridad(orden.prioridad),
            numero(orden.costo), cobradoOrden(orden), saldoOrden(orden)
        ];
    }

    window.RFAdminReporteOrdenes = { columnas: columnasOrdenesReporte, fila: filaOrdenReporte };
    async function actualizarReportesAdmin() {
        await cargarOrdenes(true);
        await cargarTecnicos();
        poblarFiltroTecnicosReporte();
        renderizarReportesAdmin();
        mostrarToastAdmin('Reportes actualizados', 'Los filtros y KPIs se recalcularon con la información más reciente.');
    }

    // =========================================================
    // EXPORTACIÓN COMPLETA A EXCEL (.XLSX)
    // =========================================================
    function crearHojaExcel(aoa, anchos, conFiltro) {
        const hoja = XLSX.utils.aoa_to_sheet(aoa);
        const rango = XLSX.utils.decode_range(hoja['!ref'] || 'A1:A1');

        for (let col = rango.s.c; col <= rango.e.c; col += 1) {
            const celda = hoja[XLSX.utils.encode_cell({ r: 0, c: col })];
            if (celda) {
                celda.s = {
                    font: { bold: true, color: { rgb: 'FFFFFF' }, sz: 10 },
                    fill: { fgColor: { rgb: '1E40AF' } },
                    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
                    border: {
                        top: { style: 'thin', color: { rgb: '1E3A8A' } },
                        bottom: { style: 'thin', color: { rgb: '1E3A8A' } }
                    }
                };
            }
        }

        hoja['!cols'] = (anchos || []).map((w) => ({ wch: w }));
        hoja['!rows'] = [{ hpt: 26 }];
        if (conFiltro !== false && aoa.length > 1) {
            hoja['!autofilter'] = { ref: hoja['!ref'] };
        }
        return hoja;
    }

    async function exportarReporteExcelAdmin() {
        if (typeof XLSX === 'undefined') {
            mostrarToastAdmin('Excel no disponible', 'No se cargó la librería de Excel. Revisa la conexión e intenta de nuevo.', 'error');
            return;
        }

        await cargarOrdenes();
        await cargarRefacciones();
        await cargarTecnicos();

        const { lista, rango } = filtrarOrdenesReporte();
        const kpis = calcularKpisReporte(lista);

        const clientes = construirClientes();
        const proveedores = construirProveedores();
        const tecnicos = construirTecnicosMetricas();
        const productos = obtenerRefaccionesBase();

        const libro = XLSX.utils.book_new();

        // 1. Resumen y filtros aplicados
        const tecnicoFiltro = document.getElementById('repTecnico')?.value || 'Todos';
        const estatusFiltro = document.getElementById('repEstatus')?.value || 'Todos';
        const prioridadFiltro = document.getElementById('repPrioridad')?.value || 'Todas';
        const busquedaFiltro = document.getElementById('repBusqueda')?.value || '';

        const resumen = [
            ['REPORTE ADMINISTRATIVO REPAIRFLOW', ''],
            ['Generado', new Date().toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' })],
            ['Periodo', rango.etiqueta],
            ['Filtro técnico', tecnicoFiltro],
            ['Filtro estatus', estatusFiltro],
            ['Filtro prioridad', prioridadFiltro],
            ['Búsqueda', busquedaFiltro || '(sin búsqueda)'],
            ['', ''],
            ['Órdenes en el filtro', kpis.ordenes],
            ['Cotizado', kpis.cotizado],
            ['Cobrado', kpis.cobrado],
            ['Saldo por cobrar', kpis.saldo],
            ['Efectivo', kpis.efectivo],
            ['Tarjeta', kpis.tarjeta],
            ['Transferencia', kpis.transferencia],
            ['Ticket promedio', kpis.ticket],
            ['', ''],
            ['Clientes registrados', clientes.length],
            ['Técnicos / ingenieros', tecnicos.length],
            ['Productos en catálogo', productos.length],
            ['Proveedores', proveedores.length]
        ];
        XLSX.utils.book_append_sheet(libro, crearHojaExcel(resumen, [34, 42], false), 'Resumen');

        // 2. Órdenes filtradas
        const ordenesAOA = [[
            'Fecha', 'Folio', 'Cliente', 'Teléfono', 'Correo', 'Tipo de dispositivo',
            'Equipo', 'Falla reportada', 'Diagnóstico', 'Técnico', 'Estatus', 'Prioridad',
            'Costo', 'Cobrado', 'Saldo', 'Método de pago', 'Fecha cita', 'Hora cita',
            'Notas técnicas', 'Observaciones'
        ]];
        lista.forEach((o) => {
            ordenesAOA.push([
                fechaRegistroOrden(o), o.folio || '', o.cliente_nombre || 'Cliente', o.cliente_telefono || '',
                o.cliente_correo || '', o.tipo_dispositivo || '', o.equipo || '', o.falla || '',
                o.diagnostico || '', o.tecnico || 'Sin asignar', o.estatus || 'Recibido',
                etiquetaPrioridad(o.prioridad), numero(o.costo), cobradoOrden(o), saldoOrden(o),
                o.metodo_pago || '', o.fecha_cita || '', o.hora_cita || '',
                o.notas_tecnicas || '', o.observaciones || ''
            ]);
        });
        XLSX.utils.book_append_sheet(libro, crearHojaExcel(ordenesAOA, [12, 11, 26, 15, 24, 16, 22, 30, 30, 20, 14, 20, 11, 11, 11, 14, 12, 10, 32, 30]), 'Ordenes');

        // 3. Clientes
        const clientesAOA = [['Cliente', 'Teléfono', 'Correo', 'Visitas', 'Última visita', 'Cotizado', 'Cobrado', 'Saldo']];
        clientes.forEach((c) => {
            clientesAOA.push([c.nombre, c.telefono || '', c.correo || '', c.visitas, c.ultima || '', c.cotizado, c.cobrado, c.saldo]);
        });
        XLSX.utils.book_append_sheet(libro, crearHojaExcel(clientesAOA, [28, 15, 26, 9, 13, 12, 12, 12]), 'Clientes');

        // 4. Técnicos
        const tecnicosAOA = [['Técnico / Ingeniero', 'Rol', 'Correo', 'Estatus', 'Órdenes', 'Finalizadas', 'En proceso', 'Cobrado']];
        tecnicos.forEach((t) => {
            tecnicosAOA.push([t.nombre, t.rol, t.correo || '', t.activo ? 'Activo' : 'Inactivo', t.total, t.finalizadas, t.enProceso, t.cobrado]);
        });
        XLSX.utils.book_append_sheet(libro, crearHojaExcel(tecnicosAOA, [28, 14, 28, 10, 10, 11, 11, 12]), 'Tecnicos');

        // 5. Productos
        const productosAOA = [[
            'SKU', 'Producto', 'Categoría', 'Proveedor', 'Compatibilidad', 'Stock',
            'P. compra', 'P. venta', 'Valor en stock', 'Estatus'
        ]];
        productos.forEach((item) => {
            const stock = numero(item.stock);
            const activo = productoActivo(item);
            let estatus = activo ? 'Activo' : 'Inactivo';
            if (activo && stock === 0) estatus = 'Agotado';
            else if (activo && stock <= 3) estatus = 'Stock bajo';
            productosAOA.push([
                item.sku || '', nombreProducto(item), obtenerNombreCategoriaLegible(item.categoria),
                item.proveedor || 'Sin proveedor', item.compatibilidad || 'Universal', stock,
                numero(item.precio_compra), numero(item.precio_venta),
                numero(item.precio_compra) * stock, estatus
            ]);
        });
        XLSX.utils.book_append_sheet(libro, crearHojaExcel(productosAOA, [12, 32, 20, 20, 20, 8, 11, 11, 13, 13]), 'Productos');

        // 6. Proveedores
        const proveedoresAOA = [['Proveedor', 'Productos', 'Unidades', 'Valor compra', 'Valor venta', 'Categorías']];
        proveedores.forEach((p) => {
            proveedoresAOA.push([p.nombre, p.productos, p.unidades, p.valorCompra, p.valorVenta, (p.listaCategorias || []).join(', ')]);
        });
        XLSX.utils.book_append_sheet(libro, crearHojaExcel(proveedoresAOA, [26, 10, 10, 13, 13, 40]), 'Proveedores');

        const nombreArchivo = `RepairFlow_Reporte_${rango.periodo || 'periodo'}_${isoLocal(new Date())}.xlsx`;
        XLSX.writeFile(libro, nombreArchivo);
        mostrarToastAdmin('Excel generado', `Se descargó ${nombreArchivo} con órdenes, clientes, técnicos, productos y proveedores.`);
    }

    // =========================================================
    // GESTIÓN DE PERSONAL: ACTIVAR / DESACTIVAR / ELIMINAR
    // =========================================================
    function construirTecnicosMetricas(incluirEliminados = false) {
        let base = tecnicosExtra.filter((tec) => {
            const rol = normalizar(tec.rol);
            return rol.includes('tecnico') || rol.includes('ingeniero') || !tec.rol;
        });

        // Eliminados: ya no tienen cuenta pero su nombre sigue en órdenes registradas
        if (incluirEliminados && base.length) {
            const conCuenta = new Set(tecnicosExtra.map(tec => normalizar(tec.nombre)));
            const vistos = new Set();
            obtenerOrdenesBase().forEach((orden) => {
                const nombre = String(orden.tecnico || '').trim();
                const clave = normalizar(nombre);
                if (!nombre || clave === 'sin asignar' || conCuenta.has(clave) || vistos.has(clave) || tecnicoDeOrden(nombre)) return;
                vistos.add(clave);
                base = base.concat({ id: null, nombre, rol: 'tecnico', correo: '', activo: false, eliminado: true });
            });
        }

        if (!base.length) {
            const nombres = new Set();
            obtenerOrdenesBase().forEach((orden) => {
                const nombre = String(orden.tecnico || '').trim();
                if (nombre && normalizar(nombre) !== 'sin asignar') nombres.add(nombre);
            });
            base = Array.from(nombres).map((nombre) => ({
                id: null,
                nombre,
                rol: 'Técnico',
                correo: '',
                activo: true
            }));
        }

        return base.map((tec) => {
            const clave = normalizar(tec.nombre);
            const propias = obtenerOrdenesBase().filter((orden) => {
                const tecnicoOrden = normalizar(orden.tecnico || '');
                if (!tecnicoOrden || tecnicoOrden === 'sin asignar') return false;
                return tecnicoOrden === clave || tecnicoOrden.includes(clave);
            });

            const finalizadas = propias.filter(ordenFinalizada).length;
            const cobrado = propias.reduce((acc, orden) => acc + cobradoOrden(orden), 0);

            return {
                id: tec.id,
                nombre: tec.nombre || 'Sin nombre',
                rol: normalizar(tec.rol).includes('ingeniero') ? 'Ingeniero' : 'Técnico',
                correo: tec.correo || '',
                activo: !tec.eliminado && tecnicoActivo(tec),
                eliminado: !!tec.eliminado,
                // Fecha y hora completas de alta, para ordenar por antigüedad sin empates
                alta: tec.created_at ? String(tec.created_at) : '',
                total: propias.length,
                finalizadas,
                enProceso: propias.length - finalizadas,
                ordenesActivas: propias.filter(ordenActivaEnTaller),
                ordenes: propias,
                cobrado,
                original: tec
            };
        }).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    }

    function poblarFiltroCargaTecnicos() {
        // El técnico ahora es un campo con lista (RFCombo); solo se llena el select si existe como tal
        const select = document.getElementById('filtroCargaTecnico');
        if (select && select.tagName === 'SELECT') {
            const actual = select.value;
            const nombres = new Set([
                ...tecnicosExtra.map(tec => tec.nombre).filter(Boolean),
                ...obtenerOrdenesBase().map(orden => orden.tecnico).filter(Boolean)
            ]);
            select.innerHTML = '<option value="">Todos los técnicos</option>' +
                [...nombres].sort((a, b) => a.localeCompare(b, 'es')).map(nombre => `<option value="${esc(nombre)}">${esc(nombre)}</option>`).join('');
            if (actual && [...nombres].includes(actual)) select.value = actual;
        }

        const selectEstado = document.getElementById('filtroCargaEstatus');
        if (selectEstado && typeof window.REPAIRFLOW_ESTADOS !== 'undefined') {
            const actual = selectEstado.value;
            selectEstado.innerHTML = '<option value="">Todos los estatus activos</option><option value="sin asignar">Sin asignar</option>' +
                window.REPAIRFLOW_ESTADOS.map(estado => `<option value="${esc(estado.nombre)}">${esc(estado.nombre)}</option>`).join('');
            if (actual && [...selectEstado.options].some(option => option.value === actual)) selectEstado.value = actual;
        }
    }

    function ordenActivaEnTaller(orden) {
        const est = normalizar(orden.estatus || 'recibido');
        return !est.includes('entregado') && !est.includes('cancelado') && !est.includes('abandonado') && !est.includes('resguardo');
    }

    function obtenerCargaTrabajoFiltradaAdmin() {
        const activas = obtenerOrdenesBase().filter(ordenActivaEnTaller).sort((a, b) => {
            const fechaA = fechaCitaOrden(a) || '0000-00-00';
            const fechaB = fechaCitaOrden(b) || '0000-00-00';
            return fechaB.localeCompare(fechaA) || String(b.folio).localeCompare(String(a.folio), 'es', { numeric: true });
        });

        // Folio: solo los que empiezan con lo escrito (sin "#" ni espacios)
        const folio = normalizar(document.getElementById('filtroCargaBusqueda')?.value || '').replace(/[#\s]/g, '');
        const equipo = normalizar(document.getElementById('filtroCargaEquipo')?.value || '');
        const tecnico = normalizar(document.getElementById('filtroCargaTecnico')?.value || '');
        const estatus = normalizar(document.getElementById('filtroCargaEstatus')?.value || '');
        const rol = document.getElementById('filtroCargaRol')?.value || '';
        const filtradas = activas.filter(orden => {
            const estado = normalizar(orden.estatus || 'recibido');
            // Puesto: según la cuenta del técnico asignado (sin asignar o eliminado no tiene puesto)
            if (rol && rolDeTecnicoOrden(orden.tecnico) !== rol) return false;
            if (folio &&!normalizar(orden.folio).replace(/[#\s]/g, '').startsWith(folio)) return false;
            if (equipo && !normalizar(`${orden.equipo} ${orden.tipo_dispositivo || ''}`).includes(equipo)) return false;
            if (tecnico && !normalizar(orden.tecnico || 'Sin asignar').includes(tecnico)) return false;
            if (estatus === 'sin asignar' && normalizar(orden.tecnico) !== 'sin asignar' && orden.tecnico) return false;
            if (estatus && estatus !== 'sin asignar' && estatus === 'listo' && !estado.includes('listo')) return false;
            if (estatus && estatus !== 'sin asignar' && estatus !== 'listo' && !estado.includes(estatus)) return false;
            return true;
        });
        return { activas, filtradas };
    }

    async function cargarCargaTrabajoActiva(reiniciarVista = true) {
        const tbody = document.getElementById('tablaCargaTrabajo');
        const resumen = document.getElementById('cargaTrabajoResumen');
        if (!tbody) return;
        if (reiniciarVista) window.repairflowResetPagina('admin-workload');

        await cargarOrdenes();
        poblarFiltroCargaTecnicos();

        const { activas, filtradas } = obtenerCargaTrabajoFiltradaAdmin();
        if (vistaTecnicosActual === 'carga') actualizarKpisTecnicosAdmin();
        const visibles = window.repairflowPaginar('admin-workload', filtradas, 5, 'paginadorCargaAdmin', () => cargarCargaTrabajoActiva(false));

        if (resumen) {
            resumen.textContent = `${filtradas.length} de ${activas.length} orden(es) en taller.`;
        }

        if (!visibles.length) {
            tbody.innerHTML = '<tr><td colspan="5" class="admin-empty">No hay órdenes que coincidan con los filtros.</td></tr>';
            return;
        }

        tbody.innerHTML = visibles.map((orden) => `
            <tr class="order-summary-row">
                <td><span class="folio-chip">#${esc(orden.folio)}</span></td>
                <td><strong>${esc(orden.equipo || 'Equipo')}</strong></td>
                <td>${esc(orden.tecnico || 'Sin asignar')}</td>
                <td>${badgeEstatus(orden.estatus, orden)}</td>
                <td><button type="button" class="btn-expand-row" data-open-label="Más acciones" data-close-label="Ocultar" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i><span class="expand-label">Más acciones</span></button></td>
            </tr>
            <tr class="order-detail-row" hidden>
                <td colspan="5"><div class="order-detail-grid">
                    <span><b>Diagnóstico / trabajo:</b> ${esc(orden.diagnostico || orden.falla || 'Pendiente')}</span>
                    <span><b>Fecha de ingreso:</b> ${mostrarFecha(fechaRegistroOrden(orden))}</span>
                    <span><b>Fecha de cita:</b> ${mostrarFecha(fechaCitaOrden(orden))}</span>
                </div>
                <div class="order-detail-actions">
                    <button type="button" class="btn-action" data-admin-action="cambiar-tecnico" data-folio="${esc(orden.folio)}"><i class="fa-solid fa-user-pen"></i> Cambiar técnico</button>
                    <button type="button" class="btn-mini btn-mini-danger" data-admin-action="cancelar-orden-extra" data-folio="${esc(orden.folio)}">Cancelar</button>
                    <button type="button" class="btn-mini btn-mini-danger" data-admin-action="eliminar-orden-extra" data-folio="${esc(orden.folio)}">Eliminar</button>
                </div></td>
            </tr>`).join('');
    }

    function tecnicosFiltradosAdmin() {
        const criterio = document.getElementById('ordenPersonalAdmin')?.value || 'nombre_asc';
        const texto = normalizar(document.getElementById('buscadorTecnicosAdmin')?.value || '');
        const filtroActivo = document.getElementById('filtroEstadoTecnicosAdmin')?.value || '';
        const filtroRol = document.getElementById('filtroRolTecnicosAdmin')?.value || '';
        // "Todos los estados" = activos e inactivos; los eliminados se ven solo con su opción
        const lista = construirTecnicosMetricas(filtroActivo === 'eliminado').filter(tec => {
            const coincideTexto = !texto || normalizar(`${tec.nombre} ${tec.correo}`).includes(texto);
            const coincideRol = !filtroRol || normalizar(tec.rol) === filtroRol;
            const coincideEstado = filtroActivo === 'eliminado' ? tec.eliminado
                : !filtroActivo || (filtroActivo === 'activo' ? tec.activo : !tec.activo);
            return coincideTexto && coincideRol && coincideEstado;
        });
        const porNombre = (a, b) => a.nombre.localeCompare(b.nombre, 'es');
        // Sin fecha de alta (p. ej. eliminados) van al final
        const altaAsc = (a, b) => (a.alta || '9999') .localeCompare(b.alta || '9999');
        if (criterio === 'ordenes_desc') lista.sort((a, b) => b.total - a.total || porNombre(a, b));
        else if (criterio === 'ordenes_asc') lista.sort((a, b) => a.total - b.total || porNombre(a, b));
        else if (criterio === 'antiguos') lista.sort((a, b) => altaAsc(a, b) || porNombre(a, b));
        else if (criterio === 'recientes') lista.sort((a, b) => (b.alta || '').localeCompare(a.alta || '') || porNombre(a, b));
        else if (criterio === 'activos') lista.sort((a, b) => Number(b.activo) - Number(a.activo) || porNombre(a, b));
        return lista;
    }

    function renderGestionTecnicos(reiniciarVista = true) {
        const tbody = document.getElementById('tablaGestionPersonal');
        if (!tbody) return;
        if (reiniciarVista) window.repairflowResetPagina('admin-technicians');

        const lista = tecnicosFiltradosAdmin();
        actualizarBadgePendientes();
        if (vistaTecnicosActual === 'personal') actualizarKpisTecnicosAdmin();

        if (!lista.length) {
            tbody.innerHTML = '<tr><td colspan="5" class="admin-empty">No hay técnicos ni ingenieros que coincidan con los filtros.</td></tr>';
            document.getElementById('paginadorTecnicosAdmin')?.replaceChildren();
            return;
        }

        const visibles = window.repairflowPaginar('admin-technicians', lista, 5, 'paginadorTecnicosAdmin', () => renderGestionTecnicos(false));
        tbody.innerHTML = visibles.map((tec) => {
            const idAttr = esc(tec.id == null ? '' : tec.id);
            const nombreAttr = codAttr(tec.nombre);
            const toggle = tec.activo
                ? `<button type="button" class="btn-mini btn-mini-danger" data-admin-action="desactivar-tecnico" data-id="${idAttr}" data-nombre="${nombreAttr}">Desactivar</button>`
                : `<button type="button" class="btn-mini btn-mini-success" data-admin-action="reactivar-tecnico" data-id="${idAttr}" data-nombre="${nombreAttr}">Reactivar</button>`;
            const eliminar = tec.id != null
                ? `<button type="button" class="btn-mini btn-mini-danger" data-admin-action="eliminar-tecnico" data-id="${idAttr}" data-nombre="${nombreAttr}">Eliminar</button>`
                : `<button type="button" class="btn-mini btn-mini-danger" disabled title="Solo aparece por nombre en órdenes antiguas; no tiene cuenta">Eliminar</button>`;

            const activas = tec.ordenesActivas || [];
            const maxCarga = Math.max(8, ...lista.map(t => (t.ordenesActivas || []).length));
            const proporcion = activas.length / maxCarga;
            const nivel = proporcion >= 0.75 ? 'alta' : (proporcion >= 0.4 ? 'media' : 'baja');

            return `<tr class="${tec.activo ? '' : 'fila-inactiva'} order-summary-row">
                <td><strong>${esc(tec.nombre)}</strong><small class="table-secondary-line">${esc(tec.rol)}${tec.correo ? ' · ' + esc(tec.correo) : ''}</small></td>
                <td>${tec.eliminado ? '<span class="badge-inactivo">Eliminado</span>' : tec.activo ? '<span class="status status-ready">Activo</span>' : '<span class="badge-inactivo">Inactivo</span>'}</td>
                <td><div class="tec-carga-meter tec-carga-${nivel}" title="${activas.length} orden(es) activa(s)"><span style="width:${Math.min(100, activas.length / maxCarga * 100)}%"></span></div><small class="tec-carga-num">${activas.length} activa(s)</small></td>
                <td class="mono-text">${tec.finalizadas}</td>
                <td><button type="button" class="btn-expand-row" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i><span class="expand-label">Detalles</span></button></td>
            </tr>
            <tr class="order-detail-row" hidden>
                <td colspan="5">
                    <div class="order-detail-actions">
                        ${tec.total ? `<button type="button" class="btn-mini btn-mini-primary" data-admin-action="ver-carga-tecnico" data-nombre="${nombreAttr}"><i class="fa-solid fa-list-check"></i> Ver carga</button>` : ''}
                        ${tec.eliminado ? '<small class="table-secondary-line">Cuenta eliminada: solo queda en órdenes registradas.</small>' : `${toggle} ${eliminar}`}
                    </div>
                </td>
            </tr>`;
        }).join('');
    }

    function specPersonalAdmin() {
        const lista = tecnicosFiltradosAdmin();
        return {
            titulo: 'Reporte de personal técnico',
            descripcion: 'Técnicos e ingenieros con su carga actual y productividad según los filtros de la pantalla Técnicos.',
            archivo: 'RepairFlow_Personal',
            filtros: [
                ['Búsqueda', filtroTxt('buscadorTecnicosAdmin', 'Sin búsqueda')],
                ['Puesto', filtroTxt('filtroRolTecnicosAdmin')],
                ['Estado', filtroTxt('filtroEstadoTecnicosAdmin')],
                ['Orden', filtroTxt('ordenPersonalAdmin')]
            ],
            resumen: [
                { etiqueta: 'Técnicos', valor: lista.length, tipo: 'numero' },
                { etiqueta: 'Activos', valor: lista.filter(t => t.activo).length, tipo: 'numero' },
                { etiqueta: 'Órdenes activas', valor: lista.reduce((s, t) => s + (t.ordenesActivas || []).length, 0), tipo: 'numero' },
                { etiqueta: 'Órdenes finalizadas', valor: lista.reduce((s, t) => s + t.finalizadas, 0), tipo: 'numero' }
            ],
            columnas: [
                { titulo: 'Nombre', tipo: 'texto', ancho: 28 },
                { titulo: 'Rol', tipo: 'texto', ancho: 12 },
                { titulo: 'Estatus', tipo: 'texto', ancho: 11 },
                { titulo: 'Correo', tipo: 'texto', ancho: 30 },
                { titulo: 'Órdenes activas', tipo: 'numero', ancho: 12, total: true },
                { titulo: 'Finalizadas', tipo: 'numero', ancho: 12, total: true },
                { titulo: 'Órdenes totales', tipo: 'numero', ancho: 12, total: true },
                { titulo: 'Efectividad', tipo: 'porcentaje', ancho: 12 }
            ],
            filas: lista.map(t => [t.nombre, t.rol, t.activo ? 'Activo' : 'Inactivo', t.correo || '', (t.ordenesActivas || []).length,
                t.finalizadas, t.total, t.total ? t.finalizadas / t.total : 0]),
            agruparPor: 1
        };
    }

    function exportarPersonalFiltradoAdmin() { generarReporteAdmin('excel', specPersonalAdmin(), 'técnico(s)'); }
    function imprimirPersonalFiltradoAdmin() { generarReporteAdmin('pdf', specPersonalAdmin()); }

    async function specCargaAdmin() {
        await cargarOrdenes();
        poblarFiltroCargaTecnicos();
        const { activas, filtradas } = obtenerCargaTrabajoFiltradaAdmin();
        const sinAsignar = filtradas.filter(o => !o.tecnico || normalizar(o.tecnico) === 'sin asignar').length;
        return {
            titulo: 'Reporte de carga de trabajo',
            descripcion: 'Órdenes activas en taller (sin entregadas, canceladas ni en resguardo) según los filtros de la pantalla Técnicos.',
            archivo: 'RepairFlow_Carga_Trabajo',
            filtros: [
                ['Folio (empieza con)', filtroTxt('filtroCargaBusqueda', 'Todos')],
                ['Equipo / modelo', filtroTxt('filtroCargaEquipo', 'Todos')],
                ['Técnico / ingeniero', filtroTxt('filtroCargaTecnico', 'Todos')],
                ['Puesto', filtroTxt('filtroCargaRol')],
                ['Estatus', filtroTxt('filtroCargaEstatus')]
            ],
            resumen: [
                { etiqueta: 'Órdenes en el reporte', valor: filtradas.length, tipo: 'numero' },
                { etiqueta: 'Órdenes activas en taller', valor: activas.length, tipo: 'numero' },
                { etiqueta: 'Sin asignar', valor: sinAsignar, tipo: 'numero' },
                { etiqueta: 'Valor cotizado', valor: filtradas.reduce((s, o) => s + numero(o.costo), 0), tipo: 'moneda' }
            ],
            columnas: [
                { titulo: 'Folio', tipo: 'texto', ancho: 11 },
                { titulo: 'Ingreso', tipo: 'fecha', ancho: 12 },
                { titulo: 'Cita', tipo: 'fecha', ancho: 12 },
                { titulo: 'Equipo', tipo: 'texto', ancho: 24 },
                { titulo: 'Técnico', tipo: 'texto', ancho: 22 },
                { titulo: 'Estatus', tipo: 'texto', ancho: 18 },
                { titulo: 'Diagnóstico / trabajo', tipo: 'texto', ancho: 40 },
                { titulo: 'Cotizado', tipo: 'moneda', ancho: 13, total: true }
            ],
            filas: filtradas.map(o => [`#${o.folio || ''}`, fechaRegistroOrden(o), fechaCitaOrden(o), o.equipo || '', o.tecnico || 'Sin asignar',
                o.estatus || 'Recibido', o.diagnostico || o.falla || '', numero(o.costo)]),
            agruparPor: 4
        };
    }

    async function exportarCargaFiltradaAdmin() { generarReporteAdmin('excel', await specCargaAdmin(), 'orden(es)'); }
    async function imprimirCargaFiltradaAdmin() { generarReporteAdmin('pdf', await specCargaAdmin()); }

    // =========================================================
    // PENDIENTES DE ASIGNAR: equipos activos sin técnico válido
    // (recién registrados sin asignar, o con técnico eliminado/desactivado)
    // =========================================================
    const MOTIVO_PENDIENTE = { sin: 'Sin técnico/ingeniero', eliminado: 'Técnico/ingeniero eliminado', inactivo: 'Técnico/ingeniero desactivado' };

    function isoLocalAdmin(fecha) {
        return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`;
    }

    function tecnicosAsignables() {
        return tecnicosExtra.filter(tec => {
            const rol = normalizar(tec.rol);
            return (rol.includes('tecnico') || rol.includes('ingeniero') || !tec.rol) && tecnicoActivo(tec);
        });
    }

    // 'tecnico' o 'ingeniero' según la cuenta del técnico de una orden; '' si no tiene cuenta
    function rolDeTecnicoOrden(nombreOrden) {
        const nombre = String(nombreOrden || '').trim();
        if (!nombre || normalizar(nombre) === 'sin asignar') return '';
        const tec = tecnicoDeOrden(nombre);
        if (!tec) return '';
        return normalizar(tec.rol).includes('ingeniero') ? 'ingeniero' : 'tecnico';
    }

    function tecnicoDeOrden(nombreOrden) {
        const buscado = normalizar(nombreOrden);
        if (!buscado) return null;
        return tecnicosExtra.find(tec => normalizar(tec.nombre) === buscado)
            || tecnicosExtra.find(tec => { const c = normalizar(tec.nombre); return c && (buscado.includes(c) || c.includes(buscado)); })
            || null;
    }

    function motivoPendiente(orden) {
        if (!ordenActivaEnTaller(orden)) return '';
        const grupo = typeof window.repairflowGrupoEstado === 'function' ? window.repairflowGrupoEstado(orden.estatus) : '';
        if (grupo === 'listo' || normalizar(orden.estatus).includes('listo')) return '';
        const nombre = String(orden.tecnico || '').trim();
        if (!nombre || normalizar(nombre) === 'sin asignar') return 'sin';
        if (!tecnicosExtra.length) return '';
        const tec = tecnicoDeOrden(nombre);
        if (!tec) return 'eliminado';
        if (!tecnicoActivo(tec)) return 'inactivo';
        return '';
    }

    function listaPendientesAdmin() {
        return obtenerOrdenesBase().map(orden => ({ orden, motivo: motivoPendiente(orden) })).filter(item => item.motivo);
    }

    function actualizarBadgePendientes() {
        const badge = document.getElementById('badgePendientesAdmin');
        if (!badge) return;
        const total = listaPendientesAdmin().length;
        badge.textContent = total;
        badge.hidden = total === 0;
    }

    function claveCitaOrden(orden) {
        const fecha = orden.fecha_cita ? String(orden.fecha_cita).slice(0, 10) : '';
        return fecha ? `${fecha} ${String(orden.hora_cita || '99:99').slice(0, 5)}` : '9999';
    }

    // 'urgente', 'garantia' o 'normal'
    function prioridadPendiente(orden) {
        const p = normalizar(orden.prioridad);
        if (p.includes('urg')) return 'urgente';
        if (p.includes('garant')) return 'garantia';
        return 'normal';
    }

    // Rango del panel "Cita" (fechas de cita: incluye días que vienen)
    function rangoCitaPendientesAdmin(idSelect = 'pendCita') {
        const sel = document.getElementById(idSelect);
        const cita = sel?.value || 'todo';
        const hoyD = new Date();
        const iso = d => isoLocalAdmin(d);
        const mas = n => { const d = new Date(hoyD); d.setDate(d.getDate() + n); return iso(d); };
        const hoy = iso(hoyD);
        if (cita === 'hoy') return { cita, desde: hoy, hasta: hoy };
        if (cita === 'manana') return { cita, desde: mas(1), hasta: mas(1) };
        if (cita === 'semana_cita') {
            // Lunes a domingo de esta semana
            const dia = (hoyD.getDay() + 6) % 7;
            return { cita, desde: mas(-dia), hasta: mas(6 - dia) };
        }
        if (cita === 'proximos7') return { cita, desde: hoy, hasta: mas(7) };
        if (cita === 'vencidas') return { cita, desde: '', hasta: mas(-1) };
        if (cita === 'rango') { const r = sel?.rfRango || {}; return { cita, desde: r.desde || '', hasta: r.hasta || '' }; }
        return { cita, desde: '', hasta: '' };
    }

    function pendientesFiltradosAdmin() {
        const todas = listaPendientesAdmin();
        const val = id => document.getElementById(id)?.value || '';
        // Folio: solo los que empiezan con lo escrito (sin "#" ni espacios)
        const folio = normalizar(val('pendBuscar')).replace(/[#\s]/g, '');
        const equipo = normalizar(val('pendEquipo'));
        const cliente = normalizar(val('pendCliente'));
        const motivo = val('pendMotivo');
        const prioridad = val('pendPrioridad');
        const orden = val('pendOrden') || 'cita';
        const { cita, desde, hasta } = rangoCitaPendientesAdmin();

        const filtradas = todas.filter(({ orden: o, motivo: m }) => {
            if (folio && !normalizar(o.folio).replace(/[#\s]/g, '').startsWith(folio)) return false;
            if (equipo && !normalizar(`${o.equipo} ${o.tipo_dispositivo || ''}`).includes(equipo)) return false;
            if (cliente && !normalizar(o.cliente_nombre).includes(cliente)) return false;
            if (motivo && m !== motivo) return false;
            if (prioridad && prioridadPendiente(o) !== prioridad) return false;
            const f = o.fecha_cita ? String(o.fecha_cita).slice(0, 10) : '';
            if (cita === 'sin') { if (f) return false; }
            else if (desde || hasta) {
                if (!f) return false;
                if (desde && f < desde) return false;
                if (hasta && f > hasta) return false;
            }
            return true;
        });

        // Las órdenes sin cita van siempre al final
        const sinCita = x => !x.orden.fecha_cita;
        filtradas.sort((a, b) => {
            if (sinCita(a) !== sinCita(b)) return sinCita(a) ? 1 : -1;

            const c = claveCitaOrden(a.orden).localeCompare(claveCitaOrden(b.orden));
            return orden === 'lejana' ? -c : c;
        });
        return { todas, filtradas };
    }

    function renderPendientesAdmin(reiniciarVista = true) {
        const tbody = document.getElementById('tablaPendientesAdmin');
        if (!tbody) return;
        if (reiniciarVista) window.repairflowResetPagina('admin-pendientes');
        actualizarBadgePendientes();

        const { todas, filtradas } = pendientesFiltradosAdmin();
        if (vistaTecnicosActual === 'pendientes') actualizarKpisTecnicosAdmin();
        const resumen = document.getElementById('pendientesResumen');
        if (resumen) resumen.textContent = `${filtradas.length} de ${todas.length} equipo(s) esperando técnico.`;

        if (!filtradas.length) {
            tbody.innerHTML = `<tr><td colspan="5" class="admin-empty">${todas.length ? 'Ningún pendiente coincide con los filtros.' : 'Todo está asignado. No hay equipos esperando técnico.'}</td></tr>`;
            document.getElementById('paginadorPendientesAdmin')?.replaceChildren();
            return;
        }

        const hoy = isoLocalAdmin(new Date());
        const visibles = window.repairflowPaginar('admin-pendientes', filtradas, 5, 'paginadorPendientesAdmin', () => renderPendientesAdmin(false));
        tbody.innerHTML = visibles.map(({ orden: o, motivo }) => {
            const f = o.fecha_cita ? String(o.fecha_cita).slice(0, 10) : '';
            const hora = o.hora_cita ? String(o.hora_cita).slice(0, 5) + (o.hora_fin ? '–' + String(o.hora_fin).slice(0, 5) : '') : '';
            const vencida = f && f < hoy;
            const prio = prioridadPendiente(o);
            const etiquetaPrio = prio === 'urgente' ? '<small class="pend-urgente">Urgente</small>'
                : prio === 'garantia' ? '<small class="pend-garantia">Garantía</small>' : '';
            return `<tr class="order-summary-row">
                <td><span class="folio-chip">#${esc(o.folio)}</span>${etiquetaPrio}</td>
                <td><strong class="table-primary-line">${esc(o.equipo || 'Equipo')}</strong><small class="table-secondary-line">${esc(o.cliente_nombre || o.falla || '')}</small></td>
                <td><span class="pend-motivo pend-motivo-${motivo}">${MOTIVO_PENDIENTE[motivo]}</span>${motivo !== 'sin' && o.tecnico ? `<small class="table-secondary-line">Antes: ${esc(o.tecnico)}</small>` : ''}</td>
                <td>${f ? `<span class="${vencida ? 'pend-vencida' : ''}">${mostrarFecha(f)}</span><small class="table-secondary-line">${vencida ? 'Vencida' : esc(hora || 'Sin hora')}</small>` : '<span class="pend-sin-cita">Sin cita</span>'}</td>
                <td><button type="button" class="btn-mini btn-mini-primary" data-admin-action="asignar-pendiente" data-folio="${esc(o.folio)}"><i class="fa-solid fa-user-plus"></i> Asignar</button></td>
            </tr>`;
        }).join('');
    }

    function specPendientesAdmin() {
        const { todas, filtradas } = pendientesFiltradosAdmin();
        return {
            titulo: 'Reporte de equipos pendientes de asignar',
            descripcion: 'Equipos activos sin técnico (sin asignar, con técnico eliminado o desactivado) según los filtros de la pantalla Técnicos.',
            archivo: 'RepairFlow_Pendientes_Asignar',
            filtros: [
                ['Folio (empieza con)', filtroTxt('pendBuscar', 'Todos')],
                ['Equipo / modelo', filtroTxt('pendEquipo', 'Todos')],
                ['Cliente', filtroTxt('pendCliente', 'Todos')],
                ['Motivo', filtroTxt('pendMotivo')],
                ['Cita', document.getElementById('lblFechaPend')?.textContent || 'Cita: todas'],
                ['Prioridad', filtroTxt('pendPrioridad')],
                ['Orden', filtroTxt('pendOrden')]
            ],
            resumen: [
                { etiqueta: 'Equipos en el reporte', valor: filtradas.length, tipo: 'numero' },
                { etiqueta: 'Pendientes en total', valor: todas.length, tipo: 'numero' },
                { etiqueta: 'Urgentes', valor: filtradas.filter(x => normalizar(x.orden.prioridad).includes('urg')).length, tipo: 'numero' },
                { etiqueta: 'Valor cotizado', valor: filtradas.reduce((s, x) => s + numero(x.orden.costo), 0), tipo: 'moneda' }
            ],
            columnas: [
                { titulo: 'Folio', tipo: 'texto', ancho: 11 },
                { titulo: 'Ingreso', tipo: 'fecha', ancho: 12 },
                { titulo: 'Cita', tipo: 'fecha', ancho: 12 },
                { titulo: 'Equipo', tipo: 'texto', ancho: 26 },
                { titulo: 'Cliente', tipo: 'texto', ancho: 24 },
                { titulo: 'Motivo', tipo: 'texto', ancho: 18 },
                { titulo: 'Técnico anterior', tipo: 'texto', ancho: 20 },
                { titulo: 'Estatus', tipo: 'texto', ancho: 16 },
                { titulo: 'Cotizado', tipo: 'moneda', ancho: 13, total: true }
            ],
            filas: filtradas.map(({ orden: o, motivo }) => [`#${o.folio || ''}`, fechaRegistroOrden(o), o.fecha_cita ? String(o.fecha_cita).slice(0, 10) : '',
                o.equipo || '', o.cliente_nombre || '', MOTIVO_PENDIENTE[motivo], motivo === 'sin' ? '' : (o.tecnico || ''), o.estatus || 'Recibido', numero(o.costo)]),
            agruparPor: 5
        };
    }

    // ---------- Asignar: misma ventana "Asignar cita" de Recepción (rf-asignar-cita.js) ----------
    // opts.cambio: viene de "Cambiar técnico" (Órdenes en taller). Al guardar, la orden deja
    // la agenda del técnico anterior, así que ese espacio queda libre solo.
    async function abrirAsignarTecnicoAdmin(folio, opts = {}) {
        await Promise.all([cargarOrdenes(true), cargarTecnicos()]);
        const orden = obtenerOrdenesBase().find(o => String(o.folio) === String(folio));
        if (!orden) { mostrarToastAdmin('Orden no encontrada', `No se encontró el folio #${folio}.`, 'error'); return; }
        if (!window.rfAsignarCita) { mostrarToastAdmin('No disponible', 'No se cargó la ventana de citas.', 'error'); return; }
        const anterior = String(orden.tecnico || '').trim();
        const cambio = Boolean(opts.cambio && anterior && normalizar(anterior) !== 'sin asignar');
        // Para cambiar de técnico no se ofrece el mismo que ya la tiene
        let tecnicos = tecnicosAsignables();
        if (cambio) { const otros = tecnicos.filter(t => normalizar(t.nombre) !== normalizar(anterior)); if (otros.length) tecnicos = otros; }

        const A = window.RFAgenda;
        const fechaOrig = orden.fecha_cita ? String(orden.fecha_cita).slice(0, 10) : '';
        const ini = orden.hora_cita ? A.aMin(orden.hora_cita) : null;
        const fin = orden.hora_fin ? A.aMin(orden.hora_fin) : null;
        const citaTxt = fechaOrig ? `cita original ${mostrarFecha(fechaOrig)}${ini != null ? ' ' + A.aHora(ini) + (fin ? '–' + A.aHora(fin) : '') : ''}` : 'sin cita';
        const resultado = await window.rfAsignarCita.abrir({
            ordenes: obtenerOrdenesBase(),
            tecnicos,
            fecha: fechaOrig,
            excluirFolio: orden.folio,
            duracion: ini != null && fin != null ? fin - ini : 0,
            titulo: cambio ? `Cambiar técnico · #${orden.folio}` : `Reasignar · #${orden.folio}`,
            subtitulo: `${orden.equipo || 'Equipo'}${orden.cliente_nombre ? ' · ' + orden.cliente_nombre : ''}${cambio ? ' · ahora con ' + anterior : ''} · ${citaTxt}`,
            textoBoton: cambio ? 'Cambiar técnico' : 'Asignar'
        });
        if (resultado) await guardarAsignacionAdmin(orden, resultado, cambio ? anterior : '');
    }

    async function guardarAsignacionAdmin(orden, r, anterior = '') {
        const cambios = { tecnico: r.tecnico, fecha_cita: r.fecha, hora_cita: r.inicio, hora_fin: r.fin };
        const { data, error } = await supabaseClient.from('ordenes').update(cambios).eq('folio', orden.folio).select('folio');
        if (error || !Array.isArray(data) || !data.length) {
            mostrarToastAdmin('No se pudo asignar', error ? error.message : 'La base de datos no permitió guardar el cambio.', 'error');
            return;
        }
        try {
            await supabaseClient.from('historial_orden').insert([{
                folio: orden.folio,
                usuario: localStorage.getItem('userName') || 'Administrador',
                accion: anterior ? 'Técnico cambiado' : 'Técnico asignado',
                detalle: `${anterior ? 'De ' + anterior + ' a ' : ''}${r.tecnico} · cita ${mostrarFecha(r.fecha)} ${r.inicio}–${r.fin}`
            }]);
        } catch (_) { /* el historial es informativo */ }
        Object.assign(orden, cambios);
        if (anterior) mostrarToastAdmin('Técnico cambiado', `#${orden.folio} pasó de ${anterior} a ${r.tecnico} el ${mostrarFecha(r.fecha)} de ${r.inicio} a ${r.fin}. El espacio de ${anterior} quedó libre.`);
        else mostrarToastAdmin('Técnico asignado', `#${orden.folio} quedó con ${r.tecnico} el ${mostrarFecha(r.fecha)} de ${r.inicio} a ${r.fin}.`);
        renderPendientesAdmin(false);
        renderGestionTecnicos(false);
        if (!document.querySelector('[data-panel-tecnicos="carga"]')?.hidden) cargarCargaTrabajoActiva(false);
        if (typeof window.cargarPanelGeneralAdmin === 'function') window.cargarPanelGeneralAdmin();
    }

    // Al eliminar un técnico, sus equipos activos quedan sin técnico (y aparecen en Pendientes)
    async function liberarOrdenesDeTecnico(ordenesActivas, nombreAnterior) {
        const folios = (ordenesActivas || []).filter(o => !normalizar(o.estatus).includes('listo')).map(o => o.folio);
        if (!folios.length) return 0;
        const { data, error } = await supabaseClient.from('ordenes').update({ tecnico: null }).in('folio', folios).select('folio');
        if (error || !Array.isArray(data) || !data.length) return 0;
        const movidos = new Set(data.map(x => String(x.folio)));
        obtenerOrdenesBase().forEach(o => { if (movidos.has(String(o.folio))) o.tecnico = null; });
        try {
            const usuario = localStorage.getItem('userName') || 'Administrador';
            await supabaseClient.from('historial_orden').insert([...movidos].map(folio => ({
                folio, usuario, accion: 'Pendiente de asignar', detalle: `El técnico ${nombreAnterior} fue eliminado`
            })));
        } catch (_) { /* informativo */ }
        actualizarBadgePendientes();
        return movidos.size;
    }

    function inicializarPendientesAdmin() {
        ['pendBuscar', 'pendEquipo', 'pendCliente'].forEach(id => document.getElementById(id)?.addEventListener('input', () => renderPendientesAdmin(true)));
        ['pendMotivo', 'pendPrioridad', 'pendOrden'].forEach(id => document.getElementById(id)?.addEventListener('change', () => renderPendientesAdmin(true)));
        // Equipo y cliente: escribir o elegir de la lista (solo de los pendientes)
        if (window.RFCombo) {
            window.RFCombo.attach(document.getElementById('pendEquipo'), () => listaPendientesAdmin().map(x => String(x.orden.equipo || '').trim()).filter(Boolean));
            window.RFCombo.attach(document.getElementById('pendCliente'), () => listaPendientesAdmin().map(x => String(x.orden.cliente_nombre || '').trim()).filter(Boolean));
        }
        // Cita: mismo panel de fechas que las demás secciones
        const popPend = document.getElementById('popFechaPend');
        if (typeof window.inicializarFiltroFechaAdmin === 'function') window.inicializarFiltroFechaAdmin(popPend, () => renderPendientesAdmin(true));
        document.getElementById('btnLimpiarPendientes')?.addEventListener('click', () => {
            ['pendBuscar', 'pendEquipo', 'pendCliente', 'pendMotivo', 'pendPrioridad'].forEach(id => {
                const el = document.getElementById(id);
                if (el) { el.value = ''; el.rfComboSync?.(); }
            });
            const ord = document.getElementById('pendOrden'); if (ord) ord.value = 'cita';
            window.limpiarFiltroFechaAdmin?.(popPend);
            renderPendientesAdmin(true);
        });
        document.getElementById('btnExportarPendientesAdmin')?.addEventListener('click', () => generarReporteAdmin('excel', specPendientesAdmin(), 'equipo(s)'));
        document.getElementById('btnImprimirPendientesAdmin')?.addEventListener('click', () => generarReporteAdmin('pdf', specPendientesAdmin()));

    }

    // Tarjetas de "Equipo técnico": muestran lo mismo que la tabla visible, con sus filtros
    var vistaTecnicosActual = 'personal';
    function actualizarKpisTecnicosAdmin() {
        const cont = document.getElementById('kpisTecnicosAdmin');
        if (!cont) return;
        const kpi = (icono, titulo, sub, valor, pie, acento) => `<div class="rf-kpi fin-kpi${acento ? ' rf-kpi-accent' : ''}">
                <div class="fin-kpi-top"><span><i class="fa-solid ${icono}"></i> ${esc(titulo)} <small>${esc(sub)}</small></span><strong class="mono-text">${valor}</strong></div>
                ${pie ? `<div class="fin-kpi-pie"><span>${esc(pie)}</span></div>` : ''}
            </div>`;
        const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
        const desglosePuesto = roles => {
            const tec = roles.filter(r => r === 'tecnico').length;
            const ing = roles.filter(r => r === 'ingeniero').length;
            return `${plural(tec, 'técnico', 'técnicos')} · ${plural(ing, 'ingeniero', 'ingenieros')}`;
        };

        if (vistaTecnicosActual === 'carga') {
            const { activas, filtradas } = obtenerCargaTrabajoFiltradaAdmin();
            const sinAsignar = filtradas.filter(o => !o.tecnico || normalizar(o.tecnico) === 'sin asignar').length;
            const listas = filtradas.filter(o => normalizar(o.estatus).includes('listo')).length;
            const personas = new Map();
            filtradas.forEach(o => {
                const rol = rolDeTecnicoOrden(o.tecnico);
                if (rol) personas.set(normalizar(o.tecnico), rol);
            });
            cont.innerHTML = kpi('fa-list-check', 'Órdenes en taller', 'Según los filtros', filtradas.length, `de ${activas.length} activas · ${listas} listas para entrega`, true)
                + kpi('fa-user-gear', 'Personal con carga', 'Con órdenes en la tabla', personas.size, desglosePuesto([...personas.values()]))
                + kpi('fa-user-clock', 'Sin asignar', 'Órdenes sin técnico/ingeniero', sinAsignar, '');
            return;
        }

        if (vistaTecnicosActual === 'pendientes') {
            const { todas, filtradas } = pendientesFiltradosAdmin();
            const hoy = isoLocalAdmin(new Date());
            const urgentes = filtradas.filter(x => prioridadPendiente(x.orden) === 'urgente').length;
            const garantia = filtradas.filter(x => prioridadPendiente(x.orden) === 'garantia').length;
            const vencidas = filtradas.filter(x => x.orden.fecha_cita && String(x.orden.fecha_cita).slice(0, 10) < hoy).length;
            const sinCita = filtradas.filter(x => !x.orden.fecha_cita).length;
            cont.innerHTML = kpi('fa-user-clock', 'Pendientes de asignar', 'Según los filtros', filtradas.length, `de ${todas.length} esperando técnico`, true)
                + kpi('fa-bolt', 'Urgentes', 'Prioridad alta', urgentes, `${garantia} de garantía`)
                + kpi('fa-calendar-xmark', 'Citas vencidas', 'Ya pasó la fecha', vencidas, `${sinCita} sin cita`);
            return;
        }

        // Personal y carga
        const lista = tecnicosFiltradosAdmin();
        const rolSel = document.getElementById('filtroRolTecnicosAdmin')?.value || '';
        const tituloPersonal = rolSel === 'tecnico' ? 'Técnicos' : rolSel === 'ingeniero' ? 'Ingenieros' : 'Técnicos e ingenieros';
        const activos = lista.filter(t => t.activo).length;
        const asignadas = lista.reduce((s, t) => s + (t.ordenesActivas || []).length, 0);
        const finalizadas = lista.reduce((s, t) => s + t.finalizadas, 0);
        const roles = lista.map(t => normalizar(t.rol));
        cont.innerHTML = kpi('fa-users-gear', tituloPersonal, 'Según los filtros', lista.length,
                `${rolSel ? '' : desglosePuesto(roles) + ' · '}${plural(activos, 'activo', 'activos')}`, true)
            + kpi('fa-laptop-medical', 'Órdenes asignadas', 'Activas en manos de este personal', asignadas, '')
            + kpi('fa-check-double', 'Finalizadas', 'Total de este personal', finalizadas, '');
    }

    // Vista de la pestaña Técnicos: una sola tabla a la vez
    function mostrarVistaTecnicosAdmin(vista) {
        vistaTecnicosActual = vista;
        document.querySelectorAll('[data-vista-tecnicos]').forEach(boton => {
            const activo = boton.dataset.vistaTecnicos === vista;
            boton.classList.toggle('active', activo);
            boton.setAttribute('aria-selected', String(activo));
        });
        document.querySelectorAll('[data-panel-tecnicos]').forEach(panel => {
            panel.hidden = panel.dataset.panelTecnicos !== vista;
        });
        if (vista === 'carga') cargarCargaTrabajoActiva(false);
        if (vista === 'pendientes') renderPendientesAdmin(true);
        actualizarKpisTecnicosAdmin();
        setTimeout(() => window.repairflowRevisarAjusteTablas && window.repairflowRevisarAjusteTablas(), 30);
    }

    let cargaModalEstado = { nombre: '', pagina: 0 };
    const CARGA_FILTROS = ['cargaFiltroBuscar', 'cargaFiltroEquipo', 'cargaFiltroEstatus', 'cargaFiltroPrioridad', 'cargaFiltroTipo'];
    let cargaFiltrosListos = false;
    // Combo de equipo y panel de fecha de la ventana de carga (una sola vez)
    function prepararFiltrosCargaModal() {
        if (cargaFiltrosListos) return;
        cargaFiltrosListos = true;
        const ordenesDelTec = () => (construirTecnicosMetricas().find(t => t.nombre === cargaModalEstado.nombre)?.ordenes) || [];
        if (window.RFCombo) window.RFCombo.attach(document.getElementById('cargaFiltroEquipo'), () => ordenesDelTec().map(o => String(o.equipo || '').trim()).filter(Boolean));
        const pop = document.getElementById('popFechaCargaTec');
        if (pop && typeof window.inicializarFiltroFechaAdmin === 'function') window.inicializarFiltroFechaAdmin(pop, () => { cargaModalEstado.pagina = 0; renderizarCargaModalAdmin(); });
    }

    // Abre la ventana de carga de un técnico con los filtros reiniciados
    function verCargaDeTecnicoAdmin(nombreCodificado) {
        let nombre = nombreCodificado || '';
        try { nombre = decodeURIComponent(nombre); } catch (_) {}
        cargaModalEstado = { nombre, pagina: 0 };
        prepararFiltrosCargaModal();
        limpiarFiltrosCargaModal(false);
        renderizarCargaModalAdmin();
        abrirModal('modalCargaTecnicoAdmin');
    }

    function limpiarFiltrosCargaModal(renderizar = true) {
        CARGA_FILTROS.forEach(id => { const el = document.getElementById(id); if (el) { el.value = ''; el.rfComboSync?.(); } });
        const pop = document.getElementById('popFechaCargaTec');
        if (pop) window.limpiarFiltroFechaAdmin?.(pop);
        cargaModalEstado.pagina = 0;
        if (renderizar) renderizarCargaModalAdmin();
    }

    function llenarSelectCarga(id, valores, etiquetaTodos) {
        const el = document.getElementById(id);
        if (!el) return;
        const actual = el.value;
        el.innerHTML = `<option value="">${etiquetaTodos}</option>` + valores.map(v => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
        el.value = valores.includes(actual) ? actual : '';
    }

    function renderizarCargaModalAdmin() {
        const nombre = cargaModalEstado.nombre;
        const tec = construirTecnicosMetricas().find(t => t.nombre === nombre);
        const todas = (tec && tec.ordenes) || [];
        const val = id => document.getElementById(id)?.value || '';
        const base = todas;

        // Misma regla que la etiqueta "Vencida": la cita ya terminó y el equipo sigue en taller (no listo ni entregado)
        const esVencida = o => Boolean(window.repairflowOrdenVencida?.(o));
        // Siempre todos los estatus del sistema (en su orden), más cualquier otro que traigan las órdenes, y "Vencidas"
        const estatusSel = document.getElementById('cargaFiltroEstatus');
        const estatusPrevio = estatusSel?.value || '';
        const catalogo = (window.REPAIRFLOW_ESTADOS || []).slice().sort((a, b) => (a.orden || 0) - (b.orden || 0)).map(e => e.nombre);
        const extras = [...new Set(base.map(o => o.estatus || 'Recibido'))].filter(n => !catalogo.some(c => normalizar(c) === normalizar(n))).sort((a, b) => a.localeCompare(b, 'es'));
        llenarSelectCarga('cargaFiltroEstatus', [...catalogo, ...extras], 'Todos los estatus');
        if (estatusSel) {
            estatusSel.querySelector('option')?.insertAdjacentHTML('afterend', '<option value="__vencidas">Vencidas</option>');
            if (estatusPrevio === '__vencidas') estatusSel.value = '__vencidas';
        }
        llenarSelectCarga('cargaFiltroTipo', [...new Set(base.map(o => o.tipo_dispositivo).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), 'Todo tipo de equipo');

        const hoy = hoyISO();
        const citaDe = o => String(o.fecha_cita || '').slice(0, 10);
        // Un solo buscador: folio (empieza con) o nombre del cliente
        const texto = normalizar(val('cargaFiltroBuscar'));
        const textoFolio = texto.replace(/[#\s]/g, '');
        const equipo = normalizar(val('cargaFiltroEquipo'));
        const estatus = val('cargaFiltroEstatus');
        const prioridad = val('cargaFiltroPrioridad');
        const tipo = val('cargaFiltroTipo');
        const { cita, desde, hasta } = rangoCitaPendientesAdmin('cargaFiltroCita');

        const lista = base.filter(o => {
            if (texto && !(textoFolio && normalizar(o.folio).replace(/[#\s]/g, '').startsWith(textoFolio)) && !normalizar(o.cliente_nombre).includes(texto)) return false;
            if (equipo && !normalizar(`${o.equipo} ${o.tipo_dispositivo || ''}`).includes(equipo)) return false;
            // Cada estatus muestra lo que tiene esa etiqueta; las vencidas solo salen en "Vencidas"
            if (estatus === '__vencidas') { if (!esVencida(o)) return false; }
            else if (estatus && (normalizar(o.estatus || 'Recibido') !== normalizar(estatus) || esVencida(o))) return false;
            if (prioridad && prioridadPendiente(o) !== prioridad) return false;
            if (tipo && o.tipo_dispositivo !== tipo) return false;
            const c = citaDe(o);
            if (cita === 'sin') { if (c) return false; }
            else if (desde || hasta) {
                if (!c) return false;
                if (desde && c < desde) return false;
                if (hasta && c > hasta) return false;
            }
            return true;
        });
        // Primero lo que sigue en taller, por cita más próxima; sin cita y finalizadas al final
        lista.sort((a, b) => Number(ordenActivaEnTaller(b)) - Number(ordenActivaEnTaller(a))
            || (citaDe(a) || '9999').localeCompare(citaDe(b) || '9999')
            || String(a.hora_cita || '').localeCompare(String(b.hora_cita || '')));
        cargaModalEstado.listaFiltrada = lista;

        const porPagina = 6;
        const paginas = Math.max(1, Math.ceil(lista.length / porPagina));
        const actual = Math.min(Math.max(0, cargaModalEstado.pagina), paginas - 1);
        cargaModalEstado.pagina = actual;

        const titulo = document.getElementById('cargaModalTitulo');
        if (titulo) titulo.innerHTML = `<i class="fa-solid fa-list-check"></i> Carga de ${esc(nombre)}`;
        const resumen = document.getElementById('cargaModalResumen');
        if (resumen) { resumen.textContent = ''; resumen.hidden = true; }

        const tbody = document.getElementById('cargaModalTabla');
        if (tbody) {
            const visibles = lista.slice(actual * porPagina, actual * porPagina + porPagina);
            tbody.innerHTML = visibles.length ? visibles.map(o => {
                const c = citaDe(o);
                const vencida = esVencida(o);
                const urgente = normalizar(o.prioridad) === 'urgente';
                return `<tr>
                    <td><span class="folio-chip">#${esc(o.folio)}</span>${urgente ? '<small class="carga-urgente">Urgente</small>' : ''}</td>
                    <td><strong>${esc(o.equipo || 'Equipo')}</strong><small class="table-secondary-line">${esc(o.cliente_nombre || 'Cliente')} · ${esc(o.falla || o.diagnostico || 'Sin detalle')}</small></td>
                    <td>${badgeEstatus(o.estatus, o)}</td>
                    <td class="mono-text${vencida ? ' carga-vencida' : ''}">${c ? mostrarFecha(c) : 'Sin cita'}${o.hora_cita ? ` · ${esc(String(o.hora_cita).slice(0, 5))}` : ''}</td>
                </tr>`;
            }).join('') : '<tr><td colspan="4" class="admin-empty">No hay órdenes con estos filtros.</td></tr>';
        }
        const pager = document.getElementById('cargaModalPaginador');
        if (pager) pager.innerHTML = paginas > 1 ? `
            <button type="button" class="btn-secondary" data-pag-carga="${actual - 1}" ${actual === 0 ? 'disabled' : ''}>Anterior</button>
            <span>Página ${actual + 1} de ${paginas}</span>
            <button type="button" class="btn-secondary" data-pag-carga="${actual + 1}" ${actual >= paginas - 1 ? 'disabled' : ''}>Siguiente</button>` : '';
    }

    document.addEventListener('click', (e) => {
        const pag = e.target.closest('[data-pag-carga]');
        if (pag && !pag.disabled) { cargaModalEstado.pagina = Number(pag.dataset.pagCarga); renderizarCargaModalAdmin(); return; }
        const chipBtn = e.target.closest('[data-carga-chip]');
        if (chipBtn) {
            const valor = chipBtn.dataset.cargaChip;
            cargaModalEstado.chip = cargaModalEstado.chip === valor ? '' : valor;
            cargaModalEstado.pagina = 0;
            renderizarCargaModalAdmin();
            return;
        }
        if (e.target.closest('#cargaFiltroLimpiar')) { limpiarFiltrosCargaModal(); return; }
        if (e.target.closest('[data-cerrar-carga]') || e.target.id === 'modalCargaTecnicoAdmin') cerrarModal('modalCargaTecnicoAdmin');
    });
    document.addEventListener('change', (e) => {
        if (CARGA_FILTROS.includes(e.target.id)) { cargaModalEstado.pagina = 0; renderizarCargaModalAdmin(); }
    });
    document.addEventListener('input', (e) => {
        if (e.target.id === 'cargaFiltroBuscar' || e.target.id === 'cargaFiltroEquipo') { cargaModalEstado.pagina = 0; renderizarCargaModalAdmin(); }
    });
    // Reporte (Excel / PDF) de la carga del técnico con los filtros y el contador elegidos en la ventana
    function specCargaModalAdmin() {
        const lista = cargaModalEstado.listaFiltrada || [];
        const filtro = (id, vacio) => window.RFReporte.textoFiltro(id, vacio);
        const hoy = hoyISO();
        const citaDe = o => String(o.fecha_cita || '').slice(0, 10);
        return {
            titulo: `Carga de trabajo · ${cargaModalEstado.nombre}`,
            descripcion: `Órdenes asignadas a ${cargaModalEstado.nombre} según los filtros de la ventana "Ver carga".`,
            archivo: `RepairFlow_Carga_${cargaModalEstado.nombre}`,
            filtros: [
                ['Técnico', cargaModalEstado.nombre],
                ['Folio / cliente', filtro('cargaFiltroBuscar', 'Sin búsqueda')],
                ['Equipo', filtro('cargaFiltroEquipo', 'Todos')],
                ['Tipo de equipo', filtro('cargaFiltroTipo')],
                ['Estatus', filtro('cargaFiltroEstatus')],
                ['Prioridad', filtro('cargaFiltroPrioridad')],
                ['Cita', filtro('cargaFiltroCita')]
            ],
            resumen: [
                { etiqueta: 'Órdenes', valor: lista.length, tipo: 'numero' },
                { etiqueta: 'Urgentes', valor: lista.filter(o => normalizar(o.prioridad) === 'urgente').length, tipo: 'numero' },
                { etiqueta: 'Con cita hoy', valor: lista.filter(o => citaDe(o) === hoy).length, tipo: 'numero' },
                { etiqueta: 'Vencidas', valor: lista.filter(o => window.repairflowOrdenVencida?.(o)).length, tipo: 'numero' }
            ],
            columnas: [
                { titulo: 'Folio', tipo: 'texto', ancho: 11 },
                { titulo: 'Ingreso', tipo: 'fecha', ancho: 12 },
                { titulo: 'Cliente', tipo: 'texto', ancho: 24 },
                { titulo: 'Equipo', tipo: 'texto', ancho: 24 },
                { titulo: 'Falla / diagnóstico', tipo: 'texto', ancho: 30, pdf: false },
                { titulo: 'Prioridad', tipo: 'texto', ancho: 12 },
                { titulo: 'Estatus', tipo: 'texto', ancho: 16 },
                { titulo: 'Cita', tipo: 'fecha', ancho: 12 },
                { titulo: 'Hora', tipo: 'texto', ancho: 8 }
            ],
            filas: lista.map(o => [`#${o.folio || ''}`, fechaRegistroOrden(o), o.cliente_nombre || 'Cliente',
                [o.tipo_dispositivo, o.equipo].filter(Boolean).join(' · '), o.falla || o.diagnostico || '',
                o.prioridad || 'Normal', o.estatus || 'Recibido', citaDe(o), String(o.hora_cita || '').slice(0, 5)]),
            agruparPor: 6
        };
    }
    document.addEventListener('click', (e) => {
        if (e.target.closest('#btnExcelCargaModal')) generarReporteAdmin('excel', specCargaModalAdmin(), 'orden(es)');
        else if (e.target.closest('#btnPdfCargaModal')) generarReporteAdmin('pdf', specCargaModalAdmin());
    });
    async function abrirReporteTecnicoAdmin(nombreCodificado) {
        let nombre = nombreCodificado || '';
        try { nombre = decodeURIComponent(nombre); } catch (_) {}
        await cargarOrdenes(true);
        await cargarTecnicos();
        if (typeof window.abrirModalReporteEjecutivo === 'function') {
            await window.abrirModalReporteEjecutivo(nombre);
        }
    }

    function buscarTecnico(id, nombreCodificado) {
        let nombre = '';
        try {
            nombre = decodeURIComponent(nombreCodificado || '');
        } catch (_) {
            nombre = nombreCodificado || '';
        }

        if (id) {
            const porId = tecnicosExtra.find((tec) => String(tec.id) === String(id));
            if (porId) return porId;
        }

        const clave = normalizar(nombre);
        return tecnicosExtra.find((tec) => normalizar(tec.nombre) === clave) || {
            id: id || null,
            nombre,
            rol: 'Técnico',
            correo: '',
            activo: true
        };
    }

    async function cambiarActivoTecnico(tec, activo) {
        if (!tec) return;
        let guardadoEnBD = false;

        if (typeof supabaseClient !== 'undefined' && tec.id != null) {
            try {
                const { error } = await supabaseClient
                    .from('usuarios')
                    .update({ activo })
                    .eq('id', tec.id);
                guardadoEnBD = !error;
            } catch (_) {
                guardadoEnBD = false;
            }
        }

        const set = leerSet(CLAVE_TEC_INACTIVOS);
        const clave = claveRegistro(tec);
        if (activo) {
            set.delete(clave);
            tec.activo = true;
        } else {
            set.add(clave);
            tec.activo = false;
        }
        guardarSet(CLAVE_TEC_INACTIVOS, set);

        mostrarToastAdmin(
            activo ? 'Técnico reactivado' : 'Técnico desactivado',
            `${tec.nombre} ${activo ? 'vuelve a estar disponible.' : 'queda inactivo; su historial se conserva y sus equipos activos aparecen en «Pendientes de asignar».'}${guardadoEnBD ? '' : ' (respaldo local)'}`
        );
        renderGestionTecnicos();
    }

    async function eliminarTecnico(tec) {
        if (!tec) return;

        const metrica = construirTecnicosMetricas().find((item) => {
            if (tec.id != null && item.id != null) return String(item.id) === String(tec.id);
            return normalizar(item.nombre) === normalizar(tec.nombre);
        });

        if (tec.id == null) {
            mostrarToastAdmin('No se puede eliminar', 'Este técnico no tiene ficha en la tabla de usuarios; solo aparece por nombre en órdenes antiguas.', 'error');
            return;
        }

        const datos = [];
        if (metrica && metrica.total > 0) {
            datos.push(`${metrica.total} orden(es) registradas a su nombre`);
            if (metrica.ordenesActivas.length) datos.push(`${metrica.ordenesActivas.length} equipo(s) todavía en su mesa de trabajo`);
            if (metrica.cobrado > 0) datos.push(`${dinero(metrica.cobrado)} cobrados en sus órdenes`);
        }
        const respuesta = await window.rfConfirmarEliminar({
            tipo: 'técnico',
            nombre: tec.nombre,
            datos,
            consecuencia: 'ya no podrá iniciar sesión ni recibir citas. Sus órdenes terminadas conservan su nombre en el historial, y sus equipos activos pasarán a «Pendientes de asignar» para que los des a otro técnico.',
            alternativa: tecnicoActivo(tec) ? 'Mejor desactivarlo' : ''
        });
        if (respuesta === 'alternativa') { await cambiarActivoTecnico(tec, false); return; }
        if (respuesta !== 'eliminar') return;

        let eliminado = false;
        if (typeof supabaseClient !== 'undefined') {
            try {
                const { data, error } = await supabaseClient.from('usuarios').delete().eq('id', tec.id).select('id');
                eliminado = !error && Array.isArray(data) && data.length > 0;
            } catch (_) {
                eliminado = false;
            }
        }

        if (!eliminado) {
            await cambiarActivoTecnico(tec, false);
            mostrarToastAdmin('No se pudo eliminar', 'La base de datos no permitió borrarlo; la cuenta se desactivó.', 'aviso');
            return;
        }

        tecnicosExtra = tecnicosExtra.filter((item) => String(item.id) !== String(tec.id));
        try {
            if (typeof cacheTecnicos !== 'undefined' && Array.isArray(cacheTecnicos)) {
                const idx = cacheTecnicos.findIndex((item) => String(item.id) === String(tec.id));
                if (idx >= 0) cacheTecnicos.splice(idx, 1);
            }
        } catch (_) {
            // Caché global no disponible.
        }
        const movidas = await liberarOrdenesDeTecnico(metrica ? metrica.ordenesActivas : [], tec.nombre);
        mostrarToastAdmin('Técnico eliminado', `${tec.nombre} se eliminó.${movidas ? ` ${movidas} equipo(s) pasaron a «Pendientes de asignar».` : ''}`);
        renderGestionTecnicos();
    }

    function buscarProductoPorId(id) {
        return obtenerRefaccionesBase().find((item) => String(item.id) === String(id)) || null;
    }

    // =========================================================
    // EVENTOS E INICIALIZACIÓN
    // =========================================================
    let dashboardExtraIniciado = false;

    function inicializarDashboardExtra() {
        if (dashboardExtraIniciado) return;
        dashboardExtraIniciado = true;

        window.renderizarTablaInventario = renderizarInventarioAdmin;

        // Leyenda de cada pestaña: repite los filtros activos de su barra superior
        const actualizarLeyendasFiltros = () => {
            document.querySelectorAll('.tab-content').forEach(tab => {
                const leyendas = tab.querySelectorAll('[data-rf-leyenda]');
                const barras = [...tab.querySelectorAll('.rf-toolbar, .rf-section-filters')].filter(b => !b.closest('[hidden]'));
                if (!leyendas.length || !barras.length) return;
                const partes = [];
                barras.flatMap(b => [...b.querySelectorAll('select, input[type="text"], input[type="search"], input[type="date"], .rf-pop-fecha')]).forEach(el => {
                    // Panel de fecha: se toma su etiqueta (p. ej. "Alta: esta semana" o el rango aplicado)
                    if (el.classList.contains('rf-pop-fecha')) {
                        const txt = el.querySelector('.rf-pop-label')?.textContent.trim();
                        if (txt) partes.push(txt);
                        return;
                    }
                    if (el.closest('[hidden]') || el.closest('.rf-pop')) return;
                    if (el.tagName === 'SELECT') {
                        const txt = (el.selectedOptions[0]?.textContent || '').trim();
                        if (txt && !/^ordenar/i.test(txt)) partes.push(txt);
                    } else if (el.value.trim()) {
                        partes.push(el.type === 'date' ? mostrarFecha(el.value) : `"${el.value.trim()}"`);
                    }
                });
                leyendas.forEach(l => { l.textContent = partes.join(' · ') || 'sin filtros'; });
            });
        };
        document.addEventListener('change', () => setTimeout(actualizarLeyendasFiltros, 0));
        document.addEventListener('input', () => setTimeout(actualizarLeyendasFiltros, 0));
        document.addEventListener('click', e => { if (e.target.closest('[id^="btnLimpiar"], .nav-item, [data-vista-tecnicos], .rf-pop-panel')) setTimeout(actualizarLeyendasFiltros, 50); });
        setTimeout(actualizarLeyendasFiltros, 300);

        document.addEventListener('click', evento => {
            const boton = evento.target.closest('[data-report-toggle]');
            if (!boton) return;
            const panel = document.getElementById(boton.dataset.reportToggle);
            if (!panel) return;
            panel.hidden = !panel.hidden;
            boton.setAttribute('aria-expanded', String(!panel.hidden));
            boton.innerHTML = panel.hidden
                ? '<i class="fa-solid fa-file-arrow-down"></i> Generar reporte'
                : '<i class="fa-solid fa-chevron-up"></i> Ocultar opciones';
        });

        // Cierre de modales y clic en el fondo
        const cierres = [
            ['btnCerrarStockBajoAdmin', 'modalStockBajoAdmin'],
            ['btnCerrarHistorialClienteAdmin', 'modalHistorialClienteAdmin'],
            ['btnCerrarProvProductosAdmin', 'modalProductosProveedorAdmin'],
            ['btnCerrarAgregarProveedorAdmin', 'modalAgregarProveedorAdmin'],
            ['btnCancelarAgregarProveedorAdmin', 'modalAgregarProveedorAdmin']
        ];
        cierres.forEach(([botonId, modalId]) => {
            document.getElementById(botonId)?.addEventListener('click', () => cerrarModal(modalId));
            const modal = document.getElementById(modalId);
            if (modal) {
                modal.addEventListener('click', (evento) => {
                    if (evento.target === modal) cerrarModal(modalId);
                });
            }
        });

        // Navegación: carga diferida por pestaña
        document.querySelectorAll('.nav-item[data-tab]').forEach((tab) => {
            tab.addEventListener('click', async () => {
                const destino = tab.getAttribute('data-tab');
                try {
                    if (destino === 'tab-clientes') {
                        await cargarOrdenes();
                        renderizarClientesAdmin();
                    } else if (destino === 'tab-proveedores') {
                        await cargarRefacciones();
                        renderizarProveedoresAdmin();
                    } else if (destino === 'tab-reportes') {
                        await cargarOrdenes();
                        await cargarTecnicos();
                        poblarFiltroTecnicosReporte();
                        aplicarEstadoPeriodoReporte();
                        renderizarReportesAdmin();
                    } else if (destino === 'tab-tecnicos') {
                        await cargarTecnicos();
                        await cargarOrdenes();
                        renderGestionTecnicos();
                    } else if (destino === 'tab-inventario') {
                        await cargarRefacciones();
                        repintarInventario();
                    }
                } catch (error) {
                    console.error('Error al preparar la pestaña administrativa:', error);
                }
            });
        });

        // En vivo: cuando recepción o un técnico cambian algo, se relee y se repinta la pestaña abierta
        window.RFAgenda?.sincronizar('admin', async () => {
            if (document.querySelector('.modal-backdrop-custom[style*="flex"], .modal.show')) return; // no interrumpir una ventana abierta
            await Promise.all([cargarOrdenes(true), cargarRefacciones(true)]);
            actualizarBadgePendientes(); // "Pendientes de asignar" (misma lista que "Por asignar" de recepción)
            document.querySelector('.nav-item.active[data-tab]')?.click();
        });

        // Inventario: orden y stock bajo
        document.getElementById('ordenInventarioAdmin')?.addEventListener('change', repintarInventario);
        // Todos los filtros de Stock pasan por la misma función que usa el reporte
        document.getElementById('invEstado')?.addEventListener('change', repintarInventario);
        // SKU (empieza con), equipo, categoría y proveedor: misma lógica que Resumen y Finanzas
        if (window.RFCombo) {
            window.RFCombo.attach(document.getElementById('invEquipo'), opcionesEquipoStockAdmin);
            window.RFCombo.attach(document.getElementById('invCategoria'), opcionesCategoriaStockAdmin);
            window.RFCombo.attach(document.getElementById('invProveedor'), opcionesProveedorStockAdmin);
        }
        ['buscar-refaccion', 'invEquipo', 'invCategoria', 'invProveedor'].forEach(id => document.getElementById(id)?.addEventListener('input', repintarInventario));
        const popFechaInv = document.getElementById('popFechaInv');
        if (typeof window.inicializarFiltroFechaAdmin === 'function') window.inicializarFiltroFechaAdmin(popFechaInv, repintarInventario);
        document.getElementById('btnLimpiarFiltrosInventario')?.addEventListener('click', () => {
            ['buscar-refaccion', 'invEquipo', 'invCategoria', 'invProveedor', 'invEstado'].forEach(id => {
                const el = document.getElementById(id);
                if (el) { el.value = ''; el.rfComboSync?.(); }
            });
            const orden = document.getElementById('ordenInventarioAdmin');
            if (orden) orden.value = 'categoria_asc';
            window.limpiarFiltroFechaAdmin?.(popFechaInv);
            repintarInventario();
        });
        document.getElementById('btnExportarInventarioAdmin')?.addEventListener('click', exportarInventarioAdmin);
        document.getElementById('btnImprimirInventarioAdmin')?.addEventListener('click', imprimirInventarioAdmin);
        document.getElementById('btnVerStockBajoAdmin')?.addEventListener('click', abrirStockBajoAdmin);
        document.getElementById('btnImprimirStockBajoAdmin')?.addEventListener('click', imprimirStockBajoAdmin);
        document.getElementById('btnExcelStockBajoAdmin')?.addEventListener('click', exportarStockBajoAdmin);


        // Clientes
        document.getElementById('buscadorClientesAdmin')?.addEventListener('input', renderizarClientesAdmin);
        document.getElementById('ordenClientesAdmin')?.addEventListener('change', renderizarClientesAdmin);
        // Buscador: escribir nombre, teléfono o correo, o elegir de la lista (que muestra esos datos)
        if (window.RFCombo) window.RFCombo.attach(document.getElementById('buscadorClientesAdmin'), opcionesBuscadorClientesAdmin, { detalleAbajo: true });
        // Visitas: misma lógica de fechas que las demás pestañas
        const popFechaCli = document.getElementById('popFechaCli');
        if (typeof window.inicializarFiltroFechaAdmin === 'function') window.inicializarFiltroFechaAdmin(popFechaCli, () => renderizarClientesAdmin());
        ['cliTipo', 'cliEquipo'].forEach(id => document.getElementById(id)?.addEventListener('change', () => renderizarClientesAdmin()));
        // Proveedores: proveedor y categoría con lista y búsqueda, estado como Stock y fecha de alta como las demás pestañas
        document.getElementById('provEstado')?.addEventListener('change', () => renderizarProveedoresAdmin());
        if (window.RFCombo) {
            window.RFCombo.attach(document.getElementById('buscadorProveedoresAdmin'), opcionesProveedoresTablaAdmin);
            window.RFCombo.attach(document.getElementById('provCategoria'), opcionesCategoriaStockAdmin);
        }
        document.getElementById('provCategoria')?.addEventListener('input', () => renderizarProveedoresAdmin());
        const popFechaProv = document.getElementById('popFechaProv');
        if (typeof window.inicializarFiltroFechaAdmin === 'function') window.inicializarFiltroFechaAdmin(popFechaProv, () => renderizarProveedoresAdmin());
        document.getElementById('btnLimpiarFiltrosClientes')?.addEventListener('click', () => {
            ['buscadorClientesAdmin', 'cliTipo', 'cliEquipo', 'ordenClientesAdmin'].forEach(id => {
                const el = document.getElementById(id);
                if (!el) return;
                el.value = el.tagName === 'SELECT' ? (el.options[0]?.value || '') : '';
                el.rfComboSync?.();
            });
            // Visitas vuelve a su periodo por defecto (Esta semana)
            window.limpiarFiltroFechaAdmin?.(popFechaCli);
            renderizarClientesAdmin();
        });
        document.getElementById('btnLimpiarFiltrosProveedores')?.addEventListener('click', () => {
            ['buscadorProveedoresAdmin', 'provCategoria', 'provEstado', 'ordenProveedoresAdmin'].forEach(id => {
                const el = document.getElementById(id);
                if (!el) return;
                el.value = el.tagName === 'SELECT' ? (el.options[0]?.value || '') : '';
                el.rfComboSync?.();
            });
            window.limpiarFiltroFechaAdmin?.(popFechaProv);
            renderizarProveedoresAdmin();
        });
        document.getElementById('btnImprimirClientesAdmin')?.addEventListener('click', imprimirClientesAdmin);
        document.getElementById('btnExportarClientesAdmin')?.addEventListener('click', exportarClientesExcelAdmin);
        document.getElementById('btnImprimirHistorialClienteAdmin')?.addEventListener('click', imprimirHistorialClienteAdmin);

        // Proveedores
        document.getElementById('buscadorProveedoresAdmin')?.addEventListener('input', () => {
            window.repairflowResetPagina('admin-suppliers');
            renderizarProveedoresAdmin();
        });
        document.getElementById('ordenProveedoresAdmin')?.addEventListener('change', renderizarProveedoresAdmin);
        document.getElementById('btnImprimirProveedoresAdmin')?.addEventListener('click', imprimirProveedoresAdmin);
        document.getElementById('btnExportarProveedoresAdmin')?.addEventListener('click', exportarProveedoresExcelAdmin);
        document.getElementById('btnImprimirProvProductos')?.addEventListener('click', imprimirProductosProveedorAdmin);
        document.getElementById('btnAgregarProveedorAdmin')?.addEventListener('click', abrirModalAgregarProveedorAdmin);
        document.getElementById('formAgregarProveedorAdmin')?.addEventListener('submit', evento => {
            evento.preventDefault();
            guardarProveedorAdmin(document.getElementById('nuevoProveedorAdmin')?.value || '');
        });

        // Reportes
        const repPeriodo = document.getElementById('repPeriodo');
        if (repPeriodo) {
            repPeriodo.addEventListener('change', () => {
                aplicarEstadoPeriodoReporte();
                if (repPeriodo.value === 'periodo') {
                    document.querySelector('#tab-reportes .filter-advanced')?.setAttribute('open', '');
                }
                renderizarReportesAdmin();
            });
        }
        ['repDesde', 'repHasta', 'repTecnico', 'repEstatus', 'repPrioridad', 'repOrden'].forEach((id) => {
            document.getElementById(id)?.addEventListener('change', renderizarReportesAdmin);
        });
        document.getElementById('repBusqueda')?.addEventListener('input', renderizarReportesAdmin);

        const btnActualizarReportes = document.getElementById('btnActualizarReportes');
        if (btnActualizarReportes) {
            btnActualizarReportes.addEventListener('click', async () => {
                btnActualizarReportes.disabled = true;
                try {
                    await actualizarReportesAdmin();
                } finally {
                    btnActualizarReportes.disabled = false;
                }
            });
        }

        const btnExportarReporte = document.getElementById('btnExportarReporteAdmin');
        if (btnExportarReporte) {
            btnExportarReporte.addEventListener('click', async () => {
                btnExportarReporte.disabled = true;
                try {
                    await exportarReporteExcelAdmin();
                } catch (error) {
                    console.error('Error al exportar el reporte:', error);
                    mostrarToastAdmin('Error al exportar', 'No se pudo generar el archivo de Excel.', 'error');
                } finally {
                    btnExportarReporte.disabled = false;
                }
            });
        }

        document.getElementById('btnImprimirReporteAdmin')?.addEventListener('click', imprimirReporteAdmin);

        // Personal
        document.getElementById('ordenPersonalAdmin')?.addEventListener('change', renderGestionTecnicos);
        document.getElementById('buscadorTecnicosAdmin')?.addEventListener('input', () => {
            window.repairflowResetPagina('admin-technicians');
            renderGestionTecnicos();
        });
        ['filtroEstadoTecnicosAdmin', 'filtroRolTecnicosAdmin'].forEach(id => document.getElementById(id)?.addEventListener('change', () => renderGestionTecnicos()));
        // Buscador: escribir nombre o correo, o elegir de la lista (nombre arriba, correo y puesto abajo)
        if (window.RFCombo) window.RFCombo.attach(document.getElementById('buscadorTecnicosAdmin'), () => {
            const estado = document.getElementById('filtroEstadoTecnicosAdmin')?.value || '';
            const rol = document.getElementById('filtroRolTecnicosAdmin')?.value || '';
            return construirTecnicosMetricas(estado === 'eliminado')
                .filter(t => (!rol || normalizar(t.rol) === rol)
                    && (estado === 'eliminado' ? t.eliminado : !estado || (estado === 'activo' ? t.activo : !t.activo)))
                .map(t => ({ valor: t.nombre, detalle: [t.correo || 'Sin correo', t.rol].join(' · ') }));
        }, { detalleAbajo: true });
        document.getElementById('btnLimpiarFiltrosPersonal')?.addEventListener('click', () => {
            ['buscadorTecnicosAdmin', 'filtroRolTecnicosAdmin', 'filtroEstadoTecnicosAdmin', 'ordenPersonalAdmin'].forEach(id => {
                const el = document.getElementById(id);
                if (!el) return;
                el.value = el.tagName === 'SELECT' ? (el.options[0]?.value || '') : '';
                el.rfComboSync?.();
            });
            renderGestionTecnicos();
        });
        document.getElementById('btnExportarPersonalAdmin')?.addEventListener('click', exportarPersonalFiltradoAdmin);
        document.getElementById('btnImprimirPersonalAdmin')?.addEventListener('click', imprimirPersonalFiltradoAdmin);

        // Carga de trabajo: búsqueda y filtros aplicados al listado.
        ['filtroCargaBusqueda', 'filtroCargaEquipo', 'filtroCargaTecnico'].forEach(id =>
            document.getElementById(id)?.addEventListener('input', () => cargarCargaTrabajoActiva(true)));
        // Equipo y técnico: escribir o elegir de la lista (solo órdenes que están en el taller)
        if (window.RFCombo) {
            window.RFCombo.attach(document.getElementById('filtroCargaEquipo'), () =>
                obtenerOrdenesBase().filter(ordenActivaEnTaller).map(o => String(o.equipo || '').trim()).filter(Boolean));
            window.RFCombo.attach(document.getElementById('filtroCargaTecnico'), () => {
                const rol = document.getElementById('filtroCargaRol')?.value || '';
                const nombres = obtenerOrdenesBase().filter(ordenActivaEnTaller).map(o => String(o.tecnico || '').trim() || 'Sin asignar');
                const conCuenta = construirTecnicosMetricas().filter(t => t.activo).map(t => t.nombre);
                // Con puesto elegido, la lista solo ofrece técnicos o solo ingenieros.
                // Cada opción dice abajo si es técnico o ingeniero.
                const puesto = n => {
                    if (normalizar(n) === 'sin asignar') return 'Órdenes sin técnico';
                    const r = rolDeTecnicoOrden(n);
                    return r === 'ingeniero' ? 'Ingeniero' : r === 'tecnico' ? 'Técnico' : 'Cuenta eliminada';
                };
                // Los eliminados (sin cuenta) no se ofrecen en la lista
                return [...new Set([...conCuenta, ...nombres])]
                    .filter(n => normalizar(n) === 'sin asignar' || rolDeTecnicoOrden(n))
                    .filter(n => !rol || rolDeTecnicoOrden(n) === rol)
                    .sort((a, b) => a.localeCompare(b, 'es'))
                    .map(n => ({ valor: n, detalle: puesto(n) }));
            }, { detalleAbajo: true });
        }
        ['filtroCargaEstatus', 'filtroCargaRol'].forEach(id => document.getElementById(id)?.addEventListener('change', () => cargarCargaTrabajoActiva(true)));
        document.querySelectorAll('[data-vista-tecnicos]').forEach(boton => {
            boton.addEventListener('click', () => mostrarVistaTecnicosAdmin(boton.dataset.vistaTecnicos));
        });
        inicializarPendientesAdmin();
        document.getElementById('btnExportarCargaAdmin')?.addEventListener('click', exportarCargaFiltradaAdmin);
        document.getElementById('btnImprimirCargaAdmin')?.addEventListener('click', imprimirCargaFiltradaAdmin);
        document.getElementById('btnLimpiarFiltrosCarga')?.addEventListener('click', () => {
            ['filtroCargaBusqueda', 'filtroCargaEquipo', 'filtroCargaTecnico', 'filtroCargaRol', 'filtroCargaEstatus'].forEach(id => {
                const control = document.getElementById(id);
                if (control) { control.value = ''; control.rfComboSync?.(); }
            });
            cargarCargaTrabajoActiva();
        });

        // Acciones delegadas de las nuevas tablas
        document.addEventListener('click', async (evento) => {
            const boton = evento.target.closest('[data-admin-action]');
            if (!boton) return;

            evento.preventDefault();
            const accion = boton.getAttribute('data-admin-action');
            const id = boton.getAttribute('data-id');
            const key = boton.getAttribute('data-key');
            const nombre = boton.getAttribute('data-nombre');
            const folio = boton.getAttribute('data-folio');

            try {
                if (accion === 'ver-historial-cliente') {
                    abrirHistorialClienteAdmin(key);
                } else if (accion === 'ver-productos-proveedor') {
                    abrirProductosProveedorAdmin(key);
                } else if (accion === 'eliminar-proveedor') {
                    await eliminarProveedorAdmin(key);
                } else if (accion === 'reporte-tecnico') {
                    await abrirReporteTecnicoAdmin(nombre);
                } else if (accion === 'cancelar-orden-extra') {
                    if (typeof window.cancelarOrdenAdmin === 'function') await window.cancelarOrdenAdmin(folio);
                } else if (accion === 'eliminar-orden-extra') {
                    if (typeof window.eliminarOrdenAdmin === 'function') await window.eliminarOrdenAdmin(folio);
                } else if (accion === 'desactivar-producto') {
                    const item = buscarProductoPorId(id);
                    if (item) await cambiarActivoProducto(item, false);
                } else if (accion === 'reactivar-producto') {
                    const item = buscarProductoPorId(id);
                    if (item) await cambiarActivoProducto(item, true);
                } else if (accion === 'eliminar-producto') {
                    const item = buscarProductoPorId(id);
                    if (item) await eliminarProducto(item);
                } else if (accion === 'ver-carga-tecnico') {
                    verCargaDeTecnicoAdmin(boton.dataset.nombre);
                } else if (accion === 'desactivar-tecnico') {
                    const tec = buscarTecnico(id, nombre);
                    await cambiarActivoTecnico(tec, false);
                } else if (accion === 'reactivar-tecnico') {
                    const tec = buscarTecnico(id, nombre);
                    await cambiarActivoTecnico(tec, true);
                } else if (accion === 'asignar-pendiente') {
                    await abrirAsignarTecnicoAdmin(folio);
                } else if (accion === 'cambiar-tecnico') {
                    await abrirAsignarTecnicoAdmin(folio, { cambio: true });
                } else if (accion === 'eliminar-tecnico') {
                    const tec = buscarTecnico(id, nombre);
                    await eliminarTecnico(tec);
                }
            } catch (error) {
                console.error('Error en la acción administrativa:', error);
                mostrarToastAdmin('No se pudo completar', 'Ocurrió un error al ejecutar la acción.', 'error');
            }
        });

        aplicarEstadoPeriodoReporte();

        // Precarga silenciosa para que las pestañas abran con datos.
        setTimeout(() => {
            Promise.all([cargarOrdenes(), cargarTecnicos()]).then(() => actualizarBadgePendientes()).catch(() => {});
            cargarRefacciones();
        }, 1200);
    }

    // La función global del dashboard se reemplaza por la versión con orden y bajas.
    window.renderizarTablaInventario = renderizarInventarioAdmin;
    window.cargarOrdenesAsignadas = cargarCargaTrabajoActiva;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', inicializarDashboardExtra);
    } else {
        setTimeout(inicializarDashboardExtra, 0);
    }
})();
