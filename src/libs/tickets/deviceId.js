/*  EL EQUIPO: un id propio de este ordenador
 *
 *  Pedido del usuario (2026-11-29): «cuando un operador cambia de usuario no puede modificar o completar las rotaciones
 *  que tenía el operador anterior… que desde el mismo PC se pueda modificar con diferentes usuarios al cambiar».
 *
 *  Cada rotación apunta al nacer en qué equipo nació (deviceId, en tableRecords.js), y con ese id viaja a la API. Una
 *  rotación la cambia quien la creó o CUALQUIERA DESDE SU EQUIPO (rotationLocks.js; la API, editProblem): con
 *  «Cambiar de usuario», quien entra en este ordenador termina las mesas del anterior. Desde otro equipo, solo se miran.
 *
 *  El id es un UUID que se crea la primera vez y se queda guardado en este ordenador (localStorage: lo comparten la
 *  ventana principal y la flotante, que son del mismo origen). Si no se puede guardar, vale mientras dure la ventana.
 */


// DEVICE_KEY = «dónde se guarda el id del equipo»
const DEVICE_KEY = 'jarvis-equipo';

// DEVICE_HEADER = «la cabecera con la que cada petición dice desde qué equipo llega» (la API: requestDevice)
export const DEVICE_HEADER = 'X-Jarvis-Device';

// cached = «el id, una vez leído»: no cambia mientras la ventana esté abierta
let cached = null;

// deviceId = «el id de este equipo»: el guardado, o uno nuevo que se guarda
export function deviceId() {
    if (cached) return cached;
    try {
        const saved = window.localStorage.getItem(DEVICE_KEY);
        if (saved) {
            cached = saved;
            return cached;
        }
        cached = crypto.randomUUID();
        window.localStorage.setItem(DEVICE_KEY, cached);
    }
    catch {
        cached = cached ?? crypto.randomUUID();
    }
    return cached;
}

// deviceHeaders = «las cabeceras de una petición que cambia una rotación», con el equipo
export const deviceHeaders = () => ({ [DEVICE_HEADER]: deviceId() });
