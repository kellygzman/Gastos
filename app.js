'use strict';
{
  const $ = (id) => document.getElementById(id);
  const crear = (tag, props, ...hijos) => { const e = Object.assign(document.createElement(tag), props); e.append(...hijos); return e; };
  const dinero = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const fechaLocal = (f) => new Date(+f.slice(0, 4), f.slice(5, 7) - 1, +(f.slice(8) || 1));
  const mayuscula = (s) => s[0].toUpperCase() + s.slice(1);

  let datos = { meses: {}, avisos: [] };
  let mes = hoy().slice(0, 7);
  let editando = null;          // gasto que se está editando
  let intento = null;           // último envío fallido: si se reintenta igual, usa el mismo id y no se duplica
  let ingresosSinGuardar = false;
  let ocupado = false;

  // ---------- Conexión ----------

  async function pedir(cuerpo) {
    if (!SCRIPT_URL) throw new Error('Falta poner la dirección del script en config.js.');
    let r;
    try {
      // Sin encabezados propios: Apps Script no responde a las consultas previas del navegador.
      const resp = await fetch(SCRIPT_URL, { method: 'POST', body: JSON.stringify({ clave: localStorage.clave, ...cuerpo }) });
      r = await resp.json();
    } catch {
      throw new Error(navigator.onLine ? 'No se pudo conectar con el Google Sheet. Intenta de nuevo.' : 'No hay internet. Lo que escribiste sigue aquí; guárdalo cuando vuelva la conexión.');
    }
    if (!r.ok) {
      if (r.codigo === 'clave') { delete localStorage.clave; delete localStorage.datos; pedirClave(); }
      throw new Error(r.error);
    }
    datos = { meses: r.meses, avisos: r.avisos };
    localStorage.datos = JSON.stringify(datos);
    return r;
  }

  async function mientras(boton, errorEn, tarea) {
    if (ocupado) return;
    ocupado = true;
    const texto = boton.textContent;
    boton.disabled = true; boton.textContent = 'Guardando…'; errorEn.textContent = '';
    try { await tarea(); } catch (e) { errorEn.textContent = e.message; } finally { ocupado = false; boton.disabled = false; if (boton.textContent === 'Guardando…') boton.textContent = texto; }
  }

  async function actualizar() {
    if (!localStorage.clave || ocupado) return;
    try { await pedir({ accion: 'leer' }); avisar(''); } catch (e) {
      if (localStorage.clave) avisar(e.message.startsWith('No hay internet') ? 'Sin internet. Ves los datos de la última vez.' : e.message);
    }
    pintar();
  }

  function avisar(texto) {
    const filas = datos.avisos.length ? `Hay filas en el Google Sheet que no se están sumando:\n${datos.avisos.join('\n')}` : '';
    $('aviso').textContent = [texto, filas].filter(Boolean).join('\n');
    $('aviso').hidden = !$('aviso').textContent;
  }

  // ---------- Entrada ----------

  function pedirClave() { $('entrada').hidden = false; $('app').hidden = true; }
  function abrir() { $('entrada').hidden = true; $('app').hidden = false; pintar(); }

  $('form-clave').addEventListener('submit', async (e) => {
    e.preventDefault();
    const boton = e.target.querySelector('button');
    boton.disabled = true; $('error-clave').textContent = '';
    localStorage.clave = $('clave').value.trim().toLowerCase();
    try { await pedir({ accion: 'leer' }); $('clave').value = ''; avisar(''); abrir(); } catch (err) { delete localStorage.clave; $('error-clave').textContent = err.message; }
    boton.disabled = false;
  });

  // ---------- Formulario ----------

  function opciones(nombre, lista) {
    $('op-' + nombre).append(...lista.map(([valor, texto]) => crear('label', {}, crear('input', { type: 'radio', name: nombre, value: valor }), crear('span', { textContent: texto }))));
  }
  opciones('pago', PERSONAS.map((p) => [p, p]));
  opciones('categoria', Object.entries(CATEGORIAS));
  opciones('tipo', Object.entries(TIPOS));
  opciones('forma', Object.entries(FORMAS));

  const form = $('form-gasto');
  const elegir = (nombre, valor) => form.querySelectorAll(`[name=${nombre}]`).forEach((r) => { r.checked = r.value === valor; });
  const elegido = (nombre) => form.querySelector(`[name=${nombre}]:checked`)?.value || '';

  function llenar(g) {
    editando = g || null;
    $('monto').value = g ? dinero(g.monto) : '';
    $('fecha').value = g ? g.fecha : hoy();
    $('nota').value = g ? g.nota : '';
    elegir('pago', g ? g.pago : localStorage.pago);
    for (const n of ['categoria', 'tipo', 'forma']) elegir(n, g ? g[n] : '');
    $('titulo-form').textContent = g ? 'Editar gasto' : 'Nuevo gasto';
    $('guardar').textContent = g ? 'Guardar cambios' : 'Guardar gasto';
    $('acciones-editar').hidden = !g;
    $('error-gasto').textContent = '';
    mostrarTotal();
  }

  function mostrarTotal() {
    const n = leerMonto($('monto').value);
    const forma = elegido('forma');
    $('total').textContent = !n ? '' : forma === 'tarjeta'
      ? `${dinero(n)} + 0.20% de tarjeta = ${dinero(totalGasto({ monto: n, forma }))}` : `Total: ${dinero(n)}`;
  }
  form.addEventListener('input', mostrarTotal);

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const monto = leerMonto($('monto').value);
    const g = {
      monto: monto === null ? NaN : monto, fecha: $('fecha').value, nota: $('nota').value.trim(),
      pago: elegido('pago'), categoria: elegido('categoria'), tipo: elegido('tipo'), forma: elegido('forma'),
    };
    const error = validarGasto(g);
    if (error) { $('error-gasto').textContent = error; return; }
    const contenido = JSON.stringify(g);
    if (!editando && intento?.contenido !== contenido) intento = { contenido, id: crypto.randomUUID() };
    g.id = editando ? editando.id : intento.id;
    mientras($('guardar'), $('error-gasto'), async () => {
      await pedir({ accion: 'guardar', gasto: g });
      if (!editando) { intento = null; localStorage.pago = g.pago; }
      const eraEdicion = editando;
      cambiarMes(g.fecha.slice(0, 7));
      llenar();
      ir(eraEdicion ? 'gastos' : document.body.dataset.vista);
      avisar(eraEdicion ? 'Cambios guardados.' : `Guardado: ${CATEGORIAS[g.categoria]}, ${dinero(totalGasto(g))}.`);
      scrollTo(0, 0);
    });
  });

  $('cancelar').addEventListener('click', () => { llenar(); ir('gastos'); });
  $('borrar').addEventListener('click', () => {
    if (!confirm('¿Borrar este gasto? No se puede deshacer.')) return;
    mientras($('borrar'), $('error-gasto'), async () => {
      await pedir({ accion: 'borrar', id: editando.id });
      $('borrar').textContent = 'Borrar gasto';
      llenar(); ir('gastos'); avisar('Gasto borrado.');
    });
  });

  // ---------- Mes ----------

  function cambiarMes(nuevo) {
    if (nuevo !== mes) ingresosSinGuardar = false;
    mes = nuevo;
    pintar();
  }
  function moverMes(n) {
    const d = new Date(+mes.slice(0, 4), mes.slice(5) - 1 + n, 1);
    $('error-ingresos').textContent = '';
    cambiarMes(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  $('mes-antes').addEventListener('click', () => moverMes(-1));
  $('mes-despues').addEventListener('click', () => moverMes(1));

  function pintar() {
    const { gastos, ingresos } = datos.meses[mes] || { gastos: [], ingresos: { Kelly: null, Frank: null } };
    const r = calcularMes(gastos, ingresos);
    $('nombre-mes').textContent = mayuscula(fechaLocal(mes).toLocaleDateString('es', { month: 'long', year: 'numeric' }));
    pintarGastos(gastos, r);
    if (!ingresosSinGuardar) for (const p of PERSONAS) $('ingreso-' + p).value = ingresos[p] === null ? '' : dinero(ingresos[p]);
    $('reparto').replaceChildren(...reparto(r));
  }

  function pintarGastos(gastos, r) {
    if (!gastos.length) {
      $('gastos').replaceChildren(crear('p', { className: 'suave', textContent: 'No hay gastos en este mes. Los que agregues con fecha de este mes aparecerán aquí.' }));
      return;
    }
    const mayor = Math.max(...Object.values(r.porCategoria));
    const categorias = Object.entries(r.porCategoria).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).map(([c, v]) => {
      const barra = crear('i');
      barra.style.width = `${(v / mayor) * 100}%`;
      return crear('div', { className: 'categoria' }, crear('span', { textContent: CATEGORIAS[c] }), crear('span', { className: 'num', textContent: dinero(v) }), barra);
    });
    const filas = [...gastos].reverse().sort((a, b) => b.fecha.localeCompare(a.fecha)).map((g) => {
      const dia = fechaLocal(g.fecha).toLocaleDateString('es', { day: 'numeric', month: 'short' });
      const b = crear('button', { type: 'button' },
        crear('b', { textContent: g.nota || CATEGORIAS[g.categoria] }), crear('b', { className: 'num', textContent: dinero(totalGasto(g)) }),
        crear('small', { textContent: [dia, g.nota && CATEGORIAS[g.categoria], TIPOS[g.tipo], FORMAS[g.forma]].filter(Boolean).join(' · ') }),
        crear('small', { className: 'num' }, crear('span', { className: g.pago.toLowerCase(), textContent: g.pago })));
      b.addEventListener('click', () => { llenar(g); ir('agregar'); scrollTo(0, 0); });
      return crear('li', {}, b);
    });
    $('gastos').replaceChildren(
      crear('div', {}, crear('p', { className: 'grande', textContent: dinero(r.total) }),
        crear('p', { className: 'suave', textContent: `${dinero(r.compartido)} compartidos, ${dinero(r.personal.Kelly)} de Kelly y ${dinero(r.personal.Frank)} de Frank` })),
      crear('div', {}, ...categorias),
      crear('ul', { className: 'lista' }, ...filas));
  }

  // ---------- Cierre ----------

  for (const p of PERSONAS) $('ingreso-' + p).addEventListener('input', () => { ingresosSinGuardar = true; });

  $('form-ingresos').addEventListener('submit', (e) => {
    e.preventDefault();
    const ingresos = {};
    for (const p of PERSONAS) {
      const texto = $('ingreso-' + p).value.trim();
      ingresos[p] = texto === '' ? null : leerMonto(texto);
      if (texto !== '' && ingresos[p] === null) { $('error-ingresos').textContent = `Revisa el ingreso de ${p}.`; return; }
    }
    const mesEnviado = mes;
    mientras(e.target.querySelector('button'), $('error-ingresos'), async () => {
      await pedir({ accion: 'ingresos', mes: mesEnviado, ingresos });
      ingresosSinGuardar = false;
      avisar('Ingresos guardados.');
      pintar();
    });
  });

  function reparto(r) {
    const c = r.cierre;
    if (c.estado === 'pendiente') return [crear('p', { className: 'suave', textContent: 'Cuando estén los dos ingresos, aquí verán cuánto le toca a cada uno.' })];
    if (c.estado === 'sin-base') return [crear('p', { className: 'suave', textContent: 'Después de los gastos personales no queda ingreso para calcular los porcentajes.' })];
    const parte = (p) => {
      const pct = c.porcentaje[p];
      const d = crear('div', { textContent: pct >= 0.2 ? `${(pct * 100).toFixed(2)}%` : '' });
      d.style.flex = `${pct} 0 0`;
      if (pct === 0) d.style.padding = 0;
      return d;
    };
    const filas = [
      ['Gastos personales', r.personal], ['Ingreso menos personales', c.base], ['Porcentaje', c.porcentaje, (n) => `${(n * 100).toFixed(2)}%`],
      ['Su parte de lo compartido', c.parte], ['Lo compartido que pagó', r.pagoCompartido], ['Sobrante', c.sobrante],
      ['A ahorro compartido (80%)', c.ahorroCompartido], ['A ahorro personal (20%)', c.ahorroPersonal],
    ];
    return [
      ...c.avisos.map((t) => crear('p', { className: 'error', textContent: t })),
      crear('div', {},
        crear('p', { textContent: c.deuda ? `${c.deuda.de} le debe a ${c.deuda.a}` : 'Están a mano' }),
        crear('p', { className: 'grande', textContent: c.deuda ? dinero(c.deuda.monto) : dinero(0) })),
      crear('div', {},
        crear('div', { className: 'nombres' }, crear('span', { className: 'kelly', textContent: 'Kelly' }), crear('span', { className: 'frank', textContent: 'Frank' })),
        crear('div', { className: 'barra' }, parte('Kelly'), parte('Frank'))),
      crear('div', {}, crear('p', { textContent: 'Para la cuenta de ahorro compartida' }), crear('p', { className: 'grande', textContent: dinero(c.ahorroCompartidoTotal) })),
      crear('table', {},
        crear('thead', {}, crear('tr', {}, crear('th'), crear('th', { className: 'kelly', textContent: 'Kelly' }), crear('th', { className: 'frank', textContent: 'Frank' }))),
        crear('tbody', {}, ...filas.map(([t, v, f = dinero]) => crear('tr', {}, crear('th', { textContent: t }), ...PERSONAS.map((p) => crear('td', { textContent: f(v[p]) })))))),
    ];
  }

  // ---------- Navegación ----------

  function ir(vista) {
    document.body.dataset.vista = vista;
    document.querySelectorAll('nav button').forEach((b) => (b.dataset.ir === vista ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
    pintar();
  }
  document.querySelectorAll('nav button').forEach((b) => b.addEventListener('click', () => { avisar(''); ir(b.dataset.ir); scrollTo(0, 0); }));

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (!editando && !$('monto').value) $('fecha').value = hoy();
    actualizar();
  });

  llenar();
  ir(matchMedia('(min-width: 860px)').matches ? 'gastos' : 'agregar');
  if (localStorage.clave) {
    try { datos = JSON.parse(localStorage.datos) || datos; } catch { /* primera vez */ }
    abrir();
    actualizar();
  } else pedirClave();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}
