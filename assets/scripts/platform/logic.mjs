// Group actions are queued through the same bounded scheduler as Spawn.
// Keep only values in the checkpoint so no Phaser objects are cloned.
export const logicFields = {
  1912:{10:'Chance for first group (%)',71:'Second group'},
  1915:{344:'Enter channel'}, 1931:{},
  2067:{71:'Center group',150:'Scale X',151:'Scale Y',153:'Divide X',154:'Divide Y'},
  2068:{152:'Groups and weights (ID.weight.ID.weight)'},
  2899:{162:'Hide player 1',163:'Hide player 2'},
  3607:{435:'Groups and repetitions (ID.count.ID.count)'},
  3614:{80:'Timer ID',467:'Start time',470:'Speed',471:'Start paused',473:'Stop time',474:'Stop at time'},
  3615:{80:'Timer ID',473:'Target time'},3617:{80:'Timer ID',472:'Action'},
  3619:{80:'Item 1',95:'Item 2',476:'Type 1',477:'Type 2',478:'Output type',479:'Modifier',480:'Assignment',481:'Operator 1',482:'Operator 2'},
  3620:{80:'Item 1',95:'Item 2',71:'False group',476:'Type 1',477:'Type 2',479:'Modifier 1',480:'Operator 1',481:'Operator 2',482:'Comparison',483:'Modifier 2',484:'Tolerance'},
}
const id=v=>Number.isInteger(+v)&&+v>0&&+v<=999999?+v:0
function pairList(raw) {
  const values=String(raw||'').split('.').slice(0,1024)
  const pairs=[]
  for(let n=0;n+1<values.length;n+=2){
    const group=id(values[n]),count=id(values[n+1])
    if(group && count)pairs.push([group,count])
  }
  return pairs
}
function fire(level,group) {
  if(id(group)) level._queueSpawnTrigger({targetGroup:+group,delay:0})
}
function math(a,op,b) {
  const v=op===1?a+b:op===2?a-b:op===3?a*b:op===4?(b?a/b:0):b
  return Number.isFinite(v)?v:0
}
function get(level,state,type,key){
  if(type===2)return state.timers?.[key]?.value||0
  if(type===3)return +level._scene._points||0
  if(type===4)return state.elapsed||0
  if(type===5)return +level._scene._attempts||0
  return level._itemCounts?.[key]||0
}
function timer(state,key) {
  state.timers??={}
  return state.timers[key]??={value:0,paused:true,rate:1}
}
export function logic(level,trigger,state) {
  const {effectId:kind,raw:r}=trigger
  const target=id(r[51]), key=id(r[80])
  switch(kind){
    case 1912:
      return fire(level,Math.random()*100<Number(r[10]??50)?target:r[71])
    case 1915:
      level._activeEnterEffect=0
      level._activeExitEffect=0
      return
    case 2067: {
      if(!target)return
      state.scales??={}
      const current=state.scales[target]||{x:1,y:1}
      const x=Math.min(100,Math.max(.001,Number(r[150])||1))
      const y=Math.min(100,Math.max(.001,Number(r[151])||1))
      const center=id(r[71])||target
      state.scales[target]={cx:level._getGroupCenter(center).cx,cy:level._getGroupCenter(center).cy,
        x:current.x,y:current.y,startX:current.x,startY:current.y,
        toX:Math.min(200,current.x*(+r[153]?1/x:x)),toY:Math.min(200,current.y*(+r[154]?1/y:y)),
        duration:Math.max(0,+r[10]||0),time:0,easing:+r[30],rate:+r[85]||2}
      return
    }
    case 2068:
    case 3607: {
      const pairs=pairList(r[kind===2068?152:435])
      const count=pairs.reduce((sum,pair)=>sum+pair[1],0)
      if(!count)return
      state.positions??={}
      let index
      if(kind===2068)index=Math.random()*count
      else {
        index=state.positions[trigger.uid]||0
        state.positions[trigger.uid]=(index+1)%count
      }
      for(const [group,n] of pairs){
        if(index<n)return fire(level,group)
        index-=n
      }
      return
    }
    case 2899:
      if(+r[162]) state.hide1=+r[162]===1
      if(+r[163]) state.hide2=+r[163]===1
      return
    case 3614: {
      if(!key)return
      const clock=timer(state,key)
      if(+r[468] && !clock.paused)return
      Object.assign(clock,{value:+r[467]||0,rate:Number(r[470]??1),paused:!!+r[471],end:+r[474]?+r[473]||0:null,target})
      return
    }
    case 3615:
      if(key&&target)(state.timeEvents??={})[trigger.uid]={key,target,time:+r[473]||0}
      return
    case 3617: {
      const clock=timer(state,key)
      clock.paused=+r[472]!==2
      if(!+r[472])clock.value=0
      return
    }
    case 3619:
    case 3620: {
      const a=get(level,state,+r[476],key),b=get(level,state,+r[477],id(r[95]))
      if(kind===3620){
        const left=math(a,+r[480]||3,Number(r[479]??1)),right=math(b,+r[481]||3,Number(r[483]??1))
        const same=Math.abs(left-right)<=Math.abs(+r[484]||0)
        const ok=[same,left>right,left>=right,left<right,left<=right,!same][+r[482]||0]
        return fire(level,ok?target:r[71])
      }
      if(!target)return
      const v=math(math(a,+r[481]||1,b),+r[482]||3,Number(r[479]??1))
      const result=math(get(level,state,+r[478],target),+r[480],v)
      if(+r[478]===2)timer(state,target).value=result
      else {
        level._itemCounts[target]=Math.trunc(result)
        level._checkCountTriggers(target,level._scene._colorManager)
      }
    }
  }
}
export function groupScale(level,ids) {
  let combined
  for (const key of ids) {
    const scale=level._wdEffects.scales[key]
    if(!scale)continue
    if(!combined)combined={...scale}
    else {combined.x*=scale.x;combined.y*=scale.y}
  }
  return combined
}
export function ease(step,t) {
  return step.easing && typeof Easing!=='undefined'? Easing.sample(step.easing,step.rate,t) : t
}
export function stepLogic(level,state,dt,force) {
  if(state.scales) {
    const changed=new Set()
    for(const k in state.scales){
      const scale=state.scales[k]
      if(scale.done&&!force)continue
      scale.time+=dt
      const t=scale.duration?Math.min(1,scale.time/scale.duration):1
      scale.done=t===1
      const f=ease(scale,t)
      scale.x=scale.startX+(scale.toX-scale.startX)*f
      scale.y=scale.startY+(scale.toY-scale.startY)*f
      changed.add(+k)
    }
    if(changed.size)level._applyGroupTransforms(changed)
  }
  if(dt<=0)return
  state.elapsed=(state.elapsed||0)+dt
  for(const key in state.timers){
    const clock=state.timers[key]
    if(clock.paused)continue
    const prev=clock.value
    const crossed=value=>clock.rate>=0?prev<=value && clock.value>=value:prev>=value && clock.value<=value
    clock.value+=dt*clock.rate
    if(clock.end!=null&&crossed(clock.end)){
      clock.value=clock.end
      clock.paused=true
      fire(level,clock.target)
    }
    for(const uid in state.timeEvents){
      const event=state.timeEvents[uid]
      if(event.key===+key && crossed(event.time)){
        delete state.timeEvents[uid]
        fire(level,event.target)
      }
    }
  }
}
