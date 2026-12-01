/*
 * Xiangqi AI — game + application logic
 *
 * ES module. Imports { t, applyStaticI18n } from './i18n.js' and translates the
 * static markup on boot. All user-facing strings go through t(); AI prompt
 * strings intentionally remain English.
 *
 * Game: full xiangqi (Chinese chess) rules on a 9x10 board — generals
 * confined to the palace and forbidden to face each other on an open file,
 * advisors inside the palace, elephants blocked by their eye and unable to
 * cross the river, horses blocked by the orthogonal leg, chariots sliding
 * freely, cannons capturing only over exactly one screen, and soldiers
 * gaining sideways movement after crossing the river. Move generation
 * rejects any move leaving the general in check. Playable offline against
 * the built-in engine.
 *
 * Optional AI opponent via OpenAI-compatible endpoint; every AI move is
 * validated against the legal move list before being applied.
 * Storage: localStorage key 'xiangqi-ai'.
 */

import { t, applyStaticI18n } from './i18n.js';
const AI_LANG_NAME={en:'English',zh:'Chinese',hi:'Hindi',es:'Spanish',fr:'French',id:'Indonesian',pt:'Portuguese',ru:'Russian',ar:'Arabic',ja:'Japanese',ko:'Korean',vn:'Vietnamese'}[(document.documentElement.lang||'en').slice(0,2).toLowerCase()]||'English';
const AI_LANG_NOTE='\nWrite the "thought" field in '+AI_LANG_NAME+'.';


applyStaticI18n();

(function(){
'use strict';

/* ===== RULES START ===== */
const FILES='abcdefghi';
const MATE=100000;
/* Uppercase rows are Red, lowercase Black; index is row*9+file. */
const GLYPH={red:{k:'帥',a:'仕',e:'相',h:'馬',r:'車',c:'炮',p:'兵'},black:{k:'將',a:'士',e:'象',h:'馬',r:'車',c:'砲',p:'卒'}};
const NAME={k:'general',a:'advisor',e:'elephant',h:'horse',r:'chariot',c:'cannon',p:'soldier'};
const VAL={k:6000,r:600,c:300,h:280,e:120,a:120,p:70};
/* Ten strings of nine chars: rank 0 is Black's back rank, rank 9 Red's. */
const START_ROWS=['rheakaehr','.........','.c.....c.','p.p.p.p.p','.........','.........','P.P.P.P.P','.C.....C.','.........','RHEAKAEHR'];

let pieceSeq=0;
/** Generate a unique piece id used as the DOM element key.
 * @returns {string} new piece id */
function nid(){ return 'p'+(++pieceSeq); }
/** Opposite side.
 * @param {string} c 'red' or 'black'
 * @returns {string} the other color */
function other(c){ return c==='red'?'black':'red'; }
/** Board index to algebraic square name (file letter + rank digit).
 * @param {number} i index = rank*9+file
 * @returns {string} e.g. 'e4' */
function sq(i){ return FILES[i%9]+((i/9)|0); }

/** Build the starting position from START_ROWS into a 90-cell array.
 * @returns {Array<object|null>} cells; each piece {t,c,id} */
function initialCells(){
  const cells=new Array(90).fill(null);
  for(let y=0;y<10;y++){
    for(let x=0;x<9;x++){
      const ch=START_ROWS[y][x];
      if(ch==='.') continue;
      cells[y*9+x]={t:ch.toLowerCase(),c:ch===ch.toUpperCase()?'red':'black',id:nid()};
    }
  }
  return cells;
}

/** @param {number} x file 0-8 @param {number} y rank 0-9 @returns {boolean} on-board? */
function inBounds(x,y){ return x>=0&&x<9&&y>=0&&y<10; }
/** @param {string} c color @param {number} x @param {number} y @returns {boolean} inside the 3x3 palace */
function inPalace(c,x,y){
  if(x<3||x>5) return false;
  return c==='red' ? (y>=7&&y<=9) : (y>=0&&y<=2);
}
/** @param {string} c color @param {number} y rank @returns {boolean} on own side of the river */
function onOwnHalf(c,y){ return c==='red'? y>=5 : y<=4; }

/** Pseudo-legal destinations for the piece at index i — all piece rules but
 * no check test. Inner push() returns false on blockers so sliders stop after a capture.
 * @param {Array<object|null>} cells board
 * @param {number} i piece index
 * @returns {number[]} destination indices */
function pseudoMoves(cells,i){
  const p=cells[i];
  if(!p) return [];
  const x=i%9, y=(i/9)|0, out=[];
  /** Try to add destination (nx,ny); false on blocker or edge so slider loops stop.
     * @returns {boolean} true while the ray may continue */
  function push(nx,ny){
    if(!inBounds(nx,ny)) return false;
    const j=ny*9+nx, q=cells[j];
    if(q && q.c===p.c) return false;
    out.push(j);
    return !q;
  }
  switch(p.t){
    case 'r': {
      const dirs=[[1,0],[-1,0],[0,1],[0,-1]];
      for(let k=0;k<4;k++){
        const dx=dirs[k][0], dy=dirs[k][1];
        let nx=x+dx, ny=y+dy;
        while(push(nx,ny)){ nx+=dx; ny+=dy; }
      }
      break;
    }
    case 'c': {
      /* screen flips on the first piece; a later enemy piece is the only capture. */
      const dirs=[[1,0],[-1,0],[0,1],[0,-1]];
      for(let k=0;k<4;k++){
        const dx=dirs[k][0], dy=dirs[k][1];
        let nx=x+dx, ny=y+dy, screen=false;
        while(inBounds(nx,ny)){
          const j=ny*9+nx, q=cells[j];
          if(!screen){
            if(!q) out.push(j);
            else screen=true;
          } else if(q){
            if(q.c!==p.c) out.push(j);
            break;
          }
          nx+=dx; ny+=dy;
        }
      }
      break;
    }
    case 'h': {
      /* Each tuple is destination delta plus the orthogonal leg that must be empty. */
      const steps=[[1,2,0,1],[-1,2,0,1],[1,-2,0,-1],[-1,-2,0,-1],[2,1,1,0],[2,-1,1,0],[-2,1,-1,0],[-2,-1,-1,0]];
      for(let k=0;k<8;k++){
        const dx=steps[k][0], dy=steps[k][1], bx=steps[k][2], by=steps[k][3];
        const nx=x+dx, ny=y+dy;
        if(!inBounds(nx,ny)) continue;
        if(cells[(y+by)*9+(x+bx)]) continue;
        const q=cells[ny*9+nx];
        if(q && q.c===p.c) continue;
        out.push(ny*9+nx);
      }
      break;
    }
    case 'e': {
      /* The midpoint eye must be empty and the landing point cannot cross the river. */
      const diag=[[2,2],[2,-2],[-2,2],[-2,-2]];
      for(let k=0;k<4;k++){
        const nx=x+diag[k][0], ny=y+diag[k][1];
        if(!inBounds(nx,ny)) continue;
        if(!onOwnHalf(p.c,ny)) continue;
        if(cells[(y+diag[k][1]/2)*9+(x+diag[k][0]/2)]) continue;
        const q=cells[ny*9+nx];
        if(q && q.c===p.c) continue;
        out.push(ny*9+nx);
      }
      break;
    }
    case 'a': {
      const diag=[[1,1],[1,-1],[-1,1],[-1,-1]];
      for(let k=0;k<4;k++){
        const nx=x+diag[k][0], ny=y+diag[k][1];
        if(!inPalace(p.c,nx,ny)) continue;
        const q=cells[ny*9+nx];
        if(q && q.c===p.c) continue;
        out.push(ny*9+nx);
      }
      break;
    }
    case 'k': {
      const dirs=[[1,0],[-1,0],[0,1],[0,-1]];
      for(let k=0;k<4;k++){
        const nx=x+dirs[k][0], ny=y+dirs[k][1];
        if(!inPalace(p.c,nx,ny)) continue;
        const q=cells[ny*9+nx];
        if(q && q.c===p.c) continue;
        out.push(ny*9+nx);
      }
      /* flying general: an open file lets the general take the other general */
      for(let s=-1;s<=1;s+=2){
        let ny=y+s;
        while(inBounds(x,ny)){
          const q=cells[ny*9+x];
          if(q){
            if(q.t==='k' && q.c!==p.c) out.push(ny*9+x);
            break;
          }
          ny+=s;
        }
      }
      break;
    }
    case 'p': {
      /* Soldiers gain sideways moves only after crossing into enemy territory. */
      const fwd = p.c==='red' ? -1 : 1;
      push(x,y+fwd);
      const crossed = p.c==='red' ? y<=4 : y>=5;
      if(crossed){ push(x-1,y); push(x+1,y); }
      break;
    }
  }
  return out;
}

/** Locate a side's general.
 * @param {Array} cells board @param {string} color
 * @returns {number} index or -1 if missing */
function kingIndex(cells,color){
  for(let i=0;i<90;i++){
    const p=cells[i];
    if(p && p.t==='k' && p.c===color) return i;
  }
  return -1;
}

/** True when `color`'s general is attacked (or missing).
 * @param {Array} cells board @param {string} color side to test
 * @returns {boolean} */
function isCheck(cells,color){
  const k=kingIndex(cells,color);
  if(k<0) return true;
  /* Try every enemy pseudo-move against the general square; 90 squares is cheap here. */
  for(let i=0;i<90;i++){
    const p=cells[i];
    if(!p || p.c===color) continue;
    if(pseudoMoves(cells,i).indexOf(k)>=0) return true;
  }
  return false;
}

/** Fully legal moves: each pseudo-move is temporarily played, the general
 * re-tested for check, then the board restored.
 * @param {Array} cells board @param {string} color side to move
 * @returns {Array<{from:number,to:number,cap:string|null}>} */
function legalMoves(cells,color){
  const res=[];
  for(let i=0;i<90;i++){
    const p=cells[i];
    if(!p || p.c!==color) continue;
    const moves=pseudoMoves(cells,i);
    for(let k=0;k<moves.length;k++){
      const j=moves[k];
      const cap=cells[j];
      cells[j]=p; cells[i]=null;
      const ok=!isCheck(cells,color);
      cells[i]=p; cells[j]=cap;
      if(ok) res.push({from:i,to:j,cap:cap?cap.t:null});
    }
  }
  return res;
}

/** Apply mv to cells and return an undo closure restoring both squares exactly.
 * @param {Array} cells board @param {object} mv {from,to}
 * @returns {function} undo() */
function doMove(cells,mv){
  const from=cells[mv.from], cap=cells[mv.to];
  cells[mv.to]=from; cells[mv.from]=null;
  return function(){ cells[mv.from]=from; cells[mv.to]=cap; };
}

/** Static score (material + soldier advancement) from `color`'s perspective.
 * @param {Array} cells board @param {string} color
 * @returns {number} score */
function evaluate(cells,color){
  let s=0;
  for(let i=0;i<90;i++){
    const p=cells[i];
    if(!p) continue;
    let v=VAL[p.t];
    if(p.t==='p'){
      const y=(i/9)|0;
      /* Reward soldiers for advancing and a little more after river crossing. */
      v += (p.c==='red' ? 9-y : y)*5;
      if(p.c==='red' ? y<=4 : y>=5) v+=15;
    }
    s += p.c===color ? v : -v;
  }
  return s;
}

/** Sort moves capture-first (by victim value) to improve alpha-beta cutoffs.
 * @param {Array} cells board (unused, kept for symmetry) @param {Array} moves
 * @returns {Array} the same array, sorted in place */
function orderMoves(cells,moves){
  moves.sort(function(a,b){
    const av=a.cap?VAL[a.cap]:0, bv=b.cap?VAL[b.cap]:0;
    return bv-av;
  });
  return moves;
}

/** Negamax with alpha-beta pruning; ctx enforces node/time caps (sets ctx.stop).
 * @param {Array} cells board @param {number} depth plies left
 * @param {number} alpha @param {number} beta
 * @param {string} color side to move @param {object} ctx {nodes,deadline,stop}
 * @param {number} ply current ply (for mate-distance scoring)
 * @returns {number} score; -MATE+ply on being mated */
function negamax(cells,depth,alpha,beta,color,ctx,ply){
  ctx.nodes++;
  /* Hard node/time caps keep the fallback engine responsive on weak devices. */
  if(ctx.nodes>26000 || ((ctx.nodes & 255)===0 && performance.now()>ctx.deadline)){
    ctx.stop=true;
    return evaluate(cells,color);
  }
  if(depth<=0) return evaluate(cells,color);
  const moves=orderMoves(cells,legalMoves(cells,color));
  if(!moves.length) return -MATE+ply;
  let best=-Infinity;
  for(let k=0;k<moves.length;k++){
    const undo=doMove(cells,moves[k]);
    const sc=-negamax(cells,depth-1,-beta,-alpha,other(color),ctx,ply+1);
    undo();
    if(sc>best) best=sc;
    if(best>alpha) alpha=best;
    if(alpha>=beta) break;
    if(ctx.stop) break;
  }
  return best;
}

/** Built-in fallback engine: each root move searched at fixed depth within a
 * ~420ms budget; near-tied moves are pooled so play varies.
 * @param {Array} cells board @param {string} color side to move
 * @returns {object|null} chosen {from,to,cap} or null if no moves */
function localMove(cells,color){
  const root=orderMoves(cells,legalMoves(cells,color));
  if(!root.length) return null;
  const ctx={nodes:0,stop:false,deadline:performance.now()+420};
  let best=root[0], bestScore=-Infinity, alpha=-Infinity;
  let pool=[root[0]];
  for(let k=0;k<root.length;k++){
    const undo=doMove(cells,root[k]);
    const sc=-negamax(cells,3,-Infinity,-alpha,other(color),ctx,1);
    undo();
    if(ctx.stop) break;
    if(sc>bestScore+0.5){ bestScore=sc; best=root[k]; pool=[root[k]]; }
    else if(Math.abs(sc-bestScore)<=0.5) pool.push(root[k]);
    if(sc>alpha) alpha=sc;
  }
  /* Near-equal root moves are pooled so the engine does not always pick the same line. */
  if(pool.length>1 && Math.random()<0.45) best=pool[(Math.random()*pool.length)|0];
  return best;
}
/* ===== RULES END ===== */

/** querySelector shorthand.
 * @param {string} s selector @param {Element} [r] root (default document)
 * @returns {Element|null} */
const $=(s,r)=>(r||document).querySelector(s);
/** querySelectorAll → Array shorthand.
 * @param {string} s selector @param {Element} [r] root
 * @returns {Element[]} */
const $$=(s,r)=>Array.from((r||document).querySelectorAll(s));
/** HTML-escape a value for safe insertion into markup.
 * @param {*} s @returns {string} */
const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
/** Promise delay.
 * @param {number} ms @returns {Promise<void>} */
const sleep=ms=>new Promise(r=>setTimeout(r,ms));

const LS_KEY='xiangqi-ai';
const DEFAULT_CFG={baseUrl:'',apiKey:'',model:'',temperature:0.4,undoAi:false};
const S={cfg:Object.assign({},DEFAULT_CFG)};

/** Persist S.cfg to localStorage; ignores quota/private-mode failures. */
function saveCfg(){
  try{ localStorage.setItem(LS_KEY,JSON.stringify({cfg:S.cfg})); }catch(e){}
}
/** Load saved cfg into S.cfg merged over defaults; corrupt data is ignored. */
function loadCfg(){
  let d=null;
  try{ d=JSON.parse(localStorage.getItem(LS_KEY)||'null'); }catch(e){ d=null; }
  if(d && d.cfg) S.cfg=Object.assign({},DEFAULT_CFG,d.cfg);
}
/** True when baseUrl+model are set and a key exists — unless the endpoint is a
 * keyless custom host (only api.openai.com requires a bearer key).
 * @returns {boolean} */
function modelReady(){
  /* Custom endpoints may be keyless; OpenAI's hosted API requires a bearer key. */
  const c=S.cfg;
  if(!String(c.baseUrl||'').trim() || !String(c.model||'').trim()) return false;
  if(c.apiKey && c.apiKey.trim()) return true;
  return !/api\.openai\.com/i.test(c.baseUrl);
}
/** Normalize a user-entered base URL into a .../chat/completions endpoint.
 * @param {string} raw @returns {string} endpoint URL or '' */
function resolveEndpoint(raw){
  let u=String(raw||'').trim().replace(/\s+/g,'');
  if(!u) return '';
  u=u.replace(/\/+$/,'');
  if(/\/chat\/completions$/i.test(u)) return u;
  if(/\/v\d+[a-z0-9]*$/i.test(u)) return u+'/chat/completions';
  return u+'/v1/chat/completions';
}
/** Derive the .../models listing URL from the configured base URL.
 * @returns {string} */
function modelsEndpoint(){
  return resolveEndpoint(S.cfg.baseUrl).replace(/\/chat\/completions$/i,'')+'/models';
}
/** JSON content headers plus Bearer auth when an API key is configured.
 * @param {object} cfg @returns {object} headers */
function authHeaders(cfg){
  const h={'Content-Type':'application/json'};
  if(cfg.apiKey && cfg.apiKey.trim()) h.Authorization='Bearer '+cfg.apiKey.trim();
  return h;
}
/** Map a fetch failure to a localized message (timeout / HTTP status / unreachable).
 * @param {*} err @returns {string} */
function describeFetchError(err){
  if(err && err.name==='AbortError') return t('err.timeout');
  if(err && err.status) return err.message;
  if(err instanceof TypeError) return t('err.unreachable');
  return (err && err.message) || t('err.generic');
}

/** POST one chat-completions request (25s abort) and return assistant text.
 * Throws localized Errors on network, HTTP, non-JSON, or empty replies.
 * @param {Array} messages chat messages @param {object} [opts] {temperature,maxTokens}
 * @returns {Promise<string>} reply content */
async function chat(messages,opts){
  opts=opts||{};
  const url=resolveEndpoint(S.cfg.baseUrl);
  if(!url) throw new Error(t('err.noEndpointUrl'));
  const body={
    model:S.cfg.model,
    messages:messages,
    temperature: opts.temperature!=null ? opts.temperature : Number(S.cfg.temperature),
    max_tokens: opts.maxTokens || 220,
    stream:false
  };
  const ctrl=typeof AbortController!=='undefined' ? new AbortController() : null;
  const timer=ctrl ? setTimeout(function(){ ctrl.abort(); },25000) : null;
  let res;
  try{
    res=await fetch(url,{method:'POST',headers:authHeaders(S.cfg),body:JSON.stringify(body),signal:ctrl?ctrl.signal:undefined});
  }catch(err){
    if(timer) clearTimeout(timer);
    throw new Error(describeFetchError(err));
  }
  if(timer) clearTimeout(timer);
  if(!res.ok){
    let detail='';
    try{
      const txt=await res.text();
      try{
        const j=JSON.parse(txt);
        detail=(j && j.error && (j.error.message||j.error)) || j.message || '';
      }catch(e2){ detail=txt; }
    }catch(e3){}
    const err=new Error(t('err.requestFailed',{status:res.status})+(detail?': '+String(detail).slice(0,240):''));
    err.status=res.status;
    throw err;
  }
  let data;
  try{ data=await res.json(); }
  catch(e4){ throw new Error(t('err.notJson')); }
  const msg=data && data.choices && data.choices[0] && data.choices[0].message;
  let content=msg ? msg.content : '';
  if(Array.isArray(content)) content=content.map(c=>(c && (c.text||c.content)) || '').join('');
  content=String(content||'').trim();
  if(!content) throw new Error(t('err.emptyReply'));
  return content;
}

/* ------------------------------------------------------------------ *
 * Game state
 * ------------------------------------------------------------------ */
const G={
  cells:initialCells(),
  turn:'red',
  player:'red',
  started:false,
  over:false,
  winner:null,
  result:'',
  selected:-1,
  last:null,
  moves:[],
  thinking:false,
  note:'',
  thought:''
};

const pieceEls=new Map();
let aiTimer=null;

/** True when the human plays Black, so display coordinates are mirrored.
 * @returns {boolean} */
function flipped(){ return G.player==='black'; }
/** Canonical index → display {x,y}; mirrors both axes for a Black human player.
 * @param {number} i @returns {{x:number,y:number}} */
function disp(i){
  const x=i%9, y=(i/9)|0;
  return flipped() ? {x:8-x,y:9-y} : {x:x,y:y};
}

/** Render grid lines, river text, palace diagonals, and star-point markers as
 * SVG into #grid. Coordinates are board units (0-8 x 0-9). */
function drawGrid(){
  const parts=[];
  /** Append an SVG <line> segment to the parts list.
     * @param {number} x1 @param {number} y1 @param {number} x2 @param {number} y2 */
  function line(x1,y1,x2,y2){ parts.push('<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+'"/>'); }
  for(let y=0;y<10;y++) line(0,y,8,y);
  for(let x=0;x<9;x++){
    if(x===0||x===8) line(x,0,x,9);
    else { line(x,0,x,4); line(x,5,x,9); }
  }
  line(3,0,5,2); line(5,0,3,2);
  line(3,7,5,9); line(5,7,3,9);
  parts.push('<rect x="-0.43" y="-0.43" width="8.86" height="9.86"/>');

  const marks=[[1,2],[7,2],[1,7],[7,7],[0,3],[2,3],[4,3],[6,3],[8,3],[0,6],[2,6],[4,6],[6,6],[8,6]];
  const g=0.09, t=0.1;
  for(let m=0;m<marks.length;m++){
    const mx=marks[m][0], my=marks[m][1];
    const corners=[[-1,-1],[1,-1],[-1,1],[1,1]];
    for(let k=0;k<4;k++){
      const sx=corners[k][0], sy=corners[k][1];
      if((mx===0 && sx<0) || (mx===8 && sx>0)) continue;
      parts.push('<path d="M'+(mx+sx*g)+' '+(my+sy*(g+t))+'L'+(mx+sx*g)+' '+(my+sy*g)+'L'+(mx+sx*(g+t))+' '+(my+sy*g)+'"/>');
    }
  }
  parts.push('<text class="river" x="2.1" y="4.73">楚 河</text>');
  parts.push('<text class="river" x="5.9" y="4.73">漢 界</text>');
  $('#grid').innerHTML=parts.join('');
}

/** Reconcile #pieces with G.cells: create/move/flag pieces, animate captured
 * ones out, and mark the side-to-move general when in check. */
function renderPieces(){
  const layer=$('#pieces');
  const turnCheck=G.started && !G.over && isCheck(G.cells,G.turn);
  const seen={};
  for(let i=0;i<90;i++){
    const p=G.cells[i];
    if(!p) continue;
    seen[p.id]=1;
    let el=pieceEls.get(p.id);
    if(!el){
      el=document.createElement('div');
      el.className='piece '+p.c+' enter';
      el.innerHTML='<span class="disc"><svg viewBox="0 0 100 100" aria-hidden="true"><text x="50" y="50" text-anchor="middle" dominant-baseline="central">'+GLYPH[p.c][p.t]+'</text></svg></span>';
      layer.appendChild(el);
      pieceEls.set(p.id,el);
      (function(node){ setTimeout(function(){ node.classList.remove('enter'); },360); })(el);
    }
    const d=disp(i);
    el.style.setProperty('--x',d.x);
    el.style.setProperty('--y',d.y);
    el.classList.toggle('sel',G.selected===i);
    el.classList.toggle('check',turnCheck && p.t==='k' && p.c===G.turn);
  }
  const dead=[];
  pieceEls.forEach(function(el,id){ if(!seen[id]) dead.push([id,el]); });
  dead.forEach(function(pair){
    const id=pair[0], el=pair[1];
    el.classList.remove('sel');
    el.classList.add('dead');
    setTimeout(function(){ if(el.parentNode) el.parentNode.removeChild(el); pieceEls.delete(id); },340);
  });
}

/** Draw last-move shading and legal-destination dots/captures for the
 * selected piece (only on the human's turn), in display coordinates. */
function renderHints(){
  const out=[];
  const shade=[];
  if(G.started && G.last){
    const a=disp(G.last.from), b=disp(G.last.to);
    shade.push('<i class="mk last" style="--x:'+a.x+';--y:'+a.y+'"></i>');
    shade.push('<i class="mk last" style="--x:'+b.x+';--y:'+b.y+'"></i>');
  }
  if(G.started && !G.over && G.selected>=0 && G.turn===G.player){
    const moves=legalMoves(G.cells,G.turn);
    for(let k=0;k<moves.length;k++){
      if(moves[k].from!==G.selected) continue;
      const d=disp(moves[k].to);
      out.push('<i class="mk '+(moves[k].cap?'cap':'dot')+'" style="--x:'+d.x+';--y:'+d.y+'"></i>');
    }
  }
  $('#hints').innerHTML=out.join('');
  $('#shade').innerHTML=shade.join('');
}

/** Update the turn chip, check badge, hint line, AI thought bubble, undo
 * button state, and the board's interactive class. */
function renderStatus(){
  const inCheck=G.started && !G.over && isCheck(G.cells,G.turn);
  const dot=$('#turnDot');
  const chip=$('#turnChip');
  const sub=$('#turnSub');

  if(!G.started){
    chip.textContent=t('status.ready');
    sub.textContent=t('status.chooseStarter');
    dot.className='turnDot';
  }else if(G.over){
    chip.textContent=(G.winner===G.player?t('status.youWin'):t('status.aiWins'));
    sub.textContent=t('side.wins',{side:t(G.winner==='red'?'color.red':'color.black')});
    dot.className='turnDot done';
  }else{
    chip.textContent=(G.turn===G.player ? t('status.yourMove') : (G.thinking?t('status.aiThinking'):t('status.aiToMove')));
    sub.textContent=t(G.turn==='red'?'color.red':'color.black')+(inCheck?t('status.checkSuffix'):'');
    dot.className='turnDot '+(G.turn==='red'?'red':'black')+(G.thinking?' thinking':'');
  }

  const badge=$('#checkBadge');
  badge.hidden=!(inCheck && !G.over);

  $('#hintLine').textContent = !G.started
    ? t('hint.notStarted')
    : (G.over ? t('hint.over')
      : (G.thinking ? t('hint.validating') : (G.turn===G.player ? t('hint.yourTurn') : t('hint.aiTurn'))));

  const thought=$('#thought');
  if(G.note){
    thought.hidden=false;
    thought.innerHTML='<b>AI</b>'+esc(G.note);
  }else if(G.thought && G.started && !G.over){
    thought.hidden=false;
    thought.innerHTML='<b>AI</b>'+esc(G.thought);
  }else{
    thought.hidden=true;
    thought.textContent='';
  }

  $('#undoBtn').disabled=!G.moves.length || G.thinking;
  $('#board').className='board'+(G.started && !G.over && !G.thinking && G.turn===G.player ? ' act' : '');
}

/** Rebuild the move-list DOM from G.moves and scroll to the newest entry. */
function renderLog(){
  const list=$('#moveList');
  if(!G.moves.length){
    list.innerHTML='<li class="mvEmpty">'+esc(t('log.empty'))+'</li>';
  }else{
    list.innerHTML=G.moves.map(function(m,k){
      return '<li class="mv"><span class="mvNo">'+(k+1)+'</span>'
        +'<span class="mvGlyph '+m.c+'">'+GLYPH[m.c][m.t]+'</span>'
        +'<span class="mvTxt">'+sq(m.from)+' → '+sq(m.to)+(m.cap?' ×':'')+'</span>'
        +(m.note?'<span class="mvNote" title="'+esc(m.note)+'">✦</span>':'')
        +'</li>';
    }).join('');
    list.scrollTop=list.scrollHeight;
  }
  $('#moveCount').textContent=G.moves.length;
}

/** Re-render every board widget after a state change. */
function renderAll(){
  renderPieces();
  renderHints();
  renderStatus();
  renderLog();
}

/** Convert a pointer event to a canonical board index: snaps to the nearest
 * intersection and un-mirrors coordinates for a Black human player.
 * @param {PointerEvent} ev @returns {number} index rank*9+file */
function pointFromEvent(ev){
  const r=$('#board').getBoundingClientRect();
  /* Pieces sit on intersections, so snap the click to the nearest grid point. */
  let x=Math.round((ev.clientX-r.left)/r.width*9-0.5);
  let y=Math.round((ev.clientY-r.top)/r.height*10-0.5);
  x=Math.max(0,Math.min(8,x));
  y=Math.max(0,Math.min(9,y));
  if(flipped()){ x=8-x; y=9-y; }
  return y*9+x;
}

/** Explain why from→to is not legal for the side to move.
 * @param {number} from @param {number} to @returns {string} localized reason */
function illegalReason(from,to){
  const p=G.cells[from], q=G.cells[to];
  if(!p) return t('illegal.noPiece');
  if(p.c!==G.turn) return t('illegal.notYours');
  if(q && q.c===p.c) return t('illegal.ownPiece');
  if(pseudoMoves(G.cells,from).indexOf(to)<0) return t('illegal.cannotMove',{piece:t('piece.'+p.t)});
  return t('illegal.leavesCheck');
}

/** Animate a rejected piece onto the target square, back, plus a shake.
 * @param {number} from @param {number} to */
function rejectBounce(from,to){
  const p=G.cells[from];
  if(!p) return;
  const el=pieceEls.get(p.id);
  if(!el) return;
  const a=disp(from), b=disp(to);
  el.style.setProperty('--x',b.x);
  el.style.setProperty('--y',b.y);
  setTimeout(function(){
    el.style.setProperty('--x',a.x);
    el.style.setProperty('--y',a.y);
    el.classList.add('shake');
    setTimeout(function(){ el.classList.remove('shake'); },360);
  },150);
}

/** Handle a tap-tap move: select own pieces, commit a legal move, or
 * bounce + toast an illegal one. @param {number} from @param {number} to */
function attemptMove(from,to){
  if(from===to) return;
  const target=G.cells[to];
  if(target && target.c===G.turn){ G.selected=to; renderPieces(); renderHints(); return; }
  const legal=legalMoves(G.cells,G.turn);
  let mv=null;
  for(let k=0;k<legal.length;k++){
    if(legal[k].from===from && legal[k].to===to){ mv=legal[k]; break; }
  }
  if(!mv){
    const reason=illegalReason(from,to);
    rejectBounce(from,to);
    toast(t('toast.illegal')+' '+reason);
    G.selected=-1;
    renderPieces(); renderHints(); renderStatus();
    return;
  }
  commitMove(mv,'');
}

/* drag a piece, or tap it and then tap its destination */
let dragState=null;

/** Pointerdown: select a friendly piece and arm a possible drag; warns when
 * it isn't the player's turn or the piece belongs to the AI. @param {PointerEvent} ev */
function boardPointerDown(ev){
  if(!G.started || G.over) return;
  if(ev.button!=null && ev.button>0) return;
  if(G.thinking || G.turn!==G.player){
    toast(t('toast.waitAI'));
    return;
  }
  const i=pointFromEvent(ev);
  const p=G.cells[i];
  dragState={from:-1,id:null,x:ev.clientX,y:ev.clientY,moved:false,wasSelected:false};
  if(p && p.c===G.turn){
    dragState.from=i;
    dragState.id=p.id;
    dragState.wasSelected=(G.selected===i);
    if(!dragState.wasSelected){ G.selected=i; renderPieces(); renderHints(); }
    const board=$('#board');
    if(board.setPointerCapture){
      try{ board.setPointerCapture(ev.pointerId); }catch(e){}
    }
    if(ev.cancelable) ev.preventDefault();
  }else if(G.selected<0 && p){
    toast(t('toast.aiPiece'));
  }
}

/** Pointermove: past a 6px threshold, drag the piece 1:1 under the pointer
 * via inline transform (bypasses the piece transition). @param {PointerEvent} ev */
function boardPointerMove(ev){
  const d=dragState;
  if(!d || d.from<0) return;
  const dx=ev.clientX-d.x, dy=ev.clientY-d.y;
  if(!d.moved && Math.abs(dx)+Math.abs(dy)<6) return;
  d.moved=true;
  const el=pieceEls.get(d.id);
  if(!el) return;
  const r=$('#board').getBoundingClientRect();
  const home=disp(d.from);
  const cx=r.left+(home.x+0.5)*r.width/9;
  const cy=r.top+(home.y+0.5)*r.height/10;
  el.classList.add('dragging');
  /* Inline transform bypasses the piece transition for 1:1 pointer tracking. */
  el.style.transform='translate(-50%,-50%) translate('+(ev.clientX-cx)+'px,'+(ev.clientY-cy)+'px) scale(1.07)';
  if(ev.cancelable) ev.preventDefault();
}

/** Pointerup: commit a drag, or resolve tap-tap selection; a bare tap on the
 * selected piece deselects it. @param {PointerEvent} ev */
function boardPointerUp(ev){
  const d=dragState;
  dragState=null;
  if(!d) return;
  const el=d.id ? pieceEls.get(d.id) : null;
  if(el){ el.classList.remove('dragging'); el.style.transform=''; }
  if(!G.started || G.over || G.thinking || G.turn!==G.player) return;
  const to=pointFromEvent(ev);
  if(d.from>=0){
    if(d.moved){
      if(to!==d.from) attemptMove(d.from,to);
      return;
    }
    if(d.wasSelected){ G.selected=-1; renderPieces(); renderHints(); }
    return;
  }
  if(G.selected>=0){ attemptMove(G.selected,to); return; }
}

/** Pointercancel: abort any in-progress drag and clear selection. */
function boardPointerCancel(){
  const d=dragState;
  dragState=null;
  if(!d || !d.id) return;
  const el=pieceEls.get(d.id);
  if(el){ el.classList.remove('dragging'); el.style.transform=''; }
  G.selected=-1;
  renderPieces(); renderHints();
}

/** Apply a legal move to G, record it (keeping the captured piece object for
 * undo), flip the turn, then finish the turn.
 * @param {object} mv {from,to,cap} @param {string} note AI remark or '' */
function commitMove(mv,note){
  const p=G.cells[mv.from];
  /* Keep the captured piece object so undo can restore its identity and glyph. */
  const capP=G.cells[mv.to]||null;
  G.cells[mv.to]=p;
  G.cells[mv.from]=null;
  G.moves.push({from:mv.from,to:mv.to,t:p.t,c:p.c,id:p.id,cap:capP?capP.t:null,capP:capP,note:note||''});
  G.last={from:mv.from,to:mv.to};
  G.selected=-1;
  G.turn=other(G.turn);
  if(note) G.thought=note;
  G.note='';
  renderAll();
  finishTurn();
}

/** After each move: detect no-legal-moves (xiangqi has no stalemate escape —
 * the side without moves loses even without check) and kick the AI if needed. */
function finishTurn(){
  const next=legalMoves(G.cells,G.turn);
  /* Xiangqi has no stalemate escape: no legal move loses even without check. */
  if(!next.length){
    endGame(isCheck(G.cells,G.turn) ? t('end.kickerCheckmate') : t('end.kickerNoMoves'), isCheck(G.cells,G.turn));
    return;
  }
  if(isCheck(G.cells,G.turn)) G.note=t('note.check');
  renderStatus();
  maybeAI();
}

/** Mark the game over — the side to move ran out of moves, so the OTHER side
 * wins — and show the end dialog.
 * @param {string} reason kicker text @param {boolean} mate true if checkmate */
function endGame(reason,mate){
  G.over=true;
  G.thinking=false;
  /* G.turn is the side with no legal move, so the other side wins. */
  G.winner=other(G.turn);
  G.result=reason;
  G.selected=-1;
  renderAll();
  const winnerName=t(G.winner==='red'?'color.red':'color.black');
  const loserName=t(G.winner==='red'?'color.black':'color.red');
  const headline=(G.winner===G.player?t('end.headlineYouWin'):t('end.headlineAiWins'));
  const moveNo=Math.ceil(G.moves.length/2);
  const body=mate
    ? t(moveNo===1?'end.bodyMateOne':'end.bodyMateMany',{n:moveNo,winner:winnerName})
    : t('end.bodyStalemate',{loser:loserName,winner:winnerName});

  $('#endKicker').textContent=reason;
  $('#endHeadline').textContent=headline;
  $('#endBody').textContent=body;
  $('#endDialog').hidden=false;
  $('#endClose').focus();
}

/** Schedule an AI move shortly if the game is live and it's the AI's turn. */
function maybeAI(){
  if(!G.started || G.over || G.thinking) return;
  if(G.turn===G.player) return;
  clearTimeout(aiTimer);
  aiTimer=setTimeout(function(){ aiMove(); },430);
}

/** Run one AI turn: ask the model when configured, else fall back to the local
 * engine; re-validate the proposed move against the legal list before commit.
 * @returns {Promise<void>} */
async function aiMove(){
  if(!G.started || G.over || G.thinking || G.turn===G.player) return;
  let legal=legalMoves(G.cells,G.turn);
  if(!legal.length){ endGame(t('end.kickerNoMoves'),false); return; }

  G.thinking=true;
  G.note='';
  renderStatus();

  const started=performance.now();
  let mv=null, note='';

  if(modelReady()){
    try{
      const reply=await requestModelMove(legal);
      if(reply){ mv=reply.mv; note=reply.thought||''; }
      else {
        G.note=t('ai.noteNoLegal');
        toast(t('toast.modelIllegal'));
      }
    }catch(err){
      G.note=t('ai.noteEndpointError',{err:describeFetchError(err)});
      toast(t('toast.aiFailed',{err:describeFetchError(err)}));
    }
  }

  if(!mv){
    G.note=G.note||t('ai.noteEngineChoosing');
    renderStatus();
    await sleep(60);
    mv=localMove(G.cells,G.turn);
  }

  /* Keep a minimum think time even when the local engine answers quickly. */
  const wait=Math.max(0,520-(performance.now()-started));
  if(wait>0) await sleep(wait);

  legal=legalMoves(G.cells,G.turn);
  let chosen=null;
  for(let k=0;k<legal.length;k++){
    if(mv && legal[k].from===mv.from && legal[k].to===mv.to){ chosen=legal[k]; break; }
  }
  G.thinking=false;
  if(!chosen){
    /* the proposed move was illegal: reverse it and pick again */
    G.note=t('ai.noteRejected');
    renderStatus();
    chosen=localMove(G.cells,G.turn) || legal[0];
    if(!chosen){ endGame(t('end.kickerNoMoves'),false); return; }
  }
  G.thought = note || G.thought;
  G.note='';
  commitMove(chosen,note);
}

/* ------------------------------------------------------------------ *
 * Asking the model
 * ------------------------------------------------------------------ */
const AI_SYSTEM=[
  'You are a strong Chinese chess (xiangqi) player.',
  'Rules: the general is confined to the 3x3 palace and the two generals may never face each other on an open file; advisors move one point diagonally inside the palace; elephants move two points diagonally (the eye must be clear) and may not cross the river; horses move one point orthogonally then one point diagonally outward and are blocked by a piece on the orthogonal step; chariots slide any distance orthogonally; cannons slide like chariots but capture only with exactly one piece between; soldiers move one point forward, and after crossing the river may also move one point sideways. A move that leaves your own general in check is illegal.',
  'You will be given the position and the complete list of legal moves. Choose one move from that list and copy it verbatim.',
  'Reply with one JSON object and nothing else: {"move":"<from><to>","thought":"<12 words at most>"}'
].join('\n');

/** Render the position as a text grid for the model prompt
 * (uppercase = Red). @param {Array} cells @returns {string} */
function boardText(cells){
  const rows=['    a b c d e f g h i'];
  for(let y=0;y<10;y++){
    let s='';
    for(let x=0;x<9;x++){
      const p=cells[y*9+x];
      s+=(p ? (p.c==='red'?p.t.toUpperCase():p.t) : '.')+' ';
    }
    rows.push(String(y)+'   '+s.replace(/\s+$/,''));
  }
  return rows.join('\n');
}

/** Build the user prompt: side to move, move number, board text, the complete
 * legal move list to copy from, and the JSON reply format.
 * @param {Array} legal legal moves @returns {string} */
function aiPrompt(legal){
  const mine=G.turn==='red'?'Red':'Black';
  const list=legal.map(function(m){ return sq(m.from)+sq(m.to); }).join(' ');
  return [
    'You are playing '+mine+' and it is your turn. Move number '+(G.moves.length+1)+'.',
    '',
    'POSITION — files a to i run left to right; rank 0 is the top row (Black back rank) and rank 9 the bottom row (Red back rank). Uppercase pieces are Red, lowercase are Black.',
    boardText(G.cells),
    '',
    'LEGAL MOVES (copy exactly one of these, in the form <from><to>):',
    list,
    '',
    'Questions to weigh: is my general safe, can I win material, which of my pieces is badly placed?',
    'Reply with JSON only: {"move":"<from><to>","thought":"<12 words>"}'
  ].join('\n');
}

/** Extract {move,thought} from a model reply: tolerates markdown fences, scans
 * for the first balanced JSON object, or falls back to a bare from→to pattern.
 * @param {string} raw @returns {{move:string,thought:string}} */
function parseMoveReply(raw){
  const s=String(raw||'').replace(/```(?:json)?/gi,'');
  let obj=null;
  const start=s.indexOf('{');
  if(start>=0){
    let depth=0, end=-1;
    for(let i=start;i<s.length;i++){
      if(s[i]==='{') depth++;
      else if(s[i]==='}'){ depth--; if(!depth){ end=i; break; } }
    }
    if(end>start){
      try{ obj=JSON.parse(s.slice(start,end+1)); }catch(e){ obj=null; }
    }
  }
  let move=obj && (obj.move||obj.bestmove||obj.best_move);
  const thought=obj && (obj.thought||obj.reason||obj.why||'');
  if(!move){
    const m=s.match(/([a-i])\s*([0-9])\s*(?:-|–|—|>|to|→)?\s*([a-i])\s*([0-9])/i);
    if(m) move=m[0];
  }
  return {move:String(move||''),thought:String(thought||'').slice(0,180)};
}

/** Parse a '<from><to>' string into squares and find it in the legal list.
 * @param {string} str @param {Array} legal @returns {object|null} matching move */
function matchLegal(str,legal){
  const m=String(str||'').toLowerCase().match(/([a-i])\s*([0-9])\s*(?:-|–|—|>|to|→)?\s*([a-i])\s*([0-9])/);
  if(!m) return null;
  const fx=FILES.indexOf(m[1]), fy=Number(m[2]);
  const tx=FILES.indexOf(m[3]), ty=Number(m[4]);
  if(fx<0 || tx<0 || fy>9 || ty>9) return null;
  const a=fy*9+fx, b=ty*9+tx;
  for(let k=0;k<legal.length;k++){
    if(legal[k].from===a && legal[k].to===b) return legal[k];
  }
  return null;
}

/** Ask the chat endpoint for a move; an illegal/unparseable reply is reversed
 * in-context and retried up to 3 times.
 * @param {Array} legal legal moves @returns {Promise<{mv:object,thought:string}|null>} */
async function requestModelMove(legal){
  const msgs=[
    {role:'system',content:AI_SYSTEM+AI_LANG_NOTE},
    {role:'user',content:aiPrompt(legal)}
  ];
  const example=sq(legal[0].from)+sq(legal[0].to);
  for(let attempt=1;attempt<=3;attempt++){
    const raw=await chat(msgs,{temperature:Number(S.cfg.temperature),maxTokens:200});
    const parsed=parseMoveReply(raw);
    const mv=matchLegal(parsed.move,legal);
    if(mv) return {mv:mv,thought:parsed.thought};

    /* the move is illegal: reverse it and make the AI try again */
    G.note=t('ai.noteAttempt',{n:attempt,move:String(parsed.move||t('ai.noMove')).slice(0,18)});
    renderStatus();
    msgs.push({role:'assistant',content:String(raw).slice(0,400)});
    msgs.push({role:'user',content:'That move is illegal in this position and has been reversed. You must reply with one move copied verbatim from the LEGAL MOVES list (for example "'+example+'"). Reply with JSON only.'});
  }
  return null;
}

/** Remove all piece DOM elements (used on full resets). */
function clearPieces(){
  pieceEls.forEach(function(el){ if(el.parentNode) el.parentNode.removeChild(el); });
  pieceEls.clear();
}

/** Reset G to a fresh pre-game state: new cells, red to move, all flags/history cleared. */
function resetBoardState(){
  clearTimeout(aiTimer);
  G.cells=initialCells();
  G.turn='red';
  G.over=false;
  G.winner=null;
  G.result='';
  G.selected=-1;
  G.last=null;
  G.moves=[];
  G.thinking=false;
  G.note='';
  G.thought='';
  $('#endDialog').hidden=true;
}

/** Full reset back to the start overlay with Red as the human player. */
function resetToStart(){
  resetBoardState();
  G.started=false;
  G.player='red';
  clearPieces();
  $('#startOverlay').hidden=false;
  renderAll();
}

/** Begin a new game with `playerSide` as the human; kicks off the AI immediately
 * when Black (and thus Red/AI) moves first. @param {string} playerSide 'red'|'black' */
function startGame(playerSide){
  resetBoardState();
  G.player=playerSide;
  G.started=true;
  clearPieces();
  $('#startOverlay').hidden=true;
  renderAll();
  if(G.turn!==G.player) maybeAI();
}

/** Pop the last move and restore the board, including the captured piece object. */
function stepBack(){
  const mv=G.moves.pop();
  G.cells[mv.from]={t:mv.t,c:mv.c,id:mv.id};
  G.cells[mv.to]=mv.capP||null;
  G.turn=mv.c;
}

/** Undo: one ply when cfg.undoAi is set, otherwise a full round back to the
 * human's turn; resumes the AI turn afterwards if needed. */
function undo(){
  if(!G.started || G.thinking || !G.moves.length) return;
  clearTimeout(aiTimer);
  let count=0;
  if(S.cfg.undoAi){
    stepBack();
    count=1;
  }else{
    do{ stepBack(); count++; } while(G.moves.length && G.turn!==G.player);
  }

  const last=G.moves[G.moves.length-1];
  G.last=last ? {from:last.from,to:last.to} : null;
  G.over=false;
  G.winner=null;
  G.result='';
  G.selected=-1;
  G.note='';
  G.thought='';
  $('#endDialog').hidden=true;
  renderAll();
  toast(count>1 ? t('toast.round') : (G.turn===G.player ? t('toast.moveBack') : t('toast.aiBack')));
  if(G.turn!==G.player) maybeAI();
}

/* ------------------------------------------------------------------ *
 * Toast & settings
 * ------------------------------------------------------------------ */
let toastTimer=null;
/** Show a transient toast message.
 * @param {string} msg @param {number} [ms] duration (default 2800) */
function toast(msg,ms){
  const el=$('#toast');
  el.textContent=msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer=setTimeout(function(){ el.classList.remove('show'); },ms||2800);
}

/** Update the status pill/badge and AI line to reflect model vs local-engine mode. */
function syncAiLabels(){
  const ready=modelReady();
  const name=ready ? String(S.cfg.model||'AI') : t('status.localEngine');
  $('#statusText').textContent=name;
  $('#statusPill').classList.toggle('on',ready);
  $('#statusPill').hidden=!ready;
  $('#settingsBtn').hidden=!ready;
  $('#connectBtn').hidden=ready;
  $('#aiBadge').textContent=ready?t('ai.badgeModel'):t('ai.badgeLocal');
  $('#aiLine').textContent=ready
    ? t('ai.lineModel',{name:name})
    : t('ai.lineLocal');
}

/** Populate the settings form from S.cfg and show the sheet. */
function openSettings(){
  $('#cfgUrl').value=S.cfg.baseUrl||'';
  $('#cfgKey').value=S.cfg.apiKey||'';
  $('#cfgModel').value=S.cfg.model||'';
  $('#cfgTemp').value=String(S.cfg.temperature);
  $('#cfgTempVal').textContent=Number(S.cfg.temperature).toFixed(2);
  $('#cfgUndoAi').checked=!!S.cfg.undoAi;
  $('#cfgResolved').textContent=resolveEndpoint(S.cfg.baseUrl)||'—';
  $('#testResult').textContent='';
  $('#testResult').className='testResult';
  $('#modelChips').hidden=true;
  $('#modelChips').innerHTML='';
  $('#cfgKey').type='password';
  $('#toggleKey').textContent=t('settings.show');
  $('#settingsSheet').hidden=false;
}
/** Hide the settings sheet. */
function closeSettings(){
  $('#settingsSheet').hidden=true;
}
/** Read the settings form into S.cfg, persist it, refresh labels, and close. */
function saveSettings(){
  S.cfg={
    baseUrl:$('#cfgUrl').value.trim()||DEFAULT_CFG.baseUrl,
    apiKey:$('#cfgKey').value,
    model:$('#cfgModel').value.trim()||DEFAULT_CFG.model,
    temperature:Number($('#cfgTemp').value),
    undoAi:$('#cfgUndoAi').checked
  };
  saveCfg();
  syncAiLabels();
  closeSettings();
  toast(modelReady() ? t('toast.savedModel',{model:S.cfg.model}) : t('toast.savedLocal'));
}

/** Ping the configured endpoint with a trivial chat request and report the
 * result in #testResult; restores the previous cfg afterwards.
 * @returns {Promise<void>} */
async function testConnection(){
  const btn=$('#testConn');
  const out=$('#testResult');
  const cfg={baseUrl:$('#cfgUrl').value.trim(),apiKey:$('#cfgKey').value,model:$('#cfgModel').value.trim(),temperature:0.2};
  if(!cfg.baseUrl || !cfg.model){
    out.textContent=t('settings.testNeedBoth');
    out.className='testResult bad';
    return;
  }
  const prev=Object.assign({},S.cfg);
  S.cfg=cfg;
  btn.disabled=true;
  out.textContent=t('settings.testing');
  out.className='testResult';
  try{
    await chat([{role:'user',content:'Reply with the single word: ready'}],{maxTokens:12,temperature:0});
    out.textContent=t('settings.connected');
    out.className='testResult ok';
  }catch(err){
    out.textContent=describeFetchError(err);
    out.className='testResult bad';
  }finally{
    S.cfg=prev;
    btn.disabled=false;
  }
}

/** Query the endpoint's /models and render clickable model-id chips.
 * @returns {Promise<void>} */
async function fetchModels(){
  const btn=$('#fetchModels');
  const box=$('#modelChips');
  btn.disabled=true;
  try{
    const res=await fetch(modelsEndpoint(),{headers:authHeaders(S.cfg)});
    if(!res.ok) throw new Error(t('err.requestFailed',{status:res.status}));
    const data=await res.json();
    const ids=(data && data.data ? data.data : []).map(function(m){ return m && m.id; }).filter(Boolean).slice(0,60);
    if(!ids.length){ toast(t('toast.noModels')); return; }
    box.innerHTML=ids.map(function(id){ return '<button type="button" data-model="'+esc(id)+'">'+esc(id)+'</button>'; }).join('');
    box.hidden=false;
    $$('#modelChips button').forEach(function(b){
      b.onclick=function(){ $('#cfgModel').value=b.dataset.model; };
    });
  }catch(err){
    toast(describeFetchError(err));
  }finally{
    btn.disabled=false;
  }
}

/** Attach all DOM event listeners: board pointer handlers, buttons, settings/
 * end/contact dialogs, Escape shortcut, and language/share wiring. */
function wire(){
  $('#settingsBtn').onclick=openSettings;
  $('#connectBtn').onclick=openSettings;
  $('#statusPill').onclick=openSettings;
  $('#aiSettingsBtn').onclick=openSettings;
  $('#newBtn').onclick=resetToStart;
  $('#undoBtn').onclick=undo;
  const board=$('#board');
  board.addEventListener('pointerdown',boardPointerDown);
  board.addEventListener('pointermove',boardPointerMove);
  board.addEventListener('pointerup',boardPointerUp);
  board.addEventListener('pointercancel',boardPointerCancel);
  $$('[data-close-settings]').forEach(function(b){ b.onclick=closeSettings; });
  $('#settingsForm').addEventListener('submit',function(ev){ ev.preventDefault(); saveSettings(); });
  $('#toggleKey').onclick=function(){
    const k=$('#cfgKey');
    k.type = k.type==='password' ? 'text' : 'password';
    $('#toggleKey').textContent = k.type==='password' ? t('settings.show') : t('settings.hide');
  };
  $('#cfgTemp').oninput=function(){ $('#cfgTempVal').textContent=Number($('#cfgTemp').value).toFixed(2); };
  $('#cfgUrl').oninput=function(){ $('#cfgResolved').textContent=resolveEndpoint($('#cfgUrl').value)||'—'; };
  $('#testConn').onclick=testConnection;
  $('#fetchModels').onclick=fetchModels;
  $$('.startBtns [data-first]').forEach(function(b){
    b.onclick=function(){ startGame(b.dataset.first==='ai' ? 'black' : 'red'); };
  });
  $('#endClose').onclick=function(){ $('#endDialog').hidden=true; };
  $('#endNew').onclick=function(){ $('#endDialog').hidden=true; resetToStart(); };
  $$('[data-close-end]').forEach(function(b){ b.onclick=function(){ $('#endDialog').hidden=true; }; });
  document.addEventListener('keydown',function(ev){
    if(ev.key!=='Escape') return;
    if(!$('#settingsSheet').hidden){ closeSettings(); return; }
    if(!$('#endDialog').hidden){ $('#endDialog').hidden=true; }
  });
}

loadCfg();
drawGrid();
syncAiLabels();
wire();
resetToStart();


  /* ---------- Language selector ---------- */
  // Custom dropdown: the button face swaps to a short code on small screens
  // via CSS, while the menu always lists full names. Each language is a
  // separate HTML file, so picking one navigates to it.
  const langSelect = document.getElementById('langSelect');
  if (langSelect) {
    const langBtn = langSelect.querySelector('.lang-btn');
    const langMenu = langSelect.querySelector('.lang-menu');
    const langItems = [...langMenu.querySelectorAll('li')];
    const langFull = langBtn.querySelector('.lang-full');
    const langCode = langBtn.querySelector('.lang-code');
    const curFile = location.pathname.split('/').pop() || 'index.html';
    /** Highlight the current language in the menu and sync the button label. */
    const markLang = () => {
      langItems.forEach(li => {
        const on = li.dataset.value === curFile;
        li.setAttribute('aria-selected', on ? 'true' : 'false');
        if (on) { langFull.textContent = li.dataset.full; langCode.textContent = li.dataset.code; }
      });
    };
    /** Close the language dropdown. */
    const closeLang = () => { langMenu.hidden = true; langBtn.setAttribute('aria-expanded', 'false'); };
    markLang();
    langBtn.addEventListener('click', e => {
      e.stopPropagation();
      const open = langMenu.hidden;
      langMenu.hidden = !open;
      langBtn.setAttribute('aria-expanded', String(open));
    });
    langItems.forEach(li => li.addEventListener('click', () => { location.href = li.dataset.value; }));
    document.addEventListener('click', e => { if (!langSelect.contains(e.target)) closeLang(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') closeLang(); });
  }

  /** Share the page via navigator.share, falling back to copying the URL.
     * @returns {Promise<void>} */
  async function sharePage(){
    const data = { title: document.title, url: location.href };
    try {
      if (navigator.share) { await navigator.share(data); }
      else {
        await navigator.clipboard.writeText(location.href);
        toast(t('nav.copied'));
      }
    } catch (e) {}
  }
  const shareBtn = document.getElementById('shareBtn');
  if (shareBtn) shareBtn.addEventListener('click', sharePage);
  const footShare = document.getElementById('footShare');
  if (footShare) footShare.addEventListener('click', sharePage);

  /* ---------- Contact dialog ---------- */
  const contactSheet = document.getElementById('contactSheet');
  const contactForm = document.getElementById('contactForm');
  const contactStatus = document.getElementById('contactStatus');
  const cfSend = document.getElementById('cfSend');
  /** Hide the contact sheet. */
  function closeContact(){ if (contactSheet) contactSheet.hidden = true; }
  $$('[data-contact-open]').forEach(function(btn){
    btn.addEventListener('click', function(){
      if (!contactSheet) return;
      contactStatus.hidden = true; contactStatus.textContent = '';
      contactStatus.className = 'cStatus';
      contactSheet.hidden = false;
      const n = document.getElementById('cfName'); if (n) n.focus();
    });
  });
  $$('[data-close-contact]').forEach(function(el){ el.addEventListener('click', closeContact); });
  document.addEventListener('keydown', function(ev){
    if (ev.key === 'Escape' && contactSheet && !contactSheet.hidden) closeContact();
  });
  if (contactForm) contactForm.addEventListener('submit', async function(ev){
    ev.preventDefault();
    if (cfSend.disabled) return;
    /** Show the contact form status line.
         * @param {string} msg @param {boolean} ok success styling */
    function status(msg, ok){
      contactStatus.hidden = false;
      contactStatus.textContent = msg;
      contactStatus.className = 'cStatus ' + (ok ? 'ok' : 'err');
    }
    const name = document.getElementById('cfName').value.trim();
    const email = document.getElementById('cfEmail').value.trim();
    const message = document.getElementById('cfMessage').value.trim();
    if (!name) { status(t('contact.errName'), false); return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { status(t('contact.errEmail'), false); return; }
    if (message.length < 10) { status(t('contact.errMessage'), false); return; }
    cfSend.disabled = true;
    const sendLabel = cfSend.querySelector('span');
    const oldLabel = sendLabel ? sendLabel.textContent : '';
    if (sendLabel) sendLabel.textContent = t('contact.sending');
    try {
      const body = new URLSearchParams({
        name: name, email: email, message: message,
        website: contactForm.querySelector('[name="website"]').value || ''
      });
      const res = await fetch('https://jctansg.alwaysdata.net/contact/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: body
      });
      const data = await res.json().catch(function(){ return {}; });
      if (res.ok && data.ok) {
        contactForm.reset();
        status(t('contact.success'), true);
        setTimeout(closeContact, 2200);
      } else {
        status(t('contact.error'), false);
      }
    } catch (e) {
      status(t('contact.error'), false);
    } finally {
      cfSend.disabled = false;
      if (sendLabel) sendLabel.textContent = oldLabel;
    }
  });
})();
