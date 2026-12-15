// Serve the Pages client and restrict the companion to its local origin.
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import serve from 'serve-handler'
import { companion } from './server.mjs'

const host = '127.0.0.1'
const origin = 'http://' + host + ':3000'
const folder = resolve(process.env.GD_HOME || 'I:/Steam/steamapps/common/Geometry Dash', 'geode', 'mods')
const web = createServer((request, response) => {
  const path = request.url.split('?')[0]
  const allowed = path === '/' || path === '/index.html' || /^\/(assets|wd_branding)\//.test(path)
  if (
    request.headers.host !== host + ':3000' ||
    !allowed ||
    !['GET', 'HEAD'].includes(request.method) ||
    /\.\.|\\|%(?:25|2e|5c|2f)/i.test(path)
  ) {
    response.writeHead(404).end()
    return
  }
  if (path === '/') request.url = '/index.html' + request.url.slice(1)
  return serve(request, response, { cleanUrls: false, directoryListing: false })
})

web.listen(3000, host, () => {
  const relay = companion(folder, [origin])
  relay.listen(21909, host, () => {
    console.log('WEB DASHERS at ' + origin + ' with the local companion. Press Ctrl+C to stop both.')
  })
})
