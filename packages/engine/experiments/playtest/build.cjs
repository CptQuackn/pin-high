#!/usr/bin/env node
/* Builds a playtest copy of the v118 prototype with a "Spread" switch in the menu:
     off    v118 behaviour (no dispersion)
     flat   every swing spreads (DISP 0.5, with v118's extra spread for very soft or hard swings)
     swing  small base spread + more spread the further the swing is from 100% (0.25 + 5 x |swing - 1|),
            swings from 70% to 110% allowed, and over-swings really fly further
   The shot you watch is one random sample from the spread; the score uses the average of 8 samples.
   legacy/ is not modified: this script patches a copy in memory and writes playtest/dist/index.html.
   Usage: node packages/engine/experiments/playtest/build.cjs */
'use strict';
const fs = require('fs');
const path = require('path');

const src = path.join(__dirname, '../../../../legacy/src');
const read = (p) => fs.readFileSync(path.join(src, p), 'utf8');

/** Replace exactly `count` occurrences (default 1) or fail, so a drifted source is caught. */
function patch(text, from, to, count = 1) {
  const n = text.split(from).length - 1;
  if (n !== count) throw new Error(`playtest patch expected ${count} match(es), found ${n}: ${from.slice(0, 80)}`);
  return text.split(from).join(to);
}

let engine = read('js/00-engine.js');
engine = patch(
  engine,
  'let DISP=0;',
  `let DISP=0;
let SPREAD=(function(){try{const v=localStorage.getItem('pinhigh:spread');return v==='off'||v==='flat'||v==='swing'?v:'swing';}catch(e){return 'swing';}})();
const MAXSW=SPREAD==='swing'?1.1:1,MINSW=SPREAD==='swing'?.7:.8;
const ZA=SPREAD==='off'?{g1:[0],g2:[0]}:makeZ(8,4242); /* the samples every score is averaged over */
let SCOREMODE=(function(){try{return localStorage.getItem('pinhigh:scoremode')==='decision'?'decision':'blend';}catch(e){return 'blend';}})();
/* Keven 2026-11-30: linear from the best shot (1000) to a ball in the water (0), in expected strokes */
function linScore(cost,best){const span=Math.max(.5,WATER_EV-best);return Math.round(clamp(1000*(1-cost/span),0,1000));}
function scoreMix(dec,ball){return SPREAD==='off'||SCOREMODE==='decision'?dec:Math.round(.5*dec+.5*ball);}
function spreadK(swing,df){return SPREAD==='off'?0:SPREAD==='flat'?.5*df:swing<1?.25+3*(1-swing):.25+10*(swing-1);}`,
);
engine = patch(engine, 'carry=Math.min(need,c.y)/YD', 'carry=Math.min(need,c.y*MAXSW)/YD');
engine = patch(engine, 'still:Math.min(dist*YD,c.y)/YD-dist', 'still:Math.min(dist*YD,c.y*MAXSW)/YD-dist');
engine = patch(
  engine,
  'sa:DISP*.028*carry*df*SPIN[sel.spin].d,sl:DISP*.024*carry*df*Math.sqrt(SPIN[sel.spin].d)',
  'sa:spreadK(swing,df)*.028*carry*SPIN[sel.spin].d,sl:spreadK(swing,df)*.024*carry*Math.sqrt(SPIN[sel.spin].d)',
);
// a ball resting in the collar rough costs extra. Source: Broadie, Every Shot Counts (PGA Tour ShotLink) baselines,
// rough minus putting at the same distance: 10 yd 2.34-1.98=.36, 20 yd 2.59-2.21=.38, 30 yd 2.70-2.35=.35.
// No data under 10 yd, and tour "rough" is longer than a collar, so .36 is applied flat.
engine = patch(engine, '  return puttEV(o.x,o.z,dm,dft);\n}', '  return puttEV(o.x,o.z,dm,dft)+(H.edgeR(o.x,o.z)<CW?COLLAR_EV:0);\n}');
engine = patch(engine, 'function evOf(o){', 'const COLLAR_EV=.36;\nfunction evOf(o){');
engine = patch(engine, 'if(g.swing<.8||g.swing>1.0)continue;', 'if(g.swing<MINSW||g.swing>MAXSW)continue;');
engine = patch(engine, 'evChoice(s0,A,Z0)', 'evChoice(s0,A,ZA)');
engine = patch(engine, 'evChoice(c.sel,c.aim,Z0)', 'evChoice(c.sel,c.aim,ZA)');
engine = patch(engine, 'evChoice(sel,aim,Z0)', 'evChoice(sel,aim,ZA)', 2);
engine = patch(engine, 'hazOf(sel,aim,Z0)', 'hazOf(sel,aim,ZA)');
engine = patch(engine, 'hazOf(best.sel,best.aim,Z0)', 'hazOf(best.sel,best.aim,ZA)');

const files = {};

/* shape vs wind, from the ball-flight sim (experiments/flight-sim.mjs, fitted to TrackMan PGA Tour iron averages;
   derived, not measured). Wind drift size (0.35%/mph) is unchanged by Keven's choice.
   - drift: a shape changes crosswind drift by only ~0.7% per step (7i: draw 13.93 yd, neutral 14.03 at 10 mph)
   - carry: curving into a crosswind costs ~0.077% of distance per step per mph, riding it gains the same
   - landing: sideways ball speed / forward speed = .096 per shape step + .023 per mph of crosswind (5i-PW range
     .095-.097 and .022-.026); the ball keeps that sideways speed when it releases
   - no shape change to roll, backspin bite, landing angle or apex (sim: < 0.5 deg landing change in calm air) */
engine = patch(engine, 'const sf=1+.15*ls*Math.sign(cross)', 'const sf=1+.007*ls*Math.sign(cross)');
engine = patch(engine, 'carry=Math.min(need,c.y*MAXSW)/YD,land=carry/wf;', 'carry=Math.min(need,c.y*MAXSW)/YD,land=carry/wf+.00077*ls*cross*dist;');
engine = patch(engine, 'return {ux,uz,rx,rz,dist,carry,land,wf,drift,wdrift,curve,head,cross,swing,', 'return {ux,uz,rx,rz,dist,carry,land,wf,drift,wdrift,curve,head,cross,ls,swing,');
engine = patch(
  engine,
  'const v=(c.rel*sp.m*fr*(1-.12*sh.s)-c.back*sp.b*bk*(1+.12*sh.s))*Math.sqrt(FRM),lat=(.35*sh.s*handSign(sel)-1.5*cs)*Math.sqrt(FRM);',
  'const g0=geom(sel,{x:L.x,z:L.z}),v=(c.rel*sp.m*fr-c.back*sp.b*bk)*Math.sqrt(FRM),lat=((.096*g0.ls+.023*g0.cross)*c.rel*sp.m*fr-1.5*cs)*Math.sqrt(FRM);',
);
/* a ball that stops inside the bevel ring (1.25 x cup radius) drops. Before, friction could beat the bevel's pull at
   1.03-1.25 R and the ball sat "on the lip" while its 0.22 m sprite visibly overlapped the hole (about 1 in 400
   near-misses in a 12,000-putt test). Game-feel rule, not sourced. */
engine = patch(
  engine,
  'if(Math.hypot(ax,az)<=af){vx=0;vz=0;break;}',
  'if(Math.hypot(ax,az)<=af){if(Math.hypot(x-pin.x,z-pin.z)<BEV){if(rec)rec.push(pin.x,pin.z);return {s:\'holed\',x:pin.x,z:pin.z};}vx=0;vz=0;break;}',
);
/* rolls were cut off after 22.4 s (fine) / 15 s (coarse) while still moving: 355 of 12,000 test putts froze
   mid-slope at a median 0.32 m/s. Give them 60 s so every roll finishes. */
engine = patch(engine, 'max=fine?1400:250', 'max=fine?3750:1000');
for (const f of fs.readdirSync(path.join(src, 'js')).sort()) if (f !== '00-engine.js') files[f] = read('js/' + f);

// no sound: every effect goes through ctx(), so it never creates an audio context. The menu switch keeps
// controlling vibration, which v118 tied to the same setting.
files['50-sfx-fx.js'] = patch(files['50-sfx-fx.js'], 'function ctx(){if(!on)return null;', 'function ctx(){return null;');

// every hole is a practice hole: nothing is saved as a daily result
files['10-state-scene.js'] = patch(files['10-state-scene.js'], 'practice:custom,', 'practice:true,');
files['10-state-scene.js'] = patch(files['10-state-scene.js'], 'if(!custom){try{saved=', 'if(false){try{saved=');

// the aim readout: the club card shows swing %, the spread ring shows the miss
const aim = files['20-camera-aim.js'];
files['20-camera-aim.js'] = patch(
  patch(patch(aim, 'g.sw0>1', 'g.sw0>MAXSW', 2), 'sw>=.75&&sw<=1', 'sw>=MINSW&&sw<=MAXSW'),
  'ft.hidden=!ft.innerHTML;',
  'ft.hidden=!ft.innerHTML;',
);

// the spread ring: v118 computes it (75% of swings land inside) but never shows it. Show it while aiming,
// with a faint fill, so it visibly grows and shrinks with the swing.
files['10-state-scene.js'] = patch(
  files['10-state-scene.js'],
  'scene.add(ell);',
  `scene.add(ell);
const ellFillGeo=new THREE.BufferGeometry();ellFillGeo.setAttribute('position',new THREE.Float32BufferAttribute(new Float32Array((ELL+1)*3),3));
{const ix=[];for(let i=0;i<ELL;i++)ix.push(ELL,i,(i+1)%ELL);ellFillGeo.setIndex(ix);}
const ellFill=new THREE.Mesh(ellFillGeo,new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.16,depthTest:false,depthWrite:false,side:THREE.DoubleSide}));
ellFill.renderOrder=4;ellFill.frustumCulled=false;ellFill.visible=false;scene.add(ellFill);`,
);
files['20-camera-aim.js'] = patch(
  files['20-camera-aim.js'],
  '  ellGeo.attributes.position.needsUpdate=true;',
  `  ellGeo.attributes.position.needsUpdate=true;
  {const fa=ellFillGeo.attributes.position.array;fa.set(arr.subarray(0,ELL*3));fa[ELL*3]=cx;fa[ELL*3+1]=yTop(cx,cz)+.07;fa[ELL*3+2]=cz;ellFillGeo.attributes.position.needsUpdate=true;}
  ell.visible=ellFill.visible=SPREAD!=='off'&&state.phase==='aim';
  bSync(g);`,
);
files['60-result-scoring.js'] = patch(
  files['60-result-scoring.js'],
  "state.phase='flight';aimLine.visible=false;",
  "state.phase='flight';aimLine.visible=false;ell.visible=ellFill.visible=false;",
);

files['20-camera-aim.js'] += `
function bSync(g){const n=$('bClubN');if(!n)return;const c=CLUBS[state.club],s=Math.round(g.swing*100);
  n.textContent=c.n;const y=$('bClubY');y.textContent=c.y+' yd \\u00b7 '+s+'%';y.classList.toggle('warn',SPREAD==='swing'&&(s>104||s<88));
  $('bSpinV').textContent=SPIN[state.spin].n;$('bShapeV').textContent=SHAPE[state.shape].n;}
`;

// the real shot is one random sample from the spread; the best-shot ring and replays stay at the centre
files['40-shot-flight.js'] = patch(
  files['40-shot-flight.js'],
  'function planShot(sel,aim){\n  const g=geom(sel,aim),L=landFrom(g,aim,0,0)',
  'function planShot(sel,aim,rnd){\n  const g=geom(sel,aim),L=rnd?landFrom(g,aim,gauss(Math.random),gauss(Math.random)):landFrom(g,aim,0,0)',
);
files['40-shot-flight.js'] = patch(files['40-shot-flight.js'], 'apexK=spinK*(1+.08*shs);', 'apexK=spinK;');
files['40-shot-flight.js'] = patch(files['40-shot-flight.js'], 'Math.tan(cl.ld*(1+.06*shs)*Math.PI/180)', 'Math.tan(cl.ld*Math.PI/180)');
files['60-result-scoring.js'] = patch(
  files['60-result-scoring.js'],
  "const k=Math.round(15*SHAPE[sel.shape].s*handSign(sel)*Math.sign(g.cross));if(g.cross&&k)t+=', '+(k<0?'holding':'adding')+' '+Math.abs(k)+'% to the wind push';t+='.';",
  "if(Math.abs(g.cross)>=1&&g.ls)t+=g.ls*g.cross<0?', curving into the wind so it landed straighter':', riding the wind so it kicked sideways on landing';t+='.';",
);
let res = files['60-result-scoring.js'];
res = patch(res, 'const P=planShot(sel,aim);', 'const P=planShot(sel,aim,true);');
res = patch(res, 'Z0', 'ZA', 2);
res = patch(
  res,
  "$('rCost').textContent=cmpText(cost,avgCost);",
  "$('rCost').textContent=SPREAD==='off'?(cost<.015?'Matched the best shot':''):'';",
);
res += `
/* one short line on luck: how this ball compares with what the decision gets on average (in strokes) */
function luckText(dec,ball){const d=ball-dec;return d<-.15?'Lucky bounce: this decision usually finishes worse':d>.15?'Unlucky bounce: this decision usually finishes better':'';}
`;
// blend mode: 50% the decision's score, 50% the score of where this ball actually finished
res = patch(
  res,
  'total=totalScore(+cost.toFixed(2),+avgCost.toFixed(2));',
  'total=state.outcome.s===\'water\'?0:state.outcome.s===\'holed\'?1000:scoreMix(linScore(cost,res.pro.ev2),linScore(Math.max(0,evOf(state.outcome)-res.pro.ev2),res.pro.ev2));',
);
// result line: say when the ball sits in the collar, and give the real drop speed for the line it took
res = patch(
  res,
  "let sub='from the pin';\n  if(o.near){const mph=Math.round(o.near.v*2.237);sub+=o.near.d<CUPR?' \\u00b7 rolled over the hole at '+mph+' mph, too fast to drop (about 4 mph max)':' \\u00b7 caught the edge of the hole at '+mph+' mph';}",
  "let sub=H.edgeR(o.x,o.z)<CW?'from the pin \\u00b7 in the collar rough':'from the pin';\n  if(o.near){const mph=(o.near.v*2.237).toFixed(1);if(o.near.d<CUPR){const vmax=((1.75*Math.sqrt(1-(o.near.d/CUPR)**2)+.15)*2.237).toFixed(1);sub+=' \\u00b7 rolled over the hole at '+mph+' mph, needed under '+vmax+' to drop';}else sub+=' \\u00b7 grazed the hole at '+mph+' mph';}",
);
// no typical player (Keven 2026-11-30): drop its simulation, its row in the hazard table and its comparison text
res = patch(
  res,
  'const ty=typicalShot(),avgCost=Math.max(0,evChoice(ty.sel,ty.aim,ZA)-res.pro.ev2);res.hz.avg=hazOf(ty.sel,ty.aim,ZA);',
  'const avgCost=null;',
);
res = patch(res, "+row('Typical player',hz.avg||hz.best);", "+row('Best shot',hz.best);");
res = patch(res, "if(avg==null)return cost<.015?'Matched the best shot':'';", "return cost<.015?'Matched the best shot':'';");
res = patch(res, 'avg:+avgCost.toFixed(2)}', 'avg:null}');
/* tiers on the linear score, set by strokes lost vs the best shot on a typical 2.6-stroke span (design choice, not sourced):
   0.04 lost = 985 Pro line, 0.15 = 940, 0.3 = 885, 0.6 = 770, 1.0 = 615, 1.6 = 385 */
res = patch(
  res,
  "const TIERS=[[985,'Pro line',3],[900,'Dialed in',3],[780,'Sharp read',3],[620,'Solid',2],[450,'Decent',2],[250,'Costly',1],[0,'Wrong read',1]];",
  "const TIERS=[[985,'Pro line',3],[940,'Dialed in',3],[885,'Sharp read',3],[770,'Solid',2],[615,'Decent',2],[385,'Costly',1],[0,'Wrong read',1]];",
);
files['60-result-scoring.js'] = res;
// share text: use the score shown on the card, not the old curve
files['70-loop-share-boot.js'] = patch(
  files['70-loop-share-boot.js'],
  'total=totalScore(cost,r?r.avg:saved&&saved.avg)',
  'total=r?r.total:saved&&saved.total',
);

files['70-loop-share-boot.js'] = patch(
  files['70-loop-share-boot.js'],
  '  requestAnimationFrame(frame);\n})();\n})();',
  '  requestAnimationFrame(frame);\n' +
  `\n$('modeChip').textContent='Playtest \\u00b7 spread: '+SPREAD;
{const sg=$('segSpread');[...sg.children].forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===SPREAD)));
 {const sh=$('bSheet'),btn={club:$('bClub'),spin:$('bSpin'),shape:$('bShape')},T={club:'Club',spin:'Spin',shape:'Shape'};
  const badges=()=>{if(innerWidth>=700)return;const top=(sh.hidden?$('dock'):sh).getBoundingClientRect().top;for(const dm of [$('dirM'),$('windM')])dm.style.bottom=Math.round(innerHeight-top+6)+'px';};
  const close=()=>{sh.hidden=true;badges();for(const k in btn)btn[k].setAttribute('aria-expanded','false');};
  const open=k=>{if(state.phase!=='aim')return;if(!sh.hidden&&sh.dataset.k===k){close();return;}sh.dataset.k=k;$('bSheetT').textContent=T[k];sh.hidden=false;badges();
    for(const j in btn)btn[j].setAttribute('aria-expanded',String(j===k));
    if(k==='club'){const rl=$('clubs'),on=rl.querySelector('.club[aria-pressed="true"]');if(on)rl.scrollLeft=on.offsetLeft-(rl.clientWidth-on.offsetWidth)/2;}};
  for(const k in btn)btn[k].addEventListener('click',()=>open(k));
  $('bDone').addEventListener('click',()=>{close();});
  sh.addEventListener('click',e=>{if(e.target.closest('[data-k] button')){setTimeout(()=>{close();refresh();},120);}});
  $('shoot').addEventListener('click',close,true);}
 if(SPREAD!=='off'&&SCOREMODE==='decision')$('rLbl').textContent='Decision score';
 {const sm=$('segScore');[...sm.children].forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.v===SCOREMODE)));
  sm.addEventListener('click',e=>{const v=e.target.dataset&&e.target.dataset.v;if(!v||v===SCOREMODE)return;try{localStorage.setItem('pinhigh:scoremode',v);}catch(err){}location.reload();});}
 sg.addEventListener('click',e=>{const v=e.target.dataset&&e.target.dataset.v;if(!v||v===SPREAD)return;try{localStorage.setItem('pinhigh:spread',v);}catch(err){}location.reload();});}\n})();\n})();`,
);

let body = read('body.html');
body = patch(
  body,
  '<div class="mrow"><span>You play</span>',
  '<div class="mrow"><span>Spread</span><div class="seg" id="segSpread" role="group" aria-label="Shot spread"><button data-v="off">Off</button><button data-v="flat">Flat</button><button data-v="swing">Swing</button></div></div>\n        <div class="mrow"><span>Score</span><div class="seg" id="segScore" role="group" aria-label="Score"><button data-v="blend">Blend</button><button data-v="decision">Decision</button></div></div>\n        <div class="mrow"><span>You play</span>',
);
body = patch(body, '<div class="mrow"><span>Sound</span>', '<div class="mrow"><span>Vibration</span>');
body = patch(body, 'aria-label="Sound effects"', 'aria-label="Vibration"');
body = patch(body, '<span class="k">Score</span>', '<span class="k" id="rLbl">Score</span>');
// layout B: the panel shows only the current club, spin and shape; tapping one opens its choices.
// The original controls (club rail, spin and shape buttons) are reused inside the sheet.
body = patch(
  body,
  `<div id="pick" class="panel">
      <div class="rail" id="clubs" role="group" aria-label="Club"></div>
      <div class="fit" id="fit"></div>
      <div class="ctrls">
        <div class="grp"><span class="lbl">Spin</span><div class="seg" id="segSpin" role="group" aria-label="Spin"></div></div>
        <div class="grp"><span class="lbl">Shape</span><div class="seg" id="segShape" role="group" aria-label="Shot shape"></div></div>
        <button class="shoot" id="shoot">Shoot</button>
      </div>
    </div>`,
  `<div id="pick" class="panel">
      <div class="bsheet" id="bSheet" hidden>
        <div class="bhead"><span class="lbl" id="bSheetT">Club</span><button class="bdone" id="bDone">Done</button></div>
        <div class="rail" id="clubs" role="group" aria-label="Club" data-k="club"></div>
        <div class="seg" id="segSpin" role="group" aria-label="Spin" data-k="spin"></div>
        <div class="seg" id="segShape" role="group" aria-label="Shot shape" data-k="shape"></div>
      </div>
      <div class="bsum">
        <button class="bcard" id="bClub" aria-haspopup="true"><span class="lbl">Club</span><b id="bClubN">-</b><span class="bsub" id="bClubY"></span></button>
        <button class="bchip" id="bSpin" aria-haspopup="true"><span class="lbl">Spin</span><b id="bSpinV">-</b></button>
        <button class="bchip" id="bShape" aria-haspopup="true"><span class="lbl">Shape</span><b id="bShapeV">-</b></button>
        <button class="shoot" id="shoot">Shoot</button>
      </div>
      <div class="fit" id="fit" hidden></div>
    </div>`,
);
const B_CSS = `
.bsum{display:grid;grid-template-columns:minmax(110px,auto) 1fr 1fr 1.3fr;gap:8px;align-items:stretch}
.bsum>button:not(.shoot){border:1px solid var(--line);background:var(--chip);border-radius:12px;padding:8px 12px;text-align:left;display:flex;flex-direction:column;gap:2px;color:var(--ink);min-width:0}
.bsum>button:not(.shoot) b{font-size:17px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bsum>button.bcard b{font-size:22px}
.bsub{font-family:var(--mono);font-size:11.5px;color:var(--ink2)}
.bsub.warn{color:#d89a1e}
.bsum>button[aria-expanded="true"]{background:var(--chipOn);color:var(--chipOnInk);border-color:transparent}
.bsum>button[aria-expanded="true"] .lbl,.bsum>button[aria-expanded="true"] .bsub{color:inherit;opacity:.75}
.bsum>.shoot{min-height:56px;width:100%;max-width:none;margin:0}
#hint{display:none!important}
#wait{display:none!important}
#dirM{display:none!important}
#windM{right:max(16px,env(safe-area-inset-right,0px))!important}
#pick{position:relative}
.bsheet{position:absolute;left:0;right:0;bottom:calc(100% + 8px);display:grid;gap:8px;padding:10px 12px 12px;background:var(--panel);border:1px solid var(--line);border-radius:16px;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);pointer-events:auto}
.bsheet[hidden]{display:none}
.bhead{display:flex;justify-content:space-between;align-items:center}
.bdone{border:1px solid var(--line);background:var(--chip);border-radius:999px;padding:4px 12px;font-size:13px;color:var(--ink)}
.bsheet>[data-k]{display:none}
.bsheet[data-k="club"]>[data-k="club"],.bsheet[data-k="spin"]>[data-k="spin"],.bsheet[data-k="shape"]>[data-k="shape"]{display:flex}
.bsheet .seg{flex-wrap:wrap}
.bsheet .seg button{flex:1 1 auto;padding:10px 8px}
#fit:not([hidden]){padding:8px 2px 0}
@media (max-width:699px){
  .bsum{grid-template-columns:auto 1fr 1fr}
  .bsum>.shoot{grid-column:1/-1;padding:14px}
}
`;
const head = patch(read('head.html'), '<title>Pin High</title>', '<title>Pin High playtest</title>');

const THREE_CDN = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
const html =
  '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n' +
  '<style>:root{color-scheme:light;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}html,body{margin:0}body{font:14px system-ui,sans-serif;background:#0f1f19}img{max-width:100%}[hidden]{display:none!important}</style>\n' +
  head +
  '<style>\n' +
  read('style.css') +
  '#rNext,#rHaz{display:none!important}\n' +
  B_CSS +
  '</style>\n</head>\n<body>\n' +
  body +
  '<script src="' +
  THREE_CDN +
  '"></script>\n<script>\n' +
  engine +
  '</script>\n<script>\n' +
  Object.values(files).join('') +
  '</script>\n</body>\n</html>\n';

// the same page without its own skeleton, for hosts that wrap it (as legacy dist/artifact.html)
const scripts = html.slice(html.indexOf('<script src='), html.indexOf('</body>'));
const artifact = head + '<style>\n' + read('style.css') + '#rNext,#rHaz{display:none!important}\n' + B_CSS + '</style>\n' + body + scripts;
fs.mkdirSync(path.join(__dirname, 'dist'), { recursive: true });
fs.writeFileSync(path.join(__dirname, 'dist/artifact.html'), artifact);
// the patched engine alone, for scripts/capture-golden.cjs v2 (engine parity with this playtest)
fs.writeFileSync(path.join(__dirname, 'dist/engine-v2.js'), engine);
const out = path.join(__dirname, 'dist/index.html');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
// offline copy for the headless smoke test (three.js from node_modules)
const three = path.join(__dirname, '../../../../legacy/node_modules/three/build/three.min.js');
if (fs.existsSync(three)) fs.writeFileSync(path.join(path.dirname(out), 'test.html'), html.replace(THREE_CDN, 'file://' + three));
console.log('wrote', path.relative(process.cwd(), out), (html.length / 1024).toFixed(0) + ' KB');
