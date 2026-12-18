// Group actions are queued through the same bounded scheduler as Spawn.
// Keep only values in the checkpoint so no Phaser objects are cloned.
export const logicFields = {
  1912:{10:'Chance for first group (%)',71:'Second group'},
  1915:{344:'Enter channel'}, 1931:{},
  2067:{71:'Center group',150:'Scale X',151:'Scale Y',153:'Divide X',154:'Divide Y'},
  2068:{152:'Groups and weights (ID.weight.ID.weight)'},
  2899:{162:'Hide player 1',163:'Hide player 2'},
  3607:{435:'Groups and repetitions (ID.count.ID.count)',436:'End mode (0 stop, 1 loop, 2 last)',437:'Minimum interval (s)',438:'Reset after (s)',439:'Reset one step at a time'},
  3614:{80:'Timer ID',467:'Start time',468:'Keep current value',469:'Ignore time warp',470:'Speed',471:'Start paused',473:'Stop time',474:'Stop at time',534:'Control ID'},
  3615:{80:'Timer ID',473:'Target time',534:'Control ID'},3617:{80:'Timer ID',472:'Action (1 pause, 2 resume)'},
  3619:{51:'Output ID',80:'Item 1',95:'Item 2',476:'Type 1',477:'Type 2',478:'Output type',479:'Modifier',480:'Assignment',481:'Operator 1',482:'Operator 2',
    485:'Round expression (1 nearest, 2 floor, 3 ceil)',486:'Round result',578:'Expression sign (1 absolute, 2 negate)',579:'Result sign'},
  3620:{80:'Item 1',95:'Item 2',51:'True group',71:'False group',476:'Type 1',477:'Type 2',479:'Modifier 1',480:'Operator 1',481:'Operator 2',482:'Comparison (0 =, 1 >, 2 ≥, 3 <, 4 ≤, 5 ≠)',483:'Modifier 2',484:'Tolerance',
    485:'Round left (1 nearest, 2 floor, 3 ceil)',486:'Round right',578:'Left sign (1 absolute, 2 negate)',579:'Right sign'},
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
function fire(level,group,inheritedRemap) {
  if(id(group)) level._queueSpawnTrigger({targetGroup:+group,delay:0,inheritedRemap})
}
function math(a,op,b) {
  const v=op===1?a+b:op===2?a-b:op===3?a*b:op===4?(b?a/b:0):b
  return Number.isFinite(v)?v:0
}
function get(level,state,type,key){
  if(type===2)return state.timers?.[key]?.value||0
  if(type===3)return state.points??(+level._scene._points||0)
  if(type===4)return level._scene._playTime??state.elapsed??0
  if(type===5)return level._scene._levelAttempts??level._scene._attempts??0
  return level._itemCounts?.[key]||0
}
function transform(v,round,sign){
  if(!Number.isFinite(v))return 0
  if(+round===1)v=Math.sign(v)*Math.round(Math.abs(v))
  if(+round===2)v=Math.floor(v)
  if(+round===3)v=Math.ceil(v)
  return +sign===1?Math.abs(v):+sign===2?-v:v
}
function timerSource(trigger){
  return {groups:trigger.groups||[],controlId:trigger.controlId||0,blocked:false,inheritedRemap:trigger.inheritedRemap}
}
// Stop is independent of the timer's own Time Control pause flag.
function controlTimers(target,byControl,action){
  const state=this._wdEffects
  if(!state)return
  function control(table){
    for(const k in table){
      const clock=table[k]
      if(byControl?clock.controlId!==target:!clock.groups?.includes(target))continue
      if(!action)delete table[k]
      else clock.blocked=+action===1
    }
  }
  control(state.timers)
  for(const key in state.timeEvents)control(state.timeEvents[key])
}
function crossed(before,after,threshold){
  // A countdown can finish a few ulps above zero even with compensated sums.
  const epsilon=Number.EPSILON*8*Math.max(1,Math.abs(before),Math.abs(threshold))
  return after>before
    ? before<threshold && after>=threshold-epsilon
    : after<before && before>threshold && after<=threshold+epsilon
}
function collectEvents(state,key,before,after,delta,queue){
  const events=state.timeEvents?.[key]
  if(!events||before===after)return queue
  for(const uid in events){
    const event=events[uid]
    if(event.blocked||!crossed(before,after,event.time))continue
    delete events[uid]
    queue??=[]
    queue.push({at:(event.time-before)/delta,event})
  }
  return queue
}
function dispatch(level,queue){
  if(!queue)return
  queue.sort((a,b)=>a.at-b.at)
  for(const {event} of queue)fire(level,event.target,event.inheritedRemap)
}
function checkTimeEvents(level,state,key,before,after){
  dispatch(level,collectEvents(state,key,before,after,after-before))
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
        const uid=trigger.uid, now=state.elapsed||0
        const previous=(state.sequenceTimes??={})[uid]
        index=state.positions[uid]||0
        if(previous!=null){
          const gap=now-previous
          if(gap+1e-9<+r[437])return
          if(+r[438]>0&&gap>=+r[438]){
            index=+r[439]?Math.max(0,index-Math.floor(gap/+r[438])):0
          }
        }
        if(index>=count)return
        const mode=+r[436]||0
        state.sequenceTimes[uid]=now
        state.positions[uid]=mode===1?(index+1)%count:Math.min(index+1,mode===2?count-1:count)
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
      const old=state.timers?.[key]
      const clock=timer(state,key)
      const before=clock.value
      const rate=Number(r[470]??1)
      Object.assign(clock,timerSource(trigger),{value:old&&+r[468]?before:+r[467]||0,carry:0,
        rate:Number.isFinite(rate)?rate:1,ignoreWarp:!!+r[469],paused:!!+r[471],end:+r[474]?+r[473]||0:null,target})
      checkTimeEvents(level,state,key,before,clock.value)
      return
    }
    case 3615: {
      if(!key||!target)return
      const time=+r[473]||0,clock=state.timers?.[key]
      // Index by timer as well as UID. Two spawned copies of the same
      // listener can target separate remapped timers concurrently.
      const events=(state.timeEvents??={})[key]??={}
      if(clock&&((clock.rate>0&&time>0&&clock.value>=time)||(clock.rate<0&&time<0&&clock.value<=time))){
        delete events[trigger.uid]
        return fire(level,target,trigger.inheritedRemap)
      }
      events[trigger.uid]={...timerSource(trigger),key,target,time}
      return
    }
    case 3617: {
      const clock=state.timers?.[key]
      if(!clock)return
      clock.paused=+r[472]!==2
      return
    }
    case 3619:
    case 3620: {
      const second=id(r[95]),typeA=+r[476]||0,typeB=+r[477]||0
      // Legacy projects omit type for ordinary item IDs. A missing operand
      // with no ID is a literal modifier (e.g. The Sewers' 28 coin check).
      const hasA=!!(typeA||key),hasB=!!(typeB||second)
      const a=get(level,state,typeA,key),b=get(level,state,typeB,second)
      const first=v=>transform(v,r[485],r[578])
      const last=v=>transform(v,r[486],r[579])
      if(kind===3620){
        const leftMod=Number(r[479]??(hasA?1:0)),rightMod=Number(r[483]??(hasB?1:0))
        const left=first(hasA?math(a,+r[480]||3,leftMod):leftMod)
        const right=last(hasB?math(b,+r[481]||3,rightMod):rightMod)
        const d=left-right,tol=Math.abs(+r[484]||0),same=Math.abs(d)<=tol
        const ok=[same,d>-tol,d>=-tol,d<tol,d<=tol,!same][+r[482]||0]
        return fire(level,ok?target:r[71])
      }
      const output=+r[478]||1
      if((!target&&output!==3)||output>3)return
      const mod=Number(r[479]??1)
      const pair=hasA&&hasB?math(a,+r[481]||1,b):hasA?a:b
      const v=first(hasA||hasB?math(pair,+r[482]||3,mod):mod)
      const result=last(math(get(level,state,output,target),+r[480],v))
      if(output===2){
        const clock=timer(state,target),before=clock.value
        clock.value=Math.max(-9999999,Math.min(9999999,result))
        clock.carry=0
        checkTimeEvents(level,state,target,before,clock.value)
      }else {
        const whole=Math.max(-2147483648,Math.min(2147483647,Math.trunc(result)))
        if(output===3){state.points=whole;return}
        level._itemCounts[target]=whole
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
  if((state.timers||state.timeEvents)&&!level._wdTimerControl)level._wdTimerControl=controlTimers
  if(state.scales) {
    let changed
    for(const k in state.scales){
      const scale=state.scales[k]
      if(scale.done&&!force)continue
      scale.time+=dt
      const t=scale.duration?Math.min(1,scale.time/scale.duration):1
      scale.done=t===1
      const f=ease(scale,t)
      scale.x=scale.startX+(scale.toX-scale.startX)*f
      scale.y=scale.startY+(scale.toY-scale.startY)*f
      changed??=new Set()
      changed.add(+k)
    }
    if(changed)level._applyGroupTransforms(changed)
  }
  if(dt<=0)return
  state.elapsed=(state.elapsed||0)+dt
  let queue
  for(const key in state.timers){
    const clock=state.timers[key]
    if(clock.paused||clock.blocked||!clock.rate)continue
    const prev=clock.value
    // Preserve sub-frame fractions in checkpoints and across rate changes.
    const delta=dt*clock.rate/(clock.ignoreWarp&&level._timeWarp>0?level._timeWarp:1)
    const increment=delta-(clock.carry||0)
    clock.value=prev+increment
    clock.carry=(clock.value-prev)-increment
    const stopped=clock.end!=null&&crossed(prev,clock.value,clock.end)
    if(stopped){
      clock.value=clock.end
      clock.carry=0
      clock.paused=true
    }
    // Only compare thresholds up to the stop. Order all clocks by the
    // fraction of this frame at which each crossing actually occurred.
    queue=collectEvents(state,key,prev,clock.value,delta,queue)
    if(stopped&&clock.target)(queue??=[]).push({at:(clock.end-prev)/delta,event:clock})
  }
  dispatch(level,queue)
}
