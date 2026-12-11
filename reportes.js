// reportes.js
// Generador común de reportes formales para RepairFlow (Excel con formato y PDF imprimible).
// Cada pantalla le pasa lo que el usuario está viendo: filtros aplicados, resumen y filas.
//
// Especificación:
// {
//   titulo: 'Reporte de stock',
//   descripcion: 'Texto breve opcional bajo el título',
//   archivo: 'RepairFlow_Stock',            // sin extensión ni fecha
//   filtros: [['Categoría', 'Todas'], ...],  // lo seleccionado en pantalla
//   resumen: [{ etiqueta, valor, tipo }],    // tipo: texto | numero | moneda | porcentaje
//   columnas: [{ titulo, tipo, ancho, total, pdf }],  // total: true suma la columna; pdf:false la oculta en PDF
//   filas: [[...], ...],
//   agruparPor: 2,                           // índice de columna para la hoja "Resumen por …" (opcional)
//   hojasExtra: [{ nombre, titulo, columnas, filas }],
//   orientacion: 'landscape' | 'portrait'
// }
(function () {
    'use strict';

    const AZUL = '1E3A8A';
    const AZUL_MEDIO = '1E40AF';
    const AZUL_CLARO = 'DBEAFE';
    const AZUL_SUAVE = 'EFF6FF';
    const GRIS_LINEA = 'CBD5E1';
    const GRIS_FONDO = 'F8FAFC';
    const GRIS_TEXTO = '475569';
    const FORMATOS = {
        moneda: '"$"#,##0.00',
        numero: '#,##0',
        decimal: '#,##0.00',
        porcentaje: '0.0%',
        fecha: 'dd/mm/yyyy'
    };

    // ---------------------------------------------------------
    // Utilidades
    // ---------------------------------------------------------
    function esc(valor) {
        return String(valor == null ? '' : valor).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }

    function empresa() {
        const leer = (id, defecto) => (document.getElementById(id)?.value || '').trim() || defecto;
        return {
            nombre: leer('cfg-nombre', 'RepairFlow Taller Central'),
            rfc: leer('cfg-rfc', 'DPR240315XX1'),
            telefono: leer('cfg-telefono', '+52 (664) 123-4567'),
            correo: leer('cfg-correo', 'contacto@repairflow.com')
        };
    }

    function usuarioActual() {
        const el = document.getElementById('userNameDisplay') || document.getElementById('userNameRecepcion') || document.getElementById('nombreTecnico');
        const texto = (el?.textContent || '').trim();
        return texto && !/cargando/i.test(texto) ? texto : 'Usuario del sistema';
    }

    function fechaLarga(fecha = new Date()) {
        return fecha.toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' });
    }

    function fechaArchivo(fecha = new Date()) {
        const p = n => String(n).padStart(2, '0');
        return `${fecha.getFullYear()}-${p(fecha.getMonth() + 1)}-${p(fecha.getDate())}_${p(fecha.getHours())}${p(fecha.getMinutes())}`;
    }

    function aNumero(valor) {
        if (typeof valor === 'number') return valor;
        const n = Number(String(valor == null ? '' : valor).replace(/[$,\s]/g, ''));
        return Number.isFinite(n) ? n : 0;
    }

    function fechaISO(valor) {
        const txt = String(valor == null ? '' : valor).slice(0, 10);
        return /^\d{4}-\d{2}-\d{2}$/.test(txt) ? txt : '';
    }

    function serialExcel(iso) {
        const [a, m, d] = iso.split('-').map(Number);
        return (Date.UTC(a, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000;
    }

    function formatoPantalla(valor, tipo) {
        if (valor === null || valor === undefined || valor === '') return '—';
        switch (tipo) {
            case 'moneda': return '$' + aNumero(valor).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            case 'numero': return aNumero(valor).toLocaleString('es-MX');
            case 'decimal': return aNumero(valor).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            case 'porcentaje': return (aNumero(valor) * 100).toLocaleString('es-MX', { maximumFractionDigits: 1 }) + '%';
            case 'fecha': {
                const iso = fechaISO(valor);
                if (!iso) return String(valor);
                const [a, m, d] = iso.split('-');
                return `${d}/${m}/${a}`;
            }
            default: return String(valor);
        }
    }

    function esNumerico(tipo) {
        return ['moneda', 'numero', 'decimal', 'porcentaje'].includes(tipo);
    }

    function totales(columnas, filas) {
        return columnas.map((col, i) => col.total ? filas.reduce((s, f) => s + aNumero(f[i]), 0) : null);
    }

    function agrupar(spec) {
        const idx = spec.agruparPor;
        if (idx === undefined || idx === null || !spec.columnas[idx]) return null;
        const sumables = spec.columnas.map((c, i) => (c.total ? i : -1)).filter(i => i >= 0);
        const mapa = new Map();
        spec.filas.forEach(fila => {
            const clave = String(fila[idx] == null || fila[idx] === '' ? 'Sin dato' : fila[idx]);
            if (!mapa.has(clave)) mapa.set(clave, { grupo: clave, registros: 0, sumas: sumables.map(() => 0) });
            const g = mapa.get(clave);
            g.registros += 1;
            sumables.forEach((i, k) => { g.sumas[k] += aNumero(fila[i]); });
        });
        const grupos = [...mapa.values()].sort((a, b) => (b.sumas[0] || 0) - (a.sumas[0] || 0) || b.registros - a.registros);
        const totalBase = grupos.reduce((s, g) => s + (sumables.length ? g.sumas[0] : g.registros), 0) || 1;
        const columnas = [
            { titulo: spec.columnas[idx].titulo, tipo: 'texto', ancho: 30 },
            { titulo: 'Registros', tipo: 'numero', ancho: 12, total: true },
            ...sumables.map(i => ({ titulo: spec.columnas[i].titulo, tipo: spec.columnas[i].tipo, ancho: 18, total: true })),
            { titulo: '% del total', tipo: 'porcentaje', ancho: 13 }
        ];
        const filas = grupos.map(g => [g.grupo, g.registros, ...g.sumas, (sumables.length ? g.sumas[0] : g.registros) / totalBase]);
        return { nombre: `Por ${spec.columnas[idx].titulo}`.slice(0, 31), titulo: `Resumen por ${spec.columnas[idx].titulo.toLowerCase()}`, columnas, filas };
    }

    // ---------------------------------------------------------
    // EXCEL
    // ---------------------------------------------------------
    const borde = (color = GRIS_LINEA, estilo = 'thin') => ({ top: { style: estilo, color: { rgb: color } }, bottom: { style: estilo, color: { rgb: color } }, left: { style: estilo, color: { rgb: color } }, right: { style: estilo, color: { rgb: color } } });
    const fuente = (extra = {}) => Object.assign({ name: 'Calibri', sz: 10, color: { rgb: '0F172A' } }, extra);

    function celda(valor, tipo, estilo) {
        const c = { v: valor, t: 's', s: estilo || {} };
        if (valor === null || valor === undefined || valor === '') {
            c.v = ''; c.t = 's';
        } else if (tipo === 'fecha') {
            const iso = fechaISO(valor);
            if (iso) { c.v = serialExcel(iso); c.t = 'n'; c.z = FORMATOS.fecha; c.s = Object.assign({}, c.s, { numFmt: FORMATOS.fecha }); }
            else { c.v = String(valor); }
        } else if (esNumerico(tipo)) {
            c.v = aNumero(valor); c.t = 'n'; c.z = FORMATOS[tipo]; c.s = Object.assign({}, c.s, { numFmt: FORMATOS[tipo] });
        } else {
            c.v = String(valor);
        }
        return c;
    }

    function hojaFormal(XLSX, spec, opciones) {
        const ws = {};
        const merges = [];
        const columnas = spec.columnas;
        const n = Math.max(columnas.length, 4);
        let r = 0;
        const poner = (fila, col, c) => { ws[XLSX.utils.encode_cell({ r: fila, c: col })] = c; };
        const rellenarFila = (fila, estilo, desde = 0) => { for (let c = desde; c < n; c++) if (!ws[XLSX.utils.encode_cell({ r: fila, c })]) poner(fila, c, { v: '', t: 's', s: estilo }); };
        const datosEmpresa = empresa();

        // Encabezado institucional
        const estTitulo = { font: fuente({ sz: 16, bold: true, color: { rgb: 'FFFFFF' } }), fill: { fgColor: { rgb: AZUL } }, alignment: { vertical: 'center' } };
        poner(r, 0, { v: (opciones.titulo || spec.titulo).toUpperCase(), t: 's', s: estTitulo });
        rellenarFila(r, estTitulo, 1); merges.push({ s: { r, c: 0 }, e: { r, c: n - 1 } }); r++;
        const estEmpresa = { font: fuente({ sz: 10, color: { rgb: 'DBEAFE' } }), fill: { fgColor: { rgb: AZUL } } };
        poner(r, 0, { v: `${datosEmpresa.nombre}  ·  RFC ${datosEmpresa.rfc}  ·  Tel. ${datosEmpresa.telefono}`, t: 's', s: estEmpresa });
        rellenarFila(r, estEmpresa, 1); merges.push({ s: { r, c: 0 }, e: { r, c: n - 1 } }); r++;
        const estMeta = { font: fuente({ sz: 9, italic: true, color: { rgb: GRIS_TEXTO } }) };
        poner(r, 0, { v: `Generado el ${fechaLarga()} por ${usuarioActual()}${spec.descripcion && opciones.principal ? '  ·  ' + spec.descripcion : ''}`, t: 's', s: estMeta });
        merges.push({ s: { r, c: 0 }, e: { r, c: n - 1 } }); r += 2;

        const seccion = (texto) => {
            const est = { font: fuente({ sz: 11, bold: true, color: { rgb: AZUL } }), border: { bottom: { style: 'medium', color: { rgb: AZUL } } } };
            poner(r, 0, { v: texto, t: 's', s: est }); rellenarFila(r, est, 1);
            merges.push({ s: { r, c: 0 }, e: { r, c: n - 1 } }); r++;
        };

        // Filtros aplicados
        if (opciones.principal && spec.filtros && spec.filtros.length) {
            seccion('FILTROS APLICADOS');
            const estEt = { font: fuente({ bold: true, color: { rgb: GRIS_TEXTO } }), fill: { fgColor: { rgb: 'F1F5F9' } }, border: borde() };
            const estVal = { font: fuente(), border: borde() };
            spec.filtros.forEach(([etiqueta, valor]) => {
                poner(r, 0, { v: etiqueta, t: 's', s: estEt });
                poner(r, 1, { v: String(valor == null || valor === '' ? 'Todos' : valor), t: 's', s: estVal });
                rellenarFila(r, estVal, 2);
                merges.push({ s: { r, c: 1 }, e: { r, c: n - 1 } });
                r++;
            });
            r++;
        }

        // Resumen (indicadores)
        if (opciones.principal && spec.resumen && spec.resumen.length) {
            seccion('RESUMEN');
            const porFila = Math.min(n, 4);
            const anchoKpi = Math.max(1, Math.floor(n / porFila));
            for (let i = 0; i < spec.resumen.length; i += porFila) {
                const grupo = spec.resumen.slice(i, i + porFila);
                grupo.forEach((kpi, k) => {
                    const c0 = k * anchoKpi;
                    const c1 = k === porFila - 1 ? n - 1 : c0 + anchoKpi - 1;
                    const estEt = { font: fuente({ sz: 8, bold: true, color: { rgb: GRIS_TEXTO } }), fill: { fgColor: { rgb: AZUL_SUAVE } }, border: { top: { style: 'thin', color: { rgb: 'BFDBFE' } }, left: { style: 'medium', color: { rgb: AZUL_MEDIO } }, right: { style: 'thin', color: { rgb: 'BFDBFE' } } } };
                    const estVal = { font: fuente({ sz: 14, bold: true, color: { rgb: AZUL } }), fill: { fgColor: { rgb: AZUL_SUAVE } }, alignment: { horizontal: 'left' }, border: { bottom: { style: 'thin', color: { rgb: 'BFDBFE' } }, left: { style: 'medium', color: { rgb: AZUL_MEDIO } }, right: { style: 'thin', color: { rgb: 'BFDBFE' } } } };
                    poner(r, c0, { v: String(kpi.etiqueta).toUpperCase(), t: 's', s: estEt });
                    poner(r + 1, c0, celda(kpi.valor, kpi.tipo || 'texto', estVal));
                    for (let c = c0 + 1; c <= c1; c++) { poner(r, c, { v: '', t: 's', s: estEt }); poner(r + 1, c, { v: '', t: 's', s: estVal }); }
                    if (c1 > c0) { merges.push({ s: { r, c: c0 }, e: { r, c: c1 } }); merges.push({ s: { r: r + 1, c: c0 }, e: { r: r + 1, c: c1 } }); }
                });
                r += 3;
            }
        }

        // Detalle
        seccion(`${(opciones.subtitulo || 'DETALLE').toUpperCase()}  (${spec.filas.length} registro${spec.filas.length === 1 ? '' : 's'})`);
        const filaEncabezado = r;
        const estEnc = { font: fuente({ bold: true, color: { rgb: 'FFFFFF' } }), fill: { fgColor: { rgb: AZUL_MEDIO } }, alignment: { horizontal: 'center', vertical: 'center', wrapText: true }, border: borde(AZUL) };
        columnas.forEach((col, c) => poner(r, c, { v: col.titulo, t: 's', s: estEnc }));
        r++;
        if (!spec.filas.length) {
            const est = { font: fuente({ italic: true, color: { rgb: GRIS_TEXTO } }), alignment: { horizontal: 'center' }, border: borde() };
            poner(r, 0, { v: 'No hay registros con los filtros seleccionados.', t: 's', s: est });
            for (let c = 1; c < columnas.length; c++) poner(r, c, { v: '', t: 's', s: est });
            if (columnas.length > 1) merges.push({ s: { r, c: 0 }, e: { r, c: columnas.length - 1 } });
            r++;
        }
        spec.filas.forEach((fila, i) => {
            const fondo = i % 2 ? { fill: { fgColor: { rgb: GRIS_FONDO } } } : {};
            columnas.forEach((col, c) => {
                const est = Object.assign({ font: fuente(), border: borde('E2E8F0'), alignment: { vertical: 'top', horizontal: esNumerico(col.tipo) ? 'right' : (col.tipo === 'fecha' ? 'center' : 'left'), wrapText: col.tipo === 'texto' && (col.ancho || 0) >= 30 } }, fondo);
                poner(r, c, celda(fila[c], col.tipo || 'texto', est));
            });
            r++;
        });
        const ultimaDato = r - 1;
        const sumas = totales(columnas, spec.filas);
        if (spec.filas.length && sumas.some(v => v !== null)) {
            const estTot = { font: fuente({ bold: true, color: { rgb: AZUL } }), fill: { fgColor: { rgb: AZUL_CLARO } }, border: { top: { style: 'medium', color: { rgb: AZUL } }, bottom: { style: 'medium', color: { rgb: AZUL } } } };
            columnas.forEach((col, c) => {
                if (c === 0) poner(r, c, { v: 'TOTAL', t: 's', s: estTot });
                else poner(r, c, sumas[c] !== null ? celda(sumas[c], col.tipo, Object.assign({}, estTot, { alignment: { horizontal: 'right' } })) : { v: '', t: 's', s: estTot });
            });
            r++;
        }
        r++;
        poner(r, 0, { v: 'Documento generado por RepairFlow · Digital Processes S.A. de C.V. Los datos corresponden a los filtros indicados al momento de la descarga.', t: 's', s: { font: fuente({ sz: 8, italic: true, color: { rgb: '94A3B8' } }) } });
        merges.push({ s: { r, c: 0 }, e: { r, c: n - 1 } });

        ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r, c: n - 1 } });
        ws['!merges'] = merges;
        ws['!cols'] = Array.from({ length: n }, (_, c) => {
            const col = columnas[c];
            if (!col) return { wch: 14 };
            if (col.ancho) return { wch: col.ancho };
            const largo = Math.max(String(col.titulo).length, ...spec.filas.slice(0, 300).map(f => formatoPantalla(f[c], col.tipo).length));
            return { wch: Math.min(48, Math.max(10, largo + 2)) };
        });
        ws['!rows'] = [{ hpt: 28 }, { hpt: 16 }];
        ws['!rows'][filaEncabezado] = { hpt: 22 };
        if (spec.filas.length) ws['!autofilter'] = { ref: XLSX.utils.encode_range({ s: { r: filaEncabezado, c: 0 }, e: { r: ultimaDato, c: columnas.length - 1 } }) };
        ws['!margins'] = { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 };
        return ws;
    }

    function excel(spec) {
        const XLSX = window.XLSX;
        if (!XLSX || !XLSX.utils) {
            alert('No se pudo cargar la librería de Excel. Revisa tu conexión a internet e inténtalo de nuevo.');
            return false;
        }
        const libro = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(libro, hojaFormal(XLSX, spec, { principal: true }), 'Reporte');
        const grupo = agrupar(spec);
        if (grupo) XLSX.utils.book_append_sheet(libro, hojaFormal(XLSX, grupo, { titulo: spec.titulo, subtitulo: grupo.titulo }), grupo.nombre.replace(/[\\/?*[\]:]/g, ''));
        (spec.hojasExtra || []).forEach(h => {
            XLSX.utils.book_append_sheet(libro, hojaFormal(XLSX, h, { titulo: spec.titulo, subtitulo: h.titulo || h.nombre }), String(h.nombre).slice(0, 31).replace(/[\\/?*[\]:]/g, ''));
        });
        libro.Props = { Title: spec.titulo, Author: usuarioActual(), Company: empresa().nombre, CreatedDate: new Date() };
        XLSX.writeFile(libro, `${spec.archivo || 'RepairFlow_Reporte'}_${fechaArchivo()}.xlsx`);
        return true;
    }

    // ---------------------------------------------------------
    // PDF (documento imprimible)
    // ---------------------------------------------------------
    function tablaHTML(columnas, filas, conTotales = true) {
        const visibles = columnas.map((c, i) => ({ c, i })).filter(x => x.c.pdf !== false);
        const sumas = totales(columnas, filas);
        const cuerpo = filas.length
            ? filas.map(f => `<tr>${visibles.map(({ c, i }) => `<td class="${esNumerico(c.tipo) ? 'num' : (c.tipo === 'fecha' ? 'centro' : '')}">${esc(formatoPantalla(f[i], c.tipo))}</td>`).join('')}</tr>`).join('')
            : `<tr><td colspan="${visibles.length}" class="vacio">No hay registros con los filtros seleccionados.</td></tr>`;
        const pie = conTotales && filas.length && sumas.some(v => v !== null)
            ? `<tfoot><tr>${visibles.map(({ c, i }, k) => `<td class="${esNumerico(c.tipo) ? 'num' : ''}">${k === 0 ? 'TOTAL' : (sumas[i] !== null ? esc(formatoPantalla(sumas[i], c.tipo)) : '')}</td>`).join('')}</tr></tfoot>`
            : '';
        return `<table class="datos"><thead><tr>${visibles.map(({ c }) => `<th class="${esNumerico(c.tipo) ? 'num' : ''}">${esc(c.titulo)}</th>`).join('')}</tr></thead><tbody>${cuerpo}</tbody>${pie}</table>`;
    }

    // ---------------------------------------------------------
    // Vista previa: antes de descargar cualquier PDF se muestra una ventanita
    // con los filtros, el resumen y el detalle paginado. El PDF solo se genera
    // si la persona pulsa "Descargar PDF".
    // ---------------------------------------------------------
    const VP_POR_PAGINA = 8;
    let vpEstado = null;

    function estilosVistaPrevia() {
        if (document.getElementById('rfVistaPreviaEstilos')) return;
        const st = document.createElement('style');
        st.id = 'rfVistaPreviaEstilos';
        st.textContent = `
.rfvp-fondo { position: fixed; inset: 0; z-index: 10050; display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(15, 23, 42, .45); animation: rfvpEntrar .15s ease-out; }
@keyframes rfvpEntrar { from { opacity: 0; } to { opacity: 1; } }
.rfvp-caja { width: min(760px, 100%); max-height: calc(100vh - 32px); display: flex; flex-direction: column; background: #fff; border-radius: 14px; box-shadow: 0 24px 60px rgba(15, 23, 42, .28); overflow: hidden; font-family: inherit; color: #0f172a; }
.rfvp-caja.rfvp-ancha { width: min(1000px, 100%); }
.rfvp-cab { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 14px 18px; background: #eff6ff; border-bottom: 1px solid #dbeafe; color: #1e3a8a; }
.rfvp-cab small { display: block; font-size: .68rem; font-weight: 700; color: #2563eb; text-transform: uppercase; letter-spacing: .06em; }
.rfvp-cab strong { display: block; font-size: 1.02rem; font-weight: 800; margin-top: 1px; color: #0f172a; }
.rfvp-cerrar-x { width: 30px; height: 30px; flex: none; border: 0; border-radius: 8px; background: #fff; border: 1px solid #dbeafe; color: #475569; cursor: pointer; font-size: 1rem; line-height: 1; }
.rfvp-cerrar-x:hover { background: #dbeafe; color: #1e3a8a; }
.rfvp-cuerpo { padding: 14px 18px 4px; overflow-y: auto; min-height: 0; }
.rfvp-desc { margin: 0 0 10px; font-size: .78rem; color: #475569; }
.rfvp-filtros { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.rfvp-filtro { font-size: .72rem; padding: 3px 9px; border-radius: 999px; background: #eff6ff; border: 1px solid #bfdbfe; color: #1e40af; }
.rfvp-filtro b { color: #64748b; font-weight: 600; margin-right: 3px; }
.rfvp-kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 8px; margin-bottom: 12px; }
.rfvp-kpi { padding: 7px 10px; border: 1px solid #bfdbfe; border-left: 3px solid #2563eb; border-radius: 8px; background: #f8fbff; }
.rfvp-kpi span { display: block; font-size: .64rem; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: .04em; }
.rfvp-kpi strong { display: block; font-size: .98rem; color: #1e3a8a; font-family: 'JetBrains Mono', monospace; margin-top: 2px; }
.rfvp-tabla-wrap { border: 1px solid #e2e8f0; border-radius: 9px; overflow-x: auto; }
.rfvp-tabla { width: 100%; border-collapse: collapse; font-size: .76rem; }
.rfvp-tabla th { background: #f1f5f9; color: #475569; font-size: .66rem; text-transform: uppercase; letter-spacing: .04em; text-align: left; padding: 7px 9px; white-space: nowrap; border-bottom: 1px solid #e2e8f0; }
.rfvp-tabla td { padding: 6px 9px; border-bottom: 1px solid #f1f5f9; white-space: nowrap; max-width: 230px; overflow: hidden; text-overflow: ellipsis; }
.rfvp-tabla tr:last-child td { border-bottom: 0; }
.rfvp-tabla .num { text-align: right; font-family: 'JetBrains Mono', monospace; }
.rfvp-tabla .vacio { text-align: center; color: #94a3b8; padding: 16px; font-style: italic; }
.rfvp-pie-tabla { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin: 8px 0 10px; font-size: .74rem; color: #64748b; }
.rfvp-pager { display: flex; align-items: center; gap: 8px; }
.rfvp-btn { display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px; border-radius: 8px; font: inherit; font-size: .8rem; font-weight: 700; cursor: pointer; border: 1px solid #cbd5e1; background: #fff; color: #334155; }
.rfvp-btn:hover:not(:disabled) { background: #f8fafc; border-color: #94a3b8; }
.rfvp-btn:disabled { opacity: .45; cursor: default; }
.rfvp-btn-mini { padding: 4px 10px; font-size: .74rem; }
.rfvp-btn-primario { background: #2563eb; border-color: #2563eb; color: #fff; }
.rfvp-btn-primario:hover:not(:disabled) { background: #1d4ed8; border-color: #1d4ed8; }
.rfvp-acciones { display: flex; justify-content: flex-end; gap: 9px; padding: 12px 18px; border-top: 1px solid #f1f5f9; background: #fff; }`;
        document.head.appendChild(st);
    }

    function cerrarVistaPrevia() {
        document.getElementById('rfVistaPrevia')?.remove();
        document.removeEventListener('keydown', teclaVistaPrevia);
        vpEstado = null;
    }
    function teclaVistaPrevia(e) { if (e.key === 'Escape') cerrarVistaPrevia(); }

    function pintarTablaVistaPrevia() {
        const caja = document.getElementById('rfVistaPrevia');
        if (!caja || !vpEstado) return;
        const { spec, pagina } = vpEstado;
        const visibles = spec.columnas.map((c, i) => ({ c, i })).filter(x => x.c.pdf !== false);
        const total = spec.filas.length;
        const paginas = Math.max(1, Math.ceil(total / VP_POR_PAGINA));
        const actual = Math.min(Math.max(0, pagina), paginas - 1);
        vpEstado.pagina = actual;
        const filas = spec.filas.slice(actual * VP_POR_PAGINA, actual * VP_POR_PAGINA + VP_POR_PAGINA);
        caja.querySelector('tbody').innerHTML = filas.length
            ? filas.map(f => `<tr>${visibles.map(({ c, i }) => { const t = formatoPantalla(f[i], c.tipo); return `<td class="${esNumerico(c.tipo) ? 'num' : ''}" title="${esc(t)}">${esc(t)}</td>`; }).join('')}</tr>`).join('')
            : `<tr><td colspan="${visibles.length}" class="vacio">No hay registros con los filtros seleccionados.</td></tr>`;
        caja.querySelector('[data-rfvp-conteo]').textContent = `${total} registro${total === 1 ? '' : 's'} en el reporte`;
        caja.querySelector('[data-rfvp-pager]').innerHTML = paginas > 1
            ? `<button type="button" class="rfvp-btn rfvp-btn-mini" data-rfvp-pag="${actual - 1}" ${actual === 0 ? 'disabled' : ''}>Anterior</button>
               <span>Página ${actual + 1} de ${paginas}</span>
               <button type="button" class="rfvp-btn rfvp-btn-mini" data-rfvp-pag="${actual + 1}" ${actual >= paginas - 1 ? 'disabled' : ''}>Siguiente</button>`
            : '';
    }

    function vistaPrevia(spec) {
        estilosVistaPrevia();
        cerrarVistaPrevia();
        vpEstado = { spec, pagina: 0 };
        const visibles = spec.columnas.filter(c => c.pdf !== false);
        const filtros = (spec.filtros || []).map(([k, v]) => `<span class="rfvp-filtro"><b>${esc(k)}:</b>${esc(v == null || v === '' ? 'Todos' : v)}</span>`).join('');
        const resumen = (spec.resumen || []).map(k => `<div class="rfvp-kpi"><span>${esc(k.etiqueta)}</span><strong>${esc(formatoPantalla(k.valor, k.tipo || 'texto'))}</strong></div>`).join('');
        const fondo = document.createElement('div');
        fondo.id = 'rfVistaPrevia';
        fondo.className = 'rfvp-fondo';
        fondo.innerHTML = `
            <div class="rfvp-caja${visibles.length > 6 ? ' rfvp-ancha' : ''}" role="dialog" aria-modal="true" aria-label="Vista previa del reporte">
                <div class="rfvp-cab">
                    <div><small>Vista previa</small><strong>${esc(spec.titulo)}</strong></div>
                    <button type="button" class="rfvp-cerrar-x" data-rfvp-cerrar aria-label="Cerrar">&times;</button>
                </div>
                <div class="rfvp-cuerpo">
                    ${spec.descripcion ? `<p class="rfvp-desc">${esc(spec.descripcion)}</p>` : ''}
                    ${filtros ? `<div class="rfvp-filtros">${filtros}</div>` : ''}
                    ${resumen ? `<div class="rfvp-kpis">${resumen}</div>` : ''}
                    <div class="rfvp-tabla-wrap"><table class="rfvp-tabla"><thead><tr>${visibles.map(c => `<th class="${esNumerico(c.tipo) ? 'num' : ''}">${esc(c.titulo)}</th>`).join('')}</tr></thead><tbody></tbody></table></div>
                    <div class="rfvp-pie-tabla"><span data-rfvp-conteo></span><div class="rfvp-pager" data-rfvp-pager></div></div>
                </div>
                <div class="rfvp-acciones">
                    <button type="button" class="rfvp-btn" data-rfvp-cerrar>Cerrar</button>
                    <button type="button" class="rfvp-btn rfvp-btn-primario" data-rfvp-descargar><i class="fa-solid fa-file-pdf"></i> Descargar PDF</button>
                </div>
            </div>`;
        fondo.addEventListener('click', e => {
            if (e.target === fondo || e.target.closest('[data-rfvp-cerrar]')) { cerrarVistaPrevia(); return; }
            const pag = e.target.closest('[data-rfvp-pag]');
            if (pag && !pag.disabled) { vpEstado.pagina = Number(pag.dataset.rfvpPag); pintarTablaVistaPrevia(); return; }
            if (e.target.closest('[data-rfvp-descargar]')) { const s = vpEstado.spec; cerrarVistaPrevia(); (window.RFReporte && window.RFReporte.pdfDirecto || pdfDirecto)(s); }
        });
        document.body.appendChild(fondo);
        document.addEventListener('keydown', teclaVistaPrevia);
        pintarTablaVistaPrevia();
        fondo.querySelector('[data-rfvp-descargar]').focus();
        return true;
    }

    // Todo reporte en PDF pasa primero por la vista previa
    function pdf(spec) { return vistaPrevia(spec); }

    function pdfDirecto(spec) {
        const datos = empresa();
        const fecha = fechaLarga();
        const logo = new URL('logo-repairflow.png', location.href).href;
        const grupo = agrupar(spec);
        const orientacion = spec.orientacion || (spec.columnas.filter(c => c.pdf !== false).length > 6 ? 'landscape' : 'portrait');

        const filtros = (spec.filtros || []).map(([k, v]) => `<div class="filtro"><span>${esc(k)}</span><strong>${esc(v == null || v === '' ? 'Todos' : v)}</strong></div>`).join('');
        const resumen = (spec.resumen || []).map(k => `<div class="kpi"><span>${esc(k.etiqueta)}</span><strong>${esc(formatoPantalla(k.valor, k.tipo || 'texto'))}</strong></div>`).join('');

        const html = `<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>${esc(spec.titulo)}</title>
<style>
  @page { size: letter ${orientacion}; margin: 14mm 12mm 16mm; @bottom-right { content: "Página " counter(page) " de " counter(pages); font: 8px Arial, sans-serif; color: #64748b; } @bottom-left { content: "RepairFlow · ${esc(datos.nombre)}"; font: 8px Arial, sans-serif; color: #64748b; } }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; font-family: 'Segoe UI', Arial, Helvetica, sans-serif; color: #0f172a; font-size: 10px; }
  .encabezado { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding-bottom: 10px; border-bottom: 3px solid #1e3a8a; }
  .marca { display: flex; align-items: center; gap: 12px; }
  .marca img { height: 38px; }
  .marca h1 { margin: 0; font-size: 13px; color: #1e3a8a; }
  .marca p { margin: 2px 0 0; color: #64748b; font-size: 8.5px; }
  .doc { text-align: right; }
  .doc h2 { margin: 0; font-size: 16px; letter-spacing: .02em; text-transform: uppercase; color: #0f172a; }
  .doc p { margin: 2px 0 0; color: #475569; font-size: 8.5px; }
  .descripcion { margin: 10px 0 0; color: #334155; font-size: 9.5px; }
  h3 { margin: 16px 0 7px; font-size: 9.5px; text-transform: uppercase; letter-spacing: .08em; color: #1e3a8a; border-bottom: 1px solid #bfdbfe; padding-bottom: 4px; }
  .filtros { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px 10px; }
  .filtro { display: flex; justify-content: space-between; gap: 8px; padding: 5px 8px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 4px; }
  .filtro span { color: #64748b; } .filtro strong { text-align: right; }
  .kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
  .kpi { padding: 8px 10px; background: #eff6ff; border: 1px solid #bfdbfe; border-left: 4px solid #1e40af; border-radius: 4px; }
  .kpi span { display: block; color: #475569; font-size: 7.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .05em; }
  .kpi strong { display: block; margin-top: 3px; font-size: 14px; color: #1e3a8a; }
  table.datos { width: 100%; border-collapse: collapse; }
  table.datos thead { display: table-header-group; }
  table.datos tfoot { display: table-row-group; }
  table.datos tr { page-break-inside: avoid; }
  table.datos th { background: #1e40af; color: #fff; font-size: 8px; text-transform: uppercase; letter-spacing: .04em; padding: 6px 6px; text-align: left; border: 1px solid #1e3a8a; }
  table.datos td { padding: 5px 6px; border-bottom: 1px solid #e2e8f0; vertical-align: top; }
  table.datos tbody tr:nth-child(even) td { background: #f8fafc; }
  table.datos tfoot td { font-weight: 700; color: #1e3a8a; background: #dbeafe; border-top: 2px solid #1e3a8a; border-bottom: 2px solid #1e3a8a; }
  .num { text-align: right; white-space: nowrap; } .centro { text-align: center; white-space: nowrap; }
  .vacio { text-align: center; color: #64748b; padding: 18px; font-style: italic; }
  .grupo { width: 60%; }
  .firmas { display: grid; grid-template-columns: 1fr 1fr; gap: 60px; margin-top: 46px; page-break-inside: avoid; }
  .firmas div { border-top: 1px solid #0f172a; padding-top: 5px; text-align: center; font-size: 9px; color: #334155; }
  .nota { margin-top: 14px; color: #94a3b8; font-size: 8px; font-style: italic; }
</style></head><body>
  <div class="encabezado">
    <div class="marca"><img src="${esc(logo)}" alt=""><div><h1>${esc(datos.nombre)}</h1><p>RFC ${esc(datos.rfc)} · Tel. ${esc(datos.telefono)} · ${esc(datos.correo)}</p></div></div>
    <div class="doc"><h2>${esc(spec.titulo)}</h2><p>Emitido: ${esc(fecha)}</p><p>Elaboró: ${esc(usuarioActual())}</p></div>
  </div>
  ${spec.descripcion ? `<p class="descripcion">${esc(spec.descripcion)}</p>` : ''}
  ${filtros ? `<h3>Filtros aplicados</h3><div class="filtros">${filtros}</div>` : ''}
  ${resumen ? `<h3>Resumen</h3><div class="kpis">${resumen}</div>` : ''}
  ${grupo && grupo.filas.length > 1 ? `<h3>${esc(grupo.titulo)}</h3><div class="grupo">${tablaHTML(grupo.columnas, grupo.filas)}</div>` : ''}
  <h3>Detalle · ${spec.filas.length} registro${spec.filas.length === 1 ? '' : 's'}</h3>
  ${tablaHTML(spec.columnas, spec.filas)}
  ${(spec.hojasExtra || []).map(h => `<h3>${esc(h.titulo || h.nombre)}</h3>${tablaHTML(h.columnas, h.filas)}`).join('')}
  ${spec.firmas === false ? '' : '<div class="firmas"><div>Elaboró</div><div>Revisó / Autorizó</div></div>'}
  <p class="nota">Documento generado por RepairFlow · Digital Processes S.A. de C.V. Los datos corresponden a los filtros indicados al momento de la emisión.</p>
</body></html>`;

        let marco = document.getElementById('rfReportePrintFrame');
        if (marco) marco.remove();
        marco = document.createElement('iframe');
        marco.id = 'rfReportePrintFrame';
        marco.setAttribute('aria-hidden', 'true');
        marco.style.cssText = 'position:fixed;left:-10000px;top:0;width:1100px;height:800px;border:0;opacity:0;pointer-events:none;';
        document.body.appendChild(marco);
        const doc = marco.contentWindow.document;
        doc.open(); doc.write(html); doc.close();
        const imprimir = () => { try { marco.contentWindow.focus(); marco.contentWindow.print(); } catch (_) { /* sin impresión */ } };
        const img = doc.querySelector('img');
        if (img && !img.complete) { img.onload = imprimir; img.onerror = imprimir; setTimeout(() => { if (!img.complete) imprimir(); }, 1500); }
        else setTimeout(imprimir, 250);
        return true;
    }

    // Etiqueta legible de un <select> o el valor de un input (para la sección "Filtros aplicados")
    function textoFiltro(id, vacio = 'Todos') {
        const el = document.getElementById(id);
        if (!el) return vacio;
        if (el.tagName === 'SELECT') {
            const op = el.selectedOptions && el.selectedOptions[0];
            return op ? op.textContent.replace(/^Ordenar:\s*/i, '').trim() : vacio;
        }
        const v = String(el.value || '').trim();
        return v || vacio;
    }

    window.RFReporte = { excel, pdf, pdfDirecto, vistaPrevia, textoFiltro, formato: formatoPantalla };
})();
