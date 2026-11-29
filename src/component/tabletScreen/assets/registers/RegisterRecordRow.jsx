import { memo, useState, useEffect, useMemo, useRef } from 'react';
import { WrapperCell, WrapperText } from '../../../cells/GridCells.jsx';
import { getTimeReport } from '../../../../libs/date_time/calculate_time.js';
import { exceedsLimit } from '../../../../libs/date_time/timeLimit.js';
import { worstAlarm } from './alarm.js';
import ProcessToggle from './ProcessToggle.jsx';
import AddProcessButton from './AddProcessButton.jsx';
import ManagerButtons from './ManagerButtons.jsx';
import ReportDelayButton from './ReportDelayButton.jsx';
import ReportedFlag from './ReportedFlag.jsx';
import WaitingAlert from './WaitingAlert.jsx';
import WarnedFlag from './WarnedFlag.jsx';
import useRotationLoop from '../../hook/useRotationLoop.jsx';
import useRowMenu from '../../hook/useRowMenu.jsx';
import ContextMenu from '../../../contextMenu/ContextMenu.jsx';
import RegisterProcessList from './RegisterProcessList.jsx';
import RegisterTouchList from './RegisterTouchList.jsx';
import TouchToggle from './TouchToggle.jsx';
import SaveRecordButton from './SaveRecordButton.jsx';
import VerifierMark from './VerifierMark.jsx';
import { missingForPreparation, isPreparationLate } from './PreparationAlert.jsx';
import { authorshipTitle } from '../../../../libs/tickets/rotationSync.js';
import { lockOf, canChange, fixedFor, FREE } from '../../../../libs/tickets/rotationLocks.js';
import { deviceId } from '../../../../libs/tickets/deviceId.js';
import { SHIFTS } from '../../../../libs/tickets/tableRecords.js';
import { isFinished } from '../../../../libs/tickets/tableView.js';
import { linkedNoveltiesOf, withNoveltyStatus, isApproved, isRejected, RECORD_FIELDS, PROCESS_FIELDS } from '../../../../libs/tickets/linkedNovelties.js';
import { shiftOfTime } from '../../../../libs/date_time/operationalDay.js';
import { clockNow, clockDuration, waitingSeconds } from '../../../../libs/date_time/waitingTime.js';


/*  UNA ROTACIÓN DEL REGISTER: una mesa, desde que se ocupa hasta que se limpia
 *
 *      + │ ▸2 Mesa │ Ocupa │ Primera atención │ Duración │ Desocupa │ Limpieza │ Duración │ G1 G2 A1 │ 3 toques
 *
 *  Cada botón de gerente apunta un toque, con la hora del clic, en 'touch' de la rotación; el contador
 *  de la derecha (TouchToggle) abre la lista de toques, que flota debajo (RegisterTouchList).
 *
 *  La flecha, dentro de la celda de la mesa, despliega debajo los procesos de la rotación —sus pedidos, con sus cuatro horas cada uno
 *  (RegisterProcessList)— y dice cuántos son. Empiezan cerrados, y se despliegan solos cuando la IA
 *  mete en la rotación un proceso nuevo (ver 'seenKeysRef').
 *
 *  UN PROCESO SIEMPRE VA DENTRO DE UNA ROTACIÓN, nunca suelto:
 *      · los que lee la IA entran solos, cada pedido en la rotación de su número de mesa;
 *      · los de a mano, con el «+» de la fila: van a ESA rotación. Si la fila todavía no tiene mesa, el
 *        «+» no crea nada: lleva el cursor a «Mesa» y pide el número, porque un proceso sin mesa no
 *        sabría de qué rotación es.
 *
 *  LO QUE NO SE PUEDE CAMBIAR NO SE OFRECE (pedido del usuario, 2026-11-29; rotationLocks.js): la rotación de otro —la
 *  que llega en vivo de otro equipo— solo se mira: sus celdas no se editan, y sus botones dicen de quién es. De una que
 *  Client365 ya verificó, ni su autor cambia su mesa, su Ocupa ni los toques marcados; lo demás, sí. El registro lo
 *  vuelve a mirar (keepLocked, en useRegisterStore), y la API también.
 *
 *  LA FILA NO GUARDA NADA. La rotación llega entera en 'record' (libs/tickets/tableRecords.js) y todo
 *  lo que se escribe se pide al registro con writeRecord / writeProcess / addProcess. Ni siquiera si sus
 *  listas están desplegadas: eso también va en la rotación ('processesOpen', 'touchesOpen') y se pide con
 *  writeListOpen, para que al cerrar la app y volver a abrirla cada fila siga como se dejó.
 */


// FRESH_MS = «cuánto dura nueva una rotación»: la que abre la IA monta su fila en el acto, y una que vuelve
// de lo guardado al recargar ya tiene una fecha de antes. Ver 'seenKeysRef'.
const FRESH_MS = 5000;

// originText = «de dónde salió un tiempo de referencia, en palabras», para el aviso de la celda en rojo: así se ve
// por qué una demora cuenta con ese tiempo (useTabletSession: attentionOrigin y cleaningOrigin)
const originText = (origin, field) => (
    origin === 'local' ? `configurado en el local (${field})`
        : origin === 'fijo' ? 'fijado por la ventana que monta el register'
            : `de la lista de nombres (limitesDelLocal.js), porque el local no tiene ${field} configurado o no llegó`
);


/*  UNA CELDA QUE EL PEDIDO PARA LLEVAR NO LLEVA
 *
 *  Una rotación para llevar (record.takeOut: su mesa es un '#ticket') es hueca: solo contiene el proceso
 *  del pedido. Sus horas de mesa, sus duraciones y los toques de gerente no existen, y en su lugar va una
 *  raya roja (registers.css, 'register-cell--na'), sin dato y sin clic: un «-» diría «todavía no pasó».
 *  'children' es lo que tiene que seguir viéndose encima, como el aviso de la fila.
 */
function NotApplicableCell({ title = 'Pedido para llevar: no lleva esta hora', classStyles = '', children }) {
    return (
        <WrapperCell classStyles={`register-cell--na cursor-default gap-1.5 px-1 ${classStyles}`} titulo={title}>
            {children}
        </WrapperCell>
    );
}


/*  @param {object}   record          la rotación: { id, tableNumber, hourOccupies, hourFirstAttention, process, breakUp, tableCleaning }
 *  @param {Map}      liveByKey       lo que dice ahora mismo el seguimiento de cada pedido, por su key
 *  @param {string}   attentionLimit  el límite de primera atención del local, 'HH:MM:SS'
 *  @param {string}   cleaningLimit   el límite de limpieza del local, 'HH:MM:SS'
 *  @param {string}   attentionOrigin de dónde salió el de primera atención: 'local', 'lista' o 'fijo' (useTabletSession)
 *  @param {string}   cleaningOrigin  de dónde salió el de limpieza: 'local' o 'lista'
 *  @param {function} writeRecord     anota (id de la rotación, campo, valor)
 *  @param {function} writeProcess    anota (id de la rotación, id del proceso, campo, valor)
 *  @param {function} writeListOpen   despliega o pliega una lista (id de la rotación, 'processesOpen' | 'touchesOpen', boolean)
 *  @param {function} addProcess     añade un proceso en blanco a la rotación (id)
 *  @param {function} deleteProcess   borra un proceso (id de la rotación, id del proceso)
 *  @param {function} clearRecord     deja la rotación en blanco (id de la rotación), ya guardada en la API
 *  @param {function} addTouch        apunta un toque de gerente (id de la rotación, gerente)
 *  @param {function} writeTouch      corrige una hora de un toque (id de la rotación, id del toque, 'hourTouch' o 'hourTouchFinish', hora)
 *  @param {function} deleteTouch     borra un toque (id de la rotación, id del toque)
 *  @param {function} onReportDelay   qué hacer cuando se pide reportar una demora
 *  @param {object}   grid            la rejilla de la fila (tableGrid): la misma que la de la cabecera
 *  @param {Array}    managers        los botones de los gerentes del local (managers.js)
 *  @param {number}   widthOfManagers lo que mide su columna, para que los procesos la dejen libre
 *  @param {string}   establishmentId el _id del local: a cuál se guarda la rotación (el disquete)
 *  @param {function} closeRecord     el disquete: la cierra en la API por la cola y limpia la fila ya (store.closeRecord)
 *  @param {object}   authorship      opcional. Quién la creó y quién hizo su último cambio, en vivo (authorshipOf, en
 *                                    rotationSync.js): el title de la celda Mesa
 *  @param {boolean}  pending         tiene cambios esperando en la cola para subir
 *  @param {object}   dishTypes       el tipo de plato del local (createDishTypes, en dishTypes.js): las opciones del
 *                                    select y el tiempo de preparación de cada plato
 *  @param {string}   match           opcional. Cómo coincide su mesa con lo que se busca en la barra de herramientas
 *                                    (matchOf, en tableView.js): 'exact' marca la celda Mesa; 'partial' o '', nada.
 *  @param {Map}      novelties       opcional. Las novedades enlazadas a las rotaciones, enteras: _id → documento
 *                                    (useLinkedNovelties, en la sesión). Ver 'linked'.
 *  @param {object}   verification    opcional. Quién la verificó en Client365, y cada uno de sus toques: { mark, first,
 *                                    second, touches } (useVerificationMarks, en la sesión). Su foto va en la celda
 *                                    Mesa (VerifierMark) y la de cada toque, en su lista.
 *  @param {string}   userId          opcional. El _id de quien usa la app: con 'authorship', si la rotación es suya
 *  @param {boolean}  justVerified    opcional. Client365 la acaba de verificar: la fila destella unos segundos
 */
function RegisterRecordRow({ record, liveByKey, attentionLimit, cleaningLimit, attentionOrigin, cleaningOrigin, writeRecord, writeProcess, writeListOpen, addProcess, deleteProcess, clearRecord, closeRecord, addTouch, writeTouch, deleteTouch, onReportDelay, grid, managers, widthOfManagers, establishmentId, authorship = null, pending = false, dishTypes, match = '', novelties, verification = null, userId = null, justVerified = false }) {

    // open = «los procesos están desplegados»; touchesOpen = «los toques de gerente están desplegados».
    // Salen de la rotación y no de un estado de la fila: así se guardan en el equipo con ella.
    const open = record.processesOpen === true;
    const touchesOpen = record.touchesOpen === true;

    // setOpen / setTouchesOpen = «desplegar o plegar» cada lista, en la rotación (writeListOpen)
    const setOpen = (value) => writeListOpen(record.id, 'processesOpen', value);
    const setTouchesOpen = (value) => writeListOpen(record.id, 'touchesOpen', value);


    /*  SE DESPLIEGA SOLA CUANDO LA IA LE METE UN PROCESO
     *
     *  Si llega a esta rotación un pedido de la tablet que la fila no conocía, la lista se abre para que
     *  se vea. Lo que ya conocía no la abre: si alguien la cerró, sigue cerrada hasta el próximo proceso
     *  nuevo. Los procesos a mano tampoco: esos los abre el «+».
     *
     *  Al montarse la fila no hay nada con qué comparar, y ahí se mira la fecha: la rotación que abre la
     *  IA llega ya con su primer proceso y recién creada, y se abre; la que vuelve de lo guardado al
     *  recargar es de antes, y se queda como se dejó ('processesOpen').
     */

    // tabletKeys = «los pedidos de la tablet que tiene la rotación», en una sola cadena para compararlos
    const tabletKeys = record.process.map(process => process.key).filter(Boolean).join('|');

    // seenKeysRef = «los pedidos de la tablet que la fila ya conocía». null = se acaba de montar.
    const seenKeysRef = useRef(null);

    useEffect(() => {
        const seen = seenKeysRef.current;
        const keys = tabletKeys === '' ? [] : tabletKeys.split('|');
        seenKeysRef.current = new Set(keys);

        if (seen === null) {
            const fresh = record.date && Date.now() - new Date(record.date).getTime() < FRESH_MS;
            if (keys.length > 0 && fresh) setOpen(true);
            return;
        }

        if (keys.some(key => !seen.has(key))) setOpen(true);
    }, [tabletKeys, record.date]);

    // tableInputRef = «el campo de la mesa», para llevar ahí el cursor cuando falta
    const tableInputRef = useRef(null);

    // noTable = «la rotación todavía no tiene número de mesa»
    const noTable = String(record.tableNumber ?? '').trim() === '';

    // takeOut = «es un pedido para llevar»: su mesa es un '#ticket' y no lleva horas de mesa ni toques
    const takeOut = record.takeOut === true;

    //  Al escribir '#14' en la mesa se crea solo el proceso de ese ticket (withTicketProcess, en
    //  tableRecords.js), y la lista se abre para verlo. Solo cuando aparece, no al montarse la fila: lo que
    //  vuelve de lo guardado se queda como se dejó.
    // processCountRef = «cuántos procesos tenía la fila»
    const processCountRef = useRef(record.process.length);
    useEffect(() => {
        if (takeOut && record.process.length > processCountRef.current) setOpen(true);
        processCountRef.current = record.process.length;
    }, [takeOut, record.process.length]);

    // lock = «lo que se puede cambiar de esta rotación» (lockOf, en rotationLocks.js): de otro, nada; verificada, todo
    // menos su mesa, su Ocupa y los toques marcados. Una fila libre, todo.
    const lock = useMemo(
        () => (record.date ? lockOf({ entry: verification, authorId: authorship?.createdById ?? null, owner: authorship?.createdBy ?? '', userId, device: record.deviceId ?? null, thisDevice: deviceId() }) : FREE),
        [record.date, verification, authorship, userId, record.deviceId]
    );

    // write = «anotar un dato de esta rotación», o nada si ese dato no se puede cambiar (la celda queda de solo lectura)
    const write = (field) => (canChange(lock, field) ? (value) => writeRecord(record.id, field, value) : undefined);


    //  Aviso de la propia fila, no un alert() del sistema: en la aplicación de escritorio un alert es un
    //  diálogo nativo que CONGELA la ventana entera, incluido el espejo de la tablet. Sale encima de toda la
    //  fila (noticeBanner) y se va solo a los 4 s —una frase entera no se leía en 2,5—, o antes al pulsarlo.
    const [notice, setNotice] = useState('');

    useEffect(() => {
        if (!notice) return;
        const timer = setTimeout(() => setNotice(''), 4000);
        return () => clearTimeout(timer);
    }, [notice]);


    // askingTable = «se está pidiendo el número de mesa»: se pulsó el «+» en una fila sin mesa.
    // La celda «Mesa» se marca unos segundos, o hasta que se escriba en ella.
    const [askingTable, setAskingTable] = useState(false);

    useEffect(() => {
        if (!askingTable) return;
        const timer = setTimeout(() => setAskingTable(false), 4000);
        return () => clearTimeout(timer);
    }, [askingTable]);


    // addOne = «añadir un proceso a esta rotación y desplegarla para anotarlo»
    // Sin mesa no: el cursor va a «Mesa» y se pide el número.
    const addOne = () => {
        if (!lock.mine) return setNotice(lock.note);
        if (noTable) {
            tableInputRef.current?.focus();
            return setAskingTable(true);
        }

        addProcess(record.id);
        setOpen(true);
    };

    // touchOne = «apuntar un toque de un gerente en esta rotación». Como el «+», sin mesa no: pide el número.
    const touchOne = (manager) => {
        if (!lock.mine) return setNotice(lock.note);
        if (noTable) {
            tableInputRef.current?.focus();
            return setAskingTable(true);
        }

        addTouch(record.id, manager);
    };

    // authorshipText = «quién la creó y quién la cambia»: el title de la celda Mesa, en vivo (y si espera para subirse).
    // Si su número no se puede cambiar, primero por qué.
    const tableFixed = fixedFor(lock, 'tableNumber');
    const authorshipText = [tableFixed, authorshipTitle(authorship, pending)].filter(Boolean).join(' · ');

    // shift = «el turno con que se mide la preparación de sus platos»: el de la rotación (stampShift) o, en una de antes
    // de existir el turno, el que dice la hora del equipo. En los cambios de turno, sin ninguno de los dos, el de día.
    const shift = SHIFTS.includes(record.shift) ? record.shift : shiftOfTime(clockNow()) ?? 'day';

    // loop = «el bucle de la rotación» (useRotationLoop, pedido del usuario): un setInterval que arranca al activarse
    // la rotación —la fila se usa por primera vez y toma fecha— y se para con clearInterval al guardarla (saveOne).
    // Cada segundo mira sus esperas: si lleva demasiado sin primera atención desde Ocupa, sale el triángulo en
    // Ocupa; si lleva demasiado sin limpiar desde Desocupa, en Desocupa. Y por cada pedido ('prep:<id>'), si lleva más
    // que el tiempo de su plato desde la toma de orden sin estar listo en tablet: el icono de cocina de su proceso. Un
    // pedido para llevar no tiene Ocupa ni Desocupa, pero sí pedidos: el bucle corre también para él.
    const waits = {
        attention: { since: record.hourOccupies, done: record.hourFirstAttention !== '', limit: attentionLimit },
        cleaning: { since: record.breakUp, done: record.tableCleaning !== '', limit: cleaningLimit },
    };
    for (const process of record.process) {
        waits[`prep:${process.id}`] = { since: process.orderTaking, done: process.markedReadyOnTablet !== '', limit: dishTypes?.limitOf(process.dishType, shift) ?? '' };
    }

    const loop = useRotationLoop({ active: Boolean(record.date), waits });

    // clearRow = «limpiar la fila entera»: la rotación queda en blanco en su sitio, con un id nuevo.
    // Si estaba subida abierta, se quita de la API (la subida en vivo lo ve sola). La de otro, o una ya verificada, no.
    const clearRow = () => {
        if (clearRecord(record.id) === false) setNotice(lock.mine ? 'Verificada en Client365: no se limpia, se guarda con el disquete' : lock.note);
    };

    // saveOne = «guardar esta rotación», el disquete. Primero valida: sin número de mesa o sin la hora
    // de Ocupa no se guarda, y se dice qué falta. Si es la mesa, el cursor va a su celda, como con el «+».
    // Un pedido para llevar no tiene Ocupa, así que a ese solo se le pide la mesa (su '#ticket').
    // Luego la CIERRA (closeRecord), optimista: la fila se limpia ya y el cierre sube por la cola, también sin
    // internet (se sube al volver). Cuando la API la guarda, entra en Registros; si no la acepta, vuelve a su fila.
    const saveOne = () => {

        if (!lock.mine) return setNotice(lock.note);

        // missing = «lo que falta para poder guardar»
        const missing = [
            noTable && 'el número de mesa',
            !takeOut && String(record.hourOccupies ?? '').trim() === '' && 'la hora de Ocupa',
        ].filter(Boolean);

        if (missing.length > 0) {
            if (noTable) {
                tableInputRef.current?.focus();
                setAskingTable(true);
            }
            return setNotice(`Falta ${missing.join(' y ')}`);
        }

        if (!establishmentId) return setNotice('Elige primero el local');

        //  El bucle de la rotación se para aquí, con clearInterval (useRotationLoop): la fila se limpia ya
        loop.stop();
        if (!closeRecord(record)) setNotice('No se pudo guardar: falta el local');
    };

    // preparationPending = «algún pedido pasó de su tiempo de preparación y no se ha reportado»: con la lista cerrada, el
    // icono de cocina no se ve, así que la flecha se pone en rojo. Uno con «Marcada antes de estar listo» reportada no
    // cuenta (pedido del usuario): su tiempo en la tablet no es el real, y su demora de preparación ya no se pide.
    const preparationPending = record.process.some(process => !process.preparationDelay && !process.earlyMarkDelay
        && isPreparationLate(process, dishTypes?.limitOf(process.dishType, shift) ?? '', loop.overdue[`prep:${process.id}`]));

    // alarm = «la peor alarma de sus procesos», para la cuenta de la flecha cuando está cerrada
    const alarm = worstAlarm([
        ...record.process.map(process => (process.key ? liveByKey.get(process.key)?.color ?? '' : '')),
        preparationPending ? 'rojo' : '',
    ]);


    // attention = «la duración de la primera atención»: lo que pasa entre que se ocupa la mesa y se la atiende
    const attention = useMemo(
        () => getTimeReport(record.hourOccupies, record.hourFirstAttention, attentionLimit),
        [record.hourOccupies, record.hourFirstAttention, attentionLimit]
    );

    //  Mientras falte cualquiera de las dos horas no hay nada que calcular, y la celda dice «—» en gris (no
    //  '00:00:00', que parecía una duración de verdad). Con una sola hora se pintaba el resultado ilegible en
    //  verde, como si todo fuera bien.
    // noAttentionYet = «todavía no hay duración que calcular»
    const noAttentionYet = record.hourOccupies === '' || record.hourFirstAttention === '';


    //  La duración de la limpieza se calcula igual, pero contra SU propio límite: lo que pasa entre que
    //  la mesa queda libre y que alguien la deja lista.
    const cleaning = useMemo(
        () => getTimeReport(record.breakUp, record.tableCleaning, cleaningLimit),
        [record.breakUp, record.tableCleaning, cleaningLimit]
    );

    const noCleaningYet = record.breakUp === '' || record.tableCleaning === '';

    // attentionLate / cleaningLate = «la duración pasó del tiempo de referencia del local» (exceedsLimit): de
    // firstAtenttion la primera atención y de TableCleaning la limpieza (ver limitesDelLocal). Su celda va en rojo.
    const attentionLate = !noAttentionYet && exceedsLimit(attention.timeTotal, attentionLimit);
    const cleaningLate = !noCleaningYet && exceedsLimit(cleaning.timeTotal, cleaningLimit);

    // attentionReported / cleaningReported = «su demora ya se reportó»: la fila tiene apuntada la novedad que se envió
    // desde el botón de reportar (firstAttentionDelay / cleaningDelay, ver reportedDelay.js). En lugar del botón va la
    // bandera de «Reportada» (ReportedFlag).
    const attentionReported = Boolean(record.firstAttentionDelay);
    const cleaningReported = Boolean(record.cleaningDelay);

    // linked = «las novedades de esta rotación, enteras», campo a campo: { firstAttentionDelay, cleaningDelay,
    // firstAttentionWarning, cleaningWarning } (linkedNoveltiesOf, en linkedNovelties.js). Cada una trae su documento
    // de la API ('doc') y en qué quedó: 'status' (sin validar, aprobada, invalidada…) y 'edited' (modificada). null en
    // los campos sin novedad. Las de sus procesos las arma cada línea (RegisterProcessLine).
    // Las trae y las tiene al día la sesión (useLinkedNovelties): al abrir la app, y por el socket al validarse.
    const linked = useMemo(() => linkedNoveltiesOf(record, novelties, RECORD_FIELDS), [record, novelties]);

    // attentionApproved / cleaningApproved = «su demora se aprobó» y attentionWarningApproved / cleaningWarningApproved =
    // «su aviso se aprobó»: la celda va en verde, con el texto y la bandera en blanco (pedido del usuario). Una
    // invalidada se queda como reportada, con la X para enviar otra en lugar de la bandera (la pone la bandera).
    const attentionApproved = isApproved(linked.firstAttentionDelay);
    const cleaningApproved = isApproved(linked.cleaningDelay);
    const attentionWarningApproved = isApproved(linked.firstAttentionWarning);
    const cleaningWarningApproved = isApproved(linked.cleaningWarning);

    // durationLook = «cómo va la celda de una duración» (propuesta «C», elegida por el usuario; registers.css):
    //   aprobada               verde, con el texto y la bandera en blanco (pedido del usuario)
    //   reportada              rojo claro y texto negro, quieta. También invalidada: lleva la X en lugar de la bandera
    //   pasada, sin reportar   rojo claro, con el marco rojo que late hasta que se reporte
    //   en tiempo              como siempre
    const durationLook = (late, reported, approved) => (approved ? 'register-cell--approved' : reported ? 'register-cell--reported' : late ? 'register-cell--late register-cell--alert' : '');

    // durationText = «el color del texto de una duración»: blanco aprobada, gris sin calcular, negro reportada, rojo
    // pasada, verde en tiempo
    const durationText = (empty, late, reported, approved) => (approved ? 'text-white font-bold' : empty ? 'text-jx-tinta3' : reported ? 'text-jx-tinta font-bold' : late ? 'text-jx-critico-texto font-bold' : 'text-jx-verde-texto');


    // askForReport = «pedir el reporte de una demora»: 'primera atención' (de Ocupa a Primera atención) o 'limpieza'
    // (de Desocupa a Limpieza). Lo pide el reloj rojo de su duración, y se abre «Demoras» en su formulario con la
    // mesa y las dos horas ya puestas (DelayComponent → Div_first_attention o DivClear, con datosIniciales).
    const askForReport = (tipo) => {
        //  Los nombres de cada objeto son los que espera su formulario de demoras. 'tipo' dice cuál; sin él, la
        //  ventana principal entiende primera atención (así llegaban antes de existir la limpieza).
        //  'limit' es el tiempo de referencia con que se marcó como demora: el formulario lo dice en su descripción.
        //  'recordId' es esta fila: al enviar la alerta, el ObjectId de la novedad vuelve a ella (reportedDelay.js).
        deliver(tipo === 'limpieza'
            ? { tipo, recordId: record.id, tableNumber: record.tableNumber, breakUpTime: record.breakUp, cleaningTime: record.tableCleaning, demora: cleaning.timeTotal, limit: cleaningLimit }
            : { tipo, recordId: record.id, tableNumber: record.tableNumber, customerSeatedTime: record.hourOccupies, firtAtenttionTime: record.hourFirstAttention, demora: attention.timeTotal, limit: attentionLimit });
    };

    // attentionWaiting / cleaningWaiting = «sale el triángulo»: la mesa lleva demasiado esperando (el bucle de la
    // rotación) y todavía no se ha enviado el aviso. La celda lleva además el marco amarillo que late.
    const attentionWaiting = !record.firstAttentionWarning && loop.overdue.attention && record.hourOccupies !== '' && record.hourFirstAttention === '';
    const cleaningWaiting = !record.cleaningWarning && loop.overdue.cleaning && record.breakUp !== '' && record.tableCleaning === '';

    // attentionBadge / cleaningBadge = «la celda de Ocupa / Desocupa lleva a la derecha el aviso»: la bandera amarilla
    // si ya se envió, o el triángulo si la mesa lleva demasiado esperando. Entonces el símbolo de borrar de su hora
    // se va a la izquierda ('register-cell--badge', registers.css), para no taparlo.
    const attentionBadge = Boolean(record.firstAttentionWarning) || attentionWaiting;
    const cleaningBadge = Boolean(record.cleaningWarning) || cleaningWaiting;

    // waitingLook = «cómo va la celda de Ocupa o Desocupa» (pedido del usuario; registers.css), con el color de su hora:
    //   esperando, sin aviso   el marco amarillo que late, con el triángulo
    //   aviso enviado          fondo amarillo pálido, quieta, con la bandera (o la X, si lo invalidaron)
    //   aviso aprobado         verde, con la hora y la bandera en blanco
    const waitingLook = (waiting, warned, approved) => [
        approved ? 'text-white' : 'text-jx-tinta',
        waiting || warned ? 'register-cell--badge' : '',
        approved ? 'register-cell--approved' : waiting ? 'register-cell--waiting' : warned ? 'register-cell--warned' : '',
    ].join(' ');

    // askForWarning = «pedir el aviso de que la mesa sigue esperando»: 'primera atención' (desde Ocupa) o 'limpieza'
    // (desde Desocupa). Lo pide el triángulo de su celda (WaitingAlert) con la hora del clic y lo que lleva esperando.
    // Abre el mismo formulario que su demora, pero en modo aviso ('aviso': la casilla «¿… aún?» marcada) y con la
    // hora del clic en lugar de la segunda, que todavía no hay.
    const askForWarning = (tipo) => (now, waited) => {
        deliver(tipo === 'limpieza'
            ? { tipo, aviso: true, recordId: record.id, tableNumber: record.tableNumber, breakUpTime: record.breakUp, cleaningTime: now, demora: waited, limit: cleaningLimit }
            : { tipo, aviso: true, recordId: record.id, tableNumber: record.tableNumber, customerSeatedTime: record.hourOccupies, firtAtenttionTime: now, demora: waited, limit: attentionLimit });
    };

    // resendWarning = «repetir un aviso que se invalidó» (la X de su bandera, WarnedFlag; pedido del usuario): como el
    // triángulo, con la hora de ahora y lo que lleva esperando hasta ella. Si la espera ya terminó —llegó la primera
    // atención o la limpieza—, con la hora en que terminó: el aviso dice que la mesa seguía esperando, y pasada esa hora
    // ya no es verdad. La hora del primer aviso no se guarda en la rotación; el formulario deja corregirla.
    const resendWarning = (tipo) => () => {
        const [since, end] = tipo === 'limpieza' ? [record.breakUp, record.tableCleaning] : [record.hourOccupies, record.hourFirstAttention];
        const until = end || clockNow();
        askForWarning(tipo)(until, clockDuration(waitingSeconds(since, until) ?? 0));
    };

    // askForPreparation = «pedir el reporte de la demora de preparación de un pedido» (pedido del usuario). Lo pide el
    // icono de cocina de su proceso (PreparationAlert), y se abre «Demoras» en el formulario «Tablet» (tipo 'tablet', el
    // id de su botón) con el ticket, la mesa, el plato y sus horas. Hacen falta todas hasta listo en cocina: si falta
    // alguna, la fila dice cuál. 'processId' es este proceso: al enviar la alerta, el ObjectId de la novedad vuelve a él
    // ('preparationDelay', reportedDelay.js). 'shift' y 'limit', el turno y el tiempo con que se midió.
    const askForPreparation = (process) => {
        const missing = missingForPreparation(process);
        if (missing) return setNotice(`Para reportarla falta ${missing}`);

        deliver({
            tipo: 'tablet',
            recordId: record.id,
            processId: process.id,
            tableNumber: takeOut ? '' : record.tableNumber,
            ticketNumber: process.ticketNumber,
            dish: dishTypes?.dishOf(process.dishType) ?? null,
            orderTaking: process.orderTaking,
            markedReadyOnTablet: process.markedReadyOnTablet,
            readyInTheKitchen: process.readyInTheKitchen,
            dishDelivery: process.dishDelivery,
            shift,
            limit: dishTypes?.limitOf(process.dishType, shift) ?? '',
        });
    };

    // askForEarlyMark = «pedir el reporte de "Marcada antes de estar listo" de un pedido» (pedido del usuario): se sacó
    // de la pantalla de la tablet antes de estar listo en cocina. Lo pide el menú contextual del proceso, y se abre
    // «Demoras» en ese formulario (tipo 'tablet-touch', el id de su botón) con el ticket, la mesa, el plato y las cuatro
    // horas que tenga el proceso. No exige ninguna: las que falten se escriben en el formulario. El plato va como el de
    // la carta si el local la tiene ('dish') y, si no, por su nombre ('dishName'). 'processId' es este proceso: al
    // enviar la alerta, el ObjectId de la novedad vuelve a él ('earlyMarkDelay', reportedDelay.js) y su duración lleva
    // la bandera pirata negra.
    const askForEarlyMark = (process) => {
        deliver({
            tipo: 'tablet-touch',
            recordId: record.id,
            processId: process.id,
            tableNumber: takeOut ? '' : record.tableNumber,
            ticketNumber: process.ticketNumber,
            dish: dishTypes?.dishOf(process.dishType) ?? null,
            dishName: process.dishType,
            orderTaking: process.orderTaking,
            markedReadyOnTablet: process.markedReadyOnTablet,
            readyInTheKitchen: process.readyInTheKitchen,
            dishDelivery: process.dishDelivery,
            shift,
        });
    };

    // deliver = «mandar el reporte a Demoras», y decir en la fila si no se pudo. La de otro no: la novedad se apunta en
    // la rotación, y esa no se cambia.
    const deliver = (report) => {
        if (!lock.mine) return setNotice(lock.note);
        if (record.tableNumber === '') return setNotice('Indica el número de mesa');

        const delivered = onReportDelay?.(report);

        //  Si no llegó, hay que decirlo: un botón que no hace nada y tampoco avisa es peor que uno que no
        //  está, porque quien lo pulsa se queda creyendo que reportó.
        if (delivered === false) setNotice('Esta versión de la aplicación todavía no puede reportar');

        //  Quien recibe el reporte puede negarse y decir por qué, con un texto.
        if (typeof delivered === 'string') setNotice(delivered);
    };


    //  Las clases 'register-rotation…' son los nombres con que se la encuentra en las herramientas del
    //  navegador y en las pruebas, y con los que registers.css pinta la rotación desplegada.
    //  Una fila en uso no lleva fondo propio: debajo están los colores de las columnas (columnStripes), y
    //  al pasar el ratón solo se oscurece un poco, sin taparlos.
    //
    //  UNA FILA LIBRE VA EN GRIS ('register-rotation--free'): es una carcasa sin estrenar, todavía sin
    //  'date'. La fecha se le pone la primera vez que se usa —la IA le mete un pedido, o se escribe en
    //  cualquier celda (tableRecords.js)— y en ese momento se colorea.
    // free = «la fila está libre»: nadie la ha usado todavía
    const free = !record.date;

    // verified = «Client365 ya la verificó»: lleva la foto de quien lo hizo (VerifierMark)
    const verified = !free && Boolean(verification?.mark);

    // canTouchByHand = «se puede apuntar un toque a mano» desde la lista (RegisterTouchManual): con mesa, y sin ser
    // un pedido para llevar, que no lleva toques
    const canTouchByHand = !noTable && !takeOut;

    // finished = «la rotación ya terminó»: la mesa se limpió; un pedido para llevar, cuando se entregaron todos
    // sus platos. El disquete se pone en verde: es la que toca guardar (SaveRecordButton, 'done'). La regla está en
    // tableView.js, la misma con que la barra de herramientas cuenta y muestra las «Terminadas».
    const finished = isFinished(record);


    //  EL CLIC DERECHO (pedido del usuario; propuesta «C · Barra rápida»): el menú de esta fila (useRowMenu). Lo que
    //  ofrece según dónde se pulse está en rowMenu.js; aquí se le da lo que la fila ya sabe y lo que ya sabe hacer,
    //  con los mismos avisos que sus botones.
    const rowMenu = useRowMenu({
        record,
        writeRecord,
        writeProcess,
        setNotice,
        facts: {
            free,
            lock,
            noTable,
            takeOut,
            finished,
            processesOpen: open,
            hasManagers: managers.length > 0,
            //  'rejected': la invalidaron, y se puede enviar otra, como con la X de su bandera
            attention: { duration: noAttentionYet ? '' : attention.timeTotal, late: attentionLate, reported: attentionReported, rejected: isRejected(linked.firstAttentionDelay) },
            cleaning: { duration: noCleaningYet ? '' : cleaning.timeTotal, late: cleaningLate, reported: cleaningReported, rejected: isRejected(linked.cleaningDelay) },
            //  Con «Marcada antes de estar listo» reportada ('earlyMark'), la demora de preparación ya no se pide
            preparationOf: (process) => {
                const limit = dishTypes?.limitOf(process.dishType, shift) ?? '';
                const earlyMark = Boolean(process.earlyMarkDelay);
                const processLinked = linkedNoveltiesOf(process, novelties, PROCESS_FIELDS);
                return {
                    limit,
                    earlyMark,
                    late: !earlyMark && isPreparationLate(process, limit, loop.overdue[`prep:${process.id}`]),
                    reported: Boolean(process.preparationDelay),
                    rejected: isRejected(processLinked.preparationDelay),
                    earlyMarkRejected: isRejected(processLinked.earlyMarkDelay),
                };
            },
        },
        actions: {
            addProcess: addOne,
            toggleProcesses: () => setOpen(!open),
            openTouches: () => setTouchesOpen(true),
            save: saveOne,
            reportAttention: () => askForReport('primera atención'),
            reportCleaning: () => askForReport('limpieza'),
            clearRow,
            reportPreparation: askForPreparation,
            reportEarlyMark: askForEarlyMark,
            deleteProcess: (process) => deleteProcess(record.id, process.id),
        },
    });

    // noticeBanner = «el aviso de la fila» (pedido del usuario: dentro de la Duración de la primera atención no se
    // veía). Una franja ámbar encima de TODA la rotación, con 'absolute' sobre su fila ('relative'), que no ocupa
    // sitio en la rejilla. Es un <span> y no un <div>: las reglas de las celdas ('register-rotation__row > div', en
    // registers.css) no la tocan. Al pulsarla se cierra.
    const noticeBanner = notice && (
        <span className='register-notice' role='alert' title={notice} onClick={() => setNotice('')}>
            <svg className='register-notice__icon' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2.2' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'>
                <path d='M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z' />
                <path d='M12 9v4' />
                <path d='M12 17h.01' />
            </svg>
            <span className='register-notice__text'>{notice}</span>
            <button type='button' className='register-notice__close' aria-label='Cerrar el aviso' title='Cerrar'>
                <svg width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2.6' strokeLinecap='round' aria-hidden='true'>
                    <path d='M6 6l12 12' />
                    <path d='M18 6L6 18' />
                </svg>
            </button>
        </span>
    );

    return (
        <div
            className={`register-rotation ${open ? 'register-rotation--open' : ''} ${free ? 'register-rotation--free' : ''} ${lock.mine ? '' : 'register-rotation--others'} ${justVerified ? 'register-rotation--just-verified' : ''}`}
            data-record-id={record.id}
            onContextMenu={rowMenu.onContextMenu}
        >

            {/*  'relative': los toques de gerente flotan justo debajo de esta fila (RegisterTouchList)  */}
            <div className='register-rotation__row relative w-full transition-colors hover:bg-jx-tinta/5' style={grid}>

                {/*  El «+»: un proceso a mano, que entra en el array 'process' de ESTA rotación. En una
                     fila sin mesa sale tenue y, al pulsarlo, pide el número (ver 'addOne').  */}
                {/*  'register-rail': el «+», Gerentes y el disquete llevan el mismo fondo en todas las filas  */}
                <WrapperCell classStyles='register-rail cursor-default'>
                    <AddProcessButton table={record.tableNumber} waiting={noTable} onAdd={addOne} />
                </WrapperCell>

                {/*  LA MESA, con la flecha de sus procesos pegada a la izquierda (sin procesos no hay flecha).
                     La flecha flota encima ('absolute') para que el número quede centrado igual en todas las
                     filas, la tengan o no. Solo si la celda es tan estrecha que la flecha (unos 40 px) taparía
                     el número (unas 3 cifras, 3ch), el número se aparta lo justo: el relleno sale de que el
                     texto centrado empiece a partir de esos 40 px, y en celdas anchas da 0.
                     En ocre y con «Nº de mesa» mientras se pide el número (ver 'askingTable').
                     El número va grande y grueso, y a la derecha el estado de la rotación: terminada o en
                     curso (la propuesta «A · Ordenada», elegida por el usuario; 'register-mesa-…' en registers.css).
                     Ese icono se aparta del número como la flecha, con el mismo cálculo.
                     Si es justo la mesa que se busca en la barra de herramientas, va marcada en oro ('match').  */}
                <WrapperCell classStyles={`register-mesa-cell relative ${askingTable && noTable ? 'bg-jx-ocre-suave' : ''} ${match === 'exact' ? 'register-mesa-cell--found' : ''} ${tableFixed ? 'register-cell--fixed' : ''}`}>
                    <span className='absolute left-1 top-1/2 -translate-y-1/2'>
                        <ProcessToggle
                            count={record.process.length}
                            open={open}
                            alarm={alarm}
                            onToggle={() => setOpen(!open)}
                        />
                    </span>
                    <input
                        ref={tableInputRef}
                        data-grid-cell='true'
                        data-row={record.id}
                        data-col='tableNumber'
                        className='register-mesa-input w-full h-full text-center bg-transparent placeholder:text-jx-ocre-texto placeholder:font-normal'
                        style={{
                            paddingLeft: record.process.length > 0 ? 'max(0px, calc(80px + 3ch - 100%))' : undefined,
                            //  Con la foto de quien la verificó, el hueco de la derecha es el doble
                            paddingRight: free ? undefined : `max(0px, calc(${verified ? 88 : 44}px + 3ch - 100%))`,
                        }}
                        type='text'
                        value={record.tableNumber}
                        readOnly={Boolean(tableFixed)}
                        onChange={event => write('tableNumber')?.(event.target.value)}
                        placeholder={askingTable && noTable ? 'Nº de mesa' : ''}
                        title={askingTable && noTable ? 'Escribe primero el número de mesa: el proceso va dentro de la rotación de esa mesa' : (authorshipText || undefined)}
                        aria-label='Número de mesa'
                    />
                    {/*  Quién la verificó en Client365: su foto, a la izquierda del estado (pedido del usuario)  */}
                    {verified && <span className='register-mesa-verifier'><VerifierMark entry={verification} /></span>}
                    {
                        !free && (
                            <span
                                className={`register-mesa-status register-mesa-status--${finished ? 'done' : 'open'}`}
                                role='img'
                                aria-label={finished ? 'Terminada' : 'En curso'}
                                title={finished ? (takeOut ? 'Terminada: se entregaron sus platos' : 'Terminada: la mesa ya se limpió') : 'En curso'}
                            >
                                {
                                    finished ? (
                                        <svg width='13' height='13' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='3' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'>
                                            <path d='M5 12l5 5 9-10' />
                                        </svg>
                                    ) : (
                                        <svg width='13' height='13' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2.6' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'>
                                            <circle cx='12' cy='12' r='9' />
                                            <path d='M12 7v5l3 2' />
                                        </svg>
                                    )
                                }
                            </span>
                        )
                    }
                </WrapperCell>

                {/*  UN PEDIDO PARA LLEVAR no lleva ninguna de las seis celdas de la mesa: van tachadas
                     (NotApplicableCell).  */}
                {
                    takeOut ? (
                        <>
                            <NotApplicableCell />
                            <NotApplicableCell />
                            <NotApplicableCell title='Pedido para llevar: no lleva primera atención' />
                            <NotApplicableCell />
                            <NotApplicableCell />
                            <NotApplicableCell title='Pedido para llevar: no lleva limpieza' />
                        </>
                    ) : (
                        <>
                            {/*  OCUPA. Si la mesa espera la primera atención más de lo que dice el local (lo mira el
                                 bucle de la rotación, 'loop'), sale el triángulo de aviso a la derecha. Enviado el
                                 aviso ('firstAttentionWarning'), en su lugar queda la bandera amarilla: en blanco sobre
                                 la celda verde si se aprobó, y la X para enviar otro si se invalidó.  */}
                            <WrapperCell classStyles={`relative ${waitingLook(attentionWaiting, Boolean(record.firstAttentionWarning), attentionWarningApproved)} ${fixedFor(lock, 'hourOccupies') ? 'register-cell--fixed' : ''}`} titulo={fixedFor(lock, 'hourOccupies') || undefined}>
                                <WrapperText value={record.hourOccupies} updateValue={write('hourOccupies')} row={record.id} col='hourOccupies' />
                                {
                                    record.firstAttentionWarning
                                        ? <WarnedFlag kind='primera atención' novelty={linked.firstAttentionWarning} white={attentionWarningApproved} onResend={resendWarning('primera atención')} />
                                        : attentionBadge && (
                                            <WaitingAlert kind='primera atención' since={record.hourOccupies} limit={attentionLimit} table={record.tableNumber} onReport={askForWarning('primera atención')} />
                                        )
                                }
                            </WrapperCell>

                            <WrapperCell classStyles='text-jx-tinta'>
                                <WrapperText value={record.hourFirstAttention} updateValue={write('hourFirstAttention')} row={record.id} col='hourFirstAttention' />
                            </WrapperCell>

                            {/*  DURACIÓN de la primera atención. Es un valor calculado, así que no se toca: va sin
                                 'updateValue'. Si pasa del tiempo del local (attentionLate), la celda va en rojo con
                                 el marco que late y aparece «Reportar»; una vez reportada, queda en rojo claro con
                                 la bandera de «Reportada» (durationLook). Aprobada, en verde con la bandera en blanco;
                                 invalidada, con la X para enviar otra.  */}
                            <WrapperCell classStyles={`gap-1.5 px-1 ${durationLook(attentionLate, attentionReported, attentionApproved)}`} titulo={attentionReported ? withNoveltyStatus('Demora de primera atención reportada', linked.firstAttentionDelay) : attentionLate ? `Pasó del tiempo de referencia de primera atención: ${attentionLimit}, ${originText(attentionOrigin, 'firstAtenttion')}` : undefined}>
                                <WrapperText
                                    classStyles={durationText(noAttentionYet, attentionLate, attentionReported, attentionApproved)}
                                    value={noAttentionYet ? '—' : attention.timeTotal}
                                    row={record.id}
                                    col='attentionDuration'
                                />

                                {attentionReported
                                    ? <ReportedFlag kind='primera atención' novelty={linked.firstAttentionDelay} white={attentionApproved} onResend={() => askForReport('primera atención')} />
                                    : attentionLate && <ReportDelayButton table={record.tableNumber} kind='primera atención' onReport={() => askForReport('primera atención')} />}
                            </WrapperCell>

                            {/*  DESOCUPA. Como Ocupa: si la mesa espera la limpieza más de lo que dice el local, sale el
                                 triángulo de aviso a la derecha (lo mira el bucle de la rotación, 'loop'). Enviado el
                                 aviso ('cleaningWarning'), en su lugar queda la bandera amarilla, que también cambia
                                 si se aprueba o se invalida.  */}
                            <WrapperCell classStyles={`relative ${waitingLook(cleaningWaiting, Boolean(record.cleaningWarning), cleaningWarningApproved)}`}>
                                <WrapperText value={record.breakUp} updateValue={write('breakUp')} row={record.id} col='breakUp' />
                                {
                                    record.cleaningWarning
                                        ? <WarnedFlag kind='limpieza' novelty={linked.cleaningWarning} white={cleaningWarningApproved} onResend={resendWarning('limpieza')} />
                                        : cleaningBadge && (
                                            <WaitingAlert kind='limpieza' since={record.breakUp} limit={cleaningLimit} table={record.tableNumber} onReport={askForWarning('limpieza')} />
                                        )
                                }
                            </WrapperCell>

                            <WrapperCell classStyles='text-jx-tinta'>
                                <WrapperText value={record.tableCleaning} updateValue={write('tableCleaning')} row={record.id} col='tableCleaning' />
                            </WrapperCell>

                            {/*  Y la DURACIÓN de la limpieza. También calculada: sin 'updateValue'. Igual que la de
                                 primera atención, contra el tiempo de limpieza del local (cleaningLate).  */}
                            <WrapperCell classStyles={`gap-1.5 px-1 ${durationLook(cleaningLate, cleaningReported, cleaningApproved)}`} titulo={cleaningReported ? withNoveltyStatus('Demora de limpieza reportada', linked.cleaningDelay) : cleaningLate ? `Pasó del tiempo de referencia de limpieza: ${cleaningLimit}, ${originText(cleaningOrigin, 'TableCleaning')}` : undefined}>
                                <WrapperText
                                    classStyles={durationText(noCleaningYet, cleaningLate, cleaningReported, cleaningApproved)}
                                    value={noCleaningYet ? '—' : cleaning.timeTotal}
                                    row={record.id}
                                    col='cleaningDuration'
                                />

                                {cleaningReported
                                    ? <ReportedFlag kind='limpieza' novelty={linked.cleaningDelay} white={cleaningApproved} onResend={() => askForReport('limpieza')} />
                                    : cleaningLate && <ReportDelayButton table={record.tableNumber} kind='limpieza' onReport={() => askForReport('limpieza')} />}
                            </WrapperCell>
                        </>
                    )
                }

                {/*  Un botón por cada gerente del local y, tras una raya, el de la lista de toques, que está
                     siempre (sin mesa, apagado). Sin gerentes, no hay columna. Un pedido para llevar no lleva
                     toques: va tachada, y solo si ya tenía alguno (de antes de ponerle el '#') queda el
                     botón de la lista, para poder verlos y borrarlos.  */}
                {
                    managers.length > 0 && (
                        takeOut ? (
                            <NotApplicableCell title='Pedido para llevar: no lleva toques de gerente' classStyles='register-rail'>
                                {record.touch.length > 0 && <TouchToggle count={record.touch.length} open={touchesOpen} onToggle={() => setTouchesOpen(!touchesOpen)} />}
                            </NotApplicableCell>
                        ) : (
                            //  'gap-2' y 'register-managers-cell': la burbuja de cada gerente asoma por su esquina
                            //  (registers.css), y necesita sitio y que la celda no la recorte.
                            <WrapperCell classStyles='register-rail register-managers-cell cursor-default gap-2'>
                                <ManagerButtons managers={managers} touches={record.touch} dimmed={noTable} onTouch={touchOne} />
                                <span aria-hidden='true' className='shrink-0 w-px h-[18px] mx-0.5 bg-jx-regla2' />
                                <TouchToggle count={record.touch.length} open={touchesOpen} disabled={noTable} onToggle={() => setTouchesOpen(!touchesOpen)} />
                            </WrapperCell>
                        )
                    )
                }

                {/*  El disquete: guardar la rotación (ver 'saveOne')  */}
                <WrapperCell classStyles='register-rail cursor-default'>
                    <SaveRecordButton table={record.tableNumber} waiting={noTable} done={finished} busy={false} onSave={saveOne} />
                </WrapperCell>

                {/*  Los toques de gerente: flotan encima de las filas de abajo, sin empujarlas. Con mesa y sin
                     ser para llevar se abre también sin toques: su primera fila apunta uno a mano ('onCreate').  */}
                {
                    touchesOpen && (record.touch.length > 0 || canTouchByHand) && (
                        <RegisterTouchList
                            tableNumber={record.tableNumber}
                            touches={record.touch}
                            managers={managers}
                            onWrite={(touchId, field, value) => writeTouch(record.id, touchId, field, value)}
                            onDelete={(touchId) => deleteTouch(record.id, touchId)}
                            onClose={() => setTouchesOpen(false)}
                            onCreate={canTouchByHand ? (manager, times) => addTouch(record.id, manager, times) : undefined}
                            establishmentId={establishmentId}
                            readOnly={!lock.mine}
                            readOnlyNote={lock.mine ? '' : lock.note}
                            marks={verification?.touches ?? null}
                        />
                    )
                }

                {/*  El aviso de la fila, encima de toda ella  */}
                {noticeBanner}

            </div>

            {/*  Los procesos, desplegados debajo  */}
            {
                open && record.process.length > 0 && (
                    <RegisterProcessList record={record} liveByKey={liveByKey} writeProcess={writeProcess} deleteProcess={deleteProcess} widthOfManagers={widthOfManagers} dishTypes={dishTypes} shift={shift} overdue={loop.overdue} onReportPreparation={askForPreparation} onReportEarlyMark={askForEarlyMark} novelties={novelties} readOnly={!lock.mine} />
                )
            }

            {/*  El menú del clic derecho: va con un portal a <body>, fijo a la ventana (ContextMenu)  */}
            <ContextMenu menu={rowMenu.menu} {...rowMenu.content} />

        </div>
    );
}


/*  'memo': cada rotación solo se repinta cuando cambia alguna de sus props. Al anotar en una, las demás
 *  siguen siendo el MISMO objeto (tableRecords.js no cambia nada en su sitio) y se saltan. Por eso las
 *  funciones que recibe tienen que ser estables (useCallback en useRegisterStore y en la sesión): una
 *  función nueva en cada pintado dejaría el 'memo' sin efecto.
 */
export default memo(RegisterRecordRow);
