import IP from './api_conexion';
import axiosInstance from './instanceAxios';


/*  EL CROQUIS DE MESAS DE UN LOCAL (GET /local/id=<id>/floor-plan)
 *
 *  Para la pestaña «Croquis» de Jarvis: solo se lee. Se dibuja y se guarda en Client365 (Establecimientos → Croquis).
 *  Va por instanceAxios: es una lectura, y no debe abrir el formulario de volver a entrar por su cuenta.
 */


// getFloorPlan = «el croquis del local», o null si todavía no tiene (la API contesta 200 con data: null)
// Rechaza con un Error de mensaje legible: sin red, sesión vencida, sin permiso, o la API sin la ruta (un 404 sin
// mensaje: falta desplegarla). El error lleva `status`.
export const getFloorPlan = async (establishmentId) => {
    try {
        const response = await axiosInstance.get(`${IP}/local/id=${establishmentId}/floor-plan`);
        return response.data?.data ?? null;
    }
    catch (error) {
        const status = error?.response?.status ?? 0;
        const fromApi = error?.response?.data?.message;
        const message = status === 0 ? 'No hay conexión con el servidor'
            : status === 401 ? 'La sesión expiró: vuelve a iniciar sesión'
            : status === 403 ? 'No tienes acceso a este local'
            : status === 404 && !fromApi ? 'El servidor todavía no tiene croquis: falta actualizar la API'
            : fromApi || 'No se pudo traer el croquis';
        throw Object.assign(new Error(message), { status, cause: error });
    }
};
