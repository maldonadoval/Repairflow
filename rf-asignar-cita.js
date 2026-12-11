/* =========================================================
   RepairFlow · Ventana "Asignar cita" (la misma de Recepción)
   Uso: const r = await rfAsignarCita.abrir({ ordenes, tecnicos, fecha, excluirFolio, titulo, subtitulo });
   Devuelve { tecnico, fecha, inicio, fin } o null si se cancela.
   ========================================================= */
(function () {
    const CSS = `
#racModal { display:none; position:fixed; inset:0; background:rgba(15,23,42,.55); backdrop-filter:blur(4px); align-items:center; justify-content:center; z-index:2500; padding:16px; }
#racModal * { box-sizing:border-box; }
#racModal .modal-abono-box { background:#fff; width:100%; max-width:720px; border-radius:16px; border:1px solid #e2e8f0; box-shadow:0 20px 45px rgba(15,23,42,.22); overflow:hidden; max-height:calc(100vh - 24px); overflow-y:auto; overscroll-behavior:contain; animation:racPop .2s cubic-bezier(.16,1,.3,1); }
@keyframes racPop { from { opacity:0; transform:translateY(12px) scale(.97); } to { opacity:1; transform:none; } }
#racModal .modal-abono-header { background:#fff; color:#0f172a; border-bottom:1px solid #e2e8f0; padding:15px 18px; display:flex; align-items:center; justify-content:space-between; gap:12px; }
#racModal .rac-kicker { font-size:.7rem; text-transform:uppercase; letter-spacing:.05em; color:#2563eb; font-weight:700; }
#racModal .rac-titulo { font-size:1.02rem; font-weight:800; }
#racModal .rac-sub { display:block; color:#64748b; font-size:.74rem; margin-top:2px; }
#racModal .modal-abono-close { background:#f1f5f9; border:none; color:#475569; width:30px; height:30px; border-radius:8px; cursor:pointer; display:flex; align-items:center; justify-content:center; flex:0 0 auto; }
#racModal .modal-abono-close:hover { background:#e2e8f0; color:#0f172a; }
#racModal .modal-abono-body { padding:12px 18px 8px; }
#racModal .form-group-custom label { display:block; font-size:.77rem; font-weight:600; color:#64748b; margin-bottom:4px; }
#racModal .form-control-custom { width:100%; padding:8px 10px; font:inherit; font-size:.82rem; color:#1e293b; background:#f8fafc; border:1px solid #cbd5e1; border-radius:7px; }
#racModal .form-control-custom:focus { outline:none; background:#fff; border-color:#2563eb; box-shadow:0 0 0 3px rgba(37,99,235,.12); }
#racModal .agenda-picker-controls { display:grid; grid-template-columns:1fr 1fr; gap:10px; align-items:end; margin:12px 0; }
#racModal .rac-dia { grid-template-columns:minmax(0,220px); }
#racModal .rac-dia > [hidden] { display:none; }
#racModal .agenda-horas-libres { grid-template-columns:150px 150px minmax(0,1fr); margin-top:12px; border-top:1px solid #f1f5f9; padding-top:10px; margin-bottom:0; }
#racModal .agenda-picker-summary { display:block; min-height:1em; padding-bottom:9px; color:#64748b; font-size:.68rem; }
#racModal .agenda-picker-error { color:#b91c1c !important; font-weight:600; }
#racModal .agenda-slot-grid { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:6px; max-height:260px; overflow:auto; padding:2px; }
#racModal .agenda-slot { border:1px solid #bfdbfe; border-radius:7px; background:#eff6ff; color:#1e40af; padding:7px 4px; font:inherit; font-size:.72rem; font-weight:700; cursor:pointer; }
#racModal .agenda-slot:hover, #racModal .agenda-slot.selected { background:#2563eb; border-color:#2563eb; color:#fff; }
#racModal .agenda-slot:disabled { background:#f1f5f9; border-color:#e2e8f0; color:#94a3b8; cursor:not-allowed; text-decoration:line-through; }
.rf-linea-dia { grid-column:1/-1; display:flex; flex-direction:column; gap:5px; }
.rf-seg { display:flex; align-items:center; justify-content:space-between; gap:10px; width:100%; box-sizing:border-box; padding:7px 12px; border-radius:8px; font:inherit; font-size:.78rem; text-align:left; }
.rf-seg b { font-family:ui-monospace,SFMono-Regular,Consolas,monospace; font-weight:700; }
.rf-seg small { font-size:.7rem; white-space:nowrap; }
.rf-seg-libre { border:1px solid #bae6fd; background:#e0f2fe; color:#0369a1; font-weight:600; cursor:pointer; }
.rf-seg-libre:hover { background:#d4edfc; border-color:#7dd3fc; }
.rf-seg-libre.activo { background:#e0f2fe; border-color:#38bdf8; box-shadow:inset 0 0 0 1px #38bdf8; color:#0369a1; }
.rf-seg-libre small { color:#0284c7; font-weight:500; }
.rf-seg-cita { background:#f1f5f9; border:1px solid #e2e8f0; border-left:3px solid #94a3b8; color:#475569; }
.rf-seg-cita small { color:#94a3b8; }
.rf-seg-pasado { background:#f8fafc; border:1px solid #f1f5f9; color:#94a3b8; }
#racModal .agenda-empty-preview { color:#64748b; text-align:center; padding:16px; font-size:.8rem; }
#racModal .selector-filtros { display:none; }
#racModal .modo-resumen .selector-filtros { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:8px; margin:0 0 10px; }
#racModal .rac-buscar-grupo { display:none; }
#racModal .modo-resumen .rac-dia { grid-template-columns:minmax(0,1fr) minmax(0,1fr); }
#racModal .modo-resumen .rac-buscar-grupo { display:block; }
#racModal .rac-buscar-grupo label.selector-filtro-buscar { display:flex !important; align-items:center; gap:7px; height:36px; box-sizing:border-box; margin:0; padding:0 10px; font-weight:400; text-transform:none; letter-spacing:0; }
#racModal .modo-resumen .agenda-horas-libres, #racModal .modo-resumen .selector-tip-horas { display:none; }
#racModal .selector-filtros select, #racModal .selector-filtro-buscar { height:34px; border:1px solid #e2e8f0; border-radius:9px; background:#fff; font:inherit; font-size:.78rem; color:#334155; padding:0 8px; min-width:0; }
#racModal .selector-filtro-buscar { display:flex; align-items:center; gap:7px; color:#94a3b8; }
#racModal .selector-filtro-buscar input { border:0; outline:0; background:transparent; font:inherit; color:#0f172a; width:100%; min-width:0; }
#racModal .selector-tip-horas { font-size:.74rem; color:#64748b; margin:0 0 8px; }
#racModal .selector-tec-lista { grid-column:1/-1; display:grid; gap:6px; }
#racModal .selector-tec-ayuda { margin:0 0 4px; color:#64748b; font-size:.76rem; }
#racModal .selector-tec-fila { display:grid; grid-template-columns:minmax(0,1.4fr) minmax(0,1fr) minmax(0,.9fr) 14px; gap:14px; align-items:center; width:100%; padding:10px 12px; border:1px solid #e2e8f0; border-radius:10px; background:#fff; text-align:left; font:inherit; cursor:pointer; color:#0f172a; }
#racModal .selector-tec-fila:hover:not(:disabled) { border-color:#93c5fd; background:#f8fbff; }
#racModal .selector-tec-fila:disabled { opacity:.55; cursor:not-allowed; }
#racModal .selector-tec-fila > i { color:#94a3b8; font-size:.7rem; }
#racModal .selector-tec-nombre { font-weight:700; font-size:.84rem; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
#racModal .selector-tec-nombre small { display:block; font-weight:500; color:#64748b; font-size:.7rem; }
#racModal .selector-tec-ocup { display:grid; gap:3px; }
#racModal .selector-tec-ocup small { color:#64748b; font-size:.7rem; }
#racModal .agenda-resumen-barra { display:block; height:5px; border-radius:3px; background:#eef2f7; overflow:hidden; }
#racModal .agenda-resumen-barra span { display:block; height:100%; border-radius:inherit; background:#3b82f6; }
#racModal .selector-medio .agenda-resumen-barra span { background:#f59e0b; }
#racModal .selector-lleno .agenda-resumen-barra span { background:#dc2626; }
#racModal .selector-tec-libre { font-size:.76rem; color:#475569; white-space:nowrap; }
#racModal .selector-tec-libre em { color:#94a3b8; font-style:normal; }
#racModal .selector-tec-elegido { grid-column:1/-1; display:flex; align-items:center; gap:12px; margin-bottom:4px; font-size:.82rem; color:#475569; }
#racModal .selector-volver { border:1px solid #e2e8f0; background:#fff; border-radius:8px; padding:5px 10px; font:inherit; font-size:.76rem; font-weight:600; color:#1d4ed8; cursor:pointer; }
#racModal .selector-volver:hover { background:#eff6ff; }
#racModal .rac-pag { display:flex; align-items:center; justify-content:center; gap:10px; padding-top:6px; font-size:.74rem; color:#64748b; }
#racModal .pagination-step { border:1px solid #cbd5e1; border-radius:7px; background:#fff; color:#334155; padding:7px 11px; font:inherit; font-size:.72rem; font-weight:700; cursor:pointer; }
#racModal .pagination-step:disabled { opacity:.45; cursor:not-allowed; }
#racModal .rac-acciones { display:flex; justify-content:flex-end; gap:8px; margin-top:14px; padding-bottom:8px; }
#racModal .btn-custom-secondary { background:#f8fafc; color:#334155; border:1px solid #cbd5e1; font:inherit; font-size:.78rem; font-weight:600; padding:7px 12px; border-radius:7px; cursor:pointer; }
#racModal .btn-custom-secondary:hover { background:#eff6ff; color:#1d4ed8; }
#racModal .btn-custom-primary { background:#2563eb; color:#fff; border:none; font:inherit; font-size:.81rem; font-weight:600; padding:8px 15px; border-radius:7px; cursor:pointer; display:inline-flex; align-items:center; gap:6px; box-shadow:0 2px 6px rgba(37,99,235,.22); }
#racModal .btn-custom-primary:hover:not(:disabled) { background:#1d4ed8; }
#racModal .btn-custom-primary:disabled { opacity:.5; cursor:not-allowed; box-shadow:none; }
@media (max-width:640px) { #racModal .modo-resumen .rac-dia { grid-template-columns:minmax(0,1fr) !important; } }
@media (max-width:640px) {
  #racModal .agenda-slot-grid { grid-template-columns:repeat(3,minmax(0,1fr)); }
  #racModal .agenda-picker-controls, #racModal .rac-dia { grid-template-columns:minmax(0,220px); }
#racModal .rac-dia > [hidden] { display:none; }
#racModal .agenda-horas-libres { grid-template-columns:1fr 1fr; }
  #racModal .selector-tec-fila { grid-template-columns:minmax(0,1fr) auto; gap:6px 10px; }
  #racModal .selector-tec-fila .selector-tec-ocup { grid-column:1/-1; grid-row:2; }
  #racModal .selector-tec-fila > i { display:none; }
}`;

    const HTML = `
<div id="racModal" role="dialog" aria-modal="true">
  <div class="modal-abono-box modal-agenda-box">
    <div class="modal-abono-header">
      <div>
        <div class="rac-kicker" id="racKicker">Asignar cita</div>
        <div class="rac-titulo">Disponibilidad de ingenieros</div>
        <small class="rac-sub" id="racSub"></small>
      </div>
      <button type="button" class="modal-abono-close" data-rac-cerrar aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button>
    </div>
    <div class="modal-abono-body">
      <div class="agenda-picker-controls rac-dia">
        <div class="form-group-custom" hidden><label for="racTecnico">Ingeniero / técnico</label>
          <select id="racTecnico" class="form-control-custom"><option value="">Selecciona un ingeniero...</option></select></div>
        <div class="form-group-custom"><label for="racFecha">Día</label>
          <input type="date" id="racFecha" class="form-control-custom"></div>
        <!-- Buscador a lado del día (mitad y mitad); solo mientras se elige ingeniero -->
        <div class="form-group-custom rac-buscar-grupo"><label for="racBuscar">Ingeniero / técnico</label>
          <label class="selector-filtro-buscar"><i class="fa-solid fa-magnifying-glass"></i><input type="search" id="racBuscar" placeholder="Buscar ingeniero/técnico..." autocomplete="off"></label></div>
      </div>
      <div class="selector-filtros">
        <select id="racRol" aria-label="Rol"><option value="">Todos los roles</option><option value="ingeniero">Solo ingenieros</option><option value="tecnico">Solo técnicos</option></select>
        <select id="racTurno" aria-label="Turno"><option value="">Cualquier horario</option><option value="manana">Mañana (9–13)</option><option value="tarde">Tarde (13–19)</option></select>
        <select id="racOrden" aria-label="Ordenar"><option value="libre">Más libres</option><option value="pronto">Libre más pronto</option><option value="nombre">Nombre A–Z</option></select>
      </div>
      <p class="selector-tip-horas">Toca un espacio libre (azul) para empezar ahí, o escribe la hora exacta abajo. Puedes ajustar el inicio y el fin libremente.</p>
      <div id="racHorarios" class="agenda-slot-grid" aria-live="polite"></div>
      <div class="agenda-picker-controls agenda-horas-libres">
        <div class="form-group-custom"><label for="racIni">Hora de inicio</label><input type="time" id="racIni" class="form-control-custom" min="09:00" max="18:55" step="300"></div>
        <div class="form-group-custom"><label for="racFin">Hora de fin</label><input type="time" id="racFin" class="form-control-custom" min="09:05" max="19:00" step="300"></div>
        <div><small id="racTexto" class="agenda-picker-summary">Elige la hora de inicio.</small></div>
      </div>
      <div class="rac-acciones">
        <button type="button" class="btn-custom-secondary" data-rac-cerrar>Cancelar</button>
        <button type="button" class="btn-custom-primary" id="racConfirmar" disabled><i class="fa-solid fa-check"></i> <span id="racConfirmarTxt">Usar horario</span></button>
      </div>
    </div>
  </div>
</div>`;

    const S = { ordenes: [], tecnicos: [], excluir: null, horaIni: '', pagina: 0, resolver: null };
    const $ = id => document.getElementById(id);
    const A = () => window.RFAgenda;
    const INI = 9 * 60, FIN = 19 * 60;
    const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const aMin = h => { if (!h) return null; const [a, b] = String(h).slice(0, 5).split(':').map(Number); return isNaN(a) ? null : a * 60 + (b || 0); };
    const aHora = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const sumar = (h, min) => { const b = aMin(h); return b === null ? '10:00' : aHora(Math.min(FIN, b + min)); };
    const isoHoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    const generar = (desde, hasta, paso) => { const r = []; for (let m = desde; m <= hasta; m += paso) r.push(aHora(m)); return r; };
    const HORAS_INI = generar(INI, 18 * 60 + 45, 15);
    const HORAS_FIN = generar(INI + 15, FIN, 15);
    const esIng = t => norm(t.rol).includes('ingeniero');
    const fechaOrden = o => String(o.fecha_cita || o.fecha || o.created_at || '').slice(0, 10);
    const inactiva = o => {
        const g = typeof window.repairflowGrupoEstado === 'function' ? window.repairflowGrupoEstado(o.estatus) : norm(o.estatus);
        return ['entregado', 'resguardo', 'cancelado'].includes(g);
    };

    function activaEnFecha(o, tec, fecha) {
        if (S.excluir != null && String(o.folio) === String(S.excluir)) return false;
        if (!o.tecnico || !tec || !norm(o.tecnico).includes(norm(tec))) return false;
        return fechaOrden(o) === fecha && !inactiva(o);
    }
    function choque(tec, fecha, hIni, hFin) {
        const ini = aMin(hIni), fin = aMin(hFin);
        if (!tec || ini === null || fin === null) return null;
        return S.ordenes.find(o => {
            if (!activaEnFecha(o, tec, fecha) || !o.hora_cita) return false;
            const oi = aMin(o.hora_cita), of = o.hora_fin ? aMin(o.hora_fin) : oi + 60;
            return ini < of && fin > oi;
        }) || null;
    }
    function bloques(tec, fecha) {
        return S.ordenes.filter(o => activaEnFecha(o, tec, fecha) && o.hora_cita).map(o => {
            const ini = aMin(o.hora_cita); let fin = o.hora_fin ? aMin(o.hora_fin) : ini + 60;
            if (!(fin > ini)) fin = ini + 60;
            return { ini, fin, folio: o.folio, equipo: o.equipo || o.modelo || o.tipo_dispositivo || '' };
        });
    }
    function huecosLibres(tec, fecha) {
        const hoy = isoHoy();
        if (fecha < hoy) return [];
        let desde = INI;
        if (fecha === hoy) { const d = new Date(); desde = Math.max(desde, Math.ceil((d.getHours() * 60 + d.getMinutes()) / 5) * 5); }
        return A().huecos(bloques(tec, fecha), desde, FIN);
    }
    function resumen(fecha) {
        return S.tecnicos.map(tec => {
            const propias = bloques(tec.nombre, fecha);
            const n = S.ordenes.filter(o => activaEnFecha(o, tec.nombre, fecha)).length;
            const ocupado = propias.reduce((s, c) => s + Math.max(0, Math.min(c.fin, FIN) - Math.max(c.ini, INI)), 0);
            return { tec, n, ocupacion: Math.min(1, ocupado / (FIN - INI)) };
        });
    }

    function render() {
        const cont = $('racHorarios');
        const tecnico = $('racTecnico').value;
        const fecha = $('racFecha').value;
        document.querySelector('#racModal .modal-agenda-box').classList.toggle('modo-resumen', !tecnico);
        if (!fecha) { cont.innerHTML = '<div class="agenda-empty-preview" style="grid-column:1/-1;">Selecciona un día para consultar la agenda.</div>'; validar(); return; }
        if (!tecnico) {
            const fBuscar = norm($('racBuscar').value), fRol = $('racRol').value, fTurno = $('racTurno').value;
            const fDur = 0, fOrden = $('racOrden').value || 'libre';
            const [vIni, vFin] = fTurno === 'manana' ? [9 * 60, 13 * 60] : (fTurno === 'tarde' ? [13 * 60, 19 * 60] : [INI, FIN]);
            const durMin = Math.max(fDur, A().DUR_MIN || 10);
            const filtrando = Boolean(fTurno || fDur);
            const todas = resumen(fecha).map(f => {
                const huecos = huecosLibres(f.tec.nombre, fecha).map(h => ({ ini: Math.max(h.ini, vIni), fin: Math.min(h.fin, vFin) })).filter(h => h.fin - h.ini >= durMin);
                return { ...f, huecos, libreMin: huecos.reduce((s, h) => s + (h.fin - h.ini), 0), primero: huecos[0] || null };
            });
            const filas = todas.filter(f => {
                if (fBuscar && !norm(f.tec.nombre).includes(fBuscar)) return false;
                if (fRol === 'ingeniero' && !esIng(f.tec)) return false;
                if (fRol === 'tecnico' && esIng(f.tec)) return false;
                if (filtrando && !f.primero) return false;
                return true;
            });
            const cmp = (a, b) => a.tec.nombre.localeCompare(b.tec.nombre, 'es');
            if (fOrden === 'nombre') filas.sort(cmp);
            else if (fOrden === 'pronto') filas.sort((a, b) => (a.primero ? a.primero.ini : 1e9) - (b.primero ? b.primero.ini : 1e9) || b.libreMin - a.libreMin || cmp(a, b));
            else filas.sort((a, b) => (b.primero ? 1 : 0) - (a.primero ? 1 : 0) || b.libreMin - a.libreMin || cmp(a, b));
            const disponibles = filas.filter(f => f.primero).length;
            const porPagina = 6, paginas = Math.max(1, Math.ceil(filas.length / porPagina));
            S.pagina = Math.min(Math.max(0, S.pagina), paginas - 1);
            const html = filas.slice(S.pagina * porPagina, S.pagina * porPagina + porPagina).map(f => {
                const pct = Math.round(f.ocupacion * 100);
                const nivel = f.ocupacion >= 0.9 ? 'lleno' : (f.ocupacion >= 0.5 ? 'medio' : 'libre');
                const p = f.primero;
                return `<button type="button" class="selector-tec-fila" data-elegir-tecnico="${esc(f.tec.nombre)}"${p ? ` data-sugerir-ini="${aHora(p.ini)}"` : ''} ${p ? '' : 'disabled'}>
                    <span class="selector-tec-nombre">${esIng(f.tec) ? 'Ing.' : 'Téc.'} ${esc(f.tec.nombre)}<small>${f.n} cita(s) este día · ${p ? A().duracionTexto(f.libreMin) + ' libres' : 'sin espacio'}</small></span>
                    <span class="selector-tec-ocup selector-${nivel}"><span class="agenda-resumen-barra"><span style="width:${pct}%"></span></span><small>${pct}% ocupado</small></span>
                    <span class="selector-tec-libre">${p ? `Libre <b class="mono-text">${aHora(p.ini)}–${aHora(p.fin)}</b>` : '<em>Sin espacio</em>'}</span>
                    <i class="fa-solid fa-chevron-right"></i></button>`;
            }).join('');
            const vacio = filtrando || fBuscar || fRol
                ? '<div class="agenda-empty-preview">Nadie cumple esos filtros este día. Prueba otro turno, menos tiempo u otro día.</div>'
                : '<div class="agenda-empty-preview">No hay ingenieros activos.</div>';
            cont.innerHTML = `<div class="selector-tec-lista">
                <p class="selector-tec-ayuda"><b>${disponibles}</b> de ${todas.length} con espacio${fTurno ? (fTurno === 'manana' ? ' en la mañana' : ' en la tarde') : ''}${fDur ? ' para ' + A().duracionTexto(fDur) : ''}. Al elegir uno se propone su primer horario libre.</p>
                ${html || vacio}
                ${paginas > 1 ? `<div class="rac-pag"><button type="button" class="pagination-step" data-rac-pag="-1" ${S.pagina === 0 ? 'disabled' : ''}>Anterior</button><span>Página ${S.pagina + 1} de ${paginas}</span><button type="button" class="pagination-step" data-rac-pag="1" ${S.pagina >= paginas - 1 ? 'disabled' : ''}>Siguiente</button></div>` : ''}
            </div>`;
            $('racTexto').textContent = 'Primero elige un ingeniero.';
            validar();
            return;
        }
        const tecSel = S.tecnicos.find(t => t.nombre === tecnico);
        const ocup = resumen(fecha).find(f => f.tec.nombre === tecnico);
        // Línea del día: espacios libres reales al minuto (no bloques fijos de 15 min)
        const hoy = isoHoy(), ahora = new Date();
        const desde = fecha < hoy ? FIN : (fecha === hoy ? Math.ceil((ahora.getHours() * 60 + ahora.getMinutes()) / 5) * 5 : INI);
        cont.innerHTML = `<div class="selector-tec-elegido"><button type="button" class="selector-volver" data-volver-resumen><i class="fa-solid fa-arrow-left"></i> Ver todos</button><span><b>${tecSel && esIng(tecSel) ? 'Ing.' : 'Téc.'} ${esc(tecnico)}</b> · ${ocup ? Math.round(ocup.ocupacion * 100) : 0}% ocupado</span></div>`
            + A().lineaDia(bloques(tecnico, fecha), huecosLibres(tecnico, fecha), { desde, horaSel: S.horaIni });
        validar();
    }

    function finSugerido(tec, fecha, inicio) {
        const mi = aMin(inicio), pref = Math.min(mi + 45, FIN);
        if (pref > mi && !choque(tec, fecha, inicio, aHora(pref))) return aHora(pref);
        let mejor = '';
        for (let m = mi + 5; m <= FIN; m += 5) { if (choque(tec, fecha, inicio, aHora(m))) break; mejor = aHora(m); }
        return mejor;
    }

    function validar() {
        const tecnico = $('racTecnico').value, fecha = $('racFecha').value, inicio = $('racIni').value, fin = $('racFin').value;
        const t = $('racTexto');
        const decir = (msg, err) => { t.textContent = msg; t.classList.toggle('agenda-picker-error', Boolean(err)); };
        let valido = false;
        if (!tecnico || !fecha) decir('Elige un ingeniero y el día.');
        else if (!inicio) decir('Elige la hora de inicio.');
        else if (!fin) decir('Elige la hora de fin.', true);
        else {
            const mi = aMin(inicio), mf = aMin(fin), ahora = new Date();
            if (mi < INI || mf > FIN) decir('El horario del taller es de 9:00 a 19:00.', true);
            else if (mf <= mi) decir('La hora de fin debe ser después del inicio.', true);
            else if (fecha === isoHoy() && mi < ahora.getHours() * 60 + ahora.getMinutes()) decir('Esa hora de hoy ya pasó.', true);
            else {
                const c = choque(tecnico, fecha, inicio, fin);
                if (c) decir(`Se cruza con el folio #${c.folio} (${String(c.hora_cita || '').slice(0, 5)}–${String(c.hora_fin || '').slice(0, 5)}). Ajusta el inicio o el fin.`, true);
                else { decir(`Cita de ${inicio} a ${fin} · ${mf - mi} min`); valido = true; }
            }
        }
        $('racConfirmar').disabled = !valido;
        pintarAyudas();
        return valido;
    }

    function actualizarFin() {
        const tecnico = $('racTecnico').value, fecha = $('racFecha').value;
        const inFin = $('racFin');
        $('racIni').value = S.horaIni || '';
        const actual = inFin.value;
        const ok = actual && S.horaIni && aMin(actual) > aMin(S.horaIni) && !choque(tecnico, fecha, S.horaIni, actual);
        if (!S.horaIni) inFin.value = '';
        else if (!ok) inFin.value = finSugerido(tecnico, fecha, S.horaIni);
        if (S.horaIni) inFin.min = sumar(S.horaIni, 5);
        validar();
    }

    function pintarAyudas() {
        const tecnico = $('racTecnico').value, fecha = $('racFecha').value;
        if ($('racHuecos')) $('racHuecos').innerHTML = tecnico && fecha ? A().chipsHuecos(huecosLibres(tecnico, fecha)) : '<span class="rf-huecos-vacio">Elige un ingeniero para ver sus espacios libres.</span>';
    }

    function cerrar(resultado) {
        $('racModal').style.display = 'none';
        const r = S.resolver; S.resolver = null;
        if (r) r(resultado || null);
    }

    function montar() {
        if ($('racModal')) return;
        const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
        document.body.insertAdjacentHTML('beforeend', HTML);
        const modal = $('racModal');
        modal.addEventListener('click', e => {
            if (e.target === modal || e.target.closest('[data-rac-cerrar]')) { cerrar(null); return; }
            const dur = e.target.closest('[data-rf-dur]');
            if (dur) { const mi = aMin($('racIni').value); if (mi !== null) $('racFin').value = aHora(Math.min(FIN, mi + Number(dur.dataset.rfDur))); validar(); return; }
            const hueco = e.target.closest('[data-rf-hueco]');
            if (hueco) {
                const [hI, hF] = hueco.dataset.rfHueco.split('|');
                const actual = (aMin($('racFin').value) || 0) - (aMin($('racIni').value) || 0);
                S.horaIni = hI; $('racIni').value = hI;
                $('racFin').value = aHora(Math.min(aMin(hF), aMin(hI) + (actual > 0 ? actual : 45)));
                render(); return;
            }
            const elegir = e.target.closest('[data-elegir-tecnico]');
            if (elegir && !elegir.disabled) {
                $('racTecnico').value = elegir.dataset.elegirTecnico;
                S.horaIni = elegir.dataset.sugerirIni || '';
                $('racFin').value = '';
                // Al reasignar se conserva la duración original de la cita
                const d = S.dur || 0;
                if (S.horaIni && d) $('racFin').value = sumar(S.horaIni, d);
                actualizarFin(); render(); return;
            }
            if (e.target.closest('[data-volver-resumen]')) { $('racTecnico').value = ''; S.horaIni = ''; actualizarFin(); render(); return; }
            const pag = e.target.closest('[data-rac-pag]');
            if (pag && !pag.disabled) { S.pagina += Number(pag.dataset.racPag); render(); return; }
            const slot = e.target.closest('[data-agenda-hora]');
            if (slot && !slot.disabled) { S.horaIni = slot.dataset.agendaHora; $('racFin').value = ''; actualizarFin(); render(); }
        });
        $('racTecnico').addEventListener('change', () => { S.horaIni = ''; actualizarFin(); render(); });
        $('racFecha').addEventListener('change', () => { S.horaIni = ''; actualizarFin(); render(); });
        ['racBuscar', 'racRol', 'racTurno', 'racOrden'].forEach(id => $(id).addEventListener(id === 'racBuscar' ? 'input' : 'change', () => { S.pagina = 0; render(); }));
        $('racFin').addEventListener('input', validar);
        $('racFin').addEventListener('change', validar);
        $('racIni').addEventListener('change', e => { S.horaIni = e.target.value || ''; actualizarFin(); render(); });
        $('racConfirmar').addEventListener('click', () => {
            if (!validar()) return;
            cerrar({ tecnico: $('racTecnico').value, fecha: $('racFecha').value, inicio: $('racIni').value, fin: $('racFin').value });
        });
        document.addEventListener('keydown', e => { if (e.key === 'Escape' && modal.style.display === 'flex') cerrar(null); });
    }

    function abrir(opciones = {}) {
        montar();
        if (S.resolver) cerrar(null);
        S.ordenes = opciones.ordenes || [];
        S.tecnicos = (opciones.tecnicos || []).filter(t => t && t.nombre);
        S.excluir = opciones.excluirFolio ?? null;
        S.pagina = 0;
        S.horaIni = opciones.inicio || '';
        $('racKicker').textContent = opciones.titulo || 'Asignar cita';
        $('racSub').textContent = opciones.subtitulo || '';
        $('racConfirmarTxt').textContent = opciones.textoBoton || 'Usar horario';
        const sel = $('racTecnico');
        sel.innerHTML = '<option value="">Selecciona un ingeniero...</option>' + S.tecnicos.map(t => `<option value="${esc(t.nombre)}">${esIng(t) ? 'Ing.' : 'Téc.'} ${esc(t.nombre)}</option>`).join('');
        sel.value = S.tecnicos.some(t => t.nombre === opciones.tecnico) ? opciones.tecnico : '';
        const hoy = isoHoy();
        $('racFecha').min = hoy;
        $('racFecha').value = opciones.fecha && opciones.fecha >= hoy ? opciones.fecha : hoy;
        ['racBuscar', 'racRol', 'racTurno'].forEach(id => { $(id).value = ''; });
        S.dur = opciones.duracion > 0 ? opciones.duracion : 0;
        $('racOrden').value = 'libre';
        $('racFin').value = sel.value ? (opciones.fin || '') : '';
        if (!sel.value) S.horaIni = '';
        actualizarFin();
        render();
        $('racModal').style.display = 'flex';
        return new Promise(res => { S.resolver = res; });
    }

    window.rfAsignarCita = { abrir };
})();
