import { useCallback, useEffect, useMemo, useState } from 'react';
import { managerButtons } from './managers.js';
import RegisterBar from './RegisterBar.jsx';
import RegisterViewTabs from './RegisterViewTabs.jsx';
import ShiftToggle from './ShiftToggle.jsx';
import ClearButton from './ClearButton.jsx';
import RegisterTotals from './RegisterTotals.jsx';
import SyncStatus from './SyncStatus.jsx';
import RegisterEstablishment from './RegisterEstablishment.jsx';
import RegisterTable from './RegisterTable.jsx';
import RegisterSaved from './RegisterSaved.jsx';
import RegisterFloorPlan from './RegisterFloorPlan.jsx';
import RegisterTabPanel from './RegisterTabPanel.jsx';
import RegisterToolbar from './RegisterToolbar.jsx';
import RegisterViewSummary from './RegisterViewSummary.jsx';
import useOperationalDay from '../../hook/useOperationalDay.jsx';
import { localOperationalDay } from '../../../../libs/date_time/operationalDay.js';
import useStaleRotations from '../../hook/useStaleRotations.jsx';
import useTableView from '../../hook/useTableView.jsx';


/*  EL REGISTRO, CON SU BARRA
 *
 *  Arriba la barra —las pestañas, el turno, los totales del día y limpiar— y debajo el register: una sola
 *  tabla con las rotaciones de las mesas y, desplegados dentro de cada una, sus procesos.
 *
 *  Es la MISMA pieza en los dos sitios donde se ve el registro: abajo en la ventana flotante
 *  (register.controller.jsx) y en el centro de Home (component/RegisterBoard). Por eso se escribe una
 *  sola vez, y lo de alrededor lo pone cada uno.
 *
 *  Recibe la sesión entera en vez de quince props sueltas: todo lo de aquí sale de ella. Como las
 *  demás piezas de assets/, solo pinta y avisa; quien borra, guarda o reporta es la sesión.
 *
 *  LAS DOS PESTAÑAS ESTÁN SIEMPRE MONTADAS: Mesas (RegisterTable) y Registros (RegisterSaved). Cambiar
 *  de pestaña solo enseña una y oculta la otra (RegisterTabPanel), así que la oculta conserva lo suyo
 *  (pedido del usuario): en Mesas, los procesos y toques desplegados, el aviso de una fila y un guardado
 *  que la API aún no contestó; en Registros, la lista desplegada de una fila (RegisterSavedRow no la
 *  cierra al cambiar de pestaña); en las dos, hasta dónde se había bajado. La tercera, Croquis
 *  (RegisterFloorPlan), es el plano del local solo para mirarlo: pide el croquis la primera vez que se abre.
 *  Los datos viven en la sesión: las mesas en session.store y las rotaciones guardadas en
 *  session.savedRotations. Ahí vive también la pregunta por los tickets que la IA lee otra vez después de
 *  guardarlos (useSavedRotations), que por eso sigue funcionando aunque este componente no esté en pantalla.
 *
 *  Va dentro de una columna flexible (flex-col): la tabla se queda con el alto que sobra.
 */


/*  @param {object} session        la sesión de la tablet: lo que devuelve hook/useTabletSession.jsx
 *  @param {object} establishment  opcional. El local con sus gerentes: en Home, el de Redux
 *                                 (state.establishment). La flotante no monta Redux y usa el de la sesión.
 */
export default function Registers({ session, establishment = session.establishment }) {

    const { reading, tracking, store, savedRotations, linkedNovelties, verificationMarks, justVerified, userId, attention, cleaning, attentionOrigin, cleaningOrigin, clearRegister, reportDelay, shift, shiftLocked, toggleShift, dishTypes } = session;
    const { saved, loadSaved, editNotice, editSaved, addSavedTouch, deleteSavedTouch, deleteSaved, addSavedProcess, isOwnSaved, canEditSaved, addRecovered } = savedRotations;

    // managers = «los botones de los gerentes del local» (managers.js). Se arman una vez por local: un
    // array nuevo en cada pintado repintaría la tabla entera.
    const managers = useMemo(() => managerButtons(establishment), [establishment]);

    // view = «qué enseña el register»: 'mesas' (la tabla) o 'registros' (las rotaciones guardadas)
    const [view, setView] = useState('mesas');

    //  Al abrir «Registros» se vuelven a pedir las guardadas: así salen también las que otro equipo
    //  guardó mientras se miraba Mesas, aunque su aviso por el socket no haya llegado.
    useEffect(() => {
        if (view === 'registros') loadSaved();
    }, [view, loadSaved]);

    // rowsInUse = «las filas de Mesas en uso»: lo que se perdería al limpiar (ClearButton). Las libres no cuentan.
    const rowsInUse = useMemo(() => store.records.filter(record => record.date).length, [store.records]);

    // addRecoveredHere = «guardar una rotación anotada a mano en Registros», en este local (su _id, como el disquete de Mesas)
    const establishmentId = establishment?._id;

    // stale = «las rotaciones de Mesas de días operativos anteriores»: bloqueadas, arriba y aparte, solo para guardarlas
    // o eliminarlas (useStaleRotations; la tabla las pinta en RegisterStaleBlock). 'today' cambia solo a las 08:00.
    const today = useOperationalDay(localOperationalDay);
    const stale = useStaleRotations({ records: store.records, today, establishmentId, closeRecord: store.closeRecord, clearRecord: store.clearRecord, bringToToday: store.bringToToday });
    const addRecoveredHere = useCallback((fields) => addRecovered(fields, establishmentId), [addRecovered, establishmentId]);

    // tableView = «qué filas de Mesas se ven y en qué orden»: lo buscado, lo que se muestra y el orden de la barra de
    // herramientas (useTableView; pedido del usuario, propuesta «A · Barra de herramientas»). Las de días anteriores
    // no entran: van aparte, arriba.
    const tableView = useTableView({ records: store.records, staleIds: stale?.ids, attentionLimit: attention, cleaningLimit: cleaning, dishTypes });

    return (
        <>
            {/*  Las pestañas a la izquierda; a la derecha los totales del día ('ml-auto' los empuja) y, tras
                 una raya, el botón de limpiar.  */}
            <RegisterBar>
                <RegisterViewTabs view={view} onChange={setView} />

                {/*  El turno con que nacen las rotaciones: de día o de noche (toggleShift, de la sesión)  */}
                <ShiftToggle shift={shift} locked={shiftLocked} onToggle={toggleShift} />

                {/*  El nombre del local, centrado en el hueco que queda (pedido del usuario)  */}
                <RegisterEstablishment name={establishment?.name} />

                {/*  Rotaciones y toques de gerente del día, sumando Registros y Mesas (pedido del usuario: en el
                     sitio de cómo iba la lectura de la IA, que ya se ve en el «Registro de la inferencia»)  */}
                <RegisterTotals records={store.records} saved={saved} managers={managers} />

                {/*  Cómo va la subida en vivo de Mesas: en vivo, subiendo, o sin conexión con cuántas sin subir  */}
                <SyncStatus status={store.sync.status} />

                <span aria-hidden='true' className='shrink-0 w-px h-5 mx-1 bg-jx-regla2' />

                <ClearButton onClear={clearRegister} pending={rowsInUse} />
            </RegisterBar>

            {/*  «Registros»: las rotaciones guardadas de hoy, que aquí se pueden corregir  */}
            <RegisterTabPanel visible={view === 'registros'}>
                <RegisterSaved
                    saved={saved}
                    establishmentName={establishment?.name}
                    attentionLimit={attention}
                    cleaningLimit={cleaning}
                    onRetry={loadSaved}
                    onEdit={editSaved}
                    onAddTouch={addSavedTouch}
                    onDeleteTouch={deleteSavedTouch}
                    onDelete={deleteSaved}
                    onAddProcess={addSavedProcess}
                    isOwn={isOwnSaved}
                    canEdit={canEditSaved}
                    verifications={verificationMarks?.byId}
                    editNotice={editNotice}
                    managers={managers}
                    onAddRotation={addRecoveredHere}
                    defaultShift={shift}
                    dishOptions={dishTypes.options}
                />
            </RegisterTabPanel>

            {/*  LA TABLA SOLO SE REPINTA CUANDO CAMBIA ALGUNA DE SUS PROPS ('memo'). Por eso aquí no se
                 le pasa ninguna función escrita en línea ni ningún objeto armado en el sitio: serían
                 nuevos en cada pintado y la repintarían siempre.

                 Los seis últimos datos son para cuando está VACÍA: con ellos dice por qué, en vez de
                 enseñar filas en blanco que lo mismo son «todo bien» que «no leo».  */}
            <RegisterTabPanel visible={view === 'mesas'}>
                {/*  Buscar una mesa, qué mostrar y cómo ordenar (RegisterToolbar)  */}
                <RegisterToolbar
                    view={tableView.view}
                    counts={tableView.counts}
                    onQuery={tableView.setQuery}
                    onClearQuery={tableView.clearQuery}
                    onShow={tableView.setShow}
                    onSort={tableView.setSort}
                />

                <RegisterTable
                    records={store.records}
                    rows={tableView.rows}
                    query={tableView.view.query}
                    sort={tableView.view.sort}
                    filtering={tableView.filtering}
                    emptyText={tableView.emptyText}
                    onResetFilters={tableView.resetFilters}
                    liveOrders={tracking.orders}
                    attentionLimit={attention}
                    cleaningLimit={cleaning}
                    attentionOrigin={attentionOrigin}
                    cleaningOrigin={cleaningOrigin}
                    writeRecord={store.writeRecord}
                    writeProcess={store.writeProcess}
                    writeListOpen={store.writeListOpen}
                    addProcess={store.addProcess}
                    deleteProcess={store.deleteProcess}
                    clearRecord={store.clearRecord}
                    closeRecord={store.closeRecord}
                    addTouch={store.addTouch}
                    writeTouch={store.writeTouch}
                    deleteTouch={store.deleteTouch}
                    onReportDelay={reportDelay}
                    hasReading={Boolean(reading.diagnosis)}
                    readingError={reading.diagnosis?.error || ''}
                    censusing={tracking.censusing}
                    censusReadings={tracking.censusReadings}
                    censusLength={tracking.censusLength}
                    alreadyThere={tracking.alreadyThere.size}
                    managers={managers}
                    establishmentId={establishment?._id}
                    people={store.sync.people}
                    pendingIds={store.sync.pendingIds}
                    stale={stale}
                    dishTypes={dishTypes}
                    novelties={linkedNovelties}
                    verifications={verificationMarks?.byClient}
                    userId={userId}
                    justVerified={justVerified}
                />

                {/*  Lo que se está viendo: cuántas filas y en qué orden  */}
                <RegisterViewSummary view={tableView.view} shown={tableView.shown} inUse={tableView.inUse} filtering={tableView.filtering} />
            </RegisterTabPanel>

            {/*  «Croquis»: el plano del local, solo para mirar y memorizar las mesas (nada en vivo)  */}
            <RegisterTabPanel visible={view === 'croquis'}>
                <RegisterFloorPlan establishment={establishment} active={view === 'croquis'} />
            </RegisterTabPanel>
        </>
    );
}
