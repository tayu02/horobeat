// バトルフェイズの自動処理と、召喚フェイズのルール（依頼者の指示 2026-10-12）
// 確定（手引書）: 第1ラインから順にバトル／不戦勝／パワーの高いほうが勝つ／引き分けはお互いのホロビトだけがダメージ／
//   ダメージでダウン、ダウン中なら破壊（ホロビトは墓地・ハートは手札。代わりにトリガーを使える）／
//   ダブルダメージ・1バリア／ハートが0枚のときのダメージでトドメ／第1ラインの結果で次の先手
// 遊び方動画: ハートは上から順番に（重なりの一番上から）ダメージ。2ダメージはそのまま1ダメージを2回（依頼者の説明 2026-10-15）
// 召喚フェイズ: エナチャージは手札から1枚・ホロビトを出す前だけ／新しいラインは第1ラインに最も近い空きライン
const H = require('./harness.cjs');
const { devices, ok } = H;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function run(label, viewport, touch){
  console.log('\n=== '+label+' ===');
  const b=await H.launch();
  const ctx=await b.newContext({...(touch?devices['iPhone 13']:{}),viewport,hasTouch:!!touch,isMobile:!!touch});
  const p=await ctx.newPage(); H.watch(p, label); const errs=[]; p.on('pageerror',e=>errs.push(String(e)));
  await p.goto(H.URL);
  const S=()=>p.evaluate(()=>state);
  const log=()=>p.evaluate(()=>fxLines.join(' / '));
  const q=()=>p.evaluate(()=>document.querySelector('#sheet .fxq')?.textContent||'');
  const opts=()=>p.evaluate(()=>[...document.querySelectorAll('#sheet button[data-fxa]')].map(b=>b.textContent));
  // バトルの結果の画面（「続ける」だけ）は押して進める（2026-10-16〜 バトルごとに結果をカードの画像と並べて見せる）
  const settle=async()=>{ for(let i=0;i<10;i++){ await wait(60); if(!(await p.$('#sheet [data-kind="result"]'))) return; await wait(450); await p.click('#sheet [data-kind="result"] button[data-fxa="0"]'); await wait(150); } };
  const choose0=async text=>{ await wait(450); await p.locator('#sheet button[data-fxa]',{hasText:text}).first().click(); await wait(150); };
  const choose=async text=>{ await choose0(text); await settle(); };
  const picks=()=>p.evaluate(()=>[...document.querySelectorAll('.card.pickable')].map(e=>e.dataset.cid));
  const tap=async uid=>{ const el=p.locator(`.card[data-cid="${uid}"]`); await el.evaluate(e=>e.scrollIntoView({block:'center'})); if(touch) await el.tap(); else await el.click(); await wait(460); };
  const top=(s,pi,li)=>{ const st=s.players[pi].line[li]; return st[st.length-1]; };
  // 盤面を組む（ここだけスクリプト）。heart は数（裏向きの未確定カード）か、カードの配列
  const setup=async(me,opp,ex)=>{
    await p.evaluate(([me,opp,ex])=>{
      let n=0; const mk=(k,o,e)=>Object.assign({uid:'B'+(n++),owner:o,key:k,up:true,turned:false,note:''},e||{});
      const P=(spec,o)=>{ const pl={heart:[],waza:[],ena:[],hand:[],grave:[],deck:[],line:[[],[],[],[],[]],decklist:{}};
        for(let i=0;i<10;i++) pl.deck.push(mk(null,o,{up:false}));
        const hs=spec.heart===undefined?5:spec.heart;
        if(typeof hs==='number') for(let i=0;i<hs;i++) pl.heart.push(mk(null,o,{up:false}));
        else hs.forEach(k=>pl.heart.push(typeof k==='string'?mk(k,o,{up:false}):mk(k.k,o,Object.assign({up:false},k))));
        for(const z of ['hand','ena','grave','waza']) (spec[z]||[]).forEach(k=>pl[z].push(typeof k==='string'?mk(k,o):mk(k.k,o,k)));
        (spec.line||[]).forEach((st,i)=>st.forEach(k=>pl.line[i].push(typeof k==='string'?mk(k,o):mk(k.k,o,k))));
        return pl; };
      state=Object.assign({v:3,round:1,phase:1,first:0,fxAuto:true,players:[P(me,0),P(opp,1)]},ex||{});
      undoStack=[]; picking=null; fxAsk=null; fxClear(); closeSheet();
      document.querySelectorAll('details.doc').forEach(d=>d.open=false); render();
    },[me,opp,ex||{}]);
  };
  // 召喚フェイズ（後手）からフェイズ送りでバトルフェイズへ
  const battle0=async()=>{ await p.click('#btnPhase'); await wait(200); };
  const battle=async()=>{ await battle0(); await settle(); };

  // ---- 1. 勝ち負け: 負けたホロビトとハート（列の一番上）がダウン。次の先手 ----
  await setup({line:[['HB01-001']]},{line:[['HD01-001']]},{first:1});
  await battle();
  let s=await S();
  ok(await p.textContent('#phaseLbl')==='バトルフェイズ','フェイズ送りでバトルフェイズに入り、自動でバトルが進む');
  ok((await log()).includes('自分 4000') && (await log()).includes('相手 2000') && (await log()).includes('自分の勝ち'),'パワーを比べる: 4000 対 2000 → 自分の勝ち');
  ok(top(s,1,0).turned && !top(s,0,0).turned,'負けた相手のホロビトがダウン（横向き）、勝った側はそのまま');
  ok(s.players[1].heart[4].turned && s.players[1].heart.slice(0,4).every(c=>!c.turned) && s.players[0].heart.every(c=>!c.turned),'負けた側のハートは、重なりの一番上の1枚だけがダウン（ルール動画「上から順番に」）');
  // 重なりの一番上は、持ち主にいちばん近い端（相手は上端）に、ほかのハートの上に重ねて表示する
  const hp=await p.evaluate(()=>{ const els=[...document.querySelectorAll('#side-1 .z-heart .card')]; const r=els.map(e=>e.getBoundingClientRect().top);
    const t=els.findIndex(e=>e.classList.contains('turned')); return {t, top:r[t], others:r.filter((_,i)=>i!==t), z:els[t]===document.elementFromPoint(els[t].getBoundingClientRect().left+8, els[t].getBoundingClientRect().top+8)?.closest('.card')}; });
  ok(hp.t===4 && hp.others.every(y=>y>hp.top) && hp.z,'相手のダウンしたハートは、相手の列の上端（相手に近い端）で、ほかのハートの上に重なって見える '+JSON.stringify(hp));
  ok(s.nextFirst===0 && (await log()).includes('次のラウンドの先手'),'第1ラインに勝った自分が次の先手（いまの先手は相手）');
  ok(s.battle===null && (await p.textContent('#flow')).includes('バトルフェイズ終了'),'5つのラインを終えるとバトルフェイズ終了と出る');
  ok(await p.evaluate(()=>!!document.querySelector('#side-1 .lineslot[data-idx="0"] .card.turned')),'盤面でもダウンしたカードが横向きに出る');
  await p.click('#btnPhase'); await wait(80); await p.click('#btnPhase'); await wait(80);
  s=await S();
  ok(s.round===2 && s.first===0 && s.phase===0,'次のラウンドで、第1ラインに勝った自分が先手になる');

  // ---- 2. 引き分け: お互いのホロビトがダメージ、ハートは受けない。第1ラインの引き分けで先手後手が入れ替わる ----
  await setup({line:[['HB01-001']]},{line:[['HD02-003']]});
  await battle(); s=await S();
  ok((await log()).includes('引き分け') && top(s,0,0).turned && top(s,1,0).turned,'引き分け（4000 対 4000）: お互いのホロビトがダウン');
  ok(s.players.every(P=>P.heart.every(c=>!c.turned)),'引き分け: ハートはダメージを受けない');
  ok(s.nextFirst===1,'第1ラインが引き分け → 次のラウンドは先手後手が入れ替わる');
  // ---- 2b. 引き分けは、お互いのホロビトにそれぞれ1ダメージ。すでにダウンしていれば破壊、していなければダウン（公式「よくある質問」）----
  await setup({line:[[{k:'HB01-001',turned:true}]]},{line:[['HD02-003']]});
  await battle(); s=await S();
  ok(!s.players[0].line[0].length && s.players[0].grave.some(c=>c.key==='HB01-001') && top(s,1,0).turned,'引き分け: すでにダウンしていたホロビトは1ダメージで破壊され、ダウンしていないほうはダウンする（よくある質問）');
  ok(s.players.every(P=>P.heart.every(c=>!c.turned)) && s.players.every(P=>P.heart.length===5),'引き分け: どちらもバトルに勝っていないので、お互いのハートにダメージはない（よくある質問）');
  // ---- 2c. ダウンしているホロビトも通常通りバトルを行い、勝ったときは通常通りダメージを与える（公式「よくある質問」）----
  await setup({line:[[{k:'HB01-001',turned:true}]]},{line:[['HD01-001']]});
  await battle(); s=await S();
  ok((await log()).includes('自分の勝ち') && top(s,1,0).turned && s.players[1].heart[4].turned,'ダウンしている自分のホロビト（4000）も通常どおりバトルし、勝って相手のホロビトとハートにダメージを与える（よくある質問）');

  // ---- 3. ダウン中に負ける → 破壊されて墓地へ。束なら重なっているカードも同時に墓地へ（総合ルール 7.4.1.1）----
  await setup({line:[['HB01-001']]},{line:[[{k:'HD01-001',turned:true}],[{k:'HB01-001'},{k:'HD01-001',turned:true}]]},{});
  await p.evaluate(()=>{ state.players[0].line[1].push({uid:'X1',owner:0,key:'HB01-033',up:true,turned:false,note:''}); render(); });
  await battle();
  s=await S();
  ok(!s.players[1].line[0].length && s.players[1].grave.some(c=>c.key==='HD01-001'),'ダウン中のホロビトが負ける → 破壊されて墓地へ');
  ok(!(await q()).includes('下のカード'),'束が破壊されるときも、下のカードをどうするかは聞かない');
  ok(!s.players[1].line[1].length && s.players[1].grave.filter(c=>c.key==='HB01-001').length===1 && s.players[1].grave.length===3 && s.players[1].grave.every(c=>!c.turned),
    '束の一番上が破壊されると、重なっていたカードも同時に墓地へ（総合ルール 7.4.1.1）');

  // ---- 4. 破壊されない（HD01-017）: ダウンしたまま残る ----
  await setup({line:[['HB01-065']]},{line:[[{k:'HD01-017',turned:true}]]});
  await battle();
  ok(!(await q()).includes('どちらを先に'),'勝ったときの効果（HB01-065）があっても、ダメージとの順番は聞かない（勝ったときの効果が先。総合ルール 6.3.2.7）');
  s=await S();
  ok(s.players[1].line[0].length===1 && top(s,1,0).turned && (await log()).includes('ダウンしたままラインに残る'),'HD01-017 はダウン中に負けても破壊されず、ダウンしたまま残る');

  // ---- 5. 1バリア: プレイヤーが受けるダメージが1減る（ホロビトは減らない） ----
  await setup({line:[['HB01-001']]},{line:[['HD02-002']]});
  await battle(); s=await S();
  ok(top(s,1,0).turned && s.players[1].heart.every(c=>!c.turned) && (await log()).includes('1バリア −1'),'1バリア: 負けたホロビトはダウンするが、ハートへのダメージは 1−1＝0');

  // ---- 6. ダブルダメージ: 2ダメージはそのまま1ダメージを2回（遊び方動画。依頼者の説明 2026-10-15）----
  // 依頼者の例: 一番上のハートがダウンしているなら、それが破壊されてトリガーチェック、次のハートがダウン
  await setup({line:[['HD02-006']]},{line:[['HB01-001']], heart:['HD01-001','HD01-001','HD01-001',{k:'PR-013',turned:true}]});
  await battle();
  s=await S();
  ok((await log()).includes('受けるダメージ：2') && (await log()).includes('2 回目') && (await q()).includes('電光攻火') && (await q()).includes('ハートから破壊された') &&
     s.players[1].check.length===1 && s.players[1].check[0].key==='PR-013' && s.players[1].heart.length===3 && s.players[1].heart[2].turned,
    'ダブルダメージ: 1回目で一番上のダウンしているハート（電光攻火）が破壊されてチェックゾーンへ、2回目で次のハートがダウン。そのあとチェック処理でトリガーを使うか聞く（総合ルール 7.6.2・7.7.1.1.1）');
  await choose('中断する');
  ok((await p.textContent('#flow')).includes('バトルを続ける'),'中断すると、上部に「バトルを続ける」が出る');
  await p.click('#flow button[data-flow="resume"]'); await wait(200);
  ok((await q()).includes('電光攻火') && (await S()).players[1].heart.length===3,'「バトルを続ける」で同じ所から再開する（ダメージを入れ直さない）');
  await choose('使わずに手札に');
  s=await S();
  ok(s.players[1].heart.length===3 && s.players[1].heart[2].turned && s.players[1].heart.slice(0,2).every(c=>!c.turned) && s.players[1].hand.some(c=>c.key==='PR-013'),
    'ダブルダメージ: 電光攻火は手札に加わり、次のハートはダウンしたまま（依頼者の説明どおり）');
  ok(s.battle===null,'チェック処理のあと、残りのラインを処理して終わる');
  // ハートがすべて縦向きなら: 1回目で一番上がダウン、2回目でそのハートが破壊（総合ルール 7.6.1・7.6.2。依頼者の判断 2026-10-16 とも同じ）
  await setup({line:[['HD02-006']]},{line:[['HB01-001']]});
  await battle();
  ok((await q()).includes('ハートから破壊された') && (await S()).players[1].heart.length===4 && (await S()).players[1].check.length===1,'すべて縦向き: 1回目で一番上がダウンし、2回目でそのハートが破壊されてチェックゾーンへ');
  await choose('使わずに手札に');
  s=await S();
  ok(s.players[1].heart.length===4 && s.players[1].heart.every(c=>!c.turned),'すべて縦向き: 残りの4枚は縦向きのまま');
  // 途中でハートが0枚になってもトドメにはならない
  await setup({line:[['HD02-006']]},{line:[['HB01-001']], heart:[{k:'PR-013',turned:true}]});
  await battle(); await choose('使わずに手札に');
  s=await S();
  ok(s.winner===undefined && !s.players[1].heart.length && (await log()).includes('トドメにはならない'),
    '1回目で最後のハートが破壊されて0枚になっても、2回目でトドメにはならない（手引書「相手のハートが残っている時は、何ダメージ与えてもトドメを刺せません」）');
  // ダブルダメージ × 1バリア → 1ダメージ（手引書）
  await setup({line:[['HD02-006']]},{line:[['HD02-002']]});
  await battle(); s=await S();
  ok((await log()).includes('受けるダメージ：1') && s.players[1].heart[4].turned,'ダブルダメージ × 1バリア → 1ダメージ（手引書）で、ハートがダウン');
  // 自分が負けたとき: 自分のハートは、自分の列の下端（自分に近い端）の1枚からダウンする
  await setup({line:[['HD01-001']]},{line:[['HB01-001']]});
  await battle(); s=await S();
  const mp=await p.evaluate(()=>{ const els=[...document.querySelectorAll('#side-0 .z-heart .card')]; const r=els.map(e=>e.getBoundingClientRect().top);
    const t=els.findIndex(e=>e.classList.contains('turned')); return {t, top:r[t], others:r.filter((_,i)=>i!==t)}; });
  ok(s.players[0].heart[4].turned && mp.t===4 && mp.others.every(y=>y<mp.top),'自分のハートは、自分の列の下端（自分に近い端）の1枚がダウンする '+JSON.stringify(mp));

  // ---- 7. トドメ: ハートが0枚のときにダメージ → 勝利（勝利条件①）。そこで止まる ----
  await setup({line:[['HB01-001'],['HB01-001']]},{line:[['HD01-001'],['HD01-001']], heart:0});
  await battle(); s=await S();
  ok(s.winner===0 && (await p.textContent('#flow')).includes('自分の勝利') && (await p.textContent('#flow')).includes('勝利条件①'),'ハートが0枚の相手にダメージ → 自分の勝利（勝利条件①）');
  ok(!top(s,1,1).turned,'勝敗が決まったら、残りのバトルは行わない');

  // ---- 8. ハートが破壊される → トリガー（任意）----
  // ドローT: 墓地へ置き、3枚引く
  await setup({line:[['HB01-001']]},{line:[['HD01-001']], heart:[{k:'PR-013',turned:true}]});
  await battle();
  ok((await q()).includes('ハートから破壊された') && (await q()).includes('電光攻火') && (await opts()).some(t=>t.includes('ドローT')),'ダウンしているハートにダメージ → 破壊。カード名を示し、トリガーを使うか聞く（任意）');
  await choose('トリガーを使う');
  s=await S();
  ok(s.players[1].grave.some(c=>c.key==='PR-013') && s.players[1].hand.length===3 && !s.players[1].heart.length,'ドロートリガー: 墓地へ置き、3枚引く');
  // 使わない → 手札に加える
  await setup({line:[['HB01-001']]},{line:[['HD01-001']], heart:['HD01-001',{k:'PR-013',turned:true}]});
  await battle(); await choose('使わずに手札に');
  s=await S();
  ok(s.players[1].hand.some(c=>c.key==='PR-013' && c.up) && s.players[1].heart.length===1,'トリガーを使わなければ手札に加える（表向き）');
  // エントリーT: 空いているラインの1番前に出す。出たときの効果も発動（アカナー: 下にカードがないなら1枚引く）
  await setup({line:[['HB01-001'],['HB01-001']]},{line:[['HD01-001'],['HB01-001']], heart:['HD01-001',{k:'HD01-010',turned:true}]});
  await battle();
  ok((await opts()).some(t=>t.includes('エントリーT')),'エントリートリガーを使うか聞く');
  await choose('トリガーを使う');
  ok((await opts()).some(t=>t.includes('第3ライン')) && (await opts()).some(t=>t.includes('オーバービート')),'エントリートリガー: 空いているラインの1番前（第3ライン）か、オーバービートで出すかを選ぶ（手引書）');
  await choose('第3ライン');
  let s8=await S();
  ok(s8.players[1].line[2].length===1 && s8.players[1].line[2][0].key==='HD01-010' && s8.players[1].hand.length===1,'エントリートリガー: 第3ラインに出て、「出たとき」で1枚引く（コストは支払わない）');
  ok((await log()).includes('第2ライン'),'そのあと第2ラインのバトルへ進む');
  // よくある質問③（2026-12-01 受領）: 第3ラインで不戦勝 → 相手がエントリートリガーで第3ラインに出す → 第3ラインでバトルはやり直さず、第4ラインへ
  //（総合ルール ＊6.3.2.14。第1・第2ラインは同じパワーで引き分けにして、ハートを減らさない）
  await setup({line:[['HB01-001'],['HB01-001'],['HB01-001'],['HB01-001']]},{line:[['HB01-001'],['HB01-001']], heart:['HD01-001','HD01-001',{k:'HD01-010',turned:true}]});
  await battle();
  ok((await log()).includes('第3ライン：自分の「') && (await opts()).some(t=>t.includes('エントリーT')),'（よくある質問③）第3ラインで不戦勝し、相手のハート（エントリートリガー）が破壊される');
  await choose('トリガーを使う');
  ok((await opts()).some(t=>t.includes('第3ライン')),'（よくある質問③）相手の第1・第2ラインにはホロビトがいるので、出す先は第3ライン（自分のホロビトがいない最も内側）');
  await choose('第3ライン');
  s8=await S(); const L8=await log();
  ok(s8.players[1].line[2].length===1 && s8.players[1].line[2][0].key==='HD01-010' && !s8.players[1].line[2][0].turned,'（よくある質問③）第3ラインに出たホロビトは、バトルしない（ダウンしていない）');
  ok(!/第3ライン：自分「[^」]+」 対/.test(L8),'（よくある質問③）第3ラインのバトルはもう終わっているので、やり直さない '+JSON.stringify(L8.slice(-300)));
  ok(L8.includes('第4ライン：自分の「') && s8.players[1].heart.length===2 && s8.players[1].heart[1].turned,'（よくある質問③）次の第4ラインからバトルを行う（自分の不戦勝で、相手のハートがダウン）');
  ok(s8.phase===2 && !s8.battle,'（よくある質問③）第4ラインより外側にホロビトはいないので、バトルフェイズのバトルを終える');

  // ---- 公式サイトのよくある質問（2026-12-01 取得）----
  // FAQ「オーバートリガーで、いまバトルしているラインにオーバービートで出したホロビトの『バトルが終わったとき』は発動する」
  // 負けた相手のハート（妖狐 七尾 HB01-031: オーバーT・バトルが終わったとき、赤のエナを未使用にして回復）でオーバービートする
  await setup({line:[['HB01-001']]},{line:[['HD01-001']], ena:[{k:'HD01-001',turned:true}], heart:['HD01-001',{k:'HB01-031',turned:true}]});
  await battle(); await choose('トリガーを使う');
  let pf=await picks(); let sf=await S();
  ok(pf.includes(sf.players[1].line[0][0].uid),'（公式FAQ）オーバートリガー: いまバトルしている第1ラインのホロビト（ダウン中）にも重ねられる');
  await tap(sf.players[1].line[0][0].uid); await settle();
  pf=await picks(); sf=await S();
  ok(sf.players[1].line[0].length===2 && sf.players[1].line[0][1].key==='HB01-031' && pf.length===1 && pf[0]===sf.players[1].ena[0].uid,
     '（公式FAQ）バトルの途中で重なった「妖狐 七尾」の「バトルが終わったとき」が発動し、赤のエナを選ばせる');
  await tap(pf[0]); await settle();
  sf=await S();
  ok(!sf.players[1].ena[0].turned,'（公式FAQ）選んだエナが未使用になる（効果が最後まで処理される）');
  // 逆に、「バトルが終わったとき」を持つホロビトが、バトルの途中でオーバービートされたら発動しない
  await setup({line:[['HB01-031']], ena:[{k:'HD01-001',turned:true}], heart:['HD01-001',{k:'HB01-097',turned:true}]},{line:[['HB01-033']]});
  await battle(); await choose('トリガーを使う');
  sf=await S();
  await tap(sf.players[0].line[0][0].uid); await settle();
  sf=await S();
  ok(sf.players[0].line[0].length===2 && sf.players[0].line[0][1].key==='HB01-097' && sf.players[0].ena[0].turned && (await log()).includes('もうラインの一番上にいないので'),
     '（公式FAQ）逆に、重ねられた側の「妖狐 七尾」の「バトルが終わったとき」は発動しない（エナはそのまま）');

  // FAQ「ヨスズメ」: チェック処理の間も、ワザゾーンのワザ・ブーストのパワーは同じラインのホロビトに加算されている。
  // 第1ラインのレオまる（2000）にブースト +2000 → 4000 なら、破壊されたハートの ヨスズメ(HB01-021) を第2ラインに出せる
  await setup({hand:['HD02-010'], line:[['HD01-001']], ena:['HD02-001'], heart:['HD01-001',{k:'HB01-021',turned:true}]},{line:[['HB01-033']]});
  await battle0(); await choose('ブーストで使う');   // 使えるものがなくなるので、そのまま両者パスになり、勝敗が決まる
  ok((await opts()).some(t=>t.includes('エントリーT')),'（公式FAQ ヨスズメ）負けて、ハートの ヨスズメ が破壊される');
  await choose('トリガーを使う');
  // 出し先は第2ラインだけ（第1ラインのレオまるに重ねると、その隣の第2ラインに 4000 以上がいない）なので、選ぶ画面を出さずに出す
  const yoS=await S();
  ok(yoS.players[0].line[1][0]?.key==='HB01-021' && (await log()).includes('第2ラインに出した'),'（公式FAQ ヨスズメ）隣の第1ラインのレオまるは 2000＋ブースト2000＝4000 なので、第2ラインに出せる');
  // ブーストがなければ 2000 なので出せない
  await setup({line:[['HD01-001']], heart:['HD01-001',{k:'HB01-021',turned:true}]},{line:[['HB01-033']]});
  await battle();
  const yo2=await opts();
  ok(!yo2.some(t=>t.includes('トリガーを使う')) && (await q()).includes('隣のラインにパワー 4000 以上のホロビトがいない'),
     '（公式FAQ ヨスズメ）ブーストがなく 2000 のままなら出せないので、トリガーは使えない（理由を示す） '+JSON.stringify(yo2));
  await p.evaluate(()=>{ fxAsk=null; picking=null; closeSheet(); });

  // FAQ「同じタイミングで複数の効果が発動したら、先手プレイヤーの効果から解決する」（総合ルール 7.8.3）
  // 両者の 妖狐 七尾 が引き分け → 両方の「バトルが終わったとき」。先手は相手
  await setup({line:[['HB01-031']], ena:[{k:'HD01-001',turned:true}]},{line:[['HB01-031']], ena:[{k:'HD01-001',turned:true}]},{first:1});
  await battle();
  let so=await S(); pf=await picks();
  ok(!(await p.isVisible('#sheet button[data-fxa]')) && pf.length===1 && pf[0]===so.players[1].ena[0].uid && (await log()).includes('先手（相手）の効果から処理する'),
     '（公式FAQ）同時に発動した両者の効果は、順番を聞かずに先手（相手）の効果から処理する');
  await tap(pf[0]); await settle();
  so=await S(); pf=await picks();
  ok(!so.players[1].ena[0].turned && pf.length===1 && pf[0]===so.players[0].ena[0].uid,'（公式FAQ）先手の効果が終わってから、後手（自分）の効果を処理する');
  await tap(pf[0]); await settle();
  ok(!(await S()).players[0].ena[0].turned,'（公式FAQ）後手の効果も最後まで処理される');
  // オーバーT: コストが小さいホロビトの上にオーバービートで出す
  await setup({line:[['HB01-001']]},{line:[['HD01-001'],['HB01-001']], heart:['HD01-001',{k:'HB01-033',turned:true}]});
  await battle(); await choose('トリガーを使う');
  let pk=await picks();
  s8=await S();
  ok(pk.length===2 && pk.includes(s8.players[1].line[1][0].uid),'オーバートリガー: 下にできるのは、コストが小さい（6より小さい）ラインの一番上のホロビト');
  await tap(s8.players[1].line[1][0].uid);
  s8=await S();
  ok(s8.players[1].line[1].length===2 && top(s8,1,1).key==='HB01-033','オーバートリガー: 選んだホロビトの上に出る（コストは支払わない）');
  // よくある質問②（色）: コストを支払わないなら色の制限はない。青のホロビトのオーバートリガーで、赤のホロビトに重ねられる。
  // コスト未満の条件はそのまま（総合ルール 8.3.3.2 6.2.5.5.1.1）
  await setup({line:[['HB01-001']]},{line:[['HD01-001'],['HB01-001']], ena:['HD01-001'], heart:['HD01-001',{k:'HB01-097',turned:true}]});
  await battle(); await choose('トリガーを使う');
  pk=await picks(); s8=await S();
  ok(pk.length===2 && pk.includes(s8.players[1].line[1][0].uid),'オーバートリガー（青）: 赤のホロビトも下にできる（コストを支払わないので色の制限はない。よくある質問②）');
  await tap(s8.players[1].line[1][0].uid);
  s8=await S();
  ok(top(s8,1,1).key==='HB01-097' && s8.players[1].ena.every(c=>!c.turned),'オーバートリガー（青）: 赤の雷獣 レオの上に出て、エナは使わない');
  // ラストオーバーT: 手札に加えて1枚引く。その時点のハートが1枚以下なら、オーバービートで出せる
  await setup({line:[['HB01-001']]},{line:[['HD01-001'],['HB01-001']], heart:[{k:'HD02-006',turned:true}]});
  await battle(); await choose('トリガーを使う');
  s8=await S();
  ok(s8.players[1].hand.length===2 && s8.players[1].hand.some(c=>c.key==='HD02-006') && (await q()).includes('ハートが 0 枚（1枚以下）'),'ラストオーバートリガー: 手札に加えて1枚引き、ハートが0枚なのでオーバービートで出せると聞く');
  await choose('オーバービートで出す');
  await tap(s8.players[1].line[1][0].uid);
  s8=await S();
  ok(top(s8,1,1).key==='HD02-006' && s8.players[1].hand.length===1,'ラストオーバートリガー: 手札からオーバービートで出る（コストは支払わない）');
  // ハートが2枚以上残っていれば、オーバービートでは出せない
  await setup({line:[['HB01-001']]},{line:[['HD01-001'],['HB01-001']], heart:['HD01-001','HD01-001',{k:'HD02-006',turned:true}]});
  await battle(); await choose('トリガーを使う');
  ok((await log()).includes('1枚以下ではない') && (await S()).players[1].hand.length===2,'ラストオーバートリガー: ハートが2枚残っていれば、手札に加えて1枚引くだけ');

  // エントリーT でオーバービートで出す: 下のホロビトのダウンが解除され、下の「オーバービートされるとき」も発動する
  await setup({line:[['HB01-001']]},{line:[['HD01-001'],[{k:'HD02-009',turned:true}]], heart:['HD01-001',{k:'HD01-010',turned:true}]});
  await battle(); await choose('トリガーを使う'); await choose('オーバービートで出す');
  s8=await S(); pk=await picks();
  ok(pk.length===2 && pk.includes(s8.players[1].line[1][0].uid),'エントリートリガー（オーバービート）: 下にできるのは、コストが小さい（3より小さい）ラインの一番上のホロビト');
  await tap(s8.players[1].line[1][0].uid);
  ok((await q()).includes('同時に 2 つの相手の効果') && (await q()).includes('7.8.4'),'出たとき（アカナー）とオーバービートされるとき（すやすやジャンボ）が同時に発動し、どちらも相手の効果なので、相手が順番を選ぶ（総合ルール 7.8.4）');
  await choose('すやすやジャンボ');
  s8=await S();
  ok(s8.players[1].line[1].length===2 && top(s8,1,1).key==='HD01-010' && !s8.players[1].line[1][0].turned && s8.players[1].hand.length===1,
    'エントリートリガー（オーバービート）: 重ねて出し、下のダウンを解除。すやすやジャンボで1枚引き、アカナーは下にカードがあるので引かない');
  // トリガーを使えないとき（空いたラインがなく、コストが小さいホロビトもいない）は、手札に加えるだけ
  await setup({line:[['HB01-001']]},{line:[['HD01-001'],['HB01-001'],['HB01-001'],['HB01-001'],['HB01-001']], heart:['HD01-001',{k:'HD01-001',turned:true}]});
  await battle();
  ok((await q()).includes('いまは使えません') && !(await opts()).some(t=>t.includes('トリガーを使う')) && (await opts()).some(t=>t.includes('使わずに手札に')),
    'エントリートリガーを使えない（空いたラインがなく、重ねられるホロビトもいない）ときは理由を示し、手札に加えるだけ');
  await choose('使わずに手札に');
  // 「効果: 手動」でも、トリガーはルールなので選べる（出たときの効果は処理しない）
  await setup({line:[['HB01-001']]},{line:[['HD01-001']], heart:['HD01-001',{k:'HD01-001',turned:true}]});
  await p.evaluate(()=>{ state.fxAuto=false; render(); });
  await battle();
  ok((await opts()).some(t=>t.includes('トリガーを使う')) && (await p.textContent('#sheet h3')).includes('チェック処理'),'「効果: 手動」のときも、ハートが破壊されたらトリガーを使うか聞く（トリガーチェック）');
  await choose('トリガーを使う');
  s8=await S();
  ok(s8.players[1].line[1].length===1 && s8.players[1].line[1][0].key==='HD01-001' && !s8.players[1].hand.length,'「効果: 手動」: エントリートリガーでラインに出る。レオまるの「出たとき」は手動なので引かない');

  // ---- 8b. チェックゾーンに2枚: どのカードからチェック処理をするかを選ぶ（総合ルール 7.7.2.1.1）----
  await setup({line:[['HD02-006']]},{line:[['HB01-001']], heart:['HD01-001',{k:'HD01-010',turned:true},{k:'PR-013',turned:true}]});
  await battle();
  s=await S();
  ok(s.players[1].check.length===2 && s.players[1].heart.length===1 && (await q()).includes('どのカードからチェック処理') &&
     (await opts()).some(t=>t.includes('ウキウキ学生 アカナー')) && (await opts()).some(t=>t.includes('電光攻火')),
    'ダブルダメージで2枚とも破壊 → 2枚ともチェックゾーンに置いてから、どれから処理するかを選ぶ（破壊された順番に関係なく選べる）');
  await choose('ウキウキ学生 アカナー');
  ok((await q()).includes('ウキウキ学生 アカナー') && (await q()).includes('ハートから破壊された'),'選んだカード（あとに破壊されたほう）からチェック処理をする');
  await choose('使わずに手札に');
  ok((await q()).includes('電光攻火') && (await S()).players[1].check.length===1,'残りの1枚もチェック処理をする');
  await choose('使わずに手札に');
  s=await S();
  ok(!s.players[1].check.length && s.players[1].hand.length===2,'チェックゾーンが空になるまで繰り返す');
  // チェックゾーンのカードは、相手の画面でも中身を描かない（ハートゾーンの見出しに枚数だけ出す）
  await setup({line:[['HD02-006']]},{line:[['HB01-001']], heart:['HD01-001',{k:'PR-013',turned:true}]});
  await battle();
  ok((await p.textContent('#side-1 .z-heart .zlabel')).includes('チェック 1'),'チェック処理の間、ハートゾーンの見出しにチェックゾーンの枚数を出す');
  await choose('使わずに手札に');

  // ---- 8c. バトルフェイズアクション: 先手から交互に。一方がパスし、直後にもう一方もパスしたらパワーを比べる（総合ルール 6.3.2.3・6.3.2.4）----
  await setup({hand:['PR-013','PR-013'], ena:['HD01-001','HD01-001','HD01-001','HD01-001'], line:[['HD01-001']]},
              {hand:['PR-013','PR-013'], ena:['HD01-001','HD01-001','HD01-001','HD01-001'], line:[['HB01-001']]},{first:0});
  await p.evaluate(()=>{ AI_DELAY=0; });
  await battle0();
  ok((await q()).includes('いまは自分の番') && (await opts()).some(t=>t==='パス（相手の番へ）') && !(await opts()).some(t=>t.includes('使用を終えて')),
    '先手（自分）から。選べるのは「ワザを使う」「パス」（「使用を終える」はない）');
  await choose0('パス');
  ok((await q()).includes('いまは相手の番') && (await q()).includes('自分はパスしました') && (await opts()).some(t=>t.includes('パス（自分もパスしたので、パワーを比べる）')),
    '自分がパス → 相手の番。相手がここでパスすればパワーを比べる');
  await choose0('電光攻火');
  ok((await q()).includes('いまは自分の番') && !(await q()).includes('パスしました'),'相手がワザを使う → 自分の番（パスは続いていない）');
  await choose0('パス');
  ok((await opts()).some(t=>t.includes('パス（自分もパスしたので、パワーを比べる）')),'自分がまたパス → 相手の番（ここで相手がパスすれば終わる）');
  await choose0('パス');
  ok((await log()).includes('両者が続けてパスしたので、パワーを比べる') && !!(await p.$('#sheet [data-kind="result"]')) && (await log()).includes('相手 9000'),
    '自分パス → 相手ワザ → 自分パス → 相手パス で、パワーを比べる（相手 4000＋5000）');
  await settle();
  // 使えるワザ・ブーストがない側は自動でパス。両方とも使えなければ、そのままパワーを比べる
  await setup({hand:['PR-013'], ena:['HD01-001','HD01-001'], line:[['HD01-001']]},{line:[['HB01-001']]},{first:1});
  await battle0();
  ok((await log()).includes('相手：パス（使えるワザ・ブーストがない）') && (await q()).includes('いまは自分の番') && (await q()).includes('相手はパスしました'),
    '先手の相手は使えるものがないので自動でパス → 自分の番');
  await choose0('パス');
  ok(!!(await p.$('#sheet [data-kind="result"]')),'自分もパス → パワーを比べる');
  await settle();
  // バトルの途中で相手のホロビトがいなくなったら、パワーを比べる時点でいる自分のホロビトの勝ち（総合ルール 6.3.2.6）
  await setup({hand:['PR-013'], ena:['HD01-001','HD01-001'], line:[['HD01-001']]},{line:[['HB01-033']]},{first:0});
  await battle0();
  await p.evaluate(()=>{ const t=state.players[1].line[0][0]; moveCard(t.uid,1,'grave'); render(); });
  await choose0('パス');
  ok(!(await q()).includes('結果を選んで') && (await log()).includes('相手のホロビトがいなくなり') && (await S()).battle.winner===0,
    'バトルの途中で相手のホロビトがいなくなった → 結果を聞かずに、自分のホロビトだけがいるので自分の勝ち');
  await settle();
  ok((await S()).players[1].heart[4].turned,'勝った自分は、相手プレイヤー（ハート）に1ダメージ');

  // ---- 9. バトルのダメージでダウン → 「ダウンしたとき」（HD02-016） ----
  await setup({line:[['HD01-016']]},{line:[['HD02-016']]});
  await battle(); s=await S();
  ok(top(s,1,0).turned && s.players[1].hand.length===2,'HD02-016: バトルに負けてダウンすると、「ダウンしたとき」で2枚引く');

  // ---- 10. HB01-065: 勝ったとき正面を破壊（パワーの比は計算した値で判定）→ 1バリアは発動しない（印字） ----
  await setup({line:[['HB01-065']]},{line:[['HD02-002']]});
  await battle();
  s=await S();
  ok(s.players[1].grave.some(c=>c.key==='HD02-002') && !(await q()).includes('倍以上ですか'),'HB01-065: パワー 14000 は正面の 2000 の2倍以上 → 聞かずに正面を破壊');
  ok((await log()).includes('1バリアは発動しない') && (await log()).includes('受けるダメージ：2'),'HB01-065: 破壊した相手の1バリアは発動しない（印字）。ダブルダメージで2');
  ok((await q()).includes('ハートから破壊された'),'HB01-065: 2ダメージ（1ダメージを2回）で、一番上のハートがダウンしてから破壊される（勝ったときの効果が先なので、正面の1バリアは働かない。総合ルール 6.3.2.7〜6.3.2.9）');
  await choose('使わずに手札に');

  // ---- 11. 常時の効果のパワー: 判定できれば足す（疾風のカマイチ 第2ライン +2500） ----
  await setup({line:[[],['HD01-005']]},{line:[[],['HB01-001']]});
  await p.evaluate(()=>{ state.players[0].line[0].push({uid:'Y1',owner:0,key:'HB01-001',up:true,turned:false,note:''}); state.players[1].line[0].push({uid:'Y2',owner:1,key:'HB01-001',up:true,turned:false,note:''}); render(); });
  await battle();
  ok((await log()).includes('自分 5500') && (await log()).includes('効果 +2500'),'HD01-005: 第2ラインにいるので +2500（3000+2500＝5500）を足して比べる');
  // 判定できない条件は聞く（未確定カードがラインにいると、ホロビトの数が決まらない）
  await setup({line:[['HD01-015'],['HB01-001'],['HB01-001'],[{k:null}]]},{line:[['HB01-033']]});
  await battle();
  ok((await q()).includes('臨戦！ レオ') && (await q()).includes('4体以上'),'パワーの条件が判定できなければ聞く（HD01-015 の「4体以上」）');
  await choose('満たしている');
  ok((await log()).includes('自分 10000'),'「満たしている」→ 6000+4000＝10000');

  // ---- 12. バトルが終わったとき（HD01-014: 自分のホロビトを1体選び、回復する） ----
  await setup({line:[['HD01-014']]},{line:[['HD02-007']]});
  await battle();
  let pk2=await picks(); s=await S();
  ok(pk2.includes(top(s,0,0).uid) && top(s,0,0).turned,'HD01-014: 負けてダウンしたあと、「バトルが終わったとき」で回復するホロビトを選ぶ');
  await tap(top(s,0,0).uid);
  ok(!top(await S(),0,0).turned,'HD01-014: 選んだ自分（ダウン中）が回復する');

  // ---- 13. 両者ともいない第1ライン → 次の先手は入れ替わる（総合ルール 6.3.7.3）。途中でフェイズ送り → 確かめてから進む ----
  await setup({hand:['PR-013'], ena:['HD01-001','HD01-001'], line:[[],['HB01-001']]},{line:[[],['HD01-001']]});
  await battle0();
  s=await S();
  ok(s.nextFirst===1 && (await log()).includes('第1ラインのバトルが行われなかった') && !(await q()).includes('次のラウンドの先手'),
    '第1ラインにバトルがない → 聞かずに、次のラウンドは先手と後手が入れ替わる（いまの先手は自分 → 次は相手。総合ルール 6.3.7.3）');
  ok((await q()).includes('第2ライン') || (await p.textContent('#sheet h3')).includes('第2ライン'),'第1ラインは飛ばして、第2ラインのバトルへ');
  await choose('中断する');
  await p.click('#btnPhase'); await wait(100);
  ok((await p.textContent('#sheet')).includes('バトルの途中です'),'バトルの途中でフェイズ送り → 画面の中で確かめる（ブラウザの確認窓は公開先で出ないので使わない）');
  await H.confirmNo(p); await wait(60);
  ok((await S()).phase===2 && !!(await S()).battle,'「やめる」ならバトルフェイズのまま');
  await p.click('#btnPhase'); await H.confirmYes(p); await wait(100);
  ok((await S()).phase===3 && (await log()).includes('残りのバトルを行わずに'),'「エンドフェイズへ進む」で残りのバトルを行わずにエンドフェイズへ');

  // ---- 13b. バトルで第2ラインが破壊されたら、エンドフェイズのスライドステップで第3ラインを第2ラインへ詰める（手引書・ルール動画）----
  await setup({line:[['HB01-001'],[{k:'HD01-001',turned:true}],['HB01-001']]},{line:[['HD01-001'],['HB01-001'],['HD02-003']]});
  await battle();
  s=await S();
  ok(s.battle===null && !s.players[0].line[1].length && s.players[0].grave.some(c=>c.key==='HD01-001') && s.players[0].line[2].length===1,
    '第1〜第3ラインでバトルし、ダウンしていた自分の第2ラインのホロビトが負けて破壊され、第2ラインが空く');
  await p.click('#btnPhase'); await wait(100);
  s=await S();
  ok(s.phase===3 && s.players[0].line[1].length===1 && s.players[0].line[1][0].key==='HB01-001' && !s.players[0].line[2].length && s.players[0].line[0].length===1,
    'エンドフェイズのスライドステップで、第3ラインのホロビトが空いた第2ラインへ移る');
  ok(s.players[1].line.slice(0,3).every(st=>st.length===1),'相手のラインは空いていないので動かない（詰めるのはプレイヤーごと）');
  ok((await log()).includes('スライドステップ'),'記録にスライドステップが出る');

  // ---- 13c. 画面: バトルのカードを画像で並べる・結果・トリガーチェックの画像・盤面の印（依頼者の指示 2026-10-16）----
  await setup({hand:['PR-013'], ena:['HD01-001','HD01-001'], line:[['HB01-001']]},{line:[['HD02-009']], heart:['HD01-001',{k:'PR-013',turned:true}]});
  await battle0();
  s=await S();
  const head=()=>p.evaluate(()=>[...document.querySelectorAll('#sheet .fxcards .fxcard')].map(e=>({cid:e.dataset.cid||'', cls:e.className, t:e.textContent})));
  let hd=await head();
  ok(hd.length===2 && hd[0].cid===top(s,0,0).uid && hd[1].cid===top(s,1,0).uid && hd[0].t.includes('自分') && hd[0].t.includes('雷獣 レオ') && hd[1].t.includes('相手') && hd[1].t.includes('すやすやジャンボ'),
    'ワザの手番の画面に、バトルしている両者のカードを並べて出す（自分・相手） '+JSON.stringify(hd.map(h=>h.t)));
  ok(await p.evaluate(u=>picHTML(findCard(u).card,'','').includes('images/cards/HB01/HB01-001.webp'),top(s,0,0).uid),'カードの画像は images/cards/<弾>/<番号>.webp を使う（画像がなければ名前とパワーを文字で出す）');
  ok(await p.evaluate(([a,b])=>[a,b].every(u=>{ const e=document.querySelector('.card[data-cid="'+u+'"]'); return e && e.classList.contains('fx-bat') && e.querySelector('.fxtag').textContent==='バトル'; }),[top(s,0,0).uid,top(s,1,0).uid]),
    '盤面でも、バトルしている2枚に太い枠と「バトル」の札を付ける');
  await choose0('パス');
  hd=await head();
  ok(!!(await p.$('#sheet [data-kind="result"]')) && (await p.textContent('#sheet h3')).includes('結果') && (await q()).includes('パワー 自分 4000 対 相手 2000 → 自分の勝ち'),'パワーを比べたら、結果の画面を出す');
  ok(hd.length===2 && hd[0].cls.includes('win') && hd[0].t.includes('勝ち') && hd[0].t.includes('パワー 4000') && hd[1].cls.includes('lose') && hd[1].t.includes('負け'),'結果の画面: 両者のカードを並べ、勝ち・負けとパワーを出す');
  await choose0('続ける');
  hd=await head();
  ok((await p.textContent('#sheet h3')).includes('チェック処理') && hd.length===1 && hd[0].cls.includes('tgt') && hd[0].t.includes('チェック処理') && hd[0].cid===s.players[1].heart[1].uid,
    'ハートが破壊されたら、チェック処理でそのカードの画像を出す');
  ok(await p.evaluate(u=>{ const e=document.querySelector('.card[data-cid="'+u+'"]'); return e && e.classList.contains('fx-tgt') && e.querySelector('.fxtag').textContent==='対象'; },s.players[1].heart[1].uid),
    '盤面でも、破壊されたハートに赤い太い枠と「対象」の札を付ける');
  await choose('使わずに手札に');
  ok(!(await p.$('.card.fx-tgt')) && !(await p.$('.card.fx-bat')),'処理が終わったら、盤面の印は消える');
  // 不戦勝の結果の画面
  await setup({line:[['HB01-001']]},{});
  await battle0();
  hd=await head();
  ok(!!(await p.$('#sheet [data-kind="result"]')) && hd.length===2 && hd[1].t.includes('ホロビトなし') && (await q()).includes('不戦勝'),'不戦勝も結果の画面を出す（相手側は「ホロビトなし」）');
  await settle();
  // 選ぶ候補は太い枠と「選ぶ」の札
  await setup({line:[['HB01-001']]},{line:[['HD01-001'],['HB01-001']], heart:['HD01-001',{k:'HB01-033',turned:true}]});
  await battle(); await choose('トリガーを使う');
  ok(await p.evaluate(()=>{ const e=[...document.querySelectorAll('.card.pickable')]; return e.length===2 && e.every(x=>x.querySelector('.fxtag').textContent==='選ぶ'); }),'選ぶ候補のカードには、太い枠と「選ぶ」の札を付ける');

  // ---- 14. 召喚フェイズ: エナチャージ・新しいライン・番 ----
  await setup({hand:['HD01-001','HB01-001','HD01-010','PR-013'], ena:['HD01-001','HD01-001','HD01-001','HD01-001']},{hand:['HD02-001']},{phase:0});
  const openH=async key=>{ const u=(await S()).players[0].hand.find(c=>c.key===key).uid; await p.evaluate(u=>openCardSheet(u),u); await wait(460); };
  await openH('PR-013');
  ok(await p.evaluate(()=>!document.querySelector('#sheet button[data-mv="ena"]').disabled),'エナチャージ: 自分の召喚フェイズなら、手札からエナへ動かせる');
  await p.click('#sheet button[data-mv="ena"]'); await wait(100);
  s=await S();
  ok(s.players[0].ena.length===5 && s.players[0].ena[4].key==='PR-013' && !s.players[0].ena[4].turned && s.players[0].enaCharged,'エナチャージ: 未使用（縦向き）で置く');
  await openH('HD01-010');
  ok(await p.evaluate(()=>document.querySelector('#sheet button[data-mv="ena"]').disabled && document.getElementById('sheet').textContent.includes('1枚だけ')),'エナチャージは1枚だけ（2枚目は押せない）');
  const lb=await p.evaluate(()=>[...document.querySelectorAll('#sheet button[data-mv="line"]')].map(b=>b.disabled));
  ok(!lb[0] && lb[1] && lb[2] && lb[3] && lb[4],'新しいラインは、空いているラインのうち第1ラインに最も近いライン（第1）だけ');
  await p.click('#sheet button[data-mv="line"][data-idx="0"]'); await wait(460);
  await p.locator('#sheet button',{hasText:'支払って出す'}).click(); await wait(200);
  await openH('HD01-001');
  const lb2=await p.evaluate(()=>[...document.querySelectorAll('#sheet button[data-mv="line"]')].map(b=>b.disabled));
  ok(lb2[0] && !lb2[1] && lb2[2],'1体出したあとは第2ラインに出す（第1はコストが同じなので重ねられない）');
  await p.click('#sheet button[data-close="1"]'); await wait(100);
  // メインステップのあとはエナチャージできない
  await setup({hand:['HD01-001','PR-013'], ena:['HD01-001','HD01-001']},{},{phase:0});
  await openH('HD01-001'); await p.click('#sheet button[data-mv="line"][data-idx="0"]'); await wait(460);
  await p.locator('#sheet button',{hasText:'支払って出す'}).click(); await wait(200);
  await p.evaluate(u=>{ snap(); enaCharge(u,0); },(await S()).players[0].hand.find(c=>c.key==='PR-013').uid);
  ok((await S()).players[0].ena.length===2 && (await log()).includes('メインステップ'),'ホロビトを出したあと（メインステップ）は、エナチャージできない');
  // 自分の番でない（後手の召喚フェイズ）とき、手札のホロビトは出せない
  await setup({hand:['HD01-001'], ena:['HD01-001','HD01-001']},{},{phase:1});
  await p.evaluate(u=>playFromHand(u,0,0),(await S()).players[0].hand[0].uid); await wait(100);
  ok(!(await S()).players[0].line[0].length && (await log()).includes('自分の召喚フェイズ'),'相手の召喚フェイズ中は、自分の手札のホロビトを出せない');
  // バトルフェイズ中も出せない（メニューのラインのボタンが押せない）
  await setup({hand:['HD01-001'], ena:['HD01-001','HD01-001']},{},{phase:3});
  await openH('HD01-001');
  ok(await p.evaluate(()=>[...document.querySelectorAll('#sheet button[data-mv="line"]')].every(b=>b.disabled)),'召喚フェイズ以外では、手札のホロビトのラインのボタンは押せない');

  ok(errs.length===0,'JSエラーなし '+errs.join(' | '));
  await b.close();
}
(async()=>{
  await run('pc',{width:1280,height:1000},false);
  await run('iphone',{width:390,height:844},true);
  await H.finish();
})();
