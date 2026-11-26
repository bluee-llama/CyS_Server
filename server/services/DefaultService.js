const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Service = require('./Service');
const db = require('../db');
const config = require('../config');

/**
 * Crea un error con código HTTP asociado.
 */
function httpError(message, status) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/**
 * Formatea un error para la respuesta de Controller.sendError.
 */
function formatError(e, defaultStatus = 500) {
  return Service.rejectResponse(
    { error: e.message || 'Error interno del servidor' },
    e.status || defaultStatus,
  );
}

/**
 * Convierte una fecha SQL/Date a cadena ISO-8601.
 */
function toIsoString(value) {
  if (!value) return '';
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/**
 * Comprueba que el usuario autenticado tenga permiso sobre el archivo.
 * Lanza 404 si el archivo no existe o 403 si el usuario no tiene permiso.
 */
async function assertFileAccess(idArchivo, idUsuario) {
  const [permRows] = await db.query(
    `SELECT a.id, a.nombre_archivo, a.ruta_fisica_servidor, p.clave_aes_envuelta
     FROM permisos p
     INNER JOIN archivos a ON p.id_archivo = a.id
     WHERE p.id_archivo = ? AND p.id_usuario = ?`,
    [idArchivo, idUsuario],
  );

  if (permRows.length > 0) {
    return permRows[0];
  }

  const [fileRows] = await db.query(
    'SELECT id FROM archivos WHERE id = ?',
    [idArchivo],
  );
  if (fileRows.length === 0) {
    throw httpError('Archivo no encontrado.', 404);
  }
  throw httpError('No tienes permiso para acceder a este archivo.', 403);
}

/**
 * Descarga un archivo cifrado y la clave AES envuelta del usuario.
 */
const bajarIdArchivoGET = ({ id_archivo, idUnderscorearchivo, user }) => new Promise(
  async (resolve, reject) => {
    try {
      if (!user || !user.id) {
        throw httpError('Autenticación requerida.', 401);
      }

      const rawId = id_archivo !== undefined ? id_archivo : idUnderscorearchivo;
      const idArchivo = Number(rawId);
      if (!Number.isInteger(idArchivo) || idArchivo <= 0) {
        throw httpError('El parámetro id_archivo debe ser un entero positivo.', 400);
      }

      const row = await assertFileAccess(idArchivo, user.id);
      const rutaDescarga = `${config.URL_PATH}:${config.URL_PORT}/files/${encodeURIComponent(row.ruta_fisica_servidor)}`;

      resolve(Service.successResponse({
        ruta_descarga: rutaDescarga,
        clave_aes_envuelta: row.clave_aes_envuelta,
      }, 200));
    } catch (e) {
      reject(formatError(e));
    }
  },
);

/**
 * Asigna un archivo existente a un nuevo usuario con su clave AES envuelta.
 */
const compartirPOST = ({ compartirPostRequest, body, user }) => new Promise(
  async (resolve, reject) => {
    try {
      if (!user || !user.id) {
        throw httpError('Autenticación requerida.', 401);
      }

      const payload = compartirPostRequest || body || {};
      const {
        id_archivo: idArchivoRaw,
        username_destino: usernameDestino,
        nueva_clave_aes_envuelta: nuevaClaveAesEnvuelta,
      } = payload;

      const idArchivo = Number(idArchivoRaw);
      if (!Number.isInteger(idArchivo) || idArchivo <= 0 || !usernameDestino || !nuevaClaveAesEnvuelta) {
        throw httpError('Faltan campos obligatorios: id_archivo, username_destino y nueva_clave_aes_envuelta.', 400);
      }

      await assertFileAccess(idArchivo, user.id);

      const [destRows] = await db.query(
        'SELECT id FROM usuarios WHERE username = ?',
        [usernameDestino],
      );
      if (destRows.length === 0) {
        throw httpError('El usuario destino no existe.', 404);
      }

      await db.query(
        `INSERT INTO permisos (id_archivo, id_usuario, clave_aes_envuelta)
         VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE
           clave_aes_envuelta = VALUES(clave_aes_envuelta),
           fecha_asignacion = CURRENT_TIMESTAMP`,
        [idArchivo, destRows[0].id, nuevaClaveAesEnvuelta],
      );

      resolve(Service.successResponse({
        message: 'Archivo compartido con éxito',
        id_archivo: idArchivo,
        username_destino: usernameDestino,
      }, 200));
    } catch (e) {
      reject(formatError(e));
    }
  },
);

/**
 * Autentica al usuario y devuelve un token de sesión y sus datos criptográficos.
 */
const loginPOST = ({ loginPostRequest, body }) => new Promise(
  async (resolve, reject) => {
    try {
      const payload = loginPostRequest || body || {};
      const { username, password_login: passwordLogin } = payload;
      if (!username || !passwordLogin) {
        throw httpError('Debe proporcionar username y password_login.', 400);
      }

      const [userRows] = await db.query(
        `SELECT id, username, password_hash_login, clave_publica, clave_privada_cifrada, fecha_registro
         FROM usuarios
         WHERE username = ?`,
        [username],
      );
      if (userRows.length === 0) {
        throw httpError('Usuario o contraseña incorrectos.', 401);
      }

      const usuario = userRows[0];
      const passwordOk = await bcrypt.compare(passwordLogin, usuario.password_hash_login);
      if (!passwordOk) {
        throw httpError('Usuario o contraseña incorrectos.', 401);
      }

      const token = jwt.sign(
        { id: usuario.id, username: usuario.username },
        config.JWT_SECRET,
        { expiresIn: config.JWT_EXPIRES_IN },
      );

      const [fileRows] = await db.query(
        `SELECT a.id AS id_archivo, a.nombre_archivo, a.fecha_subida
         FROM permisos p
         INNER JOIN archivos a ON p.id_archivo = a.id
         WHERE p.id_usuario = ?
         ORDER BY a.fecha_subida DESC, a.id DESC`,
        [usuario.id],
      );

      resolve(Service.successResponse({
        token,
        k_pub: usuario.clave_publica,
        k_priv_cifrada: usuario.clave_privada_cifrada,
        datos_usuario: {
          username: usuario.username,
          fecha_registro: toIsoString(usuario.fecha_registro),
          archivos_subidos: fileRows.map((row) => ({
            id_archivo: row.id_archivo,
            nombre_archivo: row.nombre_archivo,
            fecha_subida: toIsoString(row.fecha_subida),
          })),
        },
      }, 200));
    } catch (e) {
      reject(formatError(e));
    }
  },
);

/**
 * Registra un nuevo usuario con sus credenciales criptográficas.
 */
const registrarPOST = ({ registrarPostRequest, body }) => new Promise(
  async (resolve, reject) => {
    try {
      const payload = registrarPostRequest || body || {};
      const {
        username,
        password_login: passwordLogin,
        clave_publica_rsa: clavePublicaRsa,
        clave_privada_cifrada: clavePrivadaCifrada,
      } = payload;

      if (!username || !passwordLogin || !clavePublicaRsa || !clavePrivadaCifrada) {
        throw httpError(
          'Faltan campos obligatorios: username, password_login, clave_publica_rsa y clave_privada_cifrada.',
          400,
        );
      }

      const [existingRows] = await db.query(
        'SELECT id FROM usuarios WHERE username = ?',
        [username],
      );
      if (existingRows.length > 0) {
        throw httpError('El usuario ya existe.', 409);
      }

      const passwordHashLogin = await bcrypt.hash(passwordLogin, 10);
      const [result] = await db.query(
        `INSERT INTO usuarios (username, password_hash_login, clave_publica, clave_privada_cifrada)
         VALUES (?, ?, ?, ?)`,
        [username, passwordHashLogin, clavePublicaRsa, clavePrivadaCifrada],
      );

      resolve(Service.successResponse({
        message: 'Usuario registrado correctamente',
        id_usuario: result.insertId,
        username,
      }, 201));
    } catch (e) {
      reject(formatError(e));
    }
  },
);

/**
 * Sube un archivo cifrado y la clave AES envuelta del usuario autenticado.
 */
const subirPOST = ({
  archivo_cifrado: archivoCifrado,
  archivoUnderscorecifrado: archivoUnderscoreCifrado,
  clave_aes_envuelta: claveAesEnvuelta,
  claveUnderscoreaesUnderscoreenvuelta: claveUnderscoreAesEnvuelta,
  user,
}) => new Promise(
  async (resolve, reject) => {
    let conn;
    try {
      if (!user || !user.id) {
        throw httpError('Autenticación requerida.', 401);
      }

      const fileObj = archivoCifrado || archivoUnderscoreCifrado;
      const claveEnvuelta = claveAesEnvuelta || claveUnderscoreAesEnvuelta;

      if (!fileObj || !fileObj.filename) {
        throw httpError('Debe adjuntar archivo_cifrado.', 400);
      }
      if (!claveEnvuelta) {
        throw httpError('Debe enviar clave_aes_envuelta.', 400);
      }

      conn = await db.getConnection();
      await conn.beginTransaction();

      const [fileResult] = await conn.query(
        'INSERT INTO archivos (nombre_archivo, ruta_fisica_servidor) VALUES (?, ?)',
        [fileObj.originalname, fileObj.filename],
      );

      await conn.query(
        'INSERT INTO permisos (id_archivo, id_usuario, clave_aes_envuelta) VALUES (?, ?, ?)',
        [fileResult.insertId, user.id, claveEnvuelta],
      );

      await conn.commit();

      resolve(Service.successResponse({
        message: 'Archivo subido y registrado con éxito',
        id_archivo: fileResult.insertId,
        nombre_archivo: fileObj.originalname,
      }, 201));
    } catch (e) {
      if (conn) {
        try {
          await conn.rollback();
        } catch (_rollbackErr) {
          // Ignorar errores secundarios de rollback
        }
      }
      reject(formatError(e));
    } finally {
      if (conn) {
        conn.release();
      }
    }
  },
);

/**
 * Obtiene la clave pública de un usuario para poder compartirle un archivo.
 */
const usuariosUsernameClavePublicaGET = ({ username }) => new Promise(
  async (resolve, reject) => {
    try {
      if (!username) {
        throw httpError('Debe especificar el username.', 400);
      }

      const [rows] = await db.query(
        'SELECT clave_publica FROM usuarios WHERE username = ?',
        [username],
      );
      if (rows.length === 0) {
        throw httpError('Usuario no encontrado.', 404);
      }

      resolve(Service.successResponse({
        clave_publica_rsa: rows[0].clave_publica,
      }, 200));
    } catch (e) {
      reject(formatError(e));
    }
  },
);

module.exports = {
  bajarIdArchivoGET,
  compartirPOST,
  loginPOST,
  registrarPOST,
  subirPOST,
  usuariosUsernameClavePublicaGET,
};
