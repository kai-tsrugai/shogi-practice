require('../js/engine.js'); require('../js/problems.js');
const E=globalThis.ShogiEngine, P=globalThis.TsumeProblems;
let bad=0;
for (const p of P) {
  const st=E.fromSfen(p.sfen);
  const pre=E.inCheck(st,E.GOTE)||E.inCheck(st,E.SENTE);
  const mates=E.legalMoves(st).filter(m=>{const ns=E.applyMove(st,m); return E.inCheck(ns,E.GOTE)&&E.legalMoves(ns).length===0;});
  const texts=mates.map(m=>E.moveText(st,m));
  const ok=!pre && mates.length===1 && texts[0].replace(/ /g,'')===p.answer.replace(/ /g,'');
  if(!ok){bad++; console.log('BAD', p.id, p.title, 'pre',pre, 'mates', texts.join(','), 'expected', p.answer);}
  else console.log('ok', p.id, 'L'+p.level, p.title, texts[0]);
}
console.log('bad', bad, 'of', P.length);
