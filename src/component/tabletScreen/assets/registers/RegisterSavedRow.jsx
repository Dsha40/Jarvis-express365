import { useState, useRef, useEffect } from 'react';
import { getTimeReport } from '../../../../libs/date_time/calculate_time.js';
import { exceedsLimit } from '../../../../libs/date_time/timeLimit.js';
import { WrapperText } from '../../../cells/GridCells.jsx';
import { isTakeOut } from '../../../../libs/tickets/tableRecords.js';
import { dayText } from '../../../../libs/tickets/staleRecords.js';
import { localClock } from '../../../../libs/date_time/operationalDay.js';
import { COLUMNS, tintPercent } from './columns.js';
import SavedTextInput from './SavedTextInput.jsx';
import SavedPerson, { fullName } from './SavedPerson.jsx';
import RegisterSavedToggle, { Chevron } from './RegisterSavedToggle.jsx';
import RegisterSavedProcesses from './RegisterSavedProcesses.jsx';
import RegisterSavedTouches from './RegisterSavedTouches.jsx';
import RegisterSavedChanges from './RegisterSavedChanges.jsx';
import RegisterSavedVerification, { RegisterSavedVerificationDetail } from './RegisterSavedVerification.jsx';
import { isVerified } from '../../../../libs/tickets/verificationMarks.js';
import { VERIFIED_FIELDS, VERIFIED_NOTE } from '../../../../libs/tickets/rotationLocks.js';


/*  UNA ROTACIÓN GUARDADA, EN LA PESTAÑA «REGISTROS»
 *
 *      Hora │ Mesa │ Ocupa │ 1ra Atención │ Desocupa │ Limpieza │ Tiempo de 1ra atención │
 *      Tiempo de limpieza │ Procesos TP │ Toques de gerentes │ Creador │ Edición
 *
 *  «Hora» es cuándo se guardó. Las cinco columnas de datos llevan el color que tienen en la pestaña
 *  Mesas (COLUMNS, en columns.js): la cabecera teñida y la celda con una franja suave. Los dos tiempos
 *  van en cápsulas, en rojo si pasaron del límite; «Creador» es quien la guardó y «Edición», quien la
 *  corrigió por última vez (la última línea de 'changes'), los dos con su foto (SavedPerson). La persona
 *  de «Edición» despliega además la lista de todos los cambios (RegisterSavedChanges).
 *
 *  SE CORRIGE: la mesa escribiéndola y las horas con doble clic; los procesos y los toques, en las listas
 *  que despliegan sus cápsulas. Cada cambio sale por 'onEdit' con el _id de lo que cambia. «Hora» no se
 *  corrige: es cuándo se guardó, y la pone el servidor.
 *
 *  SE BORRA con la papelera del final, que solo sale si llega 'onDelete': en las que guardó quien usa la app.
 *  Preguntar antes es cosa de la sesión (deleteSaved), que es quien borra. Quien la guardó también le AÑADE TICKETS,
 *  al pie de su lista de procesos ('onAddProcess').
 *
 *  LA CAMBIA CUALQUIERA (rotationLocks.js), salvo lo que Client365 ya verificó: su mesa, su Ocupa y los toques que marcó;
 *  lo demás —1ra atención, Desocupa, Limpieza, tickets y toques nuevos— sí. La API lo vuelve a mirar.
 *
 *  UN PEDIDO PARA LLEVAR (isTakeOut: su mesa es un '#ticket') no es una rotación: solo trae su proceso.
 *  Sus horas de mesa, sus dos tiempos y sus toques van tachados, como en la pestaña Mesas; los toques
 *  solo enseñan su cápsula si ya tenía alguno, para poder verlos y quitarlos. La mesa sí se corrige:
 *  quitarle el '#' la vuelve una rotación, y la API recalcula 'takeOut' al guardarla.
 *
 *  UNA ROTACIÓN RECUPERADA (recovered: true: se anotó a mano después, en Registros) va entera en gris
 *  pálido, sin los colores de sus columnas; sus toques recuperados, también en gris (RegisterSavedTouches).
 *
 *  La lista desplegada FLOTA bajo las columnas del ciclo, encima de las filas de abajo: no estira la fila
 *  (pedido del usuario). Para que se vea de quién es, la fila abierta se oscurece un poco. Se cierra con
 *  su botón, con Escape o pinchando fuera de la fila.
 */


// SAVED_GRID = «la rejilla de una rotación guardada»: la misma para la cabecera y cada fila. Las fijas
// son las justas para su contenido, para que a Creador, Edición y Verificación les quede sitio aunque el tablero sea
// estrecho (con el panel de la inferencia abierto). La última, sin título, es la de la papelera.
export const SAVED_GRID = {
    display: 'grid',
    gridTemplateColumns: '56px 48px 84px 84px 84px 84px 88px 100px 100px 92px minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1.25fr) 34px',
    gridAutoRows: 'minmax(42px, auto)',
};

// SAVED_COLUMNS = «las columnas de datos», con el título y el color que tienen en la pestaña Mesas;
// aquí Primera atención se titula «1ra Atención» (pedido del usuario)
export const SAVED_COLUMNS = ['tableNumber', 'hourOccupies', 'hourFirstAttention', 'breakUp', 'tableCleaning']
    .map(id => COLUMNS.find(column => column.id === id))
    .map(column => (column.id === 'hourFirstAttention' ? { ...column, title: '1ra Atención' } : column));

// DRAWER_AREA = «dónde va la lista desplegada»: de la primera columna del ciclo (tras Hora y las de datos) al
// final. Como flota ('position: absolute'), esa zona de la rejilla es su caja: se pega al borde de abajo de la fila.
const DRAWER_AREA = { gridColumn: `${SAVED_COLUMNS.length + 2} / -1`, gridRow: '1' };

// CYCLE_TITLES = «los títulos de las columnas del ciclo», en el orden en que las pinta la fila. «Verificación» es lo
// que dijo la verificación de turno (RegisterSavedVerification).
export const CYCLE_TITLES = ['Tiempo de 1ra atención', 'Tiempo de limpieza', 'Procesos TP', 'Toques de gerentes', 'Creador', 'Edición', 'Verificación'];

// cellTint = «el fondo de una celda»: el color de su columna, suave (reforzado como los demás: tintPercent, en columns.js)
export const cellTint = (column) => `color-mix(in srgb, ${column.color} ${tintPercent(16)}, var(--color-jx-lienzo))`;

// clock = «una fecha como hora HH:MM», con la hora de Windows: la que enseña el reloj del equipo (localClock)
const clock = localClock;

// abandonedText = «lo que se lee de una rotación abandonada»: se quedó en Mesas sin guardar y se guardó días después
// ('abandoned', de la API: rotation.lib.js). El día del guardado es su día operativo, a medianoche UTC.
const abandonedText = (abandoned) => {
    const savedDay = abandoned.savedOperationalDate ? dayText(String(abandoned.savedOperationalDate).slice(0, 10)) : 'otro día';
    const who = fullName(abandoned.savedBy);
    return `Abandonada: se quedó en Mesas sin guardar y se guardó el ${savedDay}, ${abandoned.daysLate} ${abandoned.daysLate === 1 ? 'día' : 'días'} tarde${who ? `, por ${who}` : ''}`;
};


/*  @param {object}   rotation        la rotación tal como la devuelve la API (GET /rotation)
 *  @param {string}   attentionLimit  el límite de primera atención del local, 'HH:MM:SS'
 *  @param {string}   cleaningLimit   el límite de limpieza del local, 'HH:MM:SS'
 *  @param {function} onEdit          corrige un dato: (data, id) — ver editSaved en Registers
 *  @param {function} onAddTouch      apunta un toque: (id de la rotación, gerente) — ver addSavedTouch en Registers
 *  @param {function} onDeleteTouch   quita un toque: (id del toque) — ver deleteSavedTouch en Registers
 *  @param {function} onDelete        opcional. Borra la rotación: (rotación) — ver deleteSaved en useSavedRotations.
 *                                    Sin él no sale la papelera: no la guardó quien usa la app.
 *  @param {function} onAddProcess    opcional. Añade un ticket: (id de la rotación, ticket) => Promise — ver
 *                                    addSavedProcess. Sin él, no se añade.
 *  @param {Array}    managers        los botones de los gerentes del local, para la placa de cada toque
 *  @param {Array}    dishOptions     las opciones del tipo de plato de sus procesos (dishTypes.js)
 *  @param {object}   verification    opcional. Lo que dijo la verificación de turno de esta rotación (indexMarksById):
 *                                    va en la columna «Verificación», y si ya la marcó, su mesa, su Ocupa y los toques
 *                                    marcados quedan fijos
 */
export default function RegisterSavedRow({ rotation, attentionLimit, cleaningLimit, onEdit, onAddTouch, onDeleteTouch, onDelete, onAddProcess, managers, dishOptions, verification = null }) {

    // open = «qué lista está desplegada»: 'procesos', 'toques', 'cambios' o ninguna ('')
    const [open, setOpen] = useState('');
    const toggle = (list) => setOpen(current => (current === list ? '' : list));

    // rowRef / drawerRef = «la fila» y «la lista desplegada»: para saber si se pinchó fuera y para enseñarla entera
    const rowRef = useRef(null);
    const drawerRef = useRef(null);

    //  Abierta, la lista tapa las filas de abajo: se cierra con Escape o pinchando fuera de la fila. Escape
    //  dentro de un campo es «deja la hora como estaba», no «cierra». Se escucha 'click' y no 'pointerdown'
    //  para que el campo que se esté corrigiendo se guarde al perder el foco ANTES de que la lista se vaya.
    //  Al abrirse se desplaza lo justo para verla entera: en la última fila quedaría bajo el borde.
    //
    //  CAMBIAR DE PESTAÑA NO LA CIERRA: pinchar «Mesas» o «Registros» no cuenta como pinchar fuera, y con
    //  Registros oculta (Registers la deja montada) no escucha nada de lo que se haga en Mesas. Al volver,
    //  sigue abierta donde estaba.
    useEffect(() => {
        if (!open) return undefined;

        drawerRef.current?.scrollIntoView({ block: 'nearest' });

        // hidden = «la fila está en la pestaña oculta»: con 'display: none' no tiene ninguna caja en pantalla
        const hidden = () => rowRef.current?.getClientRects().length === 0;

        const closeOnEscape = (event) => {
            if (event.key !== 'Escape' || event.defaultPrevented || event.target.closest?.('input, select, textarea')) return;
            if (hidden()) return;
            setOpen('');
        };
        //  «Fuera» se mira con el CAMINO del clic tal como era al pulsar (composedPath), no con dónde está ahora lo
        //  pulsado: React repinta antes de que el clic llegue aquí, y un botón que se cambia por otra cosa al pulsarlo
        //  —«Añadir ticket» se cambia por su formulario— ya no está en la fila. Con contains(event.target), ese clic
        //  contaba como de fuera y la lista se cerraba: «Añadir ticket» no hacía nada (pedido del usuario, 2026-11-30).
        const closeOnClickOutside = (event) => {
            if (hidden() || event.target.closest?.('[data-register-tabs]')) return;
            if (rowRef.current && !event.composedPath().includes(rowRef.current)) setOpen('');
        };

        document.addEventListener('keydown', closeOnEscape);
        document.addEventListener('click', closeOnClickOutside);
        return () => {
            document.removeEventListener('keydown', closeOnEscape);
            document.removeEventListener('click', closeOnClickOutside);
        };
    }, [open]);

    // processCount / touchCount = «cuántos procesos y toques tiene la mesa»
    const processCount = rotation.process?.length ?? 0;
    const touchCount = rotation.touch?.length ?? 0;

    // verified = «la verificación de turno ya la marcó» (está o no está, en la 1 o en la 2): su mesa, su Ocupa y los
    // toques que marcó quedan fijos, y ya no se borra (pedido del usuario, 2026-11-29; antes, desde el 2026-11-28,
    // quedaba entera. La API también lo rechaza con 423)
    const verified = isVerified(verification);

    // fixedNote = «por qué este dato no se cambia» ('' si se puede): de una verificada, su mesa y su Ocupa
    const fixedNote = (field) => (verified && VERIFIED_FIELDS.includes(field) ? VERIFIED_NOTE : '');

    // takeOut = «es un pedido para llevar», que no es una rotación (isTakeOut)
    // canAddTouches = «se le pueden apuntar toques»: el local tiene gerentes y no es un pedido para llevar. En una
    // verificada también: el toque nuevo no lo ha marcado nadie.
    const takeOut = isTakeOut(rotation);
    const canAddTouches = managers.length > 0 && !takeOut;

    // canAddProcess = «se le pueden añadir tickets»: no es un pedido para llevar —que es un solo ticket—. En una
    // verificada también: los tickets no los fija la verificación. Entonces su lista de procesos se abre también sin ninguno.
    const canAddProcess = Boolean(onAddProcess) && !takeOut;

    // editSaved = «corregir lo guardado» (sus procesos y sus toques). Los toques marcados no se corrigen: lo mira su
    // lista (lockMarked).
    const editSaved = onEdit;

    // recovered = «se anotó a mano después, en Registros» (la propiedad 'recovered' de la API): la fila va
    // entera en gris ('register-saved-row--recovered', en registers.css). Sus celdas de datos se quedan sin el
    // color de su columna (tintStyle) para que se vea el gris de la fila.
    const recovered = rotation.recovered === true;
    const tintStyle = (column) => (recovered ? undefined : { backgroundColor: cellTint(column) });

    // edit = «corregir un dato de la rotación»: nada si no se puede (el campo queda de solo lectura)
    const edit = (field) => (fixedNote(field) ? undefined : (value) => onEdit({ [field]: value }, rotation._id));

    // attention / cleaning = «las dos duraciones de la mesa», con si se pasaron de su límite
    const attention = rotation.hourFirstAttention ? getTimeReport(rotation.hourOccupies, rotation.hourFirstAttention, attentionLimit) : null;
    const cleaning = rotation.breakUp && rotation.tableCleaning ? getTimeReport(rotation.breakUp, rotation.tableCleaning, cleaningLimit) : null;

    // attentionLate / cleaningLate = «pasó del tiempo de referencia del local» (exceedsLimit: firstAtenttion y TableCleaning)
    const attentionLate = Boolean(attention) && exceedsLimit(attention.timeTotal, attentionLimit);
    const cleaningLate = Boolean(cleaning) && exceedsLimit(cleaning.timeTotal, cleaningLimit);

    // changeCount / lastChange = «cuántas correcciones tiene» y «la última», la que sale en «Edición»
    const changeCount = rotation.changes?.length ?? 0;
    const lastChange = rotation.changes?.at(-1);

    return (
        <div ref={rowRef} className={`register-saved-row ${open ? 'register-saved-row--open' : ''} ${recovered ? 'register-saved-row--recovered' : ''}`} style={SAVED_GRID}>

            {/*  ABANDONADA: se quedó en Mesas sin guardar y se guardó en un día posterior ('abandoned', lo marca la
                 API). La hora va en amarillo, con el reloj, y dice cuántos días tarde y quién la guardó.  */}
            <div
                className={`register-saved-cell font-mono tabular-nums ${rotation.abandoned ? 'register-saved-cell--abandoned' : ''}`}
                title={rotation.abandoned ? abandonedText(rotation.abandoned) : recovered ? 'Hora en que se guardó · rotación recuperada: se anotó a mano, en Registros' : 'Hora en que se guardó'}
            >
                {rotation.createdAt ? clock(rotation.createdAt) : '-'}
            </div>

            {/*  Mesa, Ocupa, 1ra Atención, Desocupa y Limpieza, cada una con el color de su columna. La mesa en
                 negrita y se corrige escribiéndola; las horas, con doble clic (WrapperText). La primera
                 atención en rojo si pasó del límite. En un pedido para llevar, las horas van tachadas.
                 El color va en 'backgroundColor' y no en 'background', que borraría la raya del tachado.  */}
            {
                SAVED_COLUMNS.map(column => (
                    takeOut && column.id !== 'tableNumber'
                        ? <div key={column.id} className='register-saved-cell register-cell--na' style={tintStyle(column)} title='Pedido para llevar: no lleva esta hora' />
                        : (
                            <div
                                key={column.id}
                                className={`register-saved-cell ${fixedNote(column.id) ? 'register-saved-cell--fixed' : 'register-saved-cell--edit'} ${column.id === 'tableNumber' ? 'text-[14px] font-bold' : ''} ${column.id === 'hourFirstAttention' && attentionLate ? 'text-jx-critico-texto font-bold' : ''}`}
                                style={tintStyle(column)}
                                title={fixedNote(column.id) || (column.id === 'tableNumber' ? 'Clic para corregir la mesa' : 'Doble clic para corregir la hora')}
                            >
                                {
                                    column.id === 'tableNumber'
                                        ? <SavedTextInput value={rotation.tableNumber} onCommit={edit('tableNumber')} label='Número de mesa' required />
                                        : <WrapperText value={rotation[column.id]} updateValue={edit(column.id)} compact />
                                }
                            </div>
                        )
                ))
            }

            {
                takeOut ? (
                    <>
                        <div className='register-saved-cell register-saved-cell--cycle register-cell--na' title='Pedido para llevar: no lleva primera atención' />
                        <div className='register-saved-cell register-saved-cell--cycle register-cell--na' title='Pedido para llevar: no lleva limpieza' />
                    </>
                ) : (
                    <>
                        {/*  Tiempo de 1ra atención: de Ocupa a Primera atención  */}
                        <div className='register-saved-cell register-saved-cell--cycle'>
                            <span className={`register-saved-chip ${attentionLate ? 'register-saved-chip--late' : 'register-saved-chip--attention'}`}>
                                {attention ? attention.timeTotal : '-'}
                            </span>
                        </div>

                        {/*  Tiempo de limpieza: de Desocupa a Limpieza. Si al guardarla la mesa no se había desocupado, se dice.  */}
                        <div className='register-saved-cell register-saved-cell--cycle'>
                            {
                                !rotation.breakUp
                                    ? <span className='register-saved-chip register-saved-chip--open' title='La mesa no se había desocupado cuando se guardó'>Sin desocupar</span>
                                    : <span className={`register-saved-chip ${cleaningLate ? 'register-saved-chip--late' : 'register-saved-chip--cleaning'}`}>{cleaning ? cleaning.timeTotal : '-'}</span>
                            }
                        </div>
                    </>
                )
            }

            {/*  Procesos TP (Toast POS) y toques: cada cápsula despliega su lista, una a la vez. Un pedido para
                 llevar no lleva toques: va tachado, y solo si ya tenía alguno queda su cápsula.  */}
            <div className='register-saved-cell register-saved-cell--cycle'>
                <RegisterSavedToggle className='register-saved-chip--process' count={processCount} word='proceso' open={open === 'procesos'} onToggle={() => toggle('procesos')} openEmpty={canAddProcess} />
            </div>
            <div className={`register-saved-cell register-saved-cell--cycle ${takeOut ? 'register-cell--na' : ''}`} title={takeOut ? 'Pedido para llevar: no lleva toques de gerente' : undefined}>
                {
                    (!takeOut || touchCount > 0)
                    && <RegisterSavedToggle className='register-saved-chip--touches' count={touchCount} word='toque' open={open === 'toques'} onToggle={() => toggle('toques')} openEmpty={canAddTouches} />
                }
            </div>

            {/*  Creador y Edición, con su foto. La persona de Edición despliega todos los cambios.  */}
            <div className='register-saved-cell register-saved-cell--cycle register-saved-cell--person' title={fullName(rotation.createdBy)}>
                {rotation.createdBy ? <SavedPerson user={rotation.createdBy} /> : '-'}
            </div>
            <div className='register-saved-cell register-saved-cell--cycle register-saved-cell--person'>
                {
                    lastChange
                        ? (
                            <button
                                type='button'
                                className='register-saved-person-toggle'
                                onClick={() => toggle('cambios')}
                                aria-expanded={open === 'cambios'}
                                title={`${changeCount} ${changeCount === 1 ? 'cambio' : 'cambios'} · el último, de ${fullName(lastChange.user) || 'alguien sin nombre'} a las ${clock(lastChange.changedAt)}`}
                            >
                                <SavedPerson user={lastChange.user} />
                                <Chevron open={open === 'cambios'} />
                            </button>
                        )
                        : <span title='Nadie la ha corregido'>-</span>
                }
            </div>

            {/*  Verificación: quién la verificó, qué dijo y qué toques recuperó o negó; despliega el detalle  */}
            <div className='register-saved-cell register-saved-cell--cycle register-saved-cell--person'>
                <RegisterSavedVerification entry={verification} open={open === 'verificacion'} onToggle={() => toggle('verificacion')} />
            </div>

            {/*  La papelera: solo en las que guardó quien usa la app (onDelete), y no en una ya verificada.  */}
            <div className='register-saved-cell register-saved-cell--cycle'>
                {
                    onDelete && !verified && (
                        <button
                            type='button'
                            className='register-touch-delete'
                            onClick={() => onDelete(rotation)}
                            aria-label={`Borrar la rotación de la mesa ${rotation.tableNumber}`}
                            title='Borrar esta rotación: solo la puede borrar quien la guardó'
                        >
                            <svg width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2.2' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'>
                                <path d='M3 6h18' />
                                <path d='M8 6V4h8v2' />
                                <path d='M6 6l1 14h10l1-14' />
                                <path d='M10 11v5' />
                                <path d='M14 11v5' />
                            </svg>
                        </button>
                    )
                }
            </div>

            {
                open && (
                    <div ref={drawerRef} className='register-saved-drawer' style={DRAWER_AREA}>
                        {
                            open === 'procesos' && (
                                <RegisterSavedProcesses
                                    processes={rotation.process ?? []}
                                    onEdit={editSaved}
                                    dishOptions={dishOptions}
                                    onAdd={canAddProcess ? (fields) => onAddProcess(rotation._id, fields) : undefined}
                                />
                            )
                        }
                        {
                            open === 'toques' && (
                                <RegisterSavedTouches
                                    touches={rotation.touch ?? []}
                                    managers={managers}
                                    onEdit={editSaved}
                                    onAdd={canAddTouches ? (manager) => onAddTouch?.(rotation._id, manager) : undefined}
                                    onDelete={onDeleteTouch}
                                    marks={verification?.touches ?? null}
                                />
                            )
                        }
                        {open === 'cambios' && <RegisterSavedChanges rotation={rotation} />}
                        {open === 'verificacion' && <RegisterSavedVerificationDetail entry={verification} rotation={rotation} managers={managers} />}
                    </div>
                )
            }
        </div>
    );
}
