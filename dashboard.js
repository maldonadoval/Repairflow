let cacheRefacciones = [];
let cacheTecnicos = [];
let cacheOrdenes = [];
let cacheActividades = [];
let folioEnGestion = null;
let folioCambioTecnico = null;
let chartIngresosInstancia = null;
let chartIngenierosInstancia = null;

const ETIQUETAS_CATEGORIA_INV = {
    Displays: 'Pantallas / Displays',
    Baterias: 'Baterías',
    CentrosCarga: 'Centros de Carga',
    Cristales: 'Cristales / Tapas',
    Componentes: 'Microcomponentes / ICs',
    Almacenamiento: 'Almacenamiento',
    Teclados: 'Teclados',
    Audio: 'Audio',
    Camaras: 'Cámaras',
    Refrigeracion: 'Refrigeración',
    FuentesPoder: 'Fuentes de poder',
    TarjetasExpansion: 'Tarjetas de expansión'
};

function obtenerNombreCategoriaLegible(valorCat) {
    if (!valorCat) return 'General';
    return ETIQUETAS_CATEGORIA_INV[valorCat] || valorCat;
}

document.addEventListener('DOMContentLoaded', async () => {

    if (typeof window.cargarCatalogoEstadosOrden === 'function') {
        await window.cargarCatalogoEstadosOrden();
        poblarFiltrosEstadosAdmin();
    }

    // --- 0. MOSTRAR NOMBRE DEL USUARIO Y CERRAR SESIÓN ---
    const storedName = localStorage.getItem('userName');
    const userBadge = document.getElementById('userNameDisplay');
    if (userBadge && storedName) {
        userBadge.textContent = storedName;
    }
    const adminWelcome = document.getElementById('adminNombreBienvenida');
    if (adminWelcome && storedName) {
        adminWelcome.textContent = storedName;
    }

    const btnLogout = document.getElementById('btnLogout');
    if (btnLogout) {
        btnLogout.addEventListener('click', () => {
            localStorage.removeItem('userName');
            localStorage.removeItem('userRole');
        });
    }

    // --- 1. NAVEGACIÓN POR PESTAÑAS ---
    const navTabs = document.querySelectorAll('.sidebar-nav .nav-item, .nav-tab');
    const tabContents = document.querySelectorAll('.tab-content');

    function activateTab(targetTabId) {
        if (!targetTabId) return;

        navTabs.forEach(t => t.classList.remove('active'));
        tabContents.forEach(c => c.classList.remove('active'));

        const activeNav = document.querySelector(`[data-tab="${targetTabId}"]`);
        const activeContent = document.getElementById(targetTabId);

        if (activeNav) activeNav.classList.add('active');
        if (activeContent) activeContent.classList.add('active');
    }

    navTabs.forEach(tab => {
        tab.addEventListener('click', async (e) => {
            e.preventDefault();
            const targetTab = tab.getAttribute('data-tab');
            activateTab(targetTab);

            if (targetTab === 'tab-tecnicos') {
                await cargarTecnicosTaller();
                await cargarOrdenesAsignadas();
            } else if (targetTab === 'tab-admin') {
                await cargarPanelGeneralAdmin();
            } else if (targetTab === 'tab-finanzas') {
                await cargarFinanzasDinamicas();
            }
        });
    });

    // --- 2. ACCIONES SECUNDARIAS DE BOTONES ---
    const btnActualizarFinanzas = document.getElementById('btnActualizarFinanzas');
    if (btnActualizarFinanzas) {
        btnActualizarFinanzas.addEventListener('click', async () => {
            await cargarFinanzasDinamicas();
        });
    }

    // Delegación de eventos para botones de acción en las tablas
    document.addEventListener('click', async (e) => {
        const expandir = e.target.closest('.btn-expand-row');
        if (expandir) {
            const filaDetalle = expandir.closest('tr')?.nextElementSibling;
            if (filaDetalle && filaDetalle.classList.contains('order-detail-row')) {
                const estaAbierta = !filaDetalle.hidden;
                filaDetalle.hidden = estaAbierta;
                expandir.closest('tr').querySelectorAll('.btn-expand-row').forEach(boton => {
                    boton.setAttribute('aria-expanded', String(!estaAbierta));
                    const icono = boton.querySelector('i');
                    if (icono) icono.className = `fa-solid ${estaAbierta ? 'fa-chevron-down' : 'fa-chevron-up'}`;
                    const texto = boton.querySelector('.expand-label');
                    if (texto) texto.textContent = estaAbierta
                        ? (boton.dataset.openLabel || 'Detalles')
                        : (boton.dataset.closeLabel || 'Ocultar');
                });
            }
            return;
        }
        const guardarEstado = e.target.closest('.btn-save-order-status');
        if (guardarEstado) {
            await guardarEstadoOrdenAdmin(guardarEstado.dataset.folio, guardarEstado.closest('td')?.querySelector('[data-order-status]')?.value);
            return;
        }
        const boton = e.target.closest('.btn-action');
        if (!boton) return;

        const accion = boton.dataset.action || '';
        const tr = boton.closest('tr');
        const primerColTexto = tr ? tr.querySelector('td:first-child')?.textContent.trim() : '';
        const folio = boton.dataset.folio || primerColTexto.replace('#', '').trim();

        if (accion === 'cancelar-orden') {
            if (folio) await cancelarOrdenAdmin(folio);
        } else if (accion === 'eliminar-orden') {
            if (folio) await eliminarOrdenAdmin(folio);
        } else if (boton.textContent.trim() === 'Editar') {
            abrirModalEditarRefaccion(boton.getAttribute('data-id'), primerColTexto);
        } else if (boton.textContent.trim() === 'Cambiar Téc.') {
            if (folio) await abrirModalCambiarTecnico(folio);
        }
    });

    // --- 3. INICIALIZAR EVENTOS DE FORMULARIOS, MODALES Y FILTROS ---
    inicializarFormularioRecepcion(activateTab);
    inicializarModalRefaccion();
    inicializarModalCambiarTecnico();
    inicializarFiltrosInventario();
    inicializarFiltrosOrdenesAdmin();
    inicializarFiltrosFinanzasAdmin();
    inicializarFormularioConfig();
    inicializarSistemaReportesYExcel();

    // --- 4. CARGAR DATOS EN TIEMPO REAL DESDE SUPABASE ---
    await cargarPanelGeneralAdmin();
    await cargarInventarioCompleto();
    await cargarTecnicosTaller();
    await cargarOrdenesAsignadas();
    await cargarFinanzasDinamicas();
});

function esOrdenFinalizada(orden) {
    const est = (orden.estatus || '').toLowerCase().trim();
    if (orden.estatus && typeof window.repairflowEstadoFinalizado === 'function') return window.repairflowEstadoFinalizado(orden.estatus);
    if (est === 'cancelado' || est === 'abandonado' || est === 'resguardo') return false;
    return (
        est === 'entregado' ||
        est === 'listo para entrega' ||
        est === 'completado' ||
        est === 'listo' ||
        Number(orden.etapa_index) === 5
    );
}

// --- REGISTRO DE NUEVAS ÓRDENES DE TRABAJO ---
function inicializarFormularioRecepcion(activateTab) {
    const formRecepcion = document.getElementById('form-nueva-recepcion');
    if (!formRecepcion) return;

    formRecepcion.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (typeof supabaseClient === 'undefined') return;

        try {
            const { data: ultimasOrdenes, error: errorConsulta } = await supabaseClient
                .from('ordenes')
                .select('folio')
                .order('id', { ascending: false })
                .limit(1);

            let nuevoFolio = "202941";
            if (!errorConsulta && ultimasOrdenes && ultimasOrdenes.length > 0) {
                const ultimoFolioNum = parseInt(ultimasOrdenes[0].folio, 10);
                if (!isNaN(ultimoFolioNum)) {
                    nuevoFolio = (ultimoFolioNum + 1).toString();
                }
            }

            const nuevaOrden = {
                folio: nuevoFolio,
                cliente_nombre: document.getElementById('cliente-nombre').value.trim(),
                cliente_telefono: document.getElementById('cliente-telefono').value.trim(),
                cliente_correo: document.getElementById('cliente-correo').value.trim(),
                tipo_dispositivo: document.getElementById('tipo-dispositivo').value,
                equipo: document.getElementById('equipo-marca').value.trim(),
                serie_imei: document.getElementById('equipo-serie').value.trim(),
                password_patron: document.getElementById('equipo-pass').value.trim(),
                falla: document.getElementById('falla-reportada').value.trim(),
                diagnostico: document.getElementById('observaciones').value.trim(),
                costo: parseFloat(document.getElementById('costo-estimado').value) || 0,
                anticipo: parseFloat(document.getElementById('anticipo').value) || 0,
                tecnico: document.getElementById('tecnico-asignado').value,
                estatus: 'Recibido',
                etapa_index: 1,
                fecha: new Date().toISOString().split('T')[0]
            };

            const { error: errorInsert } = await supabaseClient
                .from('ordenes')
                .insert([nuevaOrden]);

            if (errorInsert) {
                alert('Error al registrar la orden: ' + errorInsert.message);
                return;
            }

            const usuarioActual = localStorage.getItem('userName') || 'Administrador';
            await registrarEventoHistorial(
                nuevoFolio,
                usuarioActual,
                'Orden Creada',
                `Equipo recepcionado: ${nuevaOrden.equipo} (${nuevaOrden.falla})`
            );

            formRecepcion.reset();
            await cargarPanelGeneralAdmin();
            await cargarTecnicosTaller();
            await cargarOrdenesAsignadas();
            await cargarFinanzasDinamicas();
            activateTab('tab-admin');
        } catch (err) {
            console.error('Error al generar folio secuencial:', err);
        }
    });
}

// --- CONSULTAR Y MOSTRAR ÓRDENES EN PANEL ADMIN ---
async function cargarPanelGeneralAdmin() {
    const tbody = document.getElementById('tablaOrdenesActivasAdmin');
    const metricIngresos = document.getElementById('adminIngresosDia');
    const metricCobradas = document.getElementById('adminReparacionesCobradas');
    const metricEquipos = document.getElementById('adminEquiposTaller');

    if (typeof supabaseClient === 'undefined') return;

    const { data: ordenes, error } = await supabaseClient
        .from('ordenes')
        .select('*');

    if (error || !ordenes || ordenes.length === 0) {
        cacheOrdenes = [];
        if (metricIngresos) metricIngresos.textContent = '$0.00';
        if (metricCobradas) metricCobradas.textContent = '0 reparaciones cobradas';
        if (metricEquipos) metricEquipos.textContent = '0';
        renderizarOrdenesPanelAdmin();
        return;
    }

    cacheOrdenes = ordenes;

    if (metricEquipos) metricEquipos.textContent = ordenes.length;
    
    const totalCobrado = ordenes.reduce((acc, o) => {
        const ingresoOrden = esOrdenFinalizada(o)
            ? Math.max(Number(o.costo) || 0, Number(o.anticipo) || 0)
            : (Number(o.anticipo) || 0);
        return acc + ingresoOrden;
    }, 0);

    if (metricIngresos) metricIngresos.textContent = `$${totalCobrado.toLocaleString('es-MX', { minimumFractionDigits: 2 })}`;
    if (metricCobradas) metricCobradas.textContent = `${ordenes.length} reparaciones activas`;

    renderizarOrdenesPanelAdmin();
}

function poblarFiltrosEstadosAdmin() {
    if (typeof window.poblarSelectEstadosOrden !== 'function') return;
    // Etiqueta corta, como los demás filtros (Cliente, Técnico…), para que no se corte
    window.poblarSelectEstadosOrden(document.getElementById('filtroOrdenesEstatus'), 'Estatus');
    window.poblarSelectEstadosOrden(document.getElementById('repEstatus'));
}

// --- CONSULTAR STOCK CRÍTICO ---
async function cargarStockCriticoAdmin() {
    const lista = document.getElementById('listaStockCritico');
    const metricBajoStock = document.getElementById('adminBajoStock');

    if (typeof supabaseClient === 'undefined' || !lista) return;

    const { data: refacciones, error } = await supabaseClient
        .rpc('obtener_stock_critico_admin');

    if (error || !refacciones || refacciones.length === 0) {
        if (metricBajoStock) metricBajoStock.textContent = '0';
        lista.innerHTML = '<li style="justify-content: center; color: #64748b; padding: 15px;">No hay alertas de stock por el momento.</li>';
        return;
    }

    if (metricBajoStock) metricBajoStock.textContent = refacciones.length;

    lista.innerHTML = '';
    refacciones.slice(0, 4).forEach(item => {
        let etiqueta = '<span class="badge-tag tag-warning">Bajo</span>';
        if (item.stock === 0) {
            etiqueta = '<span class="badge-tag tag-danger">Agotado</span>';
        } else if (item.stock === 1) {
            etiqueta = '<span class="badge-tag tag-danger">Reordenar</span>';
        }

        lista.innerHTML += `
            <li>
                <div class="stock-info">
                    <strong>${item.nombre || item.descripcion}</strong>
                    <small class="mono-text">Quedan: ${item.stock} pza${item.stock === 1 ? '' : 's'}.</small>
                </div>
                ${etiqueta}
            </li>
        `;
    });
    if (refacciones.length > 4) {
        lista.innerHTML += `<li class="stock-critical-more">+ ${refacciones.length - 4} refacciones más por reordenar</li>`;
    }
}

// --- CONSULTAR Y RENDERIZAR INVENTARIO ---
async function cargarInventarioCompleto() {
    const tbody = document.getElementById('tablaInventario');
    const metricTotal = document.getElementById('invTotalItems');
    const metricValor = document.getElementById('invValorStock');
    const metricBajo = document.getElementById('invStockBajo');
    const metricProv = document.getElementById('invTotalProveedores');

    if (!tbody || typeof supabaseClient === 'undefined') return;

    const { data: refacciones, error } = await supabaseClient
        .rpc('obtener_inventario_admin');

    if (error || !refacciones || refacciones.length === 0) {
        cacheRefacciones = [];
        if (metricTotal) metricTotal.textContent = '0';
        if (metricValor) metricValor.textContent = '$0.00';
        const corteLabel = document.getElementById('invValorStockCorte');
        if (corteLabel) corteLabel.textContent = 'Sin refacciones registradas.';
        if (metricBajo) metricBajo.textContent = '0';
        if (metricProv) metricProv.textContent = '0';

        tbody.innerHTML = `
            <tr>
                <td colspan="5" style="text-align: center; color: #64748b; padding: 20px;">
                    No hay refacciones registradas en el inventario.
                </td>
            </tr>
        `;
        return;
    }

    cacheRefacciones = refacciones;
    sincronizarProveedoresEnFiltro(cacheRefacciones);

    const totalItems = refacciones.length;
    const bajoStock = refacciones.filter(item => (item.stock || 0) <= 3).length;
    const proveedoresUnicos = new Set(
        refacciones.map(item => (item.proveedor || '').trim()).filter(Boolean)
    ).size;

    if (metricTotal) metricTotal.textContent = totalItems;
    if (metricBajo) metricBajo.textContent = bajoStock;
    if (metricProv) metricProv.textContent = proveedoresUnicos || '0';

    await actualizarValorStockHistoricoAdmin(refacciones, true);
    renderizarTablaInventario(cacheRefacciones);
}

const CLAVE_SNAPSHOTS_INVENTARIO = 'repairflow_inventario_snapshots_diarios';

function snapshotsLocalesInventario() {
    try {
        const datos = JSON.parse(localStorage.getItem(CLAVE_SNAPSHOTS_INVENTARIO) || '[]');
        return Array.isArray(datos) ? datos : [];
    } catch (_) {
        return [];
    }
}

function guardarSnapshotLocalInventario(corte) {
    const registros = snapshotsLocalesInventario().filter(item => item.fecha !== corte.fecha);
    registros.push(corte);
    registros.sort((a, b) => String(a.fecha).localeCompare(String(b.fecha)));
    try { localStorage.setItem(CLAVE_SNAPSHOTS_INVENTARIO, JSON.stringify(registros)); } catch (_) {}
}

async function actualizarValorStockHistoricoAdmin(items, guardarCorte) {
    // Guarda el corte diario del inventario (histórico); el valor en pantalla lo calcula renderizarValorStockAdmin
    const hoy = fechaLocalISOAdmin(new Date());
    const localCorte = {
        fecha: hoy,
        valorCompra: items.reduce((total, item) => total + ((Number(item.precio_compra) || 0) * (Number(item.stock) || 0)), 0),
        valorVenta: items.reduce((total, item) => total + ((Number(item.precio_venta) || 0) * (Number(item.stock) || 0)), 0),
        productos: items.length,
        unidades: items.reduce((total, item) => total + (Number(item.stock) || 0), 0)
    };

    if (guardarCorte) {
        guardarSnapshotLocalInventario(localCorte);
        if (typeof supabaseClient !== 'undefined') {
            const filas = items.filter(item => item.id != null || item.sku || nombreProductoSeguro(item)).map(item => {
                const stock = Number(item.stock) || 0;
                const precioCompra = Number(item.precio_compra) || 0;
                const precioVenta = Number(item.precio_venta) || 0;
                return {
                    fecha: hoy,
                    refaccion_id: String(item.id ?? item.sku ?? nombreProductoSeguro(item)),
                    sku: item.sku || null,
                    nombre: item.nombre || item.descripcion || null,
                    categoria: item.categoria || null,
                    proveedor: item.proveedor || null,
                    compatibilidad: item.compatibilidad || null,
                    stock,
                    precio_compra: precioCompra,
                    precio_venta: precioVenta,
                    valor_compra: +(stock * precioCompra).toFixed(2),
                    valor_venta: +(stock * precioVenta).toFixed(2)
                };
            });
            if (filas.length) {
                const { error } = await supabaseClient.from('inventario_snapshots').upsert(filas, { onConflict: 'fecha,refaccion_id' });
                if (error) console.warn('Snapshot remoto de inventario no disponible; se conserva el corte local.', error.message);
            }
        }
    }

    renderizarValorStockAdmin();
}

// Valor del inventario con sus propios filtros (sobre las existencias actuales)
function prepararFiltrosValorStockAdmin() {
    const cat = document.getElementById('invValorCategoria');
    const prov = document.getElementById('invValorProveedor');
    if (cat && cat.options.length <= 1) {
        const origen = document.getElementById('filtro-categoria');
        [...(origen?.options || [])].filter(o => o.value).forEach(o => cat.add(new Option(o.textContent, o.value)));
    }
    if (prov) {
        const actual = prov.value;
        const nombres = [...new Set(cacheRefacciones.map(i => String(i.proveedor || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
        prov.innerHTML = '<option value="">Todos los proveedores</option>' + nombres.map(n => `<option>${n.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}</option>`).join('');
        if (nombres.includes(actual)) prov.value = actual;
    }
}

function renderizarValorStockAdmin() {
    prepararFiltrosValorStockAdmin();
    const cat = document.getElementById('invValorCategoria')?.value || '';
    const prov = document.getElementById('invValorProveedor')?.value || '';
    const base = document.getElementById('invValorBase')?.value || 'compra';
    const estado = document.getElementById('invValorEstado')?.value || '';
    const norm = v => String(v || '').trim().toLowerCase();
    // El valor sigue exactamente los filtros de la tabla de Stock
    const items = typeof window.RFStockFiltradas === 'function' ? window.RFStockFiltradas() : cacheRefacciones.filter(i => {
        const stock = Number(i.stock) || 0;
        if (cat && norm(i.categoria) !== norm(cat)) return false;
        if (prov && norm(i.proveedor) !== norm(prov)) return false;
        if (estado === 'bajo' && stock > 3) return false;
        if (estado === 'normal' && stock <= 3) return false;
        return true;
    });
    const unidades = items.reduce((s, i) => s + (Number(i.stock) || 0), 0);
    const compra = items.reduce((s, i) => s + (Number(i.precio_compra) || 0) * (Number(i.stock) || 0), 0);
    const venta = items.reduce((s, i) => s + (Number(i.precio_venta) || 0) * (Number(i.stock) || 0), 0);
    const dinero = v => `$${(Number(v) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('invValorStock', dinero(base === 'venta' ? venta : compra));
    set('invValorUnidades', unidades.toLocaleString('es-MX'));
    set('invValorProductos', items.length.toLocaleString('es-MX'));
    set('invValorMargen', `$${Math.round(venta - compra).toLocaleString('es-MX')}`);
    set('invValorStockCorte', `Piezas filtradas en la tabla, a precio de ${base === 'venta' ? 'venta' : 'compra'}`);
}

['invValorCategoria', 'invValorProveedor', 'invValorBase', 'invValorEstado'].forEach(id => {
    document.addEventListener('change', e => { if (e.target.id === id) renderizarValorStockAdmin(); });
});

function nombreProductoSeguro(item) {
    return String(item?.nombre || item?.descripcion || '').trim();
}

function sincronizarProveedoresEnFiltro(items) {
    const selectFiltro = document.getElementById('filtro-proveedor');
    if (!selectFiltro) return;

    const existentes = Array.from(selectFiltro.options).map(o => o.value.toLowerCase());
    items.forEach(item => {
        const prov = (item.proveedor || '').trim();
        if (prov && !existentes.includes(prov.toLowerCase())) {
            const opt = document.createElement('option');
            opt.value = prov;
            opt.textContent = prov;
            selectFiltro.appendChild(opt);
            existentes.push(prov.toLowerCase());
        }
    });
}

function renderizarTablaInventario(items) {
    const tbody = document.getElementById('tablaInventario');
    if (!tbody) return;

    if (items.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="9" style="text-align: center; color: #64748b; padding: 20px;">
                    No se encontraron coincidencias.
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = '';
    items.forEach(item => {
        let estatusBadge = '<span class="status status-ready">En Stock</span>';
        if (item.stock === 0) {
            estatusBadge = '<span class="badge-tag tag-danger">Agotado</span>';
        } else if (item.stock <= 3) {
            estatusBadge = '<span class="badge-tag tag-warning">Stock Bajo</span>';
        }

        const nombreCategoria = obtenerNombreCategoriaLegible(item.categoria);

        tbody.innerHTML += `
            <tr class="order-summary-row">
                <td><span class="folio-chip">${item.sku || 'N/A'}</span><strong class="table-primary-line">${item.nombre || item.descripcion}</strong></td>
                <td class="mono-text"><strong>${item.stock} pza${item.stock === 1 ? '' : 's'}.</strong></td>
                <td>${item.proveedor || 'Sin proveedor'}</td>
                <td>${estatusBadge}</td>
                <td><button type="button" class="btn-expand-row" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i><span class="expand-label">Detalles</span></button></td>
            </tr>
            <tr class="order-detail-row" hidden>
                <td colspan="5"><div class="order-detail-grid">
                    <span><b>Categoría:</b> ${nombreCategoria}</span>
                    <span><b>Compatibilidad:</b> ${item.compatibilidad || 'Universal'}</span>
                    <span><b>Proveedor:</b> ${item.proveedor || 'Sin proveedor'}</span>
                    <span><b>Compra:</b> $${(item.precio_compra || 0).toFixed(2)}</span>
                    <span><b>Venta:</b> $${(item.precio_venta || 0).toFixed(2)}</span>
                    <button class="btn-action" data-id="${item.id}">Editar</button>
                </div></td>
            </tr>
        `;
    });
}

function inicializarFiltrosInventario() {
    // Los filtros de Stock los maneja dashboard-extra.js (filtrosInventarioActuales):
    // SKU que empieza con, equipo, categoría, proveedor, estado y fecha de alta.
}

// --- REGISTRO Y EDICIÓN DE REFACCIONES ---
function abrirModalEditarRefaccion(idRefaccion, skuTexto) {
    const pieza = cacheRefacciones.find(r =>
        (idRefaccion && String(r.id) === String(idRefaccion)) ||
        (skuTexto && (r.sku || '').trim() === skuTexto.trim())
    );

    if (!pieza) {
        alert('No se pudieron cargar los datos de esta refacción.');
        return;
    }

    const modal = document.getElementById('modalRefaccion');
    const titulo = document.getElementById('tituloModalRefaccion');
    const btnGuardar = document.getElementById('btnGuardarRefaccion');
    const inputId = document.getElementById('ref-id-editar');

    if (titulo) titulo.textContent = `Editar Refacción (${pieza.sku || 'Sin SKU'})`;
    if (btnGuardar) btnGuardar.textContent = 'Actualizar Refacción';
    if (inputId) inputId.value = pieza.id;

    document.getElementById('ref-sku').value = pieza.sku || '';
    document.getElementById('ref-nombre').value = pieza.nombre || pieza.descripcion || '';
    document.getElementById('ref-categoria').value = pieza.categoria || '';
    const selectProv = document.getElementById('ref-proveedor');
    if (selectProv) selectProv.value = pieza.proveedor || '';
    document.getElementById('ref-compatibilidad').value = pieza.compatibilidad || '';
    document.getElementById('ref-stock').value = pieza.stock ?? 0;
    document.getElementById('ref-precio-compra').value = pieza.precio_compra ?? 0;
    document.getElementById('ref-precio-venta').value = pieza.precio_venta ?? 0;

    if (modal) modal.style.display = 'flex';
}

function inicializarModalRefaccion() {
    const modal = document.getElementById('modalRefaccion');
    const btnAbrir = document.getElementById('btnAbrirModalRefaccion');
    const btnCerrar = document.getElementById('btnCerrarModalRefaccion');
    const form = document.getElementById('formNuevaRefaccion');

    if (btnAbrir && modal) {
        btnAbrir.addEventListener('click', () => {
            if (form) form.reset();
            const inputId = document.getElementById('ref-id-editar');
            const titulo = document.getElementById('tituloModalRefaccion');
            const btnGuardar = document.getElementById('btnGuardarRefaccion');

            if (inputId) inputId.value = '';
            if (titulo) titulo.textContent = '+ Agregar Nueva Refacción';
            if (btnGuardar) btnGuardar.textContent = 'Guardar Refacción';

            modal.style.display = 'flex';
        });
    }

    if (btnCerrar && modal) {
        btnCerrar.addEventListener('click', () => {
            modal.style.display = 'none';
            if (form) form.reset();
            const inputId = document.getElementById('ref-id-editar');
            if (inputId) inputId.value = '';
        });
    }

    if (form) {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();

            const idEditar = document.getElementById('ref-id-editar')?.value.trim();

            const { error } = await supabaseClient.rpc('guardar_refaccion_admin', {
                p_id: idEditar ? parseInt(idEditar, 10) : null,
                p_sku: document.getElementById('ref-sku').value.trim(),
                p_nombre: document.getElementById('ref-nombre').value.trim(),
                p_categoria: document.getElementById('ref-categoria').value.trim(),
                p_proveedor: document.getElementById('ref-proveedor')?.value.trim() || '',
                p_compatibilidad: document.getElementById('ref-compatibilidad').value.trim(),
                p_stock: parseInt(document.getElementById('ref-stock').value, 10) || 0,
                p_precio_compra: parseFloat(document.getElementById('ref-precio-compra').value) || 0,
                p_precio_venta: parseFloat(document.getElementById('ref-precio-venta').value) || 0
            });

            if (error) {
                alert('Error al guardar la refacción: ' + error.message);
            } else {
                alert(idEditar ? '¡Refacción actualizada correctamente!' : '¡Refacción guardada exitosamente!');
                form.reset();
                const inputId = document.getElementById('ref-id-editar');
                if (inputId) inputId.value = '';
                modal.style.display = 'none';
                await cargarInventarioCompleto();
                await cargarStockCriticoAdmin();
            }
        });
    }
}

// --- GESTIÓN AVANZADA DE ORDEN ---
function inicializarModalGestionOrden() {
    const modal = document.getElementById('modalGestionarOrden');
    const btnCerrarX = document.getElementById('btnCerrarModalGestion');
    const btnCancelar = document.getElementById('btnCancelarGestion');
    const btnAsignarPieza = document.getElementById('btnAgregarRefaccionOrden');
    const btnConfirmarEntrega = document.getElementById('btnConfirmarEntregaOrden');
    const btnGuardarEstatus = document.getElementById('btnGuardarEstatusOrden');

    const cerrar = () => {
        if (modal) modal.style.display = 'none';
        folioEnGestion = null;
    };

    if (btnCerrarX) btnCerrarX.addEventListener('click', cerrar);
    if (btnCancelar) btnCancelar.addEventListener('click', cerrar);

    if (btnGuardarEstatus) {
        btnGuardarEstatus.addEventListener('click', async () => {
            if (!folioEnGestion) return;
            const selectEstado = document.getElementById('gestionEstatusOrden');
            const nuevoEstado = selectEstado?.value;
            if (!nuevoEstado) return;
            const grupo = window.repairflowGrupoEstado?.(nuevoEstado) || 'proceso';
            const etapa = ['listo', 'entregado'].includes(grupo) ? 5 : 1;
            const { error } = await supabaseClient.from('ordenes')
                .update({ estatus: nuevoEstado, etapa_index: etapa })
                .eq('folio', folioEnGestion);
            if (error) {
                alert('No se pudo actualizar el estado: ' + error.message);
                return;
            }
            const usuario = localStorage.getItem('userName') || 'Administrador';
            await registrarEventoHistorial(folioEnGestion, usuario, 'Estado de orden actualizado', `Nuevo estado: ${nuevoEstado}`);
            alert(`Estado del folio #${folioEnGestion}: ${nuevoEstado}.`);
            await actualizarPanelTrasCambioOrden();
            await abrirModalGestion(folioEnGestion);
        });
    }

    if (btnAsignarPieza) {
        btnAsignarPieza.addEventListener('click', async () => {
            if (!folioEnGestion) return;

            const select = document.getElementById('selectRefaccionOrden');
            const idRefaccion = select.value;
            const cantidad = parseInt(document.getElementById('cantidadRefaccionOrden').value, 10) || 1;

            if (!idRefaccion) {
                alert('Selecciona una refacción primero.');
                return;
            }

            const pieza = cacheRefacciones.find(r => String(r.id) === String(idRefaccion));
            if (!pieza) return;

            if ((pieza.stock || 0) < cantidad) {
                alert(`Stock insuficiente. Solo quedan ${pieza.stock || 0} unidades de "${pieza.nombre}".`);
                return;
            }

            const usuarioActual = localStorage.getItem('userName') || 'Administrador';
            const nuevoStock = (pieza.stock || 0) - cantidad;

            const { error: errInv } = await supabaseClient.rpc('actualizar_stock_refaccion_admin', {
                p_id: pieza.id,
                p_nuevo_stock: nuevoStock
            });

            if (errInv) {
                alert('Error al descontar del inventario: ' + errInv.message);
                return;
            }

            await registrarEventoHistorial(
                folioEnGestion,
                usuarioActual,
                'Refacción Utilizada',
                `${cantidad}x ${pieza.nombre} (SKU: ${pieza.sku || 'N/A'})`
            );

            alert(`Se asignó ${cantidad}x "${pieza.nombre}" y se actualizó el inventario.`);
            document.getElementById('cantidadRefaccionOrden').value = 1;

            await cargarInventarioCompleto();
            await cargarStockCriticoAdmin();
            llenarSelectorRefaccionesModal();
            await cargarHistorialDeOrden(folioEnGestion);
        });
    }

    if (btnConfirmarEntrega) {
        btnConfirmarEntrega.addEventListener('click', async () => {
            if (!folioEnGestion) return;
            if (!confirm(`¿Confirmar que el equipo del folio #${folioEnGestion} ya fue entregado al cliente?`)) return;

            const usuarioActual = localStorage.getItem('userName') || 'Administrador';

            const { error } = await supabaseClient
                .from('ordenes')
                .update({
                    estatus: 'Entregado',
                    etapa_index: 5
                })
                .eq('folio', folioEnGestion);

            if (error) {
                alert('Error al confirmar entrega: ' + error.message);
                return;
            }

            await registrarEventoHistorial(
                folioEnGestion,
                usuarioActual,
                'Entrega Confirmada',
                'Reparación finalizada y equipo entregado al cliente.'
            );

            alert(`¡Orden #${folioEnGestion} marcada como Entregada!`);
            cerrar();
            await cargarPanelGeneralAdmin();
            await cargarTecnicosTaller();
            await cargarOrdenesAsignadas();
            await cargarFinanzasDinamicas();
        });
    }
}

async function abrirModalGestion(folio) {
    folioEnGestion = folio;
    const modal = document.getElementById('modalGestionarOrden');
    const titulo = document.getElementById('gestionFolioTitulo');
    const infoEquipo = document.getElementById('gestionInfoEquipo');
    const btnEntrega = document.getElementById('btnConfirmarEntregaOrden');
    const selectEstado = document.getElementById('gestionEstatusOrden');

    if (titulo) titulo.textContent = `#${folio}`;
    if (infoEquipo) infoEquipo.textContent = 'Cargando datos de la orden...';
    if (selectEstado && typeof window.poblarSelectEstadosOrden === 'function') {
        window.poblarSelectEstadosOrden(selectEstado, 'Selecciona un estado');
    }
    if (modal) modal.style.display = 'flex';

    const { data: orden } = await supabaseClient
        .from('ordenes')
        .select('*')
        .eq('folio', folio)
        .maybeSingle();

    if (orden && infoEquipo) {
        infoEquipo.textContent = `${orden.equipo} • Cliente: ${orden.cliente_nombre || 'Sin nombre'} • Estatus: ${orden.estatus}`;
        if (selectEstado) selectEstado.value = orden.estatus || 'Recibido';
        if (btnEntrega) {
            const yaEntregado = (orden.estatus || '').toLowerCase() === 'entregado';
            btnEntrega.disabled = yaEntregado;
            btnEntrega.textContent = yaEntregado ? 'Equipo Ya Entregado' : 'Confirmar Entrega y Finalizar';
            btnEntrega.style.opacity = yaEntregado ? '0.6' : '1';
        }
    }

    llenarSelectorRefaccionesModal();
    await cargarHistorialDeOrden(folio);
}

function llenarSelectorRefaccionesModal() {
    const select = document.getElementById('selectRefaccionOrden');
    if (!select) return;

    select.innerHTML = '<option value="">Selecciona una refacción del inventario...</option>';
    cacheRefacciones.forEach(ref => {
        const opt = document.createElement('option');
        opt.value = ref.id;
        opt.textContent = `${ref.nombre} (Stock: ${ref.stock || 0} pzas)`;
        if ((ref.stock || 0) <= 0) opt.disabled = true;
        select.appendChild(opt);
    });
}

async function cargarHistorialDeOrden(folio) {
    const contenedor = document.getElementById('listaHistorialOrden');
    if (!contenedor) return;

    contenedor.innerHTML = '<p style="color:#94a3b8; text-align:center; margin:10px 0;">Cargando historial...</p>';

    const { data: eventos, error } = await supabaseClient
        .from('historial_orden')
        .select('*')
        .eq('folio', folio)
        .order('created_at', { ascending: false });

    if (error || !eventos || eventos.length === 0) {
        contenedor.innerHTML = '<p style="color:#94a3b8; text-align:center; margin:10px 0;">Aún no hay movimientos registrados para esta orden.</p>';
        return;
    }

    contenedor.innerHTML = eventos.map(ev => {
        const fechaFormateada = new Date(ev.created_at).toLocaleString('es-MX', {
            dateStyle: 'short',
            timeStyle: 'short'
        });
        return `
            <div style="border-bottom:1px solid #f1f5f9; padding:8px 4px;">
                <div style="display:flex; justify-content:space-between; color:#0f172a;">
                    <strong>${ev.accion}</strong>
                    <span class="mono-text" style="color:#64748b; font-size:0.74rem;">${fechaFormateada}</span>
                </div>
                <div style="color:#334155; margin-top:2px;">${ev.detalle || ''}</div>
                <small style="color:#1e40af; font-weight:600;">Modificado por: ${ev.usuario}</small>
            </div>
        `;
    }).join('');
}

async function registrarEventoHistorial(folio, usuario, accion, detalle) {
    await supabaseClient
        .from('historial_orden')
        .insert([{ folio, usuario, accion, detalle }]);
}

// --- MODAL Y LÓGICA PARA CAMBIAR TÉCNICO RESPONSABLE ---
function inicializarModalCambiarTecnico() {
    const modal = document.getElementById('modalCambiarTecnico');
    const btnCerrarX = document.getElementById('btnCerrarModalCambiarTec');
    const btnCancelar = document.getElementById('btnCancelarCambiarTec');
    const btnGuardar = document.getElementById('btnGuardarNuevoTecnico');

    const cerrar = () => {
        if (modal) modal.style.display = 'none';
        folioCambioTecnico = null;
    };

    if (btnCerrarX) btnCerrarX.addEventListener('click', cerrar);
    if (btnCancelar) btnCancelar.addEventListener('click', cerrar);

    if (btnGuardar) {
        btnGuardar.addEventListener('click', async () => {
            if (!folioCambioTecnico) return;

            const nuevoTecnico = document.getElementById('selectNuevoTecnico').value;
            if (!nuevoTecnico) {
                alert('Selecciona un técnico o ingeniero de la lista.');
                return;
            }

            const usuarioActual = localStorage.getItem('userName') || 'Administrador';

            const { error } = await supabaseClient
                .from('ordenes')
                .update({ tecnico: nuevoTecnico })
                .eq('folio', folioCambioTecnico);

            if (error) {
                alert('Error al reasignar técnico: ' + error.message);
                return;
            }

            await registrarEventoHistorial(
                folioCambioTecnico,
                usuarioActual,
                'Técnico Reasignado',
                `Nueva asignación: ${nuevoTecnico}`
            );

            alert(`¡Orden #${folioCambioTecnico} asignada a ${nuevoTecnico}!`);
            cerrar();

            await cargarPanelGeneralAdmin();
            await cargarTecnicosTaller();
            await cargarOrdenesAsignadas();
        });
    }
}

async function abrirModalCambiarTecnico(folio) {
    folioCambioTecnico = folio;
    const modal = document.getElementById('modalCambiarTecnico');
    const tituloFolio = document.getElementById('cambiarTecFolio');
    const infoEquipo = document.getElementById('cambiarTecInfoEquipo');
    const selectTec = document.getElementById('selectNuevoTecnico');

    if (tituloFolio) tituloFolio.textContent = `#${folio}`;
    if (infoEquipo) infoEquipo.textContent = 'Cargando orden...';
    if (modal) modal.style.display = 'flex';

    if (!cacheTecnicos || cacheTecnicos.length === 0) {
        const { data: tecnicos } = await supabaseClient
            .from('usuarios')
            .select('*')
            .or('rol.ilike.%tecnico%,rol.ilike.%ingeniero%');
        cacheTecnicos = tecnicos || [];
    }

    const { data: orden } = await supabaseClient
        .from('ordenes')
        .select('*')
        .eq('folio', folio)
        .maybeSingle();

    if (orden && infoEquipo) {
        infoEquipo.textContent = `Equipo: ${orden.equipo} • Responsable actual: ${orden.tecnico || 'Sin asignar'}`;
    }

    if (selectTec) {
        selectTec.innerHTML = '<option value="">Selecciona un técnico o ingeniero...</option>';
        cacheTecnicos.forEach(tec => {
            const esIngeniero = (tec.rol || '').toLowerCase().includes('ingeniero');
            const prefijo = esIngeniero ? 'Ing.' : 'Téc.';
            const nombreCompleto = `${prefijo} ${tec.nombre}`;
            const opt = document.createElement('option');
            opt.value = nombreCompleto;
            opt.textContent = nombreCompleto;

            if (orden && orden.tecnico && orden.tecnico.toLowerCase().includes(tec.nombre.toLowerCase())) {
                opt.selected = true;
            }
            selectTec.appendChild(opt);
        });
    }
}

// --- MOSTRAR TÉCNICOS E INGENIEROS ---
async function cargarTecnicosTaller() {
    const contenedor = document.getElementById('contenedorTecnicos');
    const selectRecepcion = document.getElementById('tecnico-asignado');

    if (typeof supabaseClient === 'undefined') return;

    const { data: tecnicos, error } = await supabaseClient
        .from('usuarios')
        .select('*')
        .or('rol.ilike.%tecnico%,rol.ilike.%ingeniero%');

    if (error) {
        if (contenedor) contenedor.innerHTML = '<p>Error al cargar técnicos e ingenieros.</p>';
        return;
    }

    cacheTecnicos = tecnicos || [];
    poblarFiltroTecnicosOrdenesAdmin();

    const { data: ordenes } = await supabaseClient
        .from('ordenes')
        .select('*');

    const listaOrdenes = ordenes || [];
    cacheOrdenes = listaOrdenes;

    const totalAsignadasGlobal = listaOrdenes.filter(o => o.tecnico && !esOrdenFinalizada(o)).length;
    const totalCompletadasGlobal = listaOrdenes.filter(o => esOrdenFinalizada(o)).length;

    const metricTecnicos = document.getElementById('numTecnicosActivos');
    const metricAsignadas = document.getElementById('numOrdenesAsignadas');
    const metricCompletadas = document.getElementById('numCompletadasHoy');
    const metricEficiencia = document.getElementById('numEficienciaGlobal');

    if (metricTecnicos) metricTecnicos.textContent = cacheTecnicos.length;
    if (metricAsignadas) metricAsignadas.textContent = totalAsignadasGlobal;
    if (metricCompletadas) metricCompletadas.textContent = totalCompletadasGlobal;
    if (metricEficiencia) metricEficiencia.textContent = '100%';

    if (selectRecepcion) {
        selectRecepcion.innerHTML = '<option value="">Asignar más tarde...</option>';
        cacheTecnicos.forEach(tec => {
            const esIngeniero = (tec.rol || '').toLowerCase().includes('ingeniero');
            const prefijo = esIngeniero ? 'Ing.' : 'Téc.';
            const opt = document.createElement('option');
            opt.value = `${prefijo} ${tec.nombre}`;
            opt.textContent = `${prefijo} ${tec.nombre}`;
            selectRecepcion.appendChild(opt);
        });
    }

    if (!contenedor) return;
    contenedor.innerHTML = '';

    if (cacheTecnicos.length === 0) {
        contenedor.innerHTML = '<p style="grid-column: 1/-1; text-align: center; color: #64748b; padding: 20px;">No hay técnicos ni ingenieros registrados en la base de datos.</p>';
        return;
    }

    cacheTecnicos.forEach(tec => {
        const partes = tec.nombre.trim().split(' ');
        const iniciales = partes.length > 1 
            ? (partes[0][0] + partes[1][0]).toUpperCase() 
            : tec.nombre.substring(0, 2).toUpperCase();

        const esIngeniero = (tec.rol || '').toLowerCase().includes('ingeniero');
        const etiquetaRol = esIngeniero ? 'Ingeniero' : 'Técnico';

        const ordenesDelUsuario = listaOrdenes.filter(o => 
            o.tecnico && o.tecnico.toLowerCase().includes(tec.nombre.toLowerCase())
        );

        const asignadosCount = ordenesDelUsuario.filter(o => !esOrdenFinalizada(o)).length;
        const terminadosCount = ordenesDelUsuario.filter(o => esOrdenFinalizada(o)).length;

        const tarjetaHTML = `
            <div class="tech-card">
                <div class="tech-header">
                    <div class="tech-avatar">${iniciales}</div>
                    <div>
                        <h4>${tec.nombre} <small style="font-weight: 600; color: #1e40af;">(${etiquetaRol})</small></h4>
                        <span class="tech-role">${tec.correo}</span>
                    </div>
                    <span class="status status-ready" style="margin-left: auto;">Disponible</span>
                </div>
                <div class="tech-stats">
                    <div class="stat-item">
                        <span class="stat-value">${asignadosCount}</span>
                        <span class="stat-label">Asignados</span>
                    </div>
                    <div class="stat-item">
                        <span class="stat-value">${terminadosCount}</span>
                        <span class="stat-label">Terminados hoy</span>
                    </div>
                    <div class="stat-item">
                        <span class="stat-value">100%</span>
                        <span class="stat-label">Efectividad</span>
                    </div>
                </div>
                <div class="tech-actions">
                    <button class="btn-secondary" style="width: 100%; justify-content: center;" onclick="document.getElementById('tablaCargaTrabajo').scrollIntoView({ behavior: 'smooth' })">Reasignar Carga</button>
                </div>
            </div>
        `;

        contenedor.innerHTML += tarjetaHTML;
    });
}

async function cargarOrdenesAsignadas() {
    const tbody = document.getElementById('tablaCargaTrabajo');
    if (!tbody || typeof supabaseClient === 'undefined') return;

    const { data: ordenes, error } = await supabaseClient
        .from('ordenes')
        .select('*');

    if (error || !ordenes || ordenes.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="7" style="text-align: center; color: #64748b; padding: 20px;">
                    No hay órdenes de trabajo asignadas actualmente.
                </td>
            </tr>
        `;
        return;
    }

    tbody.innerHTML = '';
    ordenes.forEach(orden => {
        const finalizada = esOrdenFinalizada(orden);
        const claseEstatus = finalizada ? 'status status-ready' : 'status status-process';

        tbody.innerHTML += `
            <tr>
                <td><span class="folio-chip">#${orden.folio}</span></td>
                <td style="font-weight: 600; color: #0f172a;">${orden.equipo}</td>
                <td>${orden.diagnostico || orden.falla || 'Diagnóstico pendiente'}</td>
                <td>${orden.tecnico ? orden.tecnico : 'Sin Asignar'}</td>
                <td class="mono-text">${orden.fecha || 'Hoy'}</td>
                <td><span class="${claseEstatus}">${orden.estatus || 'En Proceso'}</span></td>
                <td><button class="btn-action">Cambiar Téc.</button></td>
            </tr>
        `;
    });
}

// =========================================================
// FINANZAS Y PAGOS
// =========================================================
function fechaLocalISOAdmin(fecha) {
    return `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`;
}

function obtenerRangoFinanzasAdmin() {
    // Misma lógica de fechas que la tabla de órdenes del Resumen
    const periodo = document.getElementById('finPeriodo')?.value || PERIODO_ORDENES_DEFAULT;
    const limites = rangoFechasPeriodoAdmin(periodo, rangoFiltroFechaAdmin('finPeriodo'));
    // Un rango abierto ("desde" o "hasta" solo) usa límites extremos: se dejan vacíos para el reporte
    const desde = limites && limites.desde !== '0000-01-01' ? limites.desde : '';
    const hasta = limites && limites.hasta !== '9999-12-31' ? limites.hasta : '';
    const etiqueta = desde && hasta ? `${desde} a ${hasta}` : desde ? `Desde ${desde}` : hasta ? `Hasta ${hasta}` : 'Histórico completo';
    return { desde, hasta, etiqueta, periodo };
}

function cobradoOrdenFinanzasAdmin(orden) {
    return esOrdenFinalizada(orden)
        ? Math.max(Number(orden.costo) || 0, Number(orden.anticipo) || 0)
        : (Number(orden.anticipo) || 0);
}

function filtrarOrdenesFinanzasAdmin(ordenes = cacheOrdenes) {
    const rango = obtenerRangoFinanzasAdmin();
    const metodo = document.getElementById('finMetodo')?.value || '';
    const tipo = document.getElementById('finTipo')?.value || '';
    // Folio (empieza con), cliente, equipo y técnico: misma lógica que el Resumen
    const f = leerFiltrosTablaAdmin({ folio: 'finFolio', cliente: 'finCliente', dispositivo: 'finEquipo', tecnico: 'finTecnico' });
    const filtradas = ordenes.filter(orden => {
        const fecha = String(orden.fecha || orden.created_at || '').slice(0, 10);
        if (rango.desde && (!fecha || fecha < rango.desde)) return false;
        if (rango.hasta && (!fecha || fecha > rango.hasta)) return false;
        if (metodo && !normalizarAdmin(orden.metodo_pago || 'efectivo').includes(metodo)) return false;
        if (tipo === 'anticipo' && esOrdenFinalizada(orden)) return false;
        if (tipo === 'liquidado' && !esOrdenFinalizada(orden)) return false;
        return coincideFiltrosTablaAdmin(orden, f);
    });
    return { lista: filtradas, rango };
}

function textoFiltrosFinanzasAdmin() {
    const txt = id => { const el = document.getElementById(id); return el && el.value ? (el.selectedOptions?.[0]?.textContent || el.value).trim() : ''; };
    const partes = [txt('finPeriodo') || 'Esta semana', txt('finMetodo') || 'Todos los métodos'];
    if (txt('finTipo')) partes.push(txt('finTipo'));
    if (txt('finTecnico')) partes.push(`Técnico "${txt('finTecnico')}"`);
    if (txt('finFolio')) partes.push(`Folio "${txt('finFolio')}…"`);
    if (txt('finCliente')) partes.push(`Cliente "${txt('finCliente')}"`);
    if (txt('finEquipo')) partes.push(`"${txt('finEquipo')}"`);
    return partes.join(' · ');
}

function calcularTotalesFinanzasAdmin(ordenes) {
    let efectivo = 0;
    let digital = 0;
    let ordenesConIngreso = 0;

    ordenes.forEach(orden => {
        const finalizada = esOrdenFinalizada(orden);
        const anticipo = Number(orden.anticipo) || 0;
        const costo = Number(orden.costo) || 0;
        const cobrado = finalizada ? Math.max(costo, anticipo) : anticipo;
        if (cobrado <= 0) return;

        ordenesConIngreso += 1;
        const metodo = normalizarAdmin(orden.metodo_pago);
        if (metodo.includes('tarjeta') || metodo.includes('transfer') || metodo.includes('digital')) {
            digital += cobrado;
        } else if (metodo.includes('efectivo')) {
            efectivo += cobrado;
        } else if (finalizada && costo > anticipo) {
            efectivo += anticipo;
            digital += costo - anticipo;
        } else {
            efectivo += cobrado;
        }
    });

    return { efectivo, digital, total: efectivo + digital, ordenesConIngreso };
}

async function cargarFinanzasDinamicas() {
    if (typeof supabaseClient === 'undefined') return;
    const { data: ordenes, error } = await supabaseClient
        .from('ordenes')
        .select('*');
    cacheOrdenes = (!error && ordenes) ? ordenes : [];
    refrescarFinanzasLocalAdmin();
}

// Recalcula tarjetas, tabla y leyenda con los filtros actuales sin volver a consultar la base
function refrescarFinanzasLocalAdmin() {
    const { lista: ordenesFiltradas, rango } = filtrarOrdenesFinanzasAdmin(cacheOrdenes);
    const { efectivo, digital, total, ordenesConIngreso } = calcularTotalesFinanzasAdmin(ordenesFiltradas);
    const fmt = v => `$${v.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const poner = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    poner('finanzasEfectivo', fmt(efectivo));
    poner('finanzasDigital', fmt(digital));
    poner('finanzasTotal', fmt(total));
    const etiquetaPeriodo = document.getElementById('finPeriodo')?.selectedOptions?.[0]?.textContent || rango.etiqueta;
    poner('finanzasSubEfectivo', 'Cobros en efectivo');
    poner('finanzasSubDigital', 'Tarjeta y transferencia');
    poner('finanzasSubTotal', `${ordenesConIngreso} orden${ordenesConIngreso === 1 ? '' : 'es'} con cobro`);
    // Detalle de cada tarjeta: número de cobros, % del total y saldo pendiente
    let cntEfectivo = 0, cntDigital = 0, porCobrar = 0;
    ordenesFiltradas.forEach(orden => {
        const cobrado = cobradoOrdenFinanzasAdmin(orden);
        if (cobrado > 0) {
            const m = normalizarAdmin(orden.metodo_pago);
            if (m.includes('tarjeta') || m.includes('transfer') || m.includes('digital')) cntDigital++; else cntEfectivo++;
        }
        if (!esOrdenFinalizada(orden) && !window.repairflowEstadoCancelado?.(orden.estatus)) porCobrar += Math.max(0, (Number(orden.costo) || 0) - cobrado);
    });
    const pct = v => total > 0 ? `${Math.round(v / total * 100)}% del total` : '0% del total';
    const cobros = n => `${n} cobro${n === 1 ? '' : 's'}`;
    poner('finanzasCntEfectivo', cobros(cntEfectivo));
    poner('finanzasPctEfectivo', pct(efectivo));
    poner('finanzasCntDigital', cobros(cntDigital));
    poner('finanzasPctDigital', pct(digital));
    poner('finanzasPorCobrar', fmt(porCobrar));
    poner('finLeyenda', textoFiltrosFinanzasAdmin());
    poner('finMostrando', `Mostrando: ${textoFiltrosFinanzasAdmin()} · ${ordenesConIngreso} movimiento(s)`);
    renderizarMovimientosFinancierosAdmin(ordenesFiltradas);
}

function renderizarMovimientosFinancierosAdmin(ordenes) {
    const tbody = document.getElementById('tablaMovimientosFinancierosAdmin');
    if (!tbody) return;
    const movimientos = (ordenes || []).map(orden => ({ orden, cobrado: cobradoOrdenFinanzasAdmin(orden) }))
        .filter(movimiento => movimiento.cobrado > 0)
        .sort((a, b) => String(b.orden.fecha || b.orden.created_at || '').localeCompare(String(a.orden.fecha || a.orden.created_at || '')));
    if (!movimientos.length) {
        document.getElementById('paginadorMovimientosFinancierosAdmin')?.replaceChildren();
        tbody.innerHTML = '<tr><td colspan="6" class="admin-empty">No hay movimientos con estos filtros. Prueba con un periodo más amplio.</td></tr>';
        return;
    }
    const visibles = window.repairflowPaginar('admin-financial-movements', movimientos, 5, 'paginadorMovimientosFinancierosAdmin', () => renderizarMovimientosFinancierosAdmin(ordenes));
    const dinero = v => `$${v.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    tbody.innerHTML = visibles.map(({ orden, cobrado }) => {
        const fecha = String(orden.fecha || orden.created_at || '').slice(0, 10);
        const fechaTexto = fecha ? new Date(`${fecha}T12:00:00`).toLocaleDateString('es-MX', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '—';
        const equipo = [orden.tipo_dispositivo, orden.equipo].filter(Boolean).join(' • ');
        const liquidada = esOrdenFinalizada(orden);
        const saldo = Math.max(0, (Number(orden.costo) || 0) - cobrado);
        return `<tr class="order-summary-row">
            <td class="mono-text">${fechaTexto}</td>
            <td><span class="folio-chip">#${escaparHTMLFinanzasAdmin(orden.folio)}</span></td>
            <td><strong>${escaparHTMLFinanzasAdmin(orden.cliente_nombre || 'Cliente')}</strong><small class="table-secondary-line">${escaparHTMLFinanzasAdmin(equipo || 'Equipo')}</small></td>
            <td>${escaparHTMLFinanzasAdmin(orden.metodo_pago || 'Efectivo')}</td>
            <td><span class="badge-tag ${liquidada ? 'tag-info' : 'tag-warning'}">${liquidada ? 'Liquidada' : 'Anticipo'}</span></td>
            <td><button type="button" class="btn-expand-row" data-open-label="Detalles" data-close-label="Ocultar" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i><span class="expand-label">Detalles</span></button></td>
        </tr>
        <tr class="order-detail-row" hidden>
            <td colspan="6"><div class="order-detail-grid fin-detalle-grid">
                <span><b>Total de la orden:</b> ${dinero(Number(orden.costo) || 0)}</span>
                <span><b>Cobrado:</b> ${dinero(cobrado)}</span>
                <span><b>Saldo pendiente:</b> ${dinero(saldo)}</span>
                <span><b>Estatus:</b> ${escaparHTMLFinanzasAdmin(orden.estatus || 'Recibido')}</span>
                <span><b>Técnico:</b> ${escaparHTMLFinanzasAdmin(orden.tecnico || 'Sin asignar')}</span>
            </div></td>
        </tr>`;
    }).join('');
}
function escaparHTMLFinanzasAdmin(valor) {
    return String(valor == null ? '' : valor).replace(/[&<>"']/g, caracter => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[caracter]));
}

function filasReporteFinancieroAdmin(ordenes) {
    return ordenes.map(orden => {
        const finalizada = esOrdenFinalizada(orden);
        const cobrado = finalizada
            ? Math.max(Number(orden.costo) || 0, Number(orden.anticipo) || 0)
            : (Number(orden.anticipo) || 0);
        return [
            String(orden.fecha || orden.created_at || '').slice(0, 10),
            orden.folio || '',
            orden.cliente_nombre || 'Cliente',
            orden.equipo || '',
            orden.tecnico || 'Sin asignar',
            orden.metodo_pago || 'Efectivo',
            Number(orden.costo) || 0,
            cobrado
        ];
    });
}

function abrirReporteFinanzasImprimible(titulo, subtitulo, encabezados, filas, resumenHTML = '') {
    const htmlSeguro = valor => escaparHTMLFinanzasAdmin(valor);
    const tabla = `<table><thead><tr>${encabezados.map(h => `<th>${htmlSeguro(h)}</th>`).join('')}</tr></thead><tbody>${
        filas.length
            ? filas.map(fila => `<tr>${fila.map(v => `<td>${htmlSeguro(v)}</td>`).join('')}</tr>`).join('')
            : `<tr><td colspan="${encabezados.length}">Sin registros para los filtros seleccionados.</td></tr>`
    }</tbody></table>`;
    const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${htmlSeguro(titulo)}</title><style>
        body{font-family:Arial,sans-serif;color:#0f172a;margin:24px;font-size:12px}h1{font-size:20px;margin:0 0 5px}p{color:#475569;margin:0 0 16px}.resumen{display:flex;gap:12px;flex-wrap:wrap;margin:12px 0}.resumen span{padding:9px 12px;border:1px solid #cbd5e1;border-radius:6px;font-weight:bold}table{width:100%;border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:7px;text-align:left}th{background:#eff6ff}tr:nth-child(even){background:#f8fafc}@media print{body{margin:10mm}}
        </style></head><body><h1>${htmlSeguro(titulo)}</h1><p>${htmlSeguro(subtitulo)} • Generado: ${htmlSeguro(new Date().toLocaleString('es-MX'))}</p>${resumenHTML ? `<div class="resumen">${resumenHTML}</div>` : ''}${tabla}</body></html>`;
    let frame = document.getElementById('repairflowFinancePrintFrame');
    if (!frame) {
        frame = document.createElement('iframe');
        frame.id = 'repairflowFinancePrintFrame';
        frame.setAttribute('aria-hidden', 'true');
        frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:900px;height:700px;border:0;opacity:0;pointer-events:none;';
        document.body.appendChild(frame);
    }
    const ventana = frame.contentWindow;
    ventana.document.open();
    ventana.document.write(html);
    ventana.document.close();
    setTimeout(() => {
        try { ventana.focus(); ventana.print(); }
        catch (_) { alert('No se pudo abrir la impresión del reporte.'); }
    }, 250);
}

async function specReporteFinancieroAdmin() {
    if (!cacheOrdenes.length) await cargarFinanzasDinamicas();
    const { lista, rango } = filtrarOrdenesFinanzasAdmin();
    const totales = calcularTotalesFinanzasAdmin(lista);
    // Igual que la tabla de la pantalla: solo órdenes con dinero cobrado en el periodo
    const filas = filasReporteFinancieroAdmin(lista).filter(fila => fila[7] > 0)
        .map(fila => [fila[0], `#${fila[1]}`, fila[2], fila[3], fila[4], fila[5], fila[6], fila[7], Math.max(0, fila[6] - fila[7])]);
    const ticket = filas.length ? totales.total / filas.length : 0;
    return {
        titulo: 'Reporte financiero',
        descripcion: 'Cobros registrados (anticipos y liquidaciones) dentro del periodo seleccionado en la pantalla Finanzas.',
        archivo: `RepairFlow_Finanzas_${rango.periodo || 'periodo'}`,
        filtros: [
            ['Periodo', window.RFReporte ? window.RFReporte.textoFiltro('finPeriodo') : rango.etiqueta],
            ['Método de pago', window.RFReporte ? window.RFReporte.textoFiltro('finMetodo') : 'Todos'],
            ['Tipo de cobro', window.RFReporte ? window.RFReporte.textoFiltro('finTipo') : 'Todos'],
            ['Técnico', document.getElementById('finTecnico')?.value.trim() || 'Todos los técnicos'],
            ...[['Folio (empieza con)', 'finFolio'], ['Cliente', 'finCliente'], ['Equipo', 'finEquipo']]
                .map(([etq, id]) => [etq, document.getElementById(id)?.value.trim() || ''])
                .filter(([, v]) => v),
            ['Desde', rango.desde ? new Date(`${rango.desde}T12:00:00`).toLocaleDateString('es-MX') : 'Inicio'],
            ['Hasta', rango.hasta ? new Date(`${rango.hasta}T12:00:00`).toLocaleDateString('es-MX') : 'Hoy']
        ],
        resumen: [
            { etiqueta: 'Total cobrado', valor: totales.total, tipo: 'moneda' },
            { etiqueta: 'Efectivo', valor: totales.efectivo, tipo: 'moneda' },
            { etiqueta: 'Tarjeta / transferencia', valor: totales.digital, tipo: 'moneda' },
            { etiqueta: 'Órdenes con cobro', valor: totales.ordenesConIngreso, tipo: 'numero' },
            { etiqueta: 'Ticket promedio', valor: ticket, tipo: 'moneda' },
            { etiqueta: 'Saldo por cobrar', valor: filas.reduce((s, f) => s + f[8], 0), tipo: 'moneda' }
        ],
        columnas: [
            { titulo: 'Fecha', tipo: 'fecha', ancho: 12 },
            { titulo: 'Folio', tipo: 'texto', ancho: 11 },
            { titulo: 'Cliente', tipo: 'texto', ancho: 26 },
            { titulo: 'Equipo', tipo: 'texto', ancho: 22 },
            { titulo: 'Técnico', tipo: 'texto', ancho: 20 },
            { titulo: 'Método de pago', tipo: 'texto', ancho: 16 },
            { titulo: 'Cotizado', tipo: 'moneda', ancho: 14, total: true },
            { titulo: 'Cobrado', tipo: 'moneda', ancho: 14, total: true },
            { titulo: 'Saldo', tipo: 'moneda', ancho: 13, total: true }
        ],
        filas,
        agruparPor: 5
    };
}

// Reporte general del Resumen: mismo formato formal que Finanzas (reportes.js)
function specReporteGeneralAdmin() {
    const periodo = document.getElementById('filtroOrdenesPeriodo')?.value || PERIODO_ORDENES_DEFAULT;
    // El reporte usa exactamente los filtros de la tabla de órdenes del Resumen
    const tecnicoFiltro = '';
    const tecnicoTexto = document.getElementById('filtroOrdenesTecnico')?.value || 'Todos los técnicos';
    const periodoTexto = window.RFReporte ? window.RFReporte.textoFiltro('filtroOrdenesPeriodo') : periodo;
    const ordenes = obtenerOrdenesFiltradasPanelAdmin();
    const fin = calcularTotalesFinanzasAdmin(ordenes);
    const cobradoDe = o => (esOrdenFinalizada(o) ? Math.max(Number(o.costo) || 0, Number(o.anticipo) || 0) : (Number(o.anticipo) || 0));
    const cotizado = ordenes.reduce((s, o) => s + (Number(o.costo) || 0), 0);
    const valorFiltro = id => document.getElementById(id)?.value?.trim() || '';
    const filtros = [['Periodo', periodoTexto], ['Técnico', tecnicoTexto]];
    if (valorFiltro('filtroOrdenesFolio')) filtros.push(['Folio (empieza con)', valorFiltro('filtroOrdenesFolio')]);
    if (valorFiltro('filtroOrdenesCliente')) filtros.push(['Cliente', valorFiltro('filtroOrdenesCliente')]);
    if (valorFiltro('filtroOrdenesDispositivo')) filtros.push(['Equipo', valorFiltro('filtroOrdenesDispositivo')]);
    if (textoCostoFiltroAdmin()) filtros.push(['Costo', textoCostoFiltroAdmin()]);
    if (valorFiltro('filtroOrdenesEstatus')) filtros.push(['Estatus', window.RFReporte ? window.RFReporte.textoFiltro('filtroOrdenesEstatus') : valorFiltro('filtroOrdenesEstatus')]);
    // Si el reporte es de un solo técnico no hacen falta las pestañas por técnico ni de personal
    const unTecnicoElegido = Boolean(tecnicoFiltro || valorFiltro('filtroOrdenesTecnico'));
    const variosTecnicos = !unTecnicoElegido && new Set(ordenes.map(o => normalizarAdmin(o.tecnico || 'Sin asignar'))).size > 1;
    const filas = ordenes.map(o => {
        const cobrado = cobradoDe(o);
        return [String(o.fecha || o.created_at || '').slice(0, 10), `#${o.folio || ''}`, o.cliente_nombre || 'Cliente',
            [o.tipo_dispositivo, o.equipo].filter(Boolean).join(' • ') || 'Equipo', o.tecnico || 'Sin asignar', o.estatus || 'Recibido',
            Number(o.costo) || 0, cobrado, Math.max(0, (Number(o.costo) || 0) - cobrado)];
    });
    return {
        titulo: 'Reporte general del taller',
        descripcion: 'Órdenes, cobros y desempeño del personal según el periodo y los filtros elegidos en el Resumen.',
        archivo: `RepairFlow_Reporte_General_${periodo}`,
        filtros,
        resumen: [
            { etiqueta: 'Órdenes', valor: ordenes.length, tipo: 'numero' },
            { etiqueta: 'Cotizado', valor: cotizado, tipo: 'moneda' },
            { etiqueta: 'Total cobrado', valor: fin.total, tipo: 'moneda' },
            { etiqueta: 'Saldo por cobrar', valor: Math.max(0, cotizado - fin.total), tipo: 'moneda' },
            { etiqueta: 'Efectivo', valor: fin.efectivo, tipo: 'moneda' },
            { etiqueta: 'Tarjeta / transferencia', valor: fin.digital, tipo: 'moneda' }
        ],
        columnas: [
            { titulo: 'Fecha', tipo: 'fecha', ancho: 12 },
            { titulo: 'Folio', tipo: 'texto', ancho: 11 },
            { titulo: 'Cliente', tipo: 'texto', ancho: 26 },
            { titulo: 'Equipo', tipo: 'texto', ancho: 24 },
            { titulo: 'Técnico', tipo: 'texto', ancho: 20 },
            { titulo: 'Estatus', tipo: 'texto', ancho: 15 },
            { titulo: 'Cotizado', tipo: 'moneda', ancho: 14, total: true },
            { titulo: 'Cobrado', tipo: 'moneda', ancho: 14, total: true },
            { titulo: 'Saldo', tipo: 'moneda', ancho: 13, total: true }
        ],
        filas,
        agruparPor: variosTecnicos ? 4 : undefined,
        hojasExtra: !variosTecnicos ? [] : [
            {
                nombre: 'Personal',
                titulo: 'Desempeño del personal',
                columnas: [
                    { titulo: 'Técnico / ingeniero', tipo: 'texto', ancho: 28 }, { titulo: 'Rol', tipo: 'texto', ancho: 13 },
                    { titulo: 'Asignadas', tipo: 'numero', ancho: 11, total: true }, { titulo: 'Finalizadas', tipo: 'numero', ancho: 11, total: true },
                    { titulo: 'En proceso', tipo: 'numero', ancho: 11, total: true }, { titulo: 'Cobrado', tipo: 'moneda', ancho: 14, total: true },
                    { titulo: 'Efectividad', tipo: 'porcentaje', ancho: 12 }
                ],
                filas: calcularEstadisticasIngenieros(ordenes).filter(i => i.asignadas > 0)
                    .map(i => [i.nombre, i.rol, i.asignadas, i.finalizadas, i.enProceso, i.ingresos, i.efectividad / 100])
            }
        ]
    };
}

async function imprimirReporteGeneralAdmin() {
    if (!window.RFReporte) return alert('No se cargó el generador de reportes.');
    window.RFReporte.pdf(specReporteGeneralAdmin());
}
async function imprimirReporteFinancieroAdmin() {
    if (!window.RFReporte) return alert('No se cargó el generador de reportes.');
    window.RFReporte.pdf(await specReporteFinancieroAdmin());
}

async function exportarFinanzasExcelAdmin() {
    if (!window.RFReporte) return alert('No se cargó el generador de reportes.');
    window.RFReporte.excel(await specReporteFinancieroAdmin());
}

function inicializarFiltrosFinanzasAdmin() {
    const recalcular = () => { window.repairflowResetPagina?.('admin-financial-movements'); refrescarFinanzasLocalAdmin(); };
    ['finMetodo', 'finTipo'].forEach(id => document.getElementById(id)?.addEventListener('change', recalcular));
    // Folio, cliente, equipo y técnico: igual que en el Resumen (los tres últimos con lista y búsqueda)
    if (window.RFCombo) {
        window.RFCombo.attach(document.getElementById('finCliente'), opcionesClientesOrdenesAdmin);
        window.RFCombo.attach(document.getElementById('finEquipo'), opcionesEquiposOrdenesAdmin);
        window.RFCombo.attach(document.getElementById('finTecnico'), opcionesTecnicosOrdenesAdmin);
    }
    ['finFolio', 'finCliente', 'finEquipo', 'finTecnico'].forEach(id => document.getElementById(id)?.addEventListener('input', recalcular));
    const popFecha = document.getElementById('popFechaFin');
    inicializarFiltroFechaAdmin(popFecha, recalcular);
    document.getElementById('btnLimpiarFiltrosFinanzas')?.addEventListener('click', () => {
        ['finMetodo', 'finTipo', 'finFolio', 'finCliente', 'finEquipo', 'finTecnico'].forEach(id => {
            const el = document.getElementById(id);
            if (el) { el.value = ''; el.rfComboSync?.(); }
        });
        limpiarFiltroFechaAdmin(popFecha);
        recalcular();
    });
    document.getElementById('btnReporteFinanciero')?.addEventListener('click', imprimirReporteFinancieroAdmin);
    document.getElementById('btnExportarExcelFinanzas')?.addEventListener('click', exportarFinanzasExcelAdmin);
}

function inicializarFormularioConfig() {
    const formConfig = document.getElementById('formConfigTaller');
    if (!formConfig) return;

    formConfig.addEventListener('submit', (e) => {
        e.preventDefault();
        alert('Configuración y datos del taller actualizados correctamente.');
    });
}

// =========================================================
// SISTEMA DE REPORTES EJECUTIVOS (B/N FORMAL) Y EXCEL DETALLADO
// =========================================================
function inicializarSistemaReportesYExcel() {
    const btnAbrirReporte = document.getElementById('btnAbrirReporteEjecutivo');
    const btnCerrarReporte = document.getElementById('btnCerrarModalReporte');
    const modalReporte = document.getElementById('modalReporteEjecutivo');
    const selectPeriodo = document.getElementById('filtroPeriodoReporte');

    const btnExcelDesdeReporte = document.getElementById('btnDescargarExcelDesdeReporte');
    const selectTecnico = document.getElementById('filtroTecnicoReporteEjecutivo');
    const opcionesReporte = document.getElementById('opcionesReporteGeneralAdmin');
    let panelPreparado = false;

    if (btnAbrirReporte) {
        btnAbrirReporte.addEventListener('click', async () => {
            if (!opcionesReporte) return;
            opcionesReporte.hidden = !opcionesReporte.hidden;
            btnAbrirReporte.setAttribute('aria-expanded', String(!opcionesReporte.hidden));
            btnAbrirReporte.innerHTML = opcionesReporte.hidden
                ? '<i class="fa-solid fa-file-lines"></i> Generar reporte general'
                : '<i class="fa-solid fa-chevron-up"></i> Ocultar opciones';
            if (!opcionesReporte.hidden && !panelPreparado) {
                btnAbrirReporte.disabled = true;
                try {
                    await abrirModalReporteEjecutivo('', false);
                    panelPreparado = true;
                } finally {
                    btnAbrirReporte.disabled = false;
                }
            }
        });
    }

    if (btnCerrarReporte && modalReporte) {
        btnCerrarReporte.addEventListener('click', () => {
            modalReporte.style.display = 'none';
        });
    }

    if (selectPeriodo) {
        selectPeriodo.addEventListener('change', () => {
            if (selectPeriodo.value) renderizarDatosReporteEjecutivo(selectPeriodo.value);
        });
    }

    if (selectTecnico) {
        selectTecnico.addEventListener('change', () => {
            if (selectPeriodo?.value) renderizarDatosReporteEjecutivo(selectPeriodo.value);
        });
    }

    const dispararDescargaExcel = async () => {
        const periodo = 'todo';
        if (window.RFReporte) window.RFReporte.excel(specReporteGeneralAdmin());
        else await generarYDescargarExcelProfesional(periodo);
    };

    if (btnExcelDesdeReporte) btnExcelDesdeReporte.addEventListener('click', dispararDescargaExcel);
    document.getElementById('btnImprimirReportePreview')?.addEventListener('click', imprimirReporteGeneralAdmin);
}

async function cargarBitacoraActividades() {
    if (typeof supabaseClient === 'undefined') return [];
    const { data, error } = await supabaseClient
        .from('historial_orden')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);
    cacheActividades = (!error && data) ? data : [];
    return cacheActividades;
}

function filtrarPorPeriodo(lista, campoFecha, periodo, rango) {
    const limites = rangoFechasPeriodoAdmin(periodo, rango);
    if (!limites) return lista;
    const { desde, hasta } = limites;
    return lista.filter(item => {
        const raw = item[campoFecha];
        if (!raw) return false;
        const fechaISO = String(raw).slice(0, 10);
        return fechaISO >= desde && fechaISO <= hasta;
    });
}

// Fechas límite (AAAA-MM-DD) de un periodo; null = sin filtro de fecha (todo el historial)
function rangoFechasPeriodoAdmin(periodo, rango) {
    if (periodo === 'todo') return null;
    const ahora = new Date();
    const hoyStr = fechaLocalISOAdmin(ahora);
    let desde = '';
    let hasta = hoyStr;
    if (periodo === 'rango') {
        desde = rango?.desde || '0000-01-01';
        hasta = rango?.hasta || '9999-12-31';
    } else if (periodo === 'hoy') {
        desde = hoyStr;
    } else if (periodo === 'ayer') {
        desde = hasta = fechaLocalISOAdmin(new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 1, 12));
    } else if (periodo === 'semana_actual') {
        // Semana de lunes a hoy
        const dia = (ahora.getDay() + 6) % 7;
        desde = fechaLocalISOAdmin(new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - dia, 12));
    } else if (periodo === 'mes_pasado') {
        desde = fechaLocalISOAdmin(new Date(ahora.getFullYear(), ahora.getMonth() - 1, 1, 12));
        hasta = fechaLocalISOAdmin(new Date(ahora.getFullYear(), ahora.getMonth(), 0, 12));
    } else if (periodo === 'semana') {
        const inicio = new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 6, 12);
        desde = fechaLocalISOAdmin(inicio);
    } else if (periodo === 'dias30') {
        desde = fechaLocalISOAdmin(new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - 29, 12));
    } else if (periodo === 'mes') {
        desde = fechaLocalISOAdmin(new Date(ahora.getFullYear(), ahora.getMonth(), 1, 12));
    } else if (periodo === 'anio') {
        desde = fechaLocalISOAdmin(new Date(ahora.getFullYear(), 0, 1, 12));
    } else {
        return null;
    }
    return { desde, hasta };
}

async function abrirModalReporteEjecutivo(tecnicoInicial = '', mostrarModal = true) {
    const modal = document.getElementById('modalReporteEjecutivo');
    const fechaLabel = document.getElementById('reporteFechaGeneracion');
    const periodoSelect = document.getElementById('filtroPeriodoReporte');
    const tecnicoSelect = document.getElementById('filtroTecnicoReporteEjecutivo');
    const preview = document.getElementById('reportePreviewContenedor');
    const placeholder = document.getElementById('reportePreviewVacio');
    const btnExcel = document.getElementById('btnDescargarExcelDesdeReporte');
    const btnImprimir = document.getElementById('btnImprimirReportePreview');
    const ahoraTexto = new Date().toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' });

    if (fechaLabel) fechaLabel.textContent = `Generado el ${ahoraTexto}`;
    if (document.getElementById('printFechaTexto')) document.getElementById('printFechaTexto').textContent = ahoraTexto;
    if (document.getElementById('printUsuarioTexto')) {
        document.getElementById('printUsuarioTexto').textContent = localStorage.getItem('userName') || 'Administración General';
    }

    const nombreTaller = document.getElementById('cfg-nombre')?.value || 'RepairFlow Taller Central';
    const rfcTaller = document.getElementById('cfg-rfc')?.value || 'DPR240315XX1';
    const telTaller = document.getElementById('cfg-telefono')?.value || '+52 (664) 123-4567';
    if (document.getElementById('printEmpresaInfo')) {
        document.getElementById('printEmpresaInfo').textContent = `${nombreTaller} • RFC: ${rfcTaller} • Tel: ${telTaller}`;
    }

    if (periodoSelect) periodoSelect.value = tecnicoInicial ? 'todo' : '';
    if (tecnicoSelect) tecnicoSelect.value = '';
    if (preview) preview.style.display = 'none';
    if (placeholder) placeholder.style.display = 'block';
    if (modal) modal.style.display = mostrarModal ? 'flex' : 'none';
    const resumenInline = document.getElementById('textoResumenReporteInline');
    if (resumenInline) resumenInline.textContent = 'Selecciona un periodo para habilitar las descargas.';

    await cargarPanelGeneralAdmin();
    await cargarInventarioCompleto();
    await cargarTecnicosTaller();
    await cargarFinanzasDinamicas();
    await cargarBitacoraActividades();

    if (tecnicoSelect) {
        const nombres = new Set([
            ...cacheTecnicos.map(tecnico => tecnico.nombre).filter(Boolean),
            ...cacheOrdenes.map(orden => orden.tecnico).filter(nombre => nombre && normalizarAdmin(nombre) !== 'sin asignar')
        ]);
        tecnicoSelect.innerHTML = '<option value="">Todos los técnicos</option>' +
            [...nombres].sort((a, b) => a.localeCompare(b, 'es')).map(nombre => {
                const nombreSeguro = String(nombre).replace(/[&<>"']/g, caracter => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[caracter]));
                return `<option value="${nombreSeguro}">${nombreSeguro}</option>`;
            }).join('');
        if (tecnicoInicial) tecnicoSelect.value = tecnicoInicial;
    }

    if (tecnicoInicial && periodoSelect?.value) renderizarDatosReporteEjecutivo(periodoSelect.value);
}

function calcularEstadisticasIngenieros(ordenesFiltradas) {
    const mapa = {};

    cacheTecnicos.forEach(t => {
        const esIng = (t.rol || '').toLowerCase().includes('ingeniero');
        mapa[t.nombre.toLowerCase()] = {
            nombre: t.nombre,
            rol: esIng ? 'Ingeniero' : 'Técnico',
            asignadas: 0,
            finalizadas: 0,
            enProceso: 0,
            ingresos: 0,
            efectividad: 0
        };
    });

    ordenesFiltradas.forEach(o => {
        const tecRaw = (o.tecnico || '').trim();
        if (!tecRaw || tecRaw.toLowerCase() === 'sin asignar') return;

        const keyMatch = Object.keys(mapa).find(k => tecRaw.toLowerCase().includes(k));
        const key = keyMatch || tecRaw.toLowerCase();

        if (!mapa[key]) {
            mapa[key] = {
                nombre: tecRaw,
                rol: tecRaw.startsWith('Ing.') ? 'Ingeniero' : 'Técnico',
                asignadas: 0,
                finalizadas: 0,
                enProceso: 0,
                ingresos: 0,
                efectividad: 0
            };
        }

        const fin = esOrdenFinalizada(o);
        const monto = fin ? Math.max(Number(o.costo) || 0, Number(o.anticipo) || 0) : (Number(o.anticipo) || 0);

        mapa[key].asignadas++;
        if (fin) mapa[key].finalizadas++;
        else mapa[key].enProceso++;
        mapa[key].ingresos += monto;
    });

    const ranking = Object.values(mapa).map(item => {
        item.efectividad = item.asignadas > 0 ? Math.round((item.finalizadas / item.asignadas) * 100) : 0;
        return item;
    });

    ranking.sort((a, b) => (b.efectividad - a.efectividad) || (b.finalizadas - a.finalizadas) || (b.ingresos - a.ingresos));
    return ranking;
}

function renderizarDatosReporteEjecutivo(periodo) {
    const dineroPreview = valor => `$${(Number(valor) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const tecnicoFiltro = normalizarAdmin(document.getElementById('filtroTecnicoReporteEjecutivo')?.value || '');
    const tecnicoTexto = document.getElementById('filtroTecnicoReporteEjecutivo')?.selectedOptions[0]?.textContent || '';
    const etiquetaPeriodoBase = {
        todo: 'Histórico Completo',
        hoy: 'Diario (Hoy)',
        semana: 'Semanal (Últimos 7 días)',
        mes: 'Mensual (Este mes)',
        anio: 'Anual (Este año)'
    }[periodo] || 'Histórico Completo';
    const filtrosTablaTexto = [
        document.getElementById('filtroOrdenesFolio')?.value.trim() ? `Folio ${document.getElementById('filtroOrdenesFolio').value.trim()}` : '',
        document.getElementById('filtroOrdenesDispositivo')?.value.trim() ? `Dispositivo ${document.getElementById('filtroOrdenesDispositivo').value.trim()}` : '',
        document.getElementById('filtroOrdenesTecnico')?.value ? `Técnico ${document.getElementById('filtroOrdenesTecnico').value}` : '',
        document.getElementById('filtroOrdenesEstatus')?.value ? `Estatus ${document.getElementById('filtroOrdenesEstatus').selectedOptions[0]?.textContent || ''}` : ''
    ].filter(Boolean);
    const etiquetaPeriodo = [etiquetaPeriodoBase, ...filtrosTablaTexto, ...(tecnicoFiltro ? [`Técnico del reporte ${tecnicoTexto}`] : [])].join(' · ');
    const ordenesPorPeriodo = filtrarOrdenesPorFiltrosTablaAdmin(filtrarPorPeriodo(cacheOrdenes, 'fecha', periodo));
    const ordenes = tecnicoFiltro
        ? ordenesPorPeriodo.filter(orden => normalizarAdmin(orden.tecnico).includes(tecnicoFiltro))
        : ordenesPorPeriodo;
    const actividades = filtrarPorPeriodo(cacheActividades, 'created_at', periodo);

    const preview = document.getElementById('reportePreviewContenedor');
    const placeholder = document.getElementById('reportePreviewVacio');
    if (preview) preview.style.display = 'block';
    if (placeholder) placeholder.style.display = 'none';
    const btnDescargar = document.getElementById('btnDescargarExcelDesdeReporte');
    const btnImprimirPreview = document.getElementById('btnImprimirReportePreview');
    if (btnDescargar) btnDescargar.disabled = false;
    if (btnImprimirPreview) btnImprimirPreview.disabled = false;

    if (document.getElementById('printPeriodoTexto')) {
        document.getElementById('printPeriodoTexto').textContent = etiquetaPeriodo;
    }

    // 1. KPIs Financieros y Operativos
    const finanzasPeriodo = calcularTotalesFinanzasAdmin(ordenes);
    const efectivo = finanzasPeriodo.efectivo;
    const digital = finanzasPeriodo.digital;
    const montoCotizadoTotal = ordenes.reduce((total, orden) => total + (Number(orden.costo) || 0), 0);
    const totalIngresos = finanzasPeriodo.total;
    const saldoPorCobrar = Math.max(montoCotizadoTotal - totalIngresos, 0);
    const rankingIng = calcularEstadisticasIngenieros(ordenes);
    const topIng = rankingIng.length > 0 ? rankingIng[0] : null;

    const valorInv = cacheRefacciones.reduce((acc, r) => acc + ((Number(r.precio_compra) || 0) * (Number(r.stock) || 0)), 0);
    const valorVentaInv = cacheRefacciones.reduce((acc, r) => acc + ((Number(r.precio_venta) || 0) * (Number(r.stock) || 0)), 0);
    const bajoStockCount = cacheRefacciones.filter(r => (Number(r.stock) || 0) <= 3).length;

    const resumenInline = document.getElementById('textoResumenReporteInline');
    if (resumenInline) {
        resumenInline.textContent = `${ordenes.length} órdenes · ${dineroPreview(totalIngresos)} cobrados · ${dineroPreview(saldoPorCobrar)} pendientes · ${etiquetaPeriodo}`;
    }

    document.getElementById('repIngresosTotales').textContent = `$${totalIngresos.toLocaleString('es-MX', { minimumFractionDigits: 2 })}`;
    document.getElementById('repDesglosePagos').textContent = `Efectivo: $${efectivo.toFixed(2)} | Digital: $${digital.toFixed(2)}`;
    if (topIng && topIng.asignadas > 0) {
        document.getElementById('repTopIngeniero').textContent = topIng.nombre;
        document.getElementById('repTopIngenieroDetalle').textContent = `${topIng.finalizadas} orden(es) finalizadas`;
    } else {
        document.getElementById('repTopIngeniero').textContent = 'Sin asignaciones';
        document.getElementById('repTopIngenieroDetalle').textContent = '0 equipos registrados';
    }

    document.getElementById('repValorInventario').textContent = `$${valorInv.toLocaleString('es-MX', { minimumFractionDigits: 2 })}`;
    document.getElementById('repAlertasStockDetalle').textContent = `${bajoStockCount} refacción(es) en stock crítico`;

    // 2. Redacción Narrativa Ejecutiva Formal
    const boxNarrativa = document.getElementById('reporteResumenNarrativo');
    if (boxNarrativa) {
        const tecnicoResumen = tecnicoFiltro ? ` · Técnico: <strong>${tecnicoTexto}</strong>` : '';
        boxNarrativa.innerHTML = `
            <strong>Vista previa · ${etiquetaPeriodo}${tecnicoResumen}</strong>
            <p>Se encontraron <strong>${ordenes.length} órdenes</strong> con <strong>${dineroPreview(totalIngresos)} cobrados</strong> y <strong>${dineroPreview(saldoPorCobrar)} pendientes</strong> en el periodo.</p>
            <p>Inventario actual: <strong>${dineroPreview(valorInv)}</strong> a costo de compra · <strong>${bajoStockCount}</strong> refacciones con stock bajo.</p>
        `;
    }

    // 3. Tabla Ranking de Ingenieros
    const tbodyIng = document.getElementById('tablaReporteIngenieros');
    if (tbodyIng) {
        tbodyIng.innerHTML = rankingIng.length === 0
            ? '<tr><td colspan="7" style="text-align:center;color:#64748b;padding:14px;">Sin datos de ingenieros en este periodo.</td></tr>'
            : rankingIng.map((ing, idx) => `
                <tr>
                    <td style="font-weight:700; color:#0f172a;">${idx === 0 && ing.asignadas > 0 ? '★ ' : ''}${ing.nombre}</td>
                    <td>${ing.rol}</td>
                    <td class="mono-text">${ing.asignadas}</td>
                    <td class="mono-text" style="color:#15803d; font-weight:700;">${ing.finalizadas}</td>
                    <td class="mono-text">${ing.enProceso}</td>
                    <td class="mono-text">$${ing.ingresos.toFixed(2)}</td>
                    <td><span class="status ${ing.efectividad >= 70 ? 'status-ready' : 'status-process'}">${ing.efectividad}%</span></td>
                </tr>
            `).join('');
    }

    // Tabla Stock Crítico
    const tbodyStock = document.getElementById('tablaReporteStock');
    if (tbodyStock) {
        const criticos = cacheRefacciones.filter(r => (Number(r.stock) || 0) <= 5);
        tbodyStock.innerHTML = criticos.length === 0
            ? '<tr><td colspan="4" style="text-align:center;color:#64748b;padding:14px;">Todo el inventario cuenta con stock óptimo.</td></tr>'
            : criticos.slice(0, 10).map(r => `
                <tr>
                    <td><span class="folio-chip">${r.sku || 'N/A'}</span></td>
                    <td>${r.nombre}</td>
                    <td class="mono-text" style="color:${r.stock <= 3 ? '#dc2626' : '#0f172a'}; font-weight:700;">${r.stock} pzas</td>
                    <td class="mono-text">$${((Number(r.precio_compra) || 0) * (Number(r.stock) || 0)).toFixed(2)}</td>
                </tr>
            `).join('');
    }

    // 6. Tabla Detalle de Órdenes del Periodo
    const tbodyOrdenesDet = document.getElementById('tablaReporteOrdenesDetalle');
    if (tbodyOrdenesDet) {
        tbodyOrdenesDet.innerHTML = ordenes.length === 0
            ? '<tr><td colspan="8" style="text-align:center;color:#64748b;padding:14px;">No hay órdenes en este periodo.</td></tr>'
            : ordenes.map(o => `
                <tr>
                    <td><span class="folio-chip">#${o.folio}</span></td>
                    <td class="mono-text">${o.fecha || '-'}</td>
                    <td>${o.cliente_nombre || 'Sin nombre'}</td>
                    <td style="font-weight:600;">${o.equipo}</td>
                    <td>${o.tecnico || 'Sin asignar'}</td>
                    <td class="mono-text">$${(Number(o.anticipo) || 0).toFixed(2)}</td>
                    <td class="mono-text">$${(Number(o.costo) || 0).toFixed(2)}</td>
                    <td><span class="status ${esOrdenFinalizada(o) ? 'status-ready' : 'status-process'}">${o.estatus || 'En Proceso'}</span></td>
                </tr>
            `).join('');
    }

    // 7. Tabla Bitácora de Actividades
    const tbodyAct = document.getElementById('tablaReporteActividades');
    if (tbodyAct) {
        tbodyAct.innerHTML = actividades.length === 0
            ? '<tr><td colspan="5" style="text-align:center;color:#64748b;padding:14px;">No hay actividades registradas en este periodo.</td></tr>'
            : actividades.slice(0, 35).map(a => `
                <tr>
                    <td class="mono-text">${new Date(a.created_at).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}</td>
                    <td><span class="folio-chip">#${a.folio}</span></td>
                    <td style="font-weight:600;">${a.usuario}</td>
                    <td><strong>${a.accion}</strong></td>
                    <td>${a.detalle || '-'}</td>
                </tr>
            `).join('');
    }

    // 8. Renderizar Gráficas con Chart.js
}

function renderizarGraficasReporte(ordenes, rankingIng) {
    if (typeof Chart === 'undefined') return;

    const ingresosPorFecha = {};
    ordenes.forEach(o => {
        const f = o.fecha || 'Sin fecha';
        const fin = esOrdenFinalizada(o);
        const monto = fin ? Math.max(Number(o.costo) || 0, Number(o.anticipo) || 0) : (Number(o.anticipo) || 0);
        ingresosPorFecha[f] = (ingresosPorFecha[f] || 0) + monto;
    });

    const fechasOrdenadas = Object.keys(ingresosPorFecha).sort();
    const valoresIngresos = fechasOrdenadas.map(f => ingresosPorFecha[f]);

    const ctxIng = document.getElementById('graficaIngresosReporte');
    if (ctxIng) {
        if (chartIngresosInstancia) chartIngresosInstancia.destroy();
        chartIngresosInstancia = new Chart(ctxIng, {
            type: 'bar',
            data: {
                labels: fechasOrdenadas.length > 0 ? fechasOrdenadas : ['Sin datos'],
                datasets: [{
                    label: 'Ingresos ($ MXN)',
                    data: valoresIngresos.length > 0 ? valoresIngresos : [0],
                    backgroundColor: '#1e40af',
                    borderRadius: 6
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: {
                    y: { beginAtZero: true, grid: { color: '#f1f5f9' } },
                    x: { grid: { display: false } }
                }
            }
        });
    }

    const ctxEng = document.getElementById('graficaIngenierosReporte');
    if (ctxEng) {
        if (chartIngenierosInstancia) chartIngenierosInstancia.destroy();
        chartIngenierosInstancia = new Chart(ctxEng, {
            type: 'bar',
            data: {
                labels: rankingIng.length > 0 ? rankingIng.map(i => i.nombre) : ['Sin técnicos'],
                datasets: [
                    {
                        label: 'Finalizadas',
                        data: rankingIng.map(i => i.finalizadas),
                        backgroundColor: '#16a34a',
                        borderRadius: 5
                    },
                    {
                        label: 'En Proceso',
                        data: rankingIng.map(i => i.enProceso),
                        backgroundColor: '#3b82f6',
                        borderRadius: 5
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } } },
                scales: {
                    y: { beginAtZero: true, ticks: { stepSize: 1 }, grid: { color: '#f1f5f9' } },
                    x: { grid: { display: false } }
                }
            }
        });
    }
}

// =========================================================
// GENERACIÓN DE EXCEL PROFESIONAL DETALLADO (.XLSX)
// =========================================================
async function generarYDescargarExcelProfesional(periodo = 'todo') {
    if (typeof XLSX === 'undefined') {
        alert('La librería de Excel aún se está cargando. Intenta nuevamente en un segundo.');
        return;
    }

    await cargarPanelGeneralAdmin();
    await cargarInventarioCompleto();
    await cargarTecnicosTaller();
    await cargarFinanzasDinamicas();
    await cargarBitacoraActividades();

    const tecnicoFiltro = normalizarAdmin(document.getElementById('filtroTecnicoReporteEjecutivo')?.value || '');
    const ordenesPeriodo = filtrarOrdenesPorFiltrosTablaAdmin(filtrarPorPeriodo(cacheOrdenes, 'fecha', periodo));
    const ordenes = tecnicoFiltro
        ? ordenesPeriodo.filter(orden => normalizarAdmin(orden.tecnico).includes(tecnicoFiltro))
        : ordenesPeriodo;
    const actividades = filtrarPorPeriodo(cacheActividades, 'created_at', periodo);
    const rankingIng = calcularEstadisticasIngenieros(ordenes);

    const estiloTitulo = {
        font: { name: 'Calibri', sz: 15, bold: true, color: { rgb: 'FFFFFF' } },
        fill: { fgColor: { rgb: '0F172A' } },
        alignment: { horizontal: 'left', vertical: 'center' }
    };
    const estiloSubtitulo = {
        font: { name: 'Calibri', sz: 10, italic: true, color: { rgb: '1E3A8A' } },
        fill: { fgColor: { rgb: 'EFF6FF' } },
        alignment: { horizontal: 'left', vertical: 'center' },
        border: { bottom: { style: 'thin', color: { rgb: 'BFDBFE' } } }
    };
    const estiloHeader = {
        font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: 'FFFFFF' } },
        fill: { fgColor: { rgb: '1E3A8A' } },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
        border: {
            top: { style: 'thin', color: { rgb: '0F172A' } },
            bottom: { style: 'medium', color: { rgb: '0F172A' } },
            left: { style: 'thin', color: { rgb: '3B82F6' } },
            right: { style: 'thin', color: { rgb: '3B82F6' } }
        }
    };
    const estiloCelda = {
        font: { name: 'Calibri', sz: 10, color: { rgb: '0F172A' } },
        alignment: { vertical: 'center', wrapText: true },
        border: {
            top: { style: 'thin', color: { rgb: 'CBD5E1' } },
            bottom: { style: 'thin', color: { rgb: 'CBD5E1' } },
            left: { style: 'thin', color: { rgb: 'CBD5E1' } },
            right: { style: 'thin', color: { rgb: 'CBD5E1' } }
        }
    };
    const estiloCeldaZebra = {
        ...estiloCelda,
        fill: { fgColor: { rgb: 'F8FAFC' } }
    };
    const estiloCentro = {
        ...estiloCelda,
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true }
    };
    const estiloCentroZebra = {
        ...estiloCeldaZebra,
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true }
    };
    const estiloCentroBold = {
        ...estiloCentro,
        font: { name: 'Calibri', sz: 10.5, bold: true, color: { rgb: '0F172A' } }
    };
    const estiloCentroBoldZebra = {
        ...estiloCentroZebra,
        font: { name: 'Calibri', sz: 10.5, bold: true, color: { rgb: '0F172A' } }
    };
    const estiloMoneda = {
        ...estiloCelda,
        numFmt: '$#,##0.00',
        alignment: { horizontal: 'right', vertical: 'center' }
    };
    const estiloMonedaZebra = {
        ...estiloCeldaZebra,
        numFmt: '$#,##0.00',
        alignment: { horizontal: 'right', vertical: 'center' }
    };
    const estiloMonedaCentro = {
        ...estiloCelda,
        font: { name: 'Calibri', sz: 10.5, bold: true, color: { rgb: '1E3A8A' } },
        numFmt: '$#,##0.00',
        alignment: { horizontal: 'center', vertical: 'center' }
    };
    const estiloMonedaCentroZebra = {
        ...estiloCeldaZebra,
        font: { name: 'Calibri', sz: 10.5, bold: true, color: { rgb: '1E3A8A' } },
        numFmt: '$#,##0.00',
        alignment: { horizontal: 'center', vertical: 'center' }
    };
    const estiloTotal = {
        font: { name: 'Calibri', sz: 11, bold: true, color: { rgb: '0F172A' } },
        fill: { fgColor: { rgb: 'DBEAFE' } },
        numFmt: '$#,##0.00',
        alignment: { horizontal: 'center', vertical: 'center' },
        border: {
            top: { style: 'medium', color: { rgb: '1E3A8A' } },
            bottom: { style: 'double', color: { rgb: '1E3A8A' } },
            left: { style: 'thin', color: { rgb: '93C5FD' } },
            right: { style: 'thin', color: { rgb: '93C5FD' } }
        }
    };

    function crearHojaEstilizada(tituloHoja, subtituloHoja, encabezados, filas, opts = {}) {
        const {
            columnasMoneda = [],
            columnasCentro = [],
            filaTotales = null,
            anchos = []
        } = opts;

        const aoa = [
            [tituloHoja],
            [subtituloHoja],
            [],
            encabezados,
            ...filas
        ];
        if (filaTotales) aoa.push(filaTotales);

        const ws = XLSX.utils.aoa_to_sheet(aoa);
        const totalCols = encabezados.length;

        ws['!merges'] = [
            { s: { r: 0, c: 0 }, e: { r: 0, c: Math.max(totalCols - 1, 1) } },
            { s: { r: 1, c: 0 }, e: { r: 1, c: Math.max(totalCols - 1, 1) } }
        ];

        for (let c = 0; c < totalCols; c++) {
            const ref0 = XLSX.utils.encode_cell({ r: 0, c });
            const ref1 = XLSX.utils.encode_cell({ r: 1, c });
            if (!ws[ref0]) ws[ref0] = { v: '' };
            if (!ws[ref1]) ws[ref1] = { v: '' };
            ws[ref0].s = estiloTitulo;
            ws[ref1].s = estiloSubtitulo;
        }

        for (let c = 0; c < totalCols; c++) {
            const refH = XLSX.utils.encode_cell({ r: 3, c });
            if (ws[refH]) ws[refH].s = estiloHeader;
        }

        const alturasFilas = [{ hpt: 30 }, { hpt: 22 }, { hpt: 10 }, { hpt: 26 }];

        filas.forEach((_, idx) => {
            const r = 4 + idx;
            const esPar = idx % 2 === 1;
            alturasFilas.push({ hpt: 22 });

            for (let c = 0; c < totalCols; c++) {
                const refC = XLSX.utils.encode_cell({ r, c });
                if (!ws[refC]) ws[refC] = { v: '' };

                if (columnasMoneda.includes(c) && columnasCentro.includes(c)) {
                    ws[refC].s = esPar ? estiloMonedaCentroZebra : estiloMonedaCentro;
                } else if (columnasMoneda.includes(c)) {
                    ws[refC].s = esPar ? estiloMonedaZebra : estiloMoneda;
                } else if (columnasCentro.includes(c)) {
                    ws[refC].s = esPar ? estiloCentroZebra : estiloCentro;
                } else {
                    ws[refC].s = esPar ? estiloCeldaZebra : estiloCelda;
                }
            }
        });

        if (filaTotales) {
            alturasFilas.push({ hpt: 25 });
            const rTot = 4 + filas.length;
            for (let c = 0; c < totalCols; c++) {
                const refT = XLSX.utils.encode_cell({ r: rTot, c });
                if (!ws[refT]) ws[refT] = { v: '' };
                ws[refT].s = estiloTotal;
            }
        }

        ws['!rows'] = alturasFilas;
        if (anchos.length > 0) {
            ws['!cols'] = anchos.map(wch => ({ wch }));
        }
        if (totalCols > 0) {
            ws['!autofilter'] = {
                ref: XLSX.utils.encode_range({
                    s: { r: 3, c: 0 },
                    e: { r: Math.max(3, 3 + filas.length), c: totalCols - 1 }
                })
            };
        }

        return ws;
    }

    const wb = XLSX.utils.book_new();
    const fechaGen = new Date().toLocaleString('es-MX');
    const usuarioEmisor = localStorage.getItem('userName') || 'Administración General';
    const nombreTaller = document.getElementById('cfg-nombre')?.value || 'RepairFlow Taller Central';
    const rfcTaller = document.getElementById('cfg-rfc')?.value || 'DPR240315XX1';

    const etiquetaPeriodoBase = {
        todo: 'Histórico Completo',
        hoy: 'Diario (Hoy)',
        semana: 'Semanal (Últimos 7 días)',
        mes: 'Mensual (Este mes)',
        anio: 'Anual (Este año)'
    }[periodo] || 'Histórico Completo';
    const nombreTecnicoFiltro = document.getElementById('filtroTecnicoReporteEjecutivo')?.selectedOptions[0]?.textContent || 'Todos los técnicos';
    const filtrosTablaTexto = [
        document.getElementById('filtroOrdenesFolio')?.value.trim() ? `Folio ${document.getElementById('filtroOrdenesFolio').value.trim()}` : '',
        document.getElementById('filtroOrdenesDispositivo')?.value.trim() ? `Dispositivo ${document.getElementById('filtroOrdenesDispositivo').value.trim()}` : '',
        document.getElementById('filtroOrdenesTecnico')?.value ? `Técnico ${document.getElementById('filtroOrdenesTecnico').value}` : '',
        document.getElementById('filtroOrdenesEstatus')?.value ? `Estatus ${document.getElementById('filtroOrdenesEstatus').selectedOptions[0]?.textContent || ''}` : ''
    ].filter(Boolean);
    const etiquetaPeriodo = [etiquetaPeriodoBase, ...filtrosTablaTexto, ...(tecnicoFiltro ? [`Técnico del reporte ${nombreTecnicoFiltro}`] : [])].join(' • ');

    // Cálculos detallados globales
    const totalOrdenes = ordenes.length;
    const finalizadas = ordenes.filter(o => esOrdenFinalizada(o)).length;
    const enProceso = totalOrdenes - finalizadas;
    const efectividad = totalOrdenes > 0 ? Math.round((finalizadas / totalOrdenes) * 100) : 0;

    const totalCotizado = ordenes.reduce((a, o) => a + (Number(o.costo) || 0), 0);
    const totalesPeriodo = calcularTotalesFinanzasAdmin(ordenes);
    const totalCobrado = totalesPeriodo.total;
    const saldoPorCobrar = Math.max(totalCotizado - totalCobrado, 0);
    const ticketPromedio = totalOrdenes > 0 ? (totalCotizado / totalOrdenes) : 0;

    const totalPiezasStock = cacheRefacciones.reduce((a, r) => a + (Number(r.stock) || 0), 0);
    const valorInventarioTotal = cacheRefacciones.reduce((acc, r) => acc + ((Number(r.precio_compra) || 0) * (Number(r.stock) || 0)), 0);
    const valorVentaInventario = cacheRefacciones.reduce((acc, r) => acc + ((Number(r.precio_venta) || 0) * (Number(r.stock) || 0)), 0);
    const utilidadProyectadaInv = Math.max(valorVentaInventario - valorInventarioTotal, 0);
    const skusCriticos = cacheRefacciones.filter(r => (Number(r.stock) || 0) <= 3).length;

    // HOJA 1: RESUMEN EJECUTIVO
    const filasResumen = [
        ['General', 'Periodo de Evaluación Analizado', etiquetaPeriodo, 'Periodo aplicado al reporte'],
        ['General', 'Técnico seleccionado', nombreTecnicoFiltro, 'Filtro aplicado a las órdenes y al rendimiento técnico'],
        ['General', 'Emitido por / Responsable', usuarioEmisor, `${nombreTaller} (RFC: ${rfcTaller})`],
        ['Finanzas', 'Efectivo cobrado', totalesPeriodo.efectivo, 'Pagos recibidos en efectivo'],
        ['Finanzas', 'Tarjeta / Transferencia', totalesPeriodo.digital, 'Pagos recibidos por medios digitales'],
        ['Finanzas', 'Ingreso Total Cobrado Acumulado', totalCobrado, 'Suma real recaudada en el periodo'],
        ['Finanzas', 'Monto Total Cotizado en Órdenes', totalCotizado, 'Valor comercial total de las órdenes registradas'],
        ['Finanzas', 'Saldo Pendiente por Liquidar en Taller', saldoPorCobrar, 'Remanente a cobrar contra entrega de equipos'],
        ['Finanzas', 'Ticket Promedio por Servicio', ticketPromedio, 'Ingreso promedio estimado por orden de reparación'],
        ['Operaciones', 'Total de Órdenes Registradas', totalOrdenes, `${finalizadas} finalizadas / ${enProceso} en proceso`],
        ['Operaciones', 'Efectividad Global del Taller (%)', `${efectividad}%`, 'Porcentaje de órdenes completadas y entregadas'],
        ['Ingeniería', 'Ingeniero con Mayor Efectividad', rankingIng[0] && rankingIng[0].asignadas > 0 ? `${rankingIng[0].nombre} (${rankingIng[0].efectividad}%)` : 'Sin asignaciones', rankingIng[0] ? `${rankingIng[0].finalizadas} de ${rankingIng[0].asignadas} equipos finalizados` : 'Sin datos'],
        ['Inventario', 'Unidades Físicas en Almacén', `${totalPiezasStock} piezas`, `Distribuidas en ${cacheRefacciones.length} SKUs registrados`],
        ['Inventario', 'Valor de Inventario (Costo Adquisición)', valorInventarioTotal, 'Capital invertido actualmente en refacciones'],
        ['Inventario', 'Valor Comercial de Inventario (Venta)', valorVentaInventario, 'Proyección de venta al público / taller'],
        ['Inventario', 'Utilidad Bruta Proyectada en Stock', utilidadProyectadaInv, 'Diferencia entre precio venta taller y costo compra'],
        ['Inventario', 'Alertas de Stock Crítico / Agotado', `${skusCriticos} SKUs`, 'Refacciones con 3 o menos unidades disponibles']
    ];

    const wsResumen = crearHojaEstilizada(
        `REPAIRFLOW - REPORTE EJECUTIVO INTEGRAL (${nombreTaller.toUpperCase()})`,
        `Digital Processes S.A. de C.V. • RFC: ${rfcTaller} • Generado el ${fechaGen}`,
        ['Área', 'Indicador Clave (KPI)', 'Valor / Monto', 'Detalle Operativo y Alcance'],
        filasResumen,
        {
            columnasCentro: [0, 2],
            anchos: [16, 40, 28, 52]
        }
    );

    const filasMonedaResumen = [3, 4, 5, 6, 7, 8, 13, 14, 15];
    filasResumen.forEach((_, idx) => {
        const ref = XLSX.utils.encode_cell({ r: 4 + idx, c: 2 });
        const esPar = idx % 2 === 1;
        if (wsResumen[ref]) {
            if (filasMonedaResumen.includes(idx)) {
                wsResumen[ref].s = esPar ? estiloMonedaCentroZebra : estiloMonedaCentro;
            } else {
                wsResumen[ref].s = esPar ? estiloCentroBoldZebra : estiloCentroBold;
            }
        }
    });
    XLSX.utils.book_append_sheet(wb, wsResumen, 'Resumen Ejecutivo');

    // HOJA 2: INGENIEROS Y EFECTIVIDAD
    const filasIng = rankingIng.map((i, idx) => {
        const partIngresos = totalCobrado > 0 ? `${Math.round((i.ingresos / totalCobrado) * 100)}%` : '0%';
        return [
            idx + 1,
            i.nombre,
            i.rol,
            i.asignadas,
            i.finalizadas,
            i.enProceso,
            `${i.efectividad}%`,
            i.ingresos,
            partIngresos
        ];
    });
    const totalIngresosIng = rankingIng.reduce((a, i) => a + i.ingresos, 0);

    const wsIngenieros = crearHojaEstilizada(
        'RENDIMIENTO Y EFECTIVIDAD POR INGENIERO / TÉCNICO',
        `Evaluación de productividad y generación de ingresos • Periodo: ${etiquetaPeriodo}`,
        ['Ranking', 'Ingeniero / Técnico', 'Cargo', 'Asignadas', 'Finalizadas', 'En Proceso', '% Efectividad', 'Ingresos Generados', '% Participación'],
        filasIng.length > 0 ? filasIng : [[1, 'Sin personal asignado', '-', 0, 0, 0, '0%', 0, '0%']],
        {
            columnasMoneda: [7],
            columnasCentro: [0, 2, 3, 4, 5, 6, 7, 8],
            filaTotales: filasIng.length > 0 ? ['', 'TOTAL TALLER', '', totalOrdenes, finalizadas, enProceso, `${efectividad}%`, totalIngresosIng, '100%'] : null,
            anchos: [11, 28, 14, 13, 13, 13, 15, 20, 16]
        }
    );
    XLSX.utils.book_append_sheet(wb, wsIngenieros, 'Ingenieros y Efectividad');

    // HOJA 4: INVENTARIO Y STOCK DE REFACCIONES
    const filasInv = cacheRefacciones.map(r => {
        const stock = Number(r.stock) || 0;
        const pCompra = Number(r.precio_compra) || 0;
        const pVenta = Number(r.precio_venta) || 0;
        const margenUnit = Math.max(pVenta - pCompra, 0);
        const estado = stock === 0 ? 'AGOTADO' : (stock <= 3 ? 'STOCK BAJO' : 'ÓPTIMO');
        return [
            r.sku || 'N/A',
            r.nombre || r.descripcion || '',
            obtenerNombreCategoriaLegible(r.categoria),
            r.proveedor || 'Sin proveedor',
            r.compatibilidad || 'Universal',
            stock,
            pCompra,
            pVenta,
            margenUnit,
            stock * pCompra,
            estado
        ];
    });

    const wsInv = crearHojaEstilizada(
        'INVENTARIO GENERAL, COSTOS Y VALORIZACIÓN DE STOCK',
        `Control de existencias, proveedores y márgenes por refacción • Generado: ${fechaGen}`,
        ['SKU', 'Descripción de Pieza', 'Categoría', 'Proveedor', 'Compatibilidad', 'Stock', 'P. Compra', 'P. Venta', 'Margen Unit.', 'Valor en Stock', 'Estatus'],
        filasInv.length > 0 ? filasInv : [['N/A', 'Sin refacciones', '-', '-', '-', 0, 0, 0, 0, 0, '-']],
        {
            columnasMoneda: [6, 7, 8, 9],
            columnasCentro: [0, 2, 5, 6, 7, 8, 9, 10],
            filaTotales: filasInv.length > 0 ? ['', 'TOTAL ALMACÉN', '', '', '', totalPiezasStock, '', '', '', valorInventarioTotal, `${skusCriticos} alertas`] : null,
            anchos: [16, 32, 22, 22, 22, 11, 14, 14, 14, 16, 14]
        }
    );
    XLSX.utils.book_append_sheet(wb, wsInv, 'Inventario y Stock');

    // HOJA 5: DETALLE DE ÓRDENES DE SERVICIO
    const filasOrdenes = ordenes.map(o => {
        const costo = Number(o.costo) || 0;
        const anticipo = Number(o.anticipo) || 0;
        const pagadoReal = esOrdenFinalizada(o) ? Math.max(costo, anticipo) : anticipo;
        const pendiente = Math.max(costo - pagadoReal, 0);
        return [
            `#${o.folio}`,
            o.fecha || '',
            o.cliente_nombre || 'Sin nombre',
            o.cliente_telefono || '-',
            o.equipo || '',
            o.falla || o.diagnostico || '',
            o.tecnico || 'Sin asignar',
            pagadoReal,
            pendiente,
            costo,
            o.estatus || 'En Proceso'
        ];
    });

    const wsOrdenes = crearHojaEstilizada(
        'DETALLE OPERATIVO DE ÓRDENES DE SERVICIO',
        `Desglose completo de equipos, técnicos y saldos • Periodo: ${etiquetaPeriodo}`,
        ['Folio', 'Fecha', 'Cliente', 'Teléfono', 'Dispositivo', 'Falla / Diagnóstico', 'Ingeniero', 'Monto Pagado', 'Saldo Pendiente', 'Costo Total', 'Estatus'],
        filasOrdenes.length > 0 ? filasOrdenes : [['-', '-', 'Sin órdenes', '-', '-', '-', '-', 0, 0, 0, '-']],
        {
            columnasMoneda: [7, 8, 9],
            columnasCentro: [0, 1, 3, 7, 8, 9, 10],
            filaTotales: filasOrdenes.length > 0 ? ['TOTALES', `${totalOrdenes} órd.`, '', '', '', '', '', totalCobrado, saldoPorCobrar, totalCotizado, ''] : null,
            anchos: [12, 13, 22, 15, 22, 32, 20, 16, 16, 16, 18]
        }
    );
    XLSX.utils.book_append_sheet(wb, wsOrdenes, 'Órdenes de Servicio');

    // HOJA 6: BITÁCORA DETALLADA DE ACTIVIDADES
    const filasBitacora = actividades.map(a => [
        new Date(a.created_at).toLocaleString('es-MX'),
        `#${a.folio}`,
        a.usuario || 'Sistema',
        a.accion || '-',
        a.detalle || '-'
    ]);

    const wsBitacora = crearHojaEstilizada(
        'BITÁCORA DE AUDITORÍA Y ACTIVIDADES DEL TALLER',
        `Registro cronológico de movimientos realizados por el personal • Periodo: ${etiquetaPeriodo}`,
        ['Fecha y Hora', 'Folio Orden', 'Usuario Responsable', 'Actividad / Acción', 'Detalle del Movimiento'],
        filasBitacora.length > 0 ? filasBitacora : [['-', '-', '-', 'Sin actividades registradas', '-']],
        {
            columnasCentro: [0, 1],
            anchos: [22, 14, 24, 24, 54]
        }
    );
    XLSX.utils.book_append_sheet(wb, wsBitacora, 'Bitácora de Actividades');

    const fechaArchivo = new Date().toISOString().split('T')[0];
    XLSX.writeFile(wb, `Reporte_Ejecutivo_RepairFlow_${fechaArchivo}.xlsx`);
}

function normalizarAdmin(texto) {
    return String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

// Valores actuales de la barra de filtros del Resumen (sin la fecha)
// ids: permite reutilizar la misma lógica con otros campos (p. ej. Finanzas); lo que no se pase no filtra
function leerFiltrosTablaAdmin(ids) {
    const campos = ids || {
        folio: 'filtroOrdenesFolio', cliente: 'filtroOrdenesCliente', dispositivo: 'filtroOrdenesDispositivo',
        tecnico: 'filtroOrdenesTecnico', estatus: 'filtroOrdenesEstatus', costoMin: 'filtroOrdenesCostoMin', costoMax: 'filtroOrdenesCostoMax'
    };
    const val = clave => (campos[clave] && document.getElementById(campos[clave])?.value) || '';
    const num = clave => { const v = val(clave).trim(); return v === '' || isNaN(Number(v)) ? null : Number(v); };
    return {
        // El folio se compara sin "#" ni espacios y solo por el INICIO
        folio: normalizarAdmin(val('folio')).replace(/^#/, '').replace(/\s+/g, ''),
        cliente: normalizarAdmin(val('cliente')),
        dispositivo: normalizarAdmin(val('dispositivo')),
        tecnico: normalizarAdmin(val('tecnico')),
        estatus: normalizarAdmin(val('estatus')),
        costoMin: num('costoMin'),
        costoMax: num('costoMax')
    };
}

function coincideFiltrosTablaAdmin(orden, f) {
    if (f.folio && !normalizarAdmin(orden.folio).replace(/^#/, '').startsWith(f.folio)) return false;
    if (f.cliente && !normalizarAdmin(orden.cliente_nombre).includes(f.cliente)) return false;
    if (f.dispositivo && !normalizarAdmin(`${orden.equipo || ''} ${orden.tipo_dispositivo || ''}`).includes(f.dispositivo)) return false;
    if (f.tecnico && !normalizarAdmin(orden.tecnico || 'Sin asignar').includes(f.tecnico)) return false;
    const costo = Number(orden.costo) || 0;
    if (f.costoMin !== null && costo < f.costoMin) return false;
    if (f.costoMax !== null && costo > f.costoMax) return false;
    if (f.estatus) {
        const estado = normalizarAdmin(orden.estatus || 'recibido');
        if (estado !== f.estatus) {
            const grupoFiltro = window.repairflowGrupoEstado?.(f.estatus);
            const grupoOrden = window.repairflowGrupoEstado?.(orden.estatus);
            if (!grupoFiltro || !['cancelado', 'resguardo'].includes(grupoFiltro) || grupoFiltro !== grupoOrden) return false;
        }
    }
    return true;
}

function filtrarOrdenesPorFiltrosTablaAdmin(ordenes) {
    const f = leerFiltrosTablaAdmin();
    return ordenes.filter(orden => coincideFiltrosTablaAdmin(orden, f));
}

// Listas de los desplegables con búsqueda (cliente, equipo, técnico)
function opcionesTecnicosOrdenesAdmin() {
    return [
        ...cacheTecnicos.map(t => t.nombre).filter(Boolean),
        ...cacheOrdenes.map(o => o.tecnico).filter(t => t && normalizarAdmin(t) !== 'sin asignar'),
        'Sin asignar'
    ];
}
function opcionesClientesOrdenesAdmin() {
    const conteo = new Map();
    cacheOrdenes.forEach(o => {
        const n = String(o.cliente_nombre || '').trim();
        if (n) conteo.set(n, (conteo.get(n) || 0) + 1);
    });
    return [...conteo].map(([valor, n]) => ({ valor, detalle: `${n} orden${n === 1 ? '' : 'es'}` }));
}
function opcionesEquiposOrdenesAdmin() {
    const tipos = new Map();
    cacheOrdenes.forEach(o => {
        const modelo = String(o.equipo || '').trim();
        if (modelo && !tipos.has(modelo)) tipos.set(modelo, String(o.tipo_dispositivo || '').trim());
    });
    return [...tipos].map(([valor, detalle]) => ({ valor, detalle }));
}

function poblarFiltroTecnicosOrdenesAdmin() {
    // Ahora el técnico es un desplegable con búsqueda: sus opciones se leen al abrirlo
    if (!window.RFCombo) return;
    window.RFCombo.attach(document.getElementById('filtroOrdenesTecnico'), opcionesTecnicosOrdenesAdmin);
    window.RFCombo.attach(document.getElementById('filtroOrdenesCliente'), opcionesClientesOrdenesAdmin);
    window.RFCombo.attach(document.getElementById('filtroOrdenesDispositivo'), opcionesEquiposOrdenesAdmin);
}

function obtenerOrdenesFiltradasPanelAdmin() {
    const periodo = document.getElementById('filtroOrdenesPeriodo')?.value || PERIODO_ORDENES_DEFAULT;
    const enPeriodo = new Set(filtrarPorPeriodo(cacheOrdenes.map(o => ({ o, f: o.fecha || o.created_at })), 'f', periodo, rangoFiltroFechaAdmin('filtroOrdenesPeriodo')).map(x => x.o));
    const f = leerFiltrosTablaAdmin();
    return cacheOrdenes.filter(orden => enPeriodo.has(orden) && coincideFiltrosTablaAdmin(orden, f));
}

// ---- Fecha y costo (paneles desplegables) ----
// Fecha por defecto de la tabla de órdenes del Resumen y de Finanzas (también al usar "Limpiar fecha")
var PERIODO_ORDENES_DEFAULT = 'semana_actual';
const fmtFechaCortaAdmin = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '');
const fmtMonedaFiltroAdmin = n => `$${Number(n).toLocaleString('es-MX', { maximumFractionDigits: 2 })}`;

function textoCostoFiltroAdmin() {
    const { costoMin: min, costoMax: max } = leerFiltrosTablaAdmin();
    if (min === null && max === null) return '';
    if (min === 0 && max === 0) return '$0 (sin costo)';
    if (min === null) return max === 499.99 ? 'Menor a $500' : `Hasta ${fmtMonedaFiltroAdmin(max)}`;
    if (max === null) return min === 1500.01 ? 'Más de $1,500' : `Desde ${fmtMonedaFiltroAdmin(min)}`;
    return `${fmtMonedaFiltroAdmin(min)} – ${fmtMonedaFiltroAdmin(max)}`;
}

// Rango personalizado guardado en el <select> oculto de cada panel de fecha
function rangoFiltroFechaAdmin(selectId) {
    return document.getElementById(selectId)?.rfRango || { desde: '', hasta: '' };
}

// Pone etiqueta, chip activo y resaltado de un panel de fecha (.rf-pop-fecha)
function actualizarFiltroFechaAdmin(pop) {
    if (!pop) return;
    const sel = pop.querySelector('select.rf-pop-periodo');
    const porDefecto = pop.dataset.porDefecto || PERIODO_ORDENES_DEFAULT;
    const periodo = sel?.value || porDefecto;
    const optRango = sel?.querySelector('option[value="rango"]');
    if (optRango) {
        const { desde, hasta } = sel.rfRango || {};
        optRango.textContent = desde && hasta ? `${fmtFechaCortaAdmin(desde)} – ${fmtFechaCortaAdmin(hasta)}`
            : desde ? `Desde ${fmtFechaCortaAdmin(desde)}` : hasta ? `Hasta ${fmtFechaCortaAdmin(hasta)}` : 'Rango personalizado';
    }
    const lbl = pop.querySelector('.rf-pop-label');
    if (lbl) lbl.textContent = sel?.selectedOptions[0]?.textContent || 'Esta semana';
    pop.querySelectorAll('[data-periodo]').forEach(b => b.classList.toggle('activo', b.dataset.periodo === periodo));
    pop.querySelector('.rf-pop-btn')?.classList.toggle('con-valor', periodo !== porDefecto);
}

// Regresa un panel de fecha a su valor por defecto (sin disparar el refresco)
function limpiarFiltroFechaAdmin(pop) {
    if (!pop) return;
    const sel = pop.querySelector('select.rf-pop-periodo');
    if (sel) { sel.value = pop.dataset.porDefecto || PERIODO_ORDENES_DEFAULT; sel.rfRango = { desde: '', hasta: '' }; }
    pop.querySelectorAll('input[data-rango]').forEach(i => { i.value = ''; });
    actualizarFiltroFechaAdmin(pop);
}

// Abrir / cerrar paneles: uno a la vez, se cierran al hacer clic fuera o con Esc
function cerrarPopsAdmin(excepto) {
    document.querySelectorAll('.rf-pop.abierto').forEach(p => {
        if (p === excepto) return;
        p.querySelector('.rf-pop-panel').hidden = true;
        p.querySelector('.rf-pop-btn').setAttribute('aria-expanded', 'false');
        p.classList.remove('abierto');
    });
}
function prepararPopAdmin(pop) {
    if (!pop || pop.dataset.rfPopListo) return;
    pop.dataset.rfPopListo = '1';
    const btn = pop.querySelector('.rf-pop-btn');
    const panel = pop.querySelector('.rf-pop-panel');
    btn.addEventListener('click', () => {
        const abrir = panel.hidden;
        cerrarPopsAdmin(pop);
        panel.hidden = !abrir;
        pop.classList.toggle('abierto', abrir);
        btn.setAttribute('aria-expanded', String(abrir));
    });
    if (!window.rfPopsGlobalAdmin) {
        window.rfPopsGlobalAdmin = true;
        document.addEventListener('mousedown', e => { if (!e.target.closest?.('.rf-pop')) cerrarPopsAdmin(); });
        document.addEventListener('keydown', e => { if (e.key === 'Escape') cerrarPopsAdmin(); });
    }
}

// Panel de fecha: atajos, rango personalizado y "Limpiar fecha" (regresa al valor por defecto)
function inicializarFiltroFechaAdmin(pop, refrescar) {
    if (!pop) return;
    prepararPopAdmin(pop);
    const sel = pop.querySelector('select.rf-pop-periodo');
    const desde = pop.querySelector('input[data-rango="desde"]');
    const hasta = pop.querySelector('input[data-rango="hasta"]');
    if (sel && !sel.rfRango) sel.rfRango = { desde: '', hasta: '' };
    const listo = () => { cerrarPopsAdmin(); actualizarFiltroFechaAdmin(pop); refrescar(); };
    pop.querySelectorAll('[data-periodo]').forEach(b => b.addEventListener('click', () => {
        if (sel) { sel.value = b.dataset.periodo; sel.rfRango = { desde: '', hasta: '' }; }
        if (desde) desde.value = '';
        if (hasta) hasta.value = '';
        listo();
    }));
    pop.querySelector('.rf-pop-limpiar-fecha')?.addEventListener('click', () => { limpiarFiltroFechaAdmin(pop); listo(); });
    const aplicar = pop.querySelector('.rf-pop-apply');
    aplicar?.addEventListener('click', () => {
        let d = desde?.value || '', h = hasta?.value || '';
        if (!d && !h) { desde?.focus(); return; }
        if (d && h && d > h) [d, h] = [h, d];
        if (desde) desde.value = d;
        if (hasta) hasta.value = h;
        if (sel) { sel.rfRango = { desde: d, hasta: h }; sel.value = 'rango'; }
        listo();
    });
    [desde, hasta].forEach(inp => inp?.addEventListener('keydown', e => { if (e.key === 'Enter') aplicar?.click(); }));
    actualizarFiltroFechaAdmin(pop);
}

function actualizarEtiquetasPopsOrdenesAdmin() {
    actualizarFiltroFechaAdmin(document.getElementById('popFechaOrdenes'));
    const costo = textoCostoFiltroAdmin();
    const lblC = document.getElementById('lblCostoOrdenes');
    if (lblC) lblC.textContent = costo || 'Cualquier costo';
    const min = document.getElementById('filtroOrdenesCostoMin')?.value ?? '';
    const max = document.getElementById('filtroOrdenesCostoMax')?.value ?? '';
    document.querySelectorAll('#popCostoOrdenes [data-min]').forEach(b => {
        b.classList.toggle('activo', b.dataset.min === min && b.dataset.max === max && (min !== '' || max !== ''));
    });
    document.querySelector('#popCostoOrdenes .rf-pop-btn')?.classList.toggle('con-valor', Boolean(costo));
}

function inicializarPopsOrdenesAdmin(refrescar) {
    inicializarFiltroFechaAdmin(document.getElementById('popFechaOrdenes'), refrescar);

    // Costo
    const popCosto = document.getElementById('popCostoOrdenes');
    prepararPopAdmin(popCosto);
    const cMin = document.getElementById('filtroOrdenesCostoMin');
    const cMax = document.getElementById('filtroOrdenesCostoMax');
    popCosto?.querySelectorAll('[data-min]').forEach(b => b.addEventListener('click', () => {
        const yaActivo = b.classList.contains('activo');
        if (cMin) cMin.value = yaActivo ? '' : b.dataset.min;
        if (cMax) cMax.value = yaActivo ? '' : b.dataset.max;
        refrescar();
    }));
    let t;
    [cMin, cMax].forEach(inp => inp?.addEventListener('input', () => { clearTimeout(t); t = setTimeout(refrescar, 250); }));
    popCosto?.querySelector('[data-costo-limpiar]')?.addEventListener('click', () => {
        if (cMin) cMin.value = '';
        if (cMax) cMax.value = '';
        cerrarPopsAdmin();
        refrescar();
    });
}

function renderizarOrdenesPanelAdmin() {
    const tbody = document.getElementById('tablaOrdenesActivasAdmin');
    const resumen = document.getElementById('ordenesFiltradasResumen');
    if (!tbody) return;

    poblarFiltroTecnicosOrdenesAdmin();
    const filtradas = obtenerOrdenesFiltradasPanelAdmin();
    const visibles = window.repairflowPaginar('admin-orders', filtradas, 5, 'paginadorOrdenesAdmin', renderizarOrdenesPanelAdmin);
    if (resumen) resumen.textContent = `Mostrando: ${textoFiltrosResumenAdmin()} · ${filtradas.length} orden(es)`;
    actualizarTarjetasResumenAdmin(filtradas);
    if (!filtradas.length) {
        tbody.innerHTML = '<tr><td colspan="7" class="admin-empty">No hay órdenes en este periodo con esos filtros. Prueba con un periodo más amplio.</td></tr>';
        return;
    }

    tbody.innerHTML = visibles.map(orden => {
        const finalizada = esOrdenFinalizada(orden);
        const claseEstatus = finalizada ? 'status status-ready' : 'status status-process';
        const safe = valor => String(valor == null ? '' : valor).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
        const folio = safe(orden.folio || '');
        const equipo = safe([orden.tipo_dispositivo, orden.equipo].filter(Boolean).join(' • ') || 'Equipo');
        const cliente = safe(orden.cliente_nombre || 'Cliente');
        const estado = safe(orden.estatus || 'En proceso');
        const tecnico = safe(orden.tecnico || 'Sin asignar');
        const falla = safe(orden.falla || orden.diagnostico || 'Sin reporte');
        const fecha = safe(orden.fecha || orden.created_at || '');
        return `<tr class="order-summary-row">
                <td><span class="folio-chip">#${folio}</span></td>
                <td class="mono-text">${fecha ? safe(fecha.slice(8, 10) + '/' + fecha.slice(5, 7)) : '—'}</td>
                <td><strong>${cliente}</strong><small class="table-secondary-line">${equipo}</small></td>
                <td>${tecnico}</td>
                <td><span class="${claseEstatus}">${estado}</span></td>
                <td class="mono-text td-num">$${(Number(orden.costo) || 0).toFixed(2)}</td>
                <td><button type="button" class="btn-expand-row" data-open-label="Detalles" data-close-label="Ocultar" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i><span class="expand-label">Detalles</span></button></td>
            </tr>
            <tr class="order-detail-row" hidden>
                <td colspan="7">
                    <div class="order-detail-grid">
                        <span><b>Fecha de ingreso:</b> ${fecha ? safe(fecha.slice(0, 10)) : '—'}</span>
                        <span><b>Falla / servicio:</b> ${falla}</span>
                    </div>
                </td>
            </tr>`;
    }).join('');
}

function textoFiltrosResumenAdmin() {
    const txt = id => {
        const el = document.getElementById(id);
        if (!el || !el.value) return '';
        return el.tagName === 'SELECT' ? (el.selectedOptions[0]?.textContent || el.value).trim() : `"${el.value.trim()}"`;
    };
    const partes = [txt('filtroOrdenesPeriodo') || 'Últimos 7 días', txt('filtroOrdenesTecnico') || 'Todos los técnicos'];
    if (txt('filtroOrdenesEstatus')) partes.push(txt('filtroOrdenesEstatus'));
    if (txt('filtroOrdenesFolio')) partes.push(`Folio ${txt('filtroOrdenesFolio')}…`);
    if (txt('filtroOrdenesCliente')) partes.push(`Cliente ${txt('filtroOrdenesCliente')}`);
    if (txt('filtroOrdenesDispositivo')) partes.push(txt('filtroOrdenesDispositivo'));
    if (textoCostoFiltroAdmin()) partes.push(`Costo ${textoCostoFiltroAdmin()}`);
    return partes.join(' · ');
}

let stockResumenSolicitado = false;
function actualizarTarjetasResumenAdmin(filtradas) {
    const poner = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    const periodoSel = document.getElementById('filtroOrdenesPeriodo');
    const etiquetaCorta = ({ hoy: 'Hoy', ayer: 'Ayer', semana: '7 días', semana_actual: 'Esta semana', dias30: '30 días', mes: 'Este mes', mes_pasado: 'Mes pasado', rango: 'Rango', todo: 'Todo' })[periodoSel?.value || PERIODO_ORDENES_DEFAULT];
    const cobrado = filtradas.reduce((s, o) => s + (esOrdenFinalizada(o) ? Math.max(Number(o.costo) || 0, Number(o.anticipo) || 0) : (Number(o.anticipo) || 0)), 0);
    poner('resIngresosPeriodo', etiquetaCorta);
    poner('resIngresos', `$${cobrado.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
    poner('resIngresosSub', `Cobrado de ${filtradas.length} orden(es) filtradas`);
    const grupo = o => window.repairflowGrupoEstado?.(o.estatus) || normalizarAdmin(o.estatus);
    const listas = filtradas.filter(o => grupo(o) === 'listo' || normalizarAdmin(o.estatus).includes('listo')).length;
    const entregadas = filtradas.filter(o => grupo(o) === 'entregado').length;
    const enProceso = filtradas.filter(o => !esOrdenFinalizada(o) && !['cancelado', 'resguardo', 'listo'].includes(grupo(o))).length;
    poner('resOrdenes', String(filtradas.length));
    poner('resOrdenesSub', `${listas} listas · ${enProceso} en proceso · ${entregadas} entregadas`);
    poner('resReporteFiltros', textoFiltrosResumenAdmin());

    const refs = (typeof cacheRefacciones !== 'undefined' && Array.isArray(cacheRefacciones)) ? cacheRefacciones : [];
    if (!refs.length && !stockResumenSolicitado && typeof cargarInventarioCompleto === 'function') {
        stockResumenSolicitado = true;
        Promise.resolve(cargarInventarioCompleto()).then(() => actualizarTarjetasResumenAdmin(obtenerOrdenesFiltradasPanelAdmin())).catch(() => {});
    }
    const activas = refs.filter(r => r.activo !== false);
    const bajo = activas.filter(r => (Number(r.stock) || 0) <= 3);
    const agotadas = bajo.filter(r => (Number(r.stock) || 0) === 0).length;
    poner('resStockBajo', String(bajo.length));
    poner('resStockSub', agotadas ? `con stock bajo (${agotadas} agotadas)` : 'piezas con stock bajo');
}

function inicializarFiltrosOrdenesAdmin() {
    document.getElementById('resStockCard')?.addEventListener('click', () => {
        document.querySelector('.nav-item[data-tab="tab-inventario"]')?.click();
    });
    const refrescar = () => {
        actualizarEtiquetasPopsOrdenesAdmin();
        window.repairflowResetPagina('admin-orders');
        renderizarOrdenesPanelAdmin();
    };
    poblarFiltroTecnicosOrdenesAdmin();
    ['filtroOrdenesFolio', 'filtroOrdenesCliente', 'filtroOrdenesDispositivo', 'filtroOrdenesTecnico'].forEach(id => {
        document.getElementById(id)?.addEventListener('input', refrescar);
    });
    document.getElementById('filtroOrdenesEstatus')?.addEventListener('change', refrescar);
    inicializarPopsOrdenesAdmin(refrescar);
    document.getElementById('btnLimpiarFiltrosOrdenes')?.addEventListener('click', () => {
        ['filtroOrdenesFolio', 'filtroOrdenesCliente', 'filtroOrdenesDispositivo', 'filtroOrdenesTecnico', 'filtroOrdenesEstatus',
            'filtroOrdenesCostoMin', 'filtroOrdenesCostoMax'].forEach(id => {
            const el = document.getElementById(id);
            if (el) { el.value = ''; el.rfComboSync?.(); }
        });
        limpiarFiltroFechaAdmin(document.getElementById('popFechaOrdenes'));
        refrescar();
    });
    actualizarEtiquetasPopsOrdenesAdmin();
}

async function cancelarOrdenAdmin(folio) {
    if (!confirm(`¿Cancelar la orden #${folio}? El registro y su historial se conservarán.`)) return;
    const usuario = localStorage.getItem('userName') || 'Administrador';
    const { error } = await supabaseClient.from('ordenes').update({ estatus: 'Cancelado' }).eq('folio', folio);
    if (error) {
        alert('No se pudo cancelar la orden: ' + error.message);
        return;
    }
    await registrarEventoHistorial(folio, usuario, 'Orden cancelada', 'Cancelación realizada desde Administración.');
    await actualizarPanelTrasCambioOrden();
}

async function guardarEstadoOrdenAdmin(folio, estado) {
    if (!folio || !estado) return;
    const grupo = window.repairflowGrupoEstado?.(estado) || 'proceso';
    const etapa = ['listo', 'entregado'].includes(grupo) ? 5 : 1;
    const { error } = await supabaseClient.from('ordenes')
        .update({ estatus: estado, etapa_index: etapa })
        .eq('folio', folio);
    if (error) {
        alert('No se pudo actualizar el estado: ' + error.message);
        return;
    }
    const usuario = localStorage.getItem('userName') || 'Administrador';
    await registrarEventoHistorial(folio, usuario, 'Estado de orden actualizado', `Nuevo estado: ${estado}`);
    await actualizarPanelTrasCambioOrden();
}

async function eliminarOrdenAdmin(folio) {
    const { data: orden } = await supabaseClient.from('ordenes').select('*').eq('folio', folio).maybeSingle();
    const { count: movimientos } = await supabaseClient.from('historial_orden').select('*', { count: 'exact', head: true }).eq('folio', folio);
    const datos = [];
    if (orden) {
        const estado = String(orden.estatus || '');
        const cancelada = /cancel/i.test(estado);
        const cobrado = Number(orden.anticipo) || 0;
        if (!cancelada && !esOrdenFinalizada(orden)) datos.push(`Sigue activa: estado "${estado || 'Sin estado'}"`);
        if (cobrado > 0) datos.push(`Tiene $${cobrado.toLocaleString('es-MX', { minimumFractionDigits: 2 })} cobrados (anticipos / abonos)`);
        if (orden.fecha_cita && orden.hora_cita && !cancelada) datos.push(`Cita agendada el ${orden.fecha_cita} a las ${String(orden.hora_cita).slice(0, 5)}`);
        if ((movimientos || 0) > 1) datos.push(`${movimientos} movimientos en su historial`);
    }
    const respuesta = await window.rfConfirmarEliminar({
        tipo: 'orden',
        nombre: `#${folio}${orden?.cliente_nombre ? ' · ' + orden.cliente_nombre : ''}`,
        datos,
        consecuencia: 'se borran la orden, su historial y sus cobros de los reportes y finanzas. El cliente ya no podrá consultarla con su folio.',
        alternativa: orden && !/cancel/i.test(orden.estatus || '') ? 'Mejor cancelarla' : ''
    });
    if (respuesta === 'alternativa') {
        const usuario = localStorage.getItem('userName') || 'Administrador';
        const { error: errCancel } = await supabaseClient.from('ordenes').update({ estatus: 'Cancelado' }).eq('folio', folio);
        if (errCancel) { alert('No se pudo cancelar la orden: ' + errCancel.message); return; }
        await registrarEventoHistorial(folio, usuario, 'Orden cancelada', 'Cancelación realizada desde Administración.');
        await actualizarPanelTrasCambioOrden();
        return;
    }
    if (respuesta !== 'eliminar') return;

    const { data: borradas, error } = await supabaseClient.from('ordenes').delete().eq('folio', folio).select('folio');
    if (error || !borradas || !borradas.length) {
        alert('La base de datos no permitió eliminar la orden' + (error ? ': ' + error.message : '.') + '\nSi solo quieres sacarla de los pendientes, usa "Cancelar".');
        return;
    }
    await supabaseClient.from('historial_orden').delete().eq('folio', folio);
    await actualizarPanelTrasCambioOrden();
}

async function actualizarPanelTrasCambioOrden() {
    await cargarPanelGeneralAdmin();
    await cargarTecnicosTaller();
    await cargarOrdenesAsignadas();
    await cargarFinanzasDinamicas();
}

window.cancelarOrdenAdmin = cancelarOrdenAdmin;
window.eliminarOrdenAdmin = eliminarOrdenAdmin;
