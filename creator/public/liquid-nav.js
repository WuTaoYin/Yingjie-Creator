/* Continuous glass selection for the shared workbench navigation. */
(() => {
  'use strict';
  const PAD = 14;
  const EDGE_COLORS = {idle:[54/255,54/255,54/255],working:[37/255,99/255,235/255],completed:[113/255,113/255,122/255],error:[220/255,38/255,38/255]};
  const VERT = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
  const FRAG = `precision highp float;
uniform vec2 uSize;uniform float uDpr;uniform float uTime;uniform vec4 uPill;
uniform vec3 uHead;uniform vec3 uTail;uniform float uCy;uniform vec4 uSat[4];uniform vec4 uRip[6];
uniform vec3 uMouse;uniform float uAmbient;uniform vec3 uEdge;uniform float uStatus;uniform vec4 uIdleEdge;uniform float uVert;
float sdBox(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
float sdGlass(vec2 p,vec3 B){p-=vec2(B.x,uCy);p.x=max(abs(p.x)-B.y,0.);return length(p)-B.z;}
float smin(float a,float b,float k){float h=clamp(.5+.5*(b-a)/k,0.,1.);return mix(b,a,h)-k*h*(1.-h);}
float water(vec2 p){float a=sdGlass(p,uHead),b=sdGlass(p,uTail);float d=mix(min(a,b),smin(a,b,8.),smoothstep(0.,10.,abs(uHead.x-uTail.x)));for(int i=0;i<4;i++){if(uSat[i].z>.1)d=smin(d,length(p-uSat[i].xy)-uSat[i].z,6.);}return d;}
float pillD(vec2 p){vec2 h=uPill.zw*.5;return sdBox(p-uPill.xy-h,h,h.y);}
float lens(float d,float w){float t=clamp(-d/w,0.,1.);return sqrt(1.-(1.-t)*(1.-t));}
float wave(vec2 p){float w=0.;for(int i=0;i<6;i++){vec4 r=uRip[i];if(r.w>0.){float x=length(p-r.xy)-r.z*240.;w+=r.w*exp(-r.z*1.7)*sin(x*.3)*exp(-x*x/700.);}}vec2 m=p-uMouse.xy;w+=uMouse.z*3.6*exp(-dot(m,m)/1000.);w+=uAmbient*(sin(p.x*.05+uTime*1.2)*.45+sin(p.x*.13-uTime*.85+p.y*.2)*.25);return w;}
float H(vec2 p){float dp=pillD(p);return lens(water(p),11.)*7.5+wave(p)*smoothstep(0.,7.,-dp);}
float caus(vec2 p,float t){vec2 q=p;float c=0.;for(int i=0;i<3;i++){q+=vec2(sin(q.y*1.1+t),cos(q.x*1.3-t*.7))*.6;c+=1./(1.+16.*abs(sin(q.x)*sin(q.y)));}return c/3.;}
void main(){
  vec2 p=vec2(gl_FragCoord.x/uDpr,(uSize.y*uDpr-gl_FragCoord.y)/uDpr);
  if(uVert>.5)p=p.yx;
  float dp=pillD(p),dd=water(p),h0=H(p);
  vec3 n=normalize(vec3(h0-H(p+vec2(1.,0.)),h0-H(p+vec2(0.,1.)),1.));
  vec3 V=vec3(0.,0.,1.);
  float spec=pow(max(dot(reflect(-normalize(vec3(-.45,-.8,.85)),n),V),0.),70.);
  float spec2=pow(max(dot(reflect(-normalize(vec3(.6,.75,.7)),n),V),0.),22.)*.3;
  float fres=clamp((1.-n.z)*4.,0.,1.);
  vec3 irid=mix(vec3(.66,.72,.80),vec3(.94,.97,1.),pow(fres,.8));
  float pm=1.-smoothstep(-1.,1.,dp);
  float dm=(1.-smoothstep(-1.,1.,dd))*(1.-smoothstep(-2.,1.,dp));
  float sh=(1.-smoothstep(-9.,9.,water(p-vec2(0.,5.))))*(1.-dm)*pm*.075;
  vec3 c=vec3(.12,.13,.15)*sh;float a=sh;
  // The header has no enclosing glass track; keep the moving selection only.
  float pa=0.;
  c=mix(vec3(.9),irid,.5*fres)*pa+c*(1.-pa);a=pa+a*(1.-pa);
  float th=lens(dd,11.);
  float cs=caus((p+n.xy*th*18.)*.085,uTime*.9);
  float rim=dm*(1.-smoothstep(0.,8.,-dd));
  float cres=dm*smoothstep(.12,.55,dot(n.xy,normalize(vec2(.55,.85))))*smoothstep(0.,3.,-dd);
  float body=.5+.5*clamp(-n.y*3.,-1.,1.);
  vec3 idleBase=mix(vec3(.86,.88,.91),vec3(.96),body*.35);
  float da=dm*(.018+.018*body);
#ifdef PRODUCT_NAV_GLASS
  vec3 dc=idleBase;
#else
  vec3 dc=mix(idleBase,vec3(.96),uStatus);
#endif
  float la=rim*.24;vec3 lc=mix(mix(vec3(.62,.65,.69),irid,.96),uEdge,.78*uStatus);dc=lc*la+dc*da*(1.-la);da=la+da*(1.-la);
  float crestAlpha=clamp(cres*.64+smoothstep(.35,.75,cs)*.32*th*dm,0.,.55);
  la=crestAlpha;vec3 crest=mix(mix(vec3(.98),irid,.96),uEdge,.32*uStatus);dc=crest*la+dc*(1.-la);da=la+da*(1.-la);
  la=clamp(dm*(spec*.34+spec2*.18),0.,.18);dc=vec3(1.)*la+dc*(1.-la);da=la+da*(1.-la);
  la=dm*smoothstep(-2.,0.,dd)*.82;vec3 glassTone=mix(mix(vec3(1.),irid,.99),uEdge,.88*uStatus);dc=glassTone*la+dc*(1.-la);da=la+da*(1.-la);
  // A narrow idle outline leaves the glass center transparent.
  float idleRim=dm*(1.-smoothstep(0.,2.2,-dd))*(1.-uStatus)*uIdleEdge.a;
  dc=uIdleEdge.rgb*idleRim+dc*(1.-idleRim);da=idleRim+da*(1.-idleRim);
  c=dc+c*(1.-da);a=da+a*(1.-da);
  float glow=exp(-max(dd,0.)/3.)*(1.-dm)*pm*.2*uStatus;
  c+=uEdge*glow*(1.-a);a+=glow*(1.-a);
  gl_FragColor=vec4(c,a);
}`;
  const compile = (gl, type, source) => { const shader=gl.createShader(type);if(!shader)return null;gl.shaderSource(shader,source);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){gl.deleteShader(shader);return null;}return shader; };
  const ensureRefractionFilter = nav => {
    if (!document.getElementById('ui-liquid-refract')) {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('class', 'ui-liquid-defs');
      svg.setAttribute('width', '0');
      svg.setAttribute('height', '0');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
      const filter = document.createElementNS(ns, 'filter');
      filter.setAttribute('id', 'ui-liquid-refract');
      filter.setAttribute('x', '0');
      filter.setAttribute('y', '0');
      filter.setAttribute('width', '100%');
      filter.setAttribute('height', '100%');
      filter.setAttribute('color-interpolation-filters', 'sRGB');
      const turbulence = document.createElementNS(ns, 'feTurbulence');
      turbulence.setAttribute('type', 'fractalNoise');
      turbulence.setAttribute('baseFrequency', '0.006 0.02');
      turbulence.setAttribute('numOctaves', '2');
      turbulence.setAttribute('seed', '7');
      turbulence.setAttribute('result', 'noise');
      const blur = document.createElementNS(ns, 'feGaussianBlur');
      blur.setAttribute('in', 'noise');
      blur.setAttribute('stdDeviation', '2');
      blur.setAttribute('result', 'soft');
      const displacement = document.createElementNS(ns, 'feDisplacementMap');
      displacement.setAttribute('in', 'SourceGraphic');
      displacement.setAttribute('in2', 'soft');
      displacement.setAttribute('scale', '60');
      displacement.setAttribute('xChannelSelector', 'R');
      displacement.setAttribute('yChannelSelector', 'G');
      filter.append(turbulence, blur, displacement);
      svg.append(filter);
      nav.append(svg);
    }
    const supported = typeof CSS !== 'undefined' && (
      CSS.supports('backdrop-filter', 'url(#ui-liquid-refract)') ||
      CSS.supports('-webkit-backdrop-filter', 'url(#ui-liquid-refract)')
    );
    const glass = nav.querySelector('.ui-nav-glass');
    if (glass) glass.dataset.refract = supported ? 'on' : 'off';
    return supported;
  };
  window.__workbenchLiquidMount = (nav, fallback) => {
    ensureRefractionFilter(nav);
    const primaryAppearance = nav.classList.contains('ui-primary-nav') || nav.dataset.liquidAppearance === 'primary';
    const exploreFilters = nav.classList.contains('explore-tabs');
    const fluidSteps = nav.dataset.liquidMotion === 'fluid';
    const quietSteps = nav.dataset.liquidMotion === 'single';
    const singleCapsule = primaryAppearance || quietSteps;
    let fallbackMotion;
    let previousActive;
    const navStyle = getComputedStyle(nav);
    const idleRgb = navStyle.getPropertyValue('--ui-nav-idle-rgb').trim().split(/[\s,]+/).map(Number);
    const idleColor = primaryAppearance && idleRgb.length === 3 && idleRgb.every(Number.isFinite)
      ? idleRgb.map(channel => channel / 255)
      : EDGE_COLORS.idle;
    const idleStrength = primaryAppearance
      ? Math.max(0, Math.min(1, parseFloat(navStyle.getPropertyValue('--ui-nav-idle-strength')) || 0))
      : 0;
    const fragmentSource = primaryAppearance ? '#define PRODUCT_NAV_GLASS\n' + FRAG : FRAG;
    const scrollTarget=nav.querySelector('.ui-primary-scroll')||nav;
    const canvas=document.createElement('canvas');canvas.className='ui-liquid-water';canvas.setAttribute('aria-hidden','true');nav.insertBefore(canvas,nav.firstChild);
    const state={a:{x:0,v:0},b:{x:0,v:0},lead:0,lagFrom:0,target:0,q:0,r:20,cy:0,width:0,height:0,vertical:nav.dataset.liquidAxis==='vertical',ready:false,needsMeasure:false,selectionState:'idle',edgeColor:[...EDGE_COLORS.idle],edgeStrength:0,colorFrom:[...EDGE_COLORS.idle],strengthFrom:0,targetEdge:EDGE_COLORS.idle,targetStrength:0,colorElapsed:.42,colorMoving:false,moving:false,split:false,sats:[],rips:[],mouse:{x:0,y:0,s:0,on:false},raf:0,last:0,time:0,frameCount:0,visible:!document.hidden,reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,gl:null,program:null,buffer:null};
    state.edgeColor = [...idleColor];
    state.edgeStrength = idleStrength;
    state.targetEdge = idleColor;
    state.targetStrength = idleStrength;
    const idleEdge = new Float32Array([
      ...EDGE_COLORS.idle,
      primaryAppearance ? 0 : Math.max(0, Math.min(1, parseFloat(navStyle.getPropertyValue('--ui-idle-edge-strength')) || 0)),
    ]);
    const waterSats=new Float32Array(16),waterRips=new Float32Array(24);
    const gl=canvas.getContext('webgl',{alpha:true,antialias:false,premultipliedAlpha:true,preserveDrawingBuffer:false});
    let uniforms={};
    if(gl){const vs=compile(gl,gl.VERTEX_SHADER,VERT),fs=compile(gl,gl.FRAGMENT_SHADER,fragmentSource),program=gl.createProgram();if(vs&&fs&&program){gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);if(gl.getProgramParameter(program,gl.LINK_STATUS)){state.gl=gl;state.program=program;gl.useProgram(program);const buffer=gl.createBuffer();state.buffer=buffer;gl.bindBuffer(gl.ARRAY_BUFFER,buffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);const loc=gl.getAttribLocation(program,'a');gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,2,gl.FLOAT,false,0,0);for(const name of ['uSize','uDpr','uTime','uPill','uHead','uTail','uCy','uSat[0]','uRip[0]','uMouse','uAmbient','uEdge','uStatus','uIdleEdge','uVert'])uniforms[name]=gl.getUniformLocation(program,name);}else gl.deleteProgram(program);}}
    const waterOn=!!state.gl&&nav.dataset.water!=='off';nav.dataset.water=waterOn?'on':'off';
    const measureNow=()=>{
      const w=nav.offsetWidth,h=nav.offsetHeight;
      if(!w||!h)return;
      state.width=w;state.height=h;
      const ratio=Math.min(devicePixelRatio||1,2),cw=Math.round((w+PAD*2)*ratio),ch=Math.round((h+PAD*2)*ratio);
      if(canvas.width!==cw||canvas.height!==ch){canvas.width=cw;canvas.height=ch;canvas.style.width=(w+PAD*2)+'px';canvas.style.height=(h+PAD*2)+'px';}
      const active=nav.querySelector('[aria-current="page"], [aria-current="step"], [role="tab"][aria-selected="true"], :is(.image-agent-modes, .explore-tabs) > button[aria-pressed="true"]');
      if(!active)return;
      const selectionChanged = active !== previousActive;
      previousActive = active;
      const selectionState=Object.hasOwn(EDGE_COLORS,active.dataset.navState)?active.dataset.navState:'idle';
      if(state.selectionState!==selectionState){
        state.colorFrom=[...state.edgeColor];state.strengthFrom=state.edgeStrength;
        state.selectionState = selectionState;
        state.targetEdge = selectionState === 'idle' ? idleColor : EDGE_COLORS[selectionState];
        state.targetStrength = selectionState === 'idle' ? idleStrength : 1;
        state.colorElapsed = 0;
        state.colorMoving = true;
      }
      if(nav.dataset.selectionState!==state.selectionState)nav.dataset.selectionState=state.selectionState;
      const nr=nav.getBoundingClientRect(),ar=active.getBoundingClientRect();
      if (exploreFilters && !waterOn && fallback) {
        fallback.style.width = `${ar.width}px`;
        fallback.style.height = `${ar.height}px`;
        fallback.style.transform = `translate(${ar.left - nr.left}px, ${ar.top - nr.top}px)`;
        fallback.hidden = false;
      }
      const target=(state.vertical?ar.top-nr.top+ar.height/2:ar.left-nr.left+ar.width/2)+PAD,q=Math.max(0,(state.vertical?ar.height-ar.width:ar.width-ar.height)/2),r=(state.vertical?ar.width:ar.height)/2;
      state.cy=(state.vertical?w:h)/2+PAD;state.q=q;state.r=r;
      if(!state.ready){state.a.x=state.b.x=target;state.target=target;state.ready=true;}
      else if (Math.abs(target - state.target) > .5) {
        state.lead = Math.abs(target - state.a.x) <= Math.abs(target - state.b.x) ? 0 : 1;
        state.lagFrom = performance.now() + (fluidSteps ? 35 : 70);
        state.moving = true;
        state.split = false;
        state.sats = [];
        if (selectionChanged && fluidSteps && !waterOn && !state.reduced && fallback?.animate) {
          fallbackMotion?.cancel();
          fallbackMotion = fallback.animate([
            { scale: '1 1', offset: 0 },
            { scale: '1.25 .83', offset: .28 },
            { scale: '.97 1.04', offset: .73 },
            { scale: '1 1', offset: 1 },
          ], { duration: 470, easing: 'cubic-bezier(.22,.65,.36,1)' });
        }
      }
      state.target=target;
    };
    const draw=()=>{if(!state.gl||!state.ready)return;const g=state.gl,s=state;g.viewport(0,0,canvas.width,canvas.height);g.useProgram(s.program);g.bindBuffer(g.ARRAY_BUFFER,s.buffer);g.uniform2f(uniforms.uSize,s.width+PAD*2,s.height+PAD*2);g.uniform1f(uniforms.uDpr,Math.min(devicePixelRatio||1,2));g.uniform1f(uniforms.uTime,s.time);g.uniform4f(uniforms.uPill,PAD,PAD,s.vertical?s.height:s.width,s.vertical?s.width:s.height);g.uniform1f(uniforms.uVert,s.vertical?1:0);const thin=Math.min(Math.abs(s.a.x-s.b.x)/(2*(s.q+s.r)||1),1),r=s.r*(1-.3*thin),q=s.q*(1-.25*thin);const reverse=fluidSteps&&s.lead===1;g.uniform3f(uniforms.uHead,reverse?s.b.x:s.a.x,q,r);g.uniform3f(uniforms.uTail,reverse?s.a.x:s.b.x,s.q*(1-.8*thin),s.r*(1-.5*thin));g.uniform1f(uniforms.uCy,s.cy);waterSats.fill(0);for(let i=0;i<Math.min(s.sats.length,4);i++){const d=s.sats[i],j=i*4;waterSats[j]=d.x;waterSats[j+1]=d.y;waterSats[j+2]=d.r;}g.uniform4fv(uniforms['uSat[0]'],waterSats);waterRips.fill(0);const firstRip=Math.max(0,s.rips.length-6);for(let i=firstRip;i<s.rips.length;i++){const p=s.rips[i],j=(i-firstRip)*4;waterRips[j]=p.x;waterRips[j+1]=p.y;waterRips[j+2]=p.age;waterRips[j+3]=p.amp;}g.uniform4fv(uniforms['uRip[0]'],waterRips);g.uniform3f(uniforms.uMouse,s.mouse.x,s.mouse.y,s.mouse.s);g.uniform1f(uniforms.uAmbient,s.reduced||quietSteps?0:1);g.uniform3fv(uniforms.uEdge,s.edgeColor);g.uniform1f(uniforms.uStatus,s.edgeStrength);g.uniform4fv(uniforms.uIdleEdge,idleEdge);g.clearColor(0,0,0,0);g.clear(g.COLOR_BUFFER_BIT);g.drawArrays(g.TRIANGLES,0,3);s.frameCount++;};
    const addRipple=(x,y,amp)=>{if(!state.reduced&&!quietSteps)state.rips.push({x,y,age:0,amp});};
    const tick=now=>{
      state.raf=0;
      if(!state.visible)return;
      if(state.needsMeasure){state.needsMeasure=false;measureNow();}
      if(!state.ready)return;
      const dt=Math.min((now-state.last)/1000||1/60,1/30);
      state.last=now;state.time+=dt;
      if(state.reduced){
        // reduced-motion 下不再把胶囊瞬移到目标（那样“可回弹”就没了）。位移是功能性反馈，
        // 保留弹簧；只关掉液态拉丝/水滴/环境波这些装饰，胶囊按单胶囊跟随。
        const rLead=state.lead===0?state.a:state.b;
        const rLo=PAD+state.r,rHi=PAD+(state.vertical?state.height:state.width)-state.r;
        rLead.v+=(210*(state.target-rLead.x)-25*rLead.v)*dt;
        rLead.x+=rLead.v*dt;
        if(rLead.x<rLo||rLead.x>rHi){rLead.x=Math.max(rLo,Math.min(rHi,rLead.x));rLead.v*=-.25;}
        state.a.x=state.b.x=rLead.x;state.a.v=state.b.v=rLead.v;
        state.sats=[];state.split=false;
        state.moving=Math.abs(state.target-rLead.x)>.5||Math.abs(rLead.v)>4;
        if(!state.moving){state.a.x=state.b.x=state.target;state.a.v=state.b.v=0;}
      }
      else {
        const lead=state.lead===0?state.a:state.b;
        const trail=state.lead===0?state.b:state.a;
        const lo=PAD+state.r,hi=PAD+(state.vertical?state.height:state.width)-state.r;
        const clampX=point=>{if(point.x<lo||point.x>hi){point.x=Math.max(lo,Math.min(hi,point.x));point.v*=-.25;}};
        lead.v+=(210*(state.target-lead.x)-25*lead.v)*dt;
        lead.x+=lead.v*dt;
        clampX(lead);
        if (fluidSteps) {
          if (now >= state.lagFrom) {
            trail.v += (190 * (lead.x - trail.x) - 24 * trail.v) * dt;
            trail.x += trail.v * dt;
          }
          // The two lobes must keep overlapping, even on a jump across several steps.
          const stretchLimit = Math.min(44, (state.q + state.r) * .82);
          const separation = lead.x - trail.x;
          if (Math.abs(separation) > stretchLimit) {
            trail.x = lead.x - Math.sign(separation) * stretchLimit;
            trail.v = lead.v;
          }
          clampX(trail);
        } else if (singleCapsule) {
          trail.x = lead.x;
          trail.v = lead.v;
        } else if(now>=state.lagFrom){
          trail.v+=(145*(lead.x-trail.x)-21*trail.v)*dt;
          trail.x+=trail.v*dt;
          clampX(trail);
        }
        state.sats=[];state.split=false;
        const settled=Math.abs(state.target-lead.x)<.5&&Math.abs(lead.v)<4&&Math.abs(lead.x-trail.x)<.5&&Math.abs(trail.v)<4;
        if(state.moving&&settled){state.moving=false;state.a.x=state.b.x=state.target;state.a.v=state.b.v=0;addRipple(state.target,state.cy,.7);}
      }
      state.rips.forEach(p=>p.age+=dt);state.rips=state.rips.filter(p=>p.age<2.4);const mouseTarget=state.mouse.on&&!state.reduced?1:0;state.mouse.s+=(mouseTarget-state.mouse.s)*Math.min(1,dt*7);if(state.reduced||Math.abs(mouseTarget-state.mouse.s)<.01)state.mouse.s=mouseTarget;if(state.colorMoving){state.colorElapsed=Math.min(.42,state.colorElapsed+dt);const t=state.reduced?1:state.colorElapsed/.42,e=t*t*(3-2*t);for(let i=0;i<3;i++)state.edgeColor[i]=state.colorFrom[i]+(state.targetEdge[i]-state.colorFrom[i])*e;state.edgeStrength=state.strengthFrom+(state.targetStrength-state.strengthFrom)*e;state.colorMoving=t<1;}draw();const keepWorkingGlassAlive=state.selectionState==='working'&&!state.reduced&&!quietSteps;const busy=keepWorkingGlassAlive||state.colorMoving||state.moving||state.rips.length>0||state.sats.length>0||Math.abs(mouseTarget-state.mouse.s)>.001;if(busy)state.raf=requestAnimationFrame(tick);};
    const run=()=>{if(state.raf||!state.visible)return;state.last=performance.now();state.raf=requestAnimationFrame(tick);};
    // Attribute, resize and scroll observers share one layout read and paint.
    const measure=()=>{state.needsMeasure=true;run();};
    const pointer=event=>{if(event.pointerType==='touch')return;const rect=nav.getBoundingClientRect();state.mouse.x=(state.vertical?event.clientY-rect.top:event.clientX-rect.left)+PAD;state.mouse.y=(state.vertical?event.clientX-rect.left:event.clientY-rect.top)+PAD;state.mouse.on=true;run();};
    const leave=()=>{state.mouse.on=false;run();};
    const press=event=>{const rect=nav.getBoundingClientRect();addRipple((state.vertical?event.clientY-rect.top:event.clientX-rect.left)+PAD,(state.vertical?event.clientX-rect.left:event.clientY-rect.top)+PAD,.8);run();};
    const click=()=>{addRipple(state.target,state.cy,1.05);run();};
    nav.addEventListener('pointermove',pointer,{passive:true});nav.addEventListener('pointerleave',leave,{passive:true});nav.addEventListener('pointerdown',press,{passive:true});nav.addEventListener('click',click,{passive:true});
    const observer=new MutationObserver(measure);observer.observe(nav,{subtree:true,attributes:true,attributeFilter:['aria-current','aria-selected','aria-pressed','data-nav-state']});const resizeObserver=new ResizeObserver(measure);resizeObserver.observe(nav);nav.querySelectorAll('.ui-nav-link,[role="tab"],:is(.image-agent-modes, .explore-tabs) > button').forEach(item=>resizeObserver.observe(item));
    const onScroll=()=>measure(),onResize=()=>measure(),onVisibility=()=>{state.visible=!document.hidden;if(state.visible)measure();else{cancelAnimationFrame(state.raf);state.raf=0;}};scrollTarget.addEventListener('scroll',onScroll,{passive:true});addEventListener('resize',onResize,{passive:true});document.addEventListener('visibilitychange',onVisibility);const motion=matchMedia('(prefers-reduced-motion: reduce)'),onMotion=()=>{state.reduced=motion.matches;if(state.reduced){fallbackMotion?.cancel();state.sats=[];state.rips=[];}measure();};motion.addEventListener('change',onMotion);measure();
    const snapshot=()=>Object.freeze({webgl:waterOn,selectionState:state.selectionState,edgeColor:[...state.edgeColor],edgeStrength:state.edgeStrength,colorMoving:state.colorMoving,frameCount:state.frameCount,moving:state.moving,split:state.split,droplets:state.sats.length,ripples:state.rips.length,head:state.a.x,tail:state.b.x,target:state.target,width:state.width,height:state.height,reducedMotion:state.reduced,visible:state.visible,mouseStrength:state.mouse.s});window.__workbenchLiquidSnapshot=snapshot;
    return{snapshot,destroy(){fallbackMotion?.cancel();cancelAnimationFrame(state.raf);observer.disconnect();resizeObserver.disconnect();scrollTarget.removeEventListener('scroll',onScroll);removeEventListener('resize',onResize);document.removeEventListener('visibilitychange',onVisibility);motion.removeEventListener('change',onMotion);nav.removeEventListener('pointermove',pointer);nav.removeEventListener('pointerleave',leave);nav.removeEventListener('pointerdown',press);nav.removeEventListener('click',click);state.program&&state.gl.deleteProgram(state.program);state.buffer&&state.gl.deleteBuffer(state.buffer);canvas.remove();}};
  };
})();
