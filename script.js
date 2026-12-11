// Configuración de Supabase
const SUPABASE_URL = 'https://uqfyqlrjlbdceqvzelqa.supabase.co';
const SUPABASE_KEY = 'sb_publishable__pozxqq4r1_pJ6QhYzMBMA_309QG9Y6'; 

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

window.REPAIRFLOW_ESTADOS_BASE = [
    { nombre: 'Recibido', grupo: 'proceso', orden: 10 },
    { nombre: 'En diagnóstico', grupo: 'proceso', orden: 30 },
    { nombre: 'Esperando pieza', grupo: 'proceso', orden: 35 },
    { nombre: 'En reparación', grupo: 'proceso', orden: 40 },
    { nombre: 'Listo para entrega', grupo: 'listo', orden: 60 },
    { nombre: 'Entregado', grupo: 'entregado', orden: 70 },
    { nombre: 'Cancelado', grupo: 'cancelado', orden: 80 },
    { nombre: 'En resguardo', grupo: 'resguardo', orden: 90 }
];
window.REPAIRFLOW_ESTADOS = [...window.REPAIRFLOW_ESTADOS_BASE];

window.repairflowNormalizar = function (texto) {
    return String(texto || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
};

window.cargarCatalogoEstadosOrden = async function () {
    try {
        const { data, error } = await supabaseClient
            .from('estados_orden')
            .select('nombre, grupo, orden, activo')
            .eq('activo', true)
            .order('orden', { ascending: true });
        if (!error && Array.isArray(data) && data.length) {
            window.REPAIRFLOW_ESTADOS = data;
            return data;
        }
    } catch (error) {
        console.warn('Catálogo de estados no disponible; se usarán los estados base.', error);
    }
    window.REPAIRFLOW_ESTADOS = [...window.REPAIRFLOW_ESTADOS_BASE];
    return window.REPAIRFLOW_ESTADOS;
};

window.poblarSelectEstadosOrden = function (select, etiquetaInicial = 'Todos los estados') {
    if (!select) return;
    const actual = select.value;
    const estados = window.REPAIRFLOW_ESTADOS || window.REPAIRFLOW_ESTADOS_BASE;
    select.innerHTML = `<option value="">${etiquetaInicial}</option>` + estados.map(estado => {
        const opcion = document.createElement('option');
        opcion.value = estado.nombre;
        opcion.textContent = estado.nombre;
        return opcion.outerHTML;
    }).join('');
    if (actual && estados.some(estado => window.repairflowNormalizar(estado.nombre) === window.repairflowNormalizar(actual))) {
        select.value = estados.find(estado => window.repairflowNormalizar(estado.nombre) === window.repairflowNormalizar(actual)).nombre;
    }
};

window.repairflowGrupoEstado = function (nombre) {
    const buscado = window.repairflowNormalizar(nombre);
    const estado = (window.REPAIRFLOW_ESTADOS || []).find(item => window.repairflowNormalizar(item.nombre) === buscado);
    if (estado) return estado.grupo || 'proceso';
    if (buscado.includes('cancel')) return 'cancelado';
    if (buscado.includes('resguardo') || buscado.includes('abandon')) return 'resguardo';
    if (buscado.includes('entregado') || buscado.includes('completado')) return 'entregado';
    if (buscado.includes('listo')) return 'listo';
    return 'proceso';
};

// Vencida: el horario de la cita ya terminó y el equipo sigue en taller (no está listo ni entregado)
window.repairflowOrdenVencida = function (orden) {
    if (!orden || !orden.fecha_cita || !orden.hora_cita) return false;
    if (window.repairflowGrupoEstado(orden.estatus) !== 'proceso') return false;
    const [h, m] = String(orden.hora_fin || orden.hora_cita).slice(0, 5).split(':').map(Number);
    const fin = new Date(String(orden.fecha_cita).slice(0, 10) + 'T00:00:00');
    fin.setHours(h || 0, (m || 0) + (orden.hora_fin ? 0 : 60), 0, 0);
    return fin < new Date();
};
window.repairflowChipVencida = function (orden) {
    return window.repairflowOrdenVencida(orden)
        ? '<span class="rf-chip-vencida" title="El horario de la cita ya terminó y el equipo no se ha marcado como listo" style="display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;font-size:.68rem;font-weight:700;white-space:nowrap;vertical-align:middle;"><i class="fa-solid fa-clock"></i> Vencida</span>'
        : '';
};

window.repairflowEstadoFinalizado = nombre => ['listo', 'entregado'].includes(window.repairflowGrupoEstado(nombre));
window.repairflowEstadoEntregado = nombre => window.repairflowGrupoEstado(nombre) === 'entregado';
window.repairflowEstadoCancelado = nombre => window.repairflowGrupoEstado(nombre) === 'cancelado';
window.repairflowEstadoResguardo = nombre => window.repairflowGrupoEstado(nombre) === 'resguardo';

window.REPAIRFLOW_PAGINAS = window.REPAIRFLOW_PAGINAS || Object.create(null);
window.repairflowResetPagina = function (clave) {
    window.REPAIRFLOW_PAGINAS[clave] = 0;
};
/* ---------------------------------------------------------
   Paginación adaptable: en pantallas de escritorio, las tablas que
   viven dentro de un contenedor .rf-fit muestran tantas filas como
   quepan en el alto disponible (sin scroll de página ni huecos).
   --------------------------------------------------------- */
window.REPAIRFLOW_PAG_REG = window.REPAIRFLOW_PAG_REG || Object.create(null);
const RF_FIT_MEDIA = window.matchMedia ? window.matchMedia('(min-width: 1000px) and (min-height: 560px)') : null;

function rfContenedorTabla(idControles) {
    const controles = document.getElementById(idControles);
    if (!controles || !controles.closest('.rf-fit')) return null;
    const seccion = controles.closest('.table-section, section, .card, .rf-fit-card');
    const tabla = seccion && seccion.querySelector('table');
    return tabla ? tabla.parentElement : null;
}

// Las tablas con filas estiradas (.rf-filas-llenas) se miden a su alto natural
function rfFilasQueCaben(idControles, base) {
    const envoltura = rfContenedorTabla(idControles);
    const estirada = envoltura && envoltura.classList.contains('rf-filas-llenas');
    if (estirada) envoltura.classList.remove('rf-filas-llenas');
    try { return rfFilasQueCabenMedir(idControles, base); }
    finally { if (estirada) envoltura.classList.add('rf-filas-llenas'); }
}

function rfFilasQueCabenMedir(idControles, base) {
    if (!RF_FIT_MEDIA || !RF_FIT_MEDIA.matches) return base;
    const envoltura = rfContenedorTabla(idControles);
    if (!envoltura || !envoltura.offsetParent) return null;
    const alto = envoltura.clientHeight;
    if (alto < 60) return null;
    const tabla = envoltura.querySelector('table');
    const encabezado = tabla.tHead ? tabla.tHead.offsetHeight : 36;
    const cuerpo = tabla.tBodies[0];
    const filas = cuerpo ? Array.from(cuerpo.rows).filter(fila =>
        !fila.hidden && !fila.classList.contains('order-detail-row') && fila.cells.length >= 2 && fila.offsetHeight) : [];

    // Tablas mostradas como cuadrícula de tarjetas (p. ej. panel técnico)
    if (cuerpo && getComputedStyle(cuerpo).display === 'grid') {
        const estilo = getComputedStyle(cuerpo);
        const separacion = parseFloat(estilo.rowGap) || 0;
        const columnas = Math.max(1, estilo.gridTemplateColumns.split(' ').filter(Boolean).length);
        const altoTarjeta = (filas[0] ? filas[0].offsetHeight : 110) + separacion;
        const renglones = Math.max(1, Math.floor((alto - encabezado + separacion) / altoTarjeta));
        return Math.max(2, Math.min(40, renglones * columnas));
    }

    // Altura típica (mediana) para que una fila con texto largo no reduzca toda la página
    const alturas = filas.map(fila => fila.offsetHeight).sort((a, b) => a - b);
    // Se usa la fila más alta para que la tabla nunca necesite barra de desplazamiento
    const altoFila = alturas.length ? alturas[alturas.length - 1] : 44;
    // Cuenta las filas ya dibujadas que caben completas; si sobra espacio, estima cuántas más entran
    let caben = Math.floor((alto - encabezado - 2) / altoFila);
    if (filas.length) {
        envoltura.scrollTop = 0;
        const limite = envoltura.getBoundingClientRect().top + alto - 2;
        const completas = filas.filter(fila => fila.getBoundingClientRect().bottom <= limite).length;
        if (completas < filas.length) caben = completas;
        else caben = completas + Math.floor((limite - filas[filas.length - 1].getBoundingClientRect().bottom) / altoFila);
    }
    // Máximo 8 filas por página: tablas cortas y fáciles de leer
    return Math.max(3, Math.min(8, caben));
}

let rfAjusteProgramado = 0;
window.repairflowRevisarAjusteTablas = function () {
    clearTimeout(rfAjusteProgramado);
    rfAjusteProgramado = setTimeout(() => {
        Object.keys(window.REPAIRFLOW_PAG_REG).forEach(clave => {
            const reg = window.REPAIRFLOW_PAG_REG[clave];
            const filas = rfFilasQueCaben(reg.idControles, reg.base);
            if (filas === null || filas === reg.usado || typeof reg.alCambiar !== 'function') return;
            if (reg.reintentos > 3) return;
            reg.reintentos = (reg.reintentos || 0) + 1;
            reg.alCambiar();
        });
    }, 30);
};

let rfTemporizadorResize = 0;
window.addEventListener('resize', () => {
    clearTimeout(rfTemporizadorResize);
    rfTemporizadorResize = setTimeout(() => {
        Object.values(window.REPAIRFLOW_PAG_REG).forEach(reg => { reg.reintentos = 0; });
        window.repairflowRevisarAjusteTablas();
    }, 180);
});
document.addEventListener('click', evento => {
    if (!evento.target.closest('[data-tab], .nav-item, .nav-tab, .tab-btn, .rf-tab')) return;
    Object.values(window.REPAIRFLOW_PAG_REG).forEach(reg => { reg.reintentos = 0; });
    setTimeout(window.repairflowRevisarAjusteTablas, 60);
});

window.repairflowPaginar = function (clave, elementos, tamanoBase, idControles, alCambiar) {
    const previo = window.REPAIRFLOW_PAG_REG[clave];
    const calculado = rfFilasQueCaben(idControles, tamanoBase);
    const tamano = calculado || (previo && previo.usado) || tamanoBase;
    window.REPAIRFLOW_PAG_REG[clave] = {
        idControles,
        alCambiar,
        base: tamanoBase,
        usado: tamano,
        reintentos: previo && previo.usado === tamano ? 0 : (previo ? previo.reintentos || 0 : 0)
    };
    if (calculado === null || calculado !== tamano) window.repairflowRevisarAjusteTablas();
    else setTimeout(window.repairflowRevisarAjusteTablas, 0);
    const total = elementos.length;
    const paginas = Math.max(1, Math.ceil(total / tamano));
    const estado = window.REPAIRFLOW_PAGINAS[clave] || (window.REPAIRFLOW_PAGINAS[clave] = 0);
    if (estado >= paginas) window.REPAIRFLOW_PAGINAS[clave] = paginas - 1;
    const pagina = window.REPAIRFLOW_PAGINAS[clave];
    // Página llena: las filas se reparten el alto de la tabla para que no quede espacio en blanco abajo.
    // La última página (incompleta) conserva el alto normal de sus filas.
    const envoltura = rfContenedorTabla(idControles);
    if (envoltura) {
        const cuerpo = envoltura.querySelector('table')?.tBodies[0];
        const enTarjetas = cuerpo && getComputedStyle(cuerpo).display === 'grid';
        const llena = RF_FIT_MEDIA && RF_FIT_MEDIA.matches && !enTarjetas && total > 0 && (pagina + 1) * tamano <= total;
        envoltura.classList.toggle('rf-filas-llenas', !!llena);
    }
    const contenedor = document.getElementById(idControles);
    if (contenedor) {
        if (!total) {
            contenedor.innerHTML = '';
        } else {
            contenedor.innerHTML = `<button type="button" class="pagination-step" data-page-step="-1" ${pagina === 0 ? 'disabled' : ''}>Anterior</button><span>Página ${pagina + 1} de ${paginas} · ${total} registros</span><button type="button" class="pagination-step" data-page-step="1" ${pagina >= paginas - 1 ? 'disabled' : ''}>Siguiente</button>`;
            contenedor.onclick = evento => {
                const boton = evento.target.closest('[data-page-step]');
                if (!boton || boton.disabled) return;
                const siguiente = Math.max(0, Math.min(paginas - 1, window.REPAIRFLOW_PAGINAS[clave] + Number(boton.dataset.pageStep)));
                window.REPAIRFLOW_PAGINAS[clave] = siguiente;
                if (typeof alCambiar === 'function') alCambiar();
            };
        }
    }
    return elementos.slice(pagina * tamano, (pagina + 1) * tamano);
};

document.addEventListener('DOMContentLoaded', () => {
    // Secciones principales del panel derecho
    const authMainSection = document.getElementById('authMainSection');
    const forgotPasswordSection = document.getElementById('forgotPasswordSection');
    const resetPasswordSection = document.getElementById('resetPasswordSection');

    // Elementos de Login / Registro
    const loginForm = document.getElementById('loginForm');
    const formTitle = document.getElementById('formTitle');
    const formSub = document.getElementById('formSub');
    const nombreGroup = document.getElementById('nombreGroup');
    const nombreInput = document.getElementById('nombre');
    const emailInput = document.getElementById('email');
    const passwordInput = document.getElementById('password');
    const passwordRequirements = document.getElementById('passwordRequirements');
    const rememberMeCheck = document.getElementById('rememberMe');
    const btnSubmit = document.getElementById('btnSubmit');
    const formActions = document.getElementById('formActions');
    const toggleAuth = document.getElementById('toggleAuth');
    const toggleText = document.getElementById('toggleText');

    // Elementos de Recuperación de Contraseña
    const btnForgotPassword = document.getElementById('btnForgotPassword');
    const forgotForm = document.getElementById('forgotForm');
    const recoveryEmailInput = document.getElementById('recoveryEmail');
    const recoveryFeedback = document.getElementById('recoveryFeedback');
    const btnSendRecovery = document.getElementById('btnSendRecovery');
    const btnBackToLoginFromForgot = document.getElementById('btnBackToLoginFromForgot');

    // Elementos de Nueva Contraseña (Recovery Callback)
    const resetPasswordForm = document.getElementById('resetPasswordForm');
    const newPasswordInput = document.getElementById('newPassword');
    const confirmNewPasswordInput = document.getElementById('confirmNewPassword');
    const btnSaveNewPassword = document.getElementById('btnSaveNewPassword');
    const btnBackToLoginFromReset = document.getElementById('btnBackToLoginFromReset');

    // Requisitos visuales de contraseña
    const reqsRegistro = {
        length: document.getElementById('reqLength'),
        upper: document.getElementById('reqUpper'),
        lower: document.getElementById('reqLower'),
        num: document.getElementById('reqNum'),
        spec: document.getElementById('reqSpec')
    };

    const reqsReset = {
        length: document.getElementById('resetReqLength'),
        upper: document.getElementById('resetReqUpper'),
        lower: document.getElementById('resetReqLower'),
        num: document.getElementById('resetReqNum'),
        spec: document.getElementById('resetReqSpec')
    };

    let isRegisterMode = false;

    // --- 0. CAMBIAR ENTRE VISTAS (LOGIN / OLVIDÉ CONTRASEÑA / NUEVA CONTRASEÑA) ---
    function mostrarVistaAuth(vista) {
        if (authMainSection) authMainSection.style.display = vista === 'main' ? 'block' : 'none';
        if (forgotPasswordSection) forgotPasswordSection.style.display = vista === 'forgot' ? 'block' : 'none';
        if (resetPasswordSection) resetPasswordSection.style.display = vista === 'reset' ? 'block' : 'none';
    }

    // --- 1. RESTAURAR CREDENCIALES RECORDADAS (RECORDARME) ---
    const savedEmail = localStorage.getItem('repairflow_remember_email');
    if (savedEmail && emailInput) {
        emailInput.value = savedEmail;
        if (rememberMeCheck) rememberMeCheck.checked = true;
    }

    // --- 2. BOTÓN MOSTRAR / OCULTAR CONTRASEÑA ---
    document.querySelectorAll('.btn-toggle-eye').forEach(btn => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-target');
            const input = document.getElementById(targetId);
            if (!input) return;

            const isPass = input.type === 'password';
            input.type = isPass ? 'text' : 'password';
            btn.innerHTML = isPass
                ? '<i class="fa-regular fa-eye-slash"></i>'
                : '<i class="fa-regular fa-eye"></i>';
        });
    });

    // --- 3. VALIDADOR DE FORTALEZA DE CONTRASEÑA ---
    function validarPassword(pass, elementosUI = null) {
        const checks = {
            length: pass.length >= 8,
            upper: /[A-Z]/.test(pass),
            lower: /[a-z]/.test(pass),
            num: /[0-9]/.test(pass),
            spec: /[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(pass)
        };

        if (elementosUI) {
            actualizarUIRequisito(elementosUI.length, checks.length, 'Mínimo 8 caracteres');
            actualizarUIRequisito(elementosUI.upper, checks.upper, 'Al menos una mayúscula (A-Z)');
            actualizarUIRequisito(elementosUI.lower, checks.lower, 'Al menos una minúscula (a-z)');
            actualizarUIRequisito(elementosUI.num, checks.num, 'Al menos un número (0-9)');
            actualizarUIRequisito(elementosUI.spec, checks.spec, 'Al menos un carácter especial (@, #, $, %, etc.)');
        }

        return checks.length && checks.upper && checks.lower && checks.num && checks.spec;
    }

    function actualizarUIRequisito(elemento, cumplido, texto) {
        if (!elemento) return;
        if (cumplido) {
            elemento.style.color = '#2563eb';
            elemento.innerHTML = `<i class="fa-solid fa-circle-check"></i>${texto}`;
        } else {
            elemento.style.color = '#64748b';
            elemento.innerHTML = `<i class="fa-regular fa-circle"></i>${texto}`;
        }
    }

    if (passwordInput) {
        passwordInput.addEventListener('input', () => {
            if (isRegisterMode) {
                validarPassword(passwordInput.value, reqsRegistro);
            }
        });
    }

    if (newPasswordInput) {
        newPasswordInput.addEventListener('input', () => {
            validarPassword(newPasswordInput.value, reqsReset);
        });
    }

    // --- 4. DETECTAR SI EL USUARIO VIENE DESDE UN ENLACE DE RECUPERACIÓN DE CONTRASEÑA ---
    if (window.location.hash && window.location.hash.includes('type=recovery')) {
        mostrarVistaAuth('reset');
    }

    supabaseClient.auth.onAuthStateChange((event) => {
        if (event === 'PASSWORD_RECOVERY') {
            mostrarVistaAuth('reset');
        }
    });

    // --- 5. NAVEGACIÓN ENTRE LOGIN, REGISTRO Y RECUPERACIÓN ---
    if (btnForgotPassword) {
        btnForgotPassword.addEventListener('click', (e) => {
            e.preventDefault();
            if (recoveryEmailInput && emailInput && emailInput.value.trim()) {
                recoveryEmailInput.value = emailInput.value.trim();
            }
            if (recoveryFeedback) recoveryFeedback.style.display = 'none';
            mostrarVistaAuth('forgot');
        });
    }

    if (btnBackToLoginFromForgot) {
        btnBackToLoginFromForgot.addEventListener('click', (e) => {
            e.preventDefault();
            mostrarVistaAuth('main');
        });
    }

    if (btnBackToLoginFromReset) {
        btnBackToLoginFromReset.addEventListener('click', (e) => {
            e.preventDefault();
            window.history.replaceState(null, '', window.location.pathname);
            mostrarVistaAuth('main');
        });
    }

    // Enviar correo de restablecimiento de contraseña
    if (forgotForm) {
        forgotForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const correo = recoveryEmailInput.value.trim();
            if (!correo) return;

            btnSendRecovery.disabled = true;
            btnSendRecovery.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span>Enviando enlace...</span>';

            try {
                const redirectUrl = window.location.origin + window.location.pathname;
                const { error } = await supabaseClient.auth.resetPasswordForEmail(correo, {
                    redirectTo: redirectUrl
                });

                if (error) {
                    alert('No se pudo enviar el enlace: ' + error.message);
                } else if (recoveryFeedback) {
                    recoveryFeedback.style.display = 'block';
                    recoveryFeedback.innerHTML = `
                        <strong><i class="fa-solid fa-circle-check"></i> ¡Enlace enviado a ${correo}!</strong><br>
                        Revisa tu bandeja de entrada (o carpeta de spam) y haz clic en el enlace para crear tu nueva contraseña.
                    `;
                }
            } catch (err) {
                console.error('Error al solicitar recuperación:', err);
                alert('Ocurrió un error al intentar enviar el correo de recuperación.');
            } finally {
                btnSendRecovery.disabled = false;
                btnSendRecovery.innerHTML = '<i class="fa-solid fa-paper-plane"></i><span>Enviar Enlace de Recuperación</span>';
            }
        });
    }

    // Guardar la nueva contraseña establecida por el usuario
    if (resetPasswordForm) {
        resetPasswordForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const nuevaClave = newPasswordInput.value.trim();
            const confirmarClave = confirmNewPasswordInput.value.trim();

            if (!validarPassword(nuevaClave, reqsReset)) {
                alert('La nueva contraseña debe cumplir con todos los requisitos de seguridad.');
                return;
            }

            if (nuevaClave !== confirmarClave) {
                alert('Las contraseñas no coinciden. Verifica ambos campos.');
                return;
            }

            btnSaveNewPassword.disabled = true;
            btnSaveNewPassword.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span>Actualizando...</span>';

            try {
                const { error } = await supabaseClient.auth.updateUser({
                    password: nuevaClave
                });

                if (error) {
                    alert('Error al actualizar la contraseña: ' + error.message);
                } else {
                    alert('¡Tu contraseña ha sido actualizada exitosamente! Ahora puedes iniciar sesión con tu nueva clave.');
                    resetPasswordForm.reset();
                    window.history.replaceState(null, '', window.location.pathname);
                    mostrarVistaAuth('main');
                }
            } catch (err) {
                console.error('Error al actualizar contraseña:', err);
                alert('Ocurrió un error inesperado al guardar la nueva contraseña.');
            } finally {
                btnSaveNewPassword.disabled = false;
                btnSaveNewPassword.innerHTML = '<i class="fa-solid fa-check"></i><span>Guardar Nueva Contraseña</span>';
            }
        });
    }

    // --- 6. ALTERNAR ENTRE INICIAR SESIÓN Y REGISTRO ---
    if (toggleAuth) {
        toggleAuth.addEventListener('click', (e) => {
            e.preventDefault();
            isRegisterMode = !isRegisterMode;

            if (isRegisterMode) {
                formTitle.textContent = 'Crear Nueva Cuenta';
                formSub.textContent = 'Ingresa tus datos para registrarte en la plataforma';
                nombreGroup.style.display = 'block';
                nombreInput.setAttribute('required', 'true');
                passwordRequirements.style.display = 'block';
                formActions.style.display = 'none';
                btnSubmit.innerHTML = '<span>Registrar Cuenta</span><i class="fa-solid fa-user-plus"></i>';
                toggleText.textContent = '¿Ya tienes una cuenta?';
                toggleAuth.textContent = 'Inicia sesión aquí';
                validarPassword(passwordInput.value, reqsRegistro);
            } else {
                formTitle.textContent = 'Bienvenido de nuevo';
                formSub.textContent = 'Ingresa tus credenciales para acceder a la plataforma';
                nombreGroup.style.display = 'none';
                nombreInput.removeAttribute('required');
                passwordRequirements.style.display = 'none';
                formActions.style.display = 'flex';
                btnSubmit.innerHTML = '<span>Iniciar Sesión</span><i class="fa-solid fa-arrow-right"></i>';
                toggleText.textContent = '¿No tienes una cuenta aún?';
                toggleAuth.textContent = 'Regístrate aquí';
            }
        });
    }

    // --- 7. PROCESAR ENVÍO DE LOGIN O REGISTRO ---
    if (loginForm) {
        loginForm.addEventListener('submit', async (e) => {
            e.preventDefault();

            const email = emailInput.value.trim();
            const password = passwordInput.value.trim();
            const nombre = nombreInput ? nombreInput.value.trim() : '';

            if (isRegisterMode && !validarPassword(password, reqsRegistro)) {
                alert('La contraseña debe cumplir con todos los requisitos de seguridad (mínimo 8 caracteres, mayúscula, minúscula, número y carácter especial).');
                return;
            }

            btnSubmit.disabled = true;
            btnSubmit.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i><span>Procesando...</span>';

            try {
                if (isRegisterMode) {
                    const { data: authData, error: authError } = await supabaseClient.auth.signUp({
                        email: email,
                        password: password
                    });

                    if (authError) {
                        alert('Error al registrar cuenta: ' + authError.message);
                        return;
                    }

                    if (authData.user) {
                        // El rol se asigna después desde administración. Todo registro nuevo entra como técnico.
                        const rolFormateado = 'tecnico';
                        const nombreFinal = nombre || email.split('@')[0];

                        const { error: dbError } = await supabaseClient
                            .from('usuarios')
                            .insert([
                                {
                                    id: authData.user.id,
                                    nombre: nombreFinal,
                                    correo: email,
                                    rol: rolFormateado
                                }
                            ]);

                        if (dbError) {
                            console.error('Error insertando en la BD:', dbError);
                            alert('Aviso: Cuenta creada en Auth, pero ocurrió un problema guardando el rol. Revisa las políticas RLS.');
                        } else {
                            alert('¡Cuenta registrada exitosamente! Ya puedes iniciar sesión con tus datos.');
                            toggleAuth.click();
                        }
                    }

                } else {
                    // 1. Validar correo y contraseña en Supabase Auth
                    const { data, error } = await supabaseClient.auth.signInWithPassword({
                        email: email,
                        password: password
                    });

                    if (error || !data.user) {
                        alert('Error al ingresar: La cuenta no está registrada o la contraseña es incorrecta.');
                        return;
                    }

                    // 2. Buscar su perfil y rol real en la tabla 'usuarios'
                    const { data: perfil, error: perfilError } = await supabaseClient
                        .from('usuarios')
                        .select('nombre, rol')
                        .eq('id', data.user.id)
                        .maybeSingle();

                    // Si el usuario no tiene registro en la tabla 'usuarios', cerrar sesión y bloquear
                    if (perfilError || !perfil) {
                        await supabaseClient.auth.signOut();
                        alert('Acceso denegado: Esta cuenta no está registrada en el personal del taller.');
                        return;
                    }

                    // 3. Normalizar el rol que viene de la base de datos.
                    // El usuario ya no elige rol: el sistema lo detecta automáticamente.
                    const normalizarRol = (r) => {
                        const limpio = (r || '').toLowerCase().trim();
                        return limpio === 'recep' ? 'recepcion' : limpio;
                    };

                    const rolReal = normalizarRol(perfil.rol);

                    // 4. Guardar datos y redirigir según el rol detectado
                    if (rememberMeCheck && rememberMeCheck.checked) {
                        localStorage.setItem('repairflow_remember_email', email);
                    } else {
                        localStorage.removeItem('repairflow_remember_email');
                    }

                    const userName = perfil.nombre ? perfil.nombre : email.split('@')[0];
                    localStorage.setItem('userName', userName);
                    localStorage.setItem('userRole', rolReal);

                    if (rolReal === 'admin') {
                        window.location.href = 'dashboard.html';
                    } else if (rolReal === 'tecnico' || rolReal === 'ingeniero') {
                        window.location.href = 'tecnico.html';
                    } else if (rolReal === 'recepcion') {
                        window.location.href = 'recepcion.html';
                    } else {
                        window.location.href = 'tecnico.html';
                    }
                }
            } catch (err) {
                console.error('Error inesperado:', err);
                alert('Ocurrió un error al intentar conectarse con el servidor.');
            } finally {
                btnSubmit.disabled = false;
                btnSubmit.innerHTML = isRegisterMode
                    ? '<span>Registrar Cuenta</span><i class="fa-solid fa-user-plus"></i>'
                    : '<span>Iniciar Sesión</span><i class="fa-solid fa-arrow-right"></i>';
            }
        });
    }
});

// Fecha del saludo de bienvenida
document.addEventListener('DOMContentLoaded', () => {
    const texto = new Date().toLocaleDateString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    document.querySelectorAll('[data-rf-fecha-hoy]').forEach(el => { el.textContent = texto; });
});
// =========================================================
// AGENDA FLEXIBLE (compartida por técnico y recepción)
// Horarios minuto a minuto, huecos libres reales, duraciones rápidas
// y sincronización automática entre pantallas.
// =========================================================
window.RFAgenda = (function () {
    const INI = 9 * 60;
    const FIN = 19 * 60;
    const DUR_MIN = 10;
    const DURACIONES = [10, 15, 20, 30, 45, 60, 90];
    const aMin = (h) => {
        if (!h) return null;
        const [a, b] = String(h).slice(0, 5).split(':').map(Number);
        return isNaN(a) ? null : a * 60 + (b || 0);
    };
    const aHora = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    const duracionTexto = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ' ' + (min % 60) + ' min' : ''}`);
    // bloques ocupados [{ini, fin}] en minutos -> huecos libres de al menos minDur
    function huecos(bloques, desde = INI, hasta = FIN, minDur = DUR_MIN) {
        const orden = bloques.filter(b => b.fin > b.ini).sort((x, y) => x.ini - y.ini);
        const res = [];
        let cursor = desde;
        orden.forEach(b => {
            if (Math.min(b.ini, hasta) - cursor >= minDur) res.push({ ini: cursor, fin: Math.min(b.ini, hasta) });
            cursor = Math.max(cursor, b.fin);
        });
        if (hasta - cursor >= minDur) res.push({ ini: cursor, fin: hasta });
        return res;
    }
    // Línea del día para "Asignar cita": espacios libres reales (al minuto) y citas, en orden.
    // citas: [{ini, fin, folio, equipo}] · libres: huecos elegibles · desde: antes de esto ya pasó.
    function lineaDia(citas, libres, opts = {}) {
        const escH = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        const desde = Math.min(FIN, Math.max(INI, opts.desde ?? INI));
        const sel = aMin(opts.horaSel);
        const segs = [];
        citas.forEach(c => { const ini = Math.max(c.ini, INI), fin = Math.min(c.fin, FIN); if (fin > ini) segs.push({ t: 'cita', ini, fin, c }); });
        libres.forEach(h => segs.push({ t: 'libre', ini: h.ini, fin: h.fin }));
        if (desde > INI) huecos(citas, INI, desde, 1).forEach(h => segs.push({ t: 'pasado', ini: h.ini, fin: h.fin }));
        segs.sort((a, b) => a.ini - b.ini || a.fin - b.fin);
        if (!segs.length) return '<div class="rf-linea-dia"><div class="rf-seg rf-seg-pasado"><span>Sin espacios libres este día.</span></div></div>';
        const alto = m => Math.round(Math.min(92, Math.max(34, m * 0.45)));
        return `<div class="rf-linea-dia">${segs.map(s => {
            const rango = `${aHora(s.ini)}–${aHora(s.fin)}`;
            const st = `style="min-height:${alto(s.fin - s.ini)}px"`;
            if (s.t === 'libre') {
                const on = sel !== null && sel >= s.ini && sel < s.fin;
                return `<button type="button" class="rf-seg rf-seg-libre${on ? ' activo' : ''}" data-agenda-hora="${aHora(s.ini)}" ${st} title="Empezar a las ${aHora(s.ini)}"><span><i class="fa-solid fa-plus"></i> Libre <b>${rango}</b></span><small>${duracionTexto(s.fin - s.ini)}</small></button>`;
            }
            if (s.t === 'pasado') return `<div class="rf-seg rf-seg-pasado" ${st}><span>${rango}</span><small>Ya pasó</small></div>`;
            const c = s.c;
            return `<div class="rf-seg rf-seg-cita" ${st}><span><b>${rango}</b>${c.folio ? ` · #${escH(c.folio)}` : ''}${c.equipo ? ` · ${escH(c.equipo)}` : ''}</span><small>Ocupado</small></div>`;
        }).join('')}</div>`;
    }
    function chipsDuracion(actual) {
        return DURACIONES.map(d => `<button type="button" class="rf-dur-chip${actual === d ? ' activo' : ''}" data-rf-dur="${d}">${d < 60 ? d + ' min' : (d / 60) + ' h'}</button>`).join('');
    }
    function chipsHuecos(lista, vacio) {
        if (!lista.length) return `<span class="rf-huecos-vacio">${vacio || 'Sin espacios libres este día.'}</span>`;
        return lista.map(h => `<button type="button" class="rf-hueco-chip" data-rf-hueco="${aHora(h.ini)}|${aHora(h.fin)}" title="${duracionTexto(h.fin - h.ini)} libres">${aHora(h.ini)}–${aHora(h.fin)}</button>`).join('');
    }
    // ---------- Actualización en vivo de todo el sistema ----------
    // Un solo vigilante por página detecta cambios de otras pantallas y avisa a quien se registre:
    //  · cada 4 s revisa lo último del historial y de las órdenes (casi toda acción deja huella ahí);
    //  · cada 20 s compara una firma ligera de estatus/horarios/stock (cambios sin historial);
    //  · en tiempo real si Supabase lo tiene activado, y al volver a la pestaña.
    // Solo avisa cuando de verdad cambió algo, así no repinta de balde.
    const VIVO = { oyentes: [], rapida: null, completa: null, iniciado: false, espera: null, revisando: false };
    const RAPIDA_MS = 4000, COMPLETA_MS = 20000;
    function hashTexto(t) { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; return h; }
    async function firmaRapida() {
        const [h, o] = await Promise.all([
            supabaseClient.from('historial_orden').select('id').order('id', { ascending: false }).limit(1),
            supabaseClient.from('ordenes').select('id').order('id', { ascending: false }).limit(1)
        ]);
        if (h.error || o.error) return null;
        return `${h.data?.[0]?.id || 0}|${o.data?.[0]?.id || 0}`;
    }
    async function firmaCompleta() {
        const [o, r] = await Promise.all([
            supabaseClient.from('ordenes').select('id,estatus,etapa_index,tecnico,fecha_cita,hora_cita,hora_fin,costo,anticipo,prioridad').order('id').range(0, 4999),
            supabaseClient.rpc('obtener_stock_recepcion') // el inventario solo se lee por esta función
        ]);
        if (o.error) return null;
        return String(hashTexto(JSON.stringify(o.data || [])) ^ hashTexto(JSON.stringify(r.error ? [] : (r.data || []))));
    }
    function avisarCambio() {
        clearTimeout(VIVO.espera);
        VIVO.espera = setTimeout(() => {
            VIVO.oyentes.forEach(fn => { try { Promise.resolve(fn()).catch(e => console.warn(e)); } catch (e) { console.warn(e); } });
        }, 300);
    }
    async function revisar(completa) {
        if (typeof supabaseClient === 'undefined') return;
        // Si ya hay una revisión en marcha, la completa se hace en cuanto termine
        if (VIVO.revisando) { if (completa) VIVO.debeCompleta = true; return; }
        if (VIVO.debeCompleta) { completa = true; VIVO.debeCompleta = false; }
        VIVO.revisando = true;
        try {
            const r = await firmaRapida();
            let cambio = r !== null && VIVO.rapida !== null && r !== VIVO.rapida;
            if (r !== null) VIVO.rapida = r;
            if (completa || VIVO.completa === null) {
                const c = await firmaCompleta();
                if (c !== null && VIVO.completa !== null && c !== VIVO.completa) cambio = true;
                if (c !== null) VIVO.completa = c;
            }
            if (cambio) avisarCambio();
        } catch (e) { /* sin conexión: se reintenta en la siguiente vuelta */ }
        finally { VIVO.revisando = false; }
    }
    function iniciarVivo() {
        if (VIVO.iniciado || typeof supabaseClient === 'undefined') return;
        VIVO.iniciado = true;
        const visible = () => document.visibilityState === 'visible';
        try {
            if (supabaseClient.channel) {
                // Si el tiempo real está activado en Supabase, el aviso llega al instante
                supabaseClient.channel('rf-vivo-' + Math.random().toString(36).slice(2))
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'ordenes' }, () => revisar(true))
                    .on('postgres_changes', { event: '*', schema: 'public', table: 'historial_orden' }, () => revisar(false))
                    .subscribe();
            }
        } catch (e) { /* tiempo real no disponible: quedan las revisiones */ }
        revisar(true);
        // Un solo reloj: cada vuelta es rápida y una de cada cinco también completa
        let vuelta = 0;
        setInterval(() => {
            if (!visible()) return;
            vuelta += 1;
            revisar(vuelta % Math.round(COMPLETA_MS / RAPIDA_MS) === 0);
        }, RAPIDA_MS);
        document.addEventListener('visibilitychange', () => { if (visible()) revisar(true); });
        window.addEventListener('focus', () => revisar(true));
    }
    // Registra qué hacer cuando otra pantalla cambie algo (órdenes, historial o stock)
    function sincronizar(clave, alCambiar) {
        if (typeof alCambiar === 'function') VIVO.oyentes.push(alCambiar);
        iniciarVivo();
    }
    if (!document.getElementById('rfAgendaEstilos')) {
        const st = document.createElement('style');
        st.id = 'rfAgendaEstilos';
        st.textContent = `
.rf-dur-fila, .rf-huecos-fila { display:flex; flex-wrap:wrap; align-items:center; gap:4px; margin-top:6px; }
.rf-dur-fila > span, .rf-huecos-fila > span.rf-fila-tit { font-size:.66rem; font-weight:700; color:#64748b; text-transform:uppercase; letter-spacing:.03em; margin-right:2px; }
.rf-dur-chip, .rf-hueco-chip { appearance:none; border:1px solid #e2e8f0; background:#f8fafc; color:#475569; border-radius:999px; padding:2px 9px; font-size:.7rem; font-weight:600; cursor:pointer; font-family:inherit; line-height:1.5; }
.rf-hueco-chip { font-family:'JetBrains Mono', monospace; font-size:.68rem; color:#1d4ed8; border-color:#bfdbfe; background:#eff6ff; }
.rf-dur-chip:hover, .rf-hueco-chip:hover { border-color:#93c5fd; background:#eff6ff; color:#1d4ed8; }
.rf-dur-chip.activo { background:#e2e8f0; border-color:#94a3b8; color:#0f172a; }
.rf-huecos-vacio { font-size:.7rem; color:#94a3b8; }
.rf-hor-aviso { font-size:.72rem; margin-top:6px; color:#1d4ed8; font-weight:600; }
.rf-hor-aviso.error { color:#b91c1c; }
`;
        document.head.appendChild(st);
    }
    return { INI, FIN, DUR_MIN, DURACIONES, aMin, aHora, duracionTexto, huecos, lineaDia, chipsDuracion, chipsHuecos, sincronizar };
})();
