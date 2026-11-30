/**
 * Storage that cannot take the app down.
 *
 * Some WebKit configurations — iOS with cookies blocked, in-app browsers with no
 * storage partition — throw on the *property access* itself: `window.localStorage`
 * raises SecurityError before a single call is made. Every unguarded call site then
 * dies during render, React's error boundary catches it, and the reader gets
 * "something went wrong" instead of the app. There were 50-odd such call sites here,
 * so guarding them one by one would have been a refactor with a long tail of misses.
 *
 * This module runs before anything else (first import in main.tsx) and replaces the
 * two storage globals with something that always answers: the real store when it
 * works, an in-memory one when it does not. The cost of a blocked store is a lost
 * preference, not a blank screen — which is the correct trade for a theme.
 */

type StorageName = 'localStorage' | 'sessionStorage'

/** A Storage-shaped object backed by a Map. Dies with the page, like a session store. */
function memoryStorage(): Storage {
  const items = new Map<string, string>()
  return {
    get length() {
      return items.size
    },
    key: (index: number) => Array.from(items.keys())[index] ?? null,
    getItem: (key: string) => (items.has(String(key)) ? items.get(String(key))! : null),
    setItem: (key: string, value: string) => {
      items.set(String(key), String(value))
    },
    removeItem: (key: string) => {
      items.delete(String(key))
    },
    clear: () => {
      items.clear()
    },
  }
}

/**
 * The real store, or null when this browser will not let us near it. The probe
 * matters: a store can hand back an object and only throw on write, which is what
 * old iOS private mode did.
 */
function workingStorage(name: StorageName): Storage | null {
  try {
    const store = window[name]
    const probe = '__probe__'
    store.setItem(probe, '1')
    store.removeItem(probe)
    return store
  } catch {
    return null
  }
}

function install(name: StorageName) {
  if (workingStorage(name)) return
  const fallback = memoryStorage()
  try {
    Object.defineProperty(window, name, { configurable: true, get: () => fallback })
    console.warn(`[storage] ${name} is blocked in this browser; using memory instead.`)
  } catch {
    // Nothing else to try: the browser refused the override too, so the remaining
    // call sites stay on their own. Better to be loud about it than silent.
    console.error(`[storage] ${name} is blocked and could not be replaced.`)
  }
}

install('localStorage')
install('sessionStorage')
