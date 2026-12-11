/* =========================================================
   RepairFlow · Flujo del taller (estados automáticos + piezas)
   Recibido → (hora de la cita) En diagnóstico → Esperando pieza
   → (recepción entrega) En reparación → (técnico) Listo para entrega
   Las solicitudes se guardan en historial_orden; no requiere tablas nuevas.
   ========================================================= */
(function () {
    const E = {
        RECIBIDO: 'Recibido',
        DIAG: 'En diagnóstico',
        ESPERA: 'Esperando pieza',
        REPAR: 'En reparación',
        LISTO: 'Listo para entrega'
    };
    const ETAPA = { [E.DIAG]: 2, [E.ESPERA]: 2, [E.REPAR]: 3, [E.LISTO]: 5 };
    const ACC = { SOLICITUD: 'Solicitud de pieza', ENTREGADA: 'Pieza entregada', RECHAZO: 'Solicitud rechazada', INICIO: 'Reparación iniciada' };

    const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const dinero = n => '$' + (Number(n) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const usuario = () => localStorage.getItem('userName') || 'Sistema';
    const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const es = (orden, nombre) => norm(orden && orden.estatus) === norm(nombre);

    // ---------- Estilos (azules, sin verde) ----------
    const CSS = `
.rft-flujo { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin:10px 0 0; }
.rft-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; border:1px solid #bfdbfe; background:#fff; color:#1d4ed8; border-radius:8px; padding:6px 11px; font:inherit; font-size:.72rem; font-weight:700; line-height:1.2; cursor:pointer; white-space:nowrap; transition:background .15s, color .15s; }
.rft-btn i { font-size:.7rem; }
.rft-btn:hover:not(:disabled) { background:#eff6ff; color:#1d4ed8; }
.rft-btn.primario { background:#1d4ed8; border-color:#1d4ed8; color:#fff; }
.rft-btn.primario:hover:not(:disabled) { background:#1e40af; color:#fff; }
.rft-btn.peligro { color:#b91c1c; border-color:#fecaca; }
.rft-btn.peligro:hover:not(:disabled) { background:#fef2f2; color:#991b1b; border-color:#fca5a5; }
.rft-btn:disabled { opacity:.5; cursor:not-allowed; }
.rft-nota { display:flex; align-items:flex-start; gap:6px; width:100%; margin:0; padding:6px 9px; border-radius:8px; font-size:.74rem; line-height:1.4; }
.rft-nota.info { background:#eff6ff; color:#1e3a8a; }
.rft-nota.aviso { background:#fff7ed; color:#9a3412; }
.rft-fondo { position:fixed; inset:0; z-index:2600; display:flex; align-items:center; justify-content:center; padding:16px; background:rgba(15,23,42,.55); backdrop-filter:blur(4px); }
.rft-caja { width:100%; max-width:720px; max-height:calc(100vh - 24px); overflow-y:auto; background:#fff; border-radius:16px; border:1px solid #e2e8f0; box-shadow:0 20px 45px rgba(15,23,42,.22); }
.rft-caja.chica { max-width:420px; }
.rft-cab { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; padding:15px 18px; border-bottom:1px solid #e2e8f0; }
.rft-kicker { font-size:.7rem; text-transform:uppercase; letter-spacing:.05em; color:#2563eb; font-weight:700; }
.rft-titulo { font-size:1.02rem; font-weight:800; color:#0f172a; }
.rft-sub { display:block; color:#64748b; font-size:.74rem; margin-top:2px; }
.rft-x { flex:0 0 auto; width:30px; height:30px; border:0; border-radius:8px; background:#f1f5f9; color:#475569; cursor:pointer; }
.rft-x:hover { background:#e2e8f0; color:#0f172a; }
.rft-cuerpo { padding:12px 18px 16px; }
.rft-filtros { display:grid; grid-template-columns:minmax(150px,1.4fr) 1fr 1fr; gap:8px; margin-bottom:8px; }
.rft-filtros select, .rft-buscar, .rft-input { height:34px; border:1px solid #e2e8f0; border-radius:9px; background:#fff; font:inherit; font-size:.78rem; color:#334155; padding:0 8px; min-width:0; width:100%; }
.rft-buscar { display:flex; align-items:center; gap:7px; color:#94a3b8; }
.rft-buscar input { border:0; outline:0; background:transparent; font:inherit; color:#0f172a; width:100%; min-width:0; }
.rft-filtros select:focus, .rft-buscar:focus-within, .rft-input:focus { border-color:#93c5fd; outline:0; box-shadow:0 0 0 3px rgba(59,130,246,.12); }
.rft-check { display:flex; align-items:center; gap:6px; font-size:.76rem; color:#475569; margin:0 0 8px; }
.rft-ayuda { margin:0 0 6px; color:#64748b; font-size:.76rem; }
.rft-lista { display:grid; gap:6px; }
.rft-fila { display:grid; grid-template-columns:minmax(0,1.6fr) minmax(0,1fr) auto; gap:12px; align-items:center; width:100%; padding:9px 12px; border:1px solid #e2e8f0; border-radius:10px; background:#fff; text-align:left; font:inherit; cursor:pointer; color:#0f172a; }
.rft-fila:hover:not(:disabled) { border-color:#93c5fd; background:#f8fbff; }
.rft-fila.activo { border-color:#2563eb; background:#eff6ff; box-shadow:0 0 0 2px rgba(37,99,235,.15); }
.rft-fila:disabled { opacity:.5; cursor:not-allowed; }
.rft-fila strong { display:block; font-size:.82rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.rft-fila small { display:block; color:#64748b; font-size:.7rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.rft-stock { font-size:.72rem; font-weight:700; padding:3px 9px; border-radius:999px; background:#dbeafe; color:#1e40af; white-space:nowrap; }
.rft-stock.bajo { background:#fffbeb; color:#b45309; }
.rft-stock.cero { background:#f1f5f9; color:#94a3b8; }
.rft-pag { display:flex; align-items:center; justify-content:center; gap:10px; padding-top:6px; font-size:.74rem; color:#64748b; }
.rft-pag button { border:1px solid #cbd5e1; border-radius:7px; background:#fff; color:#334155; padding:6px 11px; font:inherit; font-size:.72rem; font-weight:700; cursor:pointer; }
.rft-pag button:disabled { opacity:.45; cursor:not-allowed; }
.rft-pie { display:grid; grid-template-columns:110px minmax(0,1fr); gap:8px; margin-top:10px; padding-top:10px; border-top:1px solid #f1f5f9; }
.rft-pie label { display:block; font-size:.7rem; font-weight:700; color:#64748b; margin-bottom:3px; text-transform:uppercase; letter-spacing:.03em; }
.rft-resumen { margin:10px 0 0; padding:8px 10px; border-radius:8px; background:#f8fafc; color:#334155; font-size:.78rem; }
.rft-acciones { display:flex; justify-content:flex-end; gap:8px; margin-top:12px; }
.rft-vacio { padding:18px; text-align:center; color:#64748b; font-size:.8rem; }
.rft-sol { border:1px solid #e2e8f0; border-radius:12px; padding:11px 13px; display:grid; gap:6px; }
.rft-sol-cab { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; }
.rft-sol-cab b { font-size:.84rem; color:#0f172a; }
.rft-sol-cab small { color:#64748b; font-size:.72rem; }
.rft-sol-pieza { font-size:.8rem; color:#334155; }
.rft-sol-pieza em { color:#64748b; font-style:normal; }
.rft-sol-acc { display:flex; flex-wrap:wrap; gap:6px; align-items:center; }
.rft-motivo { flex:1 1 200px; }
.rft-cuenta { display:inline-flex; align-items:center; justify-content:center; min-width:18px; height:18px; padding:0 5px; margin-left:4px; border-radius:9px; background:#dc2626; color:#fff; font-size:.66rem; font-weight:700; line-height:1; }
.rft-cuenta[hidden] { display:none; }
@media (max-width:640px) {
  .rft-filtros { grid-template-columns:1fr 1fr; }
  .rft-filtros .rft-buscar { grid-column:1/-1; }
  .rft-fila { grid-template-columns:minmax(0,1fr) auto; }
  .rft-fila > :nth-child(2) { grid-column:1/-1; grid-row:2; }
}`;
    function estilos() {
        if (document.getElementById('rftEstilos')) return;
        const st = document.createElement('style'); st.id = 'rftEstilos'; st.textContent = CSS; document.head.appendChild(st);
    }

    // ---------- Escrituras ----------
    async function historial(folio, accion, detalle) {
        try { await supabaseClient.from('historial_orden').insert([{ folio, usuario: usuario(), accion, detalle }]); } catch (_) { /* informativo */ }
    }

    // Cambia el estado solo si la orden sigue en el estado esperado (evita pisar cambios de otra persona)
    async function cambiarEstado(orden, nuevo, { desde, accion, detalle } = {}) {
        const cambios = { estatus: nuevo };
        if (ETAPA[nuevo]) cambios.etapa_index = ETAPA[nuevo];
        let q = supabaseClient.from('ordenes').update(cambios).eq('folio', orden.folio);
        if (desde) q = q.eq('estatus', desde);
        const { data, error } = await q.select('folio');
        if (error) throw error;
        if (!Array.isArray(data) || !data.length) return false;
        Object.assign(orden, cambios);
        await historial(orden.folio, accion || 'Estado actualizado', detalle || `Nuevo estado: ${nuevo}`);
        return true;
    }

    // Al llegar la hora de la cita, Recibido pasa solo a En diagnóstico
    async function autoDiagnostico(ordenes) {
        if (typeof supabaseClient === 'undefined' || !Array.isArray(ordenes)) return 0;
        const ahora = new Date();
        const hoy = isoLocal(ahora);
        const hhmm = `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}`;
        const pendientes = ordenes.filter(o => {
            if (!es(o, E.RECIBIDO) || !o.tecnico || !o.fecha_cita || !o.hora_cita) return false;
            const f = String(o.fecha_cita).slice(0, 10);
            return f < hoy || (f === hoy && String(o.hora_cita).slice(0, 5) <= hhmm);
        });
        let n = 0;
        for (const o of pendientes) {
            try {
                if (await cambiarEstado(o, E.DIAG, { desde: o.estatus, accion: 'Inicio de diagnóstico', detalle: `Automático: comenzó la cita de ${String(o.hora_cita).slice(0, 5)}` })) n++;
            } catch (_) { /* se reintenta en la siguiente carga */ }
        }
        return n;
    }

    // ---------- Lectura de solicitudes ----------
    function parsear(registro) {
        const d = String(registro.detalle || '');
        const id = (d.match(/ref#(\d+)/) || [])[1];
        const cant = Number((d.match(/^(\d+)x /) || [])[1] || 1);
        const nombre = (d.match(/^\d+x (.*?)(?: \(SKU:| · |$)/) || [])[1] || d;
        const nota = (d.match(/ · Nota: (.*?)(?: · ref#|$)/) || [])[1] || '';
        const motivo = (d.match(/Motivo: (.*?)(?: · ref#|$)/) || [])[1] || '';
        return { ...registro, refId: id ? Number(id) : null, cant, nombre, nota, motivo };
    }

    // Último movimiento de piezas por folio (solicitud, entrega o rechazo)
    async function ultimosMovimientos(folios) {
        const lista = [...new Set((folios || []).map(String))];
        if (!lista.length || typeof supabaseClient === 'undefined') return {};
        const { data } = await supabaseClient.from('historial_orden').select('*')
            .in('folio', lista).in('accion', [ACC.SOLICITUD, ACC.ENTREGADA, ACC.RECHAZO, ACC.INICIO])
            .order('created_at', { ascending: false });
        const res = {};
        (data || []).forEach(r => { if (!res[r.folio]) res[r.folio] = parsear(r); });
        return res;
    }

    async function solicitudesPendientes(ordenes) {
        const esperando = (ordenes || []).filter(o => es(o, E.ESPERA));
        const mov = await ultimosMovimientos(esperando.map(o => o.folio));
        return esperando.map(o => ({ orden: o, sol: mov[String(o.folio)] && mov[String(o.folio)].accion === ACC.SOLICITUD ? mov[String(o.folio)] : null }));
    }

    async function inventario() {
        for (const fn of ['obtener_stock_recepcion', 'obtener_inventario_admin']) {
            try {
                const { data, error } = await supabaseClient.rpc(fn);
                if (!error && Array.isArray(data)) return data;
            } catch (_) { /* siguiente */ }
        }
        return [];
    }

    // ---------- Ventanas ----------
    function ventana(html, chica) {
        estilos();
        const fondo = document.createElement('div');
        fondo.className = 'rft-fondo';
        fondo.innerHTML = `<div class="rft-caja${chica ? ' chica' : ''}" role="dialog" aria-modal="true">${html}</div>`;
        document.body.appendChild(fondo);
        return fondo;
    }

    function confirmar({ kicker, titulo, texto, boton }) {
        return new Promise(res => {
            const f = ventana(`<div class="rft-cab"><div><div class="rft-kicker">${esc(kicker || 'Confirmar')}</div><div class="rft-titulo">${esc(titulo)}</div></div>
                <button type="button" class="rft-x" data-no aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button></div>
                <div class="rft-cuerpo"><p class="rft-ayuda" style="font-size:.82rem;color:#334155;">${texto}</p>
                <div class="rft-acciones"><button type="button" class="rft-btn" data-no>Cancelar</button><button type="button" class="rft-btn primario" data-si>${esc(boton || 'Aceptar')}</button></div></div>`, true);
            const cerrar = v => { document.removeEventListener('keydown', tecla); f.remove(); res(v); };
            const tecla = e => { if (e.key === 'Escape') cerrar(false); };
            document.addEventListener('keydown', tecla);
            f.addEventListener('click', e => { if (e.target === f || e.target.closest('[data-no]')) cerrar(false); else if (e.target.closest('[data-si]')) cerrar(true); });
            f.querySelector('[data-si]').focus();
        });
    }

    // Técnico: elegir una pieza del inventario y pedirla
    async function abrirPedirPieza(orden) {
        const piezas = await inventario();
        const cats = [...new Set(piezas.map(p => p.categoria).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
        const palabrasEquipo = norm(orden.equipo).split(/[^a-z0-9]+/).filter(w => w.length > 2);
        const compatible = p => { const c = norm(`${p.compatibilidad} ${p.nombre}`); return palabrasEquipo.some(w => c.includes(w)); };
        const hayCompatibles = piezas.some(compatible);
        return new Promise(res => {
            const f = ventana(`<div class="rft-cab"><div><div class="rft-kicker">Pedir pieza · #${esc(orden.folio)}</div><div class="rft-titulo">Inventario disponible</div>
                    <small class="rft-sub">${esc(orden.equipo || 'Equipo')}${orden.falla ? ' · ' + esc(orden.falla) : ''}</small></div>
                    <button type="button" class="rft-x" data-cerrar aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button></div>
                <div class="rft-cuerpo">
                    <div class="rft-filtros">
                        <label class="rft-buscar"><i class="fa-solid fa-magnifying-glass"></i><input type="search" data-f="buscar" placeholder="Nombre, SKU o modelo..." autocomplete="off"></label>
                        <select data-f="cat" aria-label="Categoría"><option value="">Todas las categorías</option>${cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('')}</select>
                        <select data-f="stock" aria-label="Existencias"><option value="con">Solo con stock</option><option value="">Todas las piezas</option></select>
                    </div>
                    <label class="rft-check"><input type="checkbox" data-f="compat" ${hayCompatibles ? 'checked' : ''}> Solo compatibles con este equipo</label>
                    <p class="rft-ayuda" data-conteo></p>
                    <div class="rft-lista" data-lista></div>
                    <div class="rft-pie">
                        <div><label>Cantidad</label><input type="number" class="rft-input" data-cant min="1" value="1"></div>
                        <div><label>Nota para recepción (opcional)</label><input type="text" class="rft-input" data-nota maxlength="140" placeholder="Ej. la pantalla trae el flex dañado"></div>
                    </div>
                    <p class="rft-resumen" data-resumen>Elige una pieza de la lista.</p>
                    <div class="rft-acciones"><button type="button" class="rft-btn" data-cerrar>Cancelar</button><button type="button" class="rft-btn primario" data-enviar disabled><i class="fa-solid fa-paper-plane"></i> Enviar solicitud</button></div>
                </div>`);
            let sel = null, pagina = 0;
            const $ = s => f.querySelector(s);
            const pintar = () => {
                const t = norm($('[data-f="buscar"]').value), cat = $('[data-f="cat"]').value, st = $('[data-f="stock"]').value, cmp = $('[data-f="compat"]').checked;
                const lista = piezas.filter(p => {
                    if (t && !norm(`${p.nombre} ${p.sku} ${p.compatibilidad}`).includes(t)) return false;
                    if (cat && p.categoria !== cat) return false;
                    if (st === 'con' && !(Number(p.stock) > 0)) return false;
                    if (cmp && !compatible(p)) return false;
                    return true;
                }).sort((a, b) => (Number(b.stock) > 0) - (Number(a.stock) > 0) || String(a.nombre).localeCompare(String(b.nombre), 'es'));
                const porPag = 5, pags = Math.max(1, Math.ceil(lista.length / porPag));
                pagina = Math.min(pagina, pags - 1);
                $('[data-conteo]').textContent = `${lista.length} pieza(s) encontradas.`;
                $('[data-lista]').innerHTML = lista.length ? lista.slice(pagina * porPag, pagina * porPag + porPag).map(p => {
                    const s = Number(p.stock) || 0;
                    return `<button type="button" class="rft-fila${sel && sel.id === p.id ? ' activo' : ''}" data-id="${esc(p.id)}" ${s > 0 ? '' : 'disabled'}>
                        <span><strong>${esc(p.nombre)}</strong><small>${esc(p.sku || 'Sin SKU')} · ${esc(p.categoria || '')}</small></span>
                        <small>${esc(p.compatibilidad || 'Universal')}</small>
                        <span class="rft-stock${s === 0 ? ' cero' : (s <= 3 ? ' bajo' : '')}">${s} pza${s === 1 ? '' : 's'}</span></button>`;
                }).join('') + (pags > 1 ? `<div class="rft-pag"><button type="button" data-pag="-1" ${pagina === 0 ? 'disabled' : ''}>Anterior</button><span>Página ${pagina + 1} de ${pags}</span><button type="button" data-pag="1" ${pagina >= pags - 1 ? 'disabled' : ''}>Siguiente</button></div>` : '')
                    : `<div class="rft-vacio">No hay piezas con esos filtros.${cmp ? ' Prueba quitando "Solo compatibles".' : ''}</div>`;
                resumen();
            };
            const resumen = () => {
                const cant = Math.max(1, parseInt($('[data-cant]').value, 10) || 1);
                const ok = sel && cant <= Number(sel.stock);
                $('[data-resumen]').innerHTML = !sel ? 'Elige una pieza de la lista.'
                    : (ok ? `Se pedirá <b>${cant}x ${esc(sel.nombre)}</b>. La orden pasará a <b>${E.ESPERA}</b> hasta que recepción te la entregue.`
                        : `Solo hay ${Number(sel.stock)} pieza(s) de ${esc(sel.nombre)}.`);
                $('[data-enviar]').disabled = !ok;
            };
            const cerrar = v => { document.removeEventListener('keydown', tecla); f.remove(); res(v); };
            const tecla = e => { if (e.key === 'Escape') cerrar(false); };
            document.addEventListener('keydown', tecla);
            f.addEventListener('input', e => { if (e.target.matches('[data-f="buscar"]')) { pagina = 0; pintar(); } else if (e.target.matches('[data-cant]')) resumen(); });
            f.addEventListener('change', e => { if (e.target.matches('[data-f]')) { pagina = 0; pintar(); } });
            f.addEventListener('click', async e => {
                if (e.target === f || e.target.closest('[data-cerrar]')) { cerrar(false); return; }
                const pag = e.target.closest('[data-pag]');
                if (pag && !pag.disabled) { pagina += Number(pag.dataset.pag); pintar(); return; }
                const fila = e.target.closest('.rft-fila');
                if (fila && !fila.disabled) {
                    sel = piezas.find(p => String(p.id) === fila.dataset.id) || null;
                    $('[data-cant]').max = sel ? sel.stock : '';
                    f.querySelectorAll('.rft-fila').forEach(b => b.classList.toggle('activo', b === fila));
                    resumen(); return;
                }
                const enviar = e.target.closest('[data-enviar]');
                if (enviar && !enviar.disabled && sel) {
                    enviar.disabled = true;
                    const cant = Math.max(1, parseInt($('[data-cant]').value, 10) || 1);
                    const nota = $('[data-nota]').value.trim().replace(/·/g, '-');
                    const detalle = `${cant}x ${sel.nombre}${sel.sku ? ` (SKU: ${sel.sku})` : ''}${nota ? ` · Nota: ${nota}` : ''} · ref#${sel.id}`;
                    try {
                        const ok = await cambiarEstado(orden, E.ESPERA, { accion: ACC.SOLICITUD, detalle });
                        if (!ok) throw new Error('La orden ya no está disponible.');
                        cerrar(true);
                    } catch (err) {
                        $('[data-resumen]').innerHTML = `<span style="color:#b91c1c;">No se pudo enviar: ${esc(err.message || err)}</span>`;
                        enviar.disabled = false;
                    }
                }
            });
            pintar();
            $('[data-f="buscar"]').focus();
        });
    }

    // Recepción: ver solicitudes, aprobar (descuenta stock) o rechazar
    async function abrirSolicitudes(ordenes, alCambiar) {
        let items = await solicitudesPendientes(ordenes);
        let piezas = await inventario();
        const f = ventana(`<div class="rft-cab"><div><div class="rft-kicker">Taller</div><div class="rft-titulo">Solicitudes de piezas</div>
                <small class="rft-sub">Al aprobar se descuenta del stock y el equipo pasa a ${E.REPAR}.</small></div>
                <button type="button" class="rft-x" data-cerrar aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button></div>
            <div class="rft-cuerpo"><div class="rft-lista" data-lista></div></div>`);
        const $ = s => f.querySelector(s);
        const pintar = () => {
            $('[data-lista]').innerHTML = items.length ? items.map(({ orden: o, sol }, i) => {
                const p = sol && piezas.find(x => String(x.id) === String(sol.refId));
                const stock = p ? Number(p.stock) || 0 : 0;
                const alcanza = p && stock >= sol.cant;
                const hora = sol ? new Date(sol.created_at).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
                return `<div class="rft-sol" data-i="${i}">
                    <div class="rft-sol-cab"><b>#${esc(o.folio)} · ${esc(o.equipo || 'Equipo')}</b><small>${esc(o.tecnico || 'Sin técnico')}${hora ? ' · ' + esc(hora) : ''}</small></div>
                    <div class="rft-sol-pieza">${sol ? `<b>${sol.cant}x ${esc(sol.nombre)}</b> · <em>${p ? `hay ${stock} en stock${p.precio_venta ? ' · ' + dinero(p.precio_venta) + ' c/u' : ''}` : 'la pieza ya no está en el inventario'}</em>${sol.nota ? `<br><em>Nota: ${esc(sol.nota)}</em>` : ''}` : '<em>No se encontró el detalle de la solicitud.</em>'}</div>
                    <div class="rft-sol-acc">
                        <button type="button" class="rft-btn primario" data-aprobar ${alcanza ? '' : 'disabled'} title="${alcanza ? '' : 'No hay stock suficiente'}"><i class="fa-solid fa-check"></i> Aprobar y entregar</button>
                        <input type="text" class="rft-input rft-motivo" data-motivo placeholder="Motivo si la rechazas (ej. sin stock)" maxlength="120">
                        <button type="button" class="rft-btn peligro" data-rechazar><i class="fa-solid fa-xmark"></i> Rechazar</button>
                    </div></div>`;
            }).join('') : '<div class="rft-vacio">No hay solicitudes pendientes.</div>';
        };
        const cerrar = () => { document.removeEventListener('keydown', tecla); f.remove(); };
        const tecla = e => { if (e.key === 'Escape') cerrar(); };
        document.addEventListener('keydown', tecla);
        f.addEventListener('click', async e => {
            if (e.target === f || e.target.closest('[data-cerrar]')) { cerrar(); return; }
            const caja = e.target.closest('.rft-sol');
            if (!caja) return;
            const { orden: o, sol } = items[Number(caja.dataset.i)];
            const btn = e.target.closest('[data-aprobar], [data-rechazar]');
            if (!btn || btn.disabled) return;
            caja.querySelectorAll('button').forEach(b => { b.disabled = true; });
            try {
                if (btn.matches('[data-aprobar]')) {
                    piezas = await inventario();
                    const p = piezas.find(x => String(x.id) === String(sol.refId));
                    if (!p || Number(p.stock) < sol.cant) throw new Error('Ya no hay stock suficiente.');
                    const { error } = await supabaseClient.rpc('actualizar_stock_refaccion_admin', { p_id: Number(p.id), p_nuevo_stock: Number(p.stock) - sol.cant });
                    if (error) throw error;
                    p.stock = Number(p.stock) - sol.cant;
                    await cambiarEstado(o, E.REPAR, { desde: E.ESPERA, accion: ACC.ENTREGADA, detalle: `${sol.cant}x ${sol.nombre} entregada a ${o.tecnico || 'técnico'} · ref#${p.id}` });
                } else {
                    const motivo = caja.querySelector('[data-motivo]').value.trim().replace(/·/g, '-') || 'Sin motivo';
                    await cambiarEstado(o, E.DIAG, { desde: E.ESPERA, accion: ACC.RECHAZO, detalle: `${sol ? sol.cant + 'x ' + sol.nombre : 'Pieza'} · Motivo: ${motivo}${sol && sol.refId ? ' · ref#' + sol.refId : ''}` });
                }
                items = items.filter(x => x.orden !== o);
                pintar();
                if (typeof alCambiar === 'function') alCambiar();
            } catch (err) {
                caja.querySelector('.rft-sol-pieza').insertAdjacentHTML('beforeend', `<br><span style="color:#b91c1c;">No se pudo: ${esc(err.message || err)}</span>`);
                caja.querySelectorAll('button').forEach(b => { b.disabled = false; });
            }
        });
        pintar();
    }

    // Botones del técnico según el estado de la orden (para la fila "Más acciones")
    function botonesTecnico(orden, movimiento) {
        const grupo = typeof window.repairflowGrupoEstado === 'function' ? window.repairflowGrupoEstado(orden.estatus) : 'proceso';
        if (grupo !== 'proceso') return '';
        const f = esc(orden.folio);
        let nota = '';
        if (es(orden, E.ESPERA)) {
            const pedido = movimiento && movimiento.accion === ACC.SOLICITUD ? `${movimiento.cant}x ${esc(movimiento.nombre)}` : 'tu pieza';
            return `<div class="rft-flujo"><span class="rft-nota info"><i class="fa-solid fa-hourglass-half"></i> Esperando que recepción te entregue ${pedido}.</span></div>`;
        }
        if (movimiento && movimiento.accion === ACC.RECHAZO) {
            nota = `<span class="rft-nota aviso"><i class="fa-solid fa-circle-exclamation"></i> Recepción rechazó ${esc(movimiento.nombre)}: ${esc(movimiento.motivo || 'sin motivo')}</span>`;
        }
        // Solo cuenta como "en reparación" si el técnico lo decidió: reparó sin pieza o recibió su pieza.
        // Si el estatus dice En reparación pero no hay ninguna de esas dos acciones, debe elegir primero.
        const decidio = Boolean(movimiento && [ACC.INICIO, ACC.ENTREGADA].includes(movimiento.accion));
        const enRep = es(orden, E.REPAR) && decidio;
        if (enRep) nota += `<span class="rft-nota info"><i class="fa-solid fa-screwdriver-wrench"></i> Ya está en reparación. Si necesitas una pieza, pídela; cuando acabes, marca Terminé.</span>`;
        else if (!movimiento || movimiento.accion !== ACC.RECHAZO) nota += `<span class="rft-nota aviso"><i class="fa-solid fa-circle-question"></i> Indica si necesitas pieza o si la reparas sin pieza. "Terminé" se activa después.</span>`;
        // "Terminé" bloqueado hasta que el técnico elija pedir pieza (y la reciba) o reparar sin pieza
        const bloqueo = enRep ? '' : ' disabled title="Primero elige Pedir pieza o Reparar sin pieza"';
        return `<div class="rft-flujo">${nota}
            <button type="button" class="rft-btn" data-rft="pedir" data-folio="${f}"><i class="fa-solid fa-screwdriver-wrench"></i> Pedir pieza</button>
            ${enRep ? '' : `<button type="button" class="rft-btn" data-rft="sinpieza" data-folio="${f}"><i class="fa-solid fa-play"></i> Reparar sin pieza</button>`}
            <button type="button" class="rft-btn primario" data-rft="termine" data-folio="${f}"${bloqueo}><i class="fa-solid fa-flag-checkered"></i> Terminé</button>
        </div>`;
    }

    // Acción de un botón del técnico; devuelve true si cambió algo
    async function accionTecnico(tipo, orden) {
        estilos();
        if (tipo === 'pedir') return abrirPedirPieza(orden);
        if (tipo === 'sinpieza') {
            if (!await confirmar({ kicker: `#${orden.folio}`, titulo: 'Reparar sin pieza', texto: `El equipo pasará a <b>${E.REPAR}</b>.`, boton: 'Iniciar reparación' })) return false;
            return cambiarEstado(orden, E.REPAR, { accion: 'Reparación iniciada', detalle: 'El técnico inició la reparación sin piezas' });
        }
        if (tipo === 'termine') {
            if (!await confirmar({ kicker: `#${orden.folio}`, titulo: '¿Terminaste este equipo?', texto: `Pasará a <b>${E.LISTO}</b> y recepción podrá avisar al cliente.`, boton: 'Sí, terminé' })) return false;
            return cambiarEstado(orden, E.LISTO, { accion: 'Reparación terminada', detalle: 'El técnico marcó el equipo como terminado' });
        }
        return false;
    }

    if (document.head) estilos(); else document.addEventListener('DOMContentLoaded', estilos);

    window.rfTaller = { E, estilos, autoDiagnostico, ultimosMovimientos, solicitudesPendientes, abrirSolicitudes, abrirPedirPieza, botonesTecnico, accionTecnico, confirmar };
})();
