import { auth, db } from './firebase'
import { doc, setDoc, getDocs, collection, increment, serverTimestamp } from 'firebase/firestore'

function clave(tipo) {
  return String(tipo).replace(/[^a-z0-9]+/gi, '_').toLowerCase()
}

// Registra un ingreso (login) del usuario: suma 1 y actualiza la fecha.
export async function registrarIngreso(user) {
  if (!user || !user.email) return
  try {
    await setDoc(
      doc(db, 'estadisticas', user.email),
      {
        email: user.email,
        nombre: user.displayName || user.email,
        ingresos: increment(1),
        ultimoAcceso: serverTimestamp()
      },
      { merge: true }
    )
  } catch (e) {
    /* el tracking nunca debe romper la app */
  }
}

// Registra un evento (apertura de sección, copia, etc.) del usuario actual.
export async function registrarEvento(tipo) {
  const user = auth.currentUser
  if (!user || !user.email) return
  try {
    await setDoc(
      doc(db, 'estadisticas', user.email),
      {
        email: user.email,
        nombre: user.displayName || user.email,
        ultimoAcceso: serverTimestamp(),
        acciones: { [clave(tipo)]: increment(1) }
      },
      { merge: true }
    )
  } catch (e) {
    /* ignorar */
  }
}

// Lee todas las estadísticas (solo admin según las reglas).
export async function listarEstadisticas() {
  const snap = await getDocs(collection(db, 'estadisticas'))
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
}

// Envuelve el portapapeles para contar cada copia según la ruta actual,
// sin tener que tocar el botón "Copiar" de cada vista.
export function iniciarTrackingCopias(router) {
  if (!navigator.clipboard) return
  const envolver = (metodo) => {
    const orig = navigator.clipboard[metodo]
    if (typeof orig !== 'function') return
    const bound = orig.bind(navigator.clipboard)
    navigator.clipboard[metodo] = async (...args) => {
      const r = await bound(...args)
      try {
        const nombre =
          router && router.currentRoute ? router.currentRoute.value.name : ''
        registrarEvento('copiar:' + (nombre || 'desconocido'))
      } catch (e) {
        /* ignorar */
      }
      return r
    }
  }
  envolver('write')
  envolver('writeText')
}
