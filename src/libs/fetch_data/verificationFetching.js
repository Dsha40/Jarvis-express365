import IP from './api_conexion';
import axiosInstance from './instanceAxios';


/*  LAS MARCAS DE LA VERIFICACIÓN DE TURNO, PARA MESAS
 *
 *  Client365 verifica las rotaciones de cada turno contra el video, también las que siguen abiertas en Mesas. Mesas
 *  enseña quién verificó cada rotación y cada toque, con su foto (pedido del usuario, 2026-11-28): lo pide aquí al
 *  abrirse y al volver la conexión, y lo demás le llega por el socket (hook/useVerificationMarks.jsx).
 *
 *  Va por instanceAxios: es una lectura de fondo, y una sesión vencida no debe abrir el formulario por su cuenta.
 */


// getVerificationMarks = «quién verificó cada rotación y cada toque de un local un día» (GET /shift-verification/marks)
// El día es un día operativo, 'AAAA-MM-DD'. Resuelve con las verificaciones de ese día y sus marcas, como las arma
// la API (marksOf): [{ verification, establishment, day, shift, rotations: [{ rotation, clientId, first, second,
// touches }] }]. Con la API todavía sin desplegar (404 sin mensaje: la ruta no existe) resuelve con []: no hay nada
// que enseñar. Los demás fallos rechazan, para que quien pide lo intente más tarde.
export const getVerificationMarks = async (establishmentId, day) => {
    try {
        const response = await axiosInstance.get(`${IP}/shift-verification/marks`, { params: { establishment: establishmentId, day } });
        return Array.isArray(response.data?.verifications) ? response.data.verifications : [];
    }
    catch (error) {
        if (error?.response?.status === 404 && !error?.response?.data?.message) return [];
        throw error;
    }
};
