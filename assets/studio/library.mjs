const database = new Promise((resolve, reject) => {
  const request = indexedDB.open('WebDashersStudio', 1)
  request.onupgradeneeded = () => {
    for (const name of ['index', 'files']) request.result.createObjectStore(name)
  }
  request.onsuccess = () => resolve(request.result)
  request.onerror = () => reject(request.error)
})
async function run(write, action) {
  const db = await database
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['index', 'files'], write ? 'readwrite' : 'readonly')
    tx.onabort = () => reject(tx.error || Error('Storage unavailable'))
    const request = action(tx.objectStore('index'), tx.objectStore('files'))
    tx.oncomplete = () => resolve(request?.result)
  })
}
export const list = () => run(false, (index) => index.getAll())
export const load = (id) => run(false, (_, files) => files.get(id))
export const remove = (id) =>
  run(true, (index, files) => {
    index.delete(id)
    files.delete(id)
  })
export const save = (info, file) =>
  run(true, (index, files) => {
    index.put(info, info.id)
    files.put(file, info.id)
  })
