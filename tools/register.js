// Warm the small decoder and files requested before the first controller
// took over. The level library itself stays on demand.
if ('serviceWorker' in navigator && window.isSecureContext) {
  const firstVisit = !navigator.serviceWorker.controller
  window.wdCacheReady = navigator.serviceWorker.register('./sw.js', {updateViaCache:'none'})
    .then(async () => {
      if (!firstVisit || navigator.connection?.saveData || /2g/.test(navigator.connection?.effectiveType)) return
      const { active } = await navigator.serviceWorker.ready
      for (let i = 0; i < 120 && !window._gameScene?._menuActive; i++)
        await new Promise(resolve => setTimeout(resolve, 100))
      const files = [...new Set(performance.getEntriesByType('resource').map(e => e.name))]
      for (const file of ['codec.js?v=4', 'level-scan.wasm?v=1'])
        files.push(new URL('assets/scripts/platform/' + file, document.baseURI).href)
      const channel = new MessageChannel()
      const ready = new Promise(resolve => { channel.port1.onmessage = () => resolve(true) })
      active.postMessage({type:'warm', files}, [channel.port2])
      return ready
    }).catch(() => false)
}
