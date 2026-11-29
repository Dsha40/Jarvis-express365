import { useState, useEffect, useRef, useCallback } from 'react';
import { readRecords, writeRecords, withBlankRows, setRecordField, setProcessField, setListOpen, appendBlankProcess, applyTabletOrders, createRecord, stampShift, stampDevice, bornAt, withBirth } from '../../../libs/tickets/tableRecords.js';
import { deviceId } from '../../../libs/tickets/deviceId.js';
import { getCurrentTime } from '../../cells/GridCells.jsx';
import { randomTouchFinish } from '../../../libs/date_time/touchFinish.js';
import { useRotationSync } from './useRotationSync.jsx';
import { lockOf, keepLocked, isProtected } from '../../../libs/tickets/rotationLocks.js';

// TOUCH_TIMES = «las horas de un toque que se corrigen a mano» (writeTouch): la del toque y la de su fin
const TOUCH_TIMES = ['hourTouch', 'hourTouchFinish'];
import { onReportedDelay } from '../../../libs/tickets/reportedDelay.js';


/*  EL REGISTRO DE LAS MESAS, EN LA VENTANA
 *
 *  La estructura y sus reglas están en libs/tickets/tableRecords.js. Aquí se tiene en React, se guarda
 *  en el equipo y se le dan las lecturas de la IA:
 *
 *      1. Al abrir, y al cambiar de local, se lee lo guardado de ESE local.
 *      2. Cada vez que el seguimiento publica pedidos, cada uno va a la rotación de su número de mesa
 *         (applyTabletOrders).
 *      3. Lo que se escribe a mano se guarda en cada tecla, y no cada pocos segundos: lo que se quiere
 *         evitar es justo perder lo último que se escribió al cerrar la ventana.
 *      4. Y se sube a la API en vivo, abierto, por una cola que aguanta sin internet (useRotationSync): otros
 *         equipos del local lo ven al momento, y lo que suben ellos entra aquí. El disquete la cierra (closeRecord).
 *
 *  LO QUE NO SE PUEDE CAMBIAR NO SE CAMBIA (pedido del usuario, 2026-11-29; libs/tickets/rotationLocks.js): la rotación
 *  de otro —la que llega en vivo de otro equipo— solo se mira, y de una que Client365 ya verificó, ni su autor cambia su
 *  mesa, su Ocupa ni los toques marcados. Todo lo que se hace AQUÍ pasa por keepLocked antes de quedar puesto, venga de
 *  donde venga (una tecla, el menú, la IA): las celdas ya no dejan, pero esto es lo que de verdad lo para. Lo que llega
 *  de la API (useRotationSync) no pasa por él: eso es lo que ya vale. Limpiar una fila, o vaciar Mesas, deja las que no
 *  se pueden quitar (isProtected).
 *
 *  CON UNA SIMULACIÓN EN MARCHA se trabaja sobre una COPIA. Lo de la tablet de mentira se ve y se
 *  puede tocar, pero no se guarda nada, y al acabar la simulación vuelve el registro de verdad tal como
 *  estaba. Antes, al desconectar el simulador, sus pedidos inventados acababan en el registro real.
 */


// useRegisterStore = «el registro de las mesas»
// Recibe: { establishmentId   el _id del local: de quién es lo que se guarda
//           orders            los pedidos que se están siguiendo ahora (useProcessTracking)
//           simulating        hay una simulación en marcha
//           shift             el turno del toggle de la barra: con él nacen las rotaciones (stampShift)
//           dishTypeOf        el tipo de plato de un pedido de la IA, con la carta del local (dishTypes.js). Opcional
//           userId            el _id de quien usa la app (useSessionUserId): de quién es cada rotación
//           marks }           lo que dijo Client365 de cada rotación de Mesas (useVerificationMarks: byClient)
// Devuelve: { records, writeRecord, writeProcess, writeListOpen, addProcess, deleteProcess, clearRecord, closeRecord, addTouch, writeTouch, deleteTouch, clear, setOrderGuard, reapplyOrders, sync, setOnClosed }
//   records                                          las rotaciones, con las filas en blanco del final
//   writeRecord(recordId, field, value)              anota un dato de una rotación
//   writeProcess(recordId, processId, field, value)  anota una hora de un proceso
//   writeListOpen(recordId, list, open)              despliega o pliega una lista de la fila: 'processesOpen' | 'touchesOpen'
//   addProcess(recordId)                             añade a una rotación un proceso en blanco (el «+»)
//   deleteProcess(recordId, processId)               borra un proceso de una rotación
//   clearRecord(recordId)                            deja la rotación en blanco, en su sitio (ya guardada en la API).
//                                                    false si no se puede quitar: es de otro, o ya verificada
//   closeRecord(record)                              el disquete: la cierra en la API por la cola y la fila se limpia ya
//   sync                                             { status, people, pendingIds }: cómo va la subida y quién creó y
//                                                    cambió cada rotación (useRotationSync)
//   setOnClosed(fn)                                  qué hacer con cada rotación que la API acaba de guardar
//   addTouch(recordId, manager, times?)              apunta un toque de gerente, con la hora del clic o las escritas a mano
//   writeTouch(recordId, touchId, field, value)      corrige una hora de un toque: 'hourTouch' o 'hourTouchFinish'
//   deleteTouch(recordId, touchId)                   borra un toque
//   bringToToday(recordId)                           trae a hoy una rotación de un día anterior que no se puede guardar
//   clear()                                          vacía el registro entero, menos las que no se pueden quitar
//   setOrderGuard(guard)                             quién decide si entra un pedido nuevo de la IA: (pedido) => boolean
//   reapplyOrders()                                  vuelve a pasar los últimos pedidos (tras cambiar lo que decide quien decide)
function useRegisterStore({ establishmentId, orders, simulating, shift, dishTypeOf, userId = null, marks = null }) {

    const [records, setRecords] = useState(() => withBlankRows([]));

    // recordsRef = «las mesas, ya escritas». Se escribe en cada tecla, y la tecla siguiente tiene que
    // leer lo de la anterior sin esperar a que React vuelva a pintar.
    const recordsRef = useRef(records);

    // realRef = «el registro de verdad, apartado mientras se simula». null = no se está simulando.
    const realRef = useRef(null);

    //  Lo que necesitan las funciones de abajo, siempre al día. Va en refs para que esas funciones sean
    //  SIEMPRE LAS MISMAS: el register va con 'memo', y una función nueva en cada pintado lo repintaría.
    const establishmentRef = useRef(establishmentId);
    const simulatingRef = useRef(simulating);
    const shiftRef = useRef(shift);
    establishmentRef.current = establishmentId;
    simulatingRef.current = simulating;
    shiftRef.current = shift;

    // userIdRef / marksRef / peopleRef = «quién usa la app, qué verificó Client365 y quién creó cada rotación»: con ellos
    // se sabe qué se puede cambiar de cada una (lockFor). peopleRef lo pone la subida en vivo, más abajo.
    const userIdRef = useRef(userId);
    const marksRef = useRef(marks);
    const peopleRef = useRef(new Map());
    userIdRef.current = userId;
    marksRef.current = marks;

    // lockFor = «lo que se puede cambiar de una rotación» (lockOf, en rotationLocks.js). Una fila libre, nada que mirar.
    const lockFor = useCallback((record) => {
        if (!record?.date) return null;
        const authorship = peopleRef.current?.get(record.id) ?? null;
        return lockOf({
            entry: marksRef.current?.get(record.id) ?? null,
            authorId: authorship?.createdById ?? null,
            owner: authorship?.createdBy ?? '',
            userId: userIdRef.current,
            device: record.deviceId ?? null,
            thisDevice: deviceId(),
        });
    }, []);


    // syncRef = «la subida en vivo» (useRotationSync, más abajo): commit le avisa de cada cambio
    const syncRef = useRef(null);

    // commit = «dejar puestas unas mesas»: se pintan y, si no se simula, se guardan y se suben
    // Por aquí pasa todo cambio, así que es aquí donde la rotación que acaba de nacer toma el turno (stampShift) y donde
    // lo que no se puede cambiar se queda como estaba (keepLocked). 'trusted': viene de la API, y eso ya vale.
    const commit = useCallback((next, trusted = false) => {
        const allowed = trusted ? next : keepLocked(recordsRef.current, next, lockFor);
        //  La que acaba de nacer toma el turno, y el equipo donde nace: solo si nace AQUÍ. Lo que llega de la API
        //  ('trusted') trae el suyo, o ninguno (de antes del campo), y ponerle este haría que este equipo se la quedara.
        const shifted = stampShift(recordsRef.current, allowed, shiftRef.current);
        const withBlanks = withBlankRows(trusted ? shifted : stampDevice(recordsRef.current, shifted, deviceId()));
        if (withBlanks === recordsRef.current) return;

        recordsRef.current = withBlanks;
        setRecords(withBlanks);

        if (simulatingRef.current) return;
        writeRecords(establishmentRef.current, withBlanks);
        syncRef.current?.notify(withBlanks);
    }, [lockFor]);


    //  1. AL ABRIR Y AL CAMBIAR DE LOCAL: lo guardado de ESE local. Si se está simulando, eso es lo que
    //     queda apartado, y la simulación sigue encima.
    useEffect(() => {
        const loaded = withBlankRows(readRecords(establishmentId));

        if (simulatingRef.current) realRef.current = loaded;

        recordsRef.current = loaded;
        setRecords(loaded);
    }, [establishmentId]);


    //  LA SIMULACIÓN: al empezar se aparta el registro de verdad; al acabar, vuelve tal cual.
    //  No hace falta copiarlo: tableRecords.js nunca cambia nada en su sitio, así que lo apartado no lo
    //  toca nadie.
    useEffect(() => {
        if (simulating) {
            realRef.current = recordsRef.current;
            return;
        }

        if (!realRef.current) return;

        const real = realRef.current;
        realRef.current = null;

        recordsRef.current = real;
        setRecords(real);
    }, [simulating]);


    // orderGuardRef = «quién decide si entra un pedido NUEVO de la IA» (el 4º parámetro de applyTabletOrders).
    // Lo pone la sesión con setOrderGuard (useSavedRotations): pregunta si el ticket ya se guardó hoy.
    // null = entran todos. Va en una ref: cambiarlo no tiene por qué repintar nada.
    const orderGuardRef = useRef(null);

    // ordersRef = «los últimos pedidos que publicó el seguimiento», para volver a pasarlos (reapplyOrders)
    const ordersRef = useRef(orders);
    ordersRef.current = orders;

    // dishTypeOfRef = «cómo se elige el tipo de plato de un pedido», el de la carta del local
    const dishTypeOfRef = useRef(dishTypeOf);
    dishTypeOfRef.current = dishTypeOf;

    // applyOrders = «cada pedido a su mesa», preguntando a quien decide (orderGuardRef) por cada pedido nuevo.
    // También al simular: lo que se guarda con el disquete durante una simulación va a la API de verdad y
    // sale en «Registros», y el simulador repite números de ticket de una sesión a otra.
    const applyOrders = useCallback(() => {
        commit(applyTabletOrders(recordsRef.current, ordersRef.current, new Date(), orderGuardRef.current ?? undefined, dishTypeOfRef.current ?? undefined));
    }, [commit]);

    //  2. LO QUE LEE LA IA: cada vez que el seguimiento publica pedidos. Y también cuando lo pide quien
    //     decide (reapplyOrders): al aceptar un ticket ya guardado, entra en ese momento, sin esperar a la
    //     lectura siguiente. Y cuando llega la carta del local (dishTypeOf): los pedidos que ya estaban toman su
    //     plato sin esperar a la lectura siguiente.
    useEffect(() => {
        applyOrders();
    }, [orders, applyOrders, dishTypeOf]);

    // setOrderGuard = «poner (o quitar, con null) quién decide si entra un pedido nuevo»
    const setOrderGuard = useCallback((guard) => {
        orderGuardRef.current = guard;
    }, []);


    //  3. LO QUE SE ESCRIBE A MANO. Con useCallback: son SIEMPRE las mismas funciones (ver arriba).
    const writeRecord = useCallback((recordId, field, value) => {
        commit(setRecordField(recordsRef.current, recordId, field, value, new Date()));
    }, [commit]);

    const writeProcess = useCallback((recordId, processId, field, value) => {
        commit(setProcessField(recordsRef.current, recordId, processId, field, value, new Date()));
    }, [commit]);

    // writeListOpen = «desplegar o plegar una lista de la fila». Se guarda como lo demás: al volver a abrir
    // la app, cada fila está como se dejó.
    const writeListOpen = useCallback((recordId, list, open) => {
        commit(setListOpen(recordsRef.current, recordId, list, open));
    }, [commit]);


    const addProcess = useCallback((recordId) => {
        commit(appendBlankProcess(recordsRef.current, recordId));
    }, [commit]);


    // deleteProcess = «borrar un proceso de una rotación»
    const deleteProcess = useCallback((recordId, processId) => {
        commit(recordsRef.current.map(record => (
            record.id === recordId ? { ...record, process: record.process.filter(process => process.id !== processId) } : record
        )));
    }, [commit]);


    // blankRecord = «dejar en blanco una rotación», en su sitio: lo que tenía ya está guardado en la API.
    // Vuelve con un id nuevo: el viejo ya lo tiene la API, y repetirlo daría «ya estaba guardada».
    // Si estaba subida abierta y no se cerró, se quita de la API (useRotationSync lo ve solo).
    const blankRecord = useCallback((recordId) => {
        commit(recordsRef.current.map(record => (record.id === recordId ? createRecord() : record)));
    }, [commit]);

    // clearRecord = «limpiar la fila» a mano: no la de otro, ni una que Client365 ya verificó (isProtected), que la API
    // tampoco quita. Devuelve false si no se limpió.
    const clearRecord = useCallback((recordId) => {
        const record = recordsRef.current.find(item => item.id === recordId);
        const lock = record ? lockFor(record) : null;
        if (lock && isProtected(lock)) return false;
        blankRecord(recordId);
        return true;
    }, [blankRecord, lockFor]);


    //  4. EN VIVO: lo que cambia aquí se sube, y lo que suben otros equipos del local entra (useRotationSync).
    //     'apply' es el mismo commit: lo que llega de fuera se pinta y se guarda en el equipo como lo escrito aquí.
    const sync = useRotationSync({
        establishmentId,
        getRecords: () => recordsRef.current,
        apply: (change) => commit(change(recordsRef.current), true),
        paused: simulating,
    });
    syncRef.current = sync;
    peopleRef.current = sync.people;

    // closeRecord = «el disquete»: la rotación sube CERRADA por la cola y su fila se limpia ya, sin esperar a la API
    // (optimista). Si la API no la acepta, vuelve a su fila. Devuelve false si no hay local al que subirla, o si no es
    // de quien usa la app. Una verificada SÍ se guarda: es como se termina.
    const closeRecord = useCallback((record) => {
        if (lockFor(record)?.mine === false) return false;
        if (!syncRef.current?.close(record)) return false;
        blankRecord(record.id);
        return true;
    }, [blankRecord, lockFor]);


    // changeTouches = «cambiar los toques de una rotación»: 'change' recibe su lista y devuelve la nueva
    const changeTouches = useCallback((recordId, change) => {
        commit(recordsRef.current.map(record => (
            record.id === recordId ? withBirth(record, { ...record, touch: change(record.touch) }, new Date()) : record
        )));
    }, [commit]);

    // bringToToday = «traer a hoy una rotación de un día anterior» (pedido del usuario, 2026-11-20): vuelve a nacer
    // ahora, con el día de hoy, y deja de estar bloqueada para completarla. Solo la pide la que no se puede guardar en
    // su día porque le falta la mesa o la hora de Ocupa (useStaleRotations): sin esto, lo único que quedaba era
    // eliminarla y perder lo que tenía.
    const bringToToday = useCallback((recordId) => {
        const now = new Date();
        commit(recordsRef.current.map(record => (record.id === recordId ? { ...record, ...bornAt(null, now) } : record)));
    }, [commit]);

    // addTouch = «apuntar un toque de gerente en una rotación», con la hora del clic y su hora de fin: de 5 segundos
    // a un minuto después, al azar (randomTouchFinish). Desde la fila manual de la lista de toques (RegisterTouchManual)
    // llegan además las dos horas escritas a mano ('times'), y mandan ellas.
    // Recibe: recordId, el botón del gerente ({ ref, name }, de managers.js) y, opcional, times ({ hourTouch, hourTouchFinish }).
    const addTouch = useCallback((recordId, manager, times) => {
        const hourTouch = times?.hourTouch || getCurrentTime();
        const hourTouchFinish = times?.hourTouchFinish || randomTouchFinish(hourTouch);
        changeTouches(recordId, touches => [...touches, { id: crypto.randomUUID(), ref: manager.ref, name: manager.name, hourTouch, hourTouchFinish, createdAt: new Date().toISOString() }]);
    }, [changeTouches]);

    // writeTouch = «corregir una hora de un toque»: la del toque ('hourTouch') o la de su fin ('hourTouchFinish')
    const writeTouch = useCallback((recordId, touchId, field, value) => {
        if (!TOUCH_TIMES.includes(field)) return;
        changeTouches(recordId, touches => touches.map(touch => (touch.id === touchId ? { ...touch, [field]: value } : touch)));
    }, [changeTouches]);

    // deleteTouch = «borrar un toque»
    const deleteTouch = useCallback((recordId, touchId) => {
        changeTouches(recordId, touches => touches.filter(touch => touch.id !== touchId));
    }, [changeTouches]);


    // clear = «vaciar el registro entero». Preguntar antes no es cosa de aquí: lo hace la sesión. Se quedan las que no se
    // pueden quitar: las de otro y las que Client365 ya verificó (isProtected).
    const clear = useCallback(() => commit(recordsRef.current.filter((record) => {
        const lock = lockFor(record);
        return Boolean(lock) && isProtected(lock);
    })), [commit, lockFor]);


    //  4. LAS DEMORAS YA REPORTADAS: cuando se envía desde Demoras la alerta que pidió el reloj rojo de una fila,
    //     el ObjectId de la novedad creada se apunta en su rotación ('firstAttentionDelay' o 'cleaningDelay'), y
    //     viaja a la API con ella al guardarla. El aviso llega por libs/tickets/reportedDelay.js, también desde la
    //     ventana principal cuando esta es la flotante. Si la fila ya no está (se guardó y se limpió), no pasa nada.
    //     La demora de preparación es de un pedido: trae 'processId' y va a ese proceso ('preparationDelay').
    useEffect(() => onReportedDelay(({ recordId, processId, field, noveltieId }) => {
        commit(processId
            ? setProcessField(recordsRef.current, recordId, processId, field, noveltieId, new Date())
            : setRecordField(recordsRef.current, recordId, field, noveltieId, new Date()));
    }), [commit]);


    return {
        records, writeRecord, writeProcess, writeListOpen, addProcess, deleteProcess, clearRecord, closeRecord,
        addTouch, writeTouch, deleteTouch, bringToToday, clear, setOrderGuard, reapplyOrders: applyOrders,
        sync: { status: sync.status, people: sync.people, pendingIds: sync.pendingIds },
        setOnClosed: sync.setOnClosed,
    };
}



export { useRegisterStore };
