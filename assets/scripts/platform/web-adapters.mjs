import { enabled } from './items.mjs?v=5'

// Independent browser implementations, selected explicitly by the player.
export const ports = {
  'nwo5.better_editor_trail': ['Better Editor Trail', 'Draw a high-contrast playtest trail and mark jump points in the editor.'],
  'saumondeluxe.rainbow_icon': ['Rainbow icon', 'Cycle the primary and secondary icon colors during play.'],
  'legowiifun.unlisted_objects_in_editor': ['Unlisted objects', 'Expose the hidden secret coin in the Orbs tab.'],
}
export function webAdapter(manifest) {
  if(!Object.hasOwn(ports,manifest.id)) return null
  const [name,description] = ports[manifest.id]
  return { apiVersion:1, id:'web.'+manifest.id, version:'1.0.0', name:name+' (Web)', description, author:'Geometry Web',
    permissions:['geode'],dependencies:[],geode:{id:manifest.id,note:description} }
}
const active = new Set()
function refresh() {
  active.clear()
  for (const entry of enabled()) {
    if (entry.geode && entry.id==='web.'+entry.geode.id) active.add(entry.geode.id)
  }
}
refresh()
window.addEventListener('webdashers:pack', refresh)
export const showUnlisted = () => active.has('legowiifun.unlisted_objects_in_editor')
export const trailEnabled=()=>active.has('nwo5.better_editor_trail')
export function rainbow(scene) {
  const on=active.has('saumondeluxe.rainbow_icon')
  if ((!on && !scene._rainbowOn) || scene._lastRainbowTime===scene.time.now) return
  scene._lastRainbowTime=scene.time.now
  scene._rainbowOn=on
  const hue=(scene.time.now%3300)/3300
  for(const player of [scene._player,scene._player2]){
    if(!player?._applyPlayerTints)continue
    player._rainbow=on?[Phaser.Display.Color.HSLToColor(hue,1,0.55).color,Phaser.Display.Color.HSLToColor((hue+0.32)%1,1,0.55).color]:null
    player._applyPlayerTints()
  }
}
