/**
 * Crea o actualiza cuentas de correo/contraseña en Firebase (proyecto authpjud).
 *
 * Para cada correo de usuarios.txt:
 *  - si la cuenta ya existe (por ejemplo, porque entró con Google), le pone la
 *    contraseña: sigue siendo la MISMA cuenta, ahora con dos formas de entrar;
 *  - si no existe, la crea;
 *  - la marca como verificada (así entrar con Google no le borra la contraseña);
 *  - la agrega a la lista blanca (colección "autorizados").
 * No toca admins ni superadmins: esos permisos se conservan.
 *
 * Al final muestra las contraseñas y las agrega al final de contrasenas.txt.
 *
 * Uso (desde esta carpeta):
 *   npm install                                (solo la primera vez)
 *   node crear-cuentas.js                      (todos los de usuarios.txt)
 *   node crear-cuentas.js correo@x.com         (solo esos correos; deben estar en usuarios.txt)
 *   node crear-cuentas.js --admin correo@x.com (además les da admin; nunca superadmin)
 *
 * OJO: cada correo procesado recibe una contraseña NUEVA. Para sumar a alguien
 * sin tocar a los demás, pásalo como argumento.
 */

const fs = require('fs')
const path = require('path')
const admin = require('firebase-admin')

const RUTA_CLAVE = path.join(__dirname, 'clave-servicio.json')
const RUTA_USUARIOS = path.join(__dirname, 'usuarios.txt')
const RUTA_SALIDA = path.join(__dirname, 'contrasenas.txt')

const PALABRAS = [
  'mesa', 'luna', 'gato', 'casa', 'flor', 'tren', 'nube', 'pino',
  'sol', 'mar', 'rio', 'lago', 'faro', 'puma', 'coco', 'kiwi'
]

function contrasenaSencilla() {
  const palabra = PALABRAS[Math.floor(Math.random() * PALABRAS.length)]
  const numero = String(Math.floor(1000 + Math.random() * 9000))
  return palabra + numero // ej: luna4821
}

function leerUsuarios() {
  if (!fs.existsSync(RUTA_USUARIOS)) {
    throw new Error('No encuentro usuarios.txt en esta carpeta.')
  }
  return fs
    .readFileSync(RUTA_USUARIOS, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const [correo, nombre, clave] = l.split(',').map((x) => (x || '').trim())
      return { correo: correo.toLowerCase(), nombre, clave }
    })
    .filter((u) => u.correo.includes('@'))
}

async function main() {
  if (!fs.existsSync(RUTA_CLAVE)) {
    throw new Error(
      'No encuentro clave-servicio.json. Descárgala desde Firebase (Configuración del proyecto -> Cuentas de servicio) y déjala en esta carpeta con ese nombre.'
    )
  }
  admin.initializeApp({ credential: admin.credential.cert(require(RUTA_CLAVE)) })
  const auth = admin.auth()
  const db = admin.firestore()

  const args = process.argv.slice(2)
  const darAdmin = args.includes('--admin')
  const soloEstos = args.filter((a) => !a.startsWith('--')).map((a) => a.trim().toLowerCase())

  let usuarios = leerUsuarios()
  if (soloEstos.length) {
    const faltan = soloEstos.filter((c) => !usuarios.some((u) => u.correo === c))
    if (faltan.length) throw new Error('No están en usuarios.txt: ' + faltan.join(', '))
    usuarios = usuarios.filter((u) => soloEstos.includes(u.correo))
  }
  if (usuarios.length === 0) throw new Error('usuarios.txt no tiene correos.')

  const resultados = []
  for (const u of usuarios) {
    const clave = u.clave || contrasenaSencilla()
    try {
      let user = null
      try {
        user = await auth.getUserByEmail(u.correo)
      } catch (e) {
        if (e.code !== 'auth/user-not-found') throw e
      }

      let estado
      if (user) {
        const cambios = { password: clave, emailVerified: true }
        if (u.nombre) cambios.displayName = u.nombre
        await auth.updateUser(user.uid, cambios)
        estado = 'contraseña agregada (misma cuenta)'
      } else {
        user = await auth.createUser({
          email: u.correo,
          password: clave,
          emailVerified: true,
          displayName: u.nombre || undefined
        })
        estado = 'cuenta creada'
      }

      await db.collection('autorizados').doc(u.correo).set(
        {
          email: u.correo,
          nombre: u.nombre || user.displayName || '',
          fecha: admin.firestore.FieldValue.serverTimestamp()
        },
        { merge: true }
      )

      if (darAdmin) {
        await db.collection('admins').doc(u.correo).set(
          {
            nombre: u.nombre || user.displayName || '',
            fecha: admin.firestore.FieldValue.serverTimestamp()
          },
          { merge: true }
        )
        estado += ' + admin'
      }

      resultados.push({ correo: u.correo, clave, estado })
      console.log(`OK   ${u.correo}  ->  ${clave}   (${estado})`)
    } catch (e) {
      resultados.push({ correo: u.correo, clave: '-', estado: 'ERROR: ' + e.message })
      console.log(`ERR  ${u.correo}  ->  ${e.message}`)
    }
  }

  const fecha = new Date().toLocaleString('es-CL')
  const texto =
    `# ${fecha}\n` +
    resultados.map((r) => `${r.correo}\t${r.clave}\t${r.estado}`).join('\n') +
    '\n'
  fs.appendFileSync(RUTA_SALIDA, texto, 'utf8')
  console.log(`\nListo. Contraseñas guardadas en ${RUTA_SALIDA}`)
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error('\nNo se pudo completar: ' + e.message)
    process.exit(1)
  })
