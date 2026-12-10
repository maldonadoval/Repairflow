// Configuración de Supabase
const SUPABASE_URL = 'https://uqfyqlrjlbdceqvzelqa.supabase.co';
const SUPABASE_KEY = 'sb_publishable__pozxqq4r1_pJ6QhYzMBMA_309QG9Y6';

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

document.addEventListener('DOMContentLoaded', () => {
  const btnBuscar = document.getElementById('btnBuscar');
  const btnLimpiar = document.getElementById('btnLimpiar');
  const folioInput = document.getElementById('folioInput');
  const statusResult = document.getElementById('statusResult');
  const mensaje = document.getElementById('cliMensaje');
  const textoBoton = btnBuscar.innerHTML;

  // Flujo completo de estados del producto (índices 0 a 4)
  const estadosFlujo = [
    { etapa: 'Recepción y cotización', estado: 'Cotización aprobada' },
    { etapa: 'Diagnóstico técnico', estado: 'En diagnóstico / revisión' },
    { etapa: 'Reparación en taller', estado: 'En proceso de reparación' },
    { etapa: 'Pruebas de calidad', estado: 'Pruebas finales' },
    { etapa: 'Entrega al cliente', estado: 'Listo para entrega' }
  ];

  const escapar = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function avisar(texto) {
    mensaje.textContent = texto;
    mensaje.classList.toggle('visible', Boolean(texto));
  }

  function limpiar() {
    folioInput.value = '';
    statusResult.classList.remove('visible');
    document.getElementById('timelineTableBody').innerHTML = '';
    avisar('');
    folioInput.focus();
  }
  btnLimpiar?.addEventListener('click', limpiar);
  folioInput.addEventListener('input', () => avisar(''));

  btnBuscar.addEventListener('click', async () => {
    const folioRaw = folioInput.value.trim();
    const folioLimpio = folioRaw.replace(/[^0-9]/g, '');

    if (!folioLimpio) {
      avisar('Escribe un número de folio válido (ej. 202938).');
      folioInput.focus();
      return;
    }

    avisar('');
    btnBuscar.disabled = true;
    btnBuscar.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Buscando...';

    try {
      const { data: orden, error } = await supabaseClient
        .from('ordenes')
        .select('*')
        .or(`folio.eq.${folioLimpio},folio.eq.${folioRaw}`)
        .maybeSingle();

      if (error) {
        console.error('Error al consultar Supabase:', error);
        avisar('Ocurrió un error al consultar la orden. Intenta de nuevo.');
        return;
      }

      if (!orden) {
        statusResult.classList.remove('visible');
        avisar(`No encontramos ninguna orden con el folio "${folioRaw}". Revisa el número en tu ticket.`);
        return;
      }

      // Convertir etapa_index (1..5 guardado por el taller) a índice del arreglo (0..4)
      let etapaActualIndex = 0;
      if (typeof orden.etapa_index === 'number' && orden.etapa_index >= 1) {
        etapaActualIndex = Math.min(orden.etapa_index - 1, estadosFlujo.length - 1);
      }

      const estatusTxt = (orden.estatus || '').toLowerCase();
      const yaEntregado = estatusTxt === 'entregado';
      if (yaEntregado) etapaActualIndex = estadosFlujo.length; // todas completadas
      const enEntrega = !yaEntregado && etapaActualIndex === estadosFlujo.length - 1;
      const detenido = /cancel|abandon|resguardo/.test(estatusTxt);

      const estadoInfo = estadosFlujo[etapaActualIndex] || estadosFlujo[estadosFlujo.length - 1];
      const etiquetaEstado = yaEntregado
        ? 'Equipo entregado'
        : (orden.estatus && orden.estatus !== 'Recibido' ? orden.estatus : estadoInfo.estado);

      document.getElementById('resFolio').textContent = `#${orden.folio}`;
      const badge = document.getElementById('resEstado');
      badge.className = 'cli-estado' + (yaEntregado || enEntrega ? ' listo' : '') + (detenido ? ' alerta' : '');
      badge.innerHTML = `<i class="fa-solid ${yaEntregado || enEntrega ? 'fa-circle-check' : (detenido ? 'fa-circle-exclamation' : 'fa-gear')}"></i> ${escapar(etiquetaEstado)}`;
      document.getElementById('resEquipo').textContent = [orden.tipo_dispositivo, orden.equipo].filter(Boolean).join(' · ') || 'Equipo no especificado';
      document.getElementById('resTecnico').textContent = orden.tecnico || 'Por asignar';

      // Línea de avance
      document.getElementById('timelineTableBody').innerHTML = estadosFlujo.map((item, index) => {
        const hecho = index < etapaActualIndex || (enEntrega && index === estadosFlujo.length - 1);
        const actual = !hecho && index === etapaActualIndex;
        const clase = hecho ? 'hecho' : (actual ? 'actual' : '');
        const icono = hecho ? '<i class="fa-solid fa-check"></i>' : (actual ? '<i class="fa-solid fa-circle" style="font-size:.45rem"></i>' : index + 1);
        const nota = hecho ? (index === estadosFlujo.length - 1 ? (yaEntregado ? 'Entregado' : 'Listo para recoger') : 'Completado') : (actual ? 'En curso' : 'Pendiente');
        return `<li class="cli-paso ${clase}"><span class="cli-punto">${icono}</span><div class="cli-paso-txt"><strong>${item.etapa}</strong><small>${nota}</small></div></li>`;
      }).join('');

      statusResult.classList.add('visible');
    } catch (err) {
      console.error('Error de ejecución:', err);
      avisar('Error de conexión con el servidor. Revisa tu internet e intenta de nuevo.');
    } finally {
      btnBuscar.disabled = false;
      btnBuscar.innerHTML = textoBoton;
    }
  });

  folioInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') btnBuscar.click();
  });
});
