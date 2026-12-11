/* =========================================================
   Mi desempeño (portal del técnico)
   Ventana con filtros (fecha, prioridad, resultado), métricas,
   tabla de 8 filas y reporte Excel / PDF con lo mismo que se ve.
   - Terminadas: cuentan en la fecha en que el técnico las terminó
     (historial "Reparación terminada" / "Estatus: Listo para entrega").
   - En curso y canceladas: cuentan en la fecha de su cita.
   ========================================================= */
(function () {
    'use strict';

    const POR_PAGINA = 8;
    const estado = { pagina: 0, historial: new Map(), cargando: false, abierto: false };

    const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const isoLocal = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const corta = iso => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—');
    const dinero = v => `$${(Number(v) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const diasEntre = (a, b) => {
        if (!a || !b) return null;
        const [y1, m1, d1] = a.split('-').map(Number);
        const [y2, m2, d2] = b.split('-').map(Number);
        return Math.max(0, Math.round((new Date(y2, m2 - 1, d2, 12) - new Date(y1, m1 - 1, d1, 12)) / 86400000));
    };
    const ordenesTec = () => (typeof misOrdenesAgenda !== 'undefined' ? misOrdenesAgenda : []);
    const nombreTec = () => localStorage.getItem('userName') || document.getElementById('userNameDisplay')?.textContent.trim() || 'Técnico';
    const rolTec = () => (norm(localStorage.getItem('userRole')).includes('ingenier') ? 'Ingeniera/o' : 'Técnica/o');

    // ---------- Datos ----------
    async function cargarHistorial() {
        if (typeof supabaseClient === 'undefined') return;
        const folios = ordenesTec().map(o => String(o.folio)).filter(Boolean);
        const mapa = new Map();
        for (let i = 0; i < folios.length; i += 150) {
            const { data, error } = await supabaseClient.from('historial_orden')
                .select('folio,accion,created_at')
                .in('folio', folios.slice(i, i + 150))
                .or('accion.eq.Reparación terminada,accion.ilike.Estatus: Listo%,accion.eq.Solicitud de pieza')
                .order('id');
            if (error) { console.warn('Desempeño:', error.message); break; }
            (data || []).forEach(h => {
                const fila = mapa.get(String(h.folio)) || { listo: '', piezas: 0 };
                if (h.accion === 'Solicitud de pieza') fila.piezas += 1;
                else fila.listo = isoLocal(new Date(h.created_at)); // la más reciente gana
                mapa.set(String(h.folio), fila);
            });
        }
        estado.historial = mapa;
    }

    function resultado(o) {
        const est = norm(o.estatus);
        if (/cancel/.test(est)) return 'Cancelada';
        if (typeof esOrdenEntregada === 'function' ? esOrdenEntregada(o) : est === 'entregado') return 'Entregada';
        if ((typeof esOrdenLista === 'function' && esOrdenLista(o)) || /resguardo|abandon/.test(est)) return 'Terminada';
        return 'En curso';
    }

    function filasBase() {
        return ordenesTec().map(o => {
            const h = estado.historial.get(String(o.folio)) || { listo: '', piezas: 0 };
            const res = resultado(o);
            const terminada = res === 'Terminada' || res === 'Entregada';
            const ingreso = String(o.fecha || o.created_at || '').slice(0, 10);
            const cita = String(o.fecha_cita || o.fecha || o.created_at || '').slice(0, 10);
            const fecha = terminada ? (h.listo || cita) : cita;
            return {
                o, res, terminada, fecha, piezas: h.piezas,
                dias: terminada && h.listo ? diasEntre(ingreso, h.listo) : null,
                prioridad: norm(o.prioridad || 'normal'),
                importe: Number(o.costo) || 0
            };
        });
    }

    function filtradas() {
        const caja = document.getElementById('tdModal');
        if (!caja) return [];
        const { desde, hasta } = window.RFFechaPop?.rango(caja.querySelector('#tdPopFecha')) || { desde: '', hasta: '' };
        const prio = caja.querySelector('#tdPrioridad').value;
        const res = caja.querySelector('#tdResultado').value;
        return filasBase()
            .filter(f => (!desde || (f.fecha && f.fecha >= desde)) && (!hasta || (f.fecha && f.fecha <= hasta)))
            .filter(f => !prio || f.prioridad === prio)
            .filter(f => !res || (res === 'terminadas' ? f.terminada : (res === 'curso' ? f.res === 'En curso' : f.res === 'Cancelada')))
            .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)) || String(b.o.folio).localeCompare(String(a.o.folio)));
    }

    function metricas(lista) {
        const term = lista.filter(f => f.terminada);
        const conDias = term.filter(f => f.dias !== null);
        const urg = lista.filter(f => f.prioridad === 'urgente');
        return {
            total: lista.length,
            terminadas: term.length,
            tasa: lista.length ? term.length / lista.length : 0,
            promedio: conDias.length ? conDias.reduce((s, f) => s + f.dias, 0) / conDias.length : null,
            generado: term.reduce((s, f) => s + f.importe, 0),
            urgentes: urg.length,
            urgentesTerm: urg.filter(f => f.terminada).length,
            garantias: lista.filter(f => f.prioridad === 'garantia').length,
            piezas: lista.reduce((s, f) => s + f.piezas, 0)
        };
    }

    // ---------- Vista ----------
    const etiquetaPrio = p => (p === 'urgente' ? 'Urgente' : (p === 'garantia' ? 'Garantía' : 'Normal'));
    const clasePrio = p => (p === 'urgente' ? 'td-b-rojo' : (p === 'garantia' ? 'td-b-ambar' : 'td-b-gris'));
    const claseRes = r => (r === 'En curso' ? 'td-b-ambar' : (r === 'Cancelada' ? 'td-b-gris' : 'td-b-azul'));

    function pintar() {
        const caja = document.getElementById('tdModal');
        if (!caja || !estado.abierto) return;
        const lista = filtradas();
        const m = metricas(lista);
        const poner = (sel, v) => { const el = caja.querySelector(sel); if (el) el.textContent = v; };
        poner('[data-k="total"]', m.total);
        poner('[data-k="terminadas"]', m.terminadas);
        poner('[data-k="tasa"]', m.total ? `${Math.round(m.tasa * 100)}% de sus órdenes` : 'Sin órdenes');
        poner('[data-k="promedio"]', m.promedio === null ? '—' : `${m.promedio.toFixed(1)} días`);
        poner('[data-k="generado"]', dinero(m.generado));
        poner('[data-k="extra"]', `Urgentes terminadas: ${m.urgentesTerm} de ${m.urgentes} · Garantías: ${m.garantias} · Piezas pedidas: ${m.piezas}`);
        poner('[data-k="leyenda"]', [caja.querySelector('#tdPopFecha .rf-pop-label')?.textContent.trim(),
            caja.querySelector('#tdPrioridad').selectedOptions[0]?.textContent,
            caja.querySelector('#tdResultado').selectedOptions[0]?.textContent].filter(Boolean).join(' · '));

        const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
        estado.pagina = Math.min(estado.pagina, paginas - 1);
        const visibles = lista.slice(estado.pagina * POR_PAGINA, (estado.pagina + 1) * POR_PAGINA);
        const tbody = caja.querySelector('#tdTabla');
        tbody.innerHTML = estado.cargando && !lista.length
            ? '<tr><td colspan="6" class="td-vacio">Cargando…</td></tr>'
            : (visibles.length ? visibles.map(f => `<tr>
                <td>${corta(f.fecha)}</td>
                <td class="td-folio">#${esc(f.o.folio)}</td>
                <td><b>${esc(f.o.equipo || 'Equipo')}</b><small>${esc(f.o.falla || f.o.diagnostico || '')}</small></td>
                <td><span class="td-badge ${clasePrio(f.prioridad)}">${etiquetaPrio(f.prioridad)}</span></td>
                <td><span class="td-badge ${claseRes(f.res)}">${f.res}</span></td>
                <td class="td-num">${f.dias === null ? '—' : (f.dias === 0 ? 'Mismo día' : `${f.dias} día${f.dias === 1 ? '' : 's'}`)}</td>
            </tr>`).join('') : '<tr><td colspan="6" class="td-vacio">No hay órdenes con estos filtros.</td></tr>');
        // Relleno para que la tabla no cambie de alto entre páginas
        const faltan = visibles.length ? POR_PAGINA - visibles.length : 0;
        if (faltan > 0 && paginas > 1) tbody.insertAdjacentHTML('beforeend', '<tr class="td-relleno"><td colspan="6"></td></tr>'.repeat(faltan));
        poner('[data-k="pagina"]', lista.length ? `Página ${estado.pagina + 1} de ${paginas} · ${lista.length} órdenes` : '');
        caja.querySelector('[data-pag="-1"]').disabled = estado.pagina === 0;
        caja.querySelector('[data-pag="1"]').disabled = estado.pagina >= paginas - 1;
        caja.querySelectorAll('.td-reporte button').forEach(b => { b.disabled = !lista.length; });
    }

    function spec() {
        const caja = document.getElementById('tdModal');
        const lista = filtradas();
        const m = metricas(lista);
        const nombre = nombreTec();
        return {
            titulo: 'Reporte de desempeño',
            descripcion: `Órdenes atendidas por ${nombre} según los filtros elegidos en "Mi desempeño". Las terminadas cuentan en la fecha en que se terminaron; las demás, en la fecha de su cita.`,
            archivo: `RepairFlow_Desempeno_${nombre.split(' ')[0] || 'Tecnico'}`,
            filtros: [
                [rolTec(), nombre],
                ['Periodo', caja.querySelector('#tdPopFecha .rf-pop-label')?.textContent.trim() || 'Todo el historial'],
                ['Prioridad', caja.querySelector('#tdPrioridad').selectedOptions[0]?.textContent || 'Todas'],
                ['Resultado', caja.querySelector('#tdResultado').selectedOptions[0]?.textContent || 'Todos']
            ],
            resumen: [
                { etiqueta: 'Órdenes', valor: m.total, tipo: 'numero' },
                { etiqueta: 'Terminadas', valor: m.terminadas, tipo: 'numero' },
                { etiqueta: 'Tasa de terminación', valor: m.tasa, tipo: 'porcentaje' },
                { etiqueta: 'Días promedio de reparación', valor: m.promedio === null ? '—' : Number(m.promedio.toFixed(1)), tipo: m.promedio === null ? 'texto' : 'numero' },
                { etiqueta: 'Importe de lo terminado', valor: m.generado, tipo: 'moneda' },
                { etiqueta: 'Urgentes terminadas', valor: `${m.urgentesTerm} de ${m.urgentes}`, tipo: 'texto' }
            ],
            columnas: [
                { titulo: 'Fecha', tipo: 'fecha', ancho: 12 },
                { titulo: 'Folio', tipo: 'texto', ancho: 11 },
                { titulo: 'Equipo', tipo: 'texto', ancho: 26 },
                { titulo: 'Falla', tipo: 'texto', ancho: 34, pdf: false },
                { titulo: 'Prioridad', tipo: 'texto', ancho: 12 },
                { titulo: 'Resultado', tipo: 'texto', ancho: 13 },
                { titulo: 'Días de reparación', tipo: 'numero', ancho: 13 },
                { titulo: 'Piezas pedidas', tipo: 'numero', ancho: 11, total: true },
                { titulo: 'Importe', tipo: 'moneda', ancho: 14, total: true }
            ],
            filas: lista.map(f => [f.fecha, `#${f.o.folio}`, [f.o.tipo_dispositivo, f.o.equipo].filter(Boolean).join(' · '),
                f.o.falla || f.o.diagnostico || '', etiquetaPrio(f.prioridad), f.res, f.dias === null ? '' : f.dias, f.piezas, f.importe]),
            agruparPor: 5
        };
    }

    // ---------- Ventana ----------
    // Estilos desde que carga la página (el botón se ve bien antes de abrir la ventana)
    function ponerEstilos() {
        if (document.getElementById('tdEstilos')) return;
        const st = document.createElement('style');
        st.id = 'tdEstilos';
        st.textContent = `
#tdModal { position: fixed; inset: 0; z-index: 3000; display: none; align-items: center; justify-content: center; background: rgba(15,23,42,.45); padding: 18px; }
#tdModal.abierto { display: flex; }
.td-caja { width: min(980px, 100%); max-height: calc(100vh - 36px); display: flex; flex-direction: column; background: #fff; border-radius: 16px; box-shadow: 0 24px 60px rgba(15,23,42,.28); overflow: hidden; font-size: .82rem; color: #334155; }
.td-cab { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 16px 20px 12px; border-bottom: 1px solid #f1f5f9; }
.td-kicker { font-size: .66rem; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: #2563eb; }
.td-titulo { font-size: 1.12rem; font-weight: 800; color: #0f172a; }
.td-x { border: 0; background: #f1f5f9; color: #475569; width: 32px; height: 32px; border-radius: 9px; cursor: pointer; font-size: .95rem; }
.td-x:hover { background: #e2e8f0; }
.td-cuerpo { padding: 14px 20px 16px; display: flex; flex-direction: column; gap: 12px; overflow: auto; }
.td-filtros { display: grid; grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr) minmax(0, 1fr) auto; gap: 8px; align-items: center; }
.td-filtros select { width: 100%; min-width: 0; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 8px; background: #f8fafc; font: inherit; font-size: .79rem; color: #1e293b; }
.td-limpiar { border: 1px solid #cbd5e1; background: #fff; color: #334155; border-radius: 8px; padding: 7px 12px; font: inherit; font-size: .78rem; font-weight: 600; cursor: pointer; white-space: nowrap; }
.td-limpiar:hover { border-color: #93c5fd; background: #eff6ff; }
.td-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; }
.td-kpi { border: 1px solid #e2e8f0; border-radius: 12px; padding: 10px 12px; background: #f8fafc; }
.td-kpi.azul { background: #eff6ff; border-color: #bfdbfe; }
.td-kpi h4 { margin: 0; font-size: .64rem; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: #64748b; }
.td-kpi b { display: block; font-size: 1.32rem; font-weight: 800; color: #0f172a; margin-top: 2px; font-family: 'JetBrains Mono', ui-monospace, monospace; }
.td-kpi small { font-size: .7rem; color: #64748b; }
.td-extra { font-size: .74rem; color: #475569; background: #f8fafc; border-radius: 8px; padding: 6px 10px; }
.td-tabla-wrap { border: 1px solid #e2e8f0; border-radius: 10px; overflow: hidden; }
.td-tabla { width: 100%; border-collapse: collapse; table-layout: fixed; }
.td-tabla th { text-align: left; font-size: .64rem; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: #64748b; background: #f8fafc; padding: 8px 10px; border-bottom: 1px solid #e2e8f0; }
.td-tabla td { padding: 7px 10px; border-bottom: 1px solid #f1f5f9; vertical-align: middle; height: 34px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.td-tabla td b { display: block; color: #0f172a; font-weight: 700; overflow: hidden; text-overflow: ellipsis; }
.td-tabla td small { display: block; font-size: .7rem; color: #94a3b8; overflow: hidden; text-overflow: ellipsis; }
.td-tabla tr:last-child td { border-bottom: 0; }
.td-tabla .td-relleno td { border-bottom: 0; }
.td-folio { font-family: 'JetBrains Mono', ui-monospace, monospace; font-weight: 700; color: #1e3a8a; }
.td-num { text-align: right; }
.td-vacio { text-align: center; color: #94a3b8; padding: 22px !important; }
.td-badge { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: .7rem; font-weight: 700; }
.td-b-azul { background: #dbeafe; color: #1e40af; }
.td-b-ambar { background: #fef3c7; color: #92400e; }
.td-b-rojo { background: #fee2e2; color: #b91c1c; }
.td-b-gris { background: #f1f5f9; color: #475569; }
.td-pie { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.td-pag { display: flex; align-items: center; gap: 8px; font-size: .74rem; color: #64748b; }
.td-pag button { border: 1px solid #e2e8f0; background: #fff; border-radius: 7px; padding: 5px 10px; font: inherit; font-size: .74rem; cursor: pointer; color: #334155; }
.td-pag button:disabled { opacity: .45; cursor: default; }
.td-reporte { display: flex; align-items: center; gap: 8px; }
.td-reporte small { font-size: .7rem; color: #64748b; }
.td-reporte small b { color: #1e3a8a; }
.td-reporte button { display: inline-flex; align-items: center; gap: 6px; border: 1px solid #cbd5e1; background: #fff; color: #1e293b; border-radius: 8px; padding: 7px 14px; font: inherit; font-size: .78rem; font-weight: 700; cursor: pointer; }
.td-reporte button.pdf { background: #1e40af; border-color: #1e40af; color: #fff; }
.td-reporte button:hover:not(:disabled) { filter: brightness(.96); }
.td-reporte button:disabled { opacity: .5; cursor: default; }
.rf-welcome-bar .td-abrir { display: inline-flex; align-items: center; gap: 6px; border: 1px solid #2563eb; background: #2563eb; color: #fff; border-radius: 999px; padding: 3px 12px; font: inherit; font-size: .72rem; font-weight: 700; line-height: 1.3; cursor: pointer; box-shadow: 0 1px 2px rgba(37,99,235,.25); }
.rf-welcome-bar .td-abrir:hover { background: #1d4ed8; border-color: #1d4ed8; }
.rf-welcome-bar .td-abrir i { font-size: .72rem; }
@media (max-width: 760px) { .td-filtros { grid-template-columns: 1fr 1fr; } .td-kpis { grid-template-columns: 1fr 1fr; } .td-tabla th:nth-child(4), .td-tabla td:nth-child(4) { display: none; } }`;
        document.head.appendChild(st);
    }

    function crear() {
        if (document.getElementById('tdModal')) return document.getElementById('tdModal');
        ponerEstilos();
        const div = document.createElement('div');
        div.id = 'tdModal';
        div.setAttribute('role', 'dialog');
        div.setAttribute('aria-modal', 'true');
        div.setAttribute('aria-label', 'Mi desempeño');
        div.innerHTML = `
<div class="td-caja">
  <div class="td-cab">
    <div><div class="td-kicker" data-k="quien"></div><div class="td-titulo">Mi desempeño</div></div>
    <button type="button" class="td-x" data-td-cerrar aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button>
  </div>
  <div class="td-cuerpo">
    <div class="td-filtros">
      <div class="rf-pop rf-pop-fecha" id="tdPopFecha" data-por-defecto="semana">
        <button type="button" class="rf-pop-btn" aria-haspopup="dialog" aria-expanded="false">
          <i class="fa-regular fa-calendar"></i><span class="rf-pop-label">Últimos 7 días</span><i class="fa-solid fa-chevron-down rf-pop-caret"></i>
        </button>
        <div class="rf-pop-panel" role="dialog" aria-label="Filtrar por fecha" hidden>
          <div class="rf-pop-chips">
            <button type="button" data-periodo="hoy">Hoy</button>
            <button type="button" data-periodo="ayer">Ayer</button>
            <button type="button" data-periodo="semana">Últimos 7 días</button>
            <button type="button" data-periodo="mes">Este mes</button>
            <button type="button" data-periodo="mes_pasado">Mes pasado</button>
            <button type="button" data-periodo="anio">Este año</button>
            <button type="button" data-periodo="todo" class="rf-chip-ancho">Todo el historial</button>
          </div>
          <div class="rf-pop-title">Rango personalizado</div>
          <div class="rf-pop-range">
            <label>Desde<input type="date" data-rango="desde"></label>
            <label>Hasta<input type="date" data-rango="hasta"></label>
          </div>
          <div class="rf-pop-actions">
            <button type="button" class="rf-pop-link rf-pop-limpiar-fecha" title="Regresa a Últimos 7 días"><i class="fa-solid fa-xmark"></i> Limpiar fecha</button>
            <button type="button" class="rf-pop-apply">Aplicar rango</button>
          </div>
        </div>
        <select class="rf-pop-periodo" hidden aria-hidden="true" tabindex="-1">
          <option value="hoy">Hoy</option><option value="ayer">Ayer</option>
          <option value="semana" selected>Últimos 7 días</option><option value="mes">Este mes</option>
          <option value="mes_pasado">Mes pasado</option><option value="anio">Este año</option>
          <option value="rango">Rango personalizado</option><option value="todo">Todo el historial</option>
        </select>
      </div>
      <select id="tdPrioridad" aria-label="Prioridad">
        <option value="">Todas las prioridades</option><option value="normal">Normal</option>
        <option value="urgente">Urgente</option><option value="garantia">Garantía</option>
      </select>
      <select id="tdResultado" aria-label="Resultado">
        <option value="">Todos los resultados</option><option value="terminadas">Terminadas</option>
        <option value="curso">En curso</option><option value="canceladas">Canceladas</option>
      </select>
      <button type="button" class="td-limpiar" data-td-limpiar><i class="fa-solid fa-filter-circle-xmark"></i> Limpiar</button>
    </div>
    <div class="td-kpis">
      <div class="td-kpi"><h4>Órdenes</h4><b data-k="total">0</b><small>En el periodo</small></div>
      <div class="td-kpi azul"><h4>Terminadas</h4><b data-k="terminadas">0</b><small data-k="tasa"></small></div>
      <div class="td-kpi"><h4>Tiempo promedio</h4><b data-k="promedio">—</b><small>Del ingreso a terminarla</small></div>
      <div class="td-kpi"><h4>Importe terminado</h4><b data-k="generado">$0.00</b><small>Costo de lo que terminaste</small></div>
    </div>
    <div class="td-extra" data-k="extra"></div>
    <div class="td-tabla-wrap">
      <table class="td-tabla">
        <colgroup><col style="width:12%"><col style="width:12%"><col style="width:34%"><col style="width:13%"><col style="width:14%"><col style="width:15%"></colgroup>
        <thead><tr><th>Fecha</th><th>Folio</th><th>Equipo / falla</th><th>Prioridad</th><th>Resultado</th><th class="td-num">Reparación</th></tr></thead>
        <tbody id="tdTabla"></tbody>
      </table>
    </div>
    <div class="td-pie">
      <div class="td-pag"><button type="button" data-pag="-1">Anterior</button><span data-k="pagina"></span><button type="button" data-pag="1">Siguiente</button></div>
      <div class="td-reporte">
        <small>Reporte según: <b data-k="leyenda"></b></small>
        <button type="button" data-td-rep="excel"><i class="fa-solid fa-file-excel"></i> Excel</button>
        <button type="button" class="pdf" data-td-rep="pdf"><i class="fa-solid fa-file-pdf"></i> PDF</button>
      </div>
    </div>
  </div>
</div>`;
        document.body.appendChild(div);

        const repintar = () => { estado.pagina = 0; pintar(); };
        window.RFFechaPop?.init(div.querySelector('#tdPopFecha'), repintar);
        div.querySelector('#tdPrioridad').addEventListener('change', repintar);
        div.querySelector('#tdResultado').addEventListener('change', repintar);
        div.querySelector('[data-td-limpiar]').addEventListener('click', () => {
            window.RFFechaPop?.limpiar(div.querySelector('#tdPopFecha'));
            div.querySelector('#tdPrioridad').value = '';
            div.querySelector('#tdResultado').value = '';
            repintar();
        });
        div.querySelectorAll('[data-pag]').forEach(b => b.addEventListener('click', () => { estado.pagina += Number(b.dataset.pag); pintar(); }));
        div.querySelectorAll('[data-td-rep]').forEach(b => b.addEventListener('click', () => {
            if (!window.RFReporte) { alert('No se cargó el generador de reportes.'); return; }
            const s = spec();
            if (b.dataset.tdRep === 'pdf') window.RFReporte.pdf(s); else window.RFReporte.excel(s);
        }));
        div.querySelector('[data-td-cerrar]').addEventListener('click', cerrar);
        div.addEventListener('mousedown', e => { if (e.target === div) cerrar(); });
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && estado.abierto && !document.querySelector('.rf-pop.abierto')) cerrar(); });
        return div;
    }

    async function abrir() {
        const div = crear();
        div.querySelector('[data-k="quien"]').textContent = `${rolTec()} · ${nombreTec()}`;
        estado.abierto = true;
        estado.pagina = 0;
        div.classList.add('abierto');
        estado.cargando = true;
        pintar();
        await cargarHistorial();
        estado.cargando = false;
        pintar();
    }

    function cerrar() {
        estado.abierto = false;
        document.getElementById('tdModal')?.classList.remove('abierto');
    }

    document.addEventListener('DOMContentLoaded', () => {
        // Botón en la barra de bienvenida
        ponerEstilos();
        const barra = document.querySelector('.rf-welcome-bar');
        if (barra && !document.getElementById('btnMiDesempeno')) {
            const b = document.createElement('button');
            b.type = 'button';
            b.id = 'btnMiDesempeno';
            b.className = 'td-abrir';
            b.innerHTML = '<i class="fa-solid fa-chart-line"></i> Mi desempeño';
            b.title = 'Tus órdenes terminadas, tiempos y reporte en Excel o PDF';
            // Siempre junto al rol (no cambia de lugar al abrir o cerrar la ventana)
            const rol = barra.querySelector('.rf-welcome-role');
            if (rol) rol.after(b); else barra.insertBefore(b, barra.querySelector('.rf-welcome-date'));
            b.addEventListener('click', abrir);
        }
        // En vivo: si la ventana está abierta y cambia algo, se recalcula
        window.RFAgenda?.sincronizar('tec-desempeno', async () => {
            if (!estado.abierto) return;
            await new Promise(r => setTimeout(r, 1500)); // deja que el portal relea sus órdenes
            await cargarHistorial();
            pintar();
        });
    });

    window.RFDesempenoTec = { abrir, cerrar, spec };
})();
