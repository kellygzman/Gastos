// Reglas de cálculo. Las usan la app y el Google Sheet.
const PERSONAS = ['Kelly', 'Frank'];
const CATEGORIAS = {
  supermercado: 'Supermercado', farmacia: 'Farmacia', gasolina: 'Gasolina', restaurantes: 'Restaurantes',
  ocio: 'Ocio', prestamo: 'Préstamo', internet: 'Internet', propina: 'Propina', otros: 'Otros',
};
const TIPOS = { compartido: 'Compartido', personal: 'Personal', ahorros: 'Gastos de los ahorros' };
const FORMAS = { efectivo: 'Efectivo', tarjeta: 'Tarjeta' };
const RECARGO_TARJETA = 0.002; // 0.20%
const AHORRO_COMPARTIDO = 0.8; // el resto va a ahorro personal

function redondear(n) {
  return (Math.sign(n) * Math.round(Math.abs(n) * 100 + 1e-6)) / 100 || 0;
}

function totalGasto(g) {
  return redondear(g.monto + (g.forma === 'tarjeta' ? g.monto * RECARGO_TARJETA : 0));
}

// Acepta "1,500", "1,500.50", "1500.5", "12,50" y "1.234,56". Devuelve null si no es un monto.
function leerMonto(texto) {
  let s = String(texto).replace(/RD|\$|\s/gi, '');
  if (!/^\d[\d.,]*$/.test(s)) return null;
  const ultimo = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  if (ultimo >= 0) {
    const sep = s[ultimo], otro = sep === '.' ? ',' : '.';
    const repetido = s.split(sep).length > 2;
    const esMiles = !s.includes(otro) && s.length - ultimo - 1 === 3;
    if (repetido || esMiles) {
      if (!new RegExp(`^\\d{1,3}(\\${sep}\\d{3})+$`).test(s)) return null;
      s = s.split(sep).join('');
    } else {
      const entero = s.slice(0, ultimo);
      if (entero.includes(otro) && !new RegExp(`^\\d{1,3}(\\${otro}\\d{3})+$`).test(entero)) return null;
      s = entero.split(otro).join('') + '.' + s.slice(ultimo + 1);
    }
  }
  const n = Number(s);
  return Number.isFinite(n) ? redondear(n) : null;
}

function fechaValida(f) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(f);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], m[2] - 1, +m[3]));
  return d.getUTCMonth() === m[2] - 1 && d.getUTCDate() === +m[3];
}

// Devuelve null si el gasto está completo, o el problema en palabras.
function validarGasto(g) {
  if (typeof g.monto !== 'number' || !Number.isFinite(g.monto) || g.monto <= 0) return 'Escribe un monto mayor que 0.';
  if (!fechaValida(g.fecha)) return 'Elige una fecha válida.';
  if (!Object.hasOwn(CATEGORIAS, g.categoria)) return 'Elige una categoría.';
  if (!PERSONAS.includes(g.pago)) return 'Elige quién pagó.';
  if (!Object.hasOwn(TIPOS, g.tipo)) return 'Elige si es compartido, personal o de los ahorros.';
  if (!Object.hasOwn(FORMAS, g.forma)) return 'Elige efectivo o tarjeta.';
  return null;
}

function porPersona(f) {
  return { Kelly: f('Kelly'), Frank: f('Frank') };
}

function calcularMes(gastos, ingresos) {
  const suma = (filtro) => redondear(gastos.filter(filtro).reduce((t, g) => t + totalGasto(g), 0));
  const r = {
    total: suma((g) => g.tipo !== 'ahorros'),
    gastosAhorros: suma((g) => g.tipo === 'ahorros'), // solo se restan del ahorro compartido
    compartido: suma((g) => g.tipo === 'compartido'),
    personal: porPersona((p) => suma((g) => g.tipo === 'personal' && g.pago === p)),
    pagoCompartido: porPersona((p) => suma((g) => g.tipo === 'compartido' && g.pago === p)),
    porCategoria: Object.fromEntries(Object.keys(CATEGORIAS).map((c) => [c, suma((g) => g.categoria === c && g.tipo !== 'ahorros')])),
  };
  r.cierre = calcularCierre(r, ingresos || {});
  return r;
}

function calcularCierre(r, ingresos) {
  if (!PERSONAS.every((p) => typeof ingresos[p] === 'number')) return { estado: 'pendiente' };
  const base = porPersona((p) => redondear(ingresos[p] - r.personal[p]));
  const positiva = porPersona((p) => Math.max(0, base[p]));
  const suma = positiva.Kelly + positiva.Frank;
  if (suma <= 0) return { estado: 'sin-base', base };

  const porcentaje = porPersona((p) => positiva[p] / suma);
  const parteKelly = redondear(r.compartido * porcentaje.Kelly);
  const parte = { Kelly: parteKelly, Frank: redondear(r.compartido - parteKelly) };
  const sobrante = porPersona((p) => redondear(base[p] - parte[p]));
  const ahorroCompartido = porPersona((p) => redondear(Math.max(0, sobrante[p]) * AHORRO_COMPARTIDO));
  const ahorroPersonal = porPersona((p) => redondear(Math.max(0, sobrante[p]) - ahorroCompartido[p]));
  const ahorroCompartidoTotal = redondear(ahorroCompartido.Kelly + ahorroCompartido.Frank);
  const ahorroCompartidoDisponible = redondear(ahorroCompartidoTotal - r.gastosAhorros);
  const avisos = PERSONAS.filter((p) => sobrante[p] < 0).map((p) => `A ${p} no le alcanzó el ingreso este mes, así que su ahorro queda en 0.`);
  if (ahorroCompartidoDisponible < 0) avisos.push('Los gastos de los ahorros superan el ahorro compartido de este mes.');
  const saldo = redondear(r.pagoCompartido.Kelly - parte.Kelly); // positivo: Frank le debe a Kelly
  return {
    estado: 'listo', base, porcentaje, parte, sobrante, ahorroCompartido, ahorroPersonal,
    ahorroCompartidoTotal, ahorroCompartidoDisponible, avisos,
    deuda: saldo === 0 ? null : { de: saldo > 0 ? 'Frank' : 'Kelly', a: saldo > 0 ? 'Kelly' : 'Frank', monto: Math.abs(saldo) },
  };
}
