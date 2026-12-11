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

  // Pasos que ve el cliente. Solo avanzan con acciones reales del taller:
  //  1) Recepción: completa en cuanto se registra el equipo (aunque la cita se venza).
  //  2) Reparación: inicia cuando el técnico pide pieza o elige reparar sin pieza.
  //  3) Listo para entrega: cuando el técnico marca "Terminé"; luego "Entregado".
  const PASOS = ['Recepción del equipo', 'Reparación', 'Listo para entrega'];

  // Situación para el cliente según el estatus del taller
  function situacionCliente(estatus) {
    const t = String(estatus || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    if (t === 'entregado') return { paso: 3, etiqueta: 'Equipo entregado', tono: 'listo', nota: 'Entregado' };
    if (/resguardo|abandon/.test(t)) return { paso: 2, etiqueta: estatus, tono: 'alerta', nota: 'Listo para recoger' };
    if (/listo/.test(t)) return { paso: 2, etiqueta: 'Listo para entrega', tono: 'listo', nota: 'Listo para recoger' };
    if (/cancel/.test(t)) return { paso: 1, etiqueta: estatus, tono: 'alerta', nota: 'Detenida' };
    if (/espera/.test(t)) return { paso: 1, etiqueta: 'Esperando pieza', tono: '', nota: 'Esperando pieza' };
    if (/repara|prueba/.test(t)) return { paso: 1, etiqueta: 'En reparación', tono: '', nota: 'En curso' };
    // Recibido, En diagnóstico o En proceso: el técnico aún no indica cómo se reparará
    return { paso: 1, etiqueta: 'Equipo recibido', tono: '', nota: 'Por iniciar', sinIniciar: true };
  }

  const escapar = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function avisar(texto) {
    mensaje.textContent = texto;
    mensaje.classList.toggle('visible', Boolean(texto));
  }

  // ---- Actualización automática del folio abierto ----
  // 1) Aviso instantáneo de Supabase (Realtime) si la tabla lo tiene habilitado.
  // 2) Respaldo: se vuelve a consultar cada 15 s y al regresar a la pestaña.
  const CADA_MS = 5000;
  let folioVigilado = null;   // { limpio, raw }
  let firmaActual = '';
  let temporizador = 0;
  let canal = null;

  function dejarDeVigilar() {
    folioVigilado = null;
    firmaActual = '';
    clearInterval(temporizador);
    temporizador = 0;
    if (canal) { supabaseClient.removeChannel(canal); canal = null; }
  }

  function vigilar(orden, folioRaw) {
    dejarDeVigilar();
    folioVigilado = { limpio: String(orden.folio), raw: folioRaw };
    firmaActual = firma(orden);
    temporizador = setInterval(() => { if (!document.hidden) refrescar(); }, CADA_MS);
    try {
      canal = supabaseClient.channel(`cliente-folio-${orden.folio}`)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'ordenes', filter: `folio=eq.${orden.folio}` }, () => refrescar())
        .subscribe();
    } catch (e) { canal = null; } // sin Realtime queda la revisión periódica
  }

  // Solo importa lo que el cliente ve: si no cambió, no se vuelve a dibujar
  const firma = o => [o.estatus, o.etapa_index, o.tecnico, o.equipo, o.tipo_dispositivo].join('|');

  async function refrescar() {
    if (!folioVigilado) return;
    const { limpio, raw } = folioVigilado;
    const { data: orden, error } = await supabaseClient.from('ordenes').select('*')
      .or(`folio.eq.${limpio},folio.eq.${raw}`).maybeSingle();
    if (error || !orden || !folioVigilado || String(orden.folio) !== limpio) return;
    const nueva = firma(orden);
    if (nueva === firmaActual) return;
    firmaActual = nueva;
    pintarOrden(orden);
    // Aviso discreto de que el estado cambió
    statusResult.classList.remove('cli-recien');
    void statusResult.offsetWidth;
    statusResult.classList.add('cli-recien');
    const aviso = document.getElementById('cliActualizado');
    if (aviso) {
      aviso.textContent = `Actualizado a las ${new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}`;
      aviso.hidden = false;
    }
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden) refrescar(); });
  window.addEventListener('focus', () => refrescar());

  function limpiar() {
    dejarDeVigilar();
    const aviso = document.getElementById('cliActualizado');
    if (aviso) aviso.hidden = true;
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
        dejarDeVigilar();
        statusResult.classList.remove('visible');
        avisar(`No encontramos ninguna orden con el folio "${folioRaw}". Revisa el número en tu ticket.`);
        return;
      }

      pintarOrden(orden);
      const aviso = document.getElementById('cliActualizado');
      if (aviso) aviso.hidden = true;
      vigilar(orden, folioRaw);
    } catch (err) {
      console.error('Error de ejecución:', err);
      avisar('Error de conexión con el servidor. Revisa tu internet e intenta de nuevo.');
    } finally {
      btnBuscar.disabled = false;
      btnBuscar.innerHTML = textoBoton;
    }
  });

  // Dibuja el estado y la línea de avance de una orden
  function pintarOrden(orden) {
      const s = situacionCliente(orden.estatus);

      document.getElementById('resFolio').textContent = `#${orden.folio}`;
      const badge = document.getElementById('resEstado');
      badge.className = 'cli-estado' + (s.tono ? ` ${s.tono}` : '');
      const icono = s.tono === 'listo' ? 'fa-circle-check' : (s.tono === 'alerta' ? 'fa-circle-exclamation' : (s.sinIniciar ? 'fa-box' : 'fa-gear'));
      badge.innerHTML = `<i class="fa-solid ${icono}"></i> ${escapar(s.etiqueta)}`;
      document.getElementById('resEquipo').textContent = [orden.tipo_dispositivo, orden.equipo].filter(Boolean).join(' · ') || 'Equipo no especificado';
      document.getElementById('resTecnico').textContent = orden.tecnico || 'Por asignar';

      // Línea de avance
      // El último paso cuenta como hecho al quedar listo (y al entregarse)
      const listo = s.paso >= 2 && s.nota !== 'Detenida';
      document.getElementById('timelineTableBody').innerHTML = PASOS.map((nombre, i) => {
        const hecho = i < s.paso || (i === 2 && listo);
        // "Por iniciar" y "Detenida" se ven como pendientes, no como paso en curso
        const actual = !hecho && i === s.paso && !s.sinIniciar && s.nota !== 'Detenida';
        const clase = hecho ? 'hecho' : (actual ? 'actual' : '');
        const icono = hecho ? '<i class="fa-solid fa-check"></i>' : (actual ? '<i class="fa-solid fa-circle" style="font-size:.45rem"></i>' : i + 1);
        let nota = hecho ? 'Completado' : 'Pendiente';
        if (i === s.paso && !hecho) nota = s.nota;
        if (i === 2 && listo) nota = s.nota;
        return `<li class="cli-paso ${clase}"><span class="cli-punto">${icono}</span><div class="cli-paso-txt"><strong>${nombre}</strong><small>${nota}</small></div></li>`;
      }).join('');

      statusResult.classList.add('visible');
  }

  folioInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') btnBuscar.click();
  });
});
