// recepcion.js - Recepción, agenda, clientes, saldos, ventas y catálogo de stock.
// Diseñado para funcionar con el esquema actual de Supabase y con mejoras opcionales
// (ver migracion_opcional.sql). Si una tabla/columna nueva no existe, se usa un
// respaldo local sin romper la pantalla.

const URL_PORTAL_CLIENTE = 'https://maldonadoval.github.io/Repairflow/cliente.html';

// =========================================================
// ESTADO EN MEMORIA
// =========================================================
let listaTecnicosRecep = [];
let listaOrdenesRecep = [];
let listaInventarioRecep = [];
let ordenesCargadas = false;

let folioAbandonoActivo = '';
let clienteHistorialActual = null;
let reingresoActivo = null;
let horaInicioAgendaRecepSeleccionada = '';

let ordenAbonoActiva = {
    folio: '',
    cliente: '',
    total: 0,
    anticipoActual: 0,
    metodo: 'Efectivo'
};

// =========================================================
// HORARIOS (BLOQUES DE 15 MINUTOS)
// =========================================================
function minutosAHoraRecep(mins) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

function generarHorariosRecep(minInicio, minFin, paso) {
    const lista = [];
    for (let m = minInicio; m <= minFin; m += paso) {
        lista.push(minutosAHoraRecep(m));
    }
    return lista;
}

// Rejilla de agenda: cada 30 minutos para que sea legible.
const HORARIOS_AGENDA_RECEP = generarHorariosRecep(9 * 60, 18 * 60 + 30, 30);
// Selectores del formulario: cada 15 minutos (permite 13:00 a 13:45).
const HORARIOS_INICIO_RECEP = generarHorariosRecep(9 * 60, 18 * 60 + 45, 15);
const HORARIOS_FIN_RECEP = generarHorariosRecep(9 * 60 + 15, 19 * 60, 15);

// =========================================================
// UTILIDADES
// =========================================================
function escaparHTML(valor) {
    return String(valor == null ? '' : valor).replace(/[&<>"']/g, (c) => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[c]));
}

// Codifica un texto para usarlo dentro de un onclick (comillas simples).
function codificarParaAttr(valor) {
    return encodeURIComponent(String(valor == null ? '' : valor))
        .replace(/'/g, '%27')
        .replace(/"/g, '%22');
}

function normalizarTexto(texto) {
    return String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function formatearMoneda(valor) {
    return `$${(Number(valor) || 0).toFixed(2)}`;
}

function imprimirDocumentoHTMLRecepcion(html) {
    let frame = document.getElementById('repairflowRecepcionPrintFrame');
    if (!frame) {
        frame = document.createElement('iframe');
        frame.id = 'repairflowRecepcionPrintFrame';
        frame.setAttribute('aria-hidden', 'true');
        frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:900px;height:700px;border:0;opacity:0;pointer-events:none;';
        document.body.appendChild(frame);
    }
    const ventana = frame.contentWindow;
    const doc = ventana.document;
    doc.open();
    doc.write(html);
    doc.close();
    setTimeout(() => {
        try {
            ventana.focus();
            ventana.print();
        } catch (error) {
            mostrarToastRecepcion('No se pudo imprimir', 'Vuelve a intentarlo desde el reporte.');
        }
    }, 250);
}

function formatearFechaLocalISORecep(fechaObj) {
    const anio = fechaObj.getFullYear();
    const mes = String(fechaObj.getMonth() + 1).padStart(2, '0');
    const dia = String(fechaObj.getDate()).padStart(2, '0');
    return `${anio}-${mes}-${dia}`;
}

function horaAMinutosRecep(horaStr) {
    if (!horaStr) return null;
    const [h, m] = String(horaStr).slice(0, 5).split(':').map(Number);
    if (isNaN(h)) return null;
    return h * 60 + (m || 0);
}

function sumarMinutosRecep(horaStr, minutos) {
    const base = horaAMinutosRecep(horaStr);
    if (base === null) return '10:00';
    return minutosAHoraRecep(Math.min(19 * 60, base + minutos));
}

// Fecha de la cita (para agenda y disponibilidad).
function fechaOrdenISO(orden) {
    const cruda = orden.fecha_cita || orden.fecha || orden.created_at || '';
    return String(cruda).slice(0, 10);
}

// Fecha en que se recibió/registró la orden (para ventas e historial de visitas).
function fechaRegistroISO(orden) {
    const cruda = orden.fecha || orden.created_at || '';
    return String(cruda).slice(0, 10);
}

// Días esperando a que lo recojan: desde que el técnico lo terminó (historial);
// si no hay ese registro, desde la cita o el ingreso. Cuenta para rezagados (15) y almacenaje (30).
function calcularDiasEnEspera(orden) {
    const listo = (typeof fechasEntregasRecep !== 'undefined') ? fechasEntregasRecep.get(String(orden.folio))?.listo : '';
    const soloFecha = String(listo || orden.fecha_cita || orden.fecha || orden.created_at || '').slice(0, 10);
    if (!soloFecha) return 0;

    const [anio, mes, dia] = soloFecha.split('-').map(Number);
    if (!anio || !mes || !dia) return 0;

    const fechaOrden = new Date(anio, mes - 1, dia, 12, 0, 0);
    const hoy = new Date();
    hoy.setHours(12, 0, 0, 0);

    return Math.max(0, Math.floor((hoy - fechaOrden) / (1000 * 60 * 60 * 24)));
}

function mostrarToastRecepcion(titulo, mensaje) {
    const toast = document.getElementById('toastRecepcion');
    const elTit = document.getElementById('toastTitulo');
    const elMsg = document.getElementById('toastMensaje');
    if (!toast || !elTit || !elMsg) return;

    elTit.textContent = titulo;
    elMsg.textContent = mensaje;
    toast.style.display = 'flex';

    clearTimeout(window._toastTimerRecep);
    window._toastTimerRecep = setTimeout(() => {
        toast.style.display = 'none';
    }, 4600);
}

// =========================================================
// ESTATUS / DINERO
// =========================================================
function esOrdenEntregadaRecep(orden) {
    return typeof window.repairflowEstadoEntregado === 'function'
        ? window.repairflowEstadoEntregado(orden.estatus)
        : normalizarTexto(orden.estatus) === 'entregado';
}

function esOrdenResguardo(orden) {
    const est = normalizarTexto(orden.estatus);
    return typeof window.repairflowEstadoResguardo === 'function'
        ? window.repairflowEstadoResguardo(orden.estatus)
        : est === 'abandonado' || est === 'resguardo';
}

function esOrdenListaParaEntrega(orden) {
    const est = normalizarTexto(orden.estatus);
    if (orden.estatus && typeof window.repairflowGrupoEstado === 'function') {
        return window.repairflowGrupoEstado(orden.estatus) === 'listo';
    }
    return est === 'listo para entrega' || est === 'listo' || Number(orden.etapa_index) === 5;
}

function esOrdenFinalizada(orden) {
    const estado = normalizarTexto(orden.estatus);
    if (estado === 'cancelado' || estado === 'abandonado' || estado === 'resguardo') return false;
    return esOrdenEntregadaRecep(orden) || esOrdenListaParaEntrega(orden);
}

function obtenerMontosOrden(orden) {
    const total = Number(orden.costo) || 0;
    const anticipo = Number(orden.anticipo) || 0;
    return { total, anticipo, restante: Math.max(0, total - anticipo) };
}

// Monto que se asume cobrado. Si la orden ya está lista/entregada se considera
// liquidada; si sigue en taller solo se cuenta el anticipo recibido.
function montoCobradoOrden(orden) {
    const { total, anticipo } = obtenerMontosOrden(orden);
    return esOrdenFinalizada(orden) ? Math.max(total, anticipo) : anticipo;
}

function categoriaMetodo(metodo) {
    const m = normalizarTexto(metodo);
    if (m.includes('tarjeta')) return 'Tarjeta';
    if (m.includes('transfer') || m.includes('digital') || m.includes('deposito')) return 'Transferencia';
    return 'Efectivo';
}

function renderBadgePrioridadRecep(prioridad) {
    const p = normalizarTexto(prioridad);
    if (p === 'urgente') {
        return '<span class="badge-urgente"><i class="fa-solid fa-fire"></i> Urgente</span>';
    }
    if (p === 'garantia') {
        return '<span class="badge-garantia"><i class="fa-solid fa-shield-halved"></i> Garantía</span>';
    }
    return '';
}

// =========================================================
// CARGA DE DATOS
// =========================================================
async function asegurarOrdenes(forzar) {
    if (typeof supabaseClient === 'undefined') return;
    if (ordenesCargadas && !forzar) return;

    const { data, error } = await supabaseClient
        .from('ordenes')
        .select('*')
        .order('id', { ascending: false });

    if (error) {
        console.error('Error al cargar órdenes:', error);
        return;
    }

    listaOrdenesRecep = data || [];
    ordenesCargadas = true;
}

async function cargarTecnicos() {
    if (typeof supabaseClient === 'undefined') return;

    const { data: usuarios, error } = await supabaseClient
        .from('usuarios')
        .select('*')
        .or('rol.ilike.%tecnico%,rol.ilike.%ingeniero%');

    if (error) {
        console.error('Error al cargar técnicos:', error);
        return;
    }

    // Todos (para saber si el técnico de una orden fue eliminado o desactivado) y solo los activos (para asignar)
    tecnicosTodosRecep = (usuarios || []).filter(u => u.nombre);
    tecnicosCargadosRecep = true;
    listaTecnicosRecep = tecnicosTodosRecep.filter(u => tecnicoActivoRecep(u));

    const selectTecnico = document.getElementById('tecnico-asignado');
    if (selectTecnico) {
        selectTecnico.innerHTML = '<option value="">Asignar después</option>';
        const vistos = new Set();
        listaTecnicosRecep.forEach(usr => {
            if (vistos.has(usr.nombre)) return;
            vistos.add(usr.nombre);

            const esIngeniero = normalizarTexto(usr.rol).includes('ingeniero');
            const option = document.createElement('option');
            option.value = usr.nombre;
            option.textContent = `${esIngeniero ? 'Ing.' : 'Téc.'} ${usr.nombre}`;
            selectTecnico.appendChild(option);
        });
    }

    const selectAgenda = document.getElementById('agendaRecepcionTecnico');
    if (selectAgenda) {
        const actualAgenda = selectAgenda.value;
        selectAgenda.innerHTML = '<option value="">Selecciona un ingeniero...</option>' + listaTecnicosRecep.map(usr => {
            const rol = normalizarTexto(usr.rol).includes('ingeniero') ? 'Ingeniero' : 'Técnico';
            return `<option value="${escaparHTML(usr.nombre)}">${rol} · ${escaparHTML(usr.nombre)}</option>`;
        }).join('');
        if (actualAgenda && listaTecnicosRecep.some(item => item.nombre === actualAgenda)) selectAgenda.value = actualAgenda;
    }

    poblarFiltroAgendaRecepcion();

    poblarFiltroTecnicosVentas();
}

function poblarFiltroTecnicosVentas() {
    const select = document.getElementById('filtroVentasTecnico');
    // Ahora es un buscador con lista (RFCombo): ya no se llena como select
    if (!select || select.tagName !== 'SELECT') return;

    const valorActual = select.value;
    const nombres = new Set();
    listaTecnicosRecep.forEach(t => t.nombre && nombres.add(t.nombre));
    listaOrdenesRecep.forEach(o => o.tecnico && nombres.add(o.tecnico));

    select.innerHTML = '<option value="">Todos los técnicos</option>' +
        [...nombres].sort((a, b) => a.localeCompare(b, 'es')).map(nombre =>
            `<option value="${escaparHTML(nombre)}">${escaparHTML(nombre)}</option>`
        ).join('');

    if (valorActual && [...nombres].includes(valorActual)) {
        select.value = valorActual;
    }
}

function poblarFiltroEstadosVentas() {
    const select = document.getElementById('filtroVentasEstado');
    if (select && typeof window.poblarSelectEstadosOrden === 'function') {
        window.poblarSelectEstadosOrden(select, 'Todos los estados');
    }
}

function poblarFiltroAgendaRecepcion() {
    const select = document.getElementById('agendaTecnicoFiltro');
    if (!select) return;
    const actual = select.value;
    select.innerHTML = '<option value="">Resumen de todos</option>' + listaTecnicosRecep.map(tec => {
        const prefijo = normalizarTexto(tec.rol).includes('ingeniero') ? 'Ing.' : 'Téc.';
        const nombre = escaparHTML(tec.nombre || '');
        return `<option value="${nombre}">${prefijo} ${nombre}</option>`;
    }).join('');
    if (actual && listaTecnicosRecep.some(tec => tec.nombre === actual)) select.value = actual;
}

function actualizarDisponibilidadTecnicos() {
    const select = document.getElementById('tecnico-asignado');
    const aviso = document.getElementById('disponibilidadTecnicoRecep');
    if (!select) return;

    const fecha = document.getElementById('fecha-cita')?.value || formatearFechaLocalISORecep(new Date());
    const inicio = document.getElementById('hora-cita')?.value || '09:00';
    const fin = document.getElementById('hora-fin-cita')?.value || sumarMinutosRecep(inicio, 45);
    const elegido = select.value;

    Array.from(select.options).forEach(opcion => {
        if (!opcion.value) return;
        const tecnico = listaTecnicosRecep.find(item => item.nombre === opcion.value);
        if (!tecnico) return;
        const prefijo = normalizarTexto(tecnico.rol).includes('ingeniero') ? 'Ing.' : 'Téc.';
        const ocupado = Boolean(hayChoqueAgenda(opcion.value, fecha, inicio, fin));
        opcion.textContent = `${prefijo} ${tecnico.nombre} · ${ocupado ? 'Ocupado' : 'Disponible'}`;
        opcion.dataset.disponible = ocupado ? 'no' : 'si';
    });

    if (aviso) {
        if (!elegido) {
            aviso.textContent = `Disponibilidad para ${fecha}, ${inicio}–${fin}. Elige un técnico para comprobar el horario.`;
            aviso.style.color = '#64748b';
        } else {
            const choque = hayChoqueAgenda(elegido, fecha, inicio, fin);
            aviso.textContent = choque
                ? `Horario ocupado: ${elegido} ya tiene el folio #${choque.folio} entre ${choque.hora_cita || '—'} y ${choque.hora_fin || '—'}.`
                : `${elegido} está disponible el ${fecha} de ${inicio} a ${fin}.`;
            aviso.style.color = choque ? '#b91c1c' : '#047857';
        }
    }
}

let paginaSelectorAgendaRecep = 0;

async function abrirSelectorAgendaRecepcion() {
    paginaSelectorAgendaRecep = 0;
    // Relee las órdenes para reflejar horarios que el ingeniero haya cambiado
    await asegurarOrdenes(true);
    const finPrevio = document.getElementById('hora-fin-cita')?.value || '';
    const inputFinModal = document.getElementById('agendaRecepcionHoraFin');
    if (inputFinModal) inputFinModal.value = document.getElementById('hora-cita')?.value ? finPrevio : '';
    const hoy = formatearFechaLocalISORecep(new Date());
    const fechaActual = document.getElementById('fecha-cita')?.value || hoy;
    const tecnicoActual = document.getElementById('tecnico-asignado')?.value || '';
    const inputFecha = document.getElementById('agendaRecepcionFecha');
    const selectTecnico = document.getElementById('agendaRecepcionTecnico');
    if (inputFecha) inputFecha.value = fechaActual;
    if (selectTecnico) selectTecnico.value = tecnicoActual;
    horaInicioAgendaRecepSeleccionada = document.getElementById('hora-cita')?.value || '';
    actualizarFinSelectorAgendaRecepcion();
    renderizarSelectorAgendaRecepcion();
    const modal = document.getElementById('modalAgendaRecepcion');
    if (modal) modal.style.display = 'flex';
}

function cerrarSelectorAgendaRecepcion() {
    const modal = document.getElementById('modalAgendaRecepcion');
    if (modal) modal.style.display = 'none';
}

function renderizarSelectorAgendaRecepcion() {
    const contenedor = document.getElementById('agendaRecepcionHorarios');
    const textoSeleccion = document.getElementById('agendaRecepcionSeleccionTexto');
    if (!contenedor) return;
    const tecnico = document.getElementById('agendaRecepcionTecnico')?.value || '';
    const fecha = document.getElementById('agendaRecepcionFecha')?.value || '';
    const modalBox = document.querySelector('#modalAgendaRecepcion .modal-agenda-box');
    modalBox?.classList.toggle('modo-resumen', !tecnico);
    if (!fecha) {
        contenedor.innerHTML = '<div class="agenda-empty-preview" style="grid-column:1/-1;">Selecciona un día para consultar la agenda.</div>';
        actualizarBotonConfirmarAgendaRecepcion();
        return;
    }
    if (!tecnico) {
        // Paso 1: resumen de ocupación de todos los ingenieros para elegir con información
        const A = window.RFAgenda;
        const fBuscar = normalizarTexto(document.getElementById('selFiltroBuscar')?.value || '');
        const fRol = document.getElementById('selFiltroRol')?.value || '';
        const fTurno = document.getElementById('selFiltroTurno')?.value || '';
        const fDur = Number(document.getElementById('selFiltroDur')?.value || 0);
        const fOrden = document.getElementById('selFiltroOrden')?.value || 'libre';
        const [vIni, vFin] = fTurno === 'manana' ? [9 * 60, 13 * 60] : (fTurno === 'tarde' ? [13 * 60, 19 * 60] : [AGENDA_INICIO_MIN, AGENDA_FIN_MIN]);
        const durMin = Math.max(fDur, A.DUR_MIN || 10);
        const filtrando = Boolean(fTurno || fDur);
        const todasFilas = resumenOcupacionTecnicos(fecha).map(f => {
            // Huecos recortados al turno elegido y que alcancen la duración pedida
            const huecos = huecosLibresRecep(f.tec.nombre, fecha)
                .map(h => ({ ini: Math.max(h.ini, vIni), fin: Math.min(h.fin, vFin) }))
                .filter(h => h.fin - h.ini >= durMin);
            const libreMin = huecos.reduce((s, h) => s + (h.fin - h.ini), 0);
            return { ...f, huecos, libreMin, primero: huecos[0] || null };
        });
        let filas = todasFilas.filter(f => {
            if (fBuscar && !normalizarTexto(f.tec.nombre).includes(fBuscar)) return false;
            const esIng = normalizarTexto(f.tec.rol).includes('ingeniero');
            if (fRol === 'ingeniero' && !esIng) return false;
            if (fRol === 'tecnico' && esIng) return false;
            if (filtrando && !f.primero) return false;
            return true;
        });
        const nombreCmp = (a, b) => a.tec.nombre.localeCompare(b.tec.nombre, 'es');
        if (fOrden === 'nombre') filas.sort(nombreCmp);
        else if (fOrden === 'pronto') filas.sort((a, b) => (a.primero ? a.primero.ini : 1e9) - (b.primero ? b.primero.ini : 1e9) || b.libreMin - a.libreMin || nombreCmp(a, b));
        else filas.sort((a, b) => (b.primero ? 1 : 0) - (a.primero ? 1 : 0) || b.libreMin - a.libreMin || nombreCmp(a, b));
        const disponibles = filas.filter(f => f.primero).length;

        const porPagina = 6;
        const paginas = Math.max(1, Math.ceil(filas.length / porPagina));
        paginaSelectorAgendaRecep = Math.min(Math.max(0, paginaSelectorAgendaRecep), paginas - 1);
        const filasHTML = filas.slice(paginaSelectorAgendaRecep * porPagina, paginaSelectorAgendaRecep * porPagina + porPagina).map(f => {
            const prefijo = normalizarTexto(f.tec.rol).includes('ingeniero') ? 'Ing.' : 'Téc.';
            const pct = Math.round(f.ocupacion * 100);
            const nivel = f.ocupacion >= 0.9 ? 'lleno' : (f.ocupacion >= 0.5 ? 'medio' : 'libre');
            const p = f.primero;
            return `<button type="button" class="selector-tec-fila" data-elegir-tecnico="${escaparHTML(f.tec.nombre)}"${p ? ` data-sugerir-ini="${A.aHora(p.ini)}"` : ''} ${p ? '' : 'disabled'}>
                <span class="selector-tec-nombre">${prefijo} ${escaparHTML(f.tec.nombre)}<small>${f.n} cita(s) este día · ${p ? A.duracionTexto(f.libreMin) + ' libres' : 'sin espacio'}</small></span>
                <span class="selector-tec-ocup selector-${nivel}"><span class="agenda-resumen-barra"><span style="width:${pct}%"></span></span><small>${pct}% ocupado</small></span>
                <span class="selector-tec-libre">${p ? `Libre <b class="mono-text">${A.aHora(p.ini)}–${A.aHora(p.fin)}</b>` : '<em>Sin espacio</em>'}</span>
                <i class="fa-solid fa-chevron-right"></i>
            </button>`;
        }).join('');
        const vacio = filtrando || fBuscar || fRol
            ? '<div class="agenda-empty-preview">Nadie cumple esos filtros este día. Prueba otro turno, menos tiempo u otro día.</div>'
            : '<div class="agenda-empty-preview">No hay ingenieros registrados.</div>';
        contenedor.innerHTML = `<div class="selector-tec-lista">
            <p class="selector-tec-ayuda"><b>${disponibles}</b> de ${todasFilas.length} con espacio${fTurno ? (fTurno === 'manana' ? ' en la mañana' : ' en la tarde') : ''}${fDur ? ' para ' + A.duracionTexto(fDur) : ''}. Al elegir uno se propone su primer horario libre.</p>
            ${filasHTML ? filasHTML : vacio}
            ${paginas > 1 ? `<div class="preview-pagination"><button type="button" class="pagination-step" data-selector-pag="-1" ${paginaSelectorAgendaRecep === 0 ? 'disabled' : ''}>Anterior</button><span>Página ${paginaSelectorAgendaRecep + 1} de ${paginas}</span><button type="button" class="pagination-step" data-selector-pag="1" ${paginaSelectorAgendaRecep >= paginas - 1 ? 'disabled' : ''}>Siguiente</button></div>` : ''}
        </div>`;
        if (textoSeleccion) textoSeleccion.textContent = 'Primero elige un ingeniero.';
        actualizarBotonConfirmarAgendaRecepcion();
        return;
    }

    const prefijoSel = (() => { const t = listaTecnicosRecep.find(x => x.nombre === tecnico); return t && normalizarTexto(t.rol).includes('ingeniero') ? 'Ing.' : 'Téc.'; })();
    const ocupSel = resumenOcupacionTecnicos(fecha).find(f => f.tec.nombre === tecnico);
    // Línea del día: espacios libres reales al minuto (no bloques fijos de 15 min)
    const A = window.RFAgenda;
    const ahoraSel = new Date(), hoySel = formatearFechaLocalISORecep(ahoraSel);
    const desdeSel = fecha < hoySel ? A.FIN : (fecha === hoySel ? Math.ceil((ahoraSel.getHours() * 60 + ahoraSel.getMinutes()) / 5) * 5 : A.INI);
    const citasSel = bloquesOcupadosRecep(tecnico, fecha).map(b => ({ ini: b.ini, fin: b.fin, folio: b.orden.folio, equipo: b.orden.equipo || b.orden.modelo || b.orden.tipo_dispositivo || '' }));
    contenedor.innerHTML = `<div class="selector-tec-elegido"><button type="button" class="selector-volver" data-volver-resumen><i class="fa-solid fa-arrow-left"></i> Ver todos</button><span><b>${prefijoSel} ${escaparHTML(tecnico)}</b> · ${ocupSel ? Math.round(ocupSel.ocupacion * 100) : 0}% ocupado</span></div>`
        + A.lineaDia(citasSel, huecosLibresRecep(tecnico, fecha), { desde: desdeSel, horaSel: horaInicioAgendaRecepSeleccionada });

    validarHorarioAgendaRecep();
}

// Sugiere un fin libre para el inicio dado: 45 min, o lo más largo posible antes del siguiente choque
function finSugeridoAgendaRecep(tecnico, fecha, inicio) {
    const minIni = horaAMinutosRecep(inicio);
    const preferido = Math.min(minIni + 45, AGENDA_FIN_MIN);
    const aHora = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    if (preferido > minIni && !hayChoqueAgenda(tecnico, fecha, inicio, aHora(preferido))) return aHora(preferido);
    let mejor = '';
    for (let m = minIni + 5; m <= AGENDA_FIN_MIN; m += 5) {
        if (hayChoqueAgenda(tecnico, fecha, inicio, aHora(m))) break;
        mejor = aHora(m);
    }
    return mejor;
}

// Valida inicio y fin escritos (o elegidos en la cuadrícula) y explica el problema si lo hay
function validarHorarioAgendaRecep() {
    const tecnico = document.getElementById('agendaRecepcionTecnico')?.value || '';
    const fecha = document.getElementById('agendaRecepcionFecha')?.value || '';
    const inicio = document.getElementById('agendaRecepcionHoraInicio')?.value || '';
    const fin = document.getElementById('agendaRecepcionHoraFin')?.value || '';
    const texto = document.getElementById('agendaRecepcionSeleccionTexto');
    const decir = (msg, error) => { if (texto) { texto.textContent = msg; texto.classList.toggle('agenda-picker-error', Boolean(error)); } };
    let valido = false;
    if (!tecnico || !fecha) decir('Elige un ingeniero y el día.');
    else if (!inicio) decir('Elige la hora de inicio.');
    else if (!fin) decir('Elige la hora de fin.', true);
    else {
        const mi = horaAMinutosRecep(inicio), mf = horaAMinutosRecep(fin);
        const ahora = new Date();
        const esHoy = fecha === formatearFechaLocalISORecep(ahora);
        if (mi < AGENDA_INICIO_MIN || mf > AGENDA_FIN_MIN) decir('El horario del taller es de 9:00 a 19:00.', true);
        else if (mf <= mi) decir('La hora de fin debe ser después del inicio.', true);
        else if (esHoy && mi < ahora.getHours() * 60 + ahora.getMinutes()) decir('Esa hora de hoy ya pasó.', true);
        else {
            const choque = hayChoqueAgenda(tecnico, fecha, inicio, fin);
            if (choque) decir(`Se cruza con el folio #${choque.folio} (${String(choque.hora_cita || '').slice(0, 5)}–${String(choque.hora_fin || '').slice(0, 5)}). Ajusta el inicio o el fin.`, true);
            else { decir(`Cita de ${inicio} a ${fin} · ${mf - mi} min`); valido = true; }
        }
    }
    const boton = document.getElementById('btnConfirmarAgendaRecepcion');
    if (boton) boton.disabled = !valido;
    if (typeof pintarAyudasSelectorAgendaRecep === 'function') pintarAyudasSelectorAgendaRecep();
    return valido;
}

// Se mantiene el nombre usado en el resto del archivo: ajusta el fin cuando cambia el inicio
function actualizarFinSelectorAgendaRecepcion() {
    const tecnico = document.getElementById('agendaRecepcionTecnico')?.value || '';
    const fecha = document.getElementById('agendaRecepcionFecha')?.value || '';
    const inputIni = document.getElementById('agendaRecepcionHoraInicio');
    const inputFin = document.getElementById('agendaRecepcionHoraFin');
    const inicio = horaInicioAgendaRecepSeleccionada;
    if (inputIni) inputIni.value = inicio || '';
    if (inputFin) {
        const finActual = inputFin.value;
        const finValido = finActual && inicio && horaAMinutosRecep(finActual) > horaAMinutosRecep(inicio)
            && !hayChoqueAgenda(tecnico, fecha, inicio, finActual);
        if (!inicio) inputFin.value = '';
        else if (!finValido) inputFin.value = finSugeridoAgendaRecep(tecnico, fecha, inicio);
        if (inicio) inputFin.min = sumarMinutosRecep(inicio, 5);
    }
    validarHorarioAgendaRecep();
}

function actualizarBotonConfirmarAgendaRecepcion() {
    validarHorarioAgendaRecep();
}

function asegurarOpcionHoraRecep(select, valor) {
    if (!select || !valor) return;
    if (![...select.options].some(o => o.value === valor)) {
        const opciones = [...select.options];
        const nueva = new Option(valor, valor);
        const despues = opciones.find(o => o.value && o.value > valor);
        select.add(nueva, despues || null);
    }
    select.value = valor;
}

function confirmarHorarioAgendaRecepcion() {
    const tecnico = document.getElementById('agendaRecepcionTecnico')?.value || '';
    const fecha = document.getElementById('agendaRecepcionFecha')?.value || '';
    const inicio = document.getElementById('agendaRecepcionHoraInicio')?.value || '';
    const fin = document.getElementById('agendaRecepcionHoraFin')?.value || '';
    if (!validarHorarioAgendaRecep()) {
        const choque = hayChoqueAgenda(tecnico, fecha, inicio, fin);
        if (choque) mostrarToastRecepcion('Ese horario ya está ocupado', `Folio #${choque.folio} · ${choque.hora_cita || ''}–${choque.hora_fin || ''}`);
        return;
    }
    document.getElementById('tecnico-asignado').value = tecnico;
    document.getElementById('fecha-cita').value = fecha;
    asegurarOpcionHoraRecep(document.getElementById('hora-cita'), inicio);
    asegurarOpcionHoraRecep(document.getElementById('hora-fin-cita'), fin);
    const resumen = document.getElementById('agendaSeleccionResumen');
    if (resumen) resumen.textContent = `${tecnico} · ${fecha} · ${inicio}–${fin}`;
    actualizarDisponibilidadTecnicos();
    cerrarSelectorAgendaRecepcion();
}
// =========================================================
// PESTAÑAS / INICIALIZACIÓN
// =========================================================
document.addEventListener('DOMContentLoaded', async () => {
    if (typeof window.cargarCatalogoEstadosOrden === 'function') {
        await window.cargarCatalogoEstadosOrden();
        poblarFiltroEstadosVentas();
    }
    const storedName = localStorage.getItem('userName');
    const badgeUser = document.getElementById('userNameRecepcion');
    if (badgeUser && storedName) {
        badgeUser.textContent = storedName;
        const saludo = document.getElementById('recepNombreBienvenida'); if (saludo) saludo.textContent = storedName;
    }

    document.getElementById('btnLogoutRecepcion')?.addEventListener('click', () => {
        localStorage.removeItem('userName');
        localStorage.removeItem('userRole');
    });

    const hoy = formatearFechaLocalISORecep(new Date());
    const inputFechaCita = document.getElementById('fecha-cita');
    const inputFiltroCal = document.getElementById('calendarioFechaFiltro');

    if (inputFechaCita && !inputFechaCita.value) inputFechaCita.value = hoy;
    if (inputFiltroCal && !inputFiltroCal.value) inputFiltroCal.value = hoy;

    poblarHorasFormulario();
    restaurarValoresFormulario();

    conectarEventos();
    inicializarModalAbono();
    inicializarModalAbandono();
    inicializarModalHistorial();
    inicializarModalStockBajo();

    await cargarTecnicos();
    await asegurarOrdenes(true);

    renderizarTodo();

    await cargarStockRecepcion();
    actualizarDisponibilidadTecnicos();
});

function conectarEventos() {
    document.addEventListener('click', evento => {
        const botonExpandir = evento.target.closest('.btn-expand-row');
        if (!botonExpandir) return;
        const detalle = botonExpandir.closest('tr')?.nextElementSibling;
        if (!detalle || !detalle.classList.contains('order-detail-row')) return;
        const abierto = !detalle.hidden;
        detalle.hidden = abierto;
        botonExpandir.setAttribute('aria-expanded', String(!abierto));
        const icono = botonExpandir.querySelector('i');
        if (icono) icono.className = `fa-solid ${abierto ? 'fa-chevron-down' : 'fa-chevron-up'}`;
        const texto = botonExpandir.querySelector('.expand-label');
        if (texto) texto.textContent = abierto
            ? (botonExpandir.dataset.openLabel || 'Detalles')
            : (botonExpandir.dataset.closeLabel || 'Ocultar');
    });

    // Agenda
    document.getElementById('btnDiaAnterior')?.addEventListener('click', () => cambiarDiaCalendario(-1));
    document.getElementById('btnDiaSiguiente')?.addEventListener('click', () => cambiarDiaCalendario(1));
    document.getElementById('calendarioFechaFiltro')?.addEventListener('change', (e) => {
        renderizarAgendaTecnicos(e.target.value);
    });
    ['agFiltroBuscar', 'agFiltroRol', 'agFiltroEstado', 'agFiltroOrden'].forEach(id => {
        document.getElementById(id)?.addEventListener(id === 'agFiltroBuscar' ? 'input' : 'change', () => {
            if (agendaPaginas.resumen !== undefined) agendaPaginas.resumen = 0;
            renderizarAgendaTecnicos(document.getElementById('calendarioFechaFiltro')?.value);
        });
    });
    // Técnico: lista con el nombre arriba y su rol abajo (respeta el filtro de rol)
    window.RFCombo?.attach(document.getElementById('agFiltroBuscar'), () => {
        const fRol = document.getElementById('agFiltroRol')?.value || '';
        return listaTecnicosRecep.filter(t => {
            const esIng = normalizarTexto(t.rol).includes('ingeniero');
            return !fRol || (fRol === 'ingeniero' ? esIng : !esIng);
        }).map(t => ({ valor: t.nombre, detalle: normalizarTexto(t.rol).includes('ingeniero') ? 'Ingeniero' : 'Técnico' }))
            .sort((a, b) => a.valor.localeCompare(b.valor, 'es'));
    }, { detalleAbajo: true });
    document.getElementById('agendaTecnicoFiltro')?.addEventListener('change', () => {
        renderizarAgendaTecnicos(document.getElementById('calendarioFechaFiltro')?.value);
    });
    document.getElementById('btnLimpiarAgendaFiltros')?.addEventListener('click', () => {
        const b = document.getElementById('agFiltroBuscar'); if (b) { b.value = ''; b.rfComboSync?.(); }
        [['agFiltroRol', ''], ['agFiltroEstado', ''], ['agFiltroOrden', 'nombre']].forEach(([id, v]) => { const el = document.getElementById(id); if (el) el.value = v; });
        if (agendaPaginas.resumen !== undefined) agendaPaginas.resumen = 0;
        renderizarAgendaTecnicos(document.getElementById('calendarioFechaFiltro')?.value);
    });
    document.getElementById('btnAgendaVolverResumen')?.addEventListener('click', () => {
        const sel = document.getElementById('agendaTecnicoFiltro'); if (sel) sel.value = '';
        renderizarAgendaTecnicos(document.getElementById('calendarioFechaFiltro')?.value);
    });
    document.getElementById('fecha-cita')?.addEventListener('change', (e) => {
        const inputFiltroCal = document.getElementById('calendarioFechaFiltro');
        if (inputFiltroCal) {
            inputFiltroCal.value = e.target.value;
            renderizarAgendaTecnicos(e.target.value);
        }
        actualizarDisponibilidadTecnicos();
    });
    document.getElementById('hora-cita')?.addEventListener('change', actualizarDisponibilidadTecnicos);
    document.getElementById('hora-fin-cita')?.addEventListener('change', actualizarDisponibilidadTecnicos);
    document.getElementById('tecnico-asignado')?.addEventListener('change', actualizarDisponibilidadTecnicos);

    document.getElementById('btnAbrirAgendaRecepcion')?.addEventListener('click', abrirSelectorAgendaRecepcion);
    document.getElementById('btnSolicitudesTaller')?.addEventListener('click', async () => {
        if (!window.rfTaller) return;
        await asegurarOrdenes(true);
        window.rfTaller.abrirSolicitudes(listaOrdenesRecep, async () => {
            renderizarTodo();
            if (typeof cargarStockRecepcion === 'function') await cargarStockRecepcion();
        });
    });
    // Abre su propia ventana de búsqueda de entregas (sin cambiar de pestaña)
    document.getElementById('btnBuscarHistorialRecepcion')?.addEventListener('click', abrirBuscarReingresoRecep);

    document.getElementById('btnCerrarAgendaRecepcion')?.addEventListener('click', cerrarSelectorAgendaRecepcion);
    document.getElementById('btnCancelarAgendaRecepcion')?.addEventListener('click', cerrarSelectorAgendaRecepcion);
    document.getElementById('agendaRecepcionTecnico')?.addEventListener('change', () => {
        horaInicioAgendaRecepSeleccionada = '';
        actualizarFinSelectorAgendaRecepcion();
        renderizarSelectorAgendaRecepcion();
    });
    document.getElementById('agendaRecepcionFecha')?.addEventListener('change', () => {
        horaInicioAgendaRecepSeleccionada = '';
        actualizarFinSelectorAgendaRecepcion();
        renderizarSelectorAgendaRecepcion();
    });
    document.getElementById('agendaRecepcionHorarios')?.addEventListener('click', evento => {
        const select = document.getElementById('agendaRecepcionTecnico');
        const elegir = evento.target.closest('[data-elegir-tecnico]');
        if (elegir && !elegir.disabled) {
            if (select) select.value = elegir.dataset.elegirTecnico;
            // Propone el primer horario libre que cumple los filtros (turno / duración)
            horaInicioAgendaRecepSeleccionada = elegir.dataset.sugerirIni || '';
            const inputFinSug = document.getElementById('agendaRecepcionHoraFin');
            if (inputFinSug) inputFinSug.value = '';
            const durPedida = Number(document.getElementById('selFiltroDur')?.value || 0);
            if (horaInicioAgendaRecepSeleccionada && durPedida && inputFinSug) inputFinSug.value = sumarMinutosRecep(horaInicioAgendaRecepSeleccionada, durPedida);
            actualizarFinSelectorAgendaRecepcion();
            renderizarSelectorAgendaRecepcion();
            return;
        }
        if (evento.target.closest('[data-volver-resumen]')) {
            if (select) select.value = '';
            horaInicioAgendaRecepSeleccionada = '';
            actualizarFinSelectorAgendaRecepcion();
            renderizarSelectorAgendaRecepcion();
            return;
        }
        const pag = evento.target.closest('[data-selector-pag]');
        if (pag && !pag.disabled) {
            paginaSelectorAgendaRecep += Number(pag.dataset.selectorPag);
            renderizarSelectorAgendaRecepcion();
            return;
        }
        const boton = evento.target.closest('[data-agenda-hora]');
        if (!boton || boton.disabled) return;
        horaInicioAgendaRecepSeleccionada = boton.dataset.agendaHora || '';
        const inputFinBloque = document.getElementById('agendaRecepcionHoraFin');
        if (inputFinBloque) inputFinBloque.value = '';
        actualizarFinSelectorAgendaRecepcion();
        renderizarSelectorAgendaRecepcion();
    });
    ['selFiltroBuscar', 'selFiltroRol', 'selFiltroTurno', 'selFiltroDur', 'selFiltroOrden'].forEach(id => {
        document.getElementById(id)?.addEventListener(id === 'selFiltroBuscar' ? 'input' : 'change', () => {
            paginaSelectorAgendaRecep = 0;
            renderizarSelectorAgendaRecepcion();
        });
    });
    document.getElementById('agendaRecepcionHoraFin')?.addEventListener('change', validarHorarioAgendaRecep);
    document.getElementById('agendaRecepcionHoraFin')?.addEventListener('input', validarHorarioAgendaRecep);
    document.getElementById('agendaRecepcionHoraInicio')?.addEventListener('change', e => {
        horaInicioAgendaRecepSeleccionada = e.target.value || '';
        actualizarFinSelectorAgendaRecepcion();
        renderizarSelectorAgendaRecepcion();
    });
    document.getElementById('btnConfirmarAgendaRecepcion')?.addEventListener('click', confirmarHorarioAgendaRecepcion);
    document.getElementById('modalAgendaRecepcion')?.addEventListener('click', evento => {
        if (evento.target.id === 'modalAgendaRecepcion') cerrarSelectorAgendaRecepcion();
    });

    // Formulario: hora fin automática si el usuario no la ajusta
    document.getElementById('hora-cita')?.addEventListener('change', (e) => {
        const selectFin = document.getElementById('hora-fin-cita');
        if (!selectFin) return;
        const inicio = e.target.value;
        const fin = selectFin.value;
        if (!inicio) return;
        if (!fin || (horaAMinutosRecep(fin) || 0) <= (horaAMinutosRecep(inicio) || 0)) {
            selectFin.value = sumarMinutosRecep(inicio, 45);
            if (!selectFin.value) selectFin.value = '19:00';
        }
        actualizarDisponibilidadTecnicos();
    });

    // Búsquedas / filtros
    document.getElementById('buscadorPendientes')?.addEventListener('input', renderizarPendientes);
    document.getElementById('entregasFolio')?.addEventListener('input', renderizarPendientes);
    // Fecha de ingreso: mismo panel que el resto del sistema (atajos, rango y "Limpiar fecha")
    const popEntregas = document.getElementById('popFechaEntregas');
    window.RFFechaPop?.init(popEntregas, () => { renderizarPendientes(); setTimeout(actualizarLeyendasRecepcion, 0); });
    document.getElementById('btnLimpiarEntregas')?.addEventListener('click', () => {
        ['entregasFolio', 'buscadorPendientes'].forEach(id => { const el = document.getElementById(id); if (el) { el.value = ''; el.rfComboSync?.(); } });
        const estado = document.getElementById('filtroResguardoEntregas'); if (estado) estado.value = 'todos';
        if (popEntregas) window.RFFechaPop?.limpiar(popEntregas);
        renderizarPendientes();
        setTimeout(actualizarLeyendasRecepcion, 0);
    });
    // Cliente o equipo: lista con el cliente y su equipo (del estado elegido)
    window.RFCombo?.attach(document.getElementById('buscadorPendientes'), () => baseEntregasRecep().map(o => {
        const cliente = String(o.cliente_nombre || '').trim() || 'Cliente';
        // Cliente arriba y su equipo (el modelo, p. ej. "iPhone 13") abajo en gris; al elegir filtra por los dos
        const equipo = String(o.equipo || '').trim();
        return { valor: equipo ? `${cliente} · ${equipo}` : cliente, texto: cliente, detalle: equipo };
    }), { detalleAbajo: true });
    document.getElementById('filtroResguardoEntregas')?.addEventListener('change', renderizarPendientes);
    document.getElementById('buscadorSaldosOrden')?.addEventListener('input', renderizarControlSaldos);
    document.getElementById('saldosFolio')?.addEventListener('input', renderizarControlSaldos);
    document.getElementById('filtroEstadoSaldo')?.addEventListener('change', renderizarControlSaldos);
    // Fecha: mismo panel que el resto del sistema (atajos, rango y "Limpiar fecha")
    const popSaldos = document.getElementById('popFechaSaldos');
    window.RFFechaPop?.init(popSaldos, () => { renderizarControlSaldos(); setTimeout(actualizarLeyendasRecepcion, 0); });
    // Cliente o equipo: lista con el cliente arriba y su equipo abajo (de lo que cumple fecha y estado)
    window.RFCombo?.attach(document.getElementById('buscadorSaldosOrden'), () => ordenesSaldosBase().map(o => {
        const cliente = String(o.cliente_nombre || '').trim() || 'Cliente';
        const equipo = String(o.equipo || '').trim();
        return { valor: equipo ? `${cliente} · ${equipo}` : cliente, texto: cliente, detalle: equipo };
    }), { detalleAbajo: true });
    document.getElementById('btnLimpiarSaldos')?.addEventListener('click', () => {
        ['saldosFolio', 'buscadorSaldosOrden'].forEach(id => { const el = document.getElementById(id); if (el) { el.value = ''; el.rfComboSync?.(); } });
        const estado = document.getElementById('filtroEstadoSaldo'); if (estado) estado.value = 'pendiente';
        if (popSaldos) window.RFFechaPop?.limpiar(popSaldos);
        renderizarControlSaldos();
        setTimeout(actualizarLeyendasRecepcion, 0);
    });
    document.getElementById('btnExportarEntregas')?.addEventListener('click', exportarEntregasRecepcion);
    document.getElementById('btnImprimirEntregas')?.addEventListener('click', imprimirEntregasRecepcion);
    document.getElementById('btnExportarSaldos')?.addEventListener('click', exportarSaldosRecepcion);
    document.getElementById('btnImprimirSaldos')?.addEventListener('click', imprimirSaldosRecepcion);
    document.getElementById('buscadorClientes')?.addEventListener('input', () => renderizarClientes());
    document.getElementById('filtroClientesRecep')?.addEventListener('change', () => renderizarClientes());
    // Nombre o teléfono: lista con el nombre arriba y el teléfono abajo
    window.RFCombo?.attach(document.getElementById('buscadorClientes'),
        () => clientesBaseRecep().map(c => ({ valor: c.nombre, detalle: c.telefono || 'Sin teléfono' })), { detalleAbajo: true });
    const popClientes = document.getElementById('popFechaClientesRecep');
    window.RFFechaPop?.init(popClientes, () => { renderizarClientes(); setTimeout(actualizarLeyendasRecepcion, 0); });
    document.getElementById('btnExportarClientesRecep')?.addEventListener('click', () => generarReporteRecepcion('excel', specClientesRecepcion(), 'cliente(s)'));
    document.getElementById('btnImprimirClientesRecep')?.addEventListener('click', () => generarReporteRecepcion('pdf', specClientesRecepcion()));
    document.getElementById('btnLimpiarClientesRecep')?.addEventListener('click', () => {
        const b = document.getElementById('buscadorClientes'); if (b) { b.value = ''; b.rfComboSync?.(); }
        const t = document.getElementById('filtroClientesRecep'); if (t) t.value = '';
        if (popClientes) window.RFFechaPop?.limpiar(popClientes);
        renderizarClientes();
        setTimeout(actualizarLeyendasRecepcion, 0);
    });
    document.getElementById('buscadorStockRecepcion')?.addEventListener('input', () => renderizarStockRecepcion());
    // Lista: nombre de la refacción arriba y su SKU chico abajo
    window.RFCombo?.attach(document.getElementById('buscadorStockRecepcion'),
        () => stockBaseRecepcion().map(item => ({ valor: nombrePiezaRecep(item), detalle: item.sku ? `SKU ${item.sku}` : 'Sin SKU' })), { detalleAbajo: true });
    document.getElementById('btnLimpiarStockRecep')?.addEventListener('click', () => {
        const b = document.getElementById('buscadorStockRecepcion'); if (b) { b.value = ''; b.rfComboSync?.(); }
        [['filtroDisponibilidadStock', 'todos'], ['filtroCategoriaStock', ''], ['ordenarStock', 'nombre']].forEach(([id, v]) => { const el = document.getElementById(id); if (el) el.value = v; });
        renderizarStockRecepcion();
        setTimeout(actualizarLeyendasRecepcion, 0);
    });
    document.getElementById('filtroDisponibilidadStock')?.addEventListener('change', renderizarStockRecepcion);
    document.getElementById('filtroCategoriaStock')?.addEventListener('change', renderizarStockRecepcion);
    document.getElementById('ordenarStock')?.addEventListener('change', renderizarStockRecepcion);
    document.getElementById('btnImprimirStockBajo')?.addEventListener('click', abrirModalStockBajo);
    document.getElementById('btnExportarStockFiltrado')?.addEventListener('click', exportarStockFiltradoRecepcion);
    document.getElementById('btnImprimirStockFiltrado')?.addEventListener('click', imprimirStockFiltradoRecepcion);

    // Ventas
    document.getElementById('filtroVentasMetodo')?.addEventListener('change', () => renderizarReporteVentas());
    ['filtroVentasBusqueda', 'filtroVentasTecnico'].forEach(id => document.getElementById(id)?.addEventListener('input', () => renderizarReporteVentas()));
    const popVentas = document.getElementById('popFechaVentas');
    window.RFFechaPop?.init(popVentas, () => { renderizarReporteVentas(); setTimeout(actualizarLeyendasRecepcion, 0); });
    // Técnico: nombre arriba, rol abajo
    window.RFCombo?.attach(document.getElementById('filtroVentasTecnico'), () => {
        const rol = new Map(listaTecnicosRecep.map(t => [t.nombre, normalizarTexto(t.rol).includes('ingeniero') ? 'Ingeniero' : 'Técnico']));
        const nombres = new Set([...listaTecnicosRecep.map(t => t.nombre), ...listaOrdenesRecep.map(o => o.tecnico)].filter(Boolean));
        return [...nombres].map(n => ({ valor: n, detalle: rol.get(n) || 'Sin rol registrado' }));
    }, { detalleAbajo: true });
    // Folio, cliente o equipo: cliente arriba, equipo abajo y folio chico a la derecha (de lo que cumple los demás filtros)
    window.RFCombo?.attach(document.getElementById('filtroVentasBusqueda'), () => ordenesVentasBase().map(o => {
        const cliente = String(o.cliente_nombre || '').trim() || 'Cliente';
        const equipo = String(o.equipo || '').trim();
        return { valor: [cliente, equipo, `#${o.folio}`].filter(Boolean).join(' · '), texto: cliente, detalle: equipo || 'Sin equipo', extra: `#${o.folio}` };
    }), { detalleAbajo: true });
    document.getElementById('btnLimpiarVentas')?.addEventListener('click', () => {
        ['filtroVentasBusqueda', 'filtroVentasTecnico'].forEach(id => { const el = document.getElementById(id); if (el) { el.value = ''; el.rfComboSync?.(); } });
        const m = document.getElementById('filtroVentasMetodo'); if (m) m.value = '';
        if (popVentas) window.RFFechaPop?.limpiar(popVentas);
        renderizarReporteVentas();
        setTimeout(actualizarLeyendasRecepcion, 0);
    });
    document.getElementById('btnReporteVentasExcel')?.addEventListener('click', exportarVentasExcel);
    document.getElementById('btnImprimirVentas')?.addEventListener('click', imprimirReporteVentas);


    // Reingreso
    document.getElementById('btnCancelarReingreso')?.addEventListener('click', cancelarReingreso);

    // Formulario de recepción
    const formRecepcion = document.getElementById('form-nueva-recepcion');
    formRecepcion?.addEventListener('reset', () => {
        reingresoActivo = null;
        ocultarAvisoReingreso();
        // El reset nativo ocurre después; restauramos los valores por defecto.
        setTimeout(restaurarValoresFormulario, 0);
    });

    inicializarFormulario();
}

function poblarHorasFormulario() {
    const selectInicio = document.getElementById('hora-cita');
    const selectFin = document.getElementById('hora-fin-cita');

    if (selectInicio) {
        selectInicio.innerHTML = HORARIOS_INICIO_RECEP.map(h =>
            `<option value="${h}">${h}</option>`
        ).join('');
    }

    if (selectFin) {
        selectFin.innerHTML = HORARIOS_FIN_RECEP.map(h =>
            `<option value="${h}">${h}</option>`
        ).join('');
    }
}

function restaurarValoresFormulario() {
    const inputFecha = document.getElementById('fecha-cita');
    const selectInicio = document.getElementById('hora-cita');
    const selectFin = document.getElementById('hora-fin-cita');
    const prioridad = document.getElementById('prioridad-orden');
    const metodo = document.getElementById('metodo-pago');

    if (inputFecha) inputFecha.value = '';
    if (selectInicio) selectInicio.value = '';
    if (selectFin) selectFin.value = '';
    const tecnico = document.getElementById('tecnico-asignado');
    if (tecnico) tecnico.value = '';
    if (prioridad) prioridad.value = 'normal';
    if (metodo) metodo.value = 'Efectivo';

    const inputFiltroCal = document.getElementById('calendarioFechaFiltro');
    if (inputFiltroCal && !inputFiltroCal.value) inputFiltroCal.value = formatearFechaLocalISORecep(new Date());
    const resumenAgenda = document.getElementById('agendaSeleccionResumen');
    if (resumenAgenda) resumenAgenda.textContent = 'Selecciona ingeniero y horario disponible.';
    actualizarDisponibilidadTecnicos();
}

// Flujo del taller: estados automáticos y solicitudes de piezas (rf-taller.js)
let autoDiagnosticoEnCursoRecep = false;
async function actualizarFlujoTallerRecep() {
    if (!window.rfTaller) return;
    window.rfTaller.estilos();
    const badge = document.getElementById('badgeSolicitudesTaller');
    if (badge) {
        const n = listaOrdenesRecep.filter(o => normalizarTexto(o.estatus) === normalizarTexto(window.rfTaller.E.ESPERA)).length;
        badge.textContent = n;
        badge.hidden = n === 0;
    }
    if (autoDiagnosticoEnCursoRecep) return;
    autoDiagnosticoEnCursoRecep = true;
    try {
        if (await window.rfTaller.autoDiagnostico(listaOrdenesRecep)) renderizarTodo();
    } finally {
        autoDiagnosticoEnCursoRecep = false;
    }
}

// ---------- Por asignar: equipos activos sin ingeniero/técnico válido ----------
// Misma regla que "Pendientes de asignar" del panel de administración:
// sin técnico, con técnico eliminado o con técnico desactivado (y que no estén listos, entregados ni cancelados).
let tecnicosTodosRecep = [];
let tecnicosCargadosRecep = false;
function tecnicoActivoRecep(u) {
    // Igual que el panel de administración (dashboard-extra.js: tecnicoActivo)
    const v = u?.activo;
    if (v !== undefined && v !== null && v !== '') {
        const txt = normalizarTexto(String(v));
        return !(v === false || v === 0 || txt === '0' || txt === 'false' || txt === 'inactivo' || txt === 'no');
    }
    try {
        const inactivos = new Set(JSON.parse(localStorage.getItem('repairflow_admin_tecnicos_inactivos') || '[]'));
        return !inactivos.has(String(u.id != null ? u.id : (u.sku || u.nombre || u.correo || '')));
    } catch (_) { return true; }
}
function motivoPorAsignarRecep(o) {
    const est = normalizarTexto(o.estatus || 'recibido');
    if (est.includes('entregado') || est.includes('cancelado') || est.includes('abandonado') || est.includes('resguardo')) return '';
    if (esOrdenListaParaEntrega(o) || est.includes('listo')) return '';
    const nombre = normalizarTexto(o.tecnico);
    if (!nombre || nombre === 'sin asignar' || nombre === 'por asignar') return 'Sin ingeniero';
    if (!tecnicosCargadosRecep) return '';
    const tec = tecnicosTodosRecep.find(t => normalizarTexto(t.nombre) === nombre)
        || tecnicosTodosRecep.find(t => { const c = normalizarTexto(t.nombre); return c && (nombre.includes(c) || c.includes(nombre)); });
    if (!tec) return 'Ingeniero eliminado';
    if (!tecnicoActivoRecep(tec)) return 'Ingeniero desactivado';
    return '';
}
function ordenesPorAsignarRecep() {
    return listaOrdenesRecep.filter(o => motivoPorAsignarRecep(o))
        .sort((a, b) => String(fechaRegistroISO(a) || '').localeCompare(String(fechaRegistroISO(b) || '')));
}

function actualizarBadgePorAsignarRecep() {
    const badge = document.getElementById('badgePorAsignarRecep');
    if (!badge) return;
    const n = ordenesPorAsignarRecep().length;
    badge.textContent = n;
    badge.hidden = n === 0;
    if (document.getElementById('modalPorAsignarRecep')?.style.display === 'flex') pintarPorAsignarRecep();
}

function asegurarModalPorAsignarRecep() {
    let modal = document.getElementById('modalPorAsignarRecep');
    if (modal) return modal;
    document.body.insertAdjacentHTML('beforeend', `
    <div id="modalPorAsignarRecep" class="modal-backdrop-custom">
        <div class="modal-abono-box" style="max-width:640px;width:94vw;">
            <div class="modal-abono-header">
                <div>
                    <div style="font-size:.7rem;opacity:.85;text-transform:uppercase;letter-spacing:.05em;">Taller</div>
                    <div style="font-size:1.02rem;font-weight:800;">Equipos por asignar</div>
                </div>
                <button type="button" class="modal-abono-close" data-pa-cerrar aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="modal-abono-body">
                <p style="font-size:.74rem;color:#64748b;margin:0 0 10px;">Equipos sin ingeniero o técnico (sin asignar, que un ingeniero dejó, o con ingeniero eliminado o desactivado). Es la misma lista de «Pendientes de asignar» del panel de administración.</p>
                <div class="rf-pa-filtro" style="margin:0 0 10px;display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center;">
                    <input type="text" id="buscadorPorAsignarRecep" class="form-control-custom" placeholder="Folio, cliente o equipo" autocomplete="off" aria-label="Buscar por folio, cliente o equipo">
                    <button type="button" class="btn-custom-secondary rf-btn-limpiar" id="btnLimpiarPorAsignarRecep" title="Limpiar filtros" style="white-space:nowrap;display:inline-flex;align-items:center;gap:6px;"><i class="fa-solid fa-filter-circle-xmark"></i> Limpiar</button>
                </div>
                <div id="listaPorAsignarRecep" style="display:grid;grid-template-columns:minmax(0,1fr);gap:8px;overflow-x:hidden;max-height:min(52vh,420px);overflow:auto;"></div>
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:12px;padding-top:10px;border-top:1px solid #f1f5f9;">
                    <small style="font-size:.72rem;color:#64748b;"><i class="fa-solid fa-circle-info" style="color:#2563eb;"></i> Reporte según: <b id="leyendaPorAsignarRecep" style="color:#1e3a8a;">sin filtros</b></small>
                    <div style="display:flex;gap:8px;">
                        <button type="button" class="btn-custom-secondary" id="btnExcelPorAsignarRecep" style="display:inline-flex;align-items:center;gap:6px;"><i class="fa-solid fa-file-excel"></i> Excel</button>
                        <button type="button" class="btn-custom-primary" id="btnPdfPorAsignarRecep" style="display:inline-flex;align-items:center;gap:6px;"><i class="fa-solid fa-file-pdf"></i> PDF</button>
                    </div>
                </div>
            </div>
        </div>
    </div>`);
    modal = document.getElementById('modalPorAsignarRecep');
    modal.addEventListener('click', (e) => {
        if (e.target === modal || e.target.closest('[data-pa-cerrar]')) { modal.style.display = 'none'; return; }
        const b = e.target.closest('[data-pa-asignar]');
        if (b) asignarPorAsignarRecep(b.dataset.paAsignar);
    });
    // Folio, cliente o equipo: escribir o elegir de la lista (cliente, equipo abajo y folio chico a la derecha)
    const buscador = document.getElementById('buscadorPorAsignarRecep');
    buscador.addEventListener('input', pintarPorAsignarRecep);
    document.getElementById('btnLimpiarPorAsignarRecep').addEventListener('click', () => {
        buscador.value = '';
        buscador.rfComboSync?.();
        pintarPorAsignarRecep();
    });
    // Reporte con lo que se ve en la lista (PDF pasa por la vista previa)
    document.getElementById('btnExcelPorAsignarRecep').addEventListener('click', () => generarReporteRecepcion('excel', specPorAsignarRecep(), 'equipo(s)'));
    document.getElementById('btnPdfPorAsignarRecep').addEventListener('click', () => generarReporteRecepcion('pdf', specPorAsignarRecep()));
    window.RFCombo?.attach(buscador, () => ordenesPorAsignarRecep().map(o => {
        const cliente = String(o.cliente_nombre || '').trim() || 'Cliente';
        const equipo = String(o.equipo || '').trim();
        return { valor: [cliente, equipo, `#${o.folio}`].filter(Boolean).join(' · '), texto: cliente, detalle: equipo || 'Sin equipo', extra: `#${o.folio}` };
    }), { detalleAbajo: true });
    return modal;
}

// Lo escrito o elegido: cada parte ("Cliente · Equipo · #folio") debe coincidir con folio, cliente o equipo
function porAsignarFiltradasRecep() {
    const partes = normalizarTexto(document.getElementById('buscadorPorAsignarRecep')?.value || '')
        .split('·').map(p => p.trim().replace(/^#/, '')).filter(Boolean);
    const lista = ordenesPorAsignarRecep();
    if (!partes.length) return lista;
    return lista.filter(o => {
        const texto = normalizarTexto([o.folio, o.cliente_nombre, o.equipo, o.tipo_dispositivo].join(' '));
        return partes.every(p => texto.includes(p));
    });
}

// "Asignar": la misma ventana "Asignar cita" de recepción y del panel de administración
async function asignarPorAsignarRecep(idOrden) {
    const modalLista = document.getElementById('modalPorAsignarRecep');
    await asegurarOrdenes(true);
    const orden = listaOrdenesRecep.find(o => String(o.id) === String(idOrden));
    if (!orden) return;
    if (!window.rfAsignarCita) { abrirReprogramarRecep(idOrden); return; }
    const A = window.RFAgenda;
    const ini = orden.hora_cita ? A.aMin(orden.hora_cita) : null;
    const fin = orden.hora_fin ? A.aMin(orden.hora_fin) : null;
    const motivo = motivoPorAsignarRecep(orden);
    if (modalLista) modalLista.style.display = 'none';
    const r = await window.rfAsignarCita.abrir({
        ordenes: listaOrdenesRecep,
        tecnicos: listaTecnicosRecep,
        fecha: orden.fecha_cita ? String(orden.fecha_cita).slice(0, 10) : '',
        excluirFolio: orden.folio,
        duracion: ini != null && fin != null ? fin - ini : 0,
        titulo: `Asignar · #${orden.folio}`,
        subtitulo: `${orden.equipo || 'Equipo'}${orden.cliente_nombre ? ' · ' + orden.cliente_nombre : ''} · ${motivo}${orden.tecnico && !/^sin/i.test(motivo) ? ' (' + orden.tecnico + ')' : ''}`,
        textoBoton: 'Asignar'
    });
    if (r) {
        const cambios = { tecnico: r.tecnico, fecha_cita: r.fecha, hora_cita: r.inicio, hora_fin: r.fin };
        const { error } = await supabaseClient.from('ordenes').update(cambios).eq('id', orden.id);
        if (error) {
            mostrarToastRecepcion('No se pudo asignar', error.message || 'Intenta de nuevo.');
        } else {
            await supabaseClient.from('historial_orden').insert([{
                folio: String(orden.folio),
                usuario: localStorage.getItem('userName') || 'Recepción',
                accion: 'Técnico asignado',
                detalle: `${orden.tecnico && !/^sin/i.test(motivo) ? 'Antes: ' + orden.tecnico + ' (' + motivo.toLowerCase() + ') · ' : ''}${r.tecnico} · cita ${r.fecha} ${r.inicio}–${r.fin}`
            }]);
            await asegurarOrdenes(true);
            renderizarAgendaTecnicos(document.getElementById('calendarioFechaFiltro')?.value);
            mostrarToastRecepcion('Equipo asignado', `#${orden.folio} quedó con ${r.tecnico} el ${r.fecha} de ${r.inicio} a ${r.fin}. Ya aparece en su portal.`);
        }
    }
    // Regresa a la lista (si quedan pendientes)
    actualizarBadgePorAsignarRecep();
    if (modalLista && ordenesPorAsignarRecep().length) { pintarPorAsignarRecep(); modalLista.style.display = 'flex'; }
}

function specPorAsignarRecep() {
    const lista = porAsignarFiltradasRecep();
    const busqueda = (document.getElementById('buscadorPorAsignarRecep')?.value || '').trim();
    const cuenta = m => lista.filter(o => motivoPorAsignarRecep(o) === m).length;
    const filas = lista.map(o => {
        const motivo = motivoPorAsignarRecep(o);
        return [fechaRegistroISO(o), `#${o.folio || ''}`, o.cliente_nombre || 'Cliente', o.cliente_telefono || '',
            [o.tipo_dispositivo, o.equipo].filter(Boolean).join(' · '), o.falla || '', o.estatus || 'Recibido', motivo,
            /^sin/i.test(motivo) ? '' : (o.tecnico || ''), obtenerMontosOrden(o).total];
    });
    return {
        titulo: 'Reporte de equipos por asignar',
        descripcion: 'Equipos activos sin ingeniero o técnico (sin asignar, que un ingeniero dejó, o con ingeniero eliminado o desactivado) según la búsqueda de la ventana Por asignar.',
        archivo: 'RepairFlow_Por_Asignar',
        filtros: [['Folio, cliente o equipo', busqueda || 'Todos']],
        resumen: [
            { etiqueta: 'Equipos', valor: filas.length, tipo: 'numero' },
            { etiqueta: 'Sin ingeniero', valor: cuenta('Sin ingeniero'), tipo: 'numero' },
            { etiqueta: 'Ingeniero eliminado', valor: cuenta('Ingeniero eliminado'), tipo: 'numero' },
            { etiqueta: 'Ingeniero desactivado', valor: cuenta('Ingeniero desactivado'), tipo: 'numero' }
        ],
        columnas: [
            { titulo: 'Ingreso', tipo: 'fecha', ancho: 12 },
            { titulo: 'Folio', tipo: 'texto', ancho: 11 },
            { titulo: 'Cliente', tipo: 'texto', ancho: 24 },
            { titulo: 'Teléfono', tipo: 'texto', ancho: 14, pdf: false },
            { titulo: 'Equipo', tipo: 'texto', ancho: 24 },
            { titulo: 'Falla', tipo: 'texto', ancho: 32, pdf: false },
            { titulo: 'Estatus', tipo: 'texto', ancho: 15 },
            { titulo: 'Motivo', tipo: 'texto', ancho: 20 },
            { titulo: 'Ingeniero anterior', tipo: 'texto', ancho: 20 },
            { titulo: 'Total', tipo: 'moneda', ancho: 13, total: true }
        ],
        filas,
        agruparPor: 7
    };
}

function pintarPorAsignarRecep() {
    const cont = document.getElementById('listaPorAsignarRecep');
    if (!cont) return;
    const lista = porAsignarFiltradasRecep();
    const leyenda = document.getElementById('leyendaPorAsignarRecep');
    const busqueda = (document.getElementById('buscadorPorAsignarRecep')?.value || '').trim();
    if (leyenda) leyenda.textContent = `${busqueda ? `"${busqueda}"` : 'Todos'} · ${lista.length} equipo${lista.length === 1 ? '' : 's'}`;
    ['btnExcelPorAsignarRecep', 'btnPdfPorAsignarRecep'].forEach(id => { const b = document.getElementById(id); if (b) b.disabled = !lista.length; });
    cont.innerHTML = lista.length ? lista.map(o => `
        <div style="display:flex;align-items:center;gap:12px;padding:10px 12px;border:1px solid #e2e8f0;border-radius:10px;background:#f8fafc;">
            <div style="flex:1;min-width:0;">
                <div style="font-weight:700;color:#0f172a;font-size:.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">#${escaparHTML(o.folio)} · ${escaparHTML(o.equipo || 'Equipo')}</div>
                <div style="font-size:.72rem;color:#64748b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"><b style="color:#b45309;">${escaparHTML(motivoPorAsignarRecep(o))}${o.tecnico && !/^sin|^por/i.test(motivoPorAsignarRecep(o)) ? ` (${escaparHTML(o.tecnico)})` : ''}</b> · ${escaparHTML(o.cliente_nombre || 'Cliente')} · ${escaparHTML(o.estatus || 'Recibido')} · Ingresó ${escaparHTML(fechaRegistroISO(o) || '—')}${o.falla ? ' · ' + escaparHTML(o.falla) : ''}</div>
            </div>
            <button type="button" class="btn-custom-primary" data-pa-asignar="${escaparHTML(o.id)}" style="padding:6px 12px;white-space:nowrap;"><i class="fa-solid fa-user-plus"></i> Asignar</button>
        </div>`).join('')
        : `<div style="text-align:center;color:#94a3b8;padding:22px;font-size:.82rem;">${ordenesPorAsignarRecep().length ? 'Ningún equipo coincide con la búsqueda.' : 'No hay equipos por asignar.'}</div>`;
}

async function abrirPorAsignarRecep() {
    const modal = asegurarModalPorAsignarRecep();
    pintarPorAsignarRecep();
    modal.style.display = 'flex';
    await asegurarOrdenes(true);
    actualizarBadgePorAsignarRecep();
}

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('btnPorAsignarRecep')?.addEventListener('click', abrirPorAsignarRecep);
});

function renderizarTodo() {
    actualizarFlujoTallerRecep();
    actualizarBadgePorAsignarRecep();
    const fecha = document.getElementById('calendarioFechaFiltro')?.value || formatearFechaLocalISORecep(new Date());
    renderizarAgendaTecnicos(fecha);
    renderizarControlSaldos();
    renderizarPendientes();
    renderizarClientes();
    renderizarReporteVentas();
}

// =========================================================
// AGENDA DE TÉCNICOS
// =========================================================
function cambiarDiaCalendario(deltaDias) {
    const inputFiltroCal = document.getElementById('calendarioFechaFiltro');
    if (!inputFiltroCal || !inputFiltroCal.value) return;

    const [anio, mes, dia] = inputFiltroCal.value.split('-').map(Number);
    const fechaActual = new Date(anio, mes - 1, dia + deltaDias, 12, 0, 0);
    inputFiltroCal.value = formatearFechaLocalISORecep(fechaActual);
    renderizarAgendaTecnicos(inputFiltroCal.value);
}

function ordenEstaActivaEnFecha(orden, tecnico, fechaISO) {
    if (!orden.tecnico || !tecnico) return false;
    if (!normalizarTexto(orden.tecnico).includes(normalizarTexto(tecnico))) return false;
    if (fechaOrdenISO(orden) !== fechaISO) return false;
    if (esOrdenEntregadaRecep(orden) || esOrdenResguardo(orden) || window.repairflowEstadoCancelado?.(orden.estatus)) return false;
    return true;
}

const AGENDA_INICIO_MIN = 9 * 60;
const AGENDA_FIN_MIN = 19 * 60;
const AGENDA_COLORES = ['#2563eb', '#7c3aed', '#db2777', '#ea580c', '#0891b2', '#4f46e5', '#ca8a04', '#475569'];
let agendaMesVisible = null;
let agendaControlesListos = false;

function colorTecnicoAgenda(nombre) {
    const idx = listaTecnicosRecep.findIndex(tec => tec.nombre === nombre);
    return AGENDA_COLORES[(idx >= 0 ? idx : 0) % AGENDA_COLORES.length];
}

function citasDelDiaAgenda(fecha, filtroTecnico) {
    const lista = [];
    listaTecnicosRecep.forEach(tec => {
        if (filtroTecnico && tec.nombre !== filtroTecnico) return;
        listaOrdenesRecep.forEach(orden => {
            if (ordenEstaActivaEnFecha(orden, tec.nombre, fecha)) lista.push({ orden, tecnico: tec });
        });
    });
    return lista;
}

function prepararControlesAgenda() {
    if (agendaControlesListos) return;
    agendaControlesListos = true;
    document.getElementById('btnDiaHoy')?.addEventListener('click', () => {
        const input = document.getElementById('calendarioFechaFiltro');
        if (input) input.value = formatearFechaLocalISORecep(new Date());
        agendaMesVisible = null;
        renderizarAgendaTecnicos(input?.value);
    });
    document.querySelectorAll('[data-mes-agenda]').forEach(boton => {
        boton.addEventListener('click', () => {
            const base = agendaMesVisible || new Date();
            agendaMesVisible = new Date(base.getFullYear(), base.getMonth() + Number(boton.dataset.mesAgenda), 1, 12);
            renderizarMiniCalendarioAgenda(document.getElementById('calendarioFechaFiltro')?.value || formatearFechaLocalISORecep(new Date()));
        });
    });
    document.getElementById('agendaMiniCalendario')?.addEventListener('click', (e) => {
        const dia = e.target.closest('[data-dia-agenda]');
        if (!dia) return;
        const input = document.getElementById('calendarioFechaFiltro');
        if (input) input.value = dia.dataset.diaAgenda;
        renderizarAgendaTecnicos(dia.dataset.diaAgenda);
    });
    document.addEventListener('click', (e) => {
        const paso = e.target.closest('[data-agenda-pag]');
        if (!paso || paso.disabled) return;
        const clave = paso.dataset.agendaPag;
        agendaPaginas[clave] = (agendaPaginas[clave] || 0) + Number(paso.dataset.paso);
        renderizarAgendaTecnicos(document.getElementById('calendarioFechaFiltro')?.value);
    });
    let temporizadorAgenda = null;
    window.addEventListener('resize', () => {
        clearTimeout(temporizadorAgenda);
        temporizadorAgenda = setTimeout(() => {
            if (document.getElementById('tab-agenda')?.classList.contains('active')) {
                renderizarAgendaTecnicos(document.getElementById('calendarioFechaFiltro')?.value);
            }
        }, 180);
    });
    ['resumenCargaTecnicosRecepcion', 'cuerpoCalendarioTecnicos'].forEach(id => {
        document.getElementById(id)?.addEventListener('click', (e) => {
            const fila = e.target.closest('[data-tecnico-agenda]');
            if (!fila) return;
            const select = document.getElementById('agendaTecnicoFiltro');
            if (select) select.value = fila.dataset.tecnicoAgenda;
            renderizarAgendaTecnicos(document.getElementById('calendarioFechaFiltro')?.value);
        });
    });
}

// Ocupación del día por técnico (agenda y ventana de asignar cita)
function resumenOcupacionTecnicos(fecha) {
    const todas = citasDelDiaAgenda(fecha, '');
    const ahora = new Date();
    const esHoy = fecha === formatearFechaLocalISORecep(ahora);
    const minAhora = ahora.getHours() * 60 + ahora.getMinutes();
    return listaTecnicosRecep.map(tec => {
        const propias = todas.filter(c => c.tecnico.nombre === tec.nombre && c.orden.hora_cita).map(c => {
            const ini = horaAMinutosRecep(String(c.orden.hora_cita).slice(0, 5));
            let fn = horaAMinutosRecep(String(c.orden.hora_fin || sumarMinutosRecep(String(c.orden.hora_cita).slice(0, 5), 60)).slice(0, 5));
            if (!(fn > ini)) fn = ini + 60;
            return { ini, fn, orden: c.orden };
        }).sort((x, y) => x.ini - y.ini);
        const ocupado = propias.reduce((s, c) => s + Math.max(0, Math.min(c.fn, AGENDA_FIN_MIN) - Math.max(c.ini, AGENDA_INICIO_MIN)), 0);
        const proxima = propias.find(c => !esHoy || c.fn > minAhora);
        return { tec, n: todas.filter(c => c.tecnico.nombre === tec.nombre).length, ocupacion: Math.min(1, ocupado / (AGENDA_FIN_MIN - AGENDA_INICIO_MIN)), proxima };
    }).sort((a, b) => a.ocupacion - b.ocupacion || a.n - b.n || a.tec.nombre.localeCompare(b.tec.nombre, 'es'));
}

// Pagina una lista dentro de una caja de alto fijo: tantas filas como quepan, con Anterior / Siguiente
const agendaPaginas = {};
function paginarCajaAgenda(caja, pager, items, clave, cabecera = '', compacto = false) {
    if (!caja) return;
    caja.innerHTML = cabecera + items.join('');
    if (pager) pager.innerHTML = '';
    const fila = caja.querySelector('[data-fila-agenda]');
    if (!fila || !caja.clientHeight || caja.scrollHeight <= caja.clientHeight + 1) {
        if (pager) pager.innerHTML = '';
        return;
    }
    // El paginador ocupa espacio: se pinta antes de medir para que la caja ya tenga su alto final
    if (pager) pager.innerHTML = '<button type="button" class="pagination-step" disabled>&nbsp;</button><span>&nbsp;</span>';
    const altoCaja = caja.clientHeight;
    const altoCab = caja.querySelector('[data-cabecera-agenda]')?.offsetHeight || 0;
    const gap = parseFloat(getComputedStyle(caja).rowGap) || 0;
    const altoFila = Math.max(...[...caja.querySelectorAll('[data-fila-agenda]')].map(f => f.offsetHeight));
    let porPagina = Math.max(1, Math.floor((altoCaja - altoCab + gap) / (altoFila + gap)));
    let paginas, pagina;
    const pintar = () => {
        paginas = Math.ceil(items.length / porPagina);
        pagina = Math.min(Math.max(0, agendaPaginas[clave] || 0), paginas - 1);
        agendaPaginas[clave] = pagina;
        caja.innerHTML = cabecera + items.slice(pagina * porPagina, pagina * porPagina + porPagina).join('');
    };
    pintar();
    while (porPagina > 1 && caja.scrollHeight > caja.clientHeight + 1) { porPagina -= 1; pintar(); }
    if (pager) {
        pager.innerHTML = `<button type="button" class="pagination-step" data-agenda-pag="${clave}" data-paso="-1" ${pagina === 0 ? 'disabled' : ''}>${compacto ? '<i class="fa-solid fa-chevron-left"></i>' : 'Anterior'}</button><span>${compacto ? `${pagina + 1} / ${paginas}` : `Página ${pagina + 1} de ${paginas} · ${items.length} técnicos`}</span><button type="button" class="pagination-step" data-agenda-pag="${clave}" data-paso="1" ${pagina >= paginas - 1 ? 'disabled' : ''}>${compacto ? '<i class="fa-solid fa-chevron-right"></i>' : 'Siguiente'}</button>`;
    }
}

function renderizarMiniCalendarioAgenda(fecha) {
    const contenedor = document.getElementById('agendaMiniCalendario');
    const titulo = document.getElementById('agendaMiniMesTitulo');
    if (!contenedor) return;
    const [anio, mes] = fecha.split('-').map(Number);
    if (!agendaMesVisible) agendaMesVisible = new Date(anio, mes - 1, 1, 12);
    const primero = new Date(agendaMesVisible.getFullYear(), agendaMesVisible.getMonth(), 1, 12);
    const diasMes = new Date(primero.getFullYear(), primero.getMonth() + 1, 0).getDate();
    const desplazamiento = (primero.getDay() + 6) % 7; // semana inicia en lunes
    const filtroTecnico = document.getElementById('agendaTecnicoFiltro')?.value || '';
    const hoy = formatearFechaLocalISORecep(new Date());

    const conteo = {};
    const prefijoMes = formatearFechaLocalISORecep(primero).slice(0, 7);
    listaOrdenesRecep.forEach(orden => {
        const f = fechaOrdenISO(orden);
        if (!f.startsWith(prefijoMes)) return;
        if (!listaTecnicosRecep.some(tec => (!filtroTecnico || tec.nombre === filtroTecnico) && ordenEstaActivaEnFecha(orden, tec.nombre, f))) return;
        conteo[f] = (conteo[f] || 0) + 1;
    });

    if (titulo) {
        const txt = primero.toLocaleDateString('es-MX', { month: 'long', year: 'numeric' });
        titulo.textContent = txt.charAt(0).toUpperCase() + txt.slice(1);
    }
    let html = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(d => `<span class="agenda-mini-dow">${d}</span>`).join('');
    for (let i = 0; i < desplazamiento; i++) html += '<span></span>';
    for (let d = 1; d <= diasMes; d++) {
        const iso = `${prefijoMes}-${String(d).padStart(2, '0')}`;
        const clases = ['agenda-mini-dia'];
        if (iso === hoy) clases.push('es-hoy');
        if (iso === fecha) clases.push('es-seleccionado');
        const n = conteo[iso] || 0;
        html += `<button type="button" class="${clases.join(' ')}" data-dia-agenda="${iso}" title="${n} cita(s)">${d}${n ? `<i class="agenda-mini-punto${n >= 4 ? ' lleno' : ''}"></i>` : ''}</button>`;
    }
    contenedor.innerHTML = html;
}

function renderizarAgendaTecnicos(fechaISO) {
    const listaTec = document.getElementById('resumenCargaTecnicosRecepcion');
    const tituloDia = document.getElementById('encabezadoCalendarioTecnicos');
    const linea = document.getElementById('cuerpoCalendarioTecnicos');
    if (!listaTec || !tituloDia || !linea) return;
    prepararControlesAgenda();

    const fecha = fechaISO || formatearFechaLocalISORecep(new Date());
    const filtroTecnico = document.getElementById('agendaTecnicoFiltro')?.value || '';
    const fechaObj = new Date(`${fecha}T12:00:00`);
    const tituloTxt = fechaObj.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });

    if (agendaMesVisible && formatearFechaLocalISORecep(agendaMesVisible).slice(0, 7) !== fecha.slice(0, 7)) agendaMesVisible = null;
    renderizarMiniCalendarioAgenda(fecha);

    const horas = document.getElementById('agendaDisponibilidadHorarios');
    if (!listaTecnicosRecep.length) {
        tituloDia.textContent = tituloTxt.charAt(0).toUpperCase() + tituloTxt.slice(1);
        listaTec.innerHTML = '<p class="agenda-vacio-txt">No hay técnicos registrados.</p>';
        linea.innerHTML = '<div class="agenda-vacio"><i class="fa-regular fa-calendar"></i>Sin técnicos para mostrar.</div>';
        if (horas) horas.innerHTML = '';
        return;
    }

    const todas = citasDelDiaAgenda(fecha, '');
    const citas = filtroTecnico ? todas.filter(c => c.tecnico.nombre === filtroTecnico) : todas;
    tituloDia.innerHTML = `${escaparHTML(tituloTxt.charAt(0).toUpperCase() + tituloTxt.slice(1))} <small>${citas.length} cita(s)${filtroTecnico ? ' · ' + escaparHTML(filtroTecnico) : ''}</small>`;

    // Lista de técnicos (rail), paginada
    const maxCitas = Math.max(1, ...listaTecnicosRecep.map(tec => todas.filter(c => c.tecnico.nombre === tec.nombre).length));
    const itemsTec = [`<button type="button" class="agenda-tec-fila${!filtroTecnico ? ' activo' : ''}" data-fila-agenda data-tecnico-agenda="">
            <i class="agenda-tec-dot" style="background:#94a3b8"></i><span class="agenda-tec-nombre">Todos</span><strong>${todas.length}</strong></button>`,
        ...listaTecnicosRecep.map(tec => {
            const n = todas.filter(c => c.tecnico.nombre === tec.nombre).length;
            const prefijo = normalizarTexto(tec.rol).includes('ingeniero') ? 'Ing.' : 'Téc.';
            return `<button type="button" class="agenda-tec-fila${filtroTecnico === tec.nombre ? ' activo' : ''}" data-fila-agenda data-tecnico-agenda="${escaparHTML(tec.nombre)}">
                <i class="agenda-tec-dot" style="background:${colorTecnicoAgenda(tec.nombre)}"></i>
                <span class="agenda-tec-nombre">${prefijo} ${escaparHTML(tec.nombre)}<span class="agenda-tec-barra"><span style="width:${(n / maxCitas) * 100}%;background:${colorTecnicoAgenda(tec.nombre)}"></span></span></span>
                <strong>${n}</strong></button>`;
        })];
    paginarCajaAgenda(listaTec, document.getElementById('agendaTecnicosPager'), itemsTec, 'tecnicos', '', true);

    const pagerResumen = document.getElementById('agendaResumenPager');
    // Vista predeterminada: resumen limpio por técnico (sin línea de tiempo), paginado
    const barraFiltros = document.getElementById('agendaFiltrosResumen');
    if (barraFiltros) barraFiltros.hidden = Boolean(filtroTecnico);
    const btnVolver = document.getElementById('btnAgendaVolverResumen');
    if (btnVolver) btnVolver.hidden = !filtroTecnico;
    if (!filtroTecnico) {
        const A = window.RFAgenda;
        const fBuscar = normalizarTexto(document.getElementById('agFiltroBuscar')?.value || '');
        const fRol = document.getElementById('agFiltroRol')?.value || '';
        const fEstado = document.getElementById('agFiltroEstado')?.value || '';
        const fTurno = '';
        const fOrden = document.getElementById('agFiltroOrden')?.value || 'nombre';
        const ahoraF = new Date();
        const esHoyF = fecha === formatearFechaLocalISORecep(ahoraF);
        const minAhoraF = ahoraF.getHours() * 60 + ahoraF.getMinutes();
        const [vIni, vFin] = fTurno === 'manana' ? [9 * 60, 13 * 60] : (fTurno === 'tarde' ? [13 * 60, 19 * 60] : [AGENDA_INICIO_MIN, AGENDA_FIN_MIN]);
        const todasFilas = resumenOcupacionTecnicos(fecha).map(f => {
            const huecos = huecosLibresRecep(f.tec.nombre, fecha)
                .map(h => ({ ini: Math.max(h.ini, vIni), fin: Math.min(h.fin, vFin) }))
                .filter(h => h.fin - h.ini >= (A.DUR_MIN || 10));
            const ocupadoAhora = esHoyF && f.proxima && f.proxima.ini <= minAhoraF && f.proxima.fn > minAhoraF;
            return { ...f, huecos, libreMin: huecos.reduce((s, h) => s + h.fin - h.ini, 0), ocupadoAhora };
        });
        const filas = todasFilas.filter(f => {
            if (fBuscar && !normalizarTexto(f.tec.nombre).includes(fBuscar)) return false;
            const esIng = normalizarTexto(f.tec.rol).includes('ingeniero');
            if (fRol === 'ingeniero' && !esIng) return false;
            if (fRol === 'tecnico' && esIng) return false;
            if (fTurno && !f.huecos.length) return false;
            if (fEstado === 'espacio' && f.ocupacion >= 0.5) return false;
            if (fEstado === 'ahora' && (f.ocupadoAhora || !f.huecos.length)) return false;
            if (fEstado === 'ocupado' && f.ocupacion < 0.5) return false;
            if (fEstado === 'lleno' && f.ocupacion < 0.9) return false;
            if (fEstado === 'sincitas' && f.n > 0) return false;
            return true;
        });
        const porNombre = (a, b) => a.tec.nombre.localeCompare(b.tec.nombre, 'es');
        if (fOrden === 'ocupado') filas.sort((a, b) => b.ocupacion - a.ocupacion || porNombre(a, b));
        else if (fOrden === 'libre') filas.sort((a, b) => a.ocupacion - b.ocupacion || b.libreMin - a.libreMin || porNombre(a, b));
        else if (fOrden === 'proxima') filas.sort((a, b) => (a.proxima ? a.proxima.ini : 1e9) - (b.proxima ? b.proxima.ini : 1e9) || porNombre(a, b));
        else filas.sort(porNombre);
        const aHora = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        linea.innerHTML = '<div class="agenda-resumen" id="agendaResumenCaja"></div>';
        if (!filas.length) {
            document.getElementById('agendaResumenCaja').innerHTML = '<div class="agenda-vacio"><i class="fa-solid fa-filter-circle-xmark"></i>Nadie cumple esos filtros este día.</div>';
            if (pagerResumen) pagerResumen.innerHTML = '';
            return;
        }
        const items = filas.map(f => {
            const prefijo = normalizarTexto(f.tec.rol).includes('ingeniero') ? 'Ing.' : 'Téc.';
            const libre = f.ocupacion < 0.5;
            return `<button type="button" class="agenda-resumen-fila" data-fila-agenda data-tecnico-agenda="${escaparHTML(f.tec.nombre)}">
                <span class="agenda-resumen-nombre"><i class="agenda-tec-dot" style="background:${colorTecnicoAgenda(f.tec.nombre)}"></i>${prefijo} ${escaparHTML(f.tec.nombre)}</span>
                <span class="mono-text">${f.n}</span>
                <span class="agenda-resumen-prox">${f.proxima ? `<b class="mono-text">${aHora(f.proxima.ini)}</b> #${escaparHTML(f.proxima.orden.folio)}` : '<em>Sin pendientes</em>'}</span>
                <span class="agenda-resumen-ocup"><span class="agenda-resumen-barra"><span style="width:${Math.round(f.ocupacion * 100)}%"></span></span><small>${libre ? 'Disponible' : (f.ocupacion >= 0.9 ? 'Lleno' : 'Ocupado')} · ${Math.round(f.ocupacion * 100)}%</small></span>
                <span class="agenda-resumen-ir">Ver agenda <i class="fa-solid fa-chevron-right"></i></span>
            </button>`;
        });
        paginarCajaAgenda(document.getElementById('agendaResumenCaja'), pagerResumen, items, 'resumen',
            '<div class="agenda-resumen-head" data-cabecera-agenda><span>Técnico</span><span>Citas</span><span>Próxima cita</span><span>Ocupación del día</span><span></span></div>');
        return;
    }
    if (pagerResumen) pagerResumen.innerHTML = '';
    // Línea de tiempo del día
    const total = AGENDA_FIN_MIN - AGENDA_INICIO_MIN;
    const pct = min => ((Math.min(Math.max(min, AGENDA_INICIO_MIN), AGENDA_FIN_MIN) - AGENDA_INICIO_MIN) / total) * 100;
    let html = '<div class="agenda-tl-horas">';
    for (let m = AGENDA_INICIO_MIN; m <= AGENDA_FIN_MIN; m += 60) {
        html += `<span style="top:${pct(m)}%">${String(Math.floor(m / 60)).padStart(2, '0')}:00</span>`;
    }
    html += '</div><div class="agenda-tl-area">';
    for (let m = AGENDA_INICIO_MIN; m <= AGENDA_FIN_MIN; m += 60) html += `<i class="agenda-tl-linea" style="top:${pct(m)}%"></i>`;
    for (let m = AGENDA_INICIO_MIN + 30; m < AGENDA_FIN_MIN; m += 60) html += `<i class="agenda-tl-linea media" style="top:${pct(m)}%"></i>`;

    const eventos = citas.filter(c => c.orden.hora_cita).map(c => {
        const inicio = String(c.orden.hora_cita).slice(0, 5);
        const fin = String(c.orden.hora_fin || sumarMinutosRecep(inicio, 60)).slice(0, 5);
        const ini = horaAMinutosRecep(inicio);
        let fn = horaAMinutosRecep(fin);
        if (!(fn > ini)) fn = ini + 60;
        return { ...c, inicio, fin, ini, fn };
    }).sort((x, y) => x.ini - y.ini || y.fn - x.fn);
    const sinHora = citas.length - eventos.length;

    // Carriles para citas que se enciman
    let grupo = [];
    let finGrupo = -1;
    const cerrarGrupo = () => {
        const carriles = [];
        grupo.forEach(ev => {
            let c = carriles.findIndex(finCarril => finCarril <= ev.ini);
            if (c === -1) { c = carriles.length; carriles.push(0); }
            carriles[c] = ev.fn;
            ev.carril = c;
        });
        grupo.forEach(ev => { ev.carriles = carriles.length; });
        grupo = [];
    };
    eventos.forEach(ev => {
        if (grupo.length && ev.ini >= finGrupo) cerrarGrupo();
        grupo.push(ev);
        finGrupo = Math.max(finGrupo, ev.fn);
    });
    if (grupo.length) cerrarGrupo();

    // Huecos libres del técnico seleccionado (clic para asignar)
    if (filtroTecnico) {
        const nombreCod = codificarParaAttr(filtroTecnico);
        let cursor = AGENDA_INICIO_MIN;
        const ahora = new Date();
        if (fecha === formatearFechaLocalISORecep(ahora)) {
            const minAhora = ahora.getHours() * 60 + ahora.getMinutes();
            cursor = Math.max(cursor, Math.ceil(minAhora / 15) * 15);
        }
        // Cualquier hueco de 10 minutos o más se puede aprovechar
        const huecos = [];
        eventos.forEach(ev => { if (ev.ini - cursor >= window.RFAgenda.DUR_MIN) huecos.push([cursor, ev.ini]); cursor = Math.max(cursor, ev.fn); });
        if (AGENDA_FIN_MIN - cursor >= window.RFAgenda.DUR_MIN) huecos.push([cursor, AGENDA_FIN_MIN]);
        huecos.forEach(([ini, fn]) => {
            const desde = `${String(Math.floor(ini / 60)).padStart(2, '0')}:${String(ini % 60).padStart(2, '0')}`;
            const hasta = `${String(Math.floor(fn / 60)).padStart(2, '0')}:${String(fn % 60).padStart(2, '0')}`;
            html += `<button type="button" class="agenda-hueco" style="top:${pct(ini)}%;height:${pct(fn) - pct(ini)}%" onclick="seleccionarHorarioCalendario('${nombreCod}','${fecha}','${desde}','${hasta}')" title="Asignar cita: libre ${desde}–${hasta} (${window.RFAgenda.duracionTexto(fn - ini)})"><span><i class="fa-solid fa-plus"></i> Libre ${desde}–${hasta}</span></button>`;
        });
    }

    eventos.forEach(ev => {
        const color = colorTecnicoAgenda(ev.tecnico.nombre);
        const ancho = 100 / ev.carriles;
        const alto = pct(ev.fn) - pct(ev.ini);
        const cliente = ev.orden.cliente_nombre || 'Cliente';
        const servicio = ev.orden.falla || ev.orden.diagnostico || 'Sin detalle de servicio';
        const info = `${ev.inicio}–${ev.fin} · #${ev.orden.folio} · ${ev.orden.equipo || 'Equipo'}\n${cliente} · ${servicio}\n${ev.tecnico.nombre}`;
        html += `<div class="agenda-evento" role="button" tabindex="0" data-reprogramar-id="${escaparHTML(ev.orden.id)}" style="top:${pct(ev.ini)}%;height:${alto}%;left:calc(${ev.carril * ancho}% + 2px);width:calc(${ancho}% - 4px);--color:${color};cursor:pointer" title="${escaparHTML(info + '\nClic para mover la cita')}">
            <div class="agenda-evento-in"><span class="agenda-evento-hora">${ev.inicio}–${ev.fin}</span>
            <strong>#${escaparHTML(ev.orden.folio)} · ${escaparHTML(ev.orden.equipo || 'Equipo')}</strong>
            <span class="agenda-evento-sub">${escaparHTML(filtroTecnico ? cliente : ev.tecnico.nombre)}</span></div>
        </div>`;
    });

    if (fecha === formatearFechaLocalISORecep(new Date())) {
        const ahora = new Date();
        const minAhora = ahora.getHours() * 60 + ahora.getMinutes();
        if (minAhora >= AGENDA_INICIO_MIN && minAhora <= AGENDA_FIN_MIN) html += `<i class="agenda-ahora" style="top:${pct(minAhora)}%"></i>`;
    }
    if (!eventos.length && !filtroTecnico) {
        html += '<div class="agenda-vacio-flotante"><i class="fa-regular fa-calendar-check"></i> Sin citas con horario este día</div>';
    }
    html += '</div>';
    if (sinHora > 0) html += `<div class="agenda-sin-hora">${sinHora} orden(es) de este día sin horario asignado</div>`;
    linea.innerHTML = html;

    // Horas libres (rail)
    if (horas) {
        if (!filtroTecnico) {
            horas.innerHTML = '<span class="agenda-vacio-txt">Elige un técnico para ver y asignar sus horas libres.</span>';
        } else {
            // Espacios libres reales (desde 10 min), no bloques fijos
            const nombreCodificado = codificarParaAttr(filtroTecnico);
            const A = window.RFAgenda;
            const libres = huecosLibresRecep(filtroTecnico, fecha);
            horas.innerHTML = libres.length
                ? libres.map(h => `<button type="button" class="btn-hora-libre" title="${A.duracionTexto(h.fin - h.ini)} libres" onclick="seleccionarHorarioCalendario('${nombreCodificado}','${fecha}','${A.aHora(h.ini)}','${A.aHora(h.fin)}')">${A.aHora(h.ini)}–${A.aHora(h.fin)}</button>`).join('')
                : '<span class="agenda-vacio-txt">No hay espacios libres para esta fecha.</span>';
        }
    }
}

window.seleccionarHorarioCalendario = function (nombreCodificado, fechaISO, hora, limite) {
    let nombreTecnico = nombreCodificado;
    try {
        nombreTecnico = decodeURIComponent(nombreCodificado);
    } catch (e) {
        // Si viene sin codificar, se usa tal cual.
    }

    const selectTec = document.getElementById('tecnico-asignado');
    const inputFecha = document.getElementById('fecha-cita');
    const selectInicio = document.getElementById('hora-cita');
    const selectFin = document.getElementById('hora-fin-cita');

    if (selectTec) selectTec.value = nombreTecnico;
    if (inputFecha) inputFecha.value = fechaISO;
    // 45 min por defecto, sin pasarse del final del espacio libre
    if (selectInicio) asegurarOpcionHoraRecep(selectInicio, hora);
    if (selectFin) {
        let finMin = horaAMinutosRecep(hora) + 45;
        if (limite) finMin = Math.min(finMin, horaAMinutosRecep(limite));
        finMin = Math.min(finMin, AGENDA_FIN_MIN);
        asegurarOpcionHoraRecep(selectFin, minutosAHoraRecep(finMin));
    }

    const inputFiltroCal = document.getElementById('calendarioFechaFiltro');
    if (inputFiltroCal) inputFiltroCal.value = fechaISO;
    actualizarDisponibilidadTecnicos();

    mostrarToastRecepcion(
        'Horario seleccionado',
        `${nombreTecnico} • ${fechaISO} de ${hora} a ${selectFin ? selectFin.value : ''}. Completa los datos del cliente.`
    );

    selectTec?.scrollIntoView({ behavior: 'smooth', block: 'center' });
};

// =========================================================
// CATÁLOGO DE STOCK (RPC SEGURA)
// =========================================================
async function cargarStockRecepcion() {
    const tbody = document.getElementById('tablaStockRecepcion');
    if (!tbody || typeof supabaseClient === 'undefined') return;

    try {
        const { data: refacciones, error } = await supabaseClient.rpc('obtener_stock_recepcion');

        if (error) {
            console.error('Error RPC inventario:', error);
            tbody.innerHTML = `
                <tr><td colspan="9" style="text-align:center; color:#dc2626; padding:20px;">
                    Error al consultar inventario: ${escaparHTML(error.message)}
                </td></tr>
            `;
            return;
        }

        listaInventarioRecep = refacciones || [];
        // La consulta de recepción no incluye el proveedor: se completa solo ese dato (sin costos).
        if (listaInventarioRecep.length && !listaInventarioRecep.some(item => item.proveedor)) {
            try {
                const { data: conProveedor, error: errorProv } = await supabaseClient.rpc('obtener_inventario_admin');
                if (!errorProv && Array.isArray(conProveedor)) {
                    const proveedorPorId = new Map(conProveedor.map(item => [String(item.id), item.proveedor || '']));
                    listaInventarioRecep = listaInventarioRecep.map(item => ({ ...item, proveedor: proveedorPorId.get(String(item.id)) || '' }));
                }
            } catch (_) {
                // Sin proveedor disponible; la columna muestra "Sin proveedor".
            }
        }
        poblarCategoriasStock();
        renderizarStockRecepcion();
    } catch (err) {
        console.error('Error al cargar inventario en recepción:', err);
        tbody.innerHTML = `
            <tr><td colspan="9" style="text-align:center; color:#dc2626; padding:20px;">
                No se pudo cargar el inventario: ${escaparHTML(err.message || err)}
            </td></tr>
        `;
    }
}

// Cuenta por disponibilidad. El resumen usa lo filtrado; el contador de la pestaña, todo el inventario.
function contarDisponibilidadStock(lista) {
    const stockDe = r => Number(r.stock) || 0;
    return {
        disponibles: lista.filter(r => stockDe(r) > 3).length,
        bajos: lista.filter(r => stockDe(r) >= 1 && stockDe(r) <= 3).length,
        agotados: lista.filter(r => stockDe(r) <= 0).length
    };
}

function actualizarKpisStock(listaFiltrada = obtenerStockFiltradoRecepcion()) {
    const filtrado = contarDisponibilidadStock(listaFiltrada);
    const total = contarDisponibilidadStock(listaInventarioRecep);

    const elDisp = document.getElementById('kpiStockDisponibles');
    const elBajo = document.getElementById('kpiStockBajo');
    const elAgot = document.getElementById('kpiStockAgotado');
    const elBadge = document.getElementById('badgeContadorStock');

    if (elDisp) elDisp.textContent = filtrado.disponibles;
    if (elBajo) elBajo.textContent = filtrado.bajos;
    if (elAgot) elAgot.textContent = filtrado.agotados;
    if (elBadge) elBadge.textContent = total.disponibles + total.bajos;
}

function poblarCategoriasStock() {
    const select = document.getElementById('filtroCategoriaStock');
    if (!select) return;

    const actual = select.value;
    const categorias = [...new Set(
        listaInventarioRecep
            .map(item => String(item.categoria || '').trim())
            .filter(Boolean)
    )].sort((a, b) => a.localeCompare(b, 'es'));

    select.innerHTML = '<option value="">Todas las categorías</option>' +
        categorias.map(cat => `<option value="${escaparHTML(cat)}">${escaparHTML(cat)}</option>`).join('');

    if (actual && categorias.includes(actual)) select.value = actual;
}

// Piezas que cumplen disponibilidad y categoría (base de la tabla y de la lista del buscador)
function stockBaseRecepcion() {
    const filtroDisp = document.getElementById('filtroDisponibilidadStock')?.value || 'todos';
    const filtroCat = document.getElementById('filtroCategoriaStock')?.value || '';
    return listaInventarioRecep.filter(item => {
        const stock = Number(item.stock) || 0;
        if (filtroDisp === 'bajo' && (stock < 1 || stock > 3)) return false;
        if (filtroDisp === 'agotado' && stock > 0) return false;
        if (filtroCat && String(item.categoria || '') !== filtroCat) return false;
        return true;
    });
}

function nombrePiezaRecep(item) {
    return String(item.nombre || item.descripcion || '').trim() || 'Refacción';
}

function obtenerStockFiltradoRecepcion() {
    // Buscador: solo nombre de la refacción o su SKU
    const busqueda = normalizarTexto(document.getElementById('buscadorStockRecepcion')?.value || '');
    const orden = document.getElementById('ordenarStock')?.value || 'nombre';
    const porNombre = (a, b) => nombrePiezaRecep(a).localeCompare(nombrePiezaRecep(b), 'es', { sensitivity: 'base' });

    const filtradas = stockBaseRecepcion().filter(item => !busqueda
        || normalizarTexto(nombrePiezaRecep(item)).includes(busqueda)
        || normalizarTexto(item.sku).includes(busqueda));

    return filtradas.sort((a, b) => {
        if (orden === 'proveedor') {
            return String(a.proveedor || '').localeCompare(String(b.proveedor || ''), 'es', { sensitivity: 'base' }) || porNombre(a, b);
        }
        return porNombre(a, b);
    });
}

function renderizarStockRecepcion(reiniciarVista = true) {
    const tbody = document.getElementById('tablaStockRecepcion');
    if (!tbody) return;
    if (reiniciarVista) window.repairflowResetPagina('recepcion-stock');
    const filtradas = obtenerStockFiltradoRecepcion();
    actualizarKpisStock(filtradas);

    if (filtradas.length === 0) {
        document.getElementById('paginadorStockRecepcion')?.replaceChildren();
        tbody.innerHTML = `
            <tr><td colspan="3" style="text-align:center; color:#94a3b8; padding:20px;">
                No se encontraron refacciones con ese filtro.
            </td></tr>
        `;
        return;
    }

    const visibles = window.repairflowPaginar('recepcion-stock', filtradas, 5, 'paginadorStockRecepcion', () => renderizarStockRecepcion(false));
    tbody.innerHTML = visibles.map(item => {
        const stock = Number(item.stock) || 0;
        const precio = Number(item.precio_venta) || 0;
        const nombrePieza = String(item.nombre || item.descripcion || 'Refacción');
        const proveedor = item.proveedor || 'Sin proveedor';

        let badge = '<span class="badge-success"><i class="fa-solid fa-bolt"></i> Entrega inmediata</span>';
        if (stock <= 0) {
            badge = '<span class="badge-danger"><i class="fa-solid fa-truck"></i> Pedir a proveedor</span>';
        } else if (stock <= 3) {
            badge = '<span class="badge-pending"><i class="fa-solid fa-triangle-exclamation"></i> Últimas piezas</span>';
        }

        return `
            <tr class="order-summary-row">
                <td><strong style="color:#0f172a;">${escaparHTML(nombrePieza)}</strong></td>
                <td class="rf-cell-clamp" title="${escaparHTML(proveedor)}">${escaparHTML(proveedor)}</td>
                <td><button type="button" class="btn-expand-row" data-open-label="Detalles" data-close-label="Ocultar" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i><span class="expand-label">Detalles</span></button></td>
            </tr>
            <tr class="order-detail-row" hidden>
                <td colspan="3"><div class="order-detail-grid">
                    <span><b>SKU:</b> ${escaparHTML(item.sku || 'N/A')}</span>
                    <span><b>Categoría:</b> ${escaparHTML(item.categoria || 'General')}</span>
                    <span><b>Compatibilidad:</b> ${escaparHTML(item.compatibilidad || 'Universal')}</span>
                    <span><b>Existencia:</b> ${stock} pieza(s) • ${badge}</span>
                    <span><b>Precio:</b> ${formatearMoneda(precio)}</span>
                </div></td>
            </tr>
        `;
    }).join('');
}

// ---------------------------------------------------------
// Reportes formales (Excel + PDF) con lo filtrado en pantalla
// ---------------------------------------------------------
function generarReporteRecepcion(formato, spec, etiqueta) {
    if (!window.RFReporte) {
        mostrarToastRecepcion('Reporte no disponible', 'No se cargó el generador de reportes.');
        return;
    }
    const ok = formato === 'pdf' ? window.RFReporte.pdf(spec) : window.RFReporte.excel(spec);
    if (ok && formato !== 'pdf') mostrarToastRecepcion('Reporte generado', `${spec.filas.length} ${etiqueta} con los filtros actuales.`);
}

function specStockRecepcion() {
    const lista = obtenerStockFiltradoRecepcion();
    const filtro = (id, vacio) => window.RFReporte.textoFiltro(id, vacio);
    const disponibilidad = stock => (stock <= 0 ? 'Agotado' : (stock <= 3 ? 'Stock bajo' : 'Disponible'));
    return {
        titulo: 'Reporte de stock',
        descripcion: 'Existencias y precios de venta de refacciones según los filtros de la pantalla Stock.',
        archivo: 'RepairFlow_Stock',
        filtros: [
            ['Refacción o SKU', filtro('buscadorStockRecepcion', 'Todas')],
            ['Disponibilidad', filtro('filtroDisponibilidadStock')],
            ['Categoría', filtro('filtroCategoriaStock')],
            ['Orden', filtro('ordenarStock')]
        ],
        resumen: [
            { etiqueta: 'Refacciones', valor: lista.length, tipo: 'numero' },
            { etiqueta: 'Unidades', valor: lista.reduce((s, i) => s + (Number(i.stock) || 0), 0), tipo: 'numero' },
            { etiqueta: 'Stock bajo', valor: lista.filter(i => { const s = Number(i.stock) || 0; return s > 0 && s <= 3; }).length, tipo: 'numero' },
            { etiqueta: 'Agotadas', valor: lista.filter(i => (Number(i.stock) || 0) <= 0).length, tipo: 'numero' }
        ],
        columnas: [
            { titulo: 'SKU', tipo: 'texto', ancho: 13 },
            { titulo: 'Refacción', tipo: 'texto', ancho: 34 },
            { titulo: 'Categoría', tipo: 'texto', ancho: 18 },
            { titulo: 'Proveedor', tipo: 'texto', ancho: 20 },
            { titulo: 'Compatibilidad', tipo: 'texto', ancho: 22, pdf: false },
            { titulo: 'Stock', tipo: 'numero', ancho: 9, total: true },
            { titulo: 'Disponibilidad', tipo: 'texto', ancho: 13 },
            { titulo: 'Precio de venta', tipo: 'moneda', ancho: 15 }
        ],
        filas: lista.map(item => {
            const stock = Number(item.stock) || 0;
            return [item.sku || '', item.nombre || item.descripcion || '', item.categoria || 'General', item.proveedor || 'Sin proveedor',
                item.compatibilidad || 'Universal', stock, disponibilidad(stock), Number(item.precio_venta) || 0];
        }),
        agruparPor: 2
    };
}

function exportarStockFiltradoRecepcion() { generarReporteRecepcion('excel', specStockRecepcion(), 'refacción(es)'); }
function imprimirStockFiltradoRecepcion() { generarReporteRecepcion('pdf', specStockRecepcion()); }

window.aplicarPrecioRefaccionAPresupuesto = function (precio, nombreCodificado, stock) {
    let nombrePieza = nombreCodificado;
    try {
        nombrePieza = decodeURIComponent(nombreCodificado);
    } catch (e) {
        // Nombre sin codificar.
    }

    const inputCosto = document.getElementById('costo-estimado');
    const inputFalla = document.getElementById('falla-reportada');

    if (inputCosto) inputCosto.value = Number(precio || 0).toFixed(2);
    if (inputFalla && !inputFalla.value.trim()) {
        inputFalla.value = `Cambio de ${nombrePieza}`;
    }

    if (typeof cambiarPestanaRecepcion === 'function') {
        cambiarPestanaRecepcion('tab-recepcion');
    }

    const aviso = Number(stock) <= 0
        ? 'Pieza agotada: avisa al cliente que se pedirá al proveedor.'
        : `Hay ${stock} pieza(s) en almacén para entrega rápida.`;

    mostrarToastRecepcion(`Cotización cargada: ${formatearMoneda(precio)}`, `${nombrePieza} • ${aviso}`);
};

function abrirModalStockBajo() {
    const tbody = document.getElementById('listaStockBajoImpresion');
    const fechaEl = document.getElementById('fechaStockBajo');
    const modal = document.getElementById('modalStockBajo');
    if (!tbody || !modal) return;

    stockBajoVista.lista = piezasStockBajoRecep();
    stockBajoVista.pagina = 0;

    if (fechaEl) {
        fechaEl.textContent = new Date().toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });
    }
    const agotadas = stockBajoVista.lista.filter(i => (Number(i.stock) || 0) <= 0).length;
    const resumen = document.getElementById('resumenStockBajo');
    if (resumen) resumen.innerHTML = `<b>${stockBajoVista.lista.length}</b> pieza(s) por reordenar · <b style="color:#dc2626;">${agotadas}</b> agotada(s)`;

    renderizarVistaStockBajo();
    modal.style.display = 'flex';
}

// Vista previa paginada (8 filas) para no llenar la pantalla
const stockBajoVista = { lista: [], pagina: 0 };
function piezasStockBajoRecep() {
    return [...listaInventarioRecep]
        .filter(item => (Number(item.stock) || 0) <= 3)
        .sort((a, b) => (Number(a.stock) || 0) - (Number(b.stock) || 0));
}

function renderizarVistaStockBajo() {
    const tbody = document.getElementById('listaStockBajoImpresion');
    const pager = document.getElementById('paginadorStockBajo');
    if (!tbody) return;
    const porPagina = 8;
    const lista = stockBajoVista.lista;
    const paginas = Math.max(1, Math.ceil(lista.length / porPagina));
    const actual = Math.min(Math.max(0, stockBajoVista.pagina), paginas - 1);
    stockBajoVista.pagina = actual;
    if (!lista.length) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center; padding:8px;">Todo el inventario está por encima de 3 piezas.</td></tr>';
    } else {
        tbody.innerHTML = lista.slice(actual * porPagina, actual * porPagina + porPagina).map(item => {
            const stock = Number(item.stock) || 0;
            return `<tr>
                <td class="mono-text">${escaparHTML(item.sku || 'N/A')}</td>
                <td title="${escaparHTML(item.nombre || item.descripcion || '')}">${escaparHTML(item.nombre || item.descripcion || '')}</td>
                <td>${escaparHTML(item.proveedor || '—')}</td>
                <td style="text-align:center; font-weight:700; color:${stock <= 0 ? '#dc2626' : '#d97706'};">${stock}</td>
            </tr>`;
        }).join('');
    }
    if (pager) pager.innerHTML = paginas > 1 ? `
        <button type="button" class="btn-custom-secondary" data-pag-stock-bajo="${actual - 1}" ${actual === 0 ? 'disabled' : ''}>Anterior</button>
        <span>Página ${actual + 1} de ${paginas}</span>
        <button type="button" class="btn-custom-secondary" data-pag-stock-bajo="${actual + 1}" ${actual >= paginas - 1 ? 'disabled' : ''}>Siguiente</button>` : '';
}

function specStockBajoRecepcion() {
    const lista = piezasStockBajoRecep();
    return {
        titulo: 'Reporte de stock bajo / agotado',
        descripcion: 'Piezas con 3 unidades o menos, para reordenar con el proveedor.',
        archivo: 'RepairFlow_Stock_bajo',
        filtros: [['Criterio', 'Stock de 3 piezas o menos']],
        resumen: [
            { etiqueta: 'Piezas por reordenar', valor: lista.length, tipo: 'numero' },
            { etiqueta: 'Agotadas', valor: lista.filter(i => (Number(i.stock) || 0) <= 0).length, tipo: 'numero' }
        ],
        columnas: [
            { titulo: 'SKU', tipo: 'texto', ancho: 14 },
            { titulo: 'Pieza', tipo: 'texto', ancho: 36 },
            { titulo: 'Categoría', tipo: 'texto', ancho: 18 },
            { titulo: 'Proveedor', tipo: 'texto', ancho: 20 },
            { titulo: 'Stock', tipo: 'numero', ancho: 9, total: true }
        ],
        filas: lista.map(i => [i.sku || '', i.nombre || i.descripcion || '', i.categoria || 'General', i.proveedor || 'Sin proveedor', Number(i.stock) || 0]),
        agruparPor: 3
    };
}

document.addEventListener('click', e => {
    const pag = e.target.closest('[data-pag-stock-bajo]');
    if (pag && !pag.disabled) { stockBajoVista.pagina = Number(pag.dataset.pagStockBajo); renderizarVistaStockBajo(); return; }
    // Igual que los demás reportes: Excel directo; PDF con la vista previa del sistema (desde ahí se descarga o imprime)
    if (e.target.closest('#btnExcelStockBajo')) { generarReporteRecepcion('excel', specStockBajoRecepcion(), 'pieza(s)'); return; }
    if (e.target.closest('#btnPdfStockBajo')) { cerrarModalStockBajo(); generarReporteRecepcion('pdf', specStockBajoRecepcion()); }
});

window.cerrarModalStockBajo = function () {
    const modal = document.getElementById('modalStockBajo');
    if (modal) modal.style.display = 'none';
};

function inicializarModalStockBajo() {
    const modal = document.getElementById('modalStockBajo');
    modal?.addEventListener('click', (e) => {
        if (e.target === modal) cerrarModalStockBajo();
    });
}

// =========================================================
// PENDIENTES / ENTREGAS / RESGUARDO
// =========================================================
async function cargarEquiposListos() {
    await asegurarOrdenes();
    renderizarPendientes();
    // Fechas de listo / resguardo / entrega para el filtro de fecha
    await cargarFechasEntregasRecep();
    renderizarPendientes(false);
}

// Lista de Entregas y almacén con los filtros de la pantalla (tabla, métricas y reportes)
// Equipos del estado elegido: Todos (listos + resguardo), Rezagados (listos con +15 días), Resguardo o Entregado
function baseEntregasRecep() {
    const { desde, hasta } = window.RFFechaPop?.rango(document.getElementById('popFechaEntregas')) || { desde: '', hasta: '' };
    if (!desde && !hasta) return baseEntregasPorEstadoRecep();
    // Fecha en que salió del taller: quedó listo, pasó a resguardo o se entregó (según su estado)
    return baseEntregasPorEstadoRecep().filter(o => {
        const fecha = fechaSalidaTallerRecep(o);
        return fecha && (!desde || fecha >= desde) && (!hasta || fecha <= hasta);
    });
}

// Fechas del historial: cuándo quedó listo, cuándo pasó a resguardo y cuándo se entregó cada folio
let fechasEntregasRecep = new Map();
let fechasEntregasCargadas = false;
async function cargarFechasEntregasRecep() {
    if (typeof supabaseClient === 'undefined') return;
    const folios = listaOrdenesRecep
        .filter(o => esOrdenListaParaEntrega(o) || esOrdenResguardo(o) || esOrdenEntregadaRecep(o))
        .map(o => String(o.folio));
    const mapa = new Map();
    for (let i = 0; i < folios.length; i += 150) {
        const { data, error } = await supabaseClient.from('historial_orden')
            .select('folio,accion,created_at')
            .in('folio', folios.slice(i, i + 150))
            .or('accion.ilike.Estatus: Listo%,accion.eq.Reparación terminada,accion.ilike.%Resguardo%,accion.ilike.Orden Entregada%')
            .order('id');
        if (error) { console.warn('Fechas de entregas:', error.message); return; }
        (data || []).forEach(h => {
            const tipo = /entregada/i.test(h.accion) ? 'entregado' : (/resguardo/i.test(h.accion) ? 'resguardo' : 'listo');
            const fila = mapa.get(String(h.folio)) || {};
            fila[tipo] = formatearFechaLocalISORecep(new Date(h.created_at)); // la más reciente gana
            mapa.set(String(h.folio), fila);
        });
    }
    fechasEntregasRecep = mapa;
    fechasEntregasCargadas = true;
}
function fechaSalidaTallerRecep(o) {
    const f = fechasEntregasRecep.get(String(o.folio)) || {};
    if (esOrdenEntregadaRecep(o)) return f.entregado || f.listo || fechaRegistroISO(o);
    if (esOrdenResguardo(o)) return f.resguardo || f.listo || fechaRegistroISO(o);
    return f.listo || fechaRegistroISO(o);
}

function baseEntregasPorEstadoRecep() {
    const filtro = document.getElementById('filtroResguardoEntregas')?.value || 'todos';
    const listos = listaOrdenesRecep.filter(o => esOrdenListaParaEntrega(o) && !esOrdenEntregadaRecep(o) && !esOrdenResguardo(o));
    if (filtro === 'rezagados') return listos.filter(o => calcularDiasEnEspera(o) >= 15);
    // Entregado: solo lo entregado (sin cancelados ni resguardo)
    if (filtro === 'entregados') return listaOrdenesRecep.filter(o => esOrdenEntregadaRecep(o) && !esOrdenResguardo(o) && !window.repairflowEstadoCancelado?.(o.estatus));
    const resguardo = listaOrdenesRecep.filter(esOrdenResguardo);
    if (filtro === 'abandonados') return resguardo;
    return [...listos, ...resguardo];
}

function obtenerPendientesFiltradosRecep() {
    // Folio: solo los que empiezan con lo escrito (sin "#" ni espacios)
    const folio = normalizarTexto(document.getElementById('entregasFolio')?.value || '').replace(/[#\s]/g, '');
    // Cliente o equipo: lo elegido en la lista llega como "Cliente · Equipo"; cada parte debe coincidir
    const partes = normalizarTexto(document.getElementById('buscadorPendientes')?.value || '').split('·').map(p => p.trim()).filter(Boolean);

    let lista = baseEntregasRecep();
    if (folio) lista = lista.filter(o => normalizarTexto(o.folio).replace(/[#\s]/g, '').startsWith(folio));
    if (partes.length) {
        lista = lista.filter(o => {
            const texto = normalizarTexto([o.cliente_nombre, o.equipo].join(' '));
            return partes.every(p => texto.includes(p));
        });
    }

    // Entregados: lo más reciente primero
    if ((document.getElementById('filtroResguardoEntregas')?.value || '') === 'entregados') {
        return [...lista].sort((a, b) => String(fechaRegistroISO(b) || '').localeCompare(String(fechaRegistroISO(a) || '')));
    }
    return [...lista].sort((a, b) => calcularDiasEnEspera(b) - calcularDiasEnEspera(a));
}

function actualizarMetricasEntregasRecep(lista) {
    const poner = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    const dinero = v => `$${(Number(v) || 0).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const dias = lista.map(calcularDiasEnEspera);
    const promedio = dias.length ? Math.round(dias.reduce((s, d) => s + d, 0) / dias.length) : 0;
    poner('kpiEntregasTotal', String(lista.length));
    poner('kpiEntregasCobrar', dinero(lista.reduce((s, o) => s + (obtenerMontosOrden(o).restante || 0), 0)));
    poner('kpiEntregasRezagados', String(dias.filter(d => d >= 15).length));
    poner('kpiEntregasEspera', `${promedio} día${promedio === 1 ? '' : 's'}`);
}

function specEntregasRecepcion() {
    const lista = obtenerPendientesFiltradosRecep();
    const filtro = (id, vacio) => window.RFReporte.textoFiltro(id, vacio);
    const filas = lista.map(o => {
        const { total, anticipo, restante } = obtenerMontosOrden(o);
        return [fechaRegistroISO(o), `#${o.folio || ''}`, o.cliente_nombre || 'Cliente', o.cliente_telefono || '',
            [o.tipo_dispositivo, o.equipo].filter(Boolean).join(' · '), o.estatus || 'Listo', calcularDiasEnEspera(o), total, anticipo, restante];
    });
    const suma = i => filas.reduce((s, f) => s + (Number(f[i]) || 0), 0);
    return {
        titulo: 'Reporte de entregas y almacén',
        descripcion: 'Equipos listos, rezagados, en resguardo o históricos según los filtros de la pantalla Entregas y almacén.',
        archivo: 'RepairFlow_Entregas',
        filtros: [
            ['Estado', filtro('filtroResguardoEntregas')],
            ['Fecha (listo / resguardo / entrega)', document.querySelector('#popFechaEntregas .rf-pop-label')?.textContent.trim() || 'Todo el historial'],
            ['Folio (empieza con)', filtro('entregasFolio', 'Todos')],
            ['Cliente / equipo', filtro('buscadorPendientes', 'Todos')]
        ],
        resumen: [
            { etiqueta: 'Equipos', valor: filas.length, tipo: 'numero' },
            { etiqueta: 'Por cobrar al entregar', valor: suma(9), tipo: 'moneda' },
            { etiqueta: 'Rezagados (+15 días)', valor: filas.filter(f => f[6] >= 15).length, tipo: 'numero' },
            { etiqueta: 'Espera promedio (días)', valor: filas.length ? Math.round(suma(6) / filas.length) : 0, tipo: 'numero' }
        ],
        columnas: [
            { titulo: 'Fecha', tipo: 'fecha', ancho: 12 },
            { titulo: 'Folio', tipo: 'texto', ancho: 11 },
            { titulo: 'Cliente', tipo: 'texto', ancho: 26 },
            { titulo: 'Teléfono', tipo: 'texto', ancho: 15, pdf: false },
            { titulo: 'Equipo', tipo: 'texto', ancho: 24 },
            { titulo: 'Estatus', tipo: 'texto', ancho: 16 },
            { titulo: 'Días en espera', tipo: 'numero', ancho: 12 },
            { titulo: 'Total', tipo: 'moneda', ancho: 14, total: true },
            { titulo: 'Abonado', tipo: 'moneda', ancho: 14, total: true },
            { titulo: 'Restante', tipo: 'moneda', ancho: 14, total: true }
        ],
        filas,
        agruparPor: 5
    };
}

function exportarEntregasRecepcion() { generarReporteRecepcion('excel', specEntregasRecepcion(), 'equipo(s)'); }
function imprimirEntregasRecepcion() { generarReporteRecepcion('pdf', specEntregasRecepcion()); }

// Aviso "Métricas y reporte según los filtros" de cada pestaña: copia lo elegido en su barra de filtros
function actualizarLeyendasRecepcion() {
    document.querySelectorAll('.tab-panel').forEach(panel => {
        const leyendas = panel.querySelectorAll('[data-rf-leyenda]');
        if (!leyendas.length) return;
        const partes = [];
        panel.querySelectorAll('.toolbar-row select, .toolbar-row input, .toolbar-row .rf-pop-label').forEach(el => {
            if (el.classList.contains('rf-pop-label')) { const t = el.textContent.trim(); if (t) partes.push(t); return; }
            if (el.closest('[hidden]') || el.closest('.rf-pop-panel')) return;
            if (el.tagName === 'SELECT') {
                const txt = (el.selectedOptions[0]?.textContent || '').trim();
                if (txt && !/^ordenar/i.test(txt)) partes.push(txt);
            } else if (el.value.trim()) {
                partes.push(el.type === 'date' ? el.value.split('-').reverse().join('/') : `"${el.value.trim()}"`);
            }
        });
        leyendas.forEach(l => { l.textContent = partes.join(' · ') || 'sin filtros'; });
    });
}
document.addEventListener('change', () => setTimeout(actualizarLeyendasRecepcion, 0));
document.addEventListener('input', () => setTimeout(actualizarLeyendasRecepcion, 0));
document.addEventListener('click', e => { if (e.target.closest('.nav-tab-btn')) setTimeout(actualizarLeyendasRecepcion, 50); });
document.addEventListener('DOMContentLoaded', () => setTimeout(actualizarLeyendasRecepcion, 300));

function renderizarPendientes(reiniciarVista = true) {
    if (reiniciarVista) window.repairflowResetPagina('recepcion-pendientes');
    const tbody = document.getElementById('tablaEquiposEntrega');
    if (!tbody) return;

    const filtro = document.getElementById('filtroResguardoEntregas')?.value || 'activos';
    const lista = obtenerPendientesFiltradosRecep();
    actualizarMetricasEntregasRecep(lista);
    setTimeout(actualizarLeyendasRecepcion, 0);
    const visibles = window.repairflowPaginar('recepcion-pendientes', lista, 5, 'paginadorPendientes', () => renderizarPendientes(false));

    // Contador del menú: equipos listos (no rezagados ni resguardo).
    const totalListos = listaOrdenesRecep.filter(o =>
        esOrdenListaParaEntrega(o) && !esOrdenEntregadaRecep(o) && !esOrdenResguardo(o)
    ).length;
    const badge = document.getElementById('badgeContadorPendientes');
    if (badge) badge.textContent = totalListos;

    if (lista.length === 0) {
        tbody.innerHTML = `
            <tr><td colspan="5" style="text-align:center; color:#94a3b8; padding:20px;">
                No hay equipos en esta categoría.
            </td></tr>
        `;
        return;
    }

    tbody.innerHTML = visibles.map(orden => {
        const { total, anticipo, restante } = obtenerMontosOrden(orden);
        const dias = calcularDiasEnEspera(orden);
        const esResguardo = esOrdenResguardo(orden);
        const badgePrio = renderBadgePrioridadRecep(orden.prioridad);

        let badgeTiempo = `<span class="badge-success">${dias === 0 ? 'Listo hoy' : `${dias} día${dias === 1 ? '' : 's'}`}</span>`;
        if (dias >= 30) {
            badgeTiempo = `<span class="badge-danger"><i class="fa-solid fa-clock"></i> ${dias} días • Almacenaje</span>`;
        } else if (dias >= 15) {
            badgeTiempo = `<span class="badge-pending"><i class="fa-solid fa-bell"></i> ${dias} días • Rezagado</span>`;
        }
        const entregada = esOrdenEntregadaRecep(orden);
        if (entregada) {
            badgeTiempo = `<span class="badge-success"><i class="fa-solid fa-check"></i> ${escaparHTML(orden.estatus || 'Entregado')}</span>`;
        }

        let accion = '';
        const recordatorio = !esResguardo && !entregada
            ? `<button type="button" onclick="enviarRecordatorioWhatsApp('${escaparHTML(orden.folio)}')" class="btn-whatsapp-mini"><i class="fa-brands fa-whatsapp"></i> Enviar recordatorio</button>`
            : '';
        if (entregada) {
            accion = `<button type="button" class="btn-custom-secondary" onclick="abrirHistorialCliente('${codificarParaAttr(claveCliente(orden))}')"><i class="fa-solid fa-clock-rotate-left"></i> Ver historial</button>`;
        } else if (esResguardo) {
            accion = `<span class="badge-danger"><i class="fa-solid fa-box-archive"></i> En resguardo</span>`;
        } else {
            const textoBoton = restante > 0
                ? `<i class="fa-solid fa-hand-holding-dollar"></i> Cobrar ${formatearMoneda(restante)}`
                : '<i class="fa-solid fa-check"></i> Entregar';
            accion = `
                <div style="display:inline-flex; gap:5px; align-items:center; flex-wrap:wrap; justify-content:center;">
                    <button type="button" onclick="cobrarYEntregar('${escaparHTML(orden.folio)}')" class="btn-custom-primary"
                        style="background:#16a34a; font-size:11px; padding:5px 9px;">
                        ${textoBoton}
                    </button>
                    ${dias >= 30 ? `
                        <button type="button" onclick="abrirModalAbandono('${escaparHTML(orden.folio)}')" class="btn-abandono-mini" title="Mover a resguardo">
                            <i class="fa-solid fa-box-archive"></i> Resguardo
                        </button>
                    ` : ''}
                </div>
            `;
        }

        return `
            <tr class="order-summary-row">
                <td class="mono-text" style="font-weight:700;color:#0f172a;">#${escaparHTML(orden.folio)}</td>
                <td><strong>${escaparHTML(orden.cliente_nombre || 'Cliente')}</strong></td>
                <td>${escaparHTML(orden.equipo || '')}</td>
                <td>${badgeTiempo}</td>
                <td><button type="button" class="btn-expand-row" data-open-label="Más acciones" data-close-label="Ocultar" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i><span class="expand-label">Más acciones</span></button></td>
            </tr>
            <tr class="order-detail-row" hidden>
                <td colspan="5">
                    <div class="order-detail-grid">
                        <span><b>Prioridad:</b> ${badgePrio || 'Normal'}</span>
                        <span><b>Teléfono:</b> ${escaparHTML(orden.cliente_telefono || 'Sin teléfono')}</span>
                        <span><b>Fecha de ingreso:</b> ${escaparHTML(fechaRegistroISO(orden) || '—')}</span>
                        <span><b>Saldo pendiente:</b> ${formatearMoneda(restante)}</span>
                        <span><b>Total:</b> ${formatearMoneda(total)}</span>
                        <span><b>Anticipo:</b> ${formatearMoneda(anticipo)}</span>
                        <span><b>Falla:</b> ${escaparHTML(orden.falla || orden.diagnostico || 'Sin detalle')}</span>
                    </div>
                    <div class="order-detail-actions">${recordatorio}${accion}</div>
                </td>
            </tr>`;
    }).join('');
}

window.enviarRecordatorioWhatsApp = async function (folio) {
    const orden = listaOrdenesRecep.find(o => String(o.folio) === String(folio));
    if (!orden) return;

    const telLimpio = String(orden.cliente_telefono || '').replace(/\D/g, '');
    if (!telLimpio) {
        mostrarToastRecepcion('Sin teléfono', 'Esta orden no tiene un número de WhatsApp registrado.');
        return;
    }

    const telefonoMX = telLimpio.length === 10 ? `52${telLimpio}` : telLimpio;
    const { restante } = obtenerMontosOrden(orden);
    const dias = calcularDiasEnEspera(orden);
    const linkRastreo = `${URL_PORTAL_CLIENTE}?folio=${encodeURIComponent(orden.folio)}`;

    const avisoAlmacenaje = dias >= 30
        ? ' Te recordamos que al cumplir 30 días en espera aplica cargo por almacenaje conforme a la política de tu ticket.'
        : '';

    const mensaje = `Hola ${orden.cliente_nombre || ''}, te saludamos de *RepairFlow*. Tu equipo *${orden.equipo || ''}* (Folio *#${orden.folio}*) está listo para entrega. Tu saldo restante es de *${formatearMoneda(restante)} MXN*.${avisoAlmacenaje} Consulta el detalle de tu orden aquí: ${linkRastreo} ¡Te esperamos en recepción!`;

    const recepcionista = localStorage.getItem('userName') || 'Recepción';
    await supabaseClient
        .from('historial_orden')
        .insert([{
            folio: String(folio),
            usuario: recepcionista,
            accion: 'Recordatorio de Entrega (WhatsApp)',
            detalle: `Notificación enviada al ${orden.cliente_telefono || 'sin teléfono'} (${dias} días en espera) • Saldo restante: ${formatearMoneda(restante)}`
        }]);

    mostrarToastRecepcion('Recordatorio registrado', `Abriendo WhatsApp para ${orden.cliente_nombre || 'el cliente'} (#${folio})...`);
    window.open(`https://wa.me/${telefonoMX}?text=${encodeURIComponent(mensaje)}`, '_blank');
};

window.abrirModalAbandono = function (folio) {
    const orden = listaOrdenesRecep.find(o => String(o.folio) === String(folio));
    if (!orden) return;

    folioAbandonoActivo = String(orden.folio);
    const elFolio = document.getElementById('abandonoModalFolio');
    const elEquipo = document.getElementById('abandonoModalEquipo');
    const elCliente = document.getElementById('abandonoModalCliente');
    const notas = document.getElementById('notasAbandonoModal');

    if (elFolio) elFolio.textContent = `#${folioAbandonoActivo}`;
    if (elEquipo) elEquipo.textContent = orden.equipo || 'Equipo';
    if (elCliente) elCliente.textContent = orden.cliente_nombre || 'Cliente';
    if (notas) notas.value = '';

    const modal = document.getElementById('modalAbandonoCaja');
    if (modal) modal.style.display = 'flex';
};

window.cerrarModalAbandono = function () {
    const modal = document.getElementById('modalAbandonoCaja');
    if (modal) modal.style.display = 'none';
};

function inicializarModalAbandono() {
    const modal = document.getElementById('modalAbandonoCaja');
    const btnConfirmar = document.getElementById('btnConfirmarAbandono');

    modal?.addEventListener('click', (e) => {
        if (e.target === modal) cerrarModalAbandono();
    });

    btnConfirmar?.addEventListener('click', async () => {
        const nota = document.getElementById('notasAbandonoModal')?.value.trim();
        if (!nota) {
            mostrarToastRecepcion('Falta nota', 'Indica la evidencia de notificación y la ubicación de resguardo.');
            return;
        }

        const { error } = await supabaseClient
            .from('ordenes')
            .update({ estatus: 'Abandonado' })
            .eq('folio', folioAbandonoActivo);

        if (error) {
            mostrarToastRecepcion('Error', error.message);
            return;
        }

        const recepcionista = localStorage.getItem('userName') || 'Recepción';
        await supabaseClient
            .from('historial_orden')
            .insert([{
                folio: folioAbandonoActivo,
                usuario: recepcionista,
                accion: 'Equipo movido a Resguardo / Almacén',
                detalle: nota
            }]);

        cerrarModalAbandono();
        mostrarToastRecepcion(`Folio #${folioAbandonoActivo} en resguardo`, 'Se registró la evidencia y la ubicación del equipo.');
        await asegurarOrdenes(true);
        renderizarTodo();
    });
}

window.cobrarYEntregar = async function (folio) {
    const orden = listaOrdenesRecep.find(o => String(o.folio) === String(folio));
    if (!orden) return;

    const { total, anticipo, restante } = obtenerMontosOrden(orden);
    if (!confirm(`¿Confirmar cobro del saldo restante (${formatearMoneda(restante)}) y entrega del folio #${folio}?`)) return;

    try {
        const { error } = await supabaseClient
            .from('ordenes')
            .update({
                estatus: 'Entregado',
                anticipo: Math.max(total, anticipo)
            })
            .eq('folio', folio);

        if (error) {
            mostrarToastRecepcion('Error al entregar', error.message);
            return;
        }

        const recepcionista = localStorage.getItem('userName') || 'Recepción';
        await supabaseClient
            .from('historial_orden')
            .insert([{
                folio: String(folio),
                usuario: recepcionista,
                accion: 'Orden Entregada y Liquidada',
                detalle: `Cobro final: ${formatearMoneda(restante)} • Total liquidado: ${formatearMoneda(total)}`
            }]);

        mostrarToastRecepcion(`¡Folio #${folio} entregado!`, `Saldo liquidado: ${formatearMoneda(restante)}`);
        await asegurarOrdenes(true);
        renderizarTodo();
    } catch (err) {
        console.error('Error al entregar equipo:', err);
        mostrarToastRecepcion('Error', 'No se pudo completar la entrega.');
    }
};

// =========================================================
// SALDOS Y ABONOS
// =========================================================
// Órdenes que cumplen estado del saldo y fecha de ingreso (base de la tabla y de la lista cliente/equipo)
function ordenesSaldosBase() {
    const filtro = document.getElementById('filtroEstadoSaldo')?.value || 'todos';
    const { desde, hasta } = window.RFFechaPop?.rango(document.getElementById('popFechaSaldos')) || { desde: '', hasta: '' };
    return listaOrdenesRecep.filter(o => {
        const { restante } = obtenerMontosOrden(o);
        if (filtro === 'pendiente' && restante <= 0) return false;
        if (filtro === 'liquidado' && restante > 0) return false;
        if (desde || hasta) {
            const fecha = fechaRegistroISO(o);
            if (!fecha || (desde && fecha < desde) || (hasta && fecha > hasta)) return false;
        }
        return true;
    });
}

function ordenesSaldosFiltradas() {
    // Folio: solo los que empiezan con lo escrito (sin "#" ni espacios)
    const folio = normalizarTexto(document.getElementById('saldosFolio')?.value || '').replace(/[#\s]/g, '');
    // Cliente o equipo: lo elegido en la lista llega como "Cliente · Equipo"; cada parte debe coincidir
    const partes = normalizarTexto(document.getElementById('buscadorSaldosOrden')?.value || '').split('·').map(p => p.trim()).filter(Boolean);
    return ordenesSaldosBase().filter(o => {
        if (folio && !normalizarTexto(o.folio).replace(/[#\s]/g, '').startsWith(folio)) return false;
        if (partes.length) {
            const texto = normalizarTexto([o.cliente_nombre, o.equipo].join(' '));
            if (!partes.every(p => texto.includes(p))) return false;
        }
        return true;
    }).sort((a, b) => String(fechaRegistroISO(b)).localeCompare(String(fechaRegistroISO(a)))
        || String(b.folio).localeCompare(String(a.folio), 'es', { numeric: true }));
}

function etiquetaPeriodoSaldos() {
    const sel = document.getElementById('filtroPeriodoSaldos');
    if (sel?.value === 'todo') return 'Todo el historial';
    return sel?.selectedOptions[0]?.textContent || 'Este mes';
}

function renderizarControlSaldos(reiniciarVista = true) {
    const tbody = document.getElementById('tablaControlSaldos');
    if (!tbody) return;
    if (reiniciarVista) window.repairflowResetPagina('recepcion-saldos');
    const filtradas = ordenesSaldosFiltradas();

    let sumaTotal = 0;
    let sumaAnticipo = 0;
    let sumaRestante = 0;

    filtradas.forEach(o => {
        const { total, anticipo, restante } = obtenerMontosOrden(o);
        sumaTotal += total;
        sumaAnticipo += anticipo;
        sumaRestante += restante;
    });

    const elTotal = document.getElementById('kpiSaldosTotal');
    const elAnticipo = document.getElementById('kpiSaldosAnticipo');
    const elRestante = document.getElementById('kpiSaldosRestante');
    if (elTotal) elTotal.textContent = formatearMoneda(sumaTotal);
    if (elAnticipo) elAnticipo.textContent = formatearMoneda(sumaAnticipo);
    if (elRestante) elRestante.textContent = formatearMoneda(sumaRestante);

    if (filtradas.length === 0) {
        document.getElementById('paginadorSaldosRecepcion')?.replaceChildren();
        tbody.innerHTML = `
            <tr><td colspan="5" style="text-align:center; color:#94a3b8; padding:20px;">
                No se encontraron órdenes que coincidan con la búsqueda.
            </td></tr>
        `;
        return;
    }

    const visibles = window.repairflowPaginar('recepcion-saldos', filtradas, 5, 'paginadorSaldosRecepcion', () => renderizarControlSaldos(false));
    tbody.innerHTML = visibles.map(o => {
        const { total, anticipo, restante } = obtenerMontosOrden(o);
        const liquidado = restante <= 0;
        const badgePrio = renderBadgePrioridadRecep(o.prioridad);

        return `
            <tr class="order-summary-row">
                <td class="mono-text" style="font-weight:700;color:#059669;">#${escaparHTML(o.folio)}</td>
                <td><strong>${escaparHTML(o.cliente_nombre || 'Cliente')}</strong><small class="table-secondary-line">${escaparHTML(o.equipo || 'Equipo')}</small></td>
                <td>${window.repairflowOrdenVencida?.(o) ? window.repairflowChipVencida(o) : `<span class="${liquidado ? 'badge-success' : 'badge-pending'}">${escaparHTML(o.estatus || 'Recibido')}</span>`}</td>
                <td class="mono-text" style="font-weight:800;color:${liquidado ? '#16a34a' : '#d97706'};">${formatearMoneda(restante)}</td>
                <td><button type="button" class="btn-expand-row" data-open-label="Más acciones" data-close-label="Ocultar" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i><span class="expand-label">Más acciones</span></button></td>
            </tr>
            <tr class="order-detail-row" hidden>
                <td colspan="5"><div class="order-detail-grid">
                    <span><b>Teléfono:</b> ${escaparHTML(o.cliente_telefono || '—')}</span>
                    <span><b>Prioridad:</b> ${badgePrio || 'Normal'}</span>
                    <span><b>Método de pago:</b> ${escaparHTML(o.metodo_pago || 'Efectivo')}</span>
                    <span><b>Total:</b> ${formatearMoneda(total)}</span>
                    <span><b>Abonado:</b> ${formatearMoneda(anticipo)}</span>
                    <span><b>Restante:</b> ${formatearMoneda(restante)}</span>
                </div>
                <div class="order-detail-actions">${liquidado
                    ? '<span class="badge-success"><i class="fa-solid fa-check-double"></i> Liquidado</span>'
                    : `<button type="button" onclick="abrirModalAbono('${escaparHTML(o.folio)}')" class="btn-custom-secondary"><i class="fa-solid fa-plus"></i> Registrar abono</button>`}
                </div></td>
            </tr>`;
    }).join('');
}

function specSaldosRecepcion() {
    const lista = ordenesSaldosFiltradas();
    const filtro = (id, vacio) => window.RFReporte.textoFiltro(id, vacio);
    const filas = lista.map(o => {
        const { total, anticipo, restante } = obtenerMontosOrden(o);
        return [fechaRegistroISO(o), `#${o.folio || ''}`, o.cliente_nombre || 'Cliente', o.cliente_telefono || '', o.equipo || '',
            o.estatus || 'Recibido', o.metodo_pago || 'Efectivo', restante > 0 ? 'Pendiente' : 'Liquidado', total, anticipo, restante];
    });
    const suma = i => filas.reduce((s, f) => s + (Number(f[i]) || 0), 0);
    return {
        titulo: 'Reporte de saldos y abonos',
        descripcion: 'Estado de cuenta de las órdenes según la búsqueda, el estado y el periodo de la pantalla Saldos.',
        archivo: 'RepairFlow_Saldos',
        filtros: [
            ['Folio (empieza con)', filtro('saldosFolio', 'Todos')],
            ['Cliente / equipo', filtro('buscadorSaldosOrden', 'Todos')],
            ['Fecha de ingreso', etiquetaPeriodoSaldos()],
            ['Estado', filtro('filtroEstadoSaldo')]
        ],
        resumen: [
            { etiqueta: 'Órdenes', valor: filas.length, tipo: 'numero' },
            { etiqueta: 'Total cotizado', valor: suma(8), tipo: 'moneda' },
            { etiqueta: 'Total abonado', valor: suma(9), tipo: 'moneda' },
            { etiqueta: 'Saldo por cobrar', valor: suma(10), tipo: 'moneda' },
            { etiqueta: 'Con saldo pendiente', valor: filas.filter(f => f[10] > 0).length, tipo: 'numero' },
            { etiqueta: '% cobrado', valor: suma(8) ? suma(9) / suma(8) : 0, tipo: 'porcentaje' }
        ],
        columnas: [
            { titulo: 'Fecha', tipo: 'fecha', ancho: 12 },
            { titulo: 'Folio', tipo: 'texto', ancho: 11 },
            { titulo: 'Cliente', tipo: 'texto', ancho: 26 },
            { titulo: 'Teléfono', tipo: 'texto', ancho: 15, pdf: false },
            { titulo: 'Equipo', tipo: 'texto', ancho: 22 },
            { titulo: 'Estatus', tipo: 'texto', ancho: 16 },
            { titulo: 'Método de pago', tipo: 'texto', ancho: 15, pdf: false },
            { titulo: 'Situación', tipo: 'texto', ancho: 12 },
            { titulo: 'Total', tipo: 'moneda', ancho: 14, total: true },
            { titulo: 'Abonado', tipo: 'moneda', ancho: 14, total: true },
            { titulo: 'Restante', tipo: 'moneda', ancho: 14, total: true }
        ],
        filas,
        agruparPor: 7
    };
}

function exportarSaldosRecepcion() { generarReporteRecepcion('excel', specSaldosRecepcion(), 'orden(es)'); }
function imprimirSaldosRecepcion() { generarReporteRecepcion('pdf', specSaldosRecepcion()); }

window.abrirModalAbono = function (folio) {
    const orden = listaOrdenesRecep.find(o => String(o.folio) === String(folio));
    if (!orden) return;

    const { total, anticipo, restante } = obtenerMontosOrden(orden);
    ordenAbonoActiva = {
        folio: String(orden.folio),
        cliente: orden.cliente_nombre || 'Cliente',
        total,
        anticipoActual: anticipo,
        metodo: orden.metodo_pago || 'Efectivo'
    };

    document.getElementById('abonoModalFolio').textContent = `#${ordenAbonoActiva.folio}`;
    document.getElementById('abonoModalCliente').textContent = ordenAbonoActiva.cliente;
    document.getElementById('abonoModalTotal').textContent = formatearMoneda(total);
    document.getElementById('abonoModalActual').textContent = formatearMoneda(anticipo);
    document.getElementById('abonoModalRestante').textContent = formatearMoneda(restante);

    const mitad = +(restante / 2).toFixed(2);
    const btnLiquidar = document.getElementById('btnChipLiquidar');
    const btnMitad = document.getElementById('btnChipMitad');

    if (btnLiquidar) {
        btnLiquidar.innerHTML = `<i class="fa-solid fa-check-double"></i> Liquidar todo (${formatearMoneda(restante)})`;
        btnLiquidar.onclick = () => {
            document.getElementById('inputMontoAbonoModal').value = restante.toFixed(2);
            actualizarVistaPreviaAbono();
        };
    }

    if (btnMitad) {
        btnMitad.textContent = `50% (${formatearMoneda(mitad)})`;
        btnMitad.onclick = () => {
            document.getElementById('inputMontoAbonoModal').value = mitad.toFixed(2);
            actualizarVistaPreviaAbono();
        };
    }

    const inputMonto = document.getElementById('inputMontoAbonoModal');
    if (inputMonto) {
        inputMonto.max = restante.toFixed(2);
        inputMonto.value = restante.toFixed(2);
    }

    seleccionarMetodoAbono(ordenAbonoActiva.metodo);
    actualizarVistaPreviaAbono();

    const modal = document.getElementById('modalAbonoCaja');
    if (modal) modal.style.display = 'flex';
    setTimeout(() => inputMonto?.select(), 60);
};

window.cerrarModalAbono = function () {
    const modal = document.getElementById('modalAbonoCaja');
    if (modal) modal.style.display = 'none';
};

window.seleccionarMetodoAbono = function (metodo) {
    ordenAbonoActiva.metodo = metodo;
    document.querySelectorAll('.metodo-pill-btn').forEach(btn => {
        btn.classList.toggle('selected', btn.dataset.metodo === metodo);
    });
};

function actualizarVistaPreviaAbono() {
    const inputMonto = document.getElementById('inputMontoAbonoModal');
    const previewEl = document.getElementById('previewNuevoRestante');
    if (!inputMonto || !previewEl) return;

    const abono = Math.max(0, parseFloat(inputMonto.value) || 0);
    const restanteActual = Math.max(0, ordenAbonoActiva.total - ordenAbonoActiva.anticipoActual);
    const nuevoRestante = Math.max(0, restanteActual - abono);

    previewEl.textContent = formatearMoneda(nuevoRestante);
    previewEl.style.color = nuevoRestante === 0 ? '#059669' : '#d97706';
}

function inicializarModalAbono() {
    const modal = document.getElementById('modalAbonoCaja');
    const inputMonto = document.getElementById('inputMontoAbonoModal');
    const formAbono = document.getElementById('formRegistrarAbonoModal');

    modal?.addEventListener('click', (e) => {
        if (e.target === modal) cerrarModalAbono();
    });

    inputMonto?.addEventListener('input', actualizarVistaPreviaAbono);

    formAbono?.addEventListener('submit', async (e) => {
        e.preventDefault();

        const montoAbono = parseFloat(inputMonto.value);
        const restanteActual = Math.max(0, ordenAbonoActiva.total - ordenAbonoActiva.anticipoActual);

        if (isNaN(montoAbono) || montoAbono <= 0) {
            mostrarToastRecepcion('Monto inválido', 'Ingresa una cantidad mayor a $0.00.');
            return;
        }

        if (montoAbono > restanteActual + 0.009) {
            mostrarToastRecepcion('Monto excedido', `El saldo restante es ${formatearMoneda(restanteActual)}.`);
            return;
        }

        const montoAplicado = Math.min(restanteActual, montoAbono);
        const nuevoAnticipo = +(ordenAbonoActiva.anticipoActual + montoAplicado).toFixed(2);
        const nuevoRestante = Math.max(0, +(ordenAbonoActiva.total - nuevoAnticipo).toFixed(2));

        const { error } = await supabaseClient
            .from('ordenes')
            .update({
                anticipo: nuevoAnticipo,
                metodo_pago: ordenAbonoActiva.metodo
            })
            .eq('folio', ordenAbonoActiva.folio);

        if (error) {
            mostrarToastRecepcion('Error al guardar', error.message);
            return;
        }

        const recepcionista = localStorage.getItem('userName') || 'Recepción';
        await supabaseClient
            .from('historial_orden')
            .insert([{
                folio: ordenAbonoActiva.folio,
                usuario: recepcionista,
                accion: 'Abono registrado',
                detalle: `Abono: ${formatearMoneda(montoAplicado)} (${ordenAbonoActiva.metodo}) • Acumulado: ${formatearMoneda(nuevoAnticipo)} • Resta: ${formatearMoneda(nuevoRestante)}`
            }]);

        const idx = listaOrdenesRecep.findIndex(o => String(o.folio) === ordenAbonoActiva.folio);
        if (idx >= 0) {
            listaOrdenesRecep[idx].anticipo = nuevoAnticipo;
            listaOrdenesRecep[idx].metodo_pago = ordenAbonoActiva.metodo;
        }

        cerrarModalAbono();
        mostrarToastRecepcion(
            `¡Abono de ${formatearMoneda(montoAplicado)} registrado!`,
            `Folio #${ordenAbonoActiva.folio} • Acumulado: ${formatearMoneda(nuevoAnticipo)} • Resta: ${formatearMoneda(nuevoRestante)}`
        );

        renderizarTodo();
    });
}

// =========================================================
// CLIENTES E HISTORIAL
// =========================================================
let mapaClientes = {};

function claveCliente(orden) {
    const nombre = normalizarTexto(orden.cliente_nombre || 'cliente');
    const tel = String(orden.cliente_telefono || '').replace(/\D/g, '');
    return `${nombre}|${tel}`;
}

function construirClientes() {
    const mapa = {};

    listaOrdenesRecep.forEach(orden => {
        const clave = claveCliente(orden);
        if (!mapa[clave]) {
            mapa[clave] = {
                clave,
                nombre: orden.cliente_nombre || 'Cliente',
                telefono: orden.cliente_telefono || '',
                correo: orden.cliente_correo || '',
                visitas: 0,
                ultima: '',
                saldo: 0,
                ordenes: []
            };
        }

        const grupo = mapa[clave];
        grupo.visitas += 1;
        grupo.ordenes.push(orden);

        if (orden.cliente_correo && !grupo.correo) grupo.correo = orden.cliente_correo;

        const fecha = fechaRegistroISO(orden);
        if (fecha && fecha > grupo.ultima) grupo.ultima = fecha;

        if (!esOrdenEntregadaRecep(orden)) {
            grupo.saldo += obtenerMontosOrden(orden).restante;
        }
    });

    Object.values(mapa).forEach(grupo => {
        grupo.ordenes.sort((a, b) => {
            const fA = fechaRegistroISO(a);
            const fB = fechaRegistroISO(b);
            if (fA !== fB) return fB.localeCompare(fA);
            return Number(b.id || 0) - Number(a.id || 0);
        });
    });

    mapaClientes = mapa;
    return Object.values(mapa).sort((a, b) => {
        if (a.ultima !== b.ultima) return (b.ultima || '').localeCompare(a.ultima || '');
        return a.nombre.localeCompare(b.nombre, 'es');
    });
}

// Clientes que cumplen tipo (saldo / recurrentes) y fecha de visita (vinieron al menos una vez en el periodo)
function clientesBaseRecep() {
    const tipo = document.getElementById('filtroClientesRecep')?.value || '';
    const { desde, hasta } = window.RFFechaPop?.rango(document.getElementById('popFechaClientesRecep')) || { desde: '', hasta: '' };
    return construirClientes().filter(c => {
        if (tipo === 'saldo' && !(c.saldo > 0)) return false;
        if (tipo === 'recurrentes' && c.visitas < 2) return false;
        if (desde || hasta) {
            return c.ordenes.some(o => {
                const f = fechaRegistroISO(o);
                return f && (!desde || f >= desde) && (!hasta || f <= hasta);
            });
        }
        return true;
    });
}

// Más el buscador: nombre, o teléfono por sus dígitos
function clientesFiltradosRecep() {
    const busqueda = normalizarTexto(document.getElementById('buscadorClientes')?.value || '');
    let clientes = clientesBaseRecep();
    if (busqueda) {
        const digitos = busqueda.replace(/\D/g, '');
        clientes = clientes.filter(c => normalizarTexto(c.nombre).includes(busqueda)
            || (digitos.length >= 3 && String(c.telefono).replace(/\D/g, '').includes(digitos)));
    }
    return clientes;
}

// Visitas (órdenes) de un cliente dentro de la fecha elegida; sin fecha = todas
function visitasEnPeriodoRecep(c) {
    const { desde, hasta } = window.RFFechaPop?.rango(document.getElementById('popFechaClientesRecep')) || { desde: '', hasta: '' };
    if (!desde && !hasta) return c.ordenes.length;
    return c.ordenes.filter(o => { const f = fechaRegistroISO(o); return f && (!desde || f >= desde) && (!hasta || f <= hasta); }).length;
}

// Métricas del panel lateral según los filtros (mismas que el reporte)
function actualizarMetricasClientesRecep(lista) {
    const poner = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    poner('kpiClientesTotal', String(lista.length));
    poner('kpiClientesSaldo', formatearMoneda(lista.reduce((s, c) => s + (c.saldo > 0 ? c.saldo : 0), 0)));
    poner('kpiClientesConSaldo', String(lista.filter(c => c.saldo > 0).length));
    poner('kpiClientesVisitas', String(lista.reduce((s, c) => s + visitasEnPeriodoRecep(c), 0)));
}

function specClientesRecepcion() {
    const lista = clientesFiltradosRecep();
    const filtro = (id, vacio) => window.RFReporte.textoFiltro(id, vacio);
    const filas = lista.map(c => [c.nombre, c.telefono || '', c.correo || '', visitasEnPeriodoRecep(c), c.visitas, c.ultima || '', c.saldo > 0 ? c.saldo : 0]);
    const suma = i => filas.reduce((s, f) => s + (Number(f[i]) || 0), 0);
    return {
        titulo: 'Reporte de clientes',
        descripcion: 'Clientes, visitas y saldo pendiente según los filtros de la pantalla Clientes.',
        archivo: 'RepairFlow_Clientes',
        filtros: [
            ['Nombre o teléfono', filtro('buscadorClientes', 'Todos')],
            ['Fecha de visita', document.querySelector('#popFechaClientesRecep .rf-pop-label')?.textContent || 'Todo el historial'],
            ['Clientes', filtro('filtroClientesRecep')]
        ],
        resumen: [
            { etiqueta: 'Clientes', valor: filas.length, tipo: 'numero' },
            { etiqueta: 'Saldo pendiente', valor: suma(6), tipo: 'moneda' },
            { etiqueta: 'Con saldo', valor: filas.filter(f => f[6] > 0).length, tipo: 'numero' },
            { etiqueta: 'Visitas en el periodo', valor: suma(3), tipo: 'numero' }
        ],
        columnas: [
            { titulo: 'Cliente', tipo: 'texto', ancho: 28 },
            { titulo: 'Teléfono', tipo: 'texto', ancho: 15 },
            { titulo: 'Correo', tipo: 'texto', ancho: 28, pdf: false },
            { titulo: 'Visitas en el periodo', tipo: 'numero', ancho: 12 },
            { titulo: 'Visitas totales', tipo: 'numero', ancho: 12 },
            { titulo: 'Última visita', tipo: 'fecha', ancho: 14 },
            { titulo: 'Saldo pendiente', tipo: 'moneda', ancho: 15, total: true }
        ],
        filas
    };
}

function renderizarClientes(reiniciarVista = true) {
    const tbody = document.getElementById('tablaClientes');
    if (!tbody) return;
    if (reiniciarVista) window.repairflowResetPagina('recepcion-clientes');

    let clientes = clientesFiltradosRecep();
    actualizarMetricasClientesRecep(clientes);
    setTimeout(actualizarLeyendasRecepcion, 0);

    if (clientes.length === 0) {
        document.getElementById('paginadorClientesRecepcion')?.replaceChildren();
        tbody.innerHTML = `
            <tr><td colspan="6" style="text-align:center; color:#94a3b8; padding:20px;">
                No se encontraron clientes con esos filtros.
            </td></tr>
        `;
        return;
    }

    const visibles = window.repairflowPaginar('recepcion-clientes', clientes, 5, 'paginadorClientesRecepcion', () => renderizarClientes(false));
    tbody.innerHTML = visibles.map(c => {
        const ultima = c.ultima ? new Date(`${c.ultima}T12:00:00`).toLocaleDateString('es-MX', { dateStyle: 'medium' }) : '—';
        return `
            <tr>
                <td><strong>${escaparHTML(c.nombre)}</strong></td>
                <td class="mono-text">${escaparHTML(c.telefono || '—')}</td>
                <td style="text-align:center;">${c.visitas}</td>
                <td>${ultima}</td>
                <td class="mono-text" style="text-align:right;${c.saldo > 0 ? 'color:#b45309;font-weight:700;' : 'color:#64748b;'}">${formatearMoneda(c.saldo)}</td>
                <td style="text-align:center;">
                    <button type="button" class="btn-custom-secondary" style="font-size:0.72rem; padding:5px 9px;"
                        onclick="abrirHistorialCliente('${codificarParaAttr(c.clave)}')">
                        <i class="fa-solid fa-clock-rotate-left"></i> Historial
                    </button>
                </td>
            </tr>
        `;
    }).join('');
}

window.abrirHistorialCliente = function (claveCodificada) {
    let clave = claveCodificada;
    try {
        clave = decodeURIComponent(claveCodificada);
    } catch (e) {
        // Clave sin codificar.
    }

    const grupo = mapaClientes[clave];
    if (!grupo) return;

    clienteHistorialActual = grupo;

    const titulo = document.getElementById('tituloHistorialCliente');
    if (titulo) titulo.textContent = `${grupo.nombre} • ${grupo.telefono || 'sin teléfono'}`;
    const resumenHistorial = document.getElementById('resumenHistorialCliente');
    if (resumenHistorial) {
        const ultimaVisita = grupo.ultima
            ? new Date(`${grupo.ultima}T12:00:00`).toLocaleDateString('es-MX', { dateStyle: 'medium' })
            : '—';
        resumenHistorial.textContent = `${grupo.visitas} visita(s) · Última visita: ${ultimaVisita} · Saldo pendiente: ${formatearMoneda(grupo.saldo)}`;
    }

    const tbody = document.getElementById('cuerpoHistorialCliente');
    if (tbody) {
        tbody.innerHTML = grupo.ordenes.map(o => {
            const fecha = fechaRegistroISO(o);
            const fechaTxt = fecha
                ? new Date(`${fecha}T12:00:00`).toLocaleDateString('es-MX', { dateStyle: 'short' })
                : '—';
            return `
                <tr>
                    <td class="mono-text">${fechaTxt}</td>
                    <td class="mono-text" style="font-weight:700; color:#059669;">#${escaparHTML(o.folio)}</td>
                    <td>${escaparHTML(o.equipo || '')}</td>
                    <td style="max-width:190px;">${escaparHTML(o.falla || o.diagnostico || '')}</td>
                    <td>${window.repairflowOrdenVencida?.(o) ? window.repairflowChipVencida(o) : `<span class="badge-pending">${escaparHTML(o.estatus || 'Recibido')}</span>`}</td>
                    <td class="mono-text" style="text-align:right; font-weight:700;">${formatearMoneda(o.costo)}</td>
                </tr>
            `;
        }).join('') || '<tr><td colspan="6" style="text-align:center; padding:10px;">Sin visitas registradas.</td></tr>';
    }

    const btnReingreso = document.getElementById('btnReingresoHistorial');
    if (btnReingreso) btnReingreso.disabled = grupo.ordenes.length === 0;

    const modal = document.getElementById('modalHistorialCliente');
    if (modal) modal.style.display = 'flex';
};

window.cerrarHistorialCliente = function () {
    const modal = document.getElementById('modalHistorialCliente');
    if (modal) modal.style.display = 'none';
};

function inicializarModalHistorial() {
    const modal = document.getElementById('modalHistorialCliente');
    const btnReingreso = document.getElementById('btnReingresoHistorial');

    modal?.addEventListener('click', (e) => {
        if (e.target === modal) cerrarHistorialCliente();
    });

    btnReingreso?.addEventListener('click', () => {
        if (!clienteHistorialActual || clienteHistorialActual.ordenes.length === 0) return;
        const fuente = clienteHistorialActual.ordenes[0];
        cerrarHistorialCliente();
        precargarReingreso(fuente);
    });
}

function precargarReingreso(fuente) {
    const form = document.getElementById('form-nueva-recepcion');
    if (form && !form.checkValidity()) {
        // No bloquea; solo nos aseguramos de que exista el formulario.
    }

    reingresoActivo = String(fuente.folio);

    const setValor = (id, valor) => {
        const el = document.getElementById(id);
        if (el) el.value = valor == null ? '' : valor;
    };

    setValor('cliente-nombre', fuente.cliente_nombre || '');
    setValor('cliente-telefono', fuente.cliente_telefono || '');
    setValor('cliente-correo', fuente.cliente_correo || '');
    setValor('tipo-dispositivo', fuente.tipo_dispositivo || '');
    setValor('equipo-marca', fuente.equipo || '');
    setValor('equipo-serie', fuente.serie_imei || '');
    setValor('equipo-pass', fuente.password_patron || '');
    setValor('falla-reportada', fuente.falla ? `Reingreso: ${fuente.falla}` : '');
    // Solo la referencia: el estado físico de hoy lo escribe recepción (el anterior queda en el historial)
    setValor('observaciones', `Reingreso del folio #${fuente.folio}. `);
    setValor('prioridad-orden', 'garantia');
    setValor('costo-estimado', '0');
    setValor('anticipo', '0');
    setValor('metodo-pago', 'Efectivo');
    setValor('tecnico-asignado', '');
    setValor('fecha-cita', '');
    setValor('hora-cita', '');
    setValor('hora-fin-cita', '');
    const resumenAgenda = document.getElementById('agendaSeleccionResumen');
    if (resumenAgenda) resumenAgenda.textContent = 'Selecciona ingeniero y horario disponible.';

    const aviso = document.getElementById('avisoReingreso');
    const texto = document.getElementById('reingresoFolioTexto');
    const btnCancelar = document.getElementById('btnCancelarReingreso');

    if (texto) texto.textContent = `#${fuente.folio}`;
    if (aviso) aviso.style.display = 'block';
    if (btnCancelar) btnCancelar.style.display = 'inline-flex';

    if (typeof cambiarPestanaRecepcion === 'function') {
        cambiarPestanaRecepcion('tab-recepcion');
    }

    const inputFalla = document.getElementById('falla-reportada');
    inputFalla?.focus();
    inputFalla?.select?.();

    mostrarToastRecepcion('Reingreso precargado', `Datos del folio #${fuente.folio}. Ajusta la falla y guarda como nueva orden.`);
}

function ocultarAvisoReingreso() {
    const aviso = document.getElementById('avisoReingreso');
    const btnCancelar = document.getElementById('btnCancelarReingreso');
    if (aviso) aviso.style.display = 'none';
    if (btnCancelar) btnCancelar.style.display = 'none';
}

function cancelarReingreso() {
    reingresoActivo = null;
    ocultarAvisoReingreso();
    const form = document.getElementById('form-nueva-recepcion');
    if (form) {
        form.reset();
        setTimeout(restaurarValoresFormulario, 0);
    }
    mostrarToastRecepcion('Reingreso cancelado', 'El formulario quedó listo para una recepción normal.');
}

// =========================================================
// NUEVA RECEPCIÓN + TICKET
// =========================================================
function hayChoqueAgenda(tecnico, fechaISO, horaInicio, horaFin, idExcluir) {
    if (!tecnico) return null;
    const ini = horaAMinutosRecep(horaInicio);
    const fin = horaAMinutosRecep(horaFin);
    if (ini === null || fin === null) return null;

    return listaOrdenesRecep.find(o => {
        if (idExcluir && String(o.id) === String(idExcluir)) return false;
        if (!o.tecnico || !normalizarTexto(o.tecnico).includes(normalizarTexto(tecnico))) return false;
        if (fechaOrdenISO(o) !== fechaISO) return false;
        if (esOrdenEntregadaRecep(o) || esOrdenResguardo(o) || window.repairflowEstadoCancelado?.(o.estatus)) return false;
        if (!o.hora_cita) return false;

        const oIni = horaAMinutosRecep(o.hora_cita);
        const oFin = o.hora_fin ? horaAMinutosRecep(o.hora_fin) : (oIni + 60);
        return ini < oFin && fin > oIni;
    }) || null;
}

function inicializarFormulario() {
    const form = document.getElementById('form-nueva-recepcion');
    if (!form) return;

    form.addEventListener('submit', async (e) => {
        e.preventDefault();

        const tecnicoSeleccionado = document.getElementById('tecnico-asignado')?.value || '';
        const hoyLocal = formatearFechaLocalISORecep(new Date());
        const fechaCita = document.getElementById('fecha-cita')?.value || '';
        const horaCita = document.getElementById('hora-cita')?.value || '';
        const horaFin = document.getElementById('hora-fin-cita')?.value || '';
        const metodoPago = document.getElementById('metodo-pago')?.value || 'Efectivo';
        const prioridadOrden = document.getElementById('prioridad-orden')?.value || 'normal';

        if (!tecnicoSeleccionado || !fechaCita || !horaCita || !horaFin) {
            mostrarToastRecepcion('Selecciona una cita', 'Consulta el calendario y elige un ingeniero con un horario disponible.');
            abrirSelectorAgendaRecepcion();
            return;
        }

        if ((horaAMinutosRecep(horaFin) || 0) <= (horaAMinutosRecep(horaCita) || 0)) {
            mostrarToastRecepcion('Horario inválido', 'La hora de fin debe ser mayor a la hora de inicio.');
            return;
        }

        if (tecnicoSeleccionado) {
            // Revisar contra lo más reciente: el ingeniero pudo mover su horario hace un momento
            await asegurarOrdenes(true);
            const choque = hayChoqueAgenda(tecnicoSeleccionado, fechaCita, horaCita, horaFin);
            if (choque) {
                mostrarToastRecepcion('Horario ocupado', `${tecnicoSeleccionado} tiene el folio #${choque.folio} en ese bloque. Elige otro horario.`);
                abrirSelectorAgendaRecepcion();
                return;
            }
        }

        const nuevoFolio = String(Math.floor(100000 + Math.random() * 900000));
        const costoVal = parseFloat(document.getElementById('costo-estimado')?.value) || 0;
        const anticipoVal = parseFloat(document.getElementById('anticipo')?.value) || 0;
        const restanteVal = Math.max(0, costoVal - anticipoVal);
        const folioOrigen = reingresoActivo;

        const nuevaOrden = {
            folio: nuevoFolio,
            cliente_nombre: document.getElementById('cliente-nombre')?.value.trim() || '',
            cliente_telefono: document.getElementById('cliente-telefono')?.value.trim() || '',
            cliente_correo: document.getElementById('cliente-correo')?.value.trim() || '',
            tipo_dispositivo: document.getElementById('tipo-dispositivo')?.value || '',
            equipo: document.getElementById('equipo-marca')?.value.trim() || '',
            serie_imei: document.getElementById('equipo-serie')?.value.trim() || '',
            password_patron: document.getElementById('equipo-pass')?.value.trim() || '',
            falla: document.getElementById('falla-reportada')?.value.trim() || '',
            diagnostico: document.getElementById('observaciones')?.value.trim() || '',
            prioridad: prioridadOrden,
            costo: costoVal,
            anticipo: anticipoVal,
            metodo_pago: metodoPago,
            tecnico: tecnicoSeleccionado,
            fecha_cita: fechaCita,
            hora_cita: horaCita,
            hora_fin: horaFin,
            estatus: 'Recibido',
            etapa_index: 0,
            fecha: hoyLocal
        };

        try {
            let { error } = await supabaseClient.from('ordenes').insert([nuevaOrden]);

            // Respaldo si la columna hora_fin aún no existe en la base de datos.
            if (error && /hora_fin|column .* does not exist/i.test(error.message || '')) {
                const sinHoraFin = { ...nuevaOrden };
                delete sinHoraFin.hora_fin;
                const reintento = await supabaseClient.from('ordenes').insert([sinHoraFin]);
                error = reintento.error;
            }

            if (error) throw error;

            const etiquetaPrioridad = prioridadOrden === 'urgente'
                ? ' • PRIORIDAD URGENTE'
                : (prioridadOrden === 'garantia' ? ' • GARANTÍA / REINGRESO' : '');

            const recepcionista = localStorage.getItem('userName') || 'Recepción';
            await supabaseClient
                .from('historial_orden')
                .insert([{
                    folio: nuevoFolio,
                    usuario: recepcionista,
                    accion: folioOrigen ? 'Reingreso recepcionado' : 'Orden recepcionada',
                    detalle: `${nuevaOrden.tipo_dispositivo} ${nuevaOrden.equipo}${etiquetaPrioridad} • Total: ${formatearMoneda(costoVal)} • Anticipo: ${formatearMoneda(anticipoVal)} • Resta: ${formatearMoneda(restanteVal)} (${metodoPago})${folioOrigen ? ` • Reingreso del folio #${folioOrigen}` : ''}`
                }]);

            llenarTicket({
                folio: nuevoFolio,
                cliente: nuevaOrden.cliente_nombre,
                telefono: nuevaOrden.cliente_telefono,
                equipo: `${nuevaOrden.tipo_dispositivo} ${nuevaOrden.equipo}`.trim(),
                serie: nuevaOrden.serie_imei,
                falla: nuevaOrden.falla,
                observaciones: nuevaOrden.diagnostico,
                fechaCita,
                horaCita,
                horaFin,
                costo: costoVal,
                anticipo: anticipoVal,
                restante: restanteVal,
                metodo: metodoPago,
                prioridad: prioridadOrden
            });

            form.reset();
            reingresoActivo = null;
            ocultarAvisoReingreso();

            const modalTicket = document.getElementById('modalTicket');
            if (modalTicket) modalTicket.style.display = 'flex';

            await asegurarOrdenes(true);
            renderizarTodo();
        } catch (err) {
            console.error('Error al registrar la recepción:', err);
            mostrarToastRecepcion('Error al registrar', err.message || 'Verifica los datos e intenta de nuevo.');
        }
    });
}

function llenarTicket(datos) {
    const setTexto = (id, valor) => {
        const el = document.getElementById(id);
        if (el) el.textContent = valor;
    };

    setTexto('ticketFolio', `#${datos.folio}`);
    setTexto('ticketFecha', new Date().toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }));
    setTexto('ticketCliente', datos.cliente);
    setTexto('ticketTelefono', datos.telefono);
    setTexto('ticketEquipo', datos.equipo);
    setTexto('ticketFalla', datos.falla);
    setTexto('ticketCita', `${datos.fechaCita} de ${datos.horaCita} a ${datos.horaFin}`);
    setTexto('ticketCosto', Number(datos.costo).toFixed(2));
    setTexto('ticketMetodo', datos.metodo);
    setTexto('ticketAnticipo', Number(datos.anticipo).toFixed(2));
    setTexto('ticketRestante', Number(datos.restante).toFixed(2));

    const badge = document.getElementById('ticketPrioridadBadge');
    if (badge) {
        if (datos.prioridad === 'urgente') {
            badge.style.display = 'inline-block';
            badge.textContent = 'SERVICIO URGENTE';
        } else if (datos.prioridad === 'garantia') {
            badge.style.display = 'inline-block';
            badge.textContent = 'SERVICIO DE GARANTÍA / REINGRESO';
        } else {
            badge.style.display = 'none';
        }
    }

    const rowSerie = document.getElementById('rowTicketSerie');
    if (rowSerie) {
        rowSerie.style.display = datos.serie ? 'block' : 'none';
        if (datos.serie) setTexto('ticketSerie', datos.serie);
    }

    const rowObs = document.getElementById('rowTicketObs');
    if (rowObs) {
        rowObs.style.display = datos.observaciones ? 'block' : 'none';
        if (datos.observaciones) setTexto('ticketObservaciones', datos.observaciones);
    }

    const qrImg = document.getElementById('ticketQrImg');
    if (qrImg) {
        const url = `${URL_PORTAL_CLIENTE}?folio=${encodeURIComponent(datos.folio)}`;
        qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${encodeURIComponent(url)}`;
    }

    setTexto('talonFolio', `#${datos.folio}`);
    setTexto('talonPrioridad', String(datos.prioridad || 'normal').toUpperCase());
    setTexto('talonCliente', datos.cliente);
    setTexto('talonEquipo', datos.equipo);
    setTexto('talonFalla', datos.falla);
}

// =========================================================
// REPORTE DE VENTAS
// =========================================================
// Fechas del panel de fecha de Ventas ('' = sin límite) y su etiqueta legible
function rangoVentas() {
    const pop = document.getElementById('popFechaVentas');
    const { periodo, desde, hasta } = window.RFFechaPop?.rango(pop) || { periodo: 'todo', desde: '', hasta: '' };
    const fmt = v => new Date(`${v}T12:00:00`).toLocaleDateString('es-MX', { dateStyle: 'short' });
    let etiqueta = 'Todo el historial';
    if (desde && hasta) etiqueta = desde === hasta ? fmt(desde) : `${fmt(desde)} a ${fmt(hasta)}`;
    else if (desde) etiqueta = `Desde ${fmt(desde)}`;
    else if (hasta) etiqueta = `Hasta ${fmt(hasta)}`;
    return { periodo, desde, hasta, etiqueta, nombre: pop?.querySelector('.rf-pop-label')?.textContent || etiqueta };
}

// Órdenes con cobro que cumplen fecha, técnico y método (base de la tabla y de la lista del buscador)
function ordenesVentasBase() {
    const rango = rangoVentas();
    const tecnico = normalizarTexto(document.getElementById('filtroVentasTecnico')?.value || '');
    const metodo = document.getElementById('filtroVentasMetodo')?.value || '';
    return listaOrdenesRecep.filter(o => {
        const fecha = fechaRegistroISO(o);
        if (rango.desde || rango.hasta) {
            if (!fecha || (rango.desde && fecha < rango.desde) || (rango.hasta && fecha > rango.hasta)) return false;
        }
        if (tecnico && !normalizarTexto(o.tecnico).includes(tecnico)) return false;
        if (metodo && categoriaMetodo(o.metodo_pago) !== metodo) return false;
        return montoCobradoOrden(o) > 0;
    });
}

function esVentaConProducto(orden) {
    const texto = normalizarTexto(`${orden.falla || ''} ${orden.diagnostico || ''} ${orden.notas_tecnicas || ''}`);
    const claves = ['refacc', 'pieza', 'pantalla', 'bateria', 'display', 'cambio de', 'conector', 'flex', 'camara', 'tapa', 'cristal', 'modulo', 'placa', 'ventilador', 'teclado'];
    return claves.some(k => texto.includes(k));
}

function obtenerVentas() {
    const rango = rangoVentas();
    // Lo elegido en la lista llega como "Cliente · Equipo · #folio"; cada parte debe coincidir
    const partes = normalizarTexto(document.getElementById('filtroVentasBusqueda')?.value || '')
        .split('·').map(p => p.replace(/#/g, '').trim()).filter(Boolean);

    const filas = [];

    ordenesVentasBase().forEach(o => {
        const fecha = fechaRegistroISO(o);
        if (partes.length) {
            const texto = normalizarTexto(`${o.folio} ${o.cliente_nombre} ${o.equipo}`);
            if (!partes.every(p => texto.includes(p))) return;
        }
        const cobrado = montoCobradoOrden(o);

        filas.push({
            fecha,
            folio: o.folio,
            cliente: o.cliente_nombre || 'Cliente',
            tecnico: o.tecnico || 'Sin asignar',
            servicio: `${o.tipo_dispositivo || ''} ${o.falla || o.diagnostico || ''}`.trim() || 'Servicio',
            metodo: categoriaMetodo(o.metodo_pago),
            cobrado
        });
    });

    filas.sort((a, b) => {
        if (a.fecha !== b.fecha) return b.fecha.localeCompare(a.fecha);
        return String(b.folio).localeCompare(String(a.folio), 'es', { numeric: true });
    });

    return { filas, rango };
}

function renderizarReporteVentas(reiniciarVista = true) {
    if (reiniciarVista) window.repairflowResetPagina('recepcion-ventas');
    const tbody = document.getElementById('tablaVentasRecepcion');
    if (!tbody) return;

    poblarFiltroTecnicosVentas();

    const { filas, rango } = obtenerVentas();
    const resumen = document.getElementById('ventasResumenFiltros');
    const visibles = window.repairflowPaginar('recepcion-ventas', filas, 5, 'paginadorVentas', () => renderizarReporteVentas(false));
    if (resumen) resumen.textContent = `${filas.length} cobro(s) • ${rango.etiqueta}`;

    let efectivo = 0;
    let tarjeta = 0;
    let transferencia = 0;

    filas.forEach(f => {
        if (f.metodo === 'Tarjeta') tarjeta += f.cobrado;
        else if (f.metodo === 'Transferencia') transferencia += f.cobrado;
        else efectivo += f.cobrado;
    });

    const setTexto = (id, valor) => {
        const el = document.getElementById(id);
        if (el) el.textContent = valor;
    };

    setTexto('ventasEfectivo', formatearMoneda(efectivo));
    setTexto('ventasTarjeta', formatearMoneda(tarjeta));
    setTexto('ventasTransferencia', formatearMoneda(transferencia));
    setTexto('ventasTotal', formatearMoneda(efectivo + tarjeta + transferencia));

    if (filas.length === 0) {
        tbody.innerHTML = `
            <tr><td colspan="4" style="text-align:center; color:#94a3b8; padding:18px;">
                No hay cobros registrados para este periodo (${escaparHTML(rango.etiqueta)}).
            </td></tr>
        `;
        return;
    }

    tbody.innerHTML = visibles.map(f => {
        const fechaTxt = new Date(`${f.fecha}T12:00:00`).toLocaleDateString('es-MX', { dateStyle: 'medium' });
        return `
            <tr class="order-summary-row">
                <td class="mono-text" style="font-weight:700; color:#1d4ed8;">#${escaparHTML(f.folio)}</td>
                <td><strong>${escaparHTML(f.cliente)}</strong><small class="table-secondary-line rf-cell-clamp" title="${escaparHTML(f.servicio)}">${escaparHTML(f.servicio)}</small></td>
                <td>${escaparHTML(f.tecnico)}</td>
                <td><button type="button" class="btn-expand-row" data-open-label="Más acciones" data-close-label="Ocultar" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i><span class="expand-label">Más acciones</span></button></td>
            </tr>
            <tr class="order-detail-row" hidden>
                <td colspan="4"><div class="order-detail-grid">
                    <span><b>Fecha:</b> ${fechaTxt}</span>
                    <span><b>Método de pago:</b> ${escaparHTML(f.metodo)}</span>
                    <span><b>Cobrado:</b> <strong class="mono-text">${formatearMoneda(f.cobrado)}</strong></span>
                    <span><b>Servicio:</b> ${escaparHTML(f.servicio)}</span>
                </div></td>
            </tr>
        `;
    }).join('');
}
function specVentasRecepcion() {
    const { filas, rango } = obtenerVentas();
    const filtro = (id, vacio) => window.RFReporte.textoFiltro(id, vacio);
    const porMetodo = m => filas.filter(f => f.metodo === m).reduce((s, f) => s + f.cobrado, 0);
    const total = filas.reduce((s, f) => s + f.cobrado, 0);
    return {
        titulo: 'Reporte de ventas y cobros',
        descripcion: `Cobros registrados del ${rango.etiqueta} según los filtros de la pantalla Ventas.`,
        archivo: 'RepairFlow_Ventas',
        filtros: [
            ['Fecha', rango.nombre === rango.etiqueta ? rango.etiqueta : `${rango.nombre} (${rango.etiqueta})`],
            ['Folio, cliente o equipo', filtro('filtroVentasBusqueda', 'Todos')],
            ['Técnico', filtro('filtroVentasTecnico', 'Todos los técnicos')],
            ['Método de pago', filtro('filtroVentasMetodo')]
        ],
        resumen: [
            { etiqueta: 'Total cobrado', valor: total, tipo: 'moneda' },
            { etiqueta: 'Efectivo', valor: porMetodo('Efectivo'), tipo: 'moneda' },
            { etiqueta: 'Tarjeta', valor: porMetodo('Tarjeta'), tipo: 'moneda' },
            { etiqueta: 'Transferencia', valor: porMetodo('Transferencia'), tipo: 'moneda' },
            { etiqueta: 'Cobros', valor: filas.length, tipo: 'numero' },
            { etiqueta: 'Ticket promedio', valor: filas.length ? total / filas.length : 0, tipo: 'moneda' }
        ],
        columnas: [
            { titulo: 'Fecha', tipo: 'fecha', ancho: 12 },
            { titulo: 'Folio', tipo: 'texto', ancho: 11 },
            { titulo: 'Cliente', tipo: 'texto', ancho: 26 },
            { titulo: 'Técnico', tipo: 'texto', ancho: 20 },
            { titulo: 'Servicio', tipo: 'texto', ancho: 38 },
            { titulo: 'Método de pago', tipo: 'texto', ancho: 15 },
            { titulo: 'Cobrado', tipo: 'moneda', ancho: 14, total: true }
        ],
        filas: filas.map(f => [f.fecha, `#${f.folio}`, f.cliente, f.tecnico, f.servicio, f.metodo, f.cobrado]),
        agruparPor: 5,
        hojasExtra: (() => {
            const mapa = new Map();
            filas.forEach(f => {
                const g = mapa.get(f.tecnico) || { cobros: 0, total: 0 };
                g.cobros += 1; g.total += f.cobrado; mapa.set(f.tecnico, g);
            });
            const lista = [...mapa.entries()].sort((a, b) => b[1].total - a[1].total);
            return lista.length > 1 ? [{
                nombre: 'Por técnico',
                titulo: 'Resumen por técnico',
                columnas: [{ titulo: 'Técnico', tipo: 'texto', ancho: 28 }, { titulo: 'Cobros', tipo: 'numero', ancho: 12, total: true }, { titulo: 'Total cobrado', tipo: 'moneda', ancho: 18, total: true }, { titulo: '% del total', tipo: 'porcentaje', ancho: 13 }],
                filas: lista.map(([nombre, g]) => [nombre, g.cobros, g.total, total ? g.total / total : 0])
            }] : [];
        })()
    };
}

function exportarVentasExcel() { generarReporteRecepcion('excel', specVentasRecepcion(), 'cobro(s)'); }
function imprimirReporteVentas() { generarReporteRecepcion('pdf', specVentasRecepcion()); }

// =========================================================
// AGENDA FLEXIBLE: huecos reales, duraciones rápidas, mover citas
// y sincronización con lo que cambian los ingenieros
// =========================================================
function bloquesOcupadosRecep(tecnico, fechaISO, idExcluir) {
    if (!tecnico) return [];
    return listaOrdenesRecep.filter(o => {
        if (idExcluir && String(o.id) === String(idExcluir)) return false;
        if (!o.tecnico || !normalizarTexto(o.tecnico).includes(normalizarTexto(tecnico))) return false;
        if (fechaOrdenISO(o) !== fechaISO || !o.hora_cita) return false;
        return !(esOrdenEntregadaRecep(o) || esOrdenResguardo(o) || window.repairflowEstadoCancelado?.(o.estatus));
    }).map(o => {
        const ini = horaAMinutosRecep(o.hora_cita);
        let fin = o.hora_fin ? horaAMinutosRecep(o.hora_fin) : ini + 60;
        if (!(fin > ini)) fin = ini + 60;
        return { ini, fin, orden: o };
    });
}

// Huecos libres desde ahora (si es hoy) hasta el cierre
function huecosLibresRecep(tecnico, fechaISO, idExcluir) {
    const A = window.RFAgenda;
    let desde = A.INI;
    const ahora = new Date();
    if (fechaISO === formatearFechaLocalISORecep(ahora)) desde = Math.max(desde, Math.ceil((ahora.getHours() * 60 + ahora.getMinutes()) / 5) * 5);
    if (fechaISO < formatearFechaLocalISORecep(ahora)) return [];
    return A.huecos(bloquesOcupadosRecep(tecnico, fechaISO, idExcluir), desde, A.FIN);
}

// Duraciones y huecos dentro de la ventana "Asignar cita"
function pintarAyudasSelectorAgendaRecep() {
    const A = window.RFAgenda;
    if (!A) return;
    const durs = document.getElementById('agendaRecepDuraciones');
    if (durs && !durs.dataset.listo) { durs.dataset.listo = '1'; durs.insertAdjacentHTML('beforeend', A.chipsDuracion()); }
    const tecnico = document.getElementById('agendaRecepcionTecnico')?.value || '';
    const fecha = document.getElementById('agendaRecepcionFecha')?.value || '';
    const ini = horaAMinutosRecep(document.getElementById('agendaRecepcionHoraInicio')?.value);
    const fin = horaAMinutosRecep(document.getElementById('agendaRecepcionHoraFin')?.value);
    const dur = ini !== null && fin !== null ? fin - ini : null;
    durs?.querySelectorAll('[data-rf-dur]').forEach(c => c.classList.toggle('activo', Number(c.dataset.rfDur) === dur));
    const huecos = document.getElementById('agendaRecepHuecos');
    if (huecos) huecos.innerHTML = tecnico && fecha ? A.chipsHuecos(huecosLibresRecep(tecnico, fecha)) : '<span class="rf-huecos-vacio">Elige un ingeniero para ver sus espacios libres.</span>';
}

function aplicarAyudaHorario(contenedor, boton, inputIni, inputFin, alCambiar) {
    const A = window.RFAgenda;
    const dur = boton.closest('[data-rf-dur]');
    if (dur) {
        const mi = horaAMinutosRecep(inputIni.value);
        if (mi === null) { alCambiar(); return true; }
        inputFin.value = A.aHora(Math.min(A.FIN, mi + Number(dur.dataset.rfDur)));
        alCambiar();
        return true;
    }
    const hueco = boton.closest('[data-rf-hueco]');
    if (hueco) {
        const [hIni, hFin] = hueco.dataset.rfHueco.split('|');
        const actual = (horaAMinutosRecep(inputFin.value) || 0) - (horaAMinutosRecep(inputIni.value) || 0);
        const quiere = actual > 0 ? actual : 45;
        inputIni.value = hIni;
        inputFin.value = A.aHora(Math.min(horaAMinutosRecep(hFin), horaAMinutosRecep(hIni) + quiere));
        alCambiar(hIni);
        return true;
    }
    return false;
}

document.addEventListener('click', (e) => {
    const modal = e.target.closest('#modalAgendaRecepcion');
    if (!modal || !e.target.closest('[data-rf-dur], [data-rf-hueco]')) return;
    aplicarAyudaHorario(modal, e.target, document.getElementById('agendaRecepcionHoraInicio'), document.getElementById('agendaRecepcionHoraFin'), (nuevoIni) => {
        if (nuevoIni) {
            horaInicioAgendaRecepSeleccionada = nuevoIni;
            renderizarSelectorAgendaRecepcion();
        }
        validarHorarioAgendaRecep();
    });
});

// ---------- Mover / reprogramar una cita existente ----------
let citaReprogramarRecep = null;

function asegurarModalReprogramarRecep() {
    let modal = document.getElementById('modalReprogramarRecep');
    if (modal) return modal;
    document.body.insertAdjacentHTML('beforeend', `
    <div id="modalReprogramarRecep" class="modal-backdrop-custom">
        <div class="modal-abono-box" style="max-width:520px;">
            <div class="modal-abono-header">
                <div>
                    <div style="font-size:.7rem;opacity:.85;text-transform:uppercase;letter-spacing:.05em;">Mover cita</div>
                    <div style="font-size:1.02rem;font-weight:800;" id="reprogTitulo">Cita</div>
                </div>
                <button type="button" class="modal-abono-close" data-reprog-cerrar aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="modal-abono-body">
                <p id="reprogActual" style="font-size:.74rem;color:#64748b;margin:0 0 10px;"></p>
                <div class="agenda-picker-controls">
                    <div class="form-group-custom" style="margin:0;">
                        <label for="reprogTecnico">Ingeniero / técnico</label>
                        <select id="reprogTecnico" class="form-control-custom"></select>
                    </div>
                    <div class="form-group-custom" style="margin:0;">
                        <label for="reprogFecha">Día</label>
                        <input type="date" id="reprogFecha" class="form-control-custom">
                    </div>
                </div>
                <div class="agenda-picker-controls" style="margin-bottom:0;">
                    <div class="form-group-custom" style="margin:0;">
                        <label for="reprogInicio">Hora de inicio</label>
                        <input type="time" id="reprogInicio" class="form-control-custom" min="09:00" max="18:55" step="300">
                    </div>
                    <div class="form-group-custom" style="margin:0;">
                        <label for="reprogFin">Hora de fin</label>
                        <input type="time" id="reprogFin" class="form-control-custom" min="09:05" max="19:00" step="300">
                    </div>
                </div>
                <div class="rf-huecos-fila"><span class="rf-fila-tit">Libre ese día</span><span id="reprogHuecos"></span></div>
                <div class="rf-hor-aviso" id="reprogAviso"></div>
                <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px;">
                    <button type="button" class="btn-custom-secondary" data-reprog-cerrar>Cancelar</button>
                    <button type="button" class="btn-custom-primary" id="btnGuardarReprog" disabled><i class="fa-solid fa-check"></i> Guardar cambios</button>
                </div>
            </div>
        </div>
    </div>`);
    modal = document.getElementById('modalReprogramarRecep');
    modal.addEventListener('click', (e) => {
        if (e.target === modal || e.target.closest('[data-reprog-cerrar]')) { cerrarReprogramarRecep(); return; }
        if (aplicarAyudaHorario(modal, e.target, document.getElementById('reprogInicio'), document.getElementById('reprogFin'), validarReprogramarRecep)) return;
        if (e.target.closest('#btnGuardarReprog')) guardarReprogramarRecep();
    });
    ['reprogTecnico', 'reprogFecha', 'reprogInicio', 'reprogFin'].forEach(id => {
        document.getElementById(id)?.addEventListener('input', validarReprogramarRecep);
        document.getElementById(id)?.addEventListener('change', validarReprogramarRecep);
    });
    return modal;
}

function abrirReprogramarRecep(idOrden) {
    const orden = listaOrdenesRecep.find(o => String(o.id) === String(idOrden));
    if (!orden) return;
    citaReprogramarRecep = orden;
    const modal = asegurarModalReprogramarRecep();
    const sinTecnico = !orden.tecnico || Boolean(motivoPorAsignarRecep(orden));
    const ini = String(orden.hora_cita || '').slice(0, 5);
    const fin = String(orden.hora_fin || (ini ? sumarMinutosRecep(ini, 60) : '')).slice(0, 5);
    modal.querySelector('.modal-abono-header > div > div').textContent = sinTecnico ? 'Asignar equipo' : 'Mover cita';
    document.getElementById('reprogTitulo').textContent = `#${orden.folio} · ${orden.equipo || 'Equipo'}`;
    document.getElementById('reprogActual').textContent = sinTecnico
        ? 'Sin ingeniero asignado. Elige quién lo atenderá, el día y el horario; aparecerá en su portal.'
        : `Ahora: ${orden.tecnico} · ${fechaOrdenISO(orden)} · ${ini}–${fin}. Cualquier cambio se refleja en el calendario del ingeniero.`;
    const select = document.getElementById('reprogTecnico');
    const nombres = listaTecnicosRecep.map(t => t.nombre).filter(Boolean);
    if (!sinTecnico && !nombres.includes(orden.tecnico)) nombres.unshift(orden.tecnico);
    select.innerHTML = (sinTecnico ? '<option value="">Elige ingeniero / técnico</option>' : '')
        + nombres.map(n => `<option value="${escaparHTML(n)}">${escaparHTML(n)}</option>`).join('');
    select.value = sinTecnico ? '' : orden.tecnico;
    document.getElementById('reprogFecha').value = orden.fecha_cita || formatearFechaLocalISORecep(new Date());
    document.getElementById('reprogInicio').value = ini;
    document.getElementById('reprogFin').value = fin;
    validarReprogramarRecep();
    modal.style.display = 'flex';
}

function cerrarReprogramarRecep() {
    const modal = document.getElementById('modalReprogramarRecep');
    if (modal) modal.style.display = 'none';
    citaReprogramarRecep = null;
}

function validarReprogramarRecep() {
    const orden = citaReprogramarRecep;
    if (!orden) return false;
    const A = window.RFAgenda;
    const tecnico = document.getElementById('reprogTecnico').value;
    const fecha = document.getElementById('reprogFecha').value;
    const ini = document.getElementById('reprogInicio').value;
    const fin = document.getElementById('reprogFin').value;
    const mi = horaAMinutosRecep(ini), mf = horaAMinutosRecep(fin);
    document.getElementById('reprogHuecos').innerHTML = tecnico && fecha ? A.chipsHuecos(huecosLibresRecep(tecnico, fecha, orden.id)) : '';
    let msg = '', error = true;
    if (!tecnico || !fecha) msg = 'Elige el ingeniero y el día.';
    else if (mi === null) msg = 'Escribe la hora de inicio.';
    else if (mf === null) msg = 'Escribe la hora de fin.';
    else if (mi < A.INI || mf > A.FIN) msg = 'El horario del taller es de 9:00 a 19:00.';
    else if (mf <= mi) msg = 'La hora de fin debe ser después del inicio.';
    else {
        const choque = hayChoqueAgenda(tecnico, fecha, ini, fin, orden.id);
        if (choque) msg = `Se cruza con el folio #${choque.folio} (${String(choque.hora_cita).slice(0, 5)}–${String(choque.hora_fin || sumarMinutosRecep(choque.hora_cita, 60)).slice(0, 5)}).`;
        else { msg = `${tecnico} · ${fecha} · ${ini}–${fin} (${A.duracionTexto(mf - mi)})`; error = false; }
    }
    const aviso = document.getElementById('reprogAviso');
    aviso.textContent = msg;
    aviso.classList.toggle('error', error);
    document.getElementById('btnGuardarReprog').disabled = error;
    return !error;
}

async function guardarReprogramarRecep() {
    const orden = citaReprogramarRecep;
    if (!orden || typeof supabaseClient === 'undefined') return;
    const boton = document.getElementById('btnGuardarReprog');
    boton.disabled = true;
    // Validar contra lo más reciente: el ingeniero pudo mover su horario hace un momento
    await asegurarOrdenes(true);
    if (!validarReprogramarRecep()) return;
    const tecnico = document.getElementById('reprogTecnico').value;
    const fecha = document.getElementById('reprogFecha').value;
    const ini = document.getElementById('reprogInicio').value;
    const fin = document.getElementById('reprogFin').value;
    const { error } = await supabaseClient.from('ordenes')
        .update({ tecnico, fecha_cita: fecha, hora_cita: ini, hora_fin: fin })
        .eq('id', orden.id);
    if (error) {
        mostrarToastRecepcion('No se pudo mover la cita', error.message || 'Intenta de nuevo.');
        boton.disabled = false;
        return;
    }
    const eraSinTecnico = !orden.tecnico || Boolean(motivoPorAsignarRecep(orden));
    const antes = `${orden.tecnico || 'Sin técnico'} ${fechaOrdenISO(orden)} ${String(orden.hora_cita || '').slice(0, 5)}–${String(orden.hora_fin || (orden.hora_cita ? sumarMinutosRecep(orden.hora_cita, 60) : '')).slice(0, 5)}`;
    await supabaseClient.from('historial_orden').insert([{
        folio: String(orden.folio),
        usuario: localStorage.getItem('userName') || 'Recepción',
        accion: eraSinTecnico ? 'Técnico asignado' : 'Horario reprogramado por recepción',
        detalle: eraSinTecnico ? `${tecnico} · cita ${fecha} ${ini}–${fin}` : `Antes: ${antes} • Ahora: ${tecnico} ${fecha} ${ini}–${fin}`
    }]);
    cerrarReprogramarRecep();
    await asegurarOrdenes(true);
    renderizarAgendaTecnicos(document.getElementById('calendarioFechaFiltro')?.value);
    actualizarBadgePorAsignarRecep();
    mostrarToastRecepcion(eraSinTecnico ? 'Equipo asignado' : 'Cita movida', `#${orden.folio} · ${tecnico} · ${fecha} de ${ini} a ${fin}. Ya aparece en el portal del ingeniero.`);
}

document.addEventListener('click', (e) => {
    const ev = e.target.closest('[data-reprogramar-id]');
    if (ev) abrirReprogramarRecep(ev.dataset.reprogramarId);
});

// ---------- Sincronización con los cambios de los ingenieros ----------
document.addEventListener('DOMContentLoaded', () => {
    if (!window.RFAgenda) return;
    window.RFAgenda.sincronizar('recepcion', async () => {
        // Foto de los horarios antes de releer, para avisar qué movió el ingeniero
        const huella = o => [o.tecnico, o.fecha_cita, String(o.hora_cita || '').slice(0, 5), String(o.hora_fin || '').slice(0, 5)].join('|');
        const antes = new Map(listaOrdenesRecep.map(o => [String(o.id), huella(o)]));
        const esperaba = new Set(listaOrdenesRecep.filter(o => normalizarTexto(o.estatus) === 'esperando pieza').map(o => String(o.id)));
        const habiaOrdenes = listaOrdenesRecep.length > 0;
        const tecnicoAntes = new Map(listaOrdenesRecep.map(o => [String(o.id), o.tecnico]));
        const porAsignarAntes = new Set(ordenesPorAsignarRecep().map(o => String(o.id)));
        await asegurarOrdenes(true);
        // Aviso cuando un ingeniero deja un equipo (entra nuevo a "Por asignar")
        const liberadas = habiaOrdenes ? ordenesPorAsignarRecep().filter(o => !porAsignarAntes.has(String(o.id)) && tecnicoAntes.get(String(o.id))) : [];
        if (liberadas.length) {
            const o = liberadas[0];
            mostrarToastRecepcion('Equipo por asignar',
                `${tecnicoAntes.get(String(o.id))} dejó #${o.folio}${o.equipo ? ' · ' + o.equipo : ''}${liberadas.length > 1 ? ` (+${liberadas.length - 1} más)` : ''}. Asígnalo en "Por asignar".`);
        }
        // Aviso cuando un ingeniero pide una pieza nueva
        const nuevas = habiaOrdenes ? listaOrdenesRecep.filter(o => normalizarTexto(o.estatus) === 'esperando pieza' && !esperaba.has(String(o.id))) : [];
        if (nuevas.length) {
            const o = nuevas[0];
            mostrarToastRecepcion('Nueva solicitud de pieza',
                `${o.tecnico || 'Un técnico'} pidió pieza para #${o.folio}${o.equipo ? ' · ' + o.equipo : ''}${nuevas.length > 1 ? ` (+${nuevas.length - 1} más)` : ''}. Revísala en Solicitudes.`);
        }
        if (fechasEntregasCargadas) await cargarFechasEntregasRecep();
        // Repinta todas las pestañas con los datos nuevos (filtros y página actual se conservan)
        const reiniciarPagina = window.repairflowResetPagina;
        window.repairflowResetPagina = () => {};
        try { renderizarTodo(); } finally { window.repairflowResetPagina = reiniciarPagina; }
        if (document.getElementById('tab-inventario')?.classList.contains('active') && typeof cargarStockRecepcion === 'function') cargarStockRecepcion();
        const movidas = antes.size ? listaOrdenesRecep.filter(o => antes.has(String(o.id)) && antes.get(String(o.id)) !== huella(o) && o.hora_cita) : [];
        if (movidas.length && String(citaReprogramarRecep?.id || '') !== String(movidas[0].id)) {
            const o = movidas[0];
            mostrarToastRecepcion('Agenda actualizada',
                `${o.tecnico || 'Un técnico'} · #${o.folio} ahora el ${fechaOrdenISO(o)} de ${String(o.hora_cita).slice(0, 5)} a ${String(o.hora_fin || '').slice(0, 5)}${movidas.length > 1 ? ` (+${movidas.length - 1} cambio(s) más)` : ''}.`);
        }
        const selector = document.getElementById('modalAgendaRecepcion');
        if (selector && selector.style.display === 'flex') renderizarSelectorAgendaRecepcion();
        if (citaReprogramarRecep) validarReprogramarRecep();
        actualizarDisponibilidadTecnicos();
    });
});

// =========================================================
// REINGRESO / GARANTÍA: ventana propia para buscar entregas
// (no cambia de pestaña; al elegir una se llena todo el formulario)
// =========================================================
const reingresoBusq = { pagina: 0, porPagina: 6 };

function asegurarModalReingresoRecep() {
    let modal = document.getElementById('modalBuscarReingreso');
    if (modal) return modal;
    document.body.insertAdjacentHTML('beforeend', `
    <div id="modalBuscarReingreso" class="modal-backdrop-custom">
        <div class="modal-abono-box" style="max-width:760px;width:94vw;">
            <div class="modal-abono-header">
                <div>
                    <div style="font-size:.7rem;opacity:.85;text-transform:uppercase;letter-spacing:.05em;">Reingreso / garantía</div>
                    <div style="font-size:1.02rem;font-weight:800;">Buscar equipo entregado</div>
                </div>
                <button type="button" class="modal-abono-close" data-reing-cerrar aria-label="Cerrar"><i class="fa-solid fa-xmark"></i></button>
            </div>
            <div class="modal-abono-body">
                <div class="reing-filtros">
                    <div class="reing-buscar"><i class="fa-solid fa-magnifying-glass"></i><input type="text" id="reingBuscar" class="form-control-custom" placeholder="Folio, cliente, teléfono, equipo o serie..." autocomplete="off"></div>
                    <select id="reingPeriodo" class="form-control-custom" aria-label="Periodo de entrega">
                        <option value="hoy">Hoy</option>
                        <option value="7">Últimos 7 días</option>
                        <option value="30">Últimos 30 días</option>
                        <option value="90" selected>Últimos 3 meses</option>
                        <option value="365">Último año</option>
                        <option value="">Todo el historial</option>
                    </select>
                    <select id="reingTipo" class="form-control-custom" aria-label="Tipo de equipo"><option value="">Todo tipo de equipo</option></select>
                </div>
                <p class="reing-ayuda"><i class="fa-solid fa-circle-info"></i> Elige el equipo que regresa: se llenan los datos del cliente y del equipo, y la prioridad queda como <b>Garantía / reingreso</b>.</p>
                <div id="reingLista" class="reing-lista"></div>
                <div id="reingPager" class="reing-pager"></div>
            </div>
        </div>
    </div>`);
    if (!document.getElementById('reingEstilos')) {
        const st = document.createElement('style');
        st.id = 'reingEstilos';
        st.textContent = `
#modalBuscarReingreso .reing-filtros { display:grid; grid-template-columns:minmax(0,1.6fr) minmax(0,1fr) minmax(0,1fr); gap:8px; }
#modalBuscarReingreso .reing-buscar { position:relative; }
#modalBuscarReingreso .reing-buscar i { position:absolute; left:11px; top:50%; transform:translateY(-50%); color:#94a3b8; font-size:.8rem; }
#modalBuscarReingreso .reing-buscar input { padding-left:32px; }
#modalBuscarReingreso .reing-ayuda { font-size:.72rem; color:#64748b; margin:8px 0; }
#modalBuscarReingreso .reing-ayuda i { color:#2563eb; }
.reing-lista { display:grid; gap:6px; }
.reing-fila { display:grid; grid-template-columns:76px minmax(0,1.3fr) minmax(0,1.2fr) 86px auto; gap:10px; align-items:center; padding:8px 10px; border:1px solid #e2e8f0; border-radius:9px; background:#fff; font-size:.76rem; }
.reing-fila:hover { border-color:#bfdbfe; background:#f8fbff; }
.reing-fila strong { display:block; color:#0f172a; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.reing-fila small { display:block; color:#64748b; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.reing-folio { font-family:'JetBrains Mono', monospace; font-weight:700; color:#1d4ed8; background:#eff6ff; border-radius:6px; padding:2px 6px; text-align:center; }
.reing-fecha { color:#475569; font-family:'JetBrains Mono', monospace; font-size:.7rem; }
.reing-usar { white-space:nowrap; padding:6px 12px !important; font-size:.74rem !important; }
.reing-vacio { text-align:center; color:#94a3b8; font-size:.8rem; padding:24px 0; }
.reing-pager { display:flex; align-items:center; justify-content:space-between; gap:8px; margin-top:10px; font-size:.74rem; color:#64748b; }
@media (max-width:640px) { #modalBuscarReingreso .reing-filtros { grid-template-columns:1fr; } .reing-fila { grid-template-columns:70px minmax(0,1fr) auto; } .reing-fila .reing-col-equipo, .reing-fila .reing-fecha { display:none; } }
`;
        document.head.appendChild(st);
    }
    modal = document.getElementById('modalBuscarReingreso');
    modal.addEventListener('click', (e) => {
        if (e.target === modal || e.target.closest('[data-reing-cerrar]')) { cerrarBuscarReingresoRecep(); return; }
        const paso = e.target.closest('[data-reing-pag]');
        if (paso && !paso.disabled) { reingresoBusq.pagina += Number(paso.dataset.reingPag); pintarBuscarReingresoRecep(); return; }
        const usar = e.target.closest('[data-reing-usar]');
        if (usar) {
            const orden = listaOrdenesRecep.find(o => String(o.id) === usar.dataset.reingUsar);
            if (!orden) return;
            cerrarBuscarReingresoRecep();
            precargarReingreso(orden);
        }
    });
    ['reingBuscar', 'reingPeriodo', 'reingTipo'].forEach(id => {
        const el = document.getElementById(id);
        el?.addEventListener(id === 'reingBuscar' ? 'input' : 'change', () => { reingresoBusq.pagina = 0; pintarBuscarReingresoRecep(); });
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal.style.display === 'flex') cerrarBuscarReingresoRecep();
    });
    return modal;
}

function entregasParaReingresoRecep() {
    return listaOrdenesRecep.filter(o => esOrdenEntregadaRecep(o));
}

function pintarBuscarReingresoRecep() {
    const lista = document.getElementById('reingLista');
    const pager = document.getElementById('reingPager');
    if (!lista) return;
    const q = normalizarTexto(document.getElementById('reingBuscar')?.value || '');
    const dias = document.getElementById('reingPeriodo')?.value || '';
    const tipo = document.getElementById('reingTipo')?.value || '';
    let desde = '';
    if (dias === 'hoy') {
        desde = formatearFechaLocalISORecep(new Date());

    } else if (dias) {
        const d = new Date();
        d.setDate(d.getDate() - Number(dias));
        desde = formatearFechaLocalISORecep(d);
    }
    const filtradas = entregasParaReingresoRecep().filter(o => {
        if (desde && fechaRegistroISO(o) < desde) return false;
        if (tipo && (o.tipo_dispositivo || '') !== tipo) return false;
        if (!q) return true;
        return normalizarTexto([o.folio, o.cliente_nombre, o.cliente_telefono, o.cliente_correo, o.equipo, o.tipo_dispositivo, o.serie_imei, o.falla].join(' ')).includes(q);
    }).sort((a, b) => fechaRegistroISO(b).localeCompare(fechaRegistroISO(a)) || Number(b.id) - Number(a.id));

    const paginas = Math.max(1, Math.ceil(filtradas.length / reingresoBusq.porPagina));
    reingresoBusq.pagina = Math.min(Math.max(0, reingresoBusq.pagina), paginas - 1);
    const pagina = filtradas.slice(reingresoBusq.pagina * reingresoBusq.porPagina, (reingresoBusq.pagina + 1) * reingresoBusq.porPagina);

    lista.innerHTML = pagina.length ? pagina.map(o => `
        <div class="reing-fila">
            <span class="reing-folio">#${escaparHTML(o.folio)}</span>
            <span><strong>${escaparHTML(o.cliente_nombre || 'Cliente')}</strong><small>${escaparHTML(o.cliente_telefono || 'Sin teléfono')}</small></span>
            <span class="reing-col-equipo"><strong>${escaparHTML([o.tipo_dispositivo, o.equipo].filter(Boolean).join(' · ') || 'Equipo')}</strong><small title="${escaparHTML(o.falla || '')}">${escaparHTML(o.falla || 'Sin falla registrada')}</small></span>
            <span class="reing-fecha">${escaparHTML(fechaRegistroISO(o) || '—')}</span>
            <button type="button" class="btn-custom-primary reing-usar" data-reing-usar="${escaparHTML(o.id)}"><i class="fa-solid fa-rotate-left"></i> Usar</button>
        </div>`).join('')
        : `<div class="reing-vacio"><i class="fa-regular fa-folder-open"></i> No hay entregas con esos filtros${dias ? '. Prueba con "Todo el historial".' : '.'}</div>`;

    if (pager) {
        pager.innerHTML = `<span>${filtradas.length} entrega(s)</span>
            <span style="display:flex;align-items:center;gap:8px;">
                <button type="button" class="pagination-step" data-reing-pag="-1" ${reingresoBusq.pagina === 0 ? 'disabled' : ''}>Anterior</button>
                <span>Página ${reingresoBusq.pagina + 1} de ${paginas}</span>
                <button type="button" class="pagination-step" data-reing-pag="1" ${reingresoBusq.pagina >= paginas - 1 ? 'disabled' : ''}>Siguiente</button>
            </span>`;
    }
}

async function abrirBuscarReingresoRecep() {
    const modal = asegurarModalReingresoRecep();
    await asegurarOrdenes();
    const tipos = [...new Set(entregasParaReingresoRecep().map(o => o.tipo_dispositivo).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    const selTipo = document.getElementById('reingTipo');
    const actual = selTipo.value;
    selTipo.innerHTML = '<option value="">Todo tipo de equipo</option>' + tipos.map(t => `<option value="${escaparHTML(t)}">${escaparHTML(t)}</option>`).join('');
    if (tipos.includes(actual)) selTipo.value = actual;
    // Si ya escribieron nombre o teléfono en el formulario, se usa como búsqueda inicial
    const buscar = document.getElementById('reingBuscar');
    const pista = document.getElementById('cliente-telefono')?.value.trim() || document.getElementById('cliente-nombre')?.value.trim() || '';
    buscar.value = pista;
    reingresoBusq.pagina = 0;
    pintarBuscarReingresoRecep();
    modal.style.display = 'flex';
    setTimeout(() => buscar.focus(), 50);
}

function cerrarBuscarReingresoRecep() {
    const modal = document.getElementById('modalBuscarReingreso');
    if (modal) modal.style.display = 'none';
}
