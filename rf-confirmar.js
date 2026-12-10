/* RepairFlow - Diálogo de confirmación para eliminar.
   Uso: const r = await rfConfirmarEliminar({ tipo, nombre, datos, consecuencia, alternativa });
   r = 'eliminar' | 'alternativa' | null
   - Sin "datos": confirmación simple (¿Estás seguro?).
   - Con "datos": advertencia con lo que se perdería; se puede eliminar de todos modos. */
(function () {
    const CSS = `
    .rfc-fondo { position: fixed; inset: 0; z-index: 10000; background: rgba(15, 23, 42, .45); display: grid; place-items: center; padding: 16px; animation: rfcIn .12s ease-out; }
    .rfc-caja { width: 100%; max-width: 480px; max-height: calc(100vh - 32px); overflow: auto; background: #fff; border-radius: 14px; box-shadow: 0 20px 50px rgba(15, 23, 42, .25); padding: 22px 22px 18px; font-family: inherit; color: #0f172a; }
    .rfc-cab { display: flex; gap: 12px; align-items: flex-start; }
    .rfc-icono { flex: none; width: 38px; height: 38px; border-radius: 10px; display: grid; place-items: center; background: #fef2f2; color: #dc2626; font-size: 1rem; }
    .rfc-caja.aviso .rfc-icono { background: #fffbeb; color: #d97706; }
    .rfc-cab h3 { margin: 0 0 4px; font-size: 1.02rem; font-weight: 700; line-height: 1.3; }
    .rfc-cab p { margin: 0; font-size: .84rem; color: #64748b; line-height: 1.45; }
    .rfc-datos { margin: 14px 0 0; padding: 10px 12px; list-style: none; background: #f8fafc; border: 1px solid #eef2f6; border-radius: 10px; display: grid; gap: 6px; }
    .rfc-datos li { display: flex; gap: 8px; align-items: baseline; font-size: .83rem; color: #334155; }
    .rfc-datos li::before { content: ''; flex: none; width: 6px; height: 6px; border-radius: 50%; background: #d97706; transform: translateY(-1px); }
    .rfc-nota { margin: 12px 0 0; font-size: .82rem; line-height: 1.45; color: #92400e; background: #fffbeb; border: 1px solid #fde68a; border-radius: 10px; padding: 9px 12px; }
    .rfc-acciones { margin-top: 18px; display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
    .rfc-acciones button { border: 1px solid #e2e8f0; background: #fff; color: #334155; border-radius: 9px; padding: 8px 14px; font: inherit; font-size: .84rem; font-weight: 600; cursor: pointer; }
    .rfc-acciones button:hover { background: #f8fafc; }
    .rfc-acciones .rfc-alt { border-color: #bfdbfe; color: #1d4ed8; background: #eff6ff; }
    .rfc-acciones .rfc-alt:hover { background: #dbeafe; }
    .rfc-acciones .rfc-borrar { border-color: #dc2626; background: #dc2626; color: #fff; }
    .rfc-acciones .rfc-borrar:hover { background: #b91c1c; }
    @media (max-width: 480px) { .rfc-acciones { flex-direction: column-reverse; } .rfc-acciones button { width: 100%; } }
    @keyframes rfcIn { from { opacity: 0; } to { opacity: 1; } }`;

    const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    function asegurarCSS() {
        if (document.getElementById('rfc-estilos')) return;
        const s = document.createElement('style');
        s.id = 'rfc-estilos';
        s.textContent = CSS;
        document.head.appendChild(s);
    }

    window.rfConfirmarEliminar = function (op = {}) {
        asegurarCSS();
        const tipo = op.tipo || 'registro';
        const nombre = op.nombre || '';
        const datos = (op.datos || []).filter(Boolean);
        const conDatos = datos.length > 0;

        return new Promise((resolver) => {
            const fondo = document.createElement('div');
            fondo.className = 'rfc-fondo';
            fondo.innerHTML = `
                <div class="rfc-caja${conDatos ? ' aviso' : ''}" role="alertdialog" aria-modal="true" aria-labelledby="rfcTitulo">
                    <div class="rfc-cab">
                        <span class="rfc-icono"><i class="fa-solid ${conDatos ? 'fa-triangle-exclamation' : 'fa-trash-can'}"></i></span>
                        <div>
                            <h3 id="rfcTitulo">${conDatos ? `Este ${esc(tipo)} tiene información registrada` : '¿Estás seguro?'}</h3>
                            <p>${conDatos
                                ? `<strong>${esc(nombre)}</strong> tiene datos vinculados. No se recomienda eliminarlo.`
                                : `Se eliminará ${esc(tipo === 'orden' ? 'la' : 'el')} ${esc(tipo)} <strong>${esc(nombre)}</strong>. Esta acción no se puede deshacer.`}</p>
                        </div>
                    </div>
                    ${conDatos ? `<ul class="rfc-datos">${datos.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
                    ${conDatos && op.consecuencia ? `<p class="rfc-nota"><strong>Si lo eliminas:</strong> ${esc(op.consecuencia)}</p>` : ''}
                    <div class="rfc-acciones">
                        <button type="button" data-r="">Cancelar</button>
                        ${conDatos && op.alternativa ? `<button type="button" class="rfc-alt" data-r="alternativa">${esc(op.alternativa)}</button>` : ''}
                        <button type="button" class="rfc-borrar" data-r="eliminar"><i class="fa-solid fa-trash-can"></i> ${conDatos ? 'Eliminar de todos modos' : 'Eliminar'}</button>
                    </div>
                </div>`;

            const cerrar = (r) => {
                document.removeEventListener('keydown', teclas, true);
                fondo.remove();
                resolver(r || null);
            };
            const teclas = (e) => { if (e.key === 'Escape') { e.stopPropagation(); cerrar(null); } };
            fondo.addEventListener('click', (e) => {
                if (e.target === fondo) return cerrar(null);
                const b = e.target.closest('[data-r]');
                if (b) cerrar(b.getAttribute('data-r'));
            });
            document.addEventListener('keydown', teclas, true);
            document.body.appendChild(fondo);
            fondo.querySelector('[data-r=""]').focus();
        });
    };
})();
