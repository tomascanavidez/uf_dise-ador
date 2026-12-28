// Deshacer / rehacer con copias del JSON del plano.
export function crearHistorial(max = 100) {
  let pasado = [], futuro = [];
  return {
    /** Guarda el estado ANTERIOR a un cambio. */
    registrar(estadoAnterior) {
      pasado.push(JSON.stringify(estadoAnterior));
      if (pasado.length > max) pasado.shift();
      futuro = [];
    },
    deshacer(actual) {
      if (!pasado.length) return null;
      futuro.push(JSON.stringify(actual));
      return JSON.parse(pasado.pop());
    },
    rehacer(actual) {
      if (!futuro.length) return null;
      pasado.push(JSON.stringify(actual));
      return JSON.parse(futuro.pop());
    },
    limpiar() { pasado = []; futuro = []; },
    get puedeDeshacer() { return pasado.length > 0; },
    get puedeRehacer() { return futuro.length > 0; },
  };
}
