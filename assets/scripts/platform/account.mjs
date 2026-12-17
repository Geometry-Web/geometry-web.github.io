import { button, el, row } from './controls.mjs?v=3'
import { cloudHead, downloadSave, identity, upload } from './cloud.mjs'

let sdk
function loadPuter() {
  if (!sdk) sdk = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = new URL('../libs/puter-2.6.5.min.js', import.meta.url).href
    script.onload = () => {
      if (window.puter?.env === 'web' && window.puter.defaultGUIOrigin === 'https://puter.com')
        resolve(window.puter)
      else reject(Error('Open the game in a browser tab to use Puter.'))
    }
    script.onerror = () => {
      script.remove()
      sdk = null
      reject(Error('Could not load Puter. Reopen Account to retry.'))
    }
    document.head.append(script)
  })
  return sdk
}

const reopenKey = 'wd.reopenAccount'
function reloadProfile(id, notice) {
  window.WDStore.select(id)
  sessionStorage.setItem(reopenKey, notice)
  location.reload()
}

export function reopenAccount(scene, open) {
  const notice = sessionStorage.getItem(reopenKey)
  if (!notice) return
  sessionStorage.removeItem(reopenKey)
  scene.time.delayedCall(400, () => {
    if (scene._menuActive && !document.querySelector('dialog[open]')) open().status.textContent = notice
  })
}

function reason(error) {
  if (error?.error === 'auth_window_closed') return 'Sign-in cancelled.'
  if (error?.error === 'popup_blocked') return 'Allow pop-ups for this site, then sign in again.'
  if (error?.status === 401) return 'Your session expired. Sign in again.'
  return error?.message || error?.msg || 'Puter is unavailable. Reopen Account to retry.'
}

// The game always writes to the profile chosen at startup. Only a verified
// identity matching that profile can move its data to or from the cloud.
export function cloudControls(panel) {
  const store = window.WDStore
  const box = el(panel.inner, 'div', null, 'wd-cloud')
  const title = el(box, 'h3', 'Cloud saves')
  const text = el(box, 'p', 'Checking sign-in…')
  const actions = row(box)
  const hint = el(box, 'small')
  const status = message => { panel.status.textContent = message }
  let puter, busy = false

  function action(label, task, style) {
    button(actions, label, async () => {
      if (busy) return
      busy = true
      actions.inert = true
      status('')
      try { await task() }
      catch (err) { status(reason(err)) }
      finally {
        busy = false
        actions.inert = false
      }
    }, style)
  }
  function signOut() {
    action('Sign out', async () => {
      await puter.auth.signOut()
      reloadProfile('', 'Guest progress restored. Player saves remain on this device.')
    }, 'cancel')
  }
  function login(message) {
    actions.replaceChildren()
    text.textContent = message
    hint.textContent = 'Sign in or create a Puter account. Your guest progress stays separate.'
    action('Sign in with Puter', async () => {
      await puter.auth.signIn({ attempt_temp_user_creation: false, request_auth: true })
      if (panel.root.open) await connect(true)
    })
    if (store.id || puter.auth.isSignedIn()) signOut()
  }
  async function requireOwner() {
    const player = await identity(puter)
    if (player.id !== store.id) throw Error('Your Puter account changed. Reopen Account before continuing.')
    return player
  }
  function confirm(question, label, run, cancel) {
    text.textContent = question
    actions.replaceChildren()
    action(label, run)
    action('Cancel', cancel, 'cancel')
    actions.firstChild.focus()
  }
  function progress(i, count) { status('Transferring ' + i + ' / ' + count) }

  async function restore(data, message) {
    const { restorePlayer } = await import('./player-save.mjs')
    await requireOwner()
    if (!panel.root.open) return
    // No further edits until both IndexedDB and local progress have settled.
    panel.inner.inert = true
    const close = panel.root.querySelector('header button')
    close.disabled = true
    const cancel = panel.root.oncancel
    panel.root.oncancel = event => event.preventDefault()
    try {
      status('Restoring progress…')
      await restorePlayer(data, store)
      reloadProfile(store.id, message)
    } finally {
      panel.inner.inert = false
      close.disabled = false
      panel.root.oncancel = cancel
    }
  }

  function render(head) {
    const date = head && new Date(head.time).toLocaleString()
    text.textContent = head ? 'Last cloud save • ' + date : 'No cloud save yet.'
    actions.replaceChildren()
    const cancel = () => render(head)
    async function save() {
      status('Preparing save…')
      const { capturePlayer } = await import('./player-save.mjs')
      const data = await capturePlayer(store)
      await requireOwner()
      if (!panel.root.open) return
      const saved = await upload(puter.kv, store.id, data, head, progress)
      render(saved)
      status('Saved to Puter.')
    }
    action('Save to cloud', () => head
      ? confirm('Replace the cloud save from ' + date + ' with this device’s progress?', 'Replace cloud save', save, cancel)
      : save())
    if (head) action('Load cloud save', () => confirm(
      'Replace this player’s progress and levels on this device with the save from ' + date + '?',
      'Restore save', async () => {
        await requireOwner()
        await restore(await downloadSave(puter.kv, store.id, head, progress), 'Loaded your cloud save.')
      }, cancel))
    action('Refresh', connect)
    action('Copy guest progress', () => confirm(
      'Replace this player’s local save with a copy of the guest save? Guest and cloud data will stay unchanged.',
      'Copy to player', async () => {
        const { capturePlayer } = await import('./player-save.mjs')
        await restore(await capturePlayer(store.forPlayer('')), 'Guest progress copied. Use Save to cloud to upload it.')
      }, cancel))
    signOut()
  }
  async function connect(switchPlayer = false) {
    if (!puter.auth.isSignedIn()) return login(store.id ? 'Offline player • sign in to reconnect.' : 'Play on another device with a cloud save.')
    let player
    try { player = await identity(puter) }
    catch (err) { return login(reason(err)) }
    if (!panel.root.open) return
    if (player.id !== store.id) {
      if (switchPlayer) return reloadProfile(player.id, 'Signed in. You can load a backup or copy your guest save.')
      text.textContent = 'Connected as ' + player.name + ' on Puter.'
      actions.replaceChildren()
      action('Open player', () => reloadProfile(player.id, 'Player opened. Choose Load cloud save to restore a backup.'))
      signOut()
      return
    }
    title.textContent = 'Puter • ' + player.name
    text.textContent = 'Checking for a cloud save…'
    hint.textContent = 'Save manually to transfer progress, icons and levels (24 MiB max). Mods and music stay on this device. Signing out keeps a local copy.'
    actions.replaceChildren()
    try { render(await cloudHead(puter.kv, store.id)) }
    catch (err) {
      text.textContent = reason(err)
      action('Refresh', connect)
      signOut()
    }
  }
  loadPuter().then(service => {
    puter = service
    if (panel.root.open) return connect()
  }).catch(err => {
    text.textContent = reason(err)
    if (store.id) action('Return to guest', () => reloadProfile('', 'Using guest progress. Reconnect to sign out of Puter.'))
  })
}
