import { PROCESS_COLUMNS, PROCESS_GRID, PROCESS_STRIPES, ADD_WIDTH, SAVE_WIDTH, headerTint } from './columns.js';
import RegisterProcessLine from './RegisterProcessLine.jsx';


/*  LOS PROCESOS DE UNA ROTACIÓN, DESPLEGADOS DEBAJO DE SU FILA
 *
 *  Una tabla pequeña con su propia cabecera —número de ticket, tipo de plato, toma de orden, listo en
 *  tablet y su duración, listo en cocina, entrega del plato y su duración— y una línea por proceso,
 *  metida en una tarjeta clara dentro de la franja de su rotación (ver registers.css). Va debajo de las
 *  columnas de datos: deja libres la del «+», a la izquierda, y la de los gerentes, a la derecha.
 *
 *  La cabecera es pequeña, para que los procesos no pesen más que su rotación, pero va en la misma tinta
 *  que la cabecera de la tabla (pedido del usuario: apagada no se leía). Las columnas que rellena la IA
 *  llevan un punto verde.
 *
 *  Cada columna se reconoce por su color, como las de la rotación pero con una paleta propia
 *  (PROCESS_COLUMNS): su cabecera va teñida de él, y la tarjeta lleva debajo sus franjas (PROCESS_STRIPES).
 *
 *  La tarjeta CUELGA DE SU MESA (propuesta «A · Ordenada», elegida por el usuario): una línea en forma de
 *  rama baja desde la flecha de la mesa y entra en ella. Por eso la tarjeta empieza BRANCH_INDENT más a la
 *  derecha que la columna de la mesa.
 */


// BRANCH_INDENT = «cuánto se aparta la tarjeta de la columna de la mesa»: el sitio de la rama (registers.css,
// 'register-process-branch'), que baja justo por debajo de la flecha de la mesa (ProcessToggle)
const BRANCH_INDENT = 28;


/*  @param {object}   record        la rotación: { id, process… }
 *  @param {Map}      liveByKey     lo que dice ahora mismo el seguimiento de cada pedido, por su key
 *  @param {function} writeProcess  anota (id de la rotación, id del proceso, campo, valor)
 *  @param {function} deleteProcess borra un proceso (id de la rotación, id del proceso)
 *  @param {number}   widthOfManagers  lo que mide la columna de los gerentes (0 = no hay)
 *  @param {object}   dishTypes     el tipo de plato del local (createDishTypes, en dishTypes.js): sus opciones y el
 *                                  tiempo de preparación de cada plato
 *  @param {string}   shift         el turno con que se mide la preparación: 'day' o 'night'
 *  @param {object}   overdue       lo que dice el bucle de la rotación (useRotationLoop): 'prep:<id del proceso>' es
 *                                  true si ese pedido pasó de su tiempo sin estar listo en tablet
 *  @param {function} onReportPreparation  pedir el reporte de la demora de preparación de un proceso: (proceso)
 *  @param {function} onReportEarlyMark    pedir el de «Marcada antes de estar listo» de un proceso: (proceso). Lo usa la
 *                                  X de su bandera pirata si la invalidaron
 *  @param {Map}      novelties     opcional. Las novedades enlazadas, enteras (useLinkedNovelties): las de cada proceso
 *  @param {boolean}  readOnly      opcional. La rotación es de otro: sus procesos solo se miran (rotationLocks.js)
 */
export default function RegisterProcessList({ record, liveByKey, writeProcess, deleteProcess, widthOfManagers, dishTypes, shift, overdue, onReportPreparation, onReportEarlyMark, novelties, readOnly = false }) {
    return (
        <div
            className='register-rotation__processes'
            style={{
                paddingLeft: ADD_WIDTH + BRANCH_INDENT,
                paddingRight: widthOfManagers + SAVE_WIDTH,
                //  Los dos lados que siguen las columnas de la fila, con su tono y su raya (registers.css)
                '--gutter-left': `${ADD_WIDTH}px`,
                '--gutter-right': `${widthOfManagers + SAVE_WIDTH}px`,
            }}
        >

            {/*  La rama: de la flecha de la mesa a la tarjeta  */}
            <span className='register-process-branch' aria-hidden='true' style={{ left: ADD_WIDTH + 14, width: BRANCH_INDENT - 14 }} />

            <div className='register-process-card' style={PROCESS_STRIPES}>

                <div style={PROCESS_GRID}>
                    {
                        PROCESS_COLUMNS.map(column => (
                            <div
                                key={column.id}
                                className='min-h-[22px] min-w-0 py-[3px] flex items-center justify-center gap-[5px] text-center leading-[1.15] uppercase text-[10px] font-semibold tracking-[0.5px] text-jx-tinta border-b border-b-jx-regla'
                                style={column.color ? { background: headerTint(column) } : undefined}
                                title={column.fromTablet ? 'La rellena la lectura de la tablet' : column.computed ? 'Se calcula con las dos horas de su izquierda' : 'Se anota a mano'}
                            >
                                {column.fromTablet && <span className='size-1.5 shrink-0 rounded-full bg-jx-verde-barra' aria-hidden='true' />}
                                {/*  Si no cabe en un renglón pasa a dos, en vez de cortarse: la tabla puede ser estrecha  */}
                                <span className='min-w-0'>{column.title}</span>
                            </div>
                        ))
                    }
                </div>

                {
                    record.process.map(process => (
                        <RegisterProcessLine
                            key={process.id}
                            process={process}
                            live={process.key ? liveByKey.get(process.key) : undefined}
                            dishOptions={dishTypes?.options}
                            limit={dishTypes?.limitOf(process.dishType, shift) ?? ''}
                            waitingTooLong={overdue?.[`prep:${process.id}`] === true}
                            onReportPreparation={() => onReportPreparation?.(process)}
                            onReportEarlyMark={onReportEarlyMark ? () => onReportEarlyMark(process) : undefined}
                            novelties={novelties}
                            onWrite={readOnly ? undefined : (field, value) => writeProcess(record.id, process.id, field, value)}
                            onDelete={readOnly ? undefined : () => deleteProcess(record.id, process.id)}
                        />
                    ))
                }

            </div>

        </div>
    );
}
