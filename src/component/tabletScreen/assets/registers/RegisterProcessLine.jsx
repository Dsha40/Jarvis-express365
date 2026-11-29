import { WrapperCell, WrapperText } from '../../../cells/GridCells.jsx';
import { getTimeReport } from '../../../../libs/date_time/calculate_time.js';
import { PROCESS_GRID } from './columns.js';
import { ALARM_COLOR } from './alarm.js';
import { DISH_TYPES, optionsWith } from '../../../../libs/tickets/dishTypes.js';
import PreparationAlert, { missingForPreparation, isPreparationLate } from './PreparationAlert.jsx';
import ReportedFlag from './ReportedFlag.jsx';
import EarlyMarkFlag from './EarlyMarkFlag.jsx';
import { linkedNoveltiesOf, withNoveltyStatus, allApproved, PROCESS_FIELDS } from '../../../../libs/tickets/linkedNovelties.js';


/*  UNA LÍNEA DE PROCESO: un pedido de la rotación
 *
 *      # Ticket │ Tipo de plato │ Toma de orden │ Listo en tablet │ Duración │ Listo en cocina │ Entrega de plato │ Duración
 *
 *  El número, el tipo, la toma de orden y Listo en tablet los pone la IA; Listo en cocina y Entrega de
 *  plato se anotan a mano. Todo se puede corregir —el número escribiéndolo, el tipo en su select, las
 *  horas con doble clic—, y lo corregido a mano la IA ya no lo pisa.
 *
 *  Las dos DURACIONES no se guardan: se calculan aquí, con la misma cuenta que las de la rotación.
 *  La primera es lo que tardó en salir en la tablet (listo en tablet − toma de orden), y la segunda
 *  lo que tardó en llegar a la mesa una vez listo (entrega de plato − listo en cocina).
 *
 *  Los datos van en la tinta principal, como los de su rotación (pedido del usuario: en tinta secundaria,
 *  y más con la línea atenuada, no se leían). Solo lo vacío —una duración sin sus dos horas— va suave.
 *
 *  LO DE COLOR SALE DE LA LECTURA EN VIVO ('live': lo que dice ahora mismo el seguimiento de este
 *  pedido), no del registro: la raya de la izquierda es la alarma de tiempo (ver alarm.js), la línea
 *  se atenúa un poco cuando el pedido ya salió de la pantalla (al 75 %: al 60 % el texto quedaba
 *  ilegible), y la toma de orden va en ámbar cuando es una
 *  estimación. Un proceso anotado a mano, o uno de una sesión anterior, no tiene lectura en vivo y se
 *  pinta sin nada de eso.
 *
 *  LA DEMORA DE PREPARACIÓN (pedido del usuario), en la primera Duración: si el plato tiene tiempo en la carta del
 *  local para el turno de la rotación ('limit'), la duración se compara con él, como las de primera atención y
 *  limpieza: en tiempo va en verde; pasada —o pasado el tiempo sin estar listo en tablet todavía ('waitingTooLong',
 *  del bucle de la rotación)—, la celda va en rojo con el marco que late y el icono de cocina que titila
 *  (PreparationAlert); reportada ('preparationDelay'), en rojo claro con la bandera de «Reportada».
 *
 *  «MARCADA ANTES DE ESTAR LISTO» (pedido del usuario), también en la primera Duración: una vez reportada desde el menú
 *  contextual del proceso ('earlyMarkDelay'), la bandera pirata negra (EarlyMarkFlag), y la celda en blanco con el borde
 *  negro. La demora de preparación deja de pedirse: lo que dice la tablet no es el tiempo real. Si ya estaba reportada,
 *  su bandera se queda junto a la pirata.
 *
 *  EN QUÉ QUEDARON (pedido del usuario), con sus novedades enteras ('linked'): aprobadas todas las que enseña la celda,
 *  va en verde con el texto y las banderas en blanco (allApproved); una invalidada lleva, en lugar de su bandera, la X
 *  para enviar otra (la pone la bandera).
 */


// durationBetween = «el tiempo entre dos horas del proceso». null si falta alguna: no hay nada que calcular.
const durationBetween = (from, to) => (from && to ? getTimeReport(from, to).timeTotal : null);


/*  @param {object}   process  el proceso: { ticketNumber, dishType, orderTaking, markedReadyOnTablet, readyInTheKitchen, dishDelivery, edited… }
 *  @param {object}   live     lo que dice ahora mismo el seguimiento de ese pedido, o undefined
 *  @param {function} onWrite  anota (campo, valor). Sin él, la línea solo se mira (la rotación es de otro)
 *  @param {function} onDelete borra este proceso. Sin él, no sale la papelera
 *  @param {Array}    dishOptions     las opciones del tipo de plato: la carta del local o, sin ella, la lista de siempre (dishTypes.js)
 *  @param {string}   limit           lo que puede tardar su plato en cocina en el turno de la rotación, 'HH:MM:SS'; '' = sin tiempo
 *  @param {boolean}  waitingTooLong  sin listo en tablet todavía, y desde la toma de orden ya pasó 'limit' (useRotationLoop)
 *  @param {function} onReportPreparation  pedir el reporte de su demora de preparación
 *  @param {function} onReportEarlyMark    pedir el de «Marcada antes de estar listo»: la X de su bandera pirata
 *  @param {Map}      novelties       opcional. Las novedades enlazadas, enteras (useLinkedNovelties): ver 'linked'
 */
export default function RegisterProcessLine({ process, live, onWrite, onDelete, dishOptions = DISH_TYPES, limit = '', waitingTooLong = false, onReportPreparation, onReportEarlyMark, novelties }) {

    // write = «anotar un dato de esta línea», o nada si solo se mira (sin 'onWrite': las celdas no se editan)
    const write = (field) => (onWrite ? (value) => onWrite(field, value) : undefined);

    // stripe = «la raya de color de la izquierda»
    const stripe = ALARM_COLOR[live?.color];

    // estimated = «la toma de orden es una estimación»: el ticket se vio por primera vez ya despachado,
    // y su contador podía llevar un rato parado. Salvo que alguien la haya corregido a mano.
    const estimated = Boolean(live?.tomaOrdenAproximada) && !process.edited.includes('orderTaking');

    // tabletDuration / deliveryDuration = «las dos duraciones de la línea» (null = falta alguna de sus horas)
    const tabletDuration = durationBetween(process.orderTaking, process.markedReadyOnTablet);
    const deliveryDuration = durationBetween(process.readyInTheKitchen, process.dishDelivery);

    // preparationReported = «su demora de preparación ya se reportó» (la novedad, en 'preparationDelay')
    const preparationReported = Boolean(process.preparationDelay);

    // earlyMarkReported = «ya se reportó que se marcó en la tablet antes de estar listo» (la novedad, en 'earlyMarkDelay'):
    // la bandera pirata negra en esta misma Duración (pedido del usuario)
    const earlyMarkReported = Boolean(process.earlyMarkDelay);

    // linked = «las novedades de este proceso, enteras»: { preparationDelay, earlyMarkDelay }, cada una con su documento
    // y en qué quedó (linkedNoveltiesOf, en linkedNovelties.js), o null si no hay. Sus banderas lo enseñan.
    const linked = linkedNoveltiesOf(process, novelties, PROCESS_FIELDS);

    // approved = «la celda va en verde»: aprobadas todas las novedades que enseña (allApproved). Si solo se aprobó una
    // de las dos, la otra todavía tiene algo que decir, y la celda sigue como estaba.
    const approved = allApproved(linked.preparationDelay, linked.earlyMarkDelay);

    // preparationLate = «pasó de su tiempo de preparación»: con las dos horas, la duración; sin listo en tablet, el bucle.
    // Con «Marcada antes de estar listo» reportada, no (pedido del usuario): se sacó de la pantalla antes de tiempo, así
    // que lo que dice la tablet no es el tiempo real, y la demora de preparación ya no se pide: ni el icono de cocina, ni
    // el rojo, ni el marco que late
    const preparationLate = !earlyMarkReported && isPreparationLate(process, limit, waitingTooLong);

    // tabletLook / tabletText = «cómo va la primera Duración»: como las de la rotación (durationLook en RegisterRecordRow).
    // Con la bandera pirata, fondo blanco y borde negro (pedido del usuario; 'register-cell--early-mark', registers.css).
    // Aprobada, en verde con el texto en blanco ('register-cell--approved').
    const tabletLook = approved ? 'register-cell--approved'
        : earlyMarkReported ? 'register-cell--early-mark'
            : preparationReported ? 'register-cell--reported'
                : preparationLate ? 'register-cell--late register-cell--alert' : '';
    const tabletText = approved ? 'text-white font-bold'
        : !tabletDuration ? 'text-jx-tinta3'
            : earlyMarkReported || preparationReported ? 'text-jx-tinta font-bold'
                : preparationLate ? 'text-jx-critico-texto font-bold'
                    : limit ? 'text-jx-verde-texto' : 'text-jx-tinta';

    // tabletTitle = «lo que dice la primera Duración al pasar el ratón»
    const tabletTitle = earlyMarkReported ? withNoveltyStatus('«Marcada antes de estar listo» reportada: se sacó de la pantalla antes de tiempo, y esta duración no es la real', linked.earlyMarkDelay)
        : preparationReported ? withNoveltyStatus('Demora de preparación reportada', linked.preparationDelay)
            : limit ? `Tiempo de preparación de ${process.dishType}: ${limit}` : undefined;

    return (
        <div
            data-process-id={process.id}
            className={`register-process-line w-full ${live?.cerrado ? 'opacity-75' : ''}`}
            style={stripe ? { ...PROCESS_GRID, boxShadow: `inset 3px 0 0 ${stripe}` } : PROCESS_GRID}
        >
            {/*  El número de ticket: lo pone la IA, o se escribe en un proceso a mano  */}
            <WrapperCell classStyles='text-jx-tinta'>
                <input
                    className='w-full h-full text-center bg-transparent tabular-nums'
                    type='text'
                    data-grid-cell='true'
                    data-row={`p:${process.id}`}
                    data-col='ticketNumber'
                    value={process.ticketNumber}
                    readOnly={!onWrite}
                    onChange={event => write('ticketNumber')?.(event.target.value)}
                    placeholder='-'
                    aria-label='Número de ticket'
                />
            </WrapperCell>

            {/*  El tipo de plato: los platos de la carta del local o, si no tiene, los del formato del Excel (dishTypes.js).
                 Uno que ya no esté entre ellos se sigue viendo (optionsWith).  */}
            <WrapperCell classStyles='text-jx-tinta'>
                <select
                    className='w-full h-full text-center bg-transparent cursor-pointer'
                    data-grid-cell='true'
                    data-row={`p:${process.id}`}
                    data-col='dishType'
                    value={process.dishType}
                    disabled={!onWrite}
                    onChange={event => write('dishType')?.(event.target.value)}
                    title={process.dishType || undefined}
                    aria-label='Tipo de plato'
                >
                    <option value=''>-</option>
                    {optionsWith(dishOptions, process.dishType).map(type => <option key={type} value={type}>{type}</option>)}
                </select>
            </WrapperCell>

            <WrapperCell
                classStyles={estimated ? 'text-jx-ocre-texto italic' : 'text-jx-tinta'}
                titulo={estimated ? 'Hora estimada: el ticket ya estaba despachado cuando se le vio, y su contador podía estar parado' : undefined}
            >
                <WrapperText value={process.orderTaking} updateValue={write('orderTaking')} row={`p:${process.id}`} col='orderTaking' />
            </WrapperCell>

            <WrapperCell classStyles='text-jx-tinta'>
                <WrapperText value={process.markedReadyOnTablet} updateValue={write('markedReadyOnTablet')} row={`p:${process.id}`} col='markedReadyOnTablet' />
            </WrapperCell>

            {/*  DURACIÓN en la tablet: de la toma de orden a «listo en tablet». Calculada: sin 'updateValue'. Contra el
                 tiempo de su plato: el icono de cocina si se pasó, la bandera si ya se reportó. Con «Marcada antes de
                 estar listo» reportada, la bandera pirata, y ya sin el icono de cocina.  */}
            <WrapperCell classStyles={`gap-1.5 px-1 ${tabletLook}`} titulo={tabletTitle}>
                <WrapperText classStyles={tabletText} value={tabletDuration ?? '—'} row={`p:${process.id}`} col='tabletDuration' />
                {
                    preparationReported
                        ? <ReportedFlag kind='preparación' novelty={linked.preparationDelay} white={approved} onResend={onReportPreparation} />
                        : preparationLate && (
                            <PreparationAlert
                                dish={process.dishType}
                                limit={limit}
                                waiting={!tabletDuration}
                                missing={missingForPreparation(process)}
                                onReport={onReportPreparation}
                            />
                        )
                }
                {/*  «Marcada antes de estar listo» ya reportada: la bandera pirata negra (EarlyMarkFlag)  */}
                {earlyMarkReported && <EarlyMarkFlag novelty={linked.earlyMarkDelay} white={approved} onResend={onReportEarlyMark} />}
            </WrapperCell>

            <WrapperCell classStyles='text-jx-tinta'>
                <WrapperText value={process.readyInTheKitchen} updateValue={write('readyInTheKitchen')} row={`p:${process.id}`} col='readyInTheKitchen' />
            </WrapperCell>

            <WrapperCell classStyles='text-jx-tinta'>
                <WrapperText value={process.dishDelivery} updateValue={write('dishDelivery')} row={`p:${process.id}`} col='dishDelivery' />
            </WrapperCell>

            {/*  DURACIÓN de la entrega: de «listo en cocina» a la mesa. Calculada: sin 'updateValue'.  */}
            <WrapperCell>
                <WrapperText classStyles={deliveryDuration ? 'text-jx-tinta' : 'text-jx-tinta3'} value={deliveryDuration ?? '—'} row={`p:${process.id}`} col='deliveryDuration' />
            </WrapperCell>

            {/*  Borrar el proceso: la papelera, en rojo (pedido del usuario: la ✕ gris no se veía ni se entendía).
                El aspecto va en registers.css ('register-process-delete'): la regla global 'button {}' gana a Tailwind.  */}
            <WrapperCell>
                {onDelete && <button
                    type='button'
                    className='register-process-delete'
                    onClick={onDelete}
                    title='Borrar este proceso'
                    aria-label='Borrar este proceso'
                >
                    <svg width='14' height='14' viewBox='0 0 24 24' fill='none' stroke='currentColor' strokeWidth='2.2' strokeLinecap='round' strokeLinejoin='round' aria-hidden='true'>
                        <path d='M3 6h18' />
                        <path d='M8 6V4h8v2' />
                        <path d='M6 6l1 14h10l1-14' />
                        <path d='M10 11v5' />
                        <path d='M14 11v5' />
                    </svg>
                </button>}
            </WrapperCell>
        </div>
    );
}
