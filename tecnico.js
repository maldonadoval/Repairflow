// tecnico.js - Vista minimalista del técnico.
// El técnico solo visualiza sus órdenes y puede ajustar su horario.
// El estatus, la prioridad y las etapas los controla recepción/administración.

const HORARIOS_CALENDARIO_TEC = [
  '09:00', '09:30', '10:00', '10:30', '11:00', '11:30',
  '12:00', '12:30', '13:00', '13:30', '14:00', '14:30',
  '15:00', '15:30', '16:00', '16:30', '17:00', '17:30',
  '18:00', '18:30', '19:00'
];

// Intervalos de 15 minutos para que recepción/técnico puedan ajustar
// bloques como 13:00 a 13:45, 10:15 a 10:45, etc.
function generarHorarios15(minInicio = 9 * 60, minFin = 19 * 60) {
  const lista = [];
  for (let m = minInicio; m <= minFin; m += 15) {
    lista.push(minutosAHora(m));
  }
  return lista;
}

const HORARIOS_INICIO_TEC = generarHorarios15(9 * 60, 18 * 60 + 45);
const HORARIOS_FIN_TEC = generarHorarios15(9 * 60 + 15, 19 * 60);

let fechaBaseSemanaTec = new Date();
let misOrdenesAgenda = [];
let filtroActualTabla = 'activas';
let movimientosTec = {};
let ordenActualTabla = 'prioridad';

function normalizarTexto(texto) {
  return (texto || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function escaparHTMLTec(valor) {
  return String(valor == null ? '' : valor).replace(/[&<>"']/g, caracter => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[caracter]));
}

function formatearFechaLocalISO(fechaObj) {
  const anio = fechaObj.getFullYear();
  const mes = String(fechaObj.getMonth() + 1).padStart(2, '0');
  const dia = String(fechaObj.getDate()).padStart(2, '0');
  return `${anio}-${mes}-${dia}`;
}

function horaAMinutos(horaStr) {
  if (!horaStr) return null;
  const [h, m] = horaStr.slice(0, 5).split(':').map(Number);
  return h * 60 + (m || 0);
}

function minutosAHora(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
}

function sumarMinutos(horaStr, minutos) {
  const base = horaAMinutos(horaStr);
  if (base === null) return '10:00';
  return minutosAHora(Math.min(19 * 60, base + minutos));
}

function esOrdenLista(orden) {
  const est = normalizarTexto(orden.estatus);
  if (orden.estatus && typeof window.repairflowGrupoEstado === 'function') {
    return window.repairflowGrupoEstado(orden.estatus) === 'listo';
  }
  return Number(orden.etapa_index) === 5 || est === 'listo para entrega' || est === 'listo';
}

function esOrdenEntregada(orden) {
  return typeof window.repairflowEstadoEntregado === 'function'
    ? window.repairflowEstadoEntregado(orden.estatus)
    : normalizarTexto(orden.estatus) === 'entregado';
}

function esOrdenCancelada(orden) {
  const estado = normalizarTexto(orden.estatus);
  return typeof window.repairflowEstadoCancelado === 'function'
    ? window.repairflowEstadoCancelado(orden.estatus) || window.repairflowEstadoResguardo?.(orden.estatus)
    : estado === 'cancelado' || estado === 'abandonado' || estado === 'resguardo';
}

function obtenerNivelOrdenHibrido(orden) {
  const prio = normalizarTexto(orden.prioridad || 'normal');
  const estatus = normalizarTexto(orden.estatus);
  const etapa = Number(orden.etapa_index || 0);

  if (estatus === 'entregado') return 5;
  if (prio === 'urgente') return 1;
  if (prio === 'garantia') return 2;
  if (etapa === 5 || estatus === 'listo para entrega') return 3;
  return 4;
}

function ordenarLista(lista) {
  return [...lista].sort((a, b) => {
    if (ordenActualTabla === 'folio') {
      return String(a.folio || '').localeCompare(String(b.folio || ''), 'es', { numeric: true });
    }
    if (ordenActualTabla === 'equipo') {
      return String(a.equipo || '').localeCompare(String(b.equipo || ''), 'es', { sensitivity: 'base' });
    }
    if (ordenActualTabla === 'falla') {
      return String(a.falla || a.diagnostico || '').localeCompare(String(b.falla || b.diagnostico || ''), 'es', { sensitivity: 'base' });
    }
    if (ordenActualTabla === 'fecha') {
      const fA = a.fecha_cita || a.fecha || '9999-12-31';
      const fB = b.fecha_cita || b.fecha || '9999-12-31';
      if (fA !== fB) return fA.localeCompare(fB);
      return String(a.hora_cita || '23:59').localeCompare(String(b.hora_cita || '23:59'));
    }

    // Orden sugerido: prioridad / estatus + FIFO
    const nivelA = obtenerNivelOrdenHibrido(a);
    const nivelB = obtenerNivelOrdenHibrido(b);
    if (nivelA !== nivelB) return nivelA - nivelB;

    const fechaA = a.fecha_cita || a.fecha || '9999-12-31';
    const fechaB = b.fecha_cita || b.fecha || '9999-12-31';
    if (fechaA !== fechaB) return fechaA.localeCompare(fechaB);

    const horaA = a.hora_cita ? a.hora_cita.slice(0, 5) : '23:59';
    const horaB = b.hora_cita ? b.hora_cita.slice(0, 5) : '23:59';
    if (horaA !== horaB) return horaA.localeCompare(horaB);

    return Number(a.id || 0) - Number(b.id || 0);
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  if (typeof window.cargarCatalogoEstadosOrden === 'function') {
    await window.cargarCatalogoEstadosOrden();
    const selectEstadoTec = document.getElementById('filtroEstadoTecnico');
    window.poblarSelectEstadosOrden?.(selectEstadoTec, 'Todos los estados');
    // El ingeniero solo ve sus estados: de Recibido a Listo para entrega
    [...(selectEstadoTec?.options || [])].forEach(opcion => {
      if (opcion.value && !['proceso', 'listo'].includes(window.repairflowGrupoEstado?.(opcion.value))) opcion.remove();
    });
  }
  const storedName = localStorage.getItem('userName');
  const userDisplay = document.getElementById('userNameDisplay');
  const roleBadge = document.getElementById('userRoleBadge');

  const saludoTec = document.getElementById('tecNombreBienvenida');
  const rolTec = document.getElementById('tecRolBienvenida');
  if (userDisplay && storedName) {
    userDisplay.textContent = storedName;
  }
  if (saludoTec && storedName) saludoTec.textContent = storedName;
  // No se guarda el género de cada persona: se usa una forma que incluye a mujeres y hombres
  const rolIncluyente = rol => (normalizarTexto(rol).includes('ingenier') ? 'Ingeniera/o' : 'Técnica/o');
  if (rolTec) rolTec.textContent = rolIncluyente(localStorage.getItem('userRole') || '');

  if (typeof supabaseClient !== 'undefined' && storedName) {
    const { data: usuarios } = await supabaseClient
      .from('usuarios')
      .select('nombre, rol');

    const usuarioActual = (usuarios || []).find(u =>
      normalizarTexto(u.nombre) === normalizarTexto(storedName)
    );

    const rolGuardado = usuarioActual?.rol || localStorage.getItem('userRole') || '';
    const esIngeniero = normalizarTexto(rolGuardado).includes('ingeniero');

    if (roleBadge) {
      roleBadge.textContent = `${rolIncluyente(rolGuardado)} · Taller`;
    }
    if (usuarioActual && userDisplay) {
      userDisplay.textContent = usuarioActual.nombre;
    }
    if (saludoTec && usuarioActual) saludoTec.textContent = usuarioActual.nombre;
    if (rolTec) rolTec.textContent = rolIncluyente(rolGuardado);
  }

  document.getElementById('btnSemanaAnteriorTec')?.addEventListener('click', () => {
    fechaBaseSemanaTec.setDate(fechaBaseSemanaTec.getDate() - 1);
    renderizarCalendarioPersonalTecnico();
  });

  document.getElementById('btnSemanaSiguienteTec')?.addEventListener('click', () => {
    fechaBaseSemanaTec.setDate(fechaBaseSemanaTec.getDate() + 1);
    renderizarCalendarioPersonalTecnico();
  });

  document.addEventListener('click', evento => {
    const boton = evento.target.closest('.btn-expand-row');
    if (!boton) return;
    const detalle = boton.closest('tr')?.nextElementSibling;
    if (!detalle || !detalle.classList.contains('order-detail-row')) return;
    const estabaAbierto = !detalle.hidden;
    detalle.hidden = estabaAbierto;
    boton.setAttribute('aria-expanded', String(!estabaAbierto));
    const icono = boton.querySelector('i');
    if (icono) icono.className = `fa-solid ${estabaAbierto ? 'fa-chevron-down' : 'fa-chevron-up'}`;
    const etiqueta = boton.querySelector('.expand-label');
    if (etiqueta) etiqueta.textContent = estabaAbierto
      ? (boton.dataset.openLabel || 'Más acciones')
      : (boton.dataset.closeLabel || 'Ocultar');
  });

  document.querySelectorAll('.filter-btn[data-filtro]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.filter-btn[data-filtro]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      filtroActualTabla = btn.dataset.filtro;
      window.repairflowResetPagina?.('tecnico-ordenes');
      renderizarTablaOrdenes();
    });
  });

  document.getElementById('buscarOrdenTecnico')?.addEventListener('input', () => {
    window.repairflowResetPagina?.('tecnico-ordenes');
    renderizarTablaOrdenes();
  });
  document.getElementById('ordenarOrdenesTecnico')?.addEventListener('change', (e) => {
    ordenActualTabla = e.target.value;
    window.repairflowResetPagina?.('tecnico-ordenes');
    renderizarTablaOrdenes();
  });
  ['filtroPrioridadTecnico', 'filtroEstadoTecnico'].forEach(id => {
    document.getElementById(id)?.addEventListener('change', evento => {
      // Al elegir un estado se buscan todas las órdenes (Activas ocultaba las listas y entregadas)
      if (id === 'filtroEstadoTecnico' && evento.target.value) {
        filtroActualTabla = 'todas';
        document.querySelectorAll('.filter-btn[data-filtro]').forEach(btn => btn.classList.toggle('active', btn.dataset.filtro === 'todas'));
      }
      window.repairflowResetPagina?.('tecnico-ordenes');
      renderizarTablaOrdenes();
    });
  });
  document.getElementById('btnLimpiarFiltrosTecnico')?.addEventListener('click', () => {
    const buscar = document.getElementById('buscarOrdenTecnico');
    const prioridad = document.getElementById('filtroPrioridadTecnico');
    const estado = document.getElementById('filtroEstadoTecnico');
    if (buscar) buscar.value = '';
    if (prioridad) prioridad.value = '';
    if (estado) estado.value = '';
    filtroActualTabla = 'activas';
    window.repairflowResetPagina?.('tecnico-ordenes');
    document.querySelectorAll('.filter-btn[data-filtro]').forEach(btn => btn.classList.toggle('active', btn.dataset.filtro === 'activas'));
    renderizarTablaOrdenes();
  });

  // Pedir pieza / Reparar sin pieza / Terminé
  document.addEventListener('click', async evento => {
    const boton = evento.target.closest('[data-rft]');
    if (!boton || boton.disabled || !window.rfTaller) return;
    const orden = misOrdenesAgenda.find(o => String(o.folio) === String(boton.dataset.folio));
    if (!orden) return;
    boton.disabled = true;
    try {
      if (await window.rfTaller.accionTecnico(boton.dataset.rft, orden)) {
        await cargarMisOrdenes(localStorage.getItem('userName'), { forzar: true });
      }
    } catch (error) {
      alert('No se pudo completar: ' + (error.message || error));
    } finally {
      boton.disabled = false;
    }
  });

  await cargarMisOrdenes(storedName);
});

async function cargarMisOrdenes(nombreTecnico, opciones = {}) {
  const tbody = document.getElementById('tablaOrdenesTecnico');
  const metricAsignadas = document.getElementById('numAsignadas');
  const metricHoy = document.getElementById('numHoy');

  if (!tbody) return;

  if (typeof supabaseClient === 'undefined' || !nombreTecnico) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align: center; color: #64748b; padding: 20px;">
          No hay sesión activa de técnico o Supabase no está disponible.
        </td>
      </tr>
    `;
    renderizarCalendarioPersonalTecnico();
    return;
  }

  const { data: todasOrdenes, error } = await supabaseClient
    .from('ordenes')
    .select('*');

  const nombreBuscado = normalizarTexto(nombreTecnico);
  const ordenesFiltradas = (!error && todasOrdenes)
    ? todasOrdenes.filter(o => normalizarTexto(o.tecnico).includes(nombreBuscado))
    : [];

  misOrdenesAgenda = ordenarLista(ordenesFiltradas);
  if (window.rfTaller) {
    // Al llegar la hora de la cita el equipo pasa solo a "En diagnóstico"
    if (await window.rfTaller.autoDiagnostico(misOrdenesAgenda)) misOrdenesAgenda = ordenarLista(misOrdenesAgenda);
    const previos = movimientosTec;
    movimientosTec = await window.rfTaller.ultimosMovimientos(
      misOrdenesAgenda.filter(o => !esOrdenEntregada(o) && !esOrdenLista(o) && !esOrdenCancelada(o)).map(o => o.folio));
    // Aviso cuando recepción responde una solicitud de pieza
    if (opciones.enVivo) {
      Object.entries(movimientosTec).forEach(([folio, mov]) => {
        const antes = previos[folio];
        if (!mov || !antes || antes.accion !== 'Solicitud de pieza' || mov.accion === antes.accion) return;
        if (mov.accion === 'Pieza entregada') avisoTecnico('Pieza aprobada', `Recepción entregó la pieza de #${folio}. Ya puedes repararlo.`);
        else if (mov.accion === 'Solicitud rechazada') avisoTecnico('Solicitud rechazada', `Recepción rechazó la pieza de #${folio}. Revisa la nota en la orden.`, true);
      });
    }
  }

  const activas = misOrdenesAgenda.filter(o => !esOrdenEntregada(o) && !esOrdenLista(o) && !esOrdenCancelada(o));
  const hoyISO = formatearFechaLocalISO(new Date());
  const hoy = misOrdenesAgenda.filter(o => (o.fecha_cita || o.fecha) === hoyISO && !esOrdenEntregada(o) && !esOrdenCancelada(o));

  if (metricAsignadas) metricAsignadas.textContent = activas.length;
  if (metricHoy) metricHoy.textContent = hoy.length;
  // En una actualización automática no se repinta lo que el técnico está editando
  const editandoTabla = !opciones.forzar && tbody.querySelector('details[open], .rf-hor-editor :focus');
  const editandoCal = !opciones.forzar && document.querySelector('#cuerpoSemanaTecnico details[open]');
  if (!editandoTabla) renderizarTablaOrdenes();
  if (!editandoCal) renderizarCalendarioPersonalTecnico();

  if (!cargarMisOrdenes.sincronizado && window.RFAgenda) {
    cargarMisOrdenes.sincronizado = true;
    // Lo que cambie recepción (nuevas citas, horarios movidos) aparece aquí solo
    window.RFAgenda.sincronizar('tecnico', () => cargarMisOrdenes(nombreTecnico, { enVivo: true }));
  }
}

// Aviso flotante breve (respuestas de recepción mientras el técnico trabaja)
function avisoTecnico(titulo, mensaje, alerta) {
  let caja = document.getElementById('tecAvisoVivo');
  if (!caja) {
    caja = document.createElement('div');
    caja.id = 'tecAvisoVivo';
    caja.setAttribute('role', 'status');
    caja.style.cssText = 'position:fixed;right:20px;bottom:20px;z-index:4000;max-width:340px;background:#fff;border:1px solid #e2e8f0;border-left:4px solid #2563eb;border-radius:12px;box-shadow:0 12px 30px rgba(15,23,42,.16);padding:12px 14px;font-size:.84rem;color:#334155;transition:opacity .25s,transform .25s;opacity:0;transform:translateY(8px);';
    document.body.appendChild(caja);
  }
  caja.style.borderLeftColor = alerta ? '#dc2626' : '#2563eb';
  caja.innerHTML = `<strong style="display:block;color:#0f172a;margin-bottom:2px;">${titulo}</strong>${mensaje}`;
  requestAnimationFrame(() => { caja.style.opacity = '1'; caja.style.transform = 'none'; });
  clearTimeout(avisoTecnico.t);
  avisoTecnico.t = setTimeout(() => { caja.style.opacity = '0'; caja.style.transform = 'translateY(8px)'; }, 6000);
}

function obtenerBadgeEstatus(orden) {
  const prio = normalizarTexto(orden.prioridad || 'normal');
  const est = normalizarTexto(orden.estatus);
  const etiquetaPrioridad = prio === 'urgente' ? 'Urgente' : (prio === 'garantia' ? 'Garantía' : 'Normal');
  const iconoPrioridad = prio === 'urgente' ? 'fa-fire' : (prio === 'garantia' ? 'fa-shield-halved' : 'fa-minus');
  const clasePrioridad = prio === 'urgente' ? 'status-urgente' : (prio === 'garantia' ? 'status-garantia' : 'status-activo');
  let etiquetaEstado = orden.estatus || 'Recibido';
  let claseEstado = 'status-activo';
  if (esOrdenEntregada(orden)) {
    etiquetaEstado = 'Entregado';
    claseEstado = 'status-listo';
  } else if (esOrdenLista(orden)) {
    etiquetaEstado = 'Listo para entrega';
    claseEstado = 'status-listo';
  } else if (esOrdenCancelada(orden)) {
    etiquetaEstado = 'Cancelado';
    claseEstado = 'status-urgente';
  } else if (window.repairflowOrdenVencida?.(orden)) {
    etiquetaEstado = '<i class="fa-solid fa-clock"></i> Vencida';
    claseEstado = 'status-urgente';
  }
  return `<span class="status-badge ${clasePrioridad}"><i class="fa-solid ${iconoPrioridad}"></i> ${etiquetaPrioridad}</span><span class="status-badge ${claseEstado}" style="margin-left:4px;">${etiquetaEstado}</span>`;
}

function badgePrioridadTec(orden) {
  const html = obtenerBadgeEstatus(orden);
  return html.slice(0, html.indexOf('</span>') + 7);
}

function badgeEstadoTec(orden) {
  const html = obtenerBadgeEstatus(orden);
  return html.slice(html.indexOf('</span>') + 7).replace(' style="margin-left:4px;"', '');
}

function renderizarTablaOrdenes() {
  const tbody = document.getElementById('tablaOrdenesTecnico');
  if (!tbody) return;

  const busqueda = normalizarTexto(document.getElementById('buscarOrdenTecnico')?.value || '');
  const prioridadFiltro = normalizarTexto(document.getElementById('filtroPrioridadTecnico')?.value || '');
  const estadoFiltro = normalizarTexto(document.getElementById('filtroEstadoTecnico')?.value || '');

  const listaVisible = misOrdenesAgenda.filter(orden => {
    const estatus = normalizarTexto(orden.estatus);
    const etapa = Number(orden.etapa_index || 0);
    const esListo = etapa === 5 || estatus === 'listo para entrega';
    const esEntregado = estatus === 'entregado';
    const prio = normalizarTexto(orden.prioridad || 'normal');

    // Entregadas, canceladas y en resguardo ya no son trabajo del ingeniero
    if (esEntregado || esOrdenEntregada(orden) || esOrdenCancelada(orden)) return false;
    if (filtroActualTabla === 'activas' && esListo) return false;
    if (filtroActualTabla === 'listas' && !esListo) return false;
    if (prioridadFiltro && (prioridadFiltro === 'garantia' ? !prio.includes('garantia') && !prio.includes('reingreso') : prio !== prioridadFiltro)) return false;
    if (estadoFiltro) {
      if (estadoFiltro === 'listo' && !esListo) return false;
      if (estadoFiltro !== 'listo' && !estatus.includes(estadoFiltro)) return false;
    }

    if (!busqueda) return true;
    return normalizarTexto(orden.folio).includes(busqueda);
  });

  const ordenada = ordenarLista(listaVisible);
  const pagina = typeof window.repairflowPaginar === 'function'
    ? window.repairflowPaginar('tecnico-ordenes', ordenada, 5, 'paginadorOrdenesTecnico', renderizarTablaOrdenes)
    : ordenada;

  if (ordenada.length === 0) {
    const paginador = document.getElementById('paginadorOrdenesTecnico');
    if (paginador) paginador.innerHTML = '';
    tbody.innerHTML = `
      <tr>
        <td colspan="5" style="text-align: center; color: #64748b; padding: 20px;">
          No hay órdenes en esta vista. Prueba cambiando el filtro o la búsqueda.
        </td>
      </tr>
    `;
    return;
  }

  const abiertas = new Set([...tbody.querySelectorAll('tr.order-summary-row')]
    .filter(fila => fila.nextElementSibling && !fila.nextElementSibling.hidden)
    .map(fila => fila.dataset.folio));

  tbody.innerHTML = pagina.map(orden => {
    const fechaAsignada = orden.fecha_cita || '';
    const fechaIngreso = orden.fecha || orden.created_at || '';
    const horaInicioActual = orden.hora_cita ? orden.hora_cita.slice(0, 5) : '09:00';
    const horaFinActual = orden.hora_fin ? orden.hora_fin.slice(0, 5) : sumarMinutos(horaInicioActual, 60);
    const prioActual = normalizarTexto(orden.prioridad || 'normal');

    let claseFila = '';
    if (prioActual === 'urgente') claseFila = 'row-urgente';
    else if (prioActual === 'garantia') claseFila = 'row-garantia';
    else if (esOrdenLista(orden)) claseFila = 'row-listo';

    const folioSeguro = escaparHTMLTec(orden.folio);
    const equipoSeguro = escaparHTMLTec(orden.equipo || '—');
    const fallaSegura = escaparHTMLTec(orden.falla || orden.diagnostico || 'Sin reporte');
    const fechaIngresoTexto = escaparHTMLTec(fechaIngreso ? String(fechaIngreso).slice(0, 10) : '—');
    const fechaAsignadaTexto = escaparHTMLTec(fechaAsignada || 'Sin horario asignado');
    const notaSegura = escaparHTMLTec(orden.notas_tecnicas || '');

    return `
      <tr class="order-summary-row ${claseFila}" data-folio="${folioSeguro}">
        <td><span class="folio-chip">#${folioSeguro}</span></td>
        <td><strong class="tec-equipo">${equipoSeguro}</strong><small class="tec-falla" title="${fallaSegura}">${fallaSegura}</small></td>
        <td>${badgePrioridadTec(orden)}</td>
        <td>${badgeEstadoTec(orden)}</td>
        <td><button type="button" class="btn-expand-row" data-open-label="Más acciones" data-close-label="Ocultar" aria-expanded="false"><i class="fa-solid fa-chevron-down"></i><span class="expand-label">Más acciones</span></button></td>
      </tr>
      <tr class="order-detail-row" hidden>
        <td colspan="5">
          <div class="tec-order-details">
            <span><b>Falla / diagnóstico:</b> ${fallaSegura}</span>
            <span><b>Estatus:</b> ${escaparHTMLTec(orden.estatus || 'Recibido')}</span>
            <span><b>Fecha de ingreso:</b> ${fechaIngresoTexto}</span>
            <span><b>Horario actual:</b> ${fechaAsignadaTexto}${orden.hora_cita ? ` · ${escaparHTMLTec(orden.hora_cita.slice(0, 5))}–${escaparHTMLTec((orden.hora_fin || sumarMinutos(orden.hora_cita, 60)).slice(0, 5))}` : ''}</span>
          </div>
          ${window.rfTaller ? window.rfTaller.botonesTecnico(orden, movimientosTec[String(orden.folio)]) : ''}
          <details class="tec-inline-details tec-adjust-details">
            <summary><i class="fa-solid fa-sliders"></i> Realizar ajustes</summary>
            ${editorHorarioTec(orden, true)}
          </details>
        </td>
      </tr>
    `;
  }).join('');

  // Vuelve a abrir las filas que el técnico tenía abiertas
  tbody.querySelectorAll('tr.order-summary-row').forEach(fila => {
    if (!abiertas.has(fila.dataset.folio)) return;
    const detalle = fila.nextElementSibling;
    const boton = fila.querySelector('.btn-expand-row');
    if (!detalle || !boton) return;
    detalle.hidden = false;
    boton.setAttribute('aria-expanded', 'true');
    const icono = boton.querySelector('i');
    if (icono) icono.className = 'fa-solid fa-chevron-up';
    const etiqueta = boton.querySelector('.expand-label');
    if (etiqueta) etiqueta.textContent = boton.dataset.closeLabel || 'Ocultar';
  });
}

// ---------- Editor de horario flexible (minuto a minuto) ----------
// Se usa en la fila de la orden y dentro de "Mi calendario". Valida en vivo,
// muestra los huecos libres del día y no deja guardar si choca con otra cita.
function editorHorarioTec(orden, conNota) {
  const ini = orden.hora_cita ? String(orden.hora_cita).slice(0, 5) : '';
  const fin = orden.hora_fin ? String(orden.hora_fin).slice(0, 5) : (ini ? sumarMinutos(ini, 60) : '');
  const fecha = orden.fecha_cita || formatearFechaLocalISO(new Date());
  const id = escaparHTMLTec(orden.id);
  return `
    <div class="time-box rf-hor-editor" data-hor-id="${id}" data-hor-folio="${escaparHTMLTec(orden.folio)}" style="margin-top:8px;">
      <label>Fecha</label>
      <input type="date" class="select-status mono-time hor-fecha" value="${escaparHTMLTec(fecha)}" style="padding:6px; width:100%; max-width:none;">
      <label>Horario <small style="font-weight:500;color:#94a3b8;">(minuto a minuto)</small></label>
      <div class="row-time">
        <input type="time" class="select-status mono-time hor-ini" min="09:00" max="18:55" step="300" value="${escaparHTMLTec(ini)}" title="Hora de inicio" style="padding:6px 4px;">
        <span style="font-size:.7rem;color:#94a3b8;">a</span>
        <input type="time" class="select-status mono-time hor-fin" min="09:05" max="19:00" step="300" value="${escaparHTMLTec(fin)}" title="Hora de fin" style="padding:6px 4px;">
      </div>
      <div class="rf-hor-aviso hor-aviso"></div>
      ${conNota ? `<label>Notas</label><input type="text" class="input-note hor-nota" value="${escaparHTMLTec(orden.notas_tecnicas || '')}" placeholder="Nota breve...">` : ''}
      <div class="tec-schedule-actions">
        <button class="btn-save" type="button" data-hor-accion="guardar"><i class="fa-solid fa-floppy-disk"></i> Guardar horario</button>
        ${orden.hora_cita ? '<button class="btn-cancel-schedule" type="button" data-hor-accion="eliminar">Eliminar horario</button>' : ''}
      </div>
    </div>`;
}

// Citas propias que ocupan tiempo ese día (sin contar la orden que se edita)
function bloquesOcupadosTec(fecha, idExcluir) {
  return misOrdenesAgenda.filter(o => String(o.id) !== String(idExcluir)
    && String(o.fecha_cita || '').slice(0, 10) === fecha
    && o.hora_cita && !esOrdenEntregada(o) && !esOrdenCancelada(o))
    .map(o => {
      const ini = horaAMinutos(o.hora_cita);
      let fin = o.hora_fin ? horaAMinutos(o.hora_fin) : ini + 60;
      if (!(fin > ini)) fin = ini + 60;
      return { ini, fin, orden: o };
    });
}

function choqueHorarioTec(idOrden, fecha, minIni, minFin) {
  const b = bloquesOcupadosTec(fecha, idOrden).find(x => minIni < x.fin && minFin > x.ini);
  return b ? b.orden : null;
}

function validarEditorHorarioTec(editor) {
  if (!editor) return false;
  const id = editor.dataset.horId;
  const fecha = editor.querySelector('.hor-fecha')?.value || '';
  const ini = editor.querySelector('.hor-ini')?.value || '';
  const fin = editor.querySelector('.hor-fin')?.value || '';
  const aviso = editor.querySelector('.hor-aviso');
  const huecosEl = editor.querySelector('.hor-huecos');
  const boton = editor.querySelector('[data-hor-accion="guardar"]');
  const A = window.RFAgenda;
  if (huecosEl) huecosEl.innerHTML = fecha ? A.chipsHuecos(A.huecos(bloquesOcupadosTec(fecha, id))) : '';
  const mi = horaAMinutos(ini), mf = horaAMinutos(fin);
  const dur = (mi !== null && mf !== null) ? mf - mi : null;
  editor.querySelectorAll('[data-rf-dur]').forEach(c => c.classList.toggle('activo', Number(c.dataset.rfDur) === dur));
  let msg = '', error = true;
  if (!fecha) msg = 'Elige la fecha.';
  else if (mi === null) msg = 'Escribe la hora de inicio.';
  else if (mf === null) msg = 'Escribe la hora de fin.';
  else if (mi < A.INI || mf > A.FIN) msg = 'El horario del taller es de 9:00 a 19:00.';
  else if (mf <= mi) msg = 'La hora de fin debe ser después del inicio.';
  else {
    const choque = choqueHorarioTec(id, fecha, mi, mf);
    if (choque) msg = `Se cruza con el folio #${choque.folio} (${String(choque.hora_cita).slice(0, 5)}–${String(choque.hora_fin || sumarMinutos(choque.hora_cita, 60)).slice(0, 5)}). Ajusta el horario.`;
    else { msg = `Bloque de ${ini} a ${fin} · ${A.duracionTexto(mf - mi)}`; error = false; }
  }
  if (aviso) { aviso.textContent = msg; aviso.classList.toggle('error', error); }
  if (boton) boton.disabled = error;
  return !error;
}

document.addEventListener('input', (e) => {
  const editor = e.target.closest?.('.rf-hor-editor');
  if (editor && e.target.matches('.hor-fecha, .hor-ini, .hor-fin')) validarEditorHorarioTec(editor);
});
document.addEventListener('change', (e) => {
  const editor = e.target.closest?.('.rf-hor-editor');
  if (editor && e.target.matches('.hor-fecha, .hor-ini, .hor-fin')) validarEditorHorarioTec(editor);
});
document.addEventListener('toggle', (e) => {
  if (e.target.matches?.('details') && e.target.open) e.target.querySelectorAll('.rf-hor-editor').forEach(validarEditorHorarioTec);
}, true);
document.addEventListener('click', (e) => {
  const editor = e.target.closest('.rf-hor-editor');
  if (!editor) return;
  const iniEl = editor.querySelector('.hor-ini');
  const finEl = editor.querySelector('.hor-fin');
  const dur = e.target.closest('[data-rf-dur]');
  if (dur) {
    const mi = horaAMinutos(iniEl.value);
    if (mi === null) { validarEditorHorarioTec(editor); return; }
    finEl.value = window.RFAgenda.aHora(Math.min(window.RFAgenda.FIN, mi + Number(dur.dataset.rfDur)));
    validarEditorHorarioTec(editor);
    return;
  }
  const hueco = e.target.closest('[data-rf-hueco]');
  if (hueco) {
    // Usa el hueco conservando la duración actual (o la que quepa)
    const [hIni, hFin] = hueco.dataset.rfHueco.split('|');
    const actual = (horaAMinutos(finEl.value) || 0) - (horaAMinutos(iniEl.value) || 0);
    const quiere = actual > 0 ? actual : 30;
    iniEl.value = hIni;
    finEl.value = window.RFAgenda.aHora(Math.min(horaAMinutos(hFin), horaAMinutos(hIni) + quiere));
    validarEditorHorarioTec(editor);
    return;
  }
  const accion = e.target.closest('[data-hor-accion]');
  if (!accion || accion.disabled) return;
  if (accion.dataset.horAccion === 'guardar') guardarCambiosOrden(editor);
  else if (accion.dataset.horAccion === 'cancelar') cancelarCambiosOrden(editor);
  else if (accion.dataset.horAccion === 'eliminar') eliminarHorarioOrden(editor.dataset.horId, editor.dataset.horFolio);
});

// Relee las órdenes del técnico sin repintar (para validar contra lo más reciente)
async function releerMisOrdenesTec() {
  const nombre = localStorage.getItem('userName');
  if (typeof supabaseClient === 'undefined' || !nombre) return;
  const { data, error } = await supabaseClient.from('ordenes').select('*');
  if (error || !data) return;
  const buscado = normalizarTexto(nombre);
  misOrdenesAgenda = ordenarLista(data.filter(o => normalizarTexto(o.tecnico).includes(buscado)));
}

async function guardarCambiosOrden(editor) {
  if (!editor || !editor.dataset) return;
  const idOrden = editor.dataset.horId;
  const folioOrden = editor.dataset.horFolio;
  const boton = editor.querySelector('[data-hor-accion="guardar"]');
  const notaEl = editor.querySelector('.hor-nota');
  const orden = misOrdenesAgenda.find(o => String(o.id) === String(idOrden));
  const nuevaNota = notaEl ? notaEl.value.trim() : (orden?.notas_tecnicas || '');
  const nuevaFecha = editor.querySelector('.hor-fecha').value;
  const horaInicio = editor.querySelector('.hor-ini').value;
  const horaFin = editor.querySelector('.hor-fin').value;

  if (boton) boton.disabled = true;
  // Validar contra lo más reciente: recepción pudo reservar ese espacio hace un momento
  await releerMisOrdenesTec();
  if (!validarEditorHorarioTec(editor)) return;

  // El técnico SOLO actualiza su horario y su nota.
  // No modifica estatus, etapa, prioridad ni cobros.
  const { error } = await supabaseClient
    .from('ordenes')
    .update({
      notas_tecnicas: nuevaNota,
      fecha_cita: nuevaFecha,
      hora_cita: horaInicio,
      hora_fin: horaFin
    })
    .eq('id', idOrden);

  if (error) {
    alert('Error al actualizar el horario: ' + error.message);
    if (boton) boton.disabled = false;
    return;
  }

  const usuarioTecnico = localStorage.getItem('userName') || 'Técnico';
  await supabaseClient
    .from('historial_orden')
    .insert([{
      folio: String(folioOrden),
      usuario: usuarioTecnico,
      accion: 'Horario actualizado por técnico',
      detalle: `Nuevo bloque: ${nuevaFecha} de ${horaInicio} a ${horaFin}${nuevaNota ? ` • Nota: ${nuevaNota}` : ''}`
    }]);

  const aviso = editor.querySelector('.hor-aviso');
  if (aviso) { aviso.textContent = 'Horario guardado. Recepción ya lo ve en su agenda.'; aviso.classList.remove('error'); }
  await cargarMisOrdenes(usuarioTecnico, { forzar: true });
}

function cancelarCambiosOrden(editor) {
  if (!editor || !editor.dataset) return;
  const orden = misOrdenesAgenda.find(item => String(item.id) === String(editor.dataset.horId));
  if (!orden) return;
  const ini = orden.hora_cita ? String(orden.hora_cita).slice(0, 5) : '';
  editor.querySelector('.hor-fecha').value = orden.fecha_cita || formatearFechaLocalISO(new Date());
  editor.querySelector('.hor-ini').value = ini;
  editor.querySelector('.hor-fin').value = orden.hora_fin ? String(orden.hora_fin).slice(0, 5) : (ini ? sumarMinutos(ini, 60) : '');
  const nota = editor.querySelector('.hor-nota');
  if (nota) nota.value = orden.notas_tecnicas || '';
  validarEditorHorarioTec(editor);
}

// Eliminar: el equipo deja de ser del técnico y pasa a "Por asignar" en recepción
async function eliminarHorarioOrden(idOrden, folioOrden) {
  const orden = misOrdenesAgenda.find(o => String(o.id) === String(idOrden));
  const texto = `<b>#${escaparHTMLTec(folioOrden)}${orden?.equipo ? ' · ' + escaparHTMLTec(orden.equipo) : ''}</b> ya no será tuyo: se quita de tus órdenes y se libera tu horario.<br><br>Recepción lo verá en <b>Por asignar</b> para dárselo a otra persona. La orden, sus notas e historial se conservan.`;
  const seguro = window.rfTaller?.confirmar
    ? await window.rfTaller.confirmar({ kicker: `#${folioOrden}`, titulo: '¿Seguro que quieres eliminarlo?', texto, boton: 'Sí, eliminar' })
    : confirm(`¿Seguro? El folio #${folioOrden} ya no será tuyo y pasará a "Por asignar" en recepción.`);
  if (!seguro) return;
  const { error } = await supabaseClient
    .from('ordenes')
    .update({ tecnico: null, fecha_cita: null, hora_cita: null, hora_fin: null })
    .eq('id', idOrden);
  if (error) {
    alert('No se pudo eliminar: ' + error.message);
    return;
  }
  const usuarioTecnico = localStorage.getItem('userName') || 'Técnico';
  await supabaseClient.from('historial_orden').insert([{
    folio: String(folioOrden),
    usuario: usuarioTecnico,
    accion: 'Pendiente de asignar',
    detalle: `${usuarioTecnico} dejó el equipo y liberó su horario. Pasa a "Por asignar" en recepción.`
  }]);
  await cargarMisOrdenes(usuarioTecnico, { forzar: true });
  avisoTecnico('Equipo liberado', `#${folioOrden} ya no está en tus órdenes. Recepción lo asignará a otra persona.`);
}

function obtenerDiasSemanaLunesASabado(fechaReferencia) {
  const copia = new Date(
    fechaReferencia.getFullYear(),
    fechaReferencia.getMonth(),
    fechaReferencia.getDate(),
    12, 0, 0
  );
  const diaSemana = copia.getDay();
  const diffALunes = diaSemana === 0 ? -6 : 1 - diaSemana;
  copia.setDate(copia.getDate() + diffALunes);

  // Semana completa (lunes a domingo): las flechas recorren día por día y el día elegido siempre debe tener su cuadrito
  const nombresDias = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  const dias = [];

  for (let i = 0; i < 7; i++) {
    const d = new Date(copia.getFullYear(), copia.getMonth(), copia.getDate() + i, 12, 0, 0);
    const iso = formatearFechaLocalISO(d);
    const diaNum = d.toLocaleDateString('es-MX', { day: '2-digit', month: 'short' });
    dias.push({
      nombre: nombresDias[i],
      iso,
      etiqueta: `${nombresDias[i]} ${diaNum}`
    });
  }
  return dias;
}

function citasDelDiaTecnico(diaISO) {
  return misOrdenesAgenda.filter(orden => {
    const fechaOrden = String(orden.fecha_cita || orden.fecha || '').slice(0, 10);
    return fechaOrden === diaISO
      && Boolean(orden.hora_cita)
      && !esOrdenEntregada(orden)
      && !esOrdenCancelada(orden);
  }).sort((a, b) => String(a.hora_cita).localeCompare(String(b.hora_cita)));
}

function renderizarCalendarioPersonalTecnico() {
  const semana = document.getElementById('encabezadoSemanaTecnico');
  const lista = document.getElementById('cuerpoSemanaTecnico');
  const rangoTexto = document.getElementById('rangoSemanaTecnico');
  if (!semana || !lista) return;

  if (!renderizarCalendarioPersonalTecnico.listo) {
    renderizarCalendarioPersonalTecnico.listo = true;
    semana.addEventListener('click', evento => {
      const dia = evento.target.closest('[data-dia-tec]');
      if (!dia) return;
      const [a, m, d] = dia.dataset.diaTec.split('-').map(Number);
      fechaBaseSemanaTec = new Date(a, m - 1, d, 12, 0, 0);
      renderizarCalendarioPersonalTecnico();
    });
    document.getElementById('btnHoyTec')?.addEventListener('click', () => {
      fechaBaseSemanaTec = new Date();
      renderizarCalendarioPersonalTecnico();
    });
  }

  const fechaDia = new Date(fechaBaseSemanaTec.getFullYear(), fechaBaseSemanaTec.getMonth(), fechaBaseSemanaTec.getDate(), 12, 0, 0);
  const diaISO = formatearFechaLocalISO(fechaDia);
  const hoyISO = formatearFechaLocalISO(new Date());

  // Tira de la semana (lunes a domingo)
  semana.innerHTML = obtenerDiasSemanaLunesASabado(fechaDia).map(dia => {
    const n = citasDelDiaTecnico(dia.iso).length;
    const numero = Number(dia.iso.slice(8, 10));
    const clases = ['mi-agenda-dia'];
    if (dia.iso === diaISO) clases.push('activo');
    if (dia.iso === hoyISO) clases.push('es-hoy');
    return `<button type="button" class="${clases.join(' ')}" data-dia-tec="${dia.iso}" role="tab" aria-selected="${dia.iso === diaISO}" title="${n} cita(s)"><span>${dia.nombre}</span><strong>${numero}</strong>${n ? '<i></i>' : ''}</button>`;
  }).join('');

  const citas = citasDelDiaTecnico(diaISO);
  const etiqueta = fechaDia.toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long' });
  if (rangoTexto) rangoTexto.innerHTML = `${escaparHTMLTec(etiqueta.charAt(0).toUpperCase() + etiqueta.slice(1))}<small>· ${citas.length} cita(s)</small>`;

  if (!citas.length) {
    lista.innerHTML = '<li class="mi-agenda-vacio"><i class="fa-regular fa-calendar-check"></i>No tienes citas este día.</li>';
    return;
  }

  const ahora = new Date();
  const minAhora = ahora.getHours() * 60 + ahora.getMinutes();
  const aMin = h => { const [hh, mm] = String(h).slice(0, 5).split(':').map(Number); return hh * 60 + (mm || 0); };
  let lineaAhoraPuesta = diaISO !== hoyISO;
  let html = '';
  citas.forEach(orden => {
    const inicio = String(orden.hora_cita).slice(0, 5);
    const fin = String(orden.hora_fin || sumarMinutos(orden.hora_cita, 60)).slice(0, 5);
    if (!lineaAhoraPuesta && aMin(inicio) > minAhora) {
      html += '<li class="mi-agenda-ahora" aria-hidden="true"><span>Ahora</span><i></i></li>';
      lineaAhoraPuesta = true;
    }
    const falla = orden.falla || orden.diagnostico || 'Sin descripción de falla';
    const urgente = normalizarTexto(orden.prioridad) === 'urgente';
    const pasada = diaISO < hoyISO || (diaISO === hoyISO && aMin(fin) < minAhora);
    html += `<li class="mi-agenda-item">
      <div class="mi-agenda-hora">${inicio}<small>${fin}</small></div>
      <details class="mi-agenda-cita${urgente ? ' urgente' : ''}${pasada ? ' pasada' : ''}">
        <summary><strong>#${escaparHTMLTec(orden.folio)} · ${escaparHTMLTec(orden.equipo || 'Equipo')}</strong><em class="mi-agenda-estado">${window.repairflowOrdenVencida?.(orden) ? 'Vencida' : escaparHTMLTec(orden.estatus || 'Recibido')}</em><small>${escaparHTMLTec(falla)}</small></summary>
        <div class="mi-agenda-detalle">
          <div class="mi-agenda-badges">${obtenerBadgeEstatus(orden)}</div>
          <p><b>Falla:</b> ${escaparHTMLTec(falla)}</p>
          ${orden.notas_tecnicas ? `<p><b>Nota técnica:</b> ${escaparHTMLTec(orden.notas_tecnicas)}</p>` : ''}
          ${urgente ? '<p><b>Prioridad:</b> Urgente</p>' : ''}
          <details class="mi-agenda-ajustar">
            <summary><i class="fa-solid fa-clock-rotate-left"></i> Ajustar horario</summary>
            ${editorHorarioTec(orden, false)}
          </details>
        </div>
      </details>
    </li>`;
  });
  lista.innerHTML = html;
}
