import { useEffect, useState, useCallback, useMemo } from 'react';
import axiosInstance from '@/libs/fetch_data/instanceAxios';
import { isMobile, isTablet } from 'react-device-detect';
import { Main } from '../../component/Main/Main.jsx';
import Chat from '../../component/chat/Chat.jsx';
import { Await } from '../../component/Main/awaitComponent/AwaitComponent.jsx';
import { useDispatch, useSelector } from 'react-redux';
import { createIo, socketAppManager } from '../../store/slices/socketio.js';
import imgDefault from '../../../public/img/default.png';
import NavBar from '../../component/Navbar/NavBar.jsx';
import InboxImg from '../../component/inbox/images_inbox.jsx';
import { InboxProvider } from '../../component/inbox/inboxContext.jsx';
import AsideBar from '../../component/AsideBar/AsideBar.jsx';
import { setEstablishment } from '../../store/slices/establishment.js';
import { setLocals } from '../../store/slices/locals.js';
import { limpiarReporteDemora } from '../../store/slices/reporteDemora.js';
import { delayReportTitle } from '../../component/Main/Delay/reportDescription.js';
import { BoxModal } from '../../component/Main/boxModal/BoxModal.jsx';
import SentNovelty from '../../component/SentNovelty/sentNovelty.controller.jsx';
import Notifications from '../../component/notifications/notifications.jsx'
import { TabletProvider } from '../../component/tabletScreen/tablet.provider.jsx';

import URL from '../../libs/fetch_data/api_conexion.js';
import { getEstablishmentByIdFull } from '../../libs/fetch_data/establishmentFetching.js';
import { arrayBufferToBase64 } from '../../libs/script/toBase64.js';




export default function Home() {

    const selectEstablishment = useSelector(state => state.establishment);
    const userSelector = useSelector(state => state.user);
    const dispatch = useDispatch();
    const localSelector = useSelector(state => state.locals);

    let [listMenu, setListMenu] = useState([]);

    let [openAwaitWindow, setOpenAwait] = useState({ text: '', open: false });
    let [openModal, setOpenModal] = useState({ text: '', open: false });
    // sentNovelty = «la novedad recién enviada, para su aviso» (SentNovelty): { id, menu, table, at }, o null
    let [sentNovelty, setSentNovelty] = useState(null);
    let [render, setRender] = useState(JSON.parse(localStorage.getItem('local_appExpress')));
    let [renderValue, setRenderValue] = useState(String);
    let [openSideBar, setOpenSideBar] = useState(false);

    const reporteDemora = useSelector(state => state.reporteDemora);
    const [reporteAbierto, setReporteAbierto] = useState(null);

    console.log(selectEstablishment);

    useEffect(() => {
        let key = true;

        const resetSocket = (event) => {
            if (key) {
                if (event.client === 'express') window.location.reload();
                if (event.client === 'all') window.location.reload();
            }
        };
        socketAppManager.on('reset_client', resetSocket);

        return () => {
            key = false;
            socketAppManager.off('reset_clien', resetSocket);
        }
    }, []);



    const emitUserData = () => {
        const dataUser = {
            sessionId: `${userSelector._id}`,
            user: {
                username: `${userSelector.name} ${userSelector.surName}`,
                userId: userSelector._id,
                userImg: userSelector?.img ? userSelector?.img : null
            },
            localInfo: {
                localname: selectEstablishment.name,
                localId: selectEstablishment._id
            }
        };

        socketAppManager.emit('user-data', dataUser);
    };



    useEffect(() => {
        if (userSelector && selectEstablishment) emitUserData();
    }, [userSelector, selectEstablishment]);



    const resetLocal = () => {
        setRender(render = false);
        localStorage.removeItem('local_appExpress');
    };


    const enter = () => {
        if (!JSON.parse(localStorage.getItem('local_appExpress'))) return null;
        if (window.location.host !== 'localhost') {
            dispatch(createIo());
        }
        setRender(render = true);
    };


    const selectNovelty = (value) => {
        if ((typeof value) !== 'string') throw 'Type err, param not string';
        setRenderValue(renderValue = value);
        //  Elegir algo cierra la barra de la izquierda si se había dejado abierta con su pestaña.
        setOpenSideBar(openSideBar = false);

    };


    //  Cerrar el panel de la derecha y volver a la bienvenida. No pasa por 'selectNovelty' porque
    //  en el teléfono esa además abre o cierra el menú de la izquierda.
    const closeNovelty = () => {
        setRenderValue(renderValue = '');
    };


    const configAwait = {
        open: (text) => {
            setOpenAwait(openAwaitWindow = { text: text, open: true });
        },
        close: () => {
            setOpenAwait(openAwaitWindow = { text: '', open: false });
        }
    };


    const configBoxModal = {
        open: (text) => {

            setOpenModal(openModal = { text: { title: text.title, description: text.description }, open: true });
        },
        close: () => {
            setOpenModal(openModal = { text: { title: '', description: '' }, open: false });
        },
        // sent = «se envió una novedad»: abre el aviso de «Entregada con éxito» (SentNovelty), que reacciona según la
        // alerta, en vez del «Novedad enviada» de siempre. Recibe la alerta (Menu) y la mesa.
        sent: ({ menu, table = '' }) => {
            setSentNovelty(sentNovelty = { id: Date.now(), menu, table, at: new Date() });
        }
    };


    const closeOpenAsideBar = () => {
        setOpenSideBar(!openSideBar);
    };


    useEffect(() => {
        axiosInstance.get(`${URL}/localLigth`)
            .then(response => {
                console.log(response)
                dispatch(setLocals(response.data));
                if (localStorage.getItem('local_appExpress')) {
                    dispatch(setEstablishment(JSON.parse(localStorage.getItem('local_appExpress'))[0]));
                }
            })
            .catch(err => {
                console.log(err);
            });


        axiosInstance.get(`${URL}/menu?alertLive=true`)
            .then(response => {
                setListMenu(response.data);
            })
            .catch(err => {
                console.log(err);
            });

        if (isMobile && !isTablet) setRender(render = true);
    }, []);






    useEffect(() => {
        const isEstablishmen = JSON.parse(localStorage.getItem('local_appExpress'));

        if (localSelector.length > 0 && isEstablishmen && isEstablishmen.length > 0) {
            getEstablishmentByIdFull(isEstablishmen[0]._id)
                .then(response => {
                    console.log(response);
                    dispatch(setEstablishment(response.data));

                })
                .catch(error => {
                    console.log(error);
                })
        }
    }, [localSelector]);



    const handdlerClickSeleted = useCallback((event) => {
        const localSelect = localSelector.filter(local => local._id === event.target.value);
        if (localSelect.length === 0) {
            dispatch(setEstablishment(null));
            return;
        }
        getEstablishmentByIdFull(localSelect[0]._id)
            .then(response => {
                localStorage.setItem('local_appExpress', JSON.stringify(localSelect));
                dispatch(setEstablishment(response.data));

            })
            .catch(error => {
                console.log(error);
            })
    }, [localSelector, dispatch]);



    const orderEstablishment = useMemo(() => {
        return [...localSelector].sort((a, b) => a.name.localeCompare(b.name))
    }, [localSelector]);

  


    const puedeAbrirReporte = renderValue === '';


    const OpenSidebarNovelty = useCallback(() => {
        if (!reporteDemora) return;

        setReporteAbierto(reporteDemora);
        selectNovelty('imagen-3');
        dispatch(limpiarReporteDemora());
    }, [reporteDemora, dispatch]);


    useEffect(() => {
        if (reporteDemora && puedeAbrirReporte) OpenSidebarNovelty();
    }, [reporteDemora, puedeAbrirReporte, OpenSidebarNovelty]);


   
    useEffect(() => {
        if (renderValue !== 'imagen-3') setReporteAbierto(null);
    }, [renderValue]);


    

    return (
        <>
            {
                render && listMenu.length > 0 ?
                    (
                        <div className="homeComponent">
                            {/*  La bandeja de imágenes: su botón va en la barra (NavBar) y su panel abajo
                                 (InboxImg). Comparten si está abierta y cuántas hay (inboxContext.jsx).  */}
                            <InboxProvider>
                            <NavBar clearLocal={resetLocal} boxModal={configBoxModal} />

                            {/*  LA TABLET: el espejo va en la barra de la izquierda y los registers en
                                 el centro, y los dos son la misma sesión. La monta este proveedor, que
                                 por eso envuelve a los dos (component/tabletScreen/tablet.provider.jsx).  */}
                            <TabletProvider>
                                <AsideBar clearLocal={resetLocal}  selectNovelty={selectNovelty} openBoleanSidebar={openSideBar} onToggleSidebar={closeOpenAsideBar} />
                                <Main value={renderValue} selectNovelty={selectNovelty} closeNovelty={closeNovelty} awaitWindow={configAwait} boxModal={configBoxModal} menu={listMenu} reporteDemora={reporteAbierto} onReporteCerrado={() => setReporteAbierto(null)} />
                            </TabletProvider>


                            {/*  AVISO DE REPORTE EN ESPERA
                                 Solo aparece cuando llega un reporte de la tablet y el
                                 operador está en mitad de otro formulario. No se le
                                 cambia la pantalla por su cuenta: se le ofrece.

                                 ESTA PÍLDORA VIAJA CON EL BOTÓN DE LA BARRA DE ARRIBA.
                                 Su pareja es '.nav-bar__action-btn--tablet-open' en App.css:
                                 los dos avisan de lo mismo y tienen que ir a juego. Si se
                                 recolorea uno y el otro no, se descoordinan y nadie se entera
                                 hasta verlo — que es justo lo que pasó al cambiar el tema.

                                 Va en rojo SÓLIDO con letra blanca (4,80 : 1) y no en el rojo
                                 suave: esto flota sobre la página para que alguien lo pulse,
                                 así que tiene que destacar, no acompañar.

                                 El punto ya no late: se quitaron las animaciones que no paran
                                 nunca. El punto sigue ahí, quieto.  */}
                            {
                                reporteDemora && !puedeAbrirReporte && (
                                    <button
                                        className='fixed left-1/2 -translate-x-1/2 bottom-6 z-[1000] flex items-center gap-2 pl-3 pr-4 py-2 rounded-full border border-jx-critico bg-jx-critico text-white text-[12px] font-semibold shadow-lg hover:bg-jx-critico-texto transition-colors'
                                        onClick={OpenSidebarNovelty}
                                    >
                                        <span className='relative inline-flex h-2 w-2 shrink-0 rounded-full bg-white' />
                                        {/*  Lo mismo que dirá la cabecera de Demoras al abrirlo (delayReportTitle)  */}
                                        {delayReportTitle(reporteDemora)} — abrir reporte
                                    </button>
                                )
                            }
                            <InboxImg />
                            </InboxProvider>
                            <Chat key='chats' />
                            <Notifications />
                            <Await config={openAwaitWindow} close={configAwait.close} />
                            <BoxModal config={openModal} close={configBoxModal.close} />
                            <SentNovelty sent={sentNovelty} onClose={() => setSentNovelty(sentNovelty = null)} />
                        </div>
                    )
                    :
                    (
                        localSelector.length > 0 && listMenu.length > 0 ?
                            (
                                <div className='local-selectComponent'>
                                    <div className='local-selectContain'>
                                        <h1 className='local-title'>Seleciones el local a monitorear</h1>
                                        <select className='local-input-select' onChange={handdlerClickSeleted}
                                        >
                                            <option className='local-option' value="">- Selecciones un local -</option>
                                            {
                                                orderEstablishment.sort((a, b) => a.name - b.name).map(local => (
                                                    <option className='local-option' key={local._id} value={local._id}>{local.name}</option>
                                                ))
                                            }
                                        </select>

                                        <img
                                            className='local-img '
                                            src={
                                                selectEstablishment?.image
                                                || (selectEstablishment?.img?.data?.data ? arrayBufferToBase64(selectEstablishment.img.data.data, 'image/png') : imgDefault)
                                            }
                                            alt={selectEstablishment?.name || ''}
                                            onError={(event) => {
                                                if (event.currentTarget.src !== imgDefault) event.currentTarget.src = imgDefault;
                                            }}
                                        />

                                        <button className='local-btn-closeWindow' disabled={selectEstablishment ? false : true} onClick={enter} >Next</button>
                                    </div>
                                </div>
                            )
                            :
                            (
                                <div className='local-selectComponent'>
                                    <div className='spinner'>

                                    </div>
                                </div>
                            )
                    )
            }

        </>
    );
}