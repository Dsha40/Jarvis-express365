import IP from './api_conexion';
import axiosInstance from './instanceAxios';
import sessionAxios from './sessionAxios.js';
import { deviceHeaders } from '../tickets/deviceId.js';


/*  LAS PETICIONES DEL CICLO DE LA ROTACIÓN
 *
 *  Todo lo que el register de mesas le pide a api_jarvis365 sobre las rotaciones (su recurso
 *  'rotation'). La estructura de una rotación está en libs/tickets/tableRecords.js.
 *
 *  Cada función devuelve una promesa que, si falla, rechaza con un Error cuyo `message` ya se puede
 *  enseñar al operador tal cual: lo que contestó la API (el interceptor de instanceAxios lo pone ahí)
 *  o, cuando la API no dijo nada útil, uno escrito aquí según el caso. Lleva además `status`, por si
 *  el componente quiere hacer algo más que mostrarlo.
 *
 *  Los cuerpos viajan TAL CUAL los arma quien llama, sin una lista de propiedades: el ciclo de la
 *  rotación va a seguir creciendo, y un campo nuevo no debe obligar a tocar este archivo. Lo que sobre
 *  —lo interno de esta app, como 'key' y 'edited' de los procesos— lo descarta la API, que valida con
 *  `stripUnknown`; lo que sí tiene que guardar, tiene que estar en su esquema y su modelo.
 *
 *  Lo que GUARDA —la rotación, sus correcciones y sus toques— va por sessionAxios (pedido del usuario): si la sesión
 *  venció, se abre el formulario de volver a entrar y el guardado se repite solo al entrar el mismo usuario. Lo que
 *  solo LEE sigue por instanceAxios: una lectura de fondo no debe abrir un formulario por su cuenta.
 */


// Las que CAMBIAN una rotación llevan la cabecera del equipo (deviceHeaders, libs/tickets/deviceId.js): la API deja
// cambiarla a quien la creó o a cualquiera desde el equipo donde nació (pedido del usuario, 2026-11-29).


// rotationError = «el error de una petición, con un mensaje que entienda el operador»
// Recibe el error de axios, el mensaje para cuando nadie dijo nada útil ('No se pudo guardar…') y el de
// un 409, que no quiere decir lo mismo al guardar que al corregir; devuelve un Error con `message`,
// `status`, el original en `cause` y, si la API la mandó, la rotación como la tiene ella en `rotation` (un 403 de
// quien no la creó y un 423 de lo verificado la traen, para volver a ponerla en pantalla).
function rotationError(error, fallback, conflict = 'Esta rotación ya estaba guardada') {

    // status = «el código HTTP»; sin respuesta (red caída, servidor apagado) es 0
    const status = error?.response?.status ?? 0;

    // fromApi = «el texto que mandó la API», si mandó uno (el interceptor lo dejó en error.message)
    const fromApi = error?.response?.data?.message;

    //  Un 404 CON texto es de la API («No existe un establecimiento llamado…»); SIN texto es que la
    //  ruta no existe: la API todavía no tiene el recurso desplegado.
    const message = status === 0 ? 'No hay conexión con el servidor'
        : status === 401 ? (error?.code === 'SESSION_EXPIRED' ? error.message : 'La sesión expiró: vuelve a iniciar sesión')
        : status === 409 ? conflict
        : fromApi || (status === 404 ? 'El servidor todavía no tiene las rotaciones: falta actualizar la API' : fallback);

    return Object.assign(new Error(message), { status, cause: error, rotation: error?.response?.data?.rotation ?? null });
}



// saveRotation = «guardar UNA rotación en la API» (POST /rotation)
// Resuelve con la rotación tal como quedó guardada. Rechaza con el error de rotationError.
// Recibe: body, el cuerpo tal cual se envía —la rotación con `establishment` y `clientId`—.
export const saveRotation = (body) => {
    return new Promise((resolve, reject) => {
        sessionAxios.post(`${IP}/rotation`, body)
            .then(response => resolve(response.data))
            .catch(error => reject(rotationError(error, 'No se pudo guardar la rotación')));
    });
};

// El disquete de Mesas y el bloque de las de días anteriores ya no usan el POST: cierran por la cola de la subida en
// vivo (syncRotation, más abajo; libs/tickets/rotationSync.js). El POST queda para las anotadas después en Registros.



// updateRotation = «corregir una rotación ya guardada» (PUT /rotation/id=<id>)
// La API anota cada cambio en `changes` de la rotación —quién, cuándo, la propiedad, el valor de antes y
// el nuevo— y resuelve con la rotación entera, ya corregida. Rechaza con el error de rotationError.
// Recibe: data, lo que cambia tal cual ({ tableNumber: '33' }, { hourTouch: '10:45:00' }), e id, el _id
// de lo que cambia: la rotación, uno de sus procesos o uno de sus toques.
export const updateRotation = (data, id) => {
    return new Promise((resolve, reject) => {
        sessionAxios.put(`${IP}/rotation/id=${id}`, data, { headers: deviceHeaders() })
            .then(response => resolve(response.data))
            .catch(error => reject(rotationError(error, 'No se pudo guardar el cambio', 'Alguien la corrigió al mismo tiempo: vuelve a intentarlo')));
    });
};



// addRotationTouch = «apuntar un toque nuevo en una rotación guardada» (POST /rotation/id=<id>/touch)
// Resuelve con la rotación entera, ya con el toque (y su _id). Rechaza con el error de rotationError.
// Recibe: id, el _id de la rotación, y touch, el toque tal cual ({ ref, name, hourTouch, hourTouchFinish, createdAt, recovered }).
export const addRotationTouch = (id, touch) => {
    return new Promise((resolve, reject) => {
        sessionAxios.post(`${IP}/rotation/id=${id}/touch`, touch, { headers: deviceHeaders() })
            .then(response => resolve(response.data))
            .catch(error => reject(rotationError(error, 'No se pudo apuntar el toque')));
    });
};


// addRotationProcess = «añadir un ticket a una rotación guardada» (POST /rotation/id=<id>/process)
// Solo quien creó la rotación (pedido del usuario, 2026-11-29): a otro la API le responde 403 con el porqué, que es el
// mensaje del error. En una ya verificada también se puede: los tickets no los fija la verificación. Un 404 sin mensaje es una API todavía sin esa ruta. Resuelve con la rotación entera, ya con el ticket (y su _id). Rechaza con
// el error de rotationError.
// Recibe: id, el _id de la rotación, y process, el ticket ({ ticketNumber, dishType, orderTaking, markedReadyOnTablet,
// readyInTheKitchen, dishDelivery }).
export const addRotationProcess = (id, process) => {
    return new Promise((resolve, reject) => {
        sessionAxios.post(`${IP}/rotation/id=${id}/process`, process, { headers: deviceHeaders() })
            .then(response => resolve(response.data))
            .catch(error => {
                const failure = rotationError(error, 'No se pudo añadir el ticket');
                if (failure.status === 404 && !error?.response?.data?.message) failure.message = 'El servidor todavía no deja añadir tickets: falta actualizar la API';
                reject(failure);
            });
    });
};



// deleteRotationTouch = «quitar un toque de una rotación guardada» (DELETE /rotation/touch/id=<id>)
// Resuelve con la rotación entera, ya sin el toque. Rechaza con el error de rotationError.
// Recibe: id, el _id del TOQUE (no el de la rotación).
export const deleteRotationTouch = (id) => {
    return new Promise((resolve, reject) => {
        sessionAxios.delete(`${IP}/rotation/touch/id=${id}`, { headers: deviceHeaders() })
            .then(response => resolve(response.data))
            .catch(error => reject(rotationError(error, 'No se pudo quitar el toque')));
    });
};



// deleteRotation = «borrar una rotación guardada» (DELETE /rotation/id=<id>)
// Solo la borra quien la guardó, y no si Client365 ya la verificó o si sigue abierta en Mesas: la API responde
// 403 o 409 con el porqué, y ese es el mensaje del error. Una que ya no existe no es un error: resuelve con
// { removed: false }. Como la API contesta 200 en ese caso, un 404 solo puede ser que la ruta no exista todavía.
// Resuelve con { removed, _id }. Rechaza con el error de rotationError.
// Recibe: id, el _id de la ROTACIÓN.
export const deleteRotation = (id) => {
    return new Promise((resolve, reject) => {
        sessionAxios.delete(`${IP}/rotation/id=${id}`)
            .then(response => resolve(response.data))
            .catch(error => {
                const failure = rotationError(error, 'No se pudo borrar la rotación', error?.response?.data?.message || 'Esta rotación ya no se puede borrar');
                if (failure.status === 404) failure.message = 'El servidor todavía no deja borrar rotaciones: falta actualizar la API';
                reject(failure);
            });
    });
};



//  ── MESAS EN VIVO (libs/tickets/rotationSync.js, hook/useRotationSync.jsx) ──────────────────
//  Las tres van por instanceAxios y no por sessionAxios: las lanza la cola en segundo plano, y una sesión vencida no
//  debe abrir el formulario de volver a entrar por su cuenta. Lo que no sube se queda en la cola y se reintenta.


// syncRotation = «subir una rotación de Mesas, abierta o cerrándola» (PUT /rotation/client=<id>)
// Resuelve con { outcome, rotation }: qué hizo la API ('create', 'update', 'stale' —tenía una más nueva, que es la que
// devuelve—, 'repeated') y la rotación tal como quedó, con quién la creó y quién hizo el último cambio.
// Rechaza con el error de rotationError; un 409 (ya está guardada: es de Registros) trae además `rotation`.
// Recibe: body, el de toSyncBody (rotationSync.js).
export const syncRotation = (body) => {
    return new Promise((resolve, reject) => {
        axiosInstance.put(`${IP}/rotation/client=${encodeURIComponent(body.clientId)}`, body, { headers: deviceHeaders() })
            .then(response => resolve(response.data))
            .catch(error => reject(Object.assign(
                rotationError(error, 'No se pudo subir la rotación', 'Esta rotación ya está guardada: ahora es de Registros'),
                { rotation: error?.response?.data?.rotation ?? null },
            )));
    });
};


// removeOpenRotation = «quitar de la API una rotación abierta que se eliminó de Mesas» (DELETE /rotation/client=<id>)
// Resuelve con { removed, clientId }: removed false si ya no estaba. Rechaza con el error de rotationError (409: ya
// está guardada, y esas no se quitan desde Mesas).
export const removeOpenRotation = (clientId, establishmentId) => {
    return new Promise((resolve, reject) => {
        axiosInstance.delete(`${IP}/rotation/client=${encodeURIComponent(clientId)}`, { params: { establishment: establishmentId }, headers: deviceHeaders() })
            .then(response => resolve(response.data))
            .catch(error => reject(rotationError(error, 'No se pudo quitar la rotación', 'Esta rotación ya está guardada')));
    });
};


// getOpenRotations = «las rotaciones que siguen abiertas en Mesas de un local», de cualquier día (GET /rotation?status=open)
// Resuelve con la lista, como el GET de siempre (con quién la creó y quién hizo el último cambio). Rechaza con el
// error de rotationError.
export const getOpenRotations = (establishmentId) => {
    return new Promise((resolve, reject) => {
        axiosInstance.get(`${IP}/rotation`, { params: { establishment: establishmentId, status: 'open' } })
            .then(response => resolve(Array.isArray(response.data?.documents) ? response.data.documents : []))
            .catch(error => reject(rotationError(error, 'No se pudieron traer las rotaciones abiertas')));
    });
};



// getRotationsByEstablishment = «las rotaciones de un establecimiento en un día» (GET /rotation)
// El día es un DÍA OPERATIVO, como en el resto de la API: de las 08:00 a las 07:00 del día siguiente,
// hora de Caracas, así que una mesa de las 02:00 cuenta en el día anterior.
// Resuelve con { establishment, name, from, to, total, documents }: `documents` son las rotaciones,
// ordenadas por la hora en que empezaron. Rechaza con el error de rotationError; un nombre que no existe
// llega con el mensaje de la API («No existe un establecimiento llamado…»).
// Recibe: name (el nombre del establecimiento, tal cual está en Local) y date (el día, 'AAAA-MM-DD').
export const getRotationsByEstablishment = (name, date) => {
    return new Promise((resolve, reject) => {
        axiosInstance.get(`${IP}/rotation`, { params: { name, from: date } })
            .then(response => resolve(response.data))
            .catch(error => reject(rotationError(error, 'No se pudieron traer las rotaciones')));
    });
};
