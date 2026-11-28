// ─────────────────────────────────────────────
// HOP — press and hold to charge, release to jump
// ─────────────────────────────────────────────
const hop=(()=>{
  const C30=Math.cos(Math.PI/6), S30=0.5;
  const CHARGE_SPEED=3.6;      // world units per second of holding
  const MAX_DIST=4.6;
  const JUMP_TIME=0.48;
  const CAP=0.14;              // thickness of the coloured top slab
  const TOP_COLORS=['#5ccf9a','#4a86d8','#f08cae','#f39a5b','#f2cf4a','#a98ad6','#4fbf6a','#e8605a','#3fb7b0'];
  const DECOR=['none','ball','bush','trees','star','none','berries'];
  const SKY=[ // [top, bottom] per phase: day, sunset, dusk, night
    ['#4aa6e6','#d9eefb'],
    ['#6a6ab0','#f8b27c'],
    ['#4a3f86','#c77aa8'],
    ['#151a3c','#38326e'],
  ];
  const SIDE=[ // pillar side tint per phase
    '#d9d6d0','#e0b9a6','#a99bbd','#7d7fa6',
  ];

  let W=0,H=0,dpr=1,scale=60;
  let pillars,decor,player,cur,next,score,best,running,raf,last;
  let hops=0,charging,chargeT,cam,camT,state,fallT,popups,clouds,stars,combo,flash,t0;
  let music=null,muted=localStorage.getItem('hop-muted')==='1',actx=null;
  const muteBtn=document.getElementById('hop-mute');

  // ── helpers ───────────────────────────────
  const rand=(a,b)=>a+Math.random()*(b-a);
  const lerp=(a,b,t)=>a+(b-a)*t;
  function hex(c){const n=parseInt(c.slice(1),16);return[n>>16&255,n>>8&255,n&255];}
  function mix(a,b,t){const A=hex(a),B=hex(b);return`rgb(${A.map((v,i)=>Math.round(lerp(v,B[i],t))).join(',')})`;}
  function mixRGB(a,b,t){const A=typeof a==='string'?hex(a):a,B=typeof b==='string'?hex(b):b;return A.map((v,i)=>lerp(v,B[i],t));}
  const rgb=a=>`rgb(${a.map(Math.round).join(',')})`;
  function shade(c,f){const A=typeof c==='string'?hex(c):c;return rgb(A.map(v=>Math.max(0,Math.min(255,v*f))));}

  // world → screen
  function P(x,y,z){
    return[W/2+((x-cam.x)-(y-cam.y))*C30*scale, H*0.56+((x-cam.x)+(y-cam.y))*S30*scale-(z-cam.z)*scale];
  }
  function poly(pts,fill){
    ctx.beginPath();ctx.moveTo(pts[0][0],pts[0][1]);
    for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i][0],pts[i][1]);
    ctx.closePath();ctx.fillStyle=fill;ctx.fill();
  }

  // ── sky phase (day → sunset → dusk → night → …) ──
  function phase(){
    const p=(hops/10)%SKY.length;
    const i=Math.floor(p),f=p-i,j=(i+1)%SKY.length;
    const e=f<0.7?0:(f-0.7)/0.3; // hold each phase, then blend
    return{i,j,e,night:(i===3?1-e:0)+(j===3?e:0)+(i===2?0.4*(1-e):0)+(j===2?0.4*e:0)};
  }

  // ── world generation ──────────────────────
  function makePillar(x,y,z,size){
    return{x,y,z,size,color:TOP_COLORS[Math.floor(Math.random()*TOP_COLORS.length)],
      decor:DECOR[Math.floor(Math.random()*DECOR.length)],dx:rand(-0.2,0.2),dy:rand(-0.2,0.2),press:0,path:true};
  }
  function addNext(){
    const dir=Math.random()<0.5?'x':'y';
    const dist=rand(1.7,1.7+Math.min(1.7,0.6+hops*0.05));
    const size=Math.max(0.75,1.25-hops*0.012)*rand(0.85,1.1);
    const z=cur.z+rand(-0.35,0.45);
    const n=makePillar(dir==='x'?cur.x-dist:cur.x,dir==='y'?cur.y-dist:cur.y,z,size);
    pillars.push(n);next=n;
    scenery(n,dir);
    // forget pillars far behind
    pillars=pillars.filter(p=>(p.x+p.y)-(n.x+n.y)<20);
  }

  function scenery(n,dir){
    // background pillars beside the path, lower than the walkable ones
    for(let k=0;k<4;k++){
      const side=Math.random()<0.5?-1:1, off=rand(2.3,5.5)*side, along=rand(-1.2,1.2);
      const d={...makePillar(n.x+(dir==='y'?off:along),n.y+(dir==='x'?off:along),n.z-rand(1.0,3.8),rand(0.8,1.3)),path:false};
      if(!pillars.some(p=>Math.abs(p.x-d.x)<(p.size+d.size)/2+0.2&&Math.abs(p.y-d.y)<(p.size+d.size)/2+0.2))pillars.push(d);
    }
  }
  function reset(){
    score=0;hops=0;combo=0;scoreEl.textContent=0;
    pillars=[];popups=[];
    cur=makePillar(0,0,0,1.25);cur.decor='none';pillars.push(cur);
    scenery(cur,'x');scenery(cur,'y');
    addNext();
    player={x:0,y:0,z:0,vz:0,sq:0,jump:null,tilt:0};
    cam={x:0,y:0,z:0};camT={...cam};updateCamTarget();cam={...camT};
    charging=false;chargeT=0;state='idle';fallT=0;flash=0;
    clouds=[];for(let i=0;i<7;i++)clouds.push({x:rand(0,1),y:rand(0.05,0.75),s:rand(0.6,1.3),v:rand(0.004,0.012),depth:rand(0.2,0.6)});
    stars=[];for(let i=0;i<70;i++)stars.push({x:Math.random(),y:Math.random()*0.8,r:rand(0.5,1.4),tw:rand(0,6)});
  }
  function updateCamTarget(){
    camT={x:(player.x+next.x)/2,y:(player.y+next.y)/2,z:Math.max(cur.z,next.z)};
  }

  // ── audio ─────────────────────────────────
  function ensureMusic(){
    if(!music){music=new Audio('audio/hop.mp3');music.loop=true;music.volume=0.55;}
    music.muted=muted;
  }
  function blip(freq,dur,type,vol){
    if(muted)return;
    try{
      actx=actx||new (window.AudioContext||window.webkitAudioContext)();
      const o=actx.createOscillator(),g=actx.createGain();
      o.type=type||'sine';o.frequency.setValueAtTime(freq,actx.currentTime);
      o.frequency.exponentialRampToValueAtTime(freq*1.6,actx.currentTime+dur);
      g.gain.setValueAtTime(vol||0.08,actx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001,actx.currentTime+dur);
      o.connect(g);g.connect(actx.destination);o.start();o.stop(actx.currentTime+dur);
    }catch(e){}
  }
  function setMuted(m){
    muted=m;localStorage.setItem('hop-muted',m?'1':'0');
    if(music)music.muted=m;
    muteBtn.textContent=m?'🔇':'🔊';
  }

  // ── sizing ────────────────────────────────
  function size(){
    const h=window.innerHeight-58-20;
    const w=Math.min(window.innerWidth-16,Math.round(h*0.62));
    dpr=Math.min(2,window.devicePixelRatio||1);
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    canvas.style.width=w+'px';canvas.style.height=h+'px';
    W=w;H=h;scale=Math.min(W/8,H/12.5);
  }

  // ── input ─────────────────────────────────
  function down(e){
    if(!running||state!=='idle')return;
    if(e.cancelable)e.preventDefault();
    charging=true;chargeT=0;
  }
  function up(e){
    if(!charging)return;
    if(e&&e.cancelable)e.preventDefault();
    charging=false;
    if(running&&state==='idle')jump();
  }
  function key(e){
    if(e.key!==' '&&e.key!=='ArrowUp')return;
    if(!running)return;
    e.preventDefault();
    if(e.type==='keydown'&&!e.repeat)down(e);
    if(e.type==='keyup')up(e);
  }
  function noMenu(e){e.preventDefault();}
  function bind(){
    canvas.addEventListener('pointerdown',down);
    canvas.addEventListener('contextmenu',noMenu);
    window.addEventListener('pointerup',up);
    window.addEventListener('pointercancel',up);
    document.addEventListener('keydown',key);
    document.addEventListener('keyup',key);
  }
  function unbind(){
    canvas.removeEventListener('pointerdown',down);
    canvas.removeEventListener('contextmenu',noMenu);
    window.removeEventListener('pointerup',up);
    window.removeEventListener('pointercancel',up);
    document.removeEventListener('keydown',key);
    document.removeEventListener('keyup',key);
  }

  // ── game logic ────────────────────────────
  function jump(){
    const dist=Math.min(MAX_DIST,chargeT*CHARGE_SPEED);
    let dx=next.x-player.x,dy=next.y-player.y;const l=Math.hypot(dx,dy)||1;dx/=l;dy/=l;
    const tx=player.x+dx*dist,ty=player.y+dy*dist;
    const target=onTop(tx,ty);
    const tz=target?target.z:next.z;
    player.jump={x0:player.x,y0:player.y,z0:player.z,x1:tx,y1:ty,z1:tz,t:0,h:0.7+dist*0.3,land:target,dir:dx!==0?'x':'y'};
    cur.press=0;chargeT=0;state='jump';
    blip(320,0.12,'triangle',0.05);
  }
  function onTop(x,y){
    for(const p of [cur,next]){
      const h=p.size/2+0.05;
      if(Math.abs(x-p.x)<=h&&Math.abs(y-p.y)<=h)return p;
    }
    return null;
  }
  function land(){
    const j=player.jump;player.jump=null;
    player.x=j.x1;player.y=j.y1;player.z=j.z1;player.sq=0.35;
    if(!j.land){state='fall';player.vz=0;fallT=0;blip(220,0.4,'sine',0.06);return;}
    if(j.land===next){
      const d=Math.hypot(player.x-next.x,player.y-next.y);
      let pts=1;
      if(d<0.16){combo++;pts=Math.min(2*combo,10);popups.push({text:combo>1?`Perfect ×${combo}`:'Perfect!',t:0});flash=1;blip(660,0.18,'sine',0.08);}
      else{combo=0;blip(480,0.1,'sine',0.06);}
      score+=pts;hops++;scoreEl.textContent=score;
      popups.push({text:'+'+pts,t:0,small:true});
      cur=next;addNext();updateCamTarget();
    }else{blip(420,0.08,'sine',0.05);}
    state='idle';
  }
  function gameOver(){
    running=false;state='over';
    const prev=parseInt(localStorage.getItem('hop-best')||0);
    if(score>prev){localStorage.setItem('hop-best',score);bestEl.textContent=score;}
    showOverlay(`${score} ${score===1?'hop':'hops'}`,'Tap to try again');
    if(score>0)showShareScore('hop',score);
  }

  function update(dt){
    t0+=dt;
    if(charging&&state==='idle'){
      chargeT=Math.min(chargeT+dt,MAX_DIST/CHARGE_SPEED);
      const c=chargeT/(MAX_DIST/CHARGE_SPEED);
      cur.press=c*0.22;player.sq=-c*0.45;
      player.z=cur.z-cur.press;
    }else if(state==='idle'){
      cur.press*=Math.pow(0.0005,dt);
      player.sq*=Math.pow(0.002,dt);
      player.z=cur.z-cur.press;
    }
    if(state==='jump'){
      const j=player.jump;j.t+=dt/JUMP_TIME;
      const t=Math.min(1,j.t);
      player.x=lerp(j.x0,j.x1,t);player.y=lerp(j.y0,j.y1,t);
      player.z=lerp(j.z0,j.z1,t)+j.h*4*t*(1-t);
      player.sq=0.25*Math.sin(t*Math.PI);
      player.tilt=t;
      if(j.t>=1){player.tilt=0;land();}
    }
    if(state==='fall'){
      fallT+=dt;player.vz-=18*dt;player.z+=player.vz*dt;player.sq*=0.9;
      if(fallT>0.9)gameOver();
    }
    for(const k of ['x','y','z'])cam[k]+=(camT[k]-cam[k])*Math.min(1,dt*4);
    for(const c of clouds){c.x+=c.v*dt*4;if(c.x>1.3)c.x=-0.3;}
    popups=popups.filter(p=>(p.t+=dt)<0.9);
    flash=Math.max(0,flash-dt*2.5);
  }

  // ── drawing ───────────────────────────────
  function drawSky(ph){
    const top=mix(SKY[ph.i][0],SKY[ph.j][0],ph.e),bot=mix(SKY[ph.i][1],SKY[ph.j][1],ph.e);
    const g=ctx.createLinearGradient(0,0,0,H);g.addColorStop(0,top);g.addColorStop(1,bot);
    ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
    // stars
    if(ph.night>0.05){
      for(const s of stars){
        ctx.globalAlpha=ph.night*(0.5+0.5*Math.sin(t0*2+s.tw));
        ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(s.x*W,s.y*H,s.r,0,7);ctx.fill();
      }
      ctx.globalAlpha=1;
    }
    // sun / moon: sun sinks during sunset, moon rises at night
    const p=(hops/10)%SKY.length;
    let sunY,moon=false;
    if(p<1)sunY=0.1;else if(p<2.7)sunY=0.1+(p-1)/1.7*0.85;else{moon=true;sunY=p<3.3?0.95-(p-2.7)/0.6*0.85:0.1;}
    const sx=moon?W*0.78:W*0.2,sy=H*sunY,r=Math.min(W,H)*0.07;
    ctx.fillStyle=moon?'rgba(255,255,240,0.14)':'rgba(255,255,230,0.3)';
    ctx.beginPath();ctx.arc(sx,sy,r*1.6,0,7);ctx.fill();
    ctx.fillStyle=moon?'#ece6cc':'#f1e6b0';
    ctx.beginPath();ctx.arc(sx,sy,r,0,7);ctx.fill();
    // clouds
    const cloudCol=[['#ffffff'],['#f6c3b0'],['#e7b2c8'],['#4f4f96']];
    const cc=mix(cloudCol[ph.i][0],cloudCol[ph.j][0],ph.e);
    for(const c of clouds){
      const x=c.x*W-cam.x*0+((cam.y-cam.x)*c.depth*8)%W, y=c.y*H+((cam.x+cam.y)*c.depth*-4)%H;
      const xx=((x%(W*1.4))+W*1.4)%(W*1.4)-W*0.2, yy=((y%(H*1.1))+H*1.1)%(H*1.1)-H*0.05;
      cloud(xx,yy,Math.min(W,H)*0.07*c.s,cc);
    }
  }
  function cloud(x,y,r,col){
    ctx.fillStyle=col;ctx.globalAlpha=0.92;
    ctx.beginPath();
    ctx.arc(x,y,r,0,7);ctx.arc(x+r*1.1,y+r*0.2,r*0.8,0,7);ctx.arc(x-r*1.0,y+r*0.25,r*0.7,0,7);ctx.arc(x+r*0.4,y-r*0.5,r*0.75,0,7);
    ctx.fill();
    ctx.fillStyle='rgba(0,0,0,0.06)';
    ctx.beginPath();ctx.ellipse(x+r*0.1,y+r*0.75,r*1.8,r*0.28,0,0,7);ctx.fill();
    ctx.globalAlpha=1;
  }

  function drawPillar(p,ph){
    const h=p.size/2,top=p.z-p.press,bottom=top-30;
    const side=mixRGB(SIDE[ph.i],SIDE[ph.j],ph.e);
    const x0=p.x-h,x1=p.x+h,y0=p.y-h,y1=p.y+h;
    // body: +x face (right) and +y face (left)
    poly([P(x1,y0,top-CAP),P(x1,y1,top-CAP),P(x1,y1,bottom),P(x1,y0,bottom)],shade(side,0.86));
    poly([P(x0,y1,top-CAP),P(x1,y1,top-CAP),P(x1,y1,bottom),P(x0,y1,bottom)],shade(side,1.0));
    // fog toward the bottom
    const a=P(x0,y1,top-CAP),b=P(x0,y1,top-6);
    const fog=ctx.createLinearGradient(0,a[1],0,b[1]);
    const sk=mix(SKY[ph.i][1],SKY[ph.j][1],ph.e);
    fog.addColorStop(0,'rgba(0,0,0,0)');fog.addColorStop(1,sk);
    ctx.save();ctx.globalAlpha=0.55;
    poly([P(x1,y0,top-CAP),P(x1,y1,top-CAP),P(x1,y1,bottom),P(x1,y0,bottom)],fog);
    poly([P(x0,y1,top-CAP),P(x1,y1,top-CAP),P(x1,y1,bottom),P(x0,y1,bottom)],fog);
    ctx.restore();
    // coloured cap
    const capCol=mixRGB(p.color,'#1a1a40',ph.night*0.35);
    poly([P(x1,y0,top),P(x1,y1,top),P(x1,y1,top-CAP),P(x1,y0,top-CAP)],shade(capCol,0.78));
    poly([P(x0,y1,top),P(x1,y1,top),P(x1,y1,top-CAP),P(x0,y1,top-CAP)],shade(capCol,0.9));
    poly([P(x0,y0,top),P(x1,y0,top),P(x1,y1,top),P(x0,y1,top)],shade(capCol,1.05));
    if(!p.path){ctx.save();ctx.globalAlpha=0.25;poly([P(x0,y0,top),P(x1,y0,top),P(x1,y1,top),P(x0,y1,top)],mix(SKY[ph.i][1],SKY[ph.j][1],ph.e));ctx.restore();}
    if(p!==cur&&p!==next)drawDecor(p,top,ph);
    // target hint: soft centre dot on the next pillar
    if(p===next&&running){
      const c=P(p.x,p.y,top);
      ctx.fillStyle='rgba(255,255,255,0.35)';
      ctx.beginPath();ctx.ellipse(c[0],c[1],scale*0.16*C30*1.15,scale*0.16*S30*1.15,0,0,7);ctx.fill();
    }
  }
  function drawDecor(p,top,ph){
    const x=p.x+p.dx,y=p.y+p.dy,[sx,sy]=P(x,y,top),s=scale;
    const dark=ph.night*0.3;
    if(p.decor==='ball'){
      ctx.fillStyle=mix('#d8323a','#401030',dark);ctx.beginPath();ctx.arc(sx,sy-s*0.07,s*0.08,0,7);ctx.fill();
      ctx.fillStyle='rgba(255,255,255,0.5)';ctx.beginPath();ctx.arc(sx-s*0.025,sy-s*0.1,s*0.022,0,7);ctx.fill();
    }else if(p.decor==='bush'){
      ctx.fillStyle=mix('#2f9a4c','#183a40',dark);ctx.beginPath();ctx.ellipse(sx,sy-s*0.03,s*0.13,s*0.09,0,Math.PI,0);ctx.fill();
    }else if(p.decor==='trees'){
      for(const [ox,oy,k] of [[-0.12,0,1],[0.1,0.05,0.8]]){
        const [tx,ty]=P(x+ox,y+oy,top);ctx.fillStyle=mix('#2b8f4a','#163838',dark);
        ctx.beginPath();ctx.moveTo(tx,ty-s*0.3*k);ctx.lineTo(tx+s*0.08*k,ty);ctx.lineTo(tx-s*0.08*k,ty);ctx.closePath();ctx.fill();
      }
    }else if(p.decor==='star'){
      const yy=sy-s*0.18+Math.sin(t0*3+p.x)*s*0.03;
      ctx.fillStyle='#f6d34a';ctx.beginPath();
      for(let i=0;i<10;i++){const r=i%2?s*0.035:s*0.085,a=-Math.PI/2+i*Math.PI/5;ctx.lineTo(sx+Math.cos(a)*r,yy+Math.sin(a)*r);}
      ctx.closePath();ctx.fill();
    }else if(p.decor==='berries'){
      ctx.fillStyle=mix('#c9a3e0','#504080',dark);
      for(const [ox,oy] of [[0,0],[0.07,0.03],[-0.05,0.05]]){const [bx,by]=P(x+ox,y+oy,top);ctx.beginPath();ctx.arc(bx,by-s*0.035,s*0.04,0,7);ctx.fill();}
    }
  }

  function drawPlayer(ph){
    const s=scale,base=player.z;
    // shadow on the pillar below (only while above something)
    const under=onTop(player.x,player.y);
    if(under&&state!=='fall'){
      const [hx,hy]=P(player.x,player.y,under.z-under.press);
      const k=Math.max(0.35,1-(player.z-under.z)*0.35);
      ctx.fillStyle='rgba(0,0,0,0.18)';
      ctx.beginPath();ctx.ellipse(hx,hy,s*0.3*k,s*0.15*k,0,0,7);ctx.fill();
    }
    const [px,py]=P(player.x,player.y,base);
    const sq=player.sq;
    const w=s*0.56*(1-sq*0.5),h=s*0.56*(1+sq);
    ctx.save();ctx.translate(px,py);
    if(player.tilt>0){const dir=player.jump&&player.jump.dir==='x'?-1:1;ctx.rotate(dir*Math.sin(player.tilt*Math.PI)*0.25);}
    const bodyTop=-h-s*0.06;
    // feet
    ctx.fillStyle='#b9471e';
    ctx.beginPath();ctx.ellipse(-w*0.24,-s*0.04,w*0.16,s*0.06,0,0,7);ctx.ellipse(w*0.24,-s*0.04,w*0.16,s*0.06,0,0,7);ctx.fill();
    // body
    const g=ctx.createLinearGradient(-w/2,bodyTop,w/2,-s*0.06);
    g.addColorStop(0,'#ffab6a');g.addColorStop(0.55,'#f07c34');g.addColorStop(1,'#c75a22');
    ctx.fillStyle=g;ctx.beginPath();ctx.roundRect(-w/2,bodyTop,w,h,w*0.28);ctx.fill();
    // top highlight
    ctx.fillStyle='rgba(255,230,190,0.45)';ctx.beginPath();ctx.ellipse(-w*0.1,bodyTop+h*0.14,w*0.3,h*0.08,-0.2,0,7);ctx.fill();
    // night glow
    if(ph.night>0.3){ctx.fillStyle=`rgba(255,200,140,${(ph.night-0.3)*0.25})`;ctx.beginPath();ctx.arc(0,bodyTop+h/2,w*0.9,0,7);ctx.fill();}
    // antenna
    const ay=bodyTop-s*0.14+(state==='jump'?-s*0.04:0);
    ctx.strokeStyle='#7a3a1a';ctx.lineWidth=Math.max(1.5,s*0.025);
    ctx.beginPath();ctx.moveTo(0,bodyTop+1);ctx.lineTo(0,ay);ctx.stroke();
    ctx.fillStyle='#fff6d0';ctx.beginPath();ctx.arc(0,ay,s*0.045,0,7);ctx.fill();
    // face
    const fy=bodyTop+h*0.5;
    const blink=(Math.sin(t0*1.3)>0.985);
    ctx.fillStyle='#2a1408';
    for(const ex of [-w*0.2,w*0.2]){
      ctx.beginPath();
      if(blink||charging)ctx.ellipse(ex,fy,w*0.07,w*0.02,0,0,7);else ctx.ellipse(ex,fy,w*0.065,w*0.085,0,0,7);
      ctx.fill();
      if(!blink&&!charging){ctx.fillStyle='#fff';ctx.beginPath();ctx.arc(ex+w*0.02,fy-w*0.03,w*0.025,0,7);ctx.fill();ctx.fillStyle='#2a1408';}
    }
    ctx.fillStyle='rgba(240,90,90,0.45)';
    ctx.beginPath();ctx.ellipse(-w*0.33,fy+h*0.12,w*0.08,w*0.05,0,0,7);ctx.ellipse(w*0.33,fy+h*0.12,w*0.08,w*0.05,0,0,7);ctx.fill();
    ctx.strokeStyle='#2a1408';ctx.lineWidth=Math.max(1.2,s*0.02);
    ctx.beginPath();
    if(state==='fall')ctx.arc(0,fy+h*0.2,w*0.06,0,7);else ctx.arc(0,fy+h*0.1,w*0.07,0.15*Math.PI,0.85*Math.PI);
    ctx.stroke();
    ctx.restore();
  }

  function drawChargeBar(){
    if(!charging)return;
    const c=chargeT/(MAX_DIST/CHARGE_SPEED);
    const bw=Math.min(160,W*0.5),bx=(W-bw)/2,by=H-34;
    ctx.fillStyle='rgba(0,0,0,0.25)';ctx.beginPath();ctx.roundRect(bx,by,bw,8,4);ctx.fill();
    ctx.fillStyle='#fff';ctx.beginPath();ctx.roundRect(bx,by,bw*c,8,4);ctx.fill();
  }

  function draw(){
    ctx.setTransform(dpr,0,0,dpr,0,0);
    const ph=phase();
    drawSky(ph);
    // painter's order: far (small x+y) first; player sorted in by its own depth
    const items=pillars.map(p=>({d:p.x+p.y+(p.path?0:-0.01),p}));
    const pd=player.x+player.y+(player.jump||state==='fall'?0.001:0.5);
    items.push({d:pd,player:true});
    items.sort((a,b)=>a.d-b.d);
    for(const it of items)it.player?drawPlayer(ph):drawPillar(it.p,ph);
    if(flash>0){ctx.fillStyle=`rgba(255,255,255,${flash*0.18})`;ctx.fillRect(0,0,W,H);}
    // big score in the sky
    if(running||state==='over'){
      ctx.fillStyle=ph.night>0.4?'rgba(255,255,255,0.85)':'rgba(255,255,255,0.95)';
      ctx.font=`600 ${Math.round(Math.min(W,H)*0.11)}px system-ui,-apple-system,sans-serif`;
      ctx.textAlign='center';ctx.textBaseline='top';
      ctx.shadowColor='rgba(0,0,0,0.15)';ctx.shadowBlur=8;
      ctx.fillText(score,W/2,H*0.06);ctx.shadowBlur=0;
    }
    for(const p of popups){
      const [x,y]=P(player.x,player.y,player.z+1.2+p.t*0.8+(p.small?0:0.5));
      ctx.globalAlpha=1-p.t/0.9;ctx.fillStyle=p.small?'#fff':'#ffe066';
      ctx.font=`700 ${Math.round(scale*(p.small?0.3:0.38))}px system-ui,-apple-system,sans-serif`;
      ctx.textAlign='center';ctx.fillText(p.text,x,y);ctx.globalAlpha=1;
    }
    drawChargeBar();
  }

  function loop(ts){
    const dt=Math.min(0.05,(ts-(last||ts))/1000);last=ts;
    update(dt);draw();
    if(running||state==='fall')raf=requestAnimationFrame(loop);else{raf=null;draw();}
  }

  // ── public API ────────────────────────────
  function init(){
    stop();
    size();t0=0;
    bestEl.textContent=localStorage.getItem('hop-best')||0;
    reset();running=false;draw();
    muteBtn.classList.remove('gone');setMuted(muted);
    muteBtn.onclick=e=>{e.stopPropagation();setMuted(!muted);};
    showOverlay('Hop','Press and hold to charge, release to jump.\nHit the centre of a pillar for a Perfect.');
  }
  function start(){
    cancelAnimationFrame(raf);
    reset();running=true;hideOverlay();
    ensureMusic();music.play().catch(()=>{});
    unbind();bind();last=0;
    raf=requestAnimationFrame(loop);
  }
  function stop(){
    cancelAnimationFrame(raf);raf=null;running=false;charging=false;
    unbind();
    if(music){music.pause();music.currentTime=0;}
    canvas.style.width='';canvas.style.height='';
    if(muteBtn)muteBtn.classList.add('gone');
  }
  function resize(){
    size();if(!running&&pillars)draw();
  }

  return{init,start,stop,resize};
})();
