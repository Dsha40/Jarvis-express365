import { aSegundosDeCronometro, aTexto, bandaPorEspera } from '../tickets/cronometro.js';
import { cursoDeTarjeta, esMesaDeVerdad } from '../tickets/claveDeTicket.js';
import { isTimerCoherent } from './readingGuard.js';


// DE DÓNDE SALE CADA HORA DE LA PARRILLA DE PROCESOS
//   Toma de orden    = reloj de la tablet − cronómetro de la tarjeta. Se vota (ver voteOrderTime).
//                      Un curso que estuvo EN PAUSA (HOLD) no tiene fila mientras dure la pausa, y su toma de
//                      orden es cuando se disparó (ver followPause).
//   Listo en tablet  = lo PRIMERO que ocurra: se le ve ponerse verde (stampReadyIfChanged)
//                      o desaparece de la pantalla (countAbsence).
//   Cada lectura mira la pantalla ENTERA: lo que no sale en una lectura no está en pantalla, o el modelo no lo vio.
//   Listo en cocina y Entrega de plato = A MANO: la tablet no da ninguna señal de ellas.
//   El color (amarillo / rojo) es la alarma de edad de Toast: solo pinta la fila, NO sella ninguna hora.
//   Todas las horas de una fila son del reloj de la TABLET: mezclar el del equipo metía dos husos en la misma fila.



// REOPEN_READINGS = «lecturas de reapertura»
// Cuánto puede faltar un ticket y seguir siendo el MISMO pedido. Por debajo, una lectura se lo saltó y se
// reabre con su historia. Por encima, el pedido terminó y lo que vuelva con esa clave es OTRO pedido.
// Va en lecturas —cada una mira la pantalla entera— y no en minutos, para no depender de lo que tarde el
// modelo. Es generoso a propósito: esperar de más solo retrasa un cierre; esperar de menos inventa una fila duplicada.
const REOPEN_READINGS = 12;

// ORDER_TIME_TOLERANCE_S = «los segundos de diferencia que se perdonan al reconocer una tarjeta»
// Dos lecturas de LA MISMA tarjeta dan casi la misma toma de orden. Medido en pantalla: 0 y 1
// segundos. Se dejan unos pocos más por el rato que pasa entre la foto y la respuesta del modelo.
const ORDER_TIME_TOLERANCE_S = 6;

// SIGHTINGS_TO_CONFIRM = «cuántas veces hay que ver una tarjeta antes de creérsela»
// Una lectura suelta no basta: puede ser un número mal leído que no casó con ninguna fila.
// Con una entraban fantasmas como el «#205» que se vio en pantalla; con tres, un pedido de
// verdad tardaba demasiado en aparecer. Dos es lo que cuesta poco más de un recorrido.
const SIGHTINGS_TO_CONFIRM = 2;

// WEAK_SIGHTINGS_TO_CONFIRM = «cuántas veces hay que ver una tarjeta SIN mesa NI rótulo» (pedido del usuario)
// Antes no entraban nunca (isStrongReading), y se perdían pedidos de verdad: en la tablet real, los de
// mostrador ya pagados llegan solo con '#93 · PAID', sin mesa, nombre ni «Take Out» (#91 se leyó 200 veces y
// no salió en Mesas). Ahora entran, pero hay que verlos más veces que a uno con mesa: un número mal leído
// (el fantasma «#205») sale una o dos lecturas, y uno de verdad sigue ahí con el cronómetro corriendo.
const WEAK_SIGHTINGS_TO_CONFIRM = 5;


// ABSENCES_TO_CLOSE = «ausencias para dar por cerrado»
// Dos y no una: el modelo se deja tickets a menudo, y con una sola 'Listo en tablet' se llenaba de horas falsas.
const ABSENCES_TO_CLOSE = 2;

// CENSUS_READINGS = «lo que dura el censo», en lecturas
// UNA: la primera ya mira la pantalla entera. Ni una más, porque en las de sobra lo único que se apartaría
// son pedidos recién llegados, y esos son justo los que hay que seguir.
const CENSUS_READINGS = 1;

// MAX_ORDER_TIME_VOTES = «máximo de votos de la toma de orden»
const MAX_ORDER_TIME_VOTES = 5;

// FIRE_READINGS_TO_CONFIRM = «cuántas lecturas seguidas SIN pausa hacen falta para creerse que lo dispararon»
// Una sola puede ser el modelo que no vio el HOLD esa vez. Con dos, vale la hora de la primera: no se pierde nada.
const FIRE_READINGS_TO_CONFIRM = 2;

// PAUSE_MEMORY_READINGS = «cuántas lecturas se recuerda una tarjeta en pausa que ya no sale en pantalla»
// Unos 4 minutos. Más, y un número que vuelva otro día (otro pedido) se tomaría por el que estaba en pausa.
const PAUSE_MEMORY_READINGS = 300;

// SECONDS_PER_DAY = «segundos de un día»
const SECONDS_PER_DAY = 86400;



// createEmptyRow = «crear una fila vacía»
// Una fila de la parrilla de procesos, sin datos. Estos son TODOS los campos de una fila.
// Es una función y no un objeto suelto para que cada fila estrene su propio array de votos.
// Recibe: clave (la identidad del pedido).
function createEmptyRow(clave) {
    return {
        clave: clave,
        mesa: '',
        ticket: '',
        plato: '',
        tipo: '',
        color: '',
        tomaOrden: '',
        tiempoDeVida: '',
        listoTablet: '',
        listoCocina: '',
        entregaPlato: '',
        cerrado: false,

        // en qué número de lectura se cerró (en lecturas, no en horas: ver REOPEN_ROUNDS)
        cerradoEn: 0,

        // De aquí para abajo no se pinta nada: son los apuntes del seguimiento.
        // el cronómetro en crudo
        segundosDeVida: 0,

        // los votos de la toma de orden (ver voteOrderTime)
        candidatosTomaOrden: [],

        // cuántas lecturas la han visto
        vecesVista: 0,

        // true = se la ha visto lo suficiente como para pintarla. Hasta entonces la fila EXISTE
        // pero no sale en la parrilla: es una pista en prueba.
        confirmada: false,

        // true = la fundó una lectura sin mesa ni rótulo: pide WEAK_SIGHTINGS_TO_CONFIRM para pintarse
        fundadaFloja: false,

        // cómo estaba 'listo' la última vez que se le LEYÓ (null = todavía nunca)
        vistoAlgunaVez: false,
        ultimoListo: null,

        // la toma de orden en segundos CON SIGNO (negativo = de ayer): por aquí se ordena la parrilla.
        // Infinity y no 0: una fila sin hora se va al final, en vez de colarse como la más antigua.
        tomaOrdenSegundos: Infinity,

        // true = la toma de orden es una estimación: se le vio por primera vez ya listo
        tomaOrdenAproximada: false,

        // cuántas lecturas seguidas lo han echado en falta, y la hora de la primera
        ausenciasSeguidas: 0,
        faltaDesde: '',

        // true = 'Listo en tablet' se selló por desaparecer. Si reaparece, esa hora se retira.
        listoPorAusencia: false,

        // el canal del pedido (Online Ordering…): no se pinta, ayuda a resolver el tipo
        canal: '',

        // los platos que se le han leído, en el orden en que aparecieron: [{ clave, nombre, veces }]
        // (ver countDishes). 'platos' son los ya confirmados: de ellos sale la categoría (catalogoDePlatos.js).
        platosVistos: [],
        platos: [],

        // el reloj de la tablet, en segundos, cuando se disparó tras una pausa (null = nunca estuvo en pausa).
        // Con él, cada lectura se mide desde que se disparó y no desde la toma de orden (ver timedFromFire).
        disparadaEn: null,

        // último reloj de la tablet (en segundos) que registró un cronómetro válido, para validar coherencia
        ultimoRelojSegundos: null,

        // enlace opcional con la tarjeta física seguida por píxeles (cardTracker.js / cardReconcile.js)
        pixelCardId: null,
        pixelAppearedAt: '',
        listoPorPixeles: false,
    };
}



// DISH_SIGHTINGS_TO_CONFIRM = «cuántas lecturas tienen que traer un plato para creérselo»
// Una sola lectura rara del OCR no sube el pedido a una categoría que no le toca.
const DISH_SIGHTINGS_TO_CONFIRM = 2;



// countDishes = «apuntar los platos de esta lectura»
// LOS PLATOS SE ACUMULAN: que una lectura no traiga uno (tapado, cortado) no lo borra, y uno agregado tarde al
// pedido se suma. Como solo se suman, la categoría que sale de ellos solo puede subir, nunca bajar.
// Se CONGELAN al quedar listo: lo que se lea después ya no cambia con qué tiempo se midió.
// Recibe: row y dishes (los nombres de esta lectura, de parseModelResponse).
function countDishes(row, dishes) {

    if (row.listoTablet || !Array.isArray(dishes) || dishes.length === 0) return row;

    // seen = «los platos vistos, en copia»
    const seen = (row.platosVistos ?? []).map(dish => ({ ...dish }));

    for (const name of dishes) {
        const clave = String(name).trim().toLowerCase();
        if (!clave) continue;

        const known = seen.find(dish => dish.clave === clave);
        if (known) known.veces++;
        else seen.push({ clave, nombre: String(name).trim(), veces: 1 });
    }

    return {
        ...row,
        platosVistos: seen,
        platos: seen.filter(dish => dish.veces >= DISH_SIGHTINGS_TO_CONFIRM).map(dish => dish.nombre),
    };
}



// createEmptyGrid = «crear la parrilla vacía»
// La parrilla antes de la primera lectura.
// Devuelve: { rows, alreadyThere, enPausa, readingsCount, census, connectionSeconds, lastTickets }
function createEmptyGrid() {
    return {
        // rows = «las filas»: Map clave → fila. Un pedido que termina NO se borra: se marca cerrado.
        rows: new Map(),

        // alreadyThere = «los que ya estaban»: las claves que el censo apartó al conectar
        alreadyThere: new Set(),

        // enPausa = «las tarjetas en pausa (HOLD)»: Map clave → { vistaEn, salida, lecturasSinPausa }.
        // No tienen fila todavía: esperan a que las disparen (ver followPause).
        enPausa: new Map(),

        // readingsCount = «cuántas lecturas buenas van». Fecha los cierres ('cerradoEn').
        readingsCount: 0,

        // census = «el censo»: si ya terminó y cuántas lecturas se gastaron en él
        census: { done: false, readings: 0 },

        // connectionSeconds = «la hora de la tablet en la primera lectura, en segundos» (null = aún no se sabe)
        connectionSeconds: null,

        // lastTickets = «la última lista procesada»
        lastTickets: null,
    };
}



// copyGrid = «copiar la parrilla»
// La copia sobre la que trabaja updateProcessGrid, para no tocar la parrilla que recibe.
// Las filas de dentro NO se copian aquí: cada regla copia la fila que cambia ({ ...row }).
function copyGrid(grid) {
    return {
        rows: new Map(grid.rows),
        alreadyThere: new Set(grid.alreadyThere),
        // '?? []': una parrilla de antes de este campo (recarga en caliente) no lo trae
        enPausa: new Map(grid.enPausa ?? []),
        readingsCount: grid.readingsCount,
        census: { ...grid.census },
        connectionSeconds: grid.connectionSeconds,
        lastTickets: grid.lastTickets,
    };
}



// clearGrid = «vaciar la parrilla»
// Para el cambio de local: se tiran las filas, el censo y los que ya estaban.
// Recibe: grid (la parrilla de hasta ahora).
// Devuelve: una parrilla vacía que conserva lo que es de la TABLET y no del local.
function clearGrid(grid) {

    // newGrid = «la parrilla nueva»
    const newGrid = createEmptyGrid();

    // Si vuelve a llegar la MISMA lista de antes, no es una lectura nueva.
    newGrid.lastTickets = grid.lastTickets;

    return newGrid;
}



// getClockSeconds = «pasar la hora del reloj a segundos»
// Solo para el RELOJ de la tablet ('HH:MM:SS' o 'HH:MM'). Los cronómetros de las tarjetas van por aSegundosDeCronometro.
// Devuelve: los segundos, o 0 si la hora no se entiende.
function getClockSeconds(time) {

    // text = «el texto de la hora»
    const text = String(time ?? '').trim();
    if (!text) return 0;

    // parts = «las partes de la hora»
    const parts = text.split(':');
    if (parts.length < 2 || parts.length > 3) return 0;

    for (const part of parts) {
        if (!/^\d{1,2}$/.test(part.trim())) return 0;
    }

    // hours, minutes, seconds = «horas, minutos y segundos»
    const hours = Number(parts[0]);
    const minutes = Number(parts[1]);

    let seconds = 0;
    if (parts.length === 3) seconds = Number(parts[2]);

    return hours * 3600 + minutes * 60 + seconds;
}



// getOrderTimeText = «el texto de la toma de orden»
// Recibe: orderSeconds (la toma de orden en segundos con signo; negativo = el pedido es de ayer).
// Devuelve: 'HH:MM:SS'. El ajuste de la medianoche se hace solo aquí, al final: hacerlo antes de votar
// mezclaría un 23:5x con un 00:0x y la mediana saldría por el otro extremo del reloj.
function getOrderTimeText(orderSeconds) {

    if (orderSeconds >= 0) return aTexto(orderSeconds);

    return aTexto(orderSeconds + SECONDS_PER_DAY);
}



// getMedian = «sacar la mediana»
// La del medio, una vez ordenados. Con tres o más, un valor disparatado deja de contar.
function getMedian(numbers) {

    // sorted = «ordenados»
    const sorted = [...numbers].sort((uno, otro) => uno - otro);

    return sorted[Math.floor(sorted.length / 2)];
}



// countCensusReading = «contar la lectura del censo»
// EL CENSO: al conectar, la pantalla ya trae pedidos de antes. De esos no se sabe cuándo entraron, así que
// en la primera lectura (CENSUS_READINGS) solo se apunta qué había, para no seguirlo.
// Recibe: census ({ done, readings }).
// Devuelve: { isCensus: ¿esta lectura es del censo?, census: el censo con esta lectura ya contada }
function countCensusReading(census) {

    // isCensus = «esta lectura es del censo». Se mira lo que se LLEVABA, antes de contar esta.
    const isCensus = !census.done && census.readings < CENSUS_READINGS;

    // newCensus = «el censo nuevo»
    const newCensus = { ...census };

    if (isCensus) newCensus.readings = census.readings + 1;

    // 'done' es un cerrojo, y se echa en cuanto se ha mirado la pantalla (sin esperar a la siguiente). Un
    // censo TERMINADO no se reabre: si se reabriera, los pedidos que ya se siguen caerían en «ya estaban» y
    // se cerrarían con una hora falsa.
    if (newCensus.readings >= CENSUS_READINGS) newCensus.done = true;

    return { isCensus, census: newCensus };
}



// getSecondsWatching = «los segundos que llevamos mirando»
// Recibe: connectionSeconds (el reloj de la tablet en la primera lectura) y clockNow (el de ahora). null = no se sabe.
// Devuelve: el tiempo TRANSCURRIDO, o null. Transcurrido y no la hora: así cruzar la medianoche no descuadra nada.
function getSecondsWatching(connectionSeconds, clockNow) {

    if (connectionSeconds === null || clockNow === null) return null;

    return (clockNow - connectionSeconds + SECONDS_PER_DAY) % SECONDS_PER_DAY;
}



// arrivedWhileWatching = «llegó con nosotros mirando»
// Durante el censo NO se aparta lo que entra con la ventana ya conectada: si lleva esperando MENOS de lo que
// llevamos mirando, es nuevo y se sabe cuándo entró. Uno ya listo no cuenta: Toast le congela el contador.
// Recibe: ticket (el leído AHORA) y secondsWatching (lo que llevamos mirando, o null).
function arrivedWhileWatching(ticket, secondsWatching) {

    if (ticket.listo === true) return false;
    if (secondsWatching === null) return false;

    // waitSeconds = «lo que lleva esperando»
    const waitSeconds = aSegundosDeCronometro(ticket.tiempo);
    if (waitSeconds === null) return false;

    return waitSeconds < secondsWatching;
}



// wasClosedLongAgo = «se cerró hace mucho»
// ¿El mismo pedido, u otro? La mesa 12 pide a la una y su ticket se cierra; a las dos pide otra cosa y cae en
// la misma clave. Reabrir sin preguntar le dejaba al pedido nuevo las horas del viejo.
const wasClosedLongAgo = (row, readingsCount) => {
    if (!row.cerrado || !row.cerradoEn) return false;

    return (readingsCount - row.cerradoEn) > REOPEN_READINGS;
}



// isTruncatedNumber = «uno de los dos números es el otro a medio leer»
// '14' es '144' sin su última cifra. SOLO el recorte, y no el dígito cambiado, y esto importa:
// '145' y '146' también difieren en un dígito, pero son DOS PEDIDOS DISTINTOS y consecutivos.
// Una prueba lo pilló fundiendo tres pedidos de tres mesas en una sola fila. Un recorte, en cambio,
// es una pérdida de información que no ocurre entre dos números de verdad.
function isTruncatedNumber(one, other) {
    if (!one || !other) return false;
    if (one === other) return true;

    //  Uno es el principio del otro: un dígito que no se llegó a leer.
    if (one.startsWith(other) || other.startsWith(one)) return true;

    return false;
}



// hasReliableTable = «la mesa que se leyó es una mesa de verdad»
// Sin mesa, la lectura guarda el número de ticket con un '#' delante: eso no es una mesa.
const hasReliableTable = (table) => esMesaDeVerdad(table);



// findRowByOrderTime = «encontrar la fila por su toma de orden»
// EL NÚMERO DE TICKET NO ES DE FIAR; LA TOMA DE ORDEN SÍ.
//
// Visto en pantalla: la misma tarjeta salió como '#144' y como '#14', y otra como '#146' y
// '#149'. Cada lectura fundaba su propia fila, y la parrilla acababa con nueve filas para cinco
// pedidos. Lo que NO se estropea es la toma de orden: sale de «reloj − cronómetro», y el
// cronómetro se lee bien porque es grande y está solo en la cabecera. En los casos vistos, las
// dos lecturas de una misma tarjeta daban la misma hora al segundo.
//
// Para enganchar hacen falta TRES cosas a la vez, y no es por prudencia de más:
//   · la misma toma de orden, porque es el rasgo estable;
//   · el mismo curso, porque la entrada y el plato fuerte de un pedido ENTRAN A LA VEZ y
//     comparten hora: sin esta condición se fundirían en una sola fila;
//   · y que la mesa no lo desmienta, o que los números se parezcan tanto que sea evidente.
// Recibe: vote (la toma de orden de esta lectura, en segundos), ticket (el recién leído) y rows.
// Devuelve: la clave de la fila a la que pertenece, o null si no hay una sola candidata.
function findRowByOrderTime(vote, ticket, rows) {

    // readCourse = «el curso que trae la lectura»
    const readCourse = cursoDeTarjeta(ticket?.tipo);

    // matches = «las filas que podrían ser»
    const matches = [];

    for (const [otherKey, row] of rows) {
        if (typeof otherKey !== 'string' || otherKey.includes('#')) continue;
        if (row.cerrado) continue;
        if (row.tomaOrdenSegundos === Infinity) continue;

        //  1. La misma hora.
        if (Math.abs(row.tomaOrdenSegundos - vote) > ORDER_TIME_TOLERANCE_S) continue;

        //  2. El mismo curso, Y QUE SE SEPA CUÁL ES.
        //  Sin curso no hay con qué separar dos tarjetas que entraron a la vez, y se fundirían dos
        //  pedidos distintos en una fila. Una prueba lo pilló: perder una fila es peor que
        //  quedarse con una de más, así que sin curso no se engancha.
        if (readCourse === '') continue;
        // rowCourse = «el curso de la fila», sacado de su propia clave
        const rowCourse = otherKey.includes('·') ? otherKey.slice(otherKey.indexOf('·') + 1) : '';
        if (rowCourse !== readCourse) continue;

        //  3. La mesa no lo desmiente, o los números se parecen demasiado.
        // tablesDisagree = «las dos mesas son de verdad y son distintas»
        const tablesDisagree = hasReliableTable(ticket?.mesa) && hasReliableTable(row.mesa)
            && String(ticket.mesa).trim() !== String(row.mesa).trim();

        if (tablesDisagree && !isTruncatedNumber(String(ticket?.ticket ?? ''), String(row.ticket ?? ''))) continue;

        matches.push(otherKey);
    }

    //  Con más de una candidata no se puede saber cuál es, y se prefiere la fila de más.
    return matches.length === 1 ? matches[0] : null;
}


// isStrongReading = «la lectura es de fiar»
// EL PRIMER NIVEL: solo una lectura FUERTE puede fundar una fila. Una floja sirve para sostener
// una fila que ya existe —por eso se busca antes por la clave y por la hora—, pero si no sostiene
// ninguna, se tira. Es la regla que impide que una lectura mala se convierta en un pedido.
//
// Fuerte = la cabecera se leyó entera: un número con pinta de número de ticket, un cronómetro
// legible, y algo que diga de quién es el pedido: una mesa de verdad, o al menos un rótulo
// (el curso, o «Take Out», o «UberEats Delivery»).
//
// Sacado de lo que se vio en pantalla: el fantasma «#205» no traía NI mesa NI rótulo, mientras
// que un pedido a domicilio de verdad («#147 · Uber Eats») sí trae el rótulo aunque no tenga mesa.
// Por eso vale cualquier rótulo y no solo un curso conocido: si no, los pedidos a domicilio no
// entrarían nunca.
// Recibe: ticket (uno de los que entrega la lectura).
function isStrongReading(ticket) {

    // number = «el número de ticket»
    const number = String(ticket?.ticket ?? '').trim();
    //  No se le exigen dígitos: parseModelResponse ya lo dejó en dígitos antes de llegar aquí, y
    //  repetir la regla en dos sitios solo sirve para que un día discrepen.
    if (number === '') return false;

    //  Sin cronómetro no hay toma de orden, y sin toma de orden la fila no mide nada.
    if (aSegundosDeCronometro(ticket?.tiempo) === null) return false;

    //  Y algo que diga de quién es.
    if (hasReliableTable(ticket?.mesa)) return true;
    if (String(ticket?.tipo ?? '').trim() !== '') return true;

    return false;
}



// countSighting = «contar que se la ha visto»
// LA CONFIRMACIÓN. Una fila nueva no se pinta hasta que varias lecturas la han visto: una sola puede
// ser un número mal leído.
// Recibe: row.
function countSighting(row) {
    if (row.confirmada) return row;

    // newRow = «la fila nueva»: una copia, para no tocar la que llega
    const newRow = { ...row };

    newRow.vecesVista = row.vecesVista + 1;
    newRow.confirmada = newRow.vecesVista >= (row.fundadaFloja ? WEAK_SIGHTINGS_TO_CONFIRM : SIGHTINGS_TO_CONFIRM);

    return newRow;
}



// getOrderTimeVote = «la toma de orden que dice una lectura», en segundos
// «reloj de la tablet − cronómetro de la tarjeta». null si alguno de los dos no se entiende.
// Está suelta porque hace falta ANTES de tener fila, para reconocer una tarjeta por su hora.
function getOrderTimeVote(ticket, tabletTime) {

    // waitSeconds = «lo que lleva esperando»
    const waitSeconds = aSegundosDeCronometro(ticket?.tiempo);
    if (waitSeconds === null) return null;

    // clockSeconds = «el reloj de la tablet, en segundos»
    const clockSeconds = getClockSeconds(tabletTime);
    if (!clockSeconds) return null;

    return clockSeconds - waitSeconds;
}



// isFollowed = «esa clave ya tiene un pedido abierto»
const isFollowed = (rows, clave) => rows.has(clave) && rows.get(clave).cerrado !== true;



// followPause = «seguir la pausa de una tarjeta» (HOLD o EN PAUSA en la tablet; pedido del usuario)
// UN CURSO EN PAUSA TODAVÍA NO EMPEZÓ. El cronómetro de la cabecera corre desde la toma de orden, también durante
// la pausa: visto en la tablet, el postre retenido del #95 marcaba lo mismo que su plato fuerte ya disparado
// (15:11). Medido así, llegaba a la parrilla con toda la pausa encima. Así que la tarjeta en pausa se aparta —ni
// fila, ni hora, ni censo— y su hora empieza cuando se dispara.
// Se cree que se disparó cuando FIRE_READINGS_TO_CONFIRM lecturas seguidas la traen sin pausa, y vale el reloj de
// la PRIMERA. Una lectura en la que no sale (tapada, cortada) no rompe la racha; una que vuelve a decir pausa, sí.
// Recibe: pending (lo apuntado de esa tarjeta, o undefined si nunca se la vio en pausa), ticket (leído AHORA),
//         clockSeconds (el reloj de esta lectura) y readingsCount (el número de esta lectura).
// Devuelve: { pending, waiting, firedAt }
//   pending   lo que queda apuntado: un objeto, null para borrarlo, o undefined si no hay nada que cambiar
//   waiting   true = esta lectura no se sigue: está en pausa, o se está confirmando que la dispararon
//   firedAt   el reloj, en segundos, en que se disparó; null si no acaba de salir de una pausa
function followPause(pending, ticket, clockSeconds, readingsCount) {

    // 1. En pausa: se apunta, y una salida a medias se olvida (fue el modelo, que no vio el HOLD)
    if (ticket.pausa === true) {
        return { pending: { vistaEn: readingsCount, salida: 0, lecturasSinPausa: 0 }, waiting: true, firedAt: null };
    }

    // 2. Sin pausa, y nunca se la vio en pausa: esta regla no va con ella
    if (!pending) return { pending: undefined, waiting: false, firedAt: null };

    // 3. Sin pausa después de verla en pausa: la dispararon, o el modelo no vio el HOLD esta vez
    // salida = «el reloj en la primera lectura sin pausa» (0 = todavía no se sabe)
    const salida = pending.salida || clockSeconds;

    // lecturasSinPausa = «cuántas lecturas seguidas la traen sin pausa»
    const lecturasSinPausa = pending.lecturasSinPausa + 1;

    if (lecturasSinPausa < FIRE_READINGS_TO_CONFIRM || !salida) {
        return { pending: { vistaEn: readingsCount, salida, lecturasSinPausa }, waiting: true, firedAt: null };
    }

    return { pending: null, waiting: false, firedAt: salida };
}



// timedFromFire = «la lectura, medida desde que se disparó»
// Para un curso que estuvo en pausa, el cronómetro de la cabecera (desde la toma de orden) se cambia por lo que
// lleva desde que se disparó, que es lo que cuenta el FIRE de su tarjeta. Con él salen bien la toma de orden
// (reloj − cronómetro = el disparo), el tiempo de vida y el color.
// Recibe: ticket (leído AHORA), firedAt (el reloj al dispararse) y clockSeconds (el de ahora), en segundos.
// Devuelve: una copia del ticket con su cronómetro y su color corregidos.
function timedFromFire(ticket, firedAt, clockSeconds) {

    if (!clockSeconds) return ticket;

    // sinceFire = «lo que lleva desde que se disparó». Con la vuelta del día, por si cruza la medianoche.
    const sinceFire = (clockSeconds - firedAt + SECONDS_PER_DAY) % SECONDS_PER_DAY;

    // color = «la alarma de edad», como la saca screenTickets.js, pero con la edad buena
    const color = bandaPorEspera(sinceFire);

    return { ...ticket, tiempo: aTexto(sinceFire), color, rojo: color === 'rojo' };
}


// resolveFlickeringKey = «resolver la clave que se quedó sin curso»
// EL DUPLICADO DE LA PARRILLA SALÍA DE AQUÍ.
//
// La identidad de una fila es ticket + curso, porque un mismo pedido sale en una tarjeta por
// curso. Pero el rótulo del curso no siempre se lee: basta UNA lectura en la que el modelo no
// lo acierte para que la misma tarjeta pase de 'tk-47·appetizer' a 'tk-47', y entonces la
// parrilla pinta DOS filas del mismo ticket. Comprobado: con una sola lectura floja se duplica.
//
// Así que una lectura sin curso no funda fila: se le devuelve la que ese ticket ya tenía. Es la
// regla de los seguidores de objetos —una detección débil sostiene lo que ya existe, no nace
// como algo nuevo—, y aquí encaja igual.
//
// Con VARIAS filas de ese ticket (la mesa pidió entrada, fuerte y postre) no se puede saber de
// cuál es, así que se deja como venía: inventar un enganche sería peor que la fila de más.
// Recibe: clave (la de la lectura) y rows (las filas de la parrilla).
// Devuelve: la clave con la que trabajar.
function resolveFlickeringKey(clave, rows) {

    //  Solo la que viene SIN curso y todavía no tiene fila propia.
    if (typeof clave !== 'string') return clave;
    if (!clave.startsWith('tk-') || clave.includes('·')) return clave;
    if (rows.has(clave)) return clave;

    // withCourse = «las filas de ese mismo ticket que sí llevan curso»
    const withCourse = [];

    for (const otherKey of rows.keys()) {

        //  No todas las claves son texto: un pedido sin numero de ticket se guarda por su mesa.
        if (typeof otherKey !== 'string') continue;
        if (!otherKey.startsWith(`${clave}·`)) continue;

        //  Las archivadas llevan un '#' con la lectura en que se cerraron: esas no absorben nada.
        if (otherKey.includes('#')) continue;

        withCourse.push(otherKey);
    }

    return withCourse.length === 1 ? withCourse[0] : clave;
}


// archiveRow = «archivar la fila»
// El pedido viejo se queda en la parrilla con sus horas, bajo otra clave: 'clave#lectura en que se cerró'.
function archiveRow(row) {
    return { ...row, clave: `${row.clave}#${row.cerradoEn}` };
}



// startNewOrder = «empezar un pedido nuevo»
// Empieza de cero, heredando solo lo que DESCRIBE al pedido y no lo que le pasó.
function startNewOrder(row) {

    // newRow = «la fila nueva»
    const newRow = createEmptyRow(row.clave);

    newRow.mesa = row.mesa;
    newRow.ticket = row.ticket;
    newRow.plato = row.plato;
    newRow.tipo = row.tipo;

    return newRow;
}



// reopenIfBack = «reabrir si ha vuelto»
// Volver a verlo cancela la cuenta de ausencias: no se había ido, lo habíamos perdido de vista.
// Si 'Listo en tablet' se selló POR DESAPARECER, esa hora queda desmentida y se retira. La del verde no se toca.
function reopenIfBack(row) {

    // newRow = «la fila nueva»: una copia, para no tocar la que llega
    const newRow = { ...row };

    newRow.cerrado = false;
    newRow.cerradoEn = 0;
    newRow.ausenciasSeguidas = 0;
    newRow.faltaDesde = '';

    if (row.listoPorAusencia) {
        newRow.listoTablet = '';
        newRow.listoPorAusencia = false;
    }

    return newRow;
}



// refreshRowData = «refrescar los datos de la fila»
// Los datos se refrescan siempre que la lectura traiga algo: una vuelta puede leer mal y la siguiente bien.
// Lo que venga vacío NO borra lo que ya había.
// Recibe: row, ticket e identityIsTrusted.
//
// identityIsTrusted = «el número y la mesa de esta lectura son de fiar». Es false cuando la
// tarjeta se reconoció POR SU HORA y no por su número: esa lectura llega justamente porque el
// número se leyó mal, así que puede contar cómo está la tarjeta —su cronómetro, su color, si
// está lista— pero NO puede rebautizarla. Sin esto, una sola lectura mala dejaba la fila
// enseñando «#14» donde ponía «#144».
function refreshRowData(row, ticket, identityIsTrusted = true) {

    // newRow = «la fila nueva»: una copia, para no tocar la que llega
    const newRow = { ...row };

    // hidesRealTable = «la mesa de esta lectura taparía una de verdad»
    // Una lectura sin mesa trae en su lugar el '#ticket' (leerCabecera): eso solo rellena una fila que todavía no
    // tiene mesa, nunca pisa una de verdad. Una tarjeta que asomaba cortada una vuelta pasaba la fila de «28» a «#142».
    const hidesRealTable = !esMesaDeVerdad(ticket.mesa) && esMesaDeVerdad(row.mesa);

    if (identityIsTrusted && ticket.mesa && !hidesRealTable) newRow.mesa = ticket.mesa;
    if (identityIsTrusted && ticket.ticket) newRow.ticket = ticket.ticket;
    if (ticket.plato) newRow.plato = ticket.plato;
    if (ticket.canal) newRow.canal = ticket.canal;

    // el color solo pinta la franja de la fila: no sella nada
    if (ticket.color) newRow.color = ticket.color;

    return newRow;
}



// resolveRowType = «resolver el tipo de la fila»
// El tipo se RESUELVE, no se copia, y se reintenta mientras siga vacío (la carta puede cargar después).
// En cuanto sale, se queda fijo. El canal va antes que la mesa: sin mesa, ahí va el ticket, que no dice el tipo.
// Recibe: row, pista (el rótulo que leyó el modelo, o undefined) y resolveType (de crearResolutorDeTipo).
function resolveRowType(row, pista, resolveType) {

    if (row.tipo) return row;

    // newRow = «la fila nueva»: una copia, para no tocar la que llega
    const newRow = { ...row };

    newRow.tipo = resolveType({ mesa: row.canal || row.mesa, plato: row.plato, pista: pista });

    return newRow;
}



// voteOrderTime = «votar la toma de orden»
// Tiempo de vida = el cronómetro tal cual. Toma de orden = reloj de la tablet − cronómetro.
// LA TOMA DE ORDEN SE VOTA: esa resta tiene que dar siempre lo mismo para un pedido, así que una lectura mala
// se delata sola. Se guardan los primeros votos y vale la mediana: un dígito mal leído ya no fija mal la hora.
// Recibe: row, ticket (leído AHORA) y tabletTime (el reloj de la tablet, 'HH:MM:SS').
function voteOrderTime(row, ticket, tabletTime) {

    // waitSeconds = «lo que lleva esperando»
    const waitSeconds = aSegundosDeCronometro(ticket.tiempo);

    // Cronómetro ilegible: ni se inventa nada ni se borra lo que ya había.
    if (waitSeconds === null) return row;

    // clockSeconds = «el reloj de la tablet, en segundos». 0 = no se entiende (y las 00:00:00 en punto): no se vota.
    const clockSeconds = getClockSeconds(tabletTime);

    // Coherencia del cronómetro: si dio un salto imposible respecto a la lectura anterior, no corrompe la fila
    const coherent = isTimerCoherent({
        previousSeconds: row.segundosDeVida,
        nextSeconds: waitSeconds,
        previousClock: row.ultimoRelojSegundos,
        currentClock: clockSeconds || null,
        alreadyReady: Boolean(row.listoTablet),
    });
    if (!coherent) return row;

    // newRow = «la fila nueva»: una copia, para no tocar la que llega
    const newRow = { ...row };

    newRow.segundosDeVida = waitSeconds;
    newRow.tiempoDeVida = aTexto(waitSeconds);
    if (clockSeconds) newRow.ultimoRelojSegundos = clockSeconds;

    if (!clockSeconds) return newRow;

    // vote = «el voto de esta lectura». Con signo y sin ajustar la medianoche: negativo = de ayer.
    const vote = clockSeconds - waitSeconds;

    // UN TICKET YA LISTO NO VOTA: al despacharse, Toast congela el contador de su cabecera, y desde ahí
    // «reloj − cronómetro» da una hora cada vez más tardía.
    if (ticket.listo !== true && row.candidatosTomaOrden.length < MAX_ORDER_TIME_VOTES) {
        newRow.candidatosTomaOrden = [...row.candidatosTomaOrden, vote];
    }

    if (newRow.candidatosTomaOrden.length > 0) {
        newRow.tomaOrdenSegundos = getMedian(newRow.candidatosTomaOrden);
        newRow.tomaOrdenAproximada = false;
    }
    else if (row.tomaOrdenSegundos === Infinity) {
        // Nunca se le vio sin terminar: se guarda UNA estimación, la primera (la de menos retraso),
        // y se marca como aproximada para que nadie la tome por medida.
        newRow.tomaOrdenSegundos = vote;
        newRow.tomaOrdenAproximada = true;
    }

    if (newRow.tomaOrdenSegundos !== Infinity) {
        newRow.tomaOrden = getOrderTimeText(newRow.tomaOrdenSegundos);
    }

    return newRow;
}



// stampReadyIfChanged = «sellar el listo si ha cambiado»
// LISTO EN TABLET, PRIMERA VÍA: se le ve ponerse verde (o completar sus palomitas).
// SOLO SE SELLA UN CAMBIO QUE SE HAYA VISTO OCURRIR: ver un ticket que YA estaba listo no dice cuándo se puso
// listo, dice cuándo lo miramos. La primera lectura solo apunta el estado. Una hora ya sellada no se pisa.
// Recibe: row, ticket (leído AHORA) y now (la hora con la que se sella).
function stampReadyIfChanged(row, ticket, now) {

    // newRow = «la fila nueva»: una copia, para no tocar la que llega
    const newRow = { ...row };

    // wasSeenUnfinished = «se le vio sin terminar»
    const wasSeenUnfinished = row.vistoAlgunaVez === true && row.ultimoListo === false;

    if (ticket.listo === true && wasSeenUnfinished && !row.listoTablet) {
        newRow.listoTablet = now;
    }

    newRow.ultimoListo = ticket.listo === true;
    newRow.vistoAlgunaVez = true;

    return newRow;
}



// countAbsence = «contar una ausencia»
// LISTO EN TABLET, SEGUNDA VÍA: el ticket desaparece de la pantalla (la cocina lo despachó).
// No se sella a la primera (puede que el modelo no lo viera): se cierra cuando se repite, con la hora de la
// PRIMERA ausencia. Se marca cerrado, NO se borra: desaparecer es justo lo que hace un pedido al terminarse.
// Recibe: row, now (la hora de esta lectura) y readingsCount (el número de esta lectura).
function countAbsence(row, now, readingsCount) {

    // newRow = «la fila nueva»: una copia, para no tocar la que llega
    const newRow = { ...row };

    newRow.ausenciasSeguidas = row.ausenciasSeguidas + 1;

    if (!row.faltaDesde) newRow.faltaDesde = now;

    if (newRow.ausenciasSeguidas < ABSENCES_TO_CLOSE) return newRow;

    newRow.cerrado = true;
    newRow.cerradoEn = readingsCount;

    // La hora de haberlo visto ponerse verde no se pisa: ocurrió antes y es la buena.
    if (!row.listoTablet) {
        newRow.listoTablet = newRow.faltaDesde;
        newRow.listoPorAusencia = true;
    }

    return newRow;
}



// fillEmptyTypes = «rellenar los tipos vacíos»
// Para cuando termina de cargar la carta del local: los tipos que quedaron en blanco se vuelven a intentar.
// Recibe: rows (Map clave → fila) y resolveType.
// Devuelve: un Map nuevo.
function fillEmptyTypes(rows, resolveType) {

    // newRows = «las filas nuevas»
    const newRows = new Map();

    for (const [clave, row] of rows) {
        newRows.set(clave, resolveRowType(row, undefined, resolveType));
    }

    return newRows;
}



// updateProcessGrid = «actualizar la parrilla de procesos»
// STEP 6. ANALIZA la lectura, la COMPARA con lo que ya se sabía y devuelve la parrilla ACTUALIZADA.
// PURA: no modifica 'grid', devuelve otra. Con un matiz: la lista de tickets se compara POR REFERENCIA (paso 3).
// Recibe: grid (la parrilla de hasta ahora),
//         reading { tickets: los de updateScreenTickets, hora: 'HH:MM:SS' de la tablet,
//                   leida: true si la lista sale de una lectura (false = el arranque o una desconexión) },
//         context { resolveType: la función de crearResolutorDeTipo, deviceTime: 'HH:MM:SS' del equipo }.
// Devuelve: la parrilla nueva, con la misma forma que createEmptyGrid.
function updateProcessGrid(grid, reading, context) {

    // newGrid = «la parrilla nueva»: se trabaja sobre una copia
    const newGrid = copyGrid(grid);

    // 1. Sin lista de tickets no hay nada que analizar.
    if (!Array.isArray(reading.tickets)) return newGrid;

    // 2. ¿Es la MISMA lista de la vez anterior? Entonces lo único que cambió es la carta: se rellenan los
    //    tipos vacíos y nada más. Ni censo, ni horas, ni ausencias: todo eso ya se contó.
    //    El MISMO array (===), no uno igual: updateScreenTickets crea uno nuevo en cada vuelta, así que un
    //    array repetido solo puede ser el hook volviendo a pasar porque cargó la carta.
    if (grid.lastTickets === reading.tickets) {
        newGrid.rows = fillEmptyTypes(grid.rows, context.resolveType);
        return newGrid;
    }

    newGrid.lastTickets = reading.tickets;

    // 3. Sin lectura: es la lista vacía del arranque o de una desconexión. Tratarla como «pantalla sin
    //    tickets» gastaba la lectura del censo y daba por desaparecidos todos los pedidos.
    if (!reading.leida) return newGrid;


    // 4. ANALIZA: qué lectura es esta
    // now = «la hora de ahora»: la de la tablet. La del equipo, solo si ADB no contestó.
    const now = reading.hora || context.deviceTime;

    newGrid.readingsCount = grid.readingsCount + 1;

    // censusResult = «el resultado del censo»
    const censusResult = countCensusReading(grid.census);
    newGrid.census = censusResult.census;

    // clockNow = «el reloj de la tablet ahora, en segundos» (null = ADB no dio la hora)
    let clockNow = null;
    if (reading.hora) clockNow = getClockSeconds(reading.hora);

    // la primera lectura buena fija «cuándo llegamos»
    if (grid.connectionSeconds === null) newGrid.connectionSeconds = clockNow;

    // secondsWatching = «los segundos que llevamos mirando»
    const secondsWatching = getSecondsWatching(newGrid.connectionSeconds, clockNow);

    // nowSeconds = «la hora de esta lectura, en segundos»: la de la tablet, o la del equipo si ADB no contestó
    const nowSeconds = getClockSeconds(now);


    // 5. COMPARA cada ticket leído con su fila
    // seenNow = «los que se han visto ahora»
    const seenNow = new Set();

    //  'let': el de un curso que salió de una pausa se cambia por el medido desde que lo dispararon (timedFromFire)
    for (let ticket of reading.tickets) {

        // La clave la fabricó updateScreenTickets. Sin ella no hay a qué fila atribuir lo leído.
        // leidaClave = «la clave tal como vino»
        const leidaClave = ticket?.clave ?? ticket?.mesa;
        if (!leidaClave) continue;

        //  Y si perdió el curso por una lectura floja, se le devuelve la fila que ya tenía.
        // porCurso = «la clave, ya resuelto el curso que faltaba»
        const porCurso = resolveFlickeringKey(leidaClave, newGrid.rows);

        //  Si aun así no tiene fila, puede que el número se leyera mal. Se busca por la hora.
        // clave = «la clave definitiva de esta lectura»
        let clave = porCurso;

        // identityIsTrusted = «el número y la mesa de esta lectura son de fiar»
        let identityIsTrusted = true;

        // 5.0 EN PAUSA (HOLD): ese curso todavía no se disparó, y se aparta hasta que lo disparen (followPause).
        //     Solo si esa clave no tiene ya un pedido abierto: lo que ya se sigue, se sigue como siempre.
        // firedAt = «el reloj al dispararse», en segundos (null = no acaba de salir de una pausa)
        let firedAt = null;

        if (!isFollowed(newGrid.rows, clave) && !newGrid.alreadyThere.has(clave)) {
            // pause = «lo que dice la regla de la pausa»
            const pause = followPause(newGrid.enPausa.get(clave), ticket, nowSeconds, newGrid.readingsCount);

            if (pause.pending === null) newGrid.enPausa.delete(clave);
            else if (pause.pending) newGrid.enPausa.set(clave, pause.pending);

            if (pause.waiting) continue;
            firedAt = pause.firedAt;
        }

        //  Uno que acaba de salir de su pausa no se busca por la hora: se le ha seguido con esta misma clave.
        if (firedAt === null && !newGrid.rows.has(clave) && !newGrid.alreadyThere.has(clave)) {
            // voto = «la toma de orden que dice esta lectura», en segundos
            const voto = getOrderTimeVote(ticket, reading.hora);

            if (voto !== null) {
                // porHora = «la fila que empezó a la misma hora»
                const porHora = findRowByOrderTime(voto, ticket, newGrid.rows);

                //  Reconocida por la hora: se queda con el número que ya tenía la fila.
                if (porHora) { clave = porHora; identityIsTrusted = false; }
            }
        }

        // 5.1 EL CENSO: lo que ya estaba al conectar se aparta, salvo que haya entrado con nosotros mirando.
        // isUnknown = «todavía no se sabe nada de él»: ni tiene fila ni está apartado
        const isUnknown = !newGrid.rows.has(clave) && !newGrid.alreadyThere.has(clave);

        // isNewForCensus = «el censo lo ve por primera vez»
        const isNewForCensus = censusResult.isCensus && isUnknown;

        // No entró con nosotros mirando: ya estaba, y se aparta.
        if (isNewForCensus && !arrivedWhileWatching(ticket, secondsWatching)) newGrid.alreadyThere.add(clave);

        // Lo que ya estaba no se sigue nunca: cualquier tiempo suyo sería inventado.
        if (newGrid.alreadyThere.has(clave)) continue;

        //  EL SEGUNDO NIVEL: llegados aquí, esta lectura no ha casado con ninguna fila ni por su
        //  clave ni por su hora. Una FUERTE funda fila; una floja (sin mesa ni rótulo) también, pero
        //  marcada: tiene que verse WEAK_SIGHTINGS_TO_CONFIRM veces antes de pintarse.
        // foundsWeak = «esta lectura floja va a fundar una fila nueva» (sin mesa ni rótulo, o mesa fuera del croquis)
        const foundsWeak = !newGrid.rows.has(clave) && (!isStrongReading(ticket) || ticket?.mesaDesconocida === true);

        //  Pero ni floja funda sin número de ticket ni cronómetro legible: esa fila no mediría nada.
        if (foundsWeak && (String(ticket?.ticket ?? '').trim() === '' || aSegundosDeCronometro(ticket?.tiempo) === null)) continue;

        seenNow.add(clave);

        // row = «la fila del pedido»: la que ya había, o una nueva
        let row = newGrid.rows.get(clave) ?? { ...createEmptyRow(clave), fundadaFloja: foundsWeak };

        // 5.2 Vuelve a aparecer: ¿el mismo pedido, u otro? Uno que sale de una pausa sobre una fila cerrada es
        //     siempre otro: un curso ya disparado no vuelve a quedar en pausa.
        if (wasClosedLongAgo(row, newGrid.readingsCount) || (firedAt !== null && row.cerrado)) {
            // archivedRow = «la fila archivada»
            const archivedRow = archiveRow(row);
            newGrid.rows.set(archivedRow.clave, archivedRow);

            row = startNewOrder(row);
        }

        //  Salió de una pausa: desde ahora, esta lectura y todas las que vengan se miden desde que lo dispararon.
        if (firedAt !== null) row = { ...row, disparadaEn: firedAt };
        if (row.disparadaEn !== null && row.disparadaEn !== undefined) ticket = timedFromFire(ticket, row.disparadaEn, nowSeconds);

        // 5.3 Está en pantalla: se reabre, se refrescan sus datos y se resuelve su tipo
        row = reopenIfBack(row);
        row = refreshRowData(row, ticket, identityIsTrusted);
        row = resolveRowType(row, ticket.tipo, context.resolveType);
        if (identityIsTrusted) row = countDishes(row, ticket.platos);

        // 5.4 Las horas, y se apunta que se la ha visto
        row = voteOrderTime(row, ticket, reading.hora);
        row = stampReadyIfChanged(row, ticket, now);
        row = countSighting(row);

        newGrid.rows.set(clave, row);
    }


    // 6. ACTUALIZA los que ya no están en pantalla: la lectura miró la pantalla entera y no los vio
    //    (cambiar el valor de una clave que ya existe no altera el recorrido del Map)
    for (const [clave, row] of newGrid.rows) {
        if (seenNow.has(clave)) continue;
        if (row.cerrado) continue;

        // absentRow = «la fila, con una ausencia más»
        const absentRow = countAbsence(row, now, newGrid.readingsCount);

        //  Una fila SIN CONFIRMAR que se va no se cierra: se BORRA. Nunca se creyó del todo, y
        //  dejarla cerrada llenaría la parrilla de restos de lecturas mal leídas.
        if (!row.confirmada && absentRow.cerrado) {
            newGrid.rows.delete(clave);
            continue;
        }

        newGrid.rows.set(clave, absentRow);
    }


    // 7. Las tarjetas en pausa que hace rato que no salen en pantalla se olvidan
    for (const [clave, pending] of newGrid.enPausa) {
        if (newGrid.readingsCount - pending.vistaEn > PAUSE_MEMORY_READINGS) newGrid.enPausa.delete(clave);
    }

    return newGrid;
}



// getGridRows = «sacar las filas de la parrilla»
// Las filas para pintar. Son COPIAS: con los mismos objetos React no vería ningún cambio.
// Ordenadas por toma de orden, el primero que entró arriba, que es como se lee un turno. Se ordena por
// 'tomaOrdenSegundos' (con signo): lo de ayer es negativo y cae arriba solo, y no envejece como el cronómetro.
function getGridRows(grid) {

    // rows = «las filas»
    const rows = [];

    for (const row of grid.rows.values()) {

        //  Las que todavía están en prueba no salen: existen por dentro, esperando a que otra
        //  lectura las confirme o a desaparecer sin dejar rastro.
        if (!row.confirmada) continue;

        rows.push({ ...row, candidatosTomaOrden: [...row.candidatosTomaOrden], platosVistos: (row.platosVistos ?? []).map(dish => ({ ...dish })), platos: [...(row.platos ?? [])] });
    }

    rows.sort((una, otra) => una.tomaOrdenSegundos - otra.tomaOrdenSegundos);

    return rows;
}



// getCensusState = «el estado del censo»
// Para que la ventana pueda decir POR QUÉ la parrilla está vacía: mientras censa está vacía y es correcto.
// Recibe: grid.
// Devuelve: { censando, lecturasDelCenso, lecturasQueDuraElCenso, yaEstaban: Set de claves apartadas }
//           ('yaEstaban' es el Set de la propia parrilla, no una copia: es solo para leerlo)
function getCensusState(grid) {

    // censusLength = «lo que dura el censo». Una vez hecho, las lecturas que de verdad se gastaron en él.
    const censusLength = grid.census.done ? grid.census.readings : CENSUS_READINGS;

    return {
        censando: !grid.census.done && grid.census.readings < censusLength,
        lecturasDelCenso: Math.min(grid.census.readings, censusLength),
        lecturasQueDuraElCenso: censusLength,
        yaEstaban: grid.alreadyThere,
    };
}


export { createEmptyGrid, clearGrid, updateProcessGrid, getGridRows, getCensusState };
