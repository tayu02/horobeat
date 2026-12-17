// 効果の自動処理
const H = require('./harness.cjs');
const { chromium, devices, ok } = H;
const wait=ms=>new Promise(r=>setTimeout(r,ms));

async function run(label, viewport, touch){
  console.log('\n=== '+label+' ===');
  const b=await H.launch();
  const ctx=await b.newContext({...(touch?devices['iPhone 13']:{}),viewport,hasTouch:!!touch,isMobile:!!touch});
  const p=await ctx.newPage(); H.watch(p, label); const errs=[]; p.on('pageerror',e=>errs.push(String(e)));
  await p.goto(H.URL);
  const S=()=>p.evaluate(()=>state);
  const tapCard=async uid=>{ const el=p.locator(`.card[data-cid="${uid}"]`); await el.scrollIntoViewIfNeeded(); if(touch) await el.tap(); else await el.click(); await wait(450); };
  const clickSheet=async sel=>{ await wait(450); await p.click('#sheet '+sel); await wait(80); };  // シートの誤タップ防止(400ms)を待つ
  const log=()=>p.evaluate(()=>fxLines.join(' / '));
  // 盤面を組む。cards: {zone:[key...]} を陣地ごとに。deck は未確定カード
  const setup=async(me,opp)=>{
    await p.evaluate(([me,opp])=>{
      let n=0; const mk=(k,o,extra)=>Object.assign({uid:'T'+(n++),owner:o,key:k,up:true,turned:false,note:''},extra||{});
      const P=(spec,o)=>{ const pl={heart:[],waza:[],ena:[],hand:[],grave:[],deck:[],line:[[],[],[],[],[]],decklist:{}};
        for(let i=0;i<10;i++) pl.deck.push(mk(null,o,{up:false}));
        for(const z of ['hand','ena','grave','heart','waza']) (spec[z]||[]).forEach(k=>pl[z].push(typeof k==='string'?mk(k,o):mk(k.k,o,k)));
        (spec.line||[]).forEach((st,i)=>st.forEach(k=>pl.line[i].push(typeof k==='string'?mk(k,o):mk(k.k,o,k))));
        return pl; };
      state={round:1,phase:0,first:0,fxAuto:true,players:[P(me,0),P(opp,1)]};
      undoStack=[]; picking=null; fxAsk=null; fxClear(); closeSheet(); render();
    },[me,opp]);
  };
  const uidOf=(s,pi,zone,key,li)=>{ const P=s.players[pi]; const arr= zone==='line'? P.line[li] : P[zone]; return arr.find(c=>c.key===key).uid; };
  // 手札のホロビトをラインに出すにはエナでコストを払う（2026-10-12〜。足りなければ出せない）。
  // この試験は効果を見るものなので、手札のカードはいったん墓地に置いてから、墓地→ラインで動かす
  // （墓地から動かすときは支払いを聞かない。「ラインの外から出た」ことは同じ。支払いは tests/cost.test.cjs で確かめる）
  const viaGrave=async(uid,zone)=>{ if(zone!=='line') return;
    await p.evaluate(u=>{ for(const P of state.players){ const i=P.hand.findIndex(c=>c.uid===u); if(i>=0){ P.grave.push(P.hand.splice(i,1)[0]); render(); } } },uid); };
  const moveTo=async(uid,zone,idx)=>{ await viaGrave(uid,zone); await p.evaluate(u=>openCardSheet(u),uid); await wait(450);
    await clickSheet(`button[data-mv="${zone}"]`+(idx!==undefined?`[data-idx="${idx}"]`:'')); await wait(100); };

  // 1. 出たとき、カードを1枚引く
  await setup({hand:['HD01-001']},{});
  let s=await S(); await moveTo(uidOf(s,0,'hand','HD01-001'),'line',0);
  s=await S();
  ok(s.players[0].line[0].length===1 && s.players[0].hand.length===1 && s.players[0].deck.length===9,'HD01-001: ラインに出す → 1枚引く（手札1・山札9）');
  ok((await log()).includes('1枚引いた'),'処理の記録が出る');

  // 2. 戻すで効果だけ取り消す
  await p.click('#fxlog button[data-fxlog="undo"]'); await wait(80);
  s=await S();
  ok(s.players[0].line[0].length===1 && s.players[0].hand.length===0 && s.players[0].deck.length===10,'「戻す」で引いた分だけ取り消され、ラインのカードは残る');

  // 3. 出たとき、下にカードがないなら → 空のラインでは引く／束の上では引かない
  await setup({hand:['HD01-010','HD01-010'], line:[['HB01-001']]},{});
  s=await S(); await moveTo(s.players[0].hand[0].uid,'line',1);
  s=await S(); ok(s.players[0].deck.length===9,'HD01-010: 空のラインに出す → 下にカードがないので引く');
  await moveTo(s.players[0].hand.find(c=>c.key==='HD01-010').uid,'line',0);
  s=await S(); ok(s.players[0].deck.length===9 && s.players[0].line[0].length===2,'HD01-010: 束の上に出す → 下にカードがあるので引かない');
  ok((await log()).includes('満たさない'),'満たさない理由が記録される');

  // 4. オーバービートされるとき、ダウンしているなら（下になる側）
  await setup({hand:['HB01-001','HB01-001'], line:[[{k:'HD02-009',turned:true}],[{k:'HD02-009',turned:false}]]},{});
  s=await S(); await moveTo(s.players[0].hand[0].uid,'line',0);
  s=await S(); ok(s.players[0].deck.length===9,'HD02-009: ダウン中にオーバービートされる → 1枚引く（引く前にダウンを解除しない）');
  ok(!s.players[0].line[0][0].turned && (await log()).includes('ダウン状態を解除した'),'オーバービートされた側のダウン状態が、効果のあとで解除される（入門⑫）');
  await moveTo(s.players[0].hand.find(c=>c.key==='HB01-001').uid,'line',1);
  s=await S(); ok(s.players[0].deck.length===9,'HD02-009: ダウンしていなければ引かない');

  // 4b. オーバービートでダウン状態を解除する（ルールなので「効果: 手動」でも行う）
  await setup({hand:['HB01-033'], line:[[{k:'HB01-001',turned:true}]]},{});
  await p.evaluate(()=>{ state.fxAuto=false; render(); });
  s=await S(); await moveTo(s.players[0].hand[0].uid,'line',0);
  s=await S(); ok(!s.players[0].line[0][0].turned && s.players[0].line[0].length===2,'効果が手動でも、ダウンしているホロビトの上に重ねるとダウン状態が解除される');
  ok(await p.evaluate(()=>!document.querySelector('#side-0 .lineslot[data-idx="0"] .card.turned')),'束に横向きのカードが残らない');
  // ライン内での並べ替えはオーバービートではないので解除しない
  await setup({line:[[{k:'HB01-001',turned:true}],['HB01-033']]},{});
  s=await S(); await moveTo(s.players[0].line[1][0].uid,'line',0);
  s=await S(); ok(s.players[0].line[0][0].turned,'ラインの中で動かして重ねた場合は解除しない（ラインに出したのではない）');

  // 5. 同時に2つ → 順番を選ばせる
  await setup({hand:['HD01-001'], line:[[{k:'HD02-009',turned:true}]]},{});
  s=await S(); await moveTo(s.players[0].hand[0].uid,'line',0);
  const choose=await p.evaluate(()=>document.querySelectorAll('#sheet button[data-fxa]').length);
  ok(choose===3 && (await p.evaluate(()=>document.querySelector('#sheet .fxq').textContent)).includes('7.8.4'),'同時に2つ発動（どちらも自分の効果）→ 自分が順番を選ぶ画面（2択＋中断。総合ルール 7.8.4）');
  await clickSheet('button[data-fxa="1"]'); await wait(100);
  s=await S(); ok(s.players[0].deck.length===8,'順番を選ぶと、残りも続けて処理され合計2枚引く');
  // 5b. 同じカードの、発動条件が同じ効果は、上から順に発動し、間に割り込ませない（総合ルール Ver.26.12.15 7.8.5）。
  // いまのカードには例がないので、レオまるの能力を「出たとき、1枚引く」×2 にして確かめる（試験のあとで元に戻す）
  await p.evaluate(()=>{ window.__am=ABILITY_MAP['HD01-001']; ABILITY_MAP['HD01-001']=[window.__am[0], window.__am[0]]; });
  await setup({hand:['HD01-001'], line:[[{k:'HD02-009',turned:true}]]},{});
  s=await S(); await moveTo(s.players[0].hand[0].uid,'line',0);
  const ch2=await p.evaluate(()=>[...document.querySelectorAll('#sheet button[data-fxa]')].map(b=>b.textContent));
  ok(ch2.length===3 && ch2.filter(t=>t.includes('レオまる')).length===1,'同じカードの同じきっかけの効果が2つあっても、選ぶのはそのカードの1つ目だけ（2択＋中断） '+JSON.stringify(ch2));
  await clickSheet('button[data-fxa="0"]'); await wait(150);
  const L5=await log();
  const iL=[...L5.matchAll(/【([^】]+)】/g)].map(m=>m[1]);
  s=await S();
  ok(s.players[0].deck.length===7 && iL.join(',')==='レオまる,レオまる,すやすやジャンボ','レオまるの2つの効果が続けて処理され、すやすやジャンボはそのあと（割り込まない）。合計3枚引く '+JSON.stringify(iL));
  await p.evaluate(()=>{ ABILITY_MAP['HD01-001']=window.__am; });

  // 6. 常時の効果の印: 第2〜5ラインにいるなら +2500
  await setup({line:[['HD01-005']]},{});
  let badge=await p.evaluate(()=>document.querySelector('#side-0 .fxb')?.textContent||'');
  ok(badge==='','HD01-005: 第1ラインでは +2500 の印が出ない');
  s=await S(); await p.evaluate(u=>{ const f=findCard(u); f.list.splice(f.idx,1); state.players[0].line[2].push(f.card); render(); }, s.players[0].line[0][0].uid);
  badge=await p.evaluate(()=>document.querySelector('#side-0 .fxb')?.textContent||'');
  ok(badge.includes('+2500'),'HD01-005: 第3ラインに移すと +2500 の印が出る');

  // 7. 自分の赤のホロビトが4体以上 → 束の数え方で割れないとき確定
  await setup({line:[['HB01-033'],['HB01-001'],['HD01-001'],['HD01-003']]},{});
  badge=await p.evaluate(()=>[...document.querySelectorAll('#side-0 .fxb span')].map(x=>x.textContent+':'+x.className).join(','));
  ok(badge.includes('+5000:on') && badge.includes('ダブルダメージ:on'),'HB01-033: 赤4体 → +5000 が確定で有効、ダブルダメージも表示');
  // 束は一番上のカードだけがホロビト（総合ルール 4.9.3.7）: 束の下は数えない → 3体なので付かない
  await setup({line:[['HB01-033'],['HB01-001','HD01-001'],['HD01-003']]},{});
  badge=await p.evaluate(()=>[...document.querySelectorAll('#side-0 .fxb span')].map(x=>x.textContent).join(','));
  ok(!badge.includes('+5000'),'HB01-033: 束の下のカードはホロビトとして数えない → 赤3体なので +5000 は付かない（総合ルール 4.9.3.7）');

  // 7b. 色の指定がない「自分のホロビトが4体以上」（HD01-015）: 色を問わず数える
  await setup({line:[['HD01-015'],['HB01-001'],['HD02-001'],['HD02-002']]},{});
  badge=await p.evaluate(()=>[...document.querySelectorAll('#side-0 .fxb span')].map(x=>x.textContent+':'+x.className).join(','));
  ok(badge.includes('+4000:on'),'HD01-015: 赤2体と緑2体で4体 → 色を問わず数えて +4000 が有効（'+badge+'）');
  await setup({line:[['HD01-015'],['HB01-001'],['HD02-001']]},{});
  // 盤面全体ではなく HD01-015 の枠だけを見る（しなずいさま自身の「コスト+1」の印は別に付く）
  badge=await p.evaluate(()=>[...document.querySelectorAll('#side-0 .lineslot[data-idx="0"] .fxb span')].map(x=>x.textContent).join(','));
  ok(badge==='','HD01-015: 3体では +4000 の印が付かない（'+badge+'）');
  await setup({line:[['HD01-015'],['HB01-001'],['HD02-001'],[{k:null}]]},{});
  badge=await p.evaluate(()=>[...document.querySelectorAll('#side-0 .fxb span')].map(x=>x.textContent).join(','));
  ok(badge.includes('+4000?'),'HD01-015: 4体目が未確定のカード（ホロビトか分からない）なら未確定の「?」（'+badge+'）');

  // 8. エナ詠み③: 緑のエナの枚数
  await setup({line:[['HB01-063']], ena:['HD02-001','HD02-002']},{});
  badge=await p.evaluate(()=>document.querySelector('#side-0 .fxb')?.textContent||'');
  ok(badge==='','HB01-063: 緑のエナ2枚 → エナ詠みは無効（印を出さない）');
  await setup({line:[['HB01-063']], ena:['HD02-001','HD02-002','HD02-003']},{});
  badge=await p.evaluate(()=>[...document.querySelectorAll('#side-0 .fxb span')].map(x=>x.textContent+':'+x.className).join(','));
  ok(badge==='エナ詠み③:on','HB01-063: 緑のエナ3枚 → エナ詠み③ 有効');

  // 9. バトルが終わったとき（ボタン）→ 赤のエナを選ぶ → 未使用に。回復は手で
  await setup({line:[[{k:'HB01-031',turned:true}]], ena:[{k:'HB01-001',turned:true},{k:'HD02-001',turned:true}]},{});
  s=await S(); await p.evaluate(u=>openCardSheet(u),s.players[0].line[0][0].uid); await wait(450);
  ok(await p.evaluate(()=>!!document.querySelector('#sheet .fxbtn')),'HB01-031 のメニューに「バトルが終わったとき の効果を処理する」ボタン');
  await clickSheet('.fxbtn'); await wait(150);
  const pk=await p.evaluate(()=>[...document.querySelectorAll('.card.pickable')].map(e=>e.dataset.cid));
  s=await S();
  ok(pk.length===1 && pk[0]===s.players[0].ena[0].uid,'候補として光るのは赤のエナだけ（緑は光らない）');
  ok(await p.evaluate(()=>document.getElementById('pickbar').classList.contains('on')),'画面上部に「選んでください」の案内が出る');
  await tapCard(pk[0]);
  s=await S();
  ok(s.players[0].ena[0].turned===false && s.players[0].ena[1].turned===true,'選んだ赤のエナが未使用（縦向き）になる。緑はそのまま');
  s=await S();
  ok(s.players[0].line[0][0].turned===false && (await log()).includes('回復した'),'「このホロビトを回復する」→ ダウンしていた七尾が縦向きになる（回復＝ダウンしているカードを縦向きに。手引書）');

  // 10. 2つ目のワザを使ったとき → 正面（相手の同じ番号のライン。手引書）→ コストを判定 → 一番上を手札に戻す
  await setup({line:[['HB01-097']]},{line:[['HB01-001','HD01-001'],['HB01-033']]});
  s=await S(); await p.evaluate(u=>openCardSheet(u),s.players[0].line[0][0].uid); await wait(450);
  await clickSheet('.fxbtn'); await wait(150);
  ok(!(await p.evaluate(()=>!!picking)) && (await log()).includes('正面のホロビト: レオまる（相手の第1ライン）'),'正面は相手の同じ番号のラインの一番上を自動で選ぶ（選ばせない）');
  const rq=await p.evaluate(()=>document.querySelector('#sheet .fxq')?.textContent||'');
  ok(!rq.includes('8以下'),'正面のコスト（2）は8以下なので、聞かずに満たす');
  ok(rq.includes('誰の手札に戻すかは印字されていません'),'「手札に戻す」は誰の手札かを決めずに聞く');
  await clickSheet('button[data-fxa="0"]'); await wait(100);
  s=await S();
  ok(s.players[1].line[0].length===1 && s.players[1].hand.some(c=>c.key==='HD01-001'),'持ち主の手札を選ぶ → 正面の一番上（HD01-001）が相手の手札に戻る。下のカードは残る');

  // 11. バトルに勝ったとき → パワー比を聞く → 正面を選ぶ → 束なら扱いを聞く → 墓地
  await setup({line:[['HB01-065']]},{line:[['HD01-001']]});
  s=await S(); await p.evaluate(u=>openCardSheet(u),s.players[0].line[0][0].uid); await wait(450);
  await clickSheet('.fxbtn'); await wait(100);
  ok((await p.evaluate(()=>document.querySelector('#sheet .fxq').textContent)).includes('2倍以上'),'HB01-065: パワー比は計算せずに聞く');
  await clickSheet('button[data-fxa="0"]'); await wait(150);
  s=await S();
  ok(s.players[1].line[0].length===0 && s.players[1].grave.some(c=>c.key==='HD01-001'),'正面（相手の第1ライン）が破壊され、相手の墓地へ');
  // 正面（同じ番号のライン）にホロビトがいなければ何もしない
  await setup({line:[[],['HB01-065']]},{line:[['HD01-001']]});
  s=await S(); await p.evaluate(u=>openCardSheet(u),s.players[0].line[1][0].uid); await wait(450);
  await clickSheet('.fxbtn'); await wait(100); await clickSheet('button[data-fxa="0"]'); await wait(150);
  s=await S();
  ok(s.players[1].line[0].length===1 && (await log()).includes('第2ライン）にホロビトがいない'),'正面（相手の第2ライン）が空なら、ほかのラインのホロビトは破壊しない');

  // 11b. 正面が束のとき、重なっているカードも同時に墓地へ（総合ルール 7.4.1.1）
  await setup({line:[['HB01-065']]},{line:[['HB01-001','HD01-001']]});
  s=await S(); await p.evaluate(u=>openCardSheet(u),s.players[0].line[0][0].uid); await wait(450);
  await clickSheet('.fxbtn'); await wait(100); await clickSheet('button[data-fxa="0"]'); await wait(150);
  s=await S();
  ok(!s.players[1].line[0].length && s.players[1].grave.length===2 && (await log()).includes('重なっていたカードも同時に'),'正面が束 → 聞かずに、重なっていたカードも同時に墓地へ（総合ルール 7.4.1.1）');

  // 12. エナ詠み③ の下の効果: 勝ったとき、第1〜2ラインなら、相手が手札を選んで捨てる
  await setup({line:[['HB01-063']], ena:['HD02-001','HD02-002','HD02-003']},{hand:['HB01-001','HD01-005']});
  s=await S(); await p.evaluate(u=>openCardSheet(u),s.players[0].line[0][0].uid); await wait(450);
  await clickSheet('.fxbtn'); await wait(150);
  const hc=await p.evaluate(()=>[...document.querySelectorAll('.card.pickable')].length);
  ok(hc===2,'相手の手札2枚が候補として光る');
  s=await S(); await tapCard(s.players[1].hand[1].uid); await wait(100);
  s=await S();
  ok(s.players[1].grave.some(c=>c.key==='HD01-005') && s.players[1].hand.length===1 && !(await p.evaluate(()=>document.getElementById('sheetwrap').classList.contains('on'))),'選んだカードは聞かずに墓地へ置く（捨てる＝墓地。rules_guess.md A-26）');

  // 13. エナ詠みの条件を満たさないとき
  await setup({line:[['HB01-063']], ena:['HD02-001']},{hand:['HB01-001']});
  s=await S(); await p.evaluate(u=>openCardSheet(u),s.players[0].line[0][0].uid); await wait(450);
  await clickSheet('.fxbtn'); await wait(100);
  ok((await log()).includes('条件を満たしていない') && !(await p.evaluate(()=>!!picking)),'緑のエナ1枚 → エナ詠みの条件を満たさず、相手の手札は選ばせない');

  // 13b. エナ詠みの下の常時効果: ダウンしていないなら +3000（HD01-011）
  await setup({line:[['HD01-011']], ena:['HB01-001','HD01-001','HD01-003']},{});
  badge=await p.evaluate(()=>[...document.querySelectorAll('#side-0 .fxb span')].map(x=>x.textContent).join(','));
  ok(badge==='エナ詠み③,+3000','HD01-011: 赤のエナ3枚・縦向き → エナ詠み③ と +3000');
  s=await S(); await p.evaluate(u=>{ findCard(u).card.turned=true; render(); }, s.players[0].line[0][0].uid);
  badge=await p.evaluate(()=>[...document.querySelectorAll('#side-0 .fxb span')].map(x=>x.textContent).join(','));
  ok(badge==='エナ詠み③','HD01-011: ダウンすると +3000 が消える（エナ詠み③ は残る）');
  await setup({line:[['HD01-011']], ena:['HB01-001','HD02-001','HD02-002']},{});
  badge=await p.evaluate(()=>document.querySelector('#side-0 .fxb')?.textContent||'');
  ok(badge==='','HD01-011: 赤のエナ1枚 → エナ詠みも +3000 も出ない');

  // 13c. 「〜てもよい。そうしたなら、〜」（HD02-011）
  await setup({hand:['HD02-011','HB01-061','HD02-001'], ena:['HD02-001','HD02-002','HD02-003']},{});
  s=await S(); await moveTo(uidOf(s,0,'hand','HD02-011'),'line',0);
  const rv=await p.evaluate(()=>[...document.querySelectorAll('.card.pickable')].map(e=>findCard(e.dataset.cid).card.key));
  ok(rv.length===1 && rv[0]==='HB01-061','HD02-011: 見せる候補はコスト7以上のホロビトだけ（コスト10の巨ダマ。コスト2は光らない）');
  ok(await p.evaluate(()=>document.getElementById('pickCancel').textContent)==='見せない','任意なので「やめる」ではなく「見せない」ボタン');
  s=await S(); await tapCard(uidOf(s,0,'hand','HB01-061'));
  s=await S();
  ok(s.players[0].deck.length===9 && s.players[0].hand.some(c=>c.key==='HB01-061'),'見せる → 1枚引く。見せたカードは手札に残る');
  await setup({hand:['HD02-011','HB01-061'], ena:['HD02-001','HD02-002','HD02-003']},{});
  s=await S(); await moveTo(uidOf(s,0,'hand','HD02-011'),'line',0);
  await p.click('#pickCancel'); await wait(100);
  s=await S();
  ok(s.players[0].deck.length===10 && (await log()).includes('見せなかった') && (await log()).includes('行わない'),'「見せない」→ 引かない（そうしたなら、を満たさない）');
  await setup({hand:['HD02-011','HB01-061'], ena:['HD02-001','HD02-002']},{});
  s=await S(); await moveTo(uidOf(s,0,'hand','HD02-011'),'line',0);
  s=await S();
  ok(!(await p.evaluate(()=>!!picking)) && s.players[0].deck.length===10,'緑のエナ2枚 → エナ詠みを満たさず、選ばせもしない');

  // 13d. バトルが終わったとき → 自分のホロビトを1体選び、回復する（HD01-014）
  // 候補はラインの一番上のホロビト（束の下を選べるかは未確定）。回復＝ダウンしているカードを縦向きに（手引書）
  await setup({line:[['HD01-014'],[{k:'HD01-001',turned:true}],[{k:'HD02-001',turned:true},'HB01-001']]},{});
  s=await S(); await p.evaluate(u=>openCardSheet(u),s.players[0].line[0][0].uid); await wait(450);
  ok(await p.evaluate(()=>(document.querySelector('#sheet .fxbtn')||{}).textContent||'').then(t=>t.includes('バトルが終わったとき')),'HD01-014: メニューに「バトルが終わったとき」の効果のボタン');
  await clickSheet('.fxbtn'); await wait(150);
  const rp=await p.evaluate(()=>[...document.querySelectorAll('.card.pickable')].map(e=>e.dataset.cid));
  s=await S();
  ok(rp.length===3 && !rp.includes(s.players[0].line[2][0].uid),'HD01-014: 候補は自分のラインの一番上のホロビト3体（束の下は候補にしない）');
  await tapCard(s.players[0].line[1][0].uid);
  s=await S();
  ok(s.players[0].line[1][0].turned===false && (await log()).includes('回復した'),'HD01-014: 選んだダウンしているホロビトが縦向きになる');

  // 13e. ブーストを使っているなら +2000（HD02-012）: ブーストを使っていなければ満たさない（使ったかはバトルの中で記録する）
  await setup({line:[['HD02-012']]},{});
  badge=await p.evaluate(()=>document.querySelector('#side-0 .fxb')?.textContent||'');
  ok(badge==='','HD02-012: ブーストを使っていなければ +2000 の印は出ない（? も出さない）');
  s=await S(); await p.evaluate(u=>openCardSheet(u),s.players[0].line[0][0].uid); await wait(450);
  const rows=await p.evaluate(()=>[...document.querySelectorAll('#sheet .fxst')].map(e=>e.className+':'+e.textContent).join(' | '));
  ok(rows.includes('fxst off') && rows.includes('+2000') && rows.includes('条件を満たしていない'),'HD02-012: メニューでは「条件を満たしていない」と +2000 を示す');
  ok(await p.evaluate(()=>(document.querySelector('#sheet .fxbtn')||{}).textContent||'').then(t=>t.includes('バトルに勝ったとき')),'HD02-012: 「バトルに勝ったとき」の効果のボタンがある');
  await clickSheet('.fxbtn'); await wait(150);
  s=await S();
  ok(s.players[0].deck.length===9 && s.players[0].hand.length===1,'HD02-012: バトルに勝ったとき → 1枚引く');

  // 13f. ホロビト「が」ブーストを使っているなら +3000（HD01-012）: ブーストを使っていなければ満たさない
  await setup({line:[['HD01-012']]},{});
  badge=await p.evaluate(()=>document.querySelector('#side-0 .fxb')?.textContent||'');
  ok(badge==='','HD01-012: ブーストを使っていなければ +3000 の印は出ない（? も出さない）');
  s=await S(); await p.evaluate(u=>openCardSheet(u),s.players[0].line[0][0].uid); await wait(450);
  const rows2=await p.evaluate(()=>[...document.querySelectorAll('#sheet .fxst')].map(e=>e.className+':'+e.textContent).join(' | '));
  ok(rows2.includes('fxst off') && rows2.includes('+3000') && rows2.includes('条件を満たしていない'),'HD01-012: メニューでは「条件を満たしていない」と +3000 を示す');
  ok(await p.evaluate(()=>!document.querySelector('#sheet .fxbtn')),'HD01-012: 発動のきっかけを持たないので効果のボタンは出ない');
  ok(await p.evaluate(()=>document.getElementById('sheet').textContent.includes('1度しか発動しない')),'HD01-012: 補足「（2回以上ブーストしていても…）」がメニューに出る');

  // 13g. ラインに出ているなら、コストは1大きくなる（HD02-014。しなずいさまと同じ能力文）
  await setup({line:[['HD02-014']]},{});
  badge=await p.evaluate(()=>document.querySelector('#side-0 .fxb')?.textContent||'');
  ok(badge.includes('コスト+1'),'HD02-014: ラインに出ている間は「コスト+1」の印が付く（'+badge+'）');
  await setup({hand:['HD02-014']},{});
  ok(await p.evaluate(()=>!document.querySelector('#side-0 .fxb')),'HD02-014: 手札にあるときは印が付かない');

  // 13h. 共鳴（HD01-013、ワザ）: キーワードの下に「・」の文が2つ。発動のきっかけを持つ文だけを発動の処理に回す
  const k13=await p.evaluate(()=>{ const ab=ABILITY_MAP['HD01-013'][0], f=firedAb(ab);
    return { subs:subsOf(ab).length, fired:f&&f.sub.length, trig:triggerText(triggeredOf(ab)) }; });
  ok(k13.subs===2 && k13.fired===1,'HD01-013: 「・」の文2つのうち、発動の処理に回るのは「使ったとき」の1つだけ '+JSON.stringify(k13));
  ok(k13.trig==='このワザを使ったとき','HD01-013: 「このワザを使ったとき」と「を」で表示される（'+k13.trig+'）');
  await setup({hand:['HD01-013']},{});
  s=await S(); await p.evaluate(u=>openCardSheet(u),s.players[0].hand[0].uid); await wait(450);
  const sh13=await p.evaluate(()=>document.getElementById('sheet').textContent);
  ok(sh13.includes('共鳴：ライガ') && sh13.includes('このワザを使う'),'HD01-013: 手札では能力文と「このワザを使う」が出る');
  ok(await p.evaluate(()=>[...document.querySelectorAll('#sheet .fxbtn')].every(b=>!b.textContent.includes('使ったとき'))),'HD01-013: 「使ったとき」は「このワザを使う」で発動するので、別のボタンは出さない');

  // 13i. 共鳴：スザク（HD02-013、ワザ）: 「・」の文が2つとも発動のきっかけを持つ。きっかけごとに分けて処理する
  const k14=await p.evaluate(()=>{ const ab=ABILITY_MAP['HD02-013'][0], ts=triggersIn(ab);
    return { n:ts.length, texts:ts.map(triggerText), each:ts.map(t=>firedAb(ab,t).sub.length) }; });
  ok(k14.n===2 && k14.each.every(n=>n===1),'HD02-013: きっかけが2つあり、それぞれの発動で処理する文は1つだけ '+JSON.stringify(k14));
  ok(k14.texts[0]==='このワザを使ったとき' && k14.texts[1]==='このバトルに勝ったとき','HD02-013: 「を」「に」の形で表示される '+JSON.stringify(k14.texts));
  await setup({hand:['HD02-013']},{});
  s=await S(); await p.evaluate(u=>openCardSheet(u),s.players[0].hand[0].uid); await wait(450);
  const sh14=await p.evaluate(()=>document.getElementById('sheet').textContent);
  ok(sh14.includes('共鳴：スザク') && sh14.includes('自分はカードを1枚引く') && sh14.includes('このワザを使う'),'HD02-013: 能力文と「このワザを使う」が出る');
  // 引く人が「自分」以外と書かれていたら、自動では引かない
  const dr=await p.evaluate(()=>{ const P=state.players[0], n0=P.hand.length; let done=false;
    PART_FX.draw.run({pi:0}, {who:"相手", n:1}, ()=>{ done=true; }); return { same:P.hand.length===n0, done }; });
  ok(dr.same && dr.done,'引く人が「自分」以外なら自動で引かず、手で処理するよう案内する');

  // 13j. バトルに勝ったとき → 1枚引く（HD02-015。HD02-012 の2つ目と同じ文）
  await setup({line:[['HD02-015']]},{});
  s=await S(); await p.evaluate(u=>openCardSheet(u),s.players[0].line[0][0].uid); await wait(450);
  ok(await p.evaluate(()=>(document.querySelector('#sheet .fxbtn')||{}).textContent||'').then(t=>t.includes('バトルに勝ったとき')),'HD02-015: 「バトルに勝ったとき」の効果のボタンがある');
  await clickSheet('.fxbtn'); await wait(150);
  s=await S();
  ok(s.players[0].deck.length===9 && s.players[0].hand.length===1,'HD02-015: バトルに勝ったとき → 1枚引く');

  // 13k. ダウンしたとき → 2枚引く（HD02-016）。ラインの一番上のホロビトを縦から横にしたときだけ
  await setup({line:[['HD02-016']]},{});
  s=await S(); await tapCard(s.players[0].line[0][0].uid); await clickSheet('button[data-tg]'); await wait(150);
  s=await S();
  ok(s.players[0].line[0][0].turned && s.players[0].deck.length===8 && s.players[0].hand.length===2,'HD02-016: 横向き（ダウン）にすると 2枚引く');
  ok((await log()).includes('ダウンした'),'HD02-016: 記録に「ダウンした」と出る');
  await tapCard(s.players[0].line[0][0].uid); await clickSheet('button[data-tg]'); await wait(150);
  s=await S();
  ok(!s.players[0].line[0][0].turned && s.players[0].deck.length===8,'HD02-016: 縦向きに戻しても引かない');
  // 束の下のカードの効果は未確定（§10）なので発動させない
  await setup({line:[['HD02-016','HD01-001']]},{});
  s=await S(); await p.evaluate(u=>openCardSheet(u),s.players[0].line[0][0].uid); await clickSheet('button[data-tg]'); await wait(150);
  s=await S();
  ok(s.players[0].line[0][0].turned && s.players[0].deck.length===10,'HD02-016: 束の下にあるときは横向きにしても発動しない');
  // 手動のときは発動しない
  await setup({line:[['HD02-016']]},{});
  await p.evaluate(()=>{ state.fxAuto=false; render(); });
  s=await S(); await tapCard(s.players[0].line[0][0].uid); await clickSheet('button[data-tg]'); await wait(150);
  ok((await S()).players[0].deck.length===10,'HD02-016: 効果が手動のときは横向きにしても引かない');

  // 13l. ワザ（2026-10-12〜 バトルフェイズの中で使う）: 先手から交互に1枚ずつ。使わないときはパス。両者が続けてパスしたら終わる（総合ルール 6.3.2.3・6.3.2.4）
  const fxq=()=>p.evaluate(()=>document.querySelector('#sheet .fxq')?.textContent||'');
  const fxopts=()=>p.evaluate(()=>[...document.querySelectorAll('#sheet button[data-fxa]')].map(b=>b.textContent));
  // バトルの結果の画面（「続ける」だけ）は押して進める（2026-10-16〜）
  const settle=async()=>{ for(let i=0;i<10;i++){ await wait(60); if(!(await p.$('#sheet [data-kind="result"]'))) return; await wait(450); await p.click('#sheet [data-kind="result"] button[data-fxa="0"]'); await wait(150); } };
  const pickOpt=async text=>{ await wait(450); await p.locator('#sheet button[data-fxa]',{hasText:text}).first().click(); await wait(150); await settle(); };
  const battle=async()=>{ await p.evaluate(()=>{ state.phase=1; render(); }); await p.click('#btnPhase'); await wait(200); await settle(); };
  const H5=[1,2,3,4,5].map(()=>({k:null,up:false}));
  await setup({hand:['PR-013'], line:[['HB01-001']], ena:['HD01-001','HD01-001'], heart:H5},{hand:['HD02-008'], line:[['HD01-001']], ena:['HD02-001','HD02-001'], heart:H5});
  await battle();
  ok((await fxq()).includes('いまは自分の番') && (await fxopts()).some(t=>t.includes('パス（相手の番へ）')),'ワザ: 先手（自分）の番から始まり、「パス（相手の番へ）」を選べる');
  await pickOpt('パス');
  ok((await fxq()).includes('いまは相手の番') && (await fxopts()).some(t=>t.includes('翠炎よ')),'ワザ: パスすると相手の番になり、相手の手札のワザが出る');
  await pickOpt('翠炎よ');
  s=await S();
  ok(s.players[1].ena.every(c=>c.turned) && s.players[1].waza.some(c=>c.key==='HD02-008' && c.turned),'ワザ: 相手が緑のエナ2枚を使用済みにして使い、ワザゾーンに横向きで置く');
  ok((await fxq()).includes('いまは自分の番'),'ワザ: 使ったら、また相手（自分）の番になる（交互に1枚ずつ）');
  ok((await fxopts()).some(t=>t==='パス（相手の番へ）') && !(await fxopts()).some(t=>t.includes('使用を終えて')),'ワザ: 「使う」か「パス」だけ（「使用を終える」はない）');
  await pickOpt('電光攻火');
  ok((await log()).includes('自分 9000') && (await log()).includes('相手 7000') && (await log()).includes('自分の勝ち'),'ワザ: 両者とも使えるワザがなくなったら（両者とも自動でパス）パワーを比べる（4000+5000 対 2000+5000）');
  s=await S();
  ok(s.players[0].grave.some(c=>c.key==='PR-013') && s.players[1].grave.some(c=>c.key==='HD02-008') && !s.players[0].waza.length && !s.players[1].waza.length,'ワザ: バトルが終わると、両者の使ったワザは墓地へ');
  // 先手が相手なら、相手の番から始まる
  await setup({hand:['PR-013'], line:[['HB01-001']], ena:['HD01-001','HD01-001'], heart:H5},{hand:['HD02-008'], line:[['HD01-001']], ena:['HD02-001','HD02-001'], heart:H5});
  await p.evaluate(()=>{ state.first=1; render(); });
  await battle();
  ok((await fxq()).includes('いまは相手の番'),'ワザ: 先手が相手なら、相手の番から始まる');
  await pickOpt('パス');
  ok((await fxq()).includes('いまは自分の番') && (await fxq()).includes('相手はパスしました'),'ワザ: 相手がパス → 自分の番');
  await pickOpt('パス');
  ok((await log()).includes('両者が続けてパスしたので、パワーを比べる') && (await S()).players[0].hand.length===1,'ワザ: 両者が続けてパスすれば、使わずにパワーを比べる（手札に残る）');
  // 手札・ワザゾーンのワザのメニューには「使う」ボタンを出さない（バトルのワザの手番で使う）
  await setup({hand:['HD02-008'], waza:['HD02-008']},{});
  s=await S(); await p.evaluate(u=>openCardSheet(u),s.players[0].hand[0].uid); await wait(450);
  ok(await p.evaluate(()=>!document.querySelector('#sheet button[data-wzuse]') && document.getElementById('sheet').textContent.includes('バトル中')),'ワザ: メニューには「使う」ボタンを出さず、バトル中に使うことを示す');
  await clickSheet('button[data-close="1"]');

  // 14. 手動に切り替えると何もしない
  await setup({hand:['HD01-001']},{});
  await p.click('#btnFx'); await wait(50);
  ok(await p.evaluate(()=>document.getElementById('btnFx').textContent)==='効果: 手動','ヘッダーで「効果: 手動」に切り替えられる');
  s=await S(); await moveTo(s.players[0].hand[0].uid,'line',0);
  s=await S(); ok(s.players[0].deck.length===10,'手動のときは出しても引かない');
  ok(await p.evaluate(()=>!document.querySelector('.fxb')),'手動のときは印も出ない');

  // 15. ドラッグで出しても発動する（エナ2枚で支払って出す）
  await setup({hand:['HD01-001'], ena:['HD01-001','HD01-001']},{});
  if(!touch){
    s=await S();
    const src=p.locator(`.card[data-cid="${s.players[0].hand[0].uid}"]`); await src.scrollIntoViewIfNeeded();
    const bb=await src.boundingBox();
    const dst=p.locator('#side-0 .lineslot[data-idx="0"]'); await dst.scrollIntoViewIfNeeded();
    const b2=await src.boundingBox(), db=await dst.boundingBox();
    await p.mouse.move(b2.x+b2.width/2,b2.y+b2.height/2); await p.mouse.down();
    await p.mouse.move(b2.x+b2.width/2,b2.y+b2.height/2-30,{steps:4});
    await p.mouse.move(db.x+db.width/2,db.y+db.height/2,{steps:8}); await p.mouse.up(); await wait(100);
    await wait(460); await p.locator('#sheet button',{hasText:'支払って出す'}).click(); await wait(150);
    s=await S(); ok(s.players[0].line[0].length===1 && s.players[0].deck.length===9,'ドラッグでラインに出しても（支払って）1枚引く');
  }

  ok(errs.length===0,'JSエラーなし '+errs.join(' | '));
  await b.close();
}
(async()=>{
  await run('pc',{width:1280,height:1000},false);
  await run('iphone',{width:390,height:844},true);
  await H.finish();
})();
