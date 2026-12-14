const open = document.getElementById('wd-open'),
  dialog = document.getElementById('wd')
const studio = () => import('./studio.mjs')
window.WebDashers = Object.freeze({
  apiVersion: 1,
  registerItem: async (value) => (await studio()).register(value),
})
let resume = false
open.onclick = async () => {
  try {
    open.disabled = true
    const app = await studio()
    resume = window.webDashersGame?.isRunning && !window.webDashersGame.isPaused
    if (resume) window.webDashersGame.pause()
    window._kbDown?.clear()
    dialog.showModal()
    app.show()
  } catch (e) {
    alert(e.message)
  } finally {
    open.disabled = false
  }
}
dialog.onclose = () => {
  if (resume) window.webDashersGame.resume()
  window._kbDown?.clear()
}
for (const type of ['keydown', 'keyup', 'wheel', 'pointerdown', 'pointerup', 'touchstart', 'touchend'])
  dialog.addEventListener(type, (e) => e.stopPropagation())
