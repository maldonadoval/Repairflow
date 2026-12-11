/* =========================================================
   RFCombo: campo de texto con lista desplegable y búsqueda.
   - Se puede escribir libremente o elegir de la lista.
   - Primero muestra lo que EMPIEZA con lo escrito y luego lo que lo contiene.
   - Al elegir o escribir dispara el evento 'input' del campo original.
   Uso: RFCombo.attach(input, () => ['opción', ...] | [{ valor, detalle, texto }], { detalleAbajo })
   - texto (opcional): lo que se muestra en la lista; al elegir se escribe "valor".
   - extra (opcional): dato chico y tenue a la derecha del primer renglón (p. ej. "#123456").
   - detalleAbajo: muestra el detalle en un segundo renglón (p. ej. teléfono y correo).
   - La búsqueda también revisa el detalle: escribir un teléfono o correo encuentra la opción.
   ========================================================= */
(function () {
    const norm = t => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    const MAX = 60;

    function attach(input, getOpciones, opts = {}) {
        if (!input || input.dataset.rfComboListo) return;
        input.dataset.rfComboListo = '1';
        input.setAttribute('autocomplete', 'off');
        input.setAttribute('role', 'combobox');
        input.setAttribute('aria-autocomplete', 'list');
        input.setAttribute('aria-expanded', 'false');

        const caja = document.createElement('div');
        caja.className = 'rf-combo';
        input.parentNode.insertBefore(caja, input);
        caja.appendChild(input);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'rf-combo-btn';
        btn.tabIndex = -1;
        btn.setAttribute('aria-label', 'Abrir lista');
        btn.innerHTML = '<i class="fa-solid fa-chevron-down"></i>';
        caja.appendChild(btn);

        const limpiar = document.createElement('button');
        limpiar.type = 'button';
        limpiar.className = 'rf-combo-clear';
        limpiar.tabIndex = -1;
        limpiar.setAttribute('aria-label', 'Borrar');
        limpiar.innerHTML = '<i class="fa-solid fa-xmark"></i>';
        caja.appendChild(limpiar);

        const lista = document.createElement('ul');
        lista.className = 'rf-combo-list' + (opts.detalleAbajo ? ' rf-combo-list-2l' : '');
        lista.setAttribute('role', 'listbox');
        lista.hidden = true;
        caja.appendChild(lista);

        let activo = -1;
        let items = [];

        const sync = () => caja.classList.toggle('tiene-valor', Boolean(input.value));
        const emitir = () => { sync(); input.dispatchEvent(new Event('input', { bubbles: true })); };

        function opciones() {
            const crudas = (typeof getOpciones === 'function' ? getOpciones() : getOpciones) || [];
            const vistos = new Set();
            return crudas.map(o => (typeof o === 'string' ? { valor: o } : o))
                .filter(o => {
                    if (!o || !o.valor) return false;
                    // Con detalle abajo (p. ej. clientes) dos nombres iguales con distinto teléfono se conservan
                    const clave = opts.detalleAbajo ? `${norm(o.valor)}|${norm(o.detalle)}|${norm(o.extra)}` : norm(o.valor);
                    if (vistos.has(clave)) return false;
                    vistos.add(clave);
                    return true;
                })
                .sort((a, b) => String(a.valor).localeCompare(String(b.valor), 'es'));
        }

        function pintar() {
            const q = norm(input.value);
            const todas = opciones();
            const empiezan = [], contienen = [];
            const qDigitos = q.replace(/\D/g, '');
            todas.forEach(o => {
                const v = norm(`${o.valor} ${o.detalle || ''} ${o.extra || ''}`);
                if (!q || norm(o.valor).startsWith(q)) empiezan.push(o);
                else if (v.includes(q)) contienen.push(o);
                // Teléfonos: se comparan solo los dígitos (664 123 4567 = 6641234567)
                else if (qDigitos.length >= 3 && qDigitos === q.replace(/[\s()+-]/g, '') && v.replace(/\D/g, '').includes(qDigitos)) contienen.push(o);
            });
            items = empiezan.concat(contienen).slice(0, MAX);
            lista.innerHTML = '';
            if (!items.length) {
                const li = document.createElement('li');
                li.className = 'rf-combo-empty';
                li.textContent = todas.length ? 'Sin coincidencias en la lista; se filtra por lo escrito' : 'Sin registros';
                lista.appendChild(li);
            }
            items.forEach((o, i) => {
                const li = document.createElement('li');
                li.setAttribute('role', 'option');
                li.dataset.i = i;
                const t = document.createElement('span');
                // "texto": lo que se ve en la lista si es distinto de lo que se escribe al elegir
                t.textContent = o.texto || o.valor;
                if (o.extra) {
                    // "extra": dato chico a la derecha del primer renglón (p. ej. folio)
                    const x = document.createElement('em');
                    x.className = 'rf-combo-extra';
                    x.textContent = o.extra;
                    t.appendChild(x);
                }
                li.appendChild(t);
                if (o.detalle) {
                    const d = document.createElement('small');
                    d.textContent = o.detalle;
                    li.appendChild(d);
                }
                if (norm(o.valor) === q) li.classList.add('sel');
                lista.appendChild(li);
            });
            activo = -1;
        }

        function abrir() {
            pintar();
            lista.hidden = false;
            caja.classList.add('abierto');
            input.setAttribute('aria-expanded', 'true');
        }
        function cerrar() {
            lista.hidden = true;
            caja.classList.remove('abierto');
            input.setAttribute('aria-expanded', 'false');
        }
        function marcar(i) {
            const lis = lista.querySelectorAll('li[role="option"]');
            lis.forEach(li => li.classList.remove('activo'));
            if (!lis.length) return;
            activo = (i + lis.length) % lis.length;
            lis[activo].classList.add('activo');
            lis[activo].scrollIntoView({ block: 'nearest' });
        }
        function elegir(i) {
            const o = items[i];
            if (!o) return;
            input.value = o.valor;
            cerrar();
            emitir();
        }

        input.addEventListener('focus', abrir);
        input.addEventListener('click', () => { if (lista.hidden) abrir(); });
        input.addEventListener('input', e => { if (e.isTrusted) { sync(); abrir(); } });
        input.addEventListener('keydown', e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); if (lista.hidden) abrir(); marcar(activo + 1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); marcar(activo - 1); }
            else if (e.key === 'Enter') { if (!lista.hidden && activo >= 0) { e.preventDefault(); elegir(activo); } else cerrar(); }
            else if (e.key === 'Escape' || e.key === 'Tab') cerrar();
        });
        lista.addEventListener('mousedown', e => {
            e.preventDefault();
            const li = e.target.closest('li[role="option"]');
            if (li) elegir(Number(li.dataset.i));
        });
        btn.addEventListener('mousedown', e => {
            e.preventDefault();
            if (lista.hidden) { input.focus(); abrir(); } else cerrar();
        });
        limpiar.addEventListener('mousedown', e => {
            e.preventDefault();
            input.value = '';
            emitir();
            input.focus();
        });
        document.addEventListener('mousedown', e => { if (!caja.contains(e.target)) cerrar(); });

        input.rfComboSync = sync;
        sync();
    }

    window.RFCombo = { attach };
})();
