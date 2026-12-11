/* =========================================================
   RFFechaPop: panel de fecha desplegable (mismo diseño que el panel
   de administración): atajos (Hoy, Ayer, Esta semana...), rango
   personalizado y "Limpiar fecha" (regresa al valor por defecto).
   Estructura: .rf-pop.rf-pop-fecha[data-por-defecto] con
   .rf-pop-btn > .rf-pop-label, .rf-pop-panel con [data-periodo],
   input[data-rango="desde|hasta"], .rf-pop-limpiar-fecha, .rf-pop-apply
   y un <select class="rf-pop-periodo" hidden> que guarda el periodo.
   Uso: RFFechaPop.init(pop, refrescar) · RFFechaPop.limpiar(pop)
        RFFechaPop.rango(pop) -> { periodo, desde, hasta } (desde/hasta '' = sin límite)
   ========================================================= */
(function () {
    const CSS = `
.rf-pop { position: relative; min-width: 0; }
.rf-pop-btn { display: flex !important; align-items: center; gap: 7px; width: 100%; text-align: left; cursor: pointer; background: #f8fafc; color: #1e293b; border: 1px solid #cbd5e1; border-radius: 8px; padding: 7px 10px; font: inherit; font-size: .79rem; box-sizing: border-box; }
.rf-pop-btn > i:first-child { color: #64748b; font-size: .78rem; }
.rf-pop-label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rf-pop-caret { color: #94a3b8; font-size: .62rem; transition: transform .15s; }
.rf-pop.abierto .rf-pop-caret { transform: rotate(180deg); }
.rf-pop-btn.con-valor { border-color: #93c5fd !important; background: #eff6ff; color: #1e3a8a; font-weight: 600; }
.rf-pop-btn.con-valor > i:first-child { color: #2563eb; }
.rf-pop-panel { position: absolute; z-index: 60; top: calc(100% + 5px); left: 0; width: 312px; padding: 12px; box-sizing: border-box; background: #fff; border: 1px solid #e2e8f0; border-radius: 11px; box-shadow: 0 14px 34px rgba(15, 23, 42, .16); }
.rf-pop-panel-right { left: auto; right: 0; }
.rf-pop-title { font-size: .64rem; font-weight: 700; letter-spacing: .05em; text-transform: uppercase; color: #64748b; margin: 0 0 7px; }
.rf-pop-title + .rf-pop-chips, .rf-pop-title + .rf-pop-range { margin-bottom: 12px; }
.rf-pop-chips { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.rf-pop-chips button { padding: 7px 8px; border: 1px solid #e2e8f0; border-radius: 7px; background: #f8fafc; font: inherit; font-size: .74rem; font-weight: 600; color: #334155; cursor: pointer; text-align: center; }
.rf-pop-chips button:hover { border-color: #93c5fd; background: #eff6ff; }
.rf-pop-chips button.activo { border-color: #2563eb; background: #2563eb; color: #fff; }
.rf-pop-chips > .rf-chip-ancho { grid-column: 1 / -1; }
.rf-pop-range { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.rf-pop-range label { display: flex; flex-direction: column; gap: 3px; font-size: .68rem; font-weight: 600; color: #475569; }
.rf-pop-range input { width: 100%; min-width: 0; box-sizing: border-box; padding: 6px 8px; border: 1px solid #cbd5e1; border-radius: 7px; font: inherit; font-size: .76rem; color: #0f172a; background: #fff; }
.rf-pop-range input:focus { outline: none; border-color: #2563eb; box-shadow: 0 0 0 3px rgba(37, 99, 235, .12); }
.rf-pop-actions { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding-top: 10px; border-top: 1px solid #f1f5f9; }
.rf-pop-link { border: 0; background: none; padding: 4px 0; font: inherit; font-size: .72rem; font-weight: 600; color: #64748b; cursor: pointer; text-align: left; }
.rf-pop-link:hover { color: #b91c1c; }
.rf-pop-apply { border: 0; border-radius: 7px; padding: 7px 12px; background: #1e40af; color: #fff; font: inherit; font-size: .74rem; font-weight: 700; cursor: pointer; white-space: nowrap; }
.rf-pop-apply:hover { background: #1d4ed8; }
@media (max-width: 760px) { .rf-pop-panel, .rf-pop-panel-right { left: 0; right: auto; width: min(312px, calc(100vw - 32px)); } }`;

    let cssListo = false;
    function ponerCss() {
        if (cssListo) return;
        cssListo = true;
        const st = document.createElement('style');
        st.id = 'rfFechaPopCss';
        st.textContent = CSS;
        document.head.appendChild(st);
    }

    const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const corta = v => (v ? `${v.slice(8, 10)}/${v.slice(5, 7)}/${v.slice(0, 4)}` : '');
    const sel = pop => pop?.querySelector('select.rf-pop-periodo');

    function actualizar(pop) {
        const s = sel(pop);
        if (!s) return;
        const porDefecto = pop.dataset.porDefecto || 'todo';
        const optRango = s.querySelector('option[value="rango"]');
        if (optRango) {
            const { desde, hasta } = s.rfRango || {};
            optRango.textContent = desde && hasta ? `${corta(desde)} – ${corta(hasta)}`
                : desde ? `Desde ${corta(desde)}` : hasta ? `Hasta ${corta(hasta)}` : 'Rango personalizado';
        }
        const lbl = pop.querySelector('.rf-pop-label');
        if (lbl) lbl.textContent = s.selectedOptions[0]?.textContent || '';
        pop.querySelectorAll('[data-periodo]').forEach(b => b.classList.toggle('activo', b.dataset.periodo === s.value));
        pop.querySelector('.rf-pop-btn')?.classList.toggle('con-valor', s.value !== porDefecto);
    }

    function cerrarTodos(excepto) {
        document.querySelectorAll('.rf-pop.abierto').forEach(p => {
            if (p === excepto) return;
            p.querySelector('.rf-pop-panel').hidden = true;
            p.querySelector('.rf-pop-btn')?.setAttribute('aria-expanded', 'false');
            p.classList.remove('abierto');
        });
    }

    function limpiar(pop) {
        const s = sel(pop);
        if (s) { s.value = pop.dataset.porDefecto || 'todo'; s.rfRango = { desde: '', hasta: '' }; }
        pop.querySelectorAll('input[data-rango]').forEach(i => { i.value = ''; });
        actualizar(pop);
    }

    function init(pop, refrescar) {
        if (!pop || pop.dataset.rfFechaListo) return;
        pop.dataset.rfFechaListo = '1';
        ponerCss();
        const s = sel(pop);
        if (s && !s.rfRango) s.rfRango = { desde: '', hasta: '' };
        const btn = pop.querySelector('.rf-pop-btn');
        const panel = pop.querySelector('.rf-pop-panel');
        const desde = pop.querySelector('input[data-rango="desde"]');
        const hasta = pop.querySelector('input[data-rango="hasta"]');
        btn?.addEventListener('click', () => {
            const abrir = panel.hidden;
            cerrarTodos(pop);
            panel.hidden = !abrir;
            pop.classList.toggle('abierto', abrir);
            btn.setAttribute('aria-expanded', String(abrir));
        });
        if (!window.rfFechaPopGlobal) {
            window.rfFechaPopGlobal = true;
            document.addEventListener('mousedown', e => { if (!e.target.closest?.('.rf-pop')) cerrarTodos(); });
            document.addEventListener('keydown', e => { if (e.key === 'Escape') cerrarTodos(); });
        }
        const listo = () => { cerrarTodos(); actualizar(pop); refrescar?.(); };
        pop.querySelectorAll('[data-periodo]').forEach(b => b.addEventListener('click', () => {
            if (s) { s.value = b.dataset.periodo; s.rfRango = { desde: '', hasta: '' }; }
            if (desde) desde.value = '';
            if (hasta) hasta.value = '';
            listo();
        }));
        pop.querySelector('.rf-pop-limpiar-fecha')?.addEventListener('click', () => { limpiar(pop); listo(); });
        const aplicar = pop.querySelector('.rf-pop-apply');
        aplicar?.addEventListener('click', () => {
            let d = desde?.value || '', h = hasta?.value || '';
            if (!d && !h) { desde?.focus(); return; }
            if (d && h && d > h) [d, h] = [h, d];
            if (desde) desde.value = d;
            if (hasta) hasta.value = h;
            if (s) { s.rfRango = { desde: d, hasta: h }; s.value = 'rango'; }
            listo();
        });
        [desde, hasta].forEach(inp => inp?.addEventListener('keydown', e => { if (e.key === 'Enter') aplicar?.click(); }));
        actualizar(pop);
    }

    // Fechas límite del periodo elegido (AAAA-MM-DD); '' = sin límite
    function rango(pop) {
        const s = sel(pop);
        const periodo = s?.value || pop?.dataset.porDefecto || 'todo';
        const ahora = new Date();
        const hoy = iso(ahora);
        const dia = (n) => iso(new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() + n, 12));
        switch (periodo) {
            case 'hoy': return { periodo, desde: hoy, hasta: hoy };
            case 'ayer': return { periodo, desde: dia(-1), hasta: dia(-1) };
            case 'semana_actual': return { periodo, desde: dia(-((ahora.getDay() + 6) % 7)), hasta: hoy };
            case 'semana': return { periodo, desde: dia(-6), hasta: hoy };
            case 'mes': return { periodo, desde: iso(new Date(ahora.getFullYear(), ahora.getMonth(), 1, 12)), hasta: hoy };
            case 'mes_pasado': return { periodo, desde: iso(new Date(ahora.getFullYear(), ahora.getMonth() - 1, 1, 12)), hasta: iso(new Date(ahora.getFullYear(), ahora.getMonth(), 0, 12)) };
            case 'anio': return { periodo, desde: iso(new Date(ahora.getFullYear(), 0, 1, 12)), hasta: hoy };
            case 'rango': { const r = s?.rfRango || {}; return { periodo, desde: r.desde || '', hasta: r.hasta || '' }; }
            default: return { periodo: 'todo', desde: '', hasta: '' };
        }
    }

    window.RFFechaPop = { init, limpiar, rango, actualizar };
})();
