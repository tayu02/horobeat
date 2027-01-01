// 全カードの効果を、画面の操作だけで1枚ずつ動かして、印字どおりに動くかを確かめる
// （2026-10-09 依頼者の問い「君の方で動かして、効果通りの動きをしてるか確認した？」から）
//
// - 盤面の初期配置だけはスクリプトで並べる（シャッフルに左右されないように）
// - そこから先は、カードをタップ → メニューのボタン → 光ったカードをタップ → 質問のボタン、
//   という利用者と同じ操作だけで進める（内部の関数は呼ばない）
// - 期待値は能力欄の印字から決める。未確定の部分は「聞く／手で処理するよう案内する」ことを期待値にする
const H = require('./harness.cjs');
const { devices, ok } = H;
const wait=ms=>new Promise(r=>setTimeout(r,ms));

(async()=>{
  const b=await H.launch();
  const ctx=await b.newContext({viewport:{width:1280,height:1000}});
  const p=await ctx.newPage(); H.watch(p, 'pc'); const errs=[]; p.on('pageerror',e=>errs.push(String(e)));
  await p.goto(H.URL);

  // ---- 盤面を並べる（ここだけスクリプト）----
  const setup=async(me,opp)=>{
    await p.evaluate(([me,opp])=>{
      let n=0; const mk=(k,o,ex)=>Object.assign({uid:'T'+(n++),owner:o,key:k,up:true,turned:false,note:''},ex||{});
      const P=(spec,o)=>{ const pl={heart:[],waza:[],ena:[],hand:[],grave:[],deck:[],line:[[],[],[],[],[]],decklist:{}};
        for(let i=0;i<10;i++) pl.deck.push(mk(null,o,{up:false}));
        for(const z of ['hand','ena','grave','heart','waza']) (spec[z]||[]).forEach(k=>pl[z].push(typeof k==='string'?mk(k,o):mk(k.k,o,k)));
        // deck は山札の上から順。指定しなければ中身の分からないカード10枚だけ
        (spec.deck||[]).slice().reverse().forEach(k=>pl.deck.unshift(typeof k==='string'?mk(k,o,{up:false}):mk(k.k,o,Object.assign({up:false},k))));
        (spec.line||[]).forEach((st,i)=>st.forEach(k=>pl.line[i].push(typeof k==='string'?mk(k,o):mk(k.k,o,k))));
        return pl; };
      state={round:1,phase:0,first:0,fxAuto:true,players:[P(me,0),P(opp,1)]};
      undoStack=[]; picking=null; fxAsk=null; fxClear(); closeSheet(); render();
    },[me||{},opp||{}]);
  };
  // ---- 読むだけ ----
  const S=()=>p.evaluate(()=>state);
  const top=async(pi,li)=>{ const st=(await S()).players[pi].line[li]; return st[st.length-1].uid; };
  const inZone=async(pi,zone,key)=>(await S()).players[pi][zone].find(c=>c.key===key).uid;
  const log=()=>p.evaluate(()=>fxLines.join(' / '));
  const q=()=>p.evaluate(()=>document.querySelector('#sheet .fxq')?.textContent||'');
  const sheet=()=>p.evaluate(()=>document.getElementById('sheet').textContent);
  const picks=()=>p.evaluate(()=>[...document.querySelectorAll('.card.pickable')].map(e=>e.dataset.cid));
  // 盤面の印。表示されている（on / q / wz）ものだけ
  const badges=(pi,li)=>p.evaluate(([pi,li])=>[...document.querySelectorAll('#side-'+pi+' .lineslot[data-idx="'+li+'"] .fxb span')]
    .filter(s=>getComputedStyle(s).display!=='none').map(s=>s.textContent).join(','),[pi,li]);
  const hand=async pi=>(await S()).players[pi].hand.length;
  // ---- 画面の操作だけ ----
  const tap=async uid=>{ const el=p.locator(`.card[data-cid="${uid}"]`); await el.scrollIntoViewIfNeeded(); await el.click(); await wait(460); };
  const click=async sel=>{ await wait(460); await p.click('#sheet '+sel); await wait(120); };
  const fxbtn=async text=>{ await wait(460); await p.locator('#sheet button.fxbtn',{hasText:text}).first().click(); await wait(120); };
  const ans=async i=>click(`button[data-fxa="${i}"]`);
  const close=async()=>{ if(await p.isVisible('#sheet button[data-close="1"]')) await click('button[data-close="1"]'); };
  // 手札のホロビトをラインに出すにはエナでコストを払う（足りなければ出せない）。効果を見る試験なので、
  // 手札のカードはいったん墓地に置き、墓地→ラインで動かす（支払いを聞かない。支払いは cost.test.cjs）
  const moveTo=async(uid,zone,idx)=>{
    if(zone==='line') await p.evaluate(u=>{ for(const P of state.players){ const i=P.hand.findIndex(c=>c.uid===u); if(i>=0){ P.grave.push(P.hand.splice(i,1)[0]); render(); } } },uid);
    await tap(uid); await click(`button[data-mv="${zone}"]`+(idx!==undefined?`[data-idx="${idx}"]`:'')); await wait(120); };
  const useWaza=async(wuid,huid)=>{ await tap(wuid); await click('button[data-wzuse]'); await wait(150); await tap(huid); };
  const R=c=>'HD01-001';  // 赤のホロビト（レオまる）
  const shots=[];
  const shot=async name=>{ const f=H.out('play-'+name+'.png'); await p.screenshot({path:f}); shots.push(f); };

  // ===== 常時の効果（盤面の印）=====
  // HB01-033 自分の赤のホロビトが4体以上ラインに出ているなら +5000
  await setup({line:[['HB01-033'],['HB01-001'],['HD01-001'],['HD01-003']]});
  let bd=await badges(0,0);
  ok(bd.includes('+5000') && bd.includes('ダブルダメージ'),'HB01-033: 赤4体 → +5000 とダブルダメージ（'+bd+'）');
  await setup({line:[['HB01-033'],['HB01-001'],['HD01-001'],['HD02-001']]});
  bd=await badges(0,0);
  ok(!bd.includes('+5000') && bd.includes('ダブルダメージ'),'HB01-033: 赤3体＋緑1体 → +5000 は付かない（'+bd+'）');

  // HB01-049 第1〜2ラインのホロビトの下のカードの合計が3枚以上なら +3000・ダブルダメージを得る
  await setup({line:[['HD01-001','HD01-001','HD01-001'],['HD01-001','HD01-001'],['HB01-049']]});
  bd=await badges(0,2);
  ok(bd.includes('+3000') && bd.includes('ダブルダメージ'),'HB01-049: 下のカードの合計 2+1=3 → +3000 とダブルダメージ（'+bd+'）');
  await setup({line:[['HD01-001','HD01-001'],['HD01-001'],['HB01-049']]});
  bd=await badges(0,2);
  ok(!bd.includes('+3000'),'HB01-049: 合計1 → 付かない（'+bd+'）');

  // HD02-017 このホロビトの下にカードが2枚以上あるなら +3000
  await setup({line:[['HD02-001','HD02-001','HD02-017']]});
  bd=await badges(0,0);
  ok(bd.includes('+3000') && bd.includes('ダブルダメージ'),'HD02-017: 下に2枚 → +3000（'+bd+'）');
  await setup({line:[['HD02-001','HD02-017']]});
  bd=await badges(0,0);
  ok(!bd.includes('+3000'),'HD02-017: 下に1枚 → 付かない（'+bd+'）');

  // HD01-005 第2〜5ラインにいるなら +2500
  await setup({line:[[],['HD01-005']]});
  ok((await badges(0,1)).includes('+2500'),'HD01-005: 第2ライン → +2500');
  await setup({line:[['HD01-005']]});
  ok(!(await badges(0,0)).includes('+2500'),'HD01-005: 第1ライン → 付かない');

  // HD01-015 自分のホロビトが4体以上（色を問わない）なら +4000
  await setup({line:[['HD01-015'],['HD02-001'],['HD02-002'],['HB01-001']]});
  ok((await badges(0,0)).includes('+4000'),'HD01-015: 色の違う4体 → +4000');
  await setup({line:[['HD01-015'],['HD02-001'],['HB01-001']]});
  ok(!(await badges(0,0)).includes('+4000'),'HD01-015: 3体 → 付かない');

  // HD01-011 エナ詠み③（赤3枚以上）・ダウンしていないなら +3000
  await setup({line:[['HD01-011']], ena:[R(),R(),R()]});
  ok((await badges(0,0)).includes('+3000'),'HD01-011: 赤のエナ3枚・縦向き → +3000');
  await setup({line:[[{k:'HD01-011',turned:true}]], ena:[R(),R(),R()]});
  ok(!(await badges(0,0)).includes('+3000'),'HD01-011: ダウンしている → 付かない');
  await setup({line:[['HD01-011']], ena:[R(),R(),'HD02-001']});
  ok(!(await badges(0,0)).includes('+3000'),'HD01-011: 赤のエナ2枚 → 付かない');

  // HB01-005 エナ詠み③（赤3枚以上）→ パワーを+2000
  await setup({line:[['HB01-005']], ena:[R(),R(),R()]});
  ok((await badges(0,0)).includes('+2000'),'HB01-005: 赤のエナ3枚 → +2000');
  await setup({line:[['HB01-005']], ena:[R(),R()]});
  ok(!(await badges(0,0)).includes('+2000'),'HB01-005: 赤のエナ2枚 → 付かない');

  // HB01-015 エナ詠み③（赤3枚以上）・ダウンしていないなら +3000
  await setup({line:[['HB01-015']], ena:[R(),R(),R()]});
  ok((await badges(0,0)).includes('+3000'),'HB01-015: 赤のエナ3枚・縦向き → +3000');
  await setup({line:[[{k:'HB01-015',turned:true}]], ena:[R(),R(),R()]});
  ok(!(await badges(0,0)).includes('+3000'),'HB01-015: ダウンしている → 付かない');

  // HB01-012 第2〜5ラインにいるなら +2000
  await setup({line:[[],['HB01-012']]});
  ok((await badges(0,1)).includes('+2000'),'HB01-012: 第2ライン → +2000');
  await setup({line:[['HB01-012']]});
  ok(!(await badges(0,0)).includes('+2000'),'HB01-012: 第1ライン → 付かない');

  // HB01-013 ダウンしていないなら +2000
  await setup({line:[['HB01-013']]});
  ok((await badges(0,0)).includes('+2000'),'HB01-013: 縦向き → +2000');
  await setup({line:[[{k:'HB01-013',turned:true}]]});
  ok(!(await badges(0,0)).includes('+2000'),'HB01-013: ダウンしている → 付かない');

  // HB01-011 このホロビトには、オーバービートできない（重ねられないことは cost.test.cjs で確かめる）
  await setup({line:[['HB01-011']]});
  ok((await badges(0,0)).includes('オーバービートされない'),'HB01-011: 「オーバービートされない」の印');

  // ラインに出ているなら、コストは1大きくなる（3枚）
  for(const k of ['HB01-034','HD02-001','HD02-014']){
    await setup({line:[[k]]});
    ok((await badges(0,0)).includes('コスト+1'),k+': ラインに出ている → コスト+1');
  }
  // HB01-023 破壊されない／ダウンしていないなら +3000 とダブルダメージ
  await setup({line:[['HB01-023']]});
  bd=await badges(0,0);
  ok(bd.includes('破壊されない') && bd.includes('+3000') && bd.includes('ダブルダメージ'),'HB01-023: 縦向き → 破壊されない・+3000・ダブルダメージ（'+bd+'）');
  await setup({line:[[{k:'HB01-023',turned:true}]]});
  bd=await badges(0,0);
  ok(bd.includes('破壊されない') && !bd.includes('+3000') && !bd.includes('ダブルダメージ'),'HB01-023: ダウンしている → 破壊されないだけ（'+bd+'）');

  // HB01-032 第2〜5ラインにいるならダブルダメージを得る
  await setup({line:[[],['HB01-032']]});
  ok((await badges(0,1)).includes('ダブルダメージ'),'HB01-032: 第2ライン → ダブルダメージの印');
  await setup({line:[['HB01-032']]});
  ok(!(await badges(0,0)).includes('ダブルダメージ'),'HB01-032: 第1ライン → 付かない');

  // HB01-047 エナ詠み③（緑3枚以上）。HD02-011 と同じ文面・同じコスト・同じパワーで、番号とフレーバーが違う
  await setup({hand:['HB01-047','HB01-061'], ena:['HD02-001','HD02-001','HD02-001']});
  await moveTo(await inZone(0,'hand','HB01-047'),'line',0);
  await tap((await picks())[0]);
  let s=await S();
  ok(s.players[0].deck.length===9 && s.players[0].hand.some(c=>c.key==='HB01-061'),'HB01-047: 緑のエナ3枚・コスト10を見せる → 1枚引く（見せたカードは手札に残る）');
  await setup({hand:['HB01-047','HB01-061'], ena:['HD02-001','HD02-001']});
  await moveTo(await inZone(0,'hand','HB01-047'),'line',0);
  ok((await S()).players[0].deck.length===10 && (await picks()).length===0,'HB01-047: 緑のエナ2枚 → エナ詠みを満たさず何もしない');

  // HB01-046 このホロビトにブーストを使っているなら、パワーは+2000される（印。使っていなければ付かない）
  await setup({line:[['HB01-046']]});
  ok(!(await badges(0,0)).includes('+2000'),'HB01-046: ブーストを使っていなければ +2000 の印は出ない');
  await tap(await top(0,0));
  ok((await sheet()).includes('+2000') && (await sheet()).includes('条件を満たしていない'),'HB01-046: メニューで「条件を満たしていない」と +2000 を示す');
  await close();

  // HB01-041 エナ詠み③（緑3枚以上）→ パワーを+3000
  await setup({line:[['HB01-041']], ena:['HD02-001','HD02-001','HD02-001']});
  ok((await badges(0,0)).includes('+3000'),'HB01-041: 緑のエナ3枚 → +3000');
  await setup({line:[['HB01-041']], ena:['HD02-001','HD02-001']});
  ok(!(await badges(0,0)).includes('+3000'),'HB01-041: 緑のエナ2枚 → 付かない');

  // HB01-071 自分のエナゾーンにカードが8枚以上あるなら +4000（色は問わない）
  await setup({line:[['HB01-071']], ena:Array(8).fill('HD01-001')});
  ok((await badges(0,0)).includes('+4000'),'HB01-071: エナ8枚（赤ばかり）→ +4000（色は問わない）');
  await setup({line:[['HB01-071']], ena:Array(7).fill('HD02-001')});
  ok(!(await badges(0,0)).includes('+4000'),'HB01-071: エナ7枚 → 付かない');

  // HB01-067 このホロビトがワザを使っているなら +3000（使っていなければ付かない）
  await setup({line:[['HB01-067']]});
  ok(!(await badges(0,0)).includes('+3000'),'HB01-067: ワザを使っていなければ +3000 の印は出ない');
  await tap(await top(0,0));
  ok((await sheet()).includes('+3000') && (await sheet()).includes('条件を満たしていない'),'HB01-067: メニューで「条件を満たしていない」と +3000 を示す');
  await close();

  // HB01-055 ラインに出ているなら、コストは1小さくなる
  await setup({line:[['HB01-055']]});
  ok((await badges(0,0)).includes('コスト-1'),'HB01-055: ラインに出ている → コスト-1 の印');
  // HB01-057 ラインに出ているなら、コストは1大きくなる（HB01-055 と逆）
  await setup({line:[['HB01-057']]});
  ok((await badges(0,0)).includes('コスト+1'),'HB01-057: ラインに出ている → コスト+1 の印');

  // HB01-056 このホロビトはワザを使えない（印。バトルの試験は下）
  await setup({line:[['HB01-056']]});
  ok((await badges(0,0)).includes('ワザを使えない'),'HB01-056: 「ワザを使えない」の印');

  // HB01-059 自分の第1〜2ラインにいるホロビトの下にあるカードの合計が5枚以上なら +5000
  await setup({line:[['HD02-001','HD02-003','HD02-003','HB01-059'],['HD02-001','HD02-003','HD02-003']]});
  ok((await badges(0,0)).includes('+5000'),'HB01-059: 下の合計 3＋2 ＝ 5枚 → +5000');
  await setup({line:[['HD02-001','HD02-003','HB01-059'],['HD02-001','HD02-003']]});
  ok(!(await badges(0,0)).includes('+5000'),'HB01-059: 下の合計 2＋1 ＝ 3枚 → 付かない');

  // HB01-048 バトル中、ワザやブーストでパワーが上がらない（印。計算は下のバトルの試験）
  await setup({line:[['HB01-048']]});
  ok((await badges(0,0)).includes('ワザ・ブーストで上がらない'),'HB01-048: 「ワザ・ブーストで上がらない」の印');

  // HB01-021 隣のラインにパワー4000以上がいないと出せない（印。出せるかは cost.test.cjs）
  await setup({line:[['HB01-021']]});
  ok((await badges(0,0)).includes('隣に 4000 以上が必要'),'HB01-021: 「隣に 4000 以上が必要」の印');
  // HB01-022 手札から出すならオーバービートでは出せない（印）
  await setup({line:[['HB01-022']]});
  ok((await badges(0,0)).includes('手札からはオーバービート不可'),'HB01-022: 「手札からはオーバービート不可」の印');
  // HB01-030 このホロビトには、オーバービートできない（印）
  await setup({line:[['HB01-030']]});
  ok((await badges(0,0)).includes('オーバービートされない'),'HB01-030: 「オーバービートされない」の印');

  // HB01-054 / HB01-066 2バリア（1バリアだけだったところに2が出た）
  for(const k of ['HB01-054','HB01-066']){
    await setup({line:[[k]]});
    ok((await badges(0,0)).includes('2バリア'),k+': 「2バリア」の印');
  }

  // キーワード・破壊されない（印だけ）
  for(const [k,t] of [['HB01-039','1バリア'],['HB01-064','ダブルダメージ'],['HB01-073','ダブルダメージ'],['HB01-050','ダブルダメージ'],['HB01-051','ダブルダメージ'],['HD02-002','1バリア'],['HD02-005','1バリア'],['HD02-010','1バリア'],['HD02-006','ダブルダメージ'],['HD01-016','ダブルダメージ'],['HD01-017','破壊されない'],['HD01-007','破壊されない'],['HB01-016','ダブルダメージ'],['HB01-018','ダブルダメージ'],['HB01-027','ダブルダメージ'],['HB01-025','ダブルダメージ']]){
    await setup({line:[[k]]});
    ok((await badges(0,0)).includes(t),k+': 「'+t+'」の印');
  }
  // ブースト（2026-10-15〜 バトル中に使ったものをシミュレーターが記録する）: 使っていなければ条件を満たさない
  for(const [k,n] of [['HD02-012','+2000'],['HD01-012','+3000']]){
    await setup({line:[[k]]});
    ok(!(await badges(0,0)).includes(n),k+': ブーストを使っていなければ '+n+' の印は出ない');
    await tap(await top(0,0));
    const sh=await sheet();
    ok(sh.includes(n) && sh.includes('条件を満たしていない'),k+': メニューで「条件を満たしていない」と '+n+' を示す');
    await close();
  }

  // ===== 出たとき（手札からラインへ動かす）=====
  // HD01-001 出たとき、カードを1枚引く
  await setup({hand:['HD01-001']});
  await moveTo(await inZone(0,'hand','HD01-001'),'line',0);
  s=await S();
  ok(s.players[0].line[0].length===1 && s.players[0].hand.length===1 && s.players[0].deck.length===9,'HD01-001: ラインに出す → 1枚引く');
  // HB01-002 出たとき、カードを1枚引く
  await setup({hand:['HB01-002']});
  await moveTo(await inZone(0,'hand','HB01-002'),'line',0);
  ok((await S()).players[0].deck.length===9,'HB01-002: ラインに出す → 1枚引く');
  // HB01-058 出たとき、相手のホロビトを1体選び、このホロビトの正面のホロビトと入れ替えてもよい
  await setup({hand:['HB01-058']},{line:[['HD01-001'],['HD02-003']]});
  await moveTo(await inZone(0,'hand','HB01-058'),'line',0);
  await tap(await top(1,1));      // 相手の第2ラインを選ぶ
  await ans(0);                   // 入れ替える
  s=await S();
  ok(s.players[1].line[0][0].key==='HD02-003' && s.players[1].line[1][0].key==='HD01-001','HB01-058: 選んだ相手のホロビトが、正面のホロビトと入れ替わる');
  // 正面にホロビトがいないなら入れ替えられない（印字の注記）
  await setup({hand:['HB01-058']},{line:[[],['HD02-003']]});
  await moveTo(await inZone(0,'hand','HB01-058'),'line',0);
  await tap(await top(1,1));
  ok((await log()).includes('正面にホロビトがいないので'),'HB01-058: 正面にホロビトがいなければ入れ替えない（印字の注記）');
  // 重なっているカードも、順番・状態を変えずに一緒に動く（公式サイトのよくある質問 2026-12-01）
  await setup({hand:['HB01-058']},{line:[['HB01-001',{k:'HD01-001',turned:true}],['HD02-003']]});
  await moveTo(await inZone(0,'hand','HB01-058'),'line',0);
  await tap(await top(1,1));
  await ans(0);
  s=await S();
  ok(s.players[1].line[0].length===1 && s.players[1].line[0][0].key==='HD02-003' &&
     s.players[1].line[1].map(c=>c.key).join()==='HB01-001,HD01-001' && s.players[1].line[1][1].turned && !(await p.isVisible('#sheet button[data-fxa]')),
     'HB01-058: 正面のホロビトに重なっているカードも、順番・ダウンの状態を変えずに一緒に入れ替わる（聞かない。公式サイトのよくある質問）');

  // HB01-037 出たとき、山札の一番上を見る。そのカードを山札の一番下に置いてもよい
  await setup({hand:['HB01-037']});
  let topUid=(await S()).players[0].deck[0].uid;
  await moveTo(await inZone(0,'hand','HB01-037'),'line',0);
  await close();   // 見たカードの画面を閉じる
  await ans(0);
  s=await S();
  ok(s.players[0].deck[s.players[0].deck.length-1].uid===topUid && s.players[0].deck.length===10,'HB01-037: 見たカードを山札の一番下に置く（枚数は変わらない）');
  await setup({hand:['HB01-037']});
  topUid=(await S()).players[0].deck[0].uid;
  await moveTo(await inZone(0,'hand','HB01-037'),'line',0);
  await close();
  await ans(1);
  ok((await S()).players[0].deck[0].uid===topUid,'HB01-037: 置かなければ一番上のまま');
  // 見たカードは質問の上に画像で出す。カードのメニュー（移動・効果のボタン）は開かない（依頼者の確認 2026-12-17）
  await setup({hand:['HB01-037'], deck:['HD01-001']});
  await moveTo(await inZone(0,'hand','HB01-037'),'line',0);
  let sh37=await sheet();
  ok(sh37.includes('見たカード') && sh37.includes('レオまる') && sh37.includes('一番下に置きますか') && !sh37.includes('移動先') && !sh37.includes('の効果を処理する'),'HB01-037: 見たカード（レオまる）を質問の上に出し、カードのメニューは開かない');
  await ans(1);

  // HB01-045 出たとき、自分のホロビトを1体選ぶ。手札からコスト5以下のホロビトを1体選び、その一番下に置いてもよい
  await setup({hand:['HB01-045','HD02-003'], line:[[],['HD01-001']]});
  await moveTo(await inZone(0,'hand','HB01-045'),'line',0);
  await tap(await top(0,1));                       // 自分のホロビト（第2ラインのレオまる）を選ぶ
  await tap(await inZone(0,'hand','HD02-003'));    // 手札のつくものジャンボ（コスト2）を選ぶ
  await ans(0);
  s=await S();
  ok(s.players[0].line[1].length===2 && s.players[0].line[1][0].key==='HD02-003','HB01-045: 選んだホロビトの束の一番下に置く');
  ok(s.players[0].deck.length===9,'HB01-045: そうしたので1枚引く');

  // HB01-026 出たとき、自分のエナを1枚選び、墓地に置く
  await setup({hand:['HB01-026'], ena:['HD01-001','HD01-001']});
  await moveTo(await inZone(0,'hand','HB01-026'),'line',0);
  let pk=await picks();
  ok(pk.length===2,'HB01-026: 出たとき、自分のエナを選ばせる（2枚）');
  await tap(pk[0]);
  s=await S();
  ok(s.players[0].ena.length===1 && s.players[0].grave.some(c=>c.key==='HD01-001'),'HB01-026: 選んだエナが墓地へ');

  // HB01-024 出たとき、自分のホロビトを1体選び、それと位置を入れ替えてもよい
  await setup({hand:['HB01-024'], line:[[],['HD01-001']]});
  await moveTo(await inZone(0,'hand','HB01-024'),'line',0);
  pk=await picks();
  ok(pk.length===2,'HB01-024: 出たとき、自分のホロビトを選ばせる（自分自身も候補）');
  await tap(await top(0,1));   // 第2ラインのレオまるを選ぶ
  s=await S();
  ok(s.players[0].line[0][0].key==='HD01-001' && s.players[0].line[1][0].key==='HB01-024','HB01-024: 選んだホロビトと場所が入れ替わる（下にカードがなければ聞かない）');
  // 下にカードがあっても聞かず、重なっているカードごと動かす（公式サイトのよくある質問 2026-12-01）
  await setup({hand:['HB01-024'], line:[[],['HB01-001',{k:'HD01-001',turned:true}]]});
  await moveTo(await inZone(0,'hand','HB01-024'),'line',0);
  await tap(await top(0,1));
  s=await S();
  ok(s.players[0].line[0].map(c=>c.key).join()==='HB01-001,HD01-001' && s.players[0].line[0][1].turned && s.players[0].line[1].length===1 && s.players[0].line[1][0].key==='HB01-024',
     'HB01-024: 選んだホロビトに重なっているカードも、順番・ダウンの状態を変えずに一緒に動く（公式サイトのよくある質問）');

  // HB01-030 出たとき、手札からコスト2以下の赤のホロビトを1体、ラインに出してもよい（コストは支払わない）
  await setup({hand:['HB01-030','HD01-001','HD01-012']});
  await moveTo(await inZone(0,'hand','HB01-030'),'line',0);
  pk=await picks();
  ok(pk.length===1,'HB01-030: 候補は手札のコスト2以下の赤のホロビトだけ（レオまるのみ。鼠合 キュウジロウはコスト5）');
  await tap(pk[0]);
  s=await S();
  ok(s.players[0].line[1].length===1 && s.players[0].line[1][0].key==='HD01-001' && !s.players[0].ena.length,'HB01-030: 第2ラインに出て、エナは払わない');

  // HD01-010 出たとき、下にカードがないなら1枚引く
  await setup({hand:['HD01-010']});
  await moveTo(await inZone(0,'hand','HD01-010'),'line',0);
  ok((await S()).players[0].deck.length===9,'HD01-010: 空のラインに出す → 1枚引く');
  await setup({hand:['HD01-010'], line:[['HD01-001']]});
  await moveTo(await inZone(0,'hand','HD01-010'),'line',0);
  ok((await S()).players[0].deck.length===10,'HD01-010: 束の上に出す → 引かない');
  // HD01-006 出たとき、自分のホロビトを1体選び、回復する（回復＝ダウンしているカードを縦向きに。手引書）
  await setup({hand:['HD01-006'], line:[[],[{k:'HD01-001',turned:true}]]});
  await moveTo(await inZone(0,'hand','HD01-006'),'line',0);
  pk=await picks(); s=await S();
  ok(pk.length===2 && pk.includes(s.players[0].line[1][0].uid),'HD01-006: 自分のラインのホロビトが光る（出た七尾自身も含む）');
  await tap(s.players[0].line[1][0].uid);
  ok(!(await S()).players[0].line[1][0].turned,'HD01-006: 選んだダウンしているホロビトが縦向きになる（回復）');
  // HB02-004 お憑かれ三つ目社員: このホロビトが回復したとき、カードを1枚引く。（ダウンしていなくても発動する）
  await setup({hand:['HD01-006'], line:[[],[{k:'HB02-004',turned:true}]]});
  await moveTo(await inZone(0,'hand','HD01-006'),'line',0);
  s=await S(); await tap(s.players[0].line[1][0].uid);
  s=await S();
  ok(!s.players[0].line[1][0].turned && s.players[0].hand.length===1 && s.players[0].deck.length===9,'HB02-004: 効果で回復したとき → カードを1枚引く');
  await setup({hand:['HD01-006'], line:[[],['HB02-004']]});
  await moveTo(await inZone(0,'hand','HD01-006'),'line',0);
  s=await S(); await tap(s.players[0].line[1][0].uid);
  ok((await hand(0))===1 && (await log()).includes('総合ルール 9.1.3'),'HB02-004: ダウンしていなくても、回復したら引く（注記・総合ルール 9.1.3）');
  await setup({line:[[{k:'HB02-004',turned:true}]]});
  await tap(await top(0,0)); await click('button[data-tg]'); await wait(300);
  s=await S();
  ok(!s.players[0].line[0][0].turned && s.players[0].hand.length===1,'HB02-004: 盤面のカードを手で縦にした（回復した）ときも引く');
  await setup({hand:['HB01-007'], line:[[{k:'HB02-004',turned:true}]]});
  await moveTo(await inZone(0,'hand','HB01-007'),'line',0);
  s=await S();
  ok(s.players[0].line[0].length===2 && !s.players[0].line[0][0].turned && s.players[0].hand.length===0,'HB02-004: オーバービートでダウン状態が解除されても、回復したときの効果は発動しない（依頼者の判断。rules_guess.md A-29）');
  await setup({hand:['HD01-006'], line:[[],[{k:'HB02-004',turned:true}]]}, {line:[['HB02-004']]});
  await moveTo(await inZone(0,'hand','HD01-006'),'line',0);
  s=await S(); await tap(s.players[0].line[1][0].uid);
  ok((await hand(1))===0,'HB02-004: 相手のホロビトが回復しても、相手の効果は発動しない（回復したのは自分の HB02-004）');

  // HB02-026 狸合 ポン左衛門: エナ詠み⑤（赤）・自分のホロビトが回復したとき、手札からそのホロビトよりコストが1〜2大きいコミューンのホロビトを
  // 1体選び、そのホロビトにオーバービートさせてもよい（効果なのでコストは支払わない。総合ルール 6.2.5.5.2.2）
  const PON=(ena)=>setup({hand:['HD01-006','HB01-007','HB01-008','HB01-009','PR-007','HB01-003'], line:[[],[{k:'HB01-001',turned:true}],['HB02-026']], ena:ena});
  await PON([R(),R(),R(),R(),R()]);
  await moveTo(await inZone(0,'hand','HD01-006'),'line',0);
  s=await S(); await tap(s.players[0].line[1][0].uid);
  pk=await picks(); s=await S();
  const huid=k=>s.players[0].hand.find(c=>c.key===k).uid;
  ok(pk.length===2 && pk.includes(huid('HB01-007')) && pk.includes(huid('HB01-008')),'HB02-026: 回復した雷獣 レオ（コスト2）より1〜2大きいコミューンのホロビト（コスト3・4）だけが光る（ナガレモノ・ファミリー・コスト2は光らない）');
  ok(await p.evaluate(()=>{ const m=document.getElementById('pickmsg').textContent; return m.includes('コスト3〜4') && m.includes('コストは支払わない') && document.getElementById('pickCancel').textContent==='選ばない'; }),'HB02-026: 案内に、選べるコストの範囲と「コストは支払わない」が出て、「選ばない」も押せる');
  await tap(huid('HB01-008'));
  s=await S();
  ok(s.players[0].line[1].length===2 && s.players[0].line[1][1].key==='HB01-008' && s.players[0].line[1][0].key==='HB01-001' && s.players[0].ena.every(c=>!c.turned),
     'HB02-026: 選んだホロビトが、回復したホロビトの上にオーバービートで出る（エナは支払わない）');
  await PON([R(),R(),R(),R(),R()]);
  await moveTo(await inZone(0,'hand','HD01-006'),'line',0);
  s=await S(); await tap(s.players[0].line[1][0].uid);
  await p.click('#pickCancel'); await wait(150);
  s=await S();
  ok(s.players[0].line[1].length===1 && s.players[0].hand.length===5,'HB02-026: 選ばなければオーバービートしない（「てもよい」）');
  await PON([R(),R(),R(),R()]);
  await moveTo(await inZone(0,'hand','HD01-006'),'line',0);
  s=await S(); await tap(s.players[0].line[1][0].uid);
  s=await S();
  ok((await picks()).length===0 && s.players[0].line[1].length===1,'HB02-026: 赤のエナが4枚ならエナ詠み⑤を満たさず、発動しない');
  let lg;
  // HD02-011 エナ詠み③（緑）・出たとき、手札からコスト7以上のホロビトを1体見せてもよい。そうしたなら1枚引く
  await setup({hand:['HD02-011','HB01-065','HD02-001'], ena:['HD02-001','HD02-001','HD02-001']});
  await moveTo(await inZone(0,'hand','HD02-011'),'line',0);
  pk=await picks(); s=await S();
  ok(pk.length===1 && pk[0]===s.players[0].hand.find(c=>c.key==='HB01-065').uid,'HD02-011: 見せる候補はコスト7以上のホロビト（コスト9の HB01-065）だけ');
  await tap(pk[0]);
  s=await S();
  ok(s.players[0].hand.length===3 && s.players[0].hand.some(c=>c.key==='HB01-065'),'HD02-011: 見せると1枚引く。見せたカードは手札に残る');
  await setup({hand:['HD02-011','HB01-065'], ena:['HD02-001','HD02-001','HD02-001']});
  await moveTo(await inZone(0,'hand','HD02-011'),'line',0);
  await p.click('#pickCancel'); await wait(150);
  ok((await S()).players[0].deck.length===10 && (await log()).includes('見せなかった'),'HD02-011: 見せなければ引かない');
  await setup({hand:['HD02-011','HB01-065'], ena:['HD02-001','HD02-001']});
  await moveTo(await inZone(0,'hand','HD02-011'),'line',0);
  ok((await S()).players[0].deck.length===10 && (await picks()).length===0,'HD02-011: 緑のエナ2枚 → エナ詠みを満たさず何もしない');

  // ===== オーバービートされるとき・ダウンしたとき =====
  // HD02-009 オーバービートされるとき、ダウンしているなら1枚引く（そのあとダウンは解除される）
  await setup({hand:['HB01-001'], line:[[{k:'HD02-009',turned:true}]]});
  s=await S();
  await moveTo(await inZone(0,'hand','HB01-001'),'line',0);
  s=await S();
  ok(s.players[0].deck.length===9 && !s.players[0].line[0][0].turned,'HD02-009: ダウン中に重ねられる → 1枚引き、そのあとダウンが解除される');
  await setup({hand:['HB01-001'], line:[['HD02-009']]});
  await moveTo(await inZone(0,'hand','HB01-001'),'line',0);
  ok((await S()).players[0].deck.length===10,'HD02-009: ダウンしていなければ引かない');
  // HD02-016 ダウンしたとき、カードを2枚引く
  await setup({line:[['HD02-016']]});
  await tap(await top(0,0)); await click('button[data-tg]'); await wait(150);
  s=await S();
  ok(s.players[0].line[0][0].turned && s.players[0].hand.length===2,'HD02-016: 横向き（ダウン）にする → 2枚引く');

  // ===== バトルの出来事（メニューのボタンで知らせる）=====
  // HB01-065 バトルに勝ったとき、パワーが正面の2倍以上なら、正面のホロビトを破壊する
  await setup({line:[['HB01-065']]},{line:[['HD01-001']]});
  await tap(await top(0,0)); await fxbtn('バトルに勝ったとき');
  ok((await q()).includes('2倍以上'),'HB01-065: パワーの比は計算せず聞く');
  await ans(0);
  s=await S();
  ok(s.players[1].line[0].length===0 && s.players[1].grave.some(c=>c.key==='HD01-001') && (await log()).includes('相手の第1ライン'),'HB01-065: 正面（相手の同じ番号のライン）が破壊され相手の墓地へ');
  // DR の絵柄（注記が「負けたとき」）も同じ処理（2026-12-18 依頼者の判断。rules_guess.md A-28）
  await setup({line:[['HB01-065']]},{line:[['HD01-001']]});
  await p.evaluate(()=>{ state.players[0].line[0][0].art=1; render(); });
  await tap(await top(0,0)); await fxbtn('バトルに勝ったとき'); await ans(0);
  ok((await S()).players[1].line[0].length===0,'HB01-065: DR の絵柄でも、同じく正面のホロビトを破壊する');
  await setup({line:[[],['HB01-065']]},{line:[['HD01-001']]});
  await tap(await top(0,1)); await fxbtn('バトルに勝ったとき'); await ans(0);
  ok((await S()).players[1].line[0].length===1,'HB01-065: 第2ラインにいて、相手の第2ラインが空なら何もしない（第1ラインは正面ではない）');
  await setup({line:[['HB01-065']]},{line:[['HD01-001']]});
  await tap(await top(0,0)); await fxbtn('バトルに勝ったとき'); await ans(1);
  ok((await S()).players[1].line[0].length===1,'HB01-065: 2倍以上でないと答える → 破壊しない');
  // 正面が「このホロビトは破壊されない」を持つとき
  await setup({line:[['HB01-065']]},{line:[['HD01-017']]});
  await tap(await top(0,0)); await fxbtn('バトルに勝ったとき'); await ans(0);
  s=await S();
  ok(s.players[1].line[0].length===1 && s.players[1].grave.length===0,'HB01-065 → HD01-017: 「このホロビトは破壊されない」を持つ正面は破壊しない');
  ok((await log()).includes('破壊されない'),'HB01-065 → HD01-017: 破壊しない理由が記録に出る');
  await setup({line:[['HB01-065']]},{line:[['HD01-007']]});
  await tap(await top(0,0)); await fxbtn('バトルに勝ったとき'); await ans(0);
  ok((await S()).players[1].line[0].length===1,'HB01-065 → HD01-007: 破壊されない');

  // HB01-063 エナ詠み③（緑）・バトルに勝ったとき、第1〜2ラインにいるなら、相手は手札を1枚選んで捨てる
  await setup({line:[['HB01-063']], ena:['HD02-001','HD02-001','HD02-001']},{hand:['HD02-003','HD01-001']});
  ok((await badges(0,0)).includes('エナ詠み'),'HB01-063: 緑のエナ3枚 → エナ詠みの印');
  await tap(await top(0,0)); await fxbtn('バトルに勝ったとき');
  pk=await picks(); s=await S();
  ok(pk.length===2 && s.players[1].hand.every(c=>pk.includes(c.uid)),'HB01-063: 相手の手札が光る（選ぶのは相手）');
  // 依頼者の指示 2026-12-17: どちらのプレイヤーのどのカードの効果で、どちらが何をするのかを出す。強制なので「やめる」は出さない
  let pw=await p.evaluate(()=>({who:document.getElementById('pickwho').textContent, on:document.getElementById('pickwho').className, msg:document.getElementById('pickmsg').textContent, cancel:getComputedStyle(document.getElementById('pickCancel')).display}));
  ok(pw.on==='on' && pw.who.includes('自分の効果') && pw.who.includes('不死火') && pw.who.includes('自分 第1ライン') && pw.who.includes('選ぶのは相手'),'HB01-063: 選ぶ案内の上に「自分の効果」・カード名・場所・「選ぶのは相手」を出す '+JSON.stringify(pw));
  ok(pw.msg.includes('相手の手札から') && pw.msg.includes('必ず捨てる') && pw.cancel==='none','HB01-063: 相手が必ず捨てるので「やめる」を出さない '+JSON.stringify(pw));
  await tap(pk[0]);
  s=await S();
  ok(s.players[1].grave.some(c=>c.uid===pk[0]) && s.players[1].hand.length===1 && (await log()).includes('捨てた（墓地へ）') && !(await p.evaluate(()=>document.getElementById('sheetwrap').classList.contains('on'))),
     'HB01-063: 選んだカードは聞かずに墓地へ置く（捨てる＝墓地。依頼者の判断 2026-12-17。rules_guess.md A-26）');
  await close();
  // 相手の HB01-063 で、自分が捨てる（依頼者の報告 2026-12-17: 誰の何の効果か分からず、「やめる」も押せてしまった）
  await setup({hand:['HD02-003','HD01-001']},{line:[['HB01-063']], ena:['HD02-001','HD02-001','HD02-001']});
  await p.evaluate(()=>{ state.first=1; render(); });   // 相手の召喚フェイズにして、相手のカードのメニューを開けるようにする
  await tap(await top(1,0)); await fxbtn('バトルに勝ったとき');
  pk=await picks(); s=await S();
  pw=await p.evaluate(()=>({who:document.getElementById('pickwho').textContent, cancel:getComputedStyle(document.getElementById('pickCancel')).display}));
  ok(pk.length===2 && s.players[0].hand.every(c=>pk.includes(c.uid)) && pw.who.includes('相手の効果') && pw.who.includes('相手 第1ライン') && pw.who.includes('選ぶのは自分') && pw.cancel==='none',
     'HB01-063（相手のカード）: 自分の手札が光り、「相手の効果」「選ぶのは自分」を出し、「やめる」は出さない '+JSON.stringify(pw));
  await tap(pk[0]); await close();
  pw=await p.evaluate(()=>({on:document.getElementById('pickwho').className, cancel:document.getElementById('pickCancel').style.display}));
  ok(pw.on==='' ,'HB01-063: 選び終わると、効果の案内の行は消える');
  // オンライン対戦: 相手の端末で処理している相手の HB01-063 で、自分の端末で捨てる手札を選ぶ。どのカードの効果かを一緒に受け取って出す
  await setup({hand:['HD02-003','HD01-001']},{line:[['HB01-063']]});
  pw=await p.evaluate(()=>{
    window.__olSent=[]; window.__olNet0=ol.net; ol.net={ set:function(path,d){ __olSent.push({path:path,d:d}); } }; ol.gid='T'; ol.handled=0;
    olOnReq({ seq:7, v:ol.ver, kind:'discard', data:{ n:1, src:state.players[1].line[0][0].uid } });
    return { who:document.getElementById('pickwho').textContent, cancel:getComputedStyle(document.getElementById('pickCancel')).display, msg:document.getElementById('pickmsg').textContent };
  });
  ok(pw.who.includes('相手の効果') && pw.who.includes('不死火') && pw.who.includes('選ぶのは自分') && pw.msg.includes('必ず捨てる') && pw.cancel==='none',
     'オンライン対戦: 相手の端末の効果で捨てるときも、「相手の効果」・カード名・「選ぶのは自分」を出し、「やめる」は出さない '+JSON.stringify(pw));
  pk=await picks(); await tap(pk[0]);
  pw=await p.evaluate(()=>{ const r=__olSent.map(m=>m.d); ol.net=__olNet0; ol.gid=null; ol.handled=0; return { r:r, who:document.getElementById('pickwho').className, src:fxFocus.src }; });
  ok(pw.r.length===1 && pw.r[0].seq===7 && pw.r[0].data.uid===pk[0] && pw.who==='' && !pw.src,'オンライン対戦: 選んだカードを答え、効果の案内の行は消える '+JSON.stringify(pw));
  // オンライン対戦: 相手の端末の効果で「はい／いいえ」を聞かれる（以前は答える側の処理がなく、聞かれずに「いいえ」になっていた）。見たカードは自分にだけ画像で出す
  await setup({deck:['HD01-001']},{line:[['HB01-037']]});
  pw=await p.evaluate(()=>{
    window.__olSent=[]; window.__olNet0=ol.net; ol.net={ set:function(path,d){ __olSent.push({path:path,d:d}); } }; ol.gid='T'; ol.handled=0;
    olOnReq({ seq:8, v:ol.ver, kind:'yesno', data:{ q:'見たカードを山札の一番下に置きますか？', show:state.players[0].deck[0].uid, src:state.players[1].line[0][0].uid } });
    return { sheet:document.getElementById('sheet').textContent };
  });
  ok(pw.sheet.includes('見たカード') && pw.sheet.includes('レオまる') && pw.sheet.includes('一番下に置きますか'),'オンライン対戦: 相手の効果の「はい／いいえ」が自分の画面に出て、見たカードを画像で見せる '+JSON.stringify(pw.sheet.slice(0,120)));
  await ans(0);
  pw=await p.evaluate(()=>{ const r=__olSent.map(m=>m.d); ol.net=__olNet0; ol.gid=null; ol.handled=0; return r; });
  ok(pw.length===1 && pw[0].seq===8 && pw[0].data.yes===true,'オンライン対戦: 「はい」と答える '+JSON.stringify(pw));
  await setup({line:[['HB01-063']], ena:['HD02-001','HD02-001']},{hand:['HD02-003']});
  await tap(await top(0,0)); await fxbtn('バトルに勝ったとき');
  ok((await picks()).length===0 && (await log()).includes('満たしていない'),'HB01-063: 緑のエナ2枚 → 発動しない');
  await setup({line:[[],[],['HB01-063']], ena:['HD02-001','HD02-001','HD02-001']},{hand:['HD02-003']});
  await tap(await top(0,2)); await fxbtn('バトルに勝ったとき');
  ok((await picks()).length===0 && (await log()).includes('第1〜2ライン'),'HB01-063: 第3ライン → 発動しない');

  // HB01-031 バトルが終わったとき、自分の赤のエナを1枚選ぶ。それを未使用にし、このホロビトを回復する
  await setup({line:[[{k:'HB01-031',turned:true}]], ena:[{k:'HD01-001',turned:true},{k:'HD02-001',turned:true}]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  pk=await picks(); s=await S();
  ok(pk.length===1 && pk[0]===s.players[0].ena[0].uid,'HB01-031: 候補は赤のエナだけ（緑は光らない）');
  await tap(pk[0]);
  s=await S();
  ok(!s.players[0].ena[0].turned && s.players[0].ena[1].turned,'HB01-031: 選んだ赤のエナが未使用（縦向き）になる');
  ok(!s.players[0].line[0][0].turned && (await log()).includes('回復した'),'HB01-031: 「このホロビトを回復する」→ ダウンしていた七尾が縦向きになる');
  // 赤のエナが1枚もなくても回復する（公式サイトのよくある質問「妖狐 七尾」2026-12-01）
  await setup({line:[[{k:'HB01-031',turned:true}]], ena:[{k:'HD02-001',turned:true}]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  s=await S();
  ok(!s.players[0].line[0][0].turned && s.players[0].ena[0].turned && (await log()).includes('未使用にするカードがない') && !(await log()).includes(' を未使用（縦向き）にした'),
     'HB01-031: 赤のエナがなくても、未使用にする処理だけを飛ばして回復する（公式サイトのよくある質問）');

  // HD01-014 バトルが終わったとき、自分のホロビトを1体選び、回復する
  await setup({line:[[{k:'HD01-014',turned:true}]]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  await tap((await picks())[0]);
  ok(!(await S()).players[0].line[0][0].turned,'HD01-014: 自分（ダウン中）を選ぶ → 回復して縦向きになる');

  // HB01-014 このホロビトのバトルが終わったとき、このホロビトを回復する
  await setup({line:[[{k:'HB01-014',turned:true}]]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  ok(!(await S()).players[0].line[0][0].turned,'HB01-014: ダウン中 → このホロビトが回復して縦向きになる');

  // HB01-032 第3〜5ラインにいるなら、バトルが終わったとき、正面のホロビトを回復させ、カードを1枚引く
  // （条件が発火条件より前に印字される初の形）
  await setup({line:[[],[],['HB01-032']]},{line:[[],[],[{k:'HD01-001',turned:true}]]});
  await tap(await top(0,2)); await fxbtn('バトルが終わったとき');
  s=await S();
  ok(!s.players[1].line[2][0].turned && s.players[0].deck.length===9,'HB01-032: 第3ライン → 正面のホロビトが回復し、1枚引く');
  await setup({line:[[],['HB01-032']]},{line:[[],[{k:'HD01-001',turned:true}]]});
  await tap(await top(0,1)); await fxbtn('バトルが終わったとき');
  s=await S();
  ok(s.players[1].line[1][0].turned && s.players[0].deck.length===10,'HB01-032: 第2ライン → 条件を満たさず、何も起きない');

  // HB01-044 このホロビトのバトルが終わったとき、このホロビトに1ダメージを与える
  await setup({line:[['HB01-044']]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  ok((await S()).players[0].line[0][0].turned,'HB01-044: 縦向き → 自分にダメージを与えてダウンする');
  await setup({line:[[{k:'HB01-044',turned:true}]]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  s=await S();
  ok(!s.players[0].line[0].length && s.players[0].grave.some(c=>c.key==='HB01-044'),'HB01-044: ダウン中 → 破壊されて墓地へ');

  // HB01-025 このホロビトのバトルが終わったとき、このホロビトを回復する
  await setup({line:[[{k:'HB01-025',turned:true}]]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  ok(!(await S()).players[0].line[0][0].turned,'HB01-025: ダウン中 → このホロビトが回復して縦向きになる');

  // HB01-070 このホロビトがダウンしたとき、自分のエナを1枚選び、未使用にする
  await setup({line:[['HB01-070']], ena:[{k:'HD01-001',turned:true},{k:'HD01-001',turned:true}]});
  await tap(await top(0,0)); await fxbtn('ダウンしたとき');
  pk=await picks();
  ok(pk.length===2,'HB01-070: ダウンしたとき、自分のエナを選ばせる');
  await tap(pk[0]);
  ok((await S()).players[0].ena.filter(c=>!c.turned).length===1,'HB01-070: 選んだエナが未使用（縦向き）になる');
  await close();

  // HD01-009 バトルに勝ったとき、第2〜5ラインにいるなら1枚引く
  await setup({line:[[],['HD01-009']]});
  await tap(await top(0,1)); await fxbtn('バトルに勝ったとき');
  ok((await hand(0))===1,'HD01-009: 第2ライン → 1枚引く');
  await setup({line:[['HD01-009']]});
  await tap(await top(0,0)); await fxbtn('バトルに勝ったとき');
  ok((await hand(0))===0 && (await log()).includes('満たさない'),'HD01-009: 第1ライン → 引かない');

  // バトルに勝ったとき、カードを1枚引く（2枚）
  for(const k of ['HD02-012','HD02-015']){
    await setup({line:[[k]]});
    await tap(await top(0,0)); await fxbtn('バトルに勝ったとき');
    ok((await hand(0))===1,k+': バトルに勝ったとき → 1枚引く');
  }

  // ===== ワザ（2026-10-12〜 バトルフェイズの中で使う）=====
  // 相手の第1ラインにレオまる（2000）を置き、ハートを5枚にして（トドメにならないように）、フェイズ送りでバトルに入る。
  // ワザの手番で「使う」を選ぶ → コスト → 「使ったとき」→ パワーを比べる、を画面のボタンだけで進める
  // バトルの結果の画面（「続ける」だけ）は押して進める（2026-10-16〜 バトルごとに結果をカードの画像と並べて見せる）
  const settle=async()=>{ for(let i=0;i<10;i++){ await wait(60); if(!(await p.$('#sheet [data-kind="result"]'))) return; await wait(450); await p.click('#sheet [data-kind="result"] button[data-fxa="0"]'); await wait(150); } };
  const battle=async()=>{ await p.evaluate(()=>{ state.phase=1; render(); }); await p.click('#btnPhase'); await wait(200); await settle(); };
  const choose=async text=>{ await wait(460); await p.locator('#sheet button[data-fxa]',{hasText:text}).first().click(); await wait(150); await settle(); };
  const ansS=async i=>{ await ans(i); await settle(); };
  const opts=()=>p.evaluate(()=>[...document.querySelectorAll('#sheet button[data-fxa]')].map(b=>b.textContent));
  const H5=['HD01-001','HD01-001','HD01-001','HD01-001','HD01-001'].map(k=>({k,up:false}));
  // HD01-013 共鳴：ライガ／使ったとき1枚引く／このワザのパワーを+1000する
  await setup({hand:['HD01-013'], line:[['HB01-001']], ena:[R()], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle();
  ok((await q()).includes('自分の番') && (await opts()).some(t=>t.includes('「以心電心」を使う')),'HD01-013: バトルのワザの手番で「以心電心を使う」が出る');
  await choose('以心電心');
  ok(!(await q()).includes('種族'),'HD01-013: 共鳴は、使ったホロビトの種族「ライガ・ファミリー」が「ライガ」を含むので、聞かずに満たす（総合ルール 9.9.2）');
  s=await S();
  ok(s.players[0].hand.length===1 && s.players[0].ena[0].turned && s.players[0].grave.some(c=>c.key==='HD01-013'),'HD01-013: 赤のエナ1枚を使用済みにし（色の内訳が1通りなので自動）、ワザを使い、1枚引く（バトルが終わってワザは墓地へ）');
  await shot('waza');
  ok((await log()).includes('7000') && (await log()).includes('自分の勝ち'),'HD01-013: パワーは 4000＋ワザ 2000＋1000（共鳴で、聞かずに足す）＝ 7000 で、2000 に勝つ');
  s=await S();
  ok(s.players[0].grave.some(c=>c.key==='HD01-013') && !s.players[0].waza.length,'HD01-013: バトルが終わると、使ったワザは墓地へ（手引書）');

  // HD02-013 共鳴：スザク／使ったとき相手は手札を1枚選んで捨てる／このバトルに勝ったとき自分は1枚引く
  await setup({hand:['HD02-013'], line:[['HD02-001']], ena:['HD02-001'], heart:H5},{hand:['HD02-003'], line:[['HD01-001']], heart:H5});
  await battle(); await choose('勝ちにいくぞ');
  ok(!(await q()).includes('種族'),'HD02-013: 共鳴は、種族「スザク・ブラッド」が「スザク」を含むので、聞かずに満たす');
  pk=await picks();
  ok(pk.length===1,'HD02-013: 使ったとき → 相手の手札が光る'); await tap(pk[0]);
  ok((await S()).players[1].grave.some(c=>c.key==='HD02-003'),'HD02-013: 選んだ相手のカードは聞かずに墓地へ（捨てる＝墓地）');
  await settle();
  ok(!(await q()).includes('どちらを先に') && (await hand(0))===1,'HD02-013: このバトルに勝ったとき → 自分は1枚引く（勝ったときの効果はダメージより先。順番は聞かない。総合ルール 6.3.2.7）');

  // HB01-097 2つ目のワザを使ったとき、正面のホロビトのコストが8以下なら、その一番上のカードを手札に戻す
  await setup({hand:['HD02-008','PR-013'], line:[['HB01-097']], ena:[R(),R(),'HD02-001','HD02-001'], heart:H5},{line:[['HB01-001','HD01-001']], heart:H5});
  await battle(); await choose('翠炎よ');
  ok((await opts()).some(t=>t.includes('おすすめで支払う（緑1・赤1）')) && (await q()).includes('7.2.2.1'),'HB01-097: 緑のワザ（コスト2）を、赤2・緑2のエナで払う → 緑を1枚含めればよいので、おすすめ（緑1・赤1）か自分で選ぶかを聞く（総合ルール 7.2.2.1）');
  await choose('おすすめ');
  ok(!(await log()).includes('2つ目'),'HB01-097: 1枚目では発動しない');
  await choose('電光攻火');
  ok((await log()).includes('2つ目のワザを使った'),'HB01-097: 2枚目で発動する');
  ok(!(await q()).includes('8以下') && (await q()).includes('誰の手札') && (await log()).includes('相手の第1ライン'),'HB01-097: 正面（相手の第1ライン。コスト2）は8以下なので聞かずに満たし、誰の手札に戻すかを聞く');
  s=await S();
  ok(await p.evaluate(([a,b])=>{ const src=document.querySelector('#sheet .fxcard.src[data-cid="'+a+'"]'), tgt=document.querySelector('#sheet .fxcard.tgt[data-cid="'+b+'"]');
      const ba=document.querySelector('.card[data-cid="'+a+'"]'), bb=document.querySelector('.card[data-cid="'+b+'"]');
      return src && tgt && src.textContent.includes('効果') && tgt.textContent.includes('対象') && ba.classList.contains('fx-src') && bb.classList.contains('fx-tgt'); },[s.players[0].line[0][0].uid, s.players[1].line[0][1].uid]),
    'HB01-097: 質問の画面に効果を出すカードと対象（正面）の画像を並べ、盤面でも金の枠「効果」・赤の枠「対象」を付ける');
  ok((await badges(0,0)).match(/ワザ\+5000/g).length===2,'HB01-097: 「ワザ+5000」の印が2つ');
  await ans(0);
  s=await S();
  ok(s.players[1].hand.some(c=>c.key==='HD01-001') && s.players[1].line[0].length===1,'HB01-097: 一番上だけが持ち主の手札に戻り、下のカードは残る');
  ok((await log()).includes('一番上になり') && (await log()).includes('9.10.3') && s.battle.users[1]===s.players[1].line[0][0].uid,
    'HB01-097: 下の「雷獣 レオ」が一番上になってその場に残り、そのホロビトがバトルを続ける（総合ルール 9.10.3）');
  await settle();
  ok((await log()).includes('自分 16000') && (await log()).includes('相手 4000') && (await log()).includes('自分の勝ち'),'HB01-097: パワーを比べる時点でいる両者で比べる（6000＋ワザ 5000×2 対 4000）');

  // ===== ブースト（ルール動画: 手札から横向きでワザゾーンに置き、バトル中のホロビトのパワーを+2000。左辺の丸数字はエナの数）=====
  // HD02-012 このホロビトにブーストを使っているなら、パワーは+2000される（ワザでは発動しない）
  await setup({hand:['HD02-010'], line:[['HD02-012']], ena:['HD02-001'], heart:H5},{hand:['PR-013'], ena:[R(),R()], line:[['HB01-033']], heart:H5});
  await battle();
  ok((await opts()).some(t=>t.includes('「ケサランパサラン」をブーストで使う（1エナ・+2000）')),'ブースト: 左辺に +2000 と丸数字のある手札のホロビトを、ブーストとして使える（1エナ）');
  await choose('ブーストで使う');
  s=await S();
  ok(s.players[0].waza.some(c=>c.key==='HD02-010' && c.turned) && s.players[0].ena[0].turned && !s.players[0].hand.length,'ブースト: 緑のエナ1枚を使用済みにし、手札から横向きでワザゾーンに置く');
  ok((await badges(0,0)).includes('ブースト+2000') && (await badges(0,0)).includes('+2000'),'HD02-012: ブーストを使ったので「+2000」の印が付く（使ったブーストの印も出る）');
  await choose('パス');   // 相手の番（相手はワザを使わずにパス）→ 自分は使えるものがないのでパス → パワーを比べる
  ok((await log()).includes('自分 10000') && (await log()).includes('ブースト「ケサランパサラン」+2000') && (await log()).includes('効果 +2000'),'HD02-012: パワーは 6000＋ブースト 2000＋効果 2000 ＝ 10000');
  await settle();
  s=await S();
  ok(s.players[0].grave.some(c=>c.key==='HD02-010') && !s.players[0].waza.length,'ブースト: バトルが終わると墓地へ（手引書「バトルで使い終わったワザ・ブースト」）');
  // 左辺に何も印字されていないホロビトは、ブーストとして使えない（2026-11-21 に左辺の誤記を直した3枚）
  await setup({hand:['HB01-015','HB01-041','HB01-047'], line:[['HD02-012']], ena:[R(),'HD02-001','HD02-001'], heart:H5},{line:[['HB01-033']], heart:H5});
  await battle();
  ok(!(await opts()).some(t=>t.includes('ブーストで使う')) && (await log()).includes('両者とも使えるものがない'),
     'HB01-015・HB01-041・HB01-047: 左辺に印字がないので、エナがあってもブーストとして使えない');
  await settle();
  // HD01-012 このホロビトがブーストを使っているなら、このホロビトのパワーは+3000される
  await setup({hand:['HD01-001'], line:[['HD01-012']], ena:[R()], heart:H5},{line:[['HB01-033']], heart:H5});
  await battle(); await choose('ブーストで使う');
  // 2026-12-23〜 聞かずに満たす（公式サイトのよくある質問 43。それまでは「が使う」と「に使う」が同じ意味かを聞いていた）
  ok(!(await q()).includes('に当たる') && (await log()).includes('自分 11000（印字 6000＋効果 +3000＋ブースト「レオまる」+2000）'),'HD01-012: ブーストを使うと、聞かずに 6000＋ブースト 2000＋3000 ＝ 11000');

  // HB01-014 ヒナタを導く七尾: 左辺のブーストが刷りによって違う（UC は +2000 ①、DR は印字なし）。
  // デッキに入れた絵柄の刷りの印字で遊ぶ（2026-12-18 依頼者の判断。rules_guess.md A-27）。UC の絵柄（art なし）はブーストに使える
  await setup({hand:['HB01-014','HD01-001'], line:[['HB01-001']], ena:[R()], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle();
  ok(!(await q()).includes('判定できません'),'HB01-014: UC の絵柄なら左辺は印字どおり（判定できないとは言わない）');
  let bo=await opts();
  ok(bo.some(t=>t.includes('「ヒナタを導く七尾」をブーストで使う')) && bo.some(t=>t.includes('「レオまる」をブーストで使う')),'HB01-014: UC の絵柄は、ブーストの選択肢に出る');
  await choose('パス');
  // DR の絵柄（art=1）は左辺の印字がないので、ブーストに使えない
  await setup({hand:['HB01-014','HD01-001'], line:[['HB01-001']], ena:[R()], heart:H5},{line:[['HD01-001']], heart:H5});
  await p.evaluate(()=>{ state.players[0].hand.find(c=>c.key==='HB01-014').art=1; render(); });
  await battle();
  bo=await opts();
  ok(!(await q()).includes('判定できません') && !bo.some(t=>t.includes('「ヒナタを導く七尾」をブーストで使う')) && bo.some(t=>t.includes('「レオまる」をブーストで使う')),'HB01-014: DR の絵柄は左辺なしなので、ブーストの選択肢に出ない（レオまるは出る）');
  await choose('パス');

  // HB01-066 首領デカケゲン: 負けたとき、バリアで減らす分のダメージを相手に与える（トドメは刺せない）
  await setup({line:[['HB01-066']], heart:H5},{line:[['HB01-061']], heart:H5});
  await battle();
  ok((await log()).includes('バリアで減らす分（2）'),'HB01-066: 負けたとき、バリアで減らす分（2）を相手プレイヤーに与える');
  s=await S();
  ok(s.players[1].heart.length===4,'HB01-066: 相手のハートが1枚破壊される（1ダメージでダウン、2ダメージ目で破壊）');
  ok((await q()).includes('チェック処理'),'HB01-066: 破壊されたハートはチェック処理へ（負けたときの効果のダメージが先に処理される）');
  await choose('使わずに手札に');
  ok((await log()).includes('受けるダメージ：0') && (await S()).players[0].heart.filter(c=>c.turned).length===0,'HB01-066: 2バリアで、負けても自分のハートにダメージが入らない（1−2＝0）');

  // HB01-064 滅獣 ジャンボ: エナ詠み③（緑）・バトルに勝ったとき、カードを3枚引く
  await setup({line:[['HB01-064']], ena:['HD02-001','HD02-001','HD02-001'], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle();
  ok((await S()).players[0].deck.length===7,'HB01-064: 緑のエナ3枚で勝ったので、カードを3枚引く');

  // HB01-053 びゅーんといくジャン！: 自分がこのラウンドで先手なら、このワザのパワーを+2000
  await setup({hand:['HB01-053'], line:[['HD02-001']], ena:['HD02-001'], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('びゅーん');
  ok((await log()).includes('自分 6000'),'HB01-053: 自分が先手 → 2000＋ワザ 2000＋2000 ＝ 6000');
  await setup({hand:['HB01-053'], line:[['HD02-001']], ena:['HD02-001'], heart:H5},{line:[['HD01-001']], heart:H5});
  await p.evaluate(()=>{ state.first=1; render(); });
  await battle(); await choose('びゅーん');
  ok((await log()).includes('自分 4000'),'HB01-053: 自分が後手 → 足さない（2000＋ワザ 2000）');

  // HB01-062 合術 不死の永炎！: 下にあるカードが2枚以上のホロビトのみ使える
  await setup({hand:['HB01-062'], line:[['HD02-001','HD02-003']], ena:['HD02-001','HD02-001'], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('不死の永炎');
  ok((await log()).includes('使えない') && (await S()).players[0].hand.length===1,'HB01-062: 下が1枚のホロビトでは使えず、手札に残る');
  await choose('パス');
  await setup({hand:['HB01-062'], line:[['HD02-001','HD02-001','HD02-003']], ena:['HD02-001','HD02-001'], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('不死の永炎');
  ok((await log()).includes('自分 8000'),'HB01-062: 下が2枚なら使える（4000＋ワザ 4000）');
  ok((await log()).includes('受けるダメージ：2'),'HB01-062: 勝ったので、聞かずに与えるダメージを+1して2（ワザの「このホロビト」は使ったホロビト。依頼者の判断）');
  await choose('使わずに手札に');

  // HB01-056 怪鳥 シビロ: このホロビトはワザを使えない／相手のホロビトがワザを使っているなら +4000
  await setup({hand:['HB01-052'], line:[['HB01-056']], ena:['HD02-001'], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle();
  ok(!(await opts()).some(t=>t.includes('勝ちにいくぞ')) && (await log()).includes('両者とも使えるものがない'),'HB01-056: 「ワザを使えない」ので、ワザの選択肢が出ない');

  // HB01-060 森合 フルツキ: このホロビトと正面のホロビトはワザやブーストでパワーが上がらない
  await setup({hand:['PR-013'], line:[['HB01-001']], ena:[R(),R()], heart:H5},{line:[['HB01-060']], heart:H5});
  await battle(); await choose('電光攻火');
  ok((await log()).includes('自分 4000') && (await log()).includes('ワザ・ブーストの分は足さない'),'HB01-060: 正面にいるので、自分のワザの分も足されない（4000 のまま）');

  // HB01-043 1か！2か！どっちなんだい！: このワザは、第1〜2ラインのホロビトのみ使える
  await setup({hand:['HB01-043'], line:[[],[],['HD02-001']], ena:['HD02-001'], heart:H5},{line:[[],[],['HD01-001']], heart:H5});
  await battle(); await choose('どっちなんだい');
  ok((await log()).includes('使えない') && (await S()).players[0].hand.length===1,'HB01-043: 第3ラインのホロビトは使えず、手札に残る');
  await choose('パス');
  await setup({hand:['HB01-043'], line:[['HD02-001']], ena:['HD02-001'], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('どっちなんだい');
  ok((await log()).includes('自分 5000'),'HB01-043: 第1ラインのホロビトなら使える（2000＋ワザ 3000）');

  // HB01-042 私怨にて斬る！: 束の下のカードが正面より多いなら、このワザのパワーを+2000
  await setup({hand:['HB01-042'], line:[['HD02-001','HD02-003']], ena:['HD02-001'], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('私怨にて斬る');
  ok((await log()).includes('自分 8000'),'HB01-042: 自分の下が1枚・正面が0枚 → 4000＋ワザ 2000＋2000 ＝ 8000');
  await setup({hand:['HB01-042'], line:[['HD02-003']], ena:['HD02-001'], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('私怨にて斬る');
  ok((await log()).includes('自分 6000'),'HB01-042: 下が同じ0枚 → 足さない（4000＋ワザ 2000）');

  // HB01-048 ポツンといっけん爺: バトル中、ワザやブーストでパワーが上がらない
  await setup({hand:['PR-013'], line:[['HB01-048']], ena:[R(),R()], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('電光攻火');
  ok((await log()).includes('自分 8000') && (await log()).includes('ワザ・ブーストの分は足さない'),'HB01-048: ワザを使っても 8000 のまま（印字 8000＋ワザの分は足さない）');

  // HB01-010 二番戦陣: このワザは第2〜5ラインのホロビトのみ使える
  await setup({hand:['HB01-010'], line:[['HB01-001']], ena:[R()], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('二番戦陣');
  ok((await log()).includes('使えない') && (await S()).players[0].hand.length===1,'HB01-010: 第1ラインのホロビトは使えず、手札に残る');
  await choose('パス');
  await setup({hand:['HB01-010'], line:[[],['HB01-001']], ena:[R()], heart:H5},{line:[[],['HD01-001']], heart:H5});
  await battle(); await choose('二番戦陣');
  ok((await log()).includes('自分 7000'),'HB01-010: 第2ラインのホロビトなら使える（4000＋ワザ 3000）');

  // HB01-020 和気愛々: このワザは下にカードが1枚以上あるホロビトのみ使える
  await setup({hand:['HB01-020'], line:[['HB01-001']], ena:[R()], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('和気愛々');
  ok((await log()).includes('使えない') && (await S()).players[0].hand.length===1,'HB01-020: 下にカードがないホロビトでは使えず、手札に残る');
  await choose('パス');
  await setup({hand:['HB01-020'], line:[['HD01-001','HB01-001']], ena:[R()], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('和気愛々');
  ok((await log()).includes('自分 7000'),'HB01-020: 下にカードが1枚あれば使える（4000＋ワザ 3000）');

  // HB01-028 合術 雷桜迅雷: 自分のホロビトが4体以上ラインに出ているときのみ使える／勝ったならダメージ+1
  await setup({hand:['HB01-028'], line:[['HB01-001']], ena:[R(),R()], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('雷桜迅雷');
  ok((await log()).includes('使えない') && (await S()).players[0].hand.length===1,'HB01-028: 自分のホロビトが1体では使えない');
  await choose('パス');
  await setup({hand:['HB01-028'], line:[['HB01-001'],['HD01-001'],['HD01-001'],['HD01-001']], ena:[R(),R()], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('雷桜迅雷');
  ok((await log()).includes('自分 8000'),'HB01-028: 4体いれば使える（4000＋ワザ 4000）');
  ok(!(await q()).includes('+1 しますか') && (await log()).includes('受けるダメージ：2'),'HB01-028: 勝ったので、聞かずに「与えるダメージを+1する」→ ダメージは2（依頼者の判断）');
  await choose('使わずに手札に');

  // HB01-019 以心電心（HB01-019）: 共鳴：ライガ。HD01-013 と同じ文面で、左辺は +2000
  await setup({hand:['HB01-019'], line:[['HB01-001']], ena:[R()], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('以心電心');
  s=await S();
  ok(s.players[0].hand.length===1 && (await log()).includes('自分 7000'),'HB01-019: 共鳴を満たし、1枚引いて 4000＋2000＋1000 ＝ 7000');

  // HB01-029 心斬一転: 使ったとき相手プレイヤーに1ダメージ。ただしトドメは刺せない
  // （バトル自体は負ける組み合わせにして、相手のハートに入るダメージをこの効果の分だけにする）
  await setup({hand:['HB01-029'], line:[['HD01-001']], ena:[R(),R()], heart:H5},{line:[['HB01-001']], heart:H5});
  await battle(); await choose('心斬一転');
  s=await S();
  ok(s.players[1].heart.filter(c=>c.turned).length===1,'HB01-029: 使ったとき、相手のハート（一番上）がダウンする（1ダメージ）');
  // ハートが0枚の相手には、この効果でトドメを刺せない
  await setup({hand:['HB01-029'], line:[['HD01-001']], ena:[R(),R()], heart:H5},{line:[['HB01-001']], heart:[]});
  await battle(); await choose('心斬一転');
  ok((await log()).includes('トドメを刺せない') && (await S()).winner===undefined,'HB01-029: 相手のハートが0枚でも、この効果では勝ちにならない（印字の注記）');

  // 合術 うつし身の撃: このワザは自分がこのバトルで他のワザを使っているときのみ使える／勝ったならダメージ+1
  await setup({hand:['HB01-094'], line:[['HB01-001']], ena:[R(),'HB01-097'], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('うつし身');
  ok((await S()).players[0].hand.length===1 && (await log()).includes('使えない') && (await log()).includes('他のワザを使っている'),'うつし身の撃: このバトルでまだワザを使っていなければ使えず、手札に残る（数えて判定）');
  await choose('パス');
  await setup({hand:['PR-013','HB01-094'], line:[['HB01-001']], ena:[R(),R(),'HB01-097','HB01-097'], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('電光攻火'); await choose('おすすめ');
  ok((await log()).includes('（赤1・青1）'),'電光攻火（赤・コスト2）は、おすすめで赤1・青1で払う（赤を1枚含めばよい）');
  await choose('うつし身');
  ok((await log()).includes('コスト 2（青）') && (await log()).includes('（青1・赤1）'),'うつし身の撃: 他のワザを使ったあとなら使える → コスト2（青）。残りのエナ（青1・赤1）で払う（色の内訳が1通りなので聞かない）');
  // 2026-11-19 に鮮明な画像で左辺（+4000）が読めたので、パワーを計算できるようになった（以前は結果を聞いていた）
  ok((await log()).includes('自分 13000'),'うつし身の撃: 左辺が読めたので 4000＋電光攻火5000＋うつし身4000 ＝ 13000 を計算する');
  // ワザの「このホロビト」は、このワザを使ったホロビト（依頼者の判断 2026-12-15）なので、聞かずに足す
  ok(!(await q()).includes('+1 しますか') && (await log()).includes('ワザ「合術 うつし身の撃」+1'),'うつし身の撃: 勝ったので「ダメージを+1する」。「このホロビト」は使ったホロビトとして、聞かずに足す');
  ok((await log()).includes('受けるダメージ：2') && (await q()).includes('ハートから破壊された') && (await q()).includes('レオまる'),'うつし身の撃: ダメージは2。1ダメージを2回入れるので、一番上のハートがダウンしてから破壊される');
  await choose('使わずに手札に');

  // ===== 第7便（青。HB01-074〜HB01-088）=====
  const B=()=>'HB01-074';   // 青のカード（骸のガシャ）。エナの色を青にするために使う

  // HB01-080 カワエロ: このホロビトがダウンしているなら、このホロビトのパワーを+3000する
  await setup({line:[[{k:'HB01-080',turned:true}]]});
  ok((await badges(0,0)).includes('+3000'),'HB01-080: ダウンしている → +3000 の印が出る');
  await setup({line:[['HB01-080']]});
  ok(!(await badges(0,0)).includes('+3000'),'HB01-080: ダウンしていない → 印は出ない');

  // HB01-088 来たる！ 恐怖の蜘蛛: 破壊されたとき、墓地に置くかわりに自分のエナに未使用で置く
  await setup({line:[[{k:'HB01-088',turned:true}]], heart:H5},{line:[['HB01-001']], heart:H5});
  await battle();
  s=await S();
  ok(!s.players[0].grave.some(c=>c.key==='HB01-088') && s.players[0].ena.some(c=>c.key==='HB01-088'&&!c.turned),
     'HB01-088: ダウン中に負けて破壊された → 墓地ではなく自分のエナに未使用（縦向き）で置かれる');
  ok((await log()).includes('7.4.1.2') && !(await log()).includes('【来たる！ 恐怖の蜘蛛】'),'HB01-088: 「墓地に置くかわりに」は発動する効果ではなく置き換えとして、すぐに行う（総合ルール 7.4.1.2）');
  await close();

  // HB01-078 ナグレと用心棒ヘッドブル: 出たとき、手札からコスト2以上のワザ1枚を捨ててもよい。
  // そうしたなら、自分のエナを1枚選び、未使用にする
  await setup({line:[['HB01-078']], hand:['HB01-085'], ena:[{k:B(),turned:true},{k:B(),turned:true}]});
  await tap(await top(0,0)); await fxbtn('出たとき');
  pk=await picks();
  ok(pk.length===1,'HB01-078: 出たとき、手札のコスト2以上のワザだけを候補に出す');
  await tap(pk[0]);
  pk=await picks();
  ok(pk.length===2,'HB01-078: 捨てたので「そうしたなら」を満たし、自分のエナを選ばせる');
  await tap(pk[0]);
  s=await S();
  ok(s.players[0].grave.some(c=>c.key==='HB01-085') && s.players[0].ena.filter(c=>!c.turned).length===1,
     'HB01-078: 捨てたワザは墓地へ、選んだエナは未使用（縦向き）になる');
  await close();
  // 捨てなければ、「そうしたなら」を満たさないのでエナは未使用にならない
  await setup({line:[['HB01-078']], hand:['HB01-085'], ena:[{k:B(),turned:true}]});
  await tap(await top(0,0)); await fxbtn('出たとき');
  await p.click('#pickCancel'); await wait(460);
  ok((await S()).players[0].ena.every(c=>c.turned) && (await log()).includes('満たさないため'),
     'HB01-078: 捨てなければ「そうしたなら」を満たさず、エナは未使用にならない');
  await close();

  // HB01-082 闘牛合 ヘッドナグル: バトルが終わったとき、お互いのプレイヤーは自分の墓地のワザを1枚選び、
  // エナに使用済みで置いてもよい
  await setup({line:[['HB01-082']], grave:['HB01-085']},{grave:['HB01-084']});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  pk=await picks();
  ok(pk.length===1,'HB01-082: まず自分の墓地のワザを選ばせる');
  await tap(pk[0]);
  pk=await picks();
  ok(pk.length===1,'HB01-082: 続けて相手の墓地のワザを選ばせる（「お互いのプレイヤーは」）');
  await tap(pk[0]);
  s=await S();
  ok(s.players[0].ena.some(c=>c.key==='HB01-085'&&c.turned) && s.players[1].ena.some(c=>c.key==='HB01-084'&&c.turned),
     'HB01-082: 両方のエナに、選んだワザが使用済み（横向き）で置かれる');
  await close();

  // HB01-087 豆腐ナイスガイ: エナ詠み③（青）→ 出たとき、山札の上から5枚を見て、ワザ1枚を手札に加えてもよい。
  // 残りを好きな順で山札の一番下に置く
  await setup({line:[['HB01-087']], ena:[B(),B(),B()], deck:['HB01-085','HB01-074']});
  await tap(await top(0,0)); await fxbtn('出たとき');
  ok((await opts()).some(t=>t.includes('魂のまにまに')),'HB01-087: 見た5枚の中のワザだけを、手札に加える候補に出す');
  ok(await p.evaluate(()=>document.querySelectorAll('#sheet .fxcard').length===6 && document.querySelectorAll('#sheet .fxcard.tgt').length===1 && document.getElementById('sheet').textContent.includes('見たカード 5')),'HB01-087: 見た5枚を質問の上に並べ、ワザ（魂のまにまに）を光らせる');
  await ans(0);
  // 残り4枚は好きな順で一番下へ。上に来るカードから1枚ずつ選ぶ（依頼者の報告 2026-12-17: 見た順・逆順の2通りしか選べなかった）
  let o87=await opts();
  ok(o87.length===6 && o87[0].includes('見た順 1') && o87.includes('見た順のまま置く') && o87.includes('盤面を見る') && (await q()).includes('1 / 4 枚目'),'HB01-087: 残り4枚を候補に、上に来るカードから選ばせる（見た順のままも選べる） '+JSON.stringify(o87));
  s=await S(); const look87=s.players[0].deck.slice(0,4).map(c=>c.uid);   // 見た順（手札に加えた1枚を除く）
  await ans(2);   // 見た順3枚目を一番上に
  ok((await q()).includes('2 / 4 枚目') && (await q()).includes('ここまで（上から）') && (await opts()).includes('はじめから選び直す'),'HB01-087: 2枚目を聞く。ここまでの順と「はじめから選び直す」を出す');
  await ans(0);   // 次に見た順1枚目
  await ans(1);   // 次に見た順4枚目（残りは見た順2枚目 → 一番下）
  s=await S();
  ok(s.players[0].hand.length===1 && s.players[0].hand[0].key==='HB01-085','HB01-087: 選んだワザが手札に加わる');
  const bot87=s.players[0].deck.slice(-4).map(c=>c.uid);
  ok(s.players[0].deck.length===11 && JSON.stringify(bot87)===JSON.stringify([look87[2],look87[0],look87[3],look87[1]]),'HB01-087: 選んだ順に、山札の一番下へ置く（最後に残った1枚が一番下） '+JSON.stringify({look87,bot87}));
  await close();
  // 青のエナが足りなければ、エナ詠みの効果は発動しない
  await setup({line:[['HB01-087']], ena:[B()], deck:['HB01-085']});
  await tap(await top(0,0)); await fxbtn('出たとき');
  ok((await log()).includes('エナ詠み ③ の条件を満たしていないため発動しない'),'HB01-087: 青のエナが3枚未満 → エナ詠みの条件を満たさず発動しない');
  await close();

  // HB01-085 魂のまにまに: このワザを使ったとき、各プレイヤーは山札の一番上のカードをエナゾーンに使用済みで置く
  await setup({hand:['HB01-085'], line:[[B()]], ena:[B(),B()], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('魂のまにまに');
  s=await S();
  ok(s.players[0].ena.length===3 && s.players[1].ena.length===1 && s.players[1].ena[0].turned,
     'HB01-085: 両方のプレイヤーが、山札の一番上を使用済み（横向き）でエナに置く');
  await close();

  // HB01-076 無知の視: このワザは下にあるカードが1枚以下のホロビトのみ使える
  await setup({hand:['HB01-076'], line:[[B(),B(),'HB01-079']], ena:[B()], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('無知の視');
  ok((await log()).includes('使えない'),'HB01-076: 下にカードが2枚あるホロビトは使えない（1枚以下のみ）');
  await choose('パス'); await close();

  // HB01-079 義彦と正義の九郎坊: エナ詠み③（青）→ ワザを使っていれば +3000 し、ダブルダメージを得る
  await setup({hand:['HB01-076'], line:[['HB01-079']], ena:[B(),B(),B(),B()], heart:H5},{line:[['HB01-001']], heart:H5});
  await battle(); await choose('無知の視');
  ok((await log()).includes('自分 10000'),'HB01-079: ワザを使ったので 4000＋ワザ3000＋効果3000 ＝ 10000');
  s=await S();
  ok(s.players[1].heart.filter(c=>c.turned).length===0 && s.players[1].heart.length===4,
     'HB01-079: 効果で得たダブルダメージで、相手のハートが1枚破壊される（1ダメージ×2）');
  await close();

  // HB01-077 山姥ヤマヒメ: バトルが終わったとき、このバトルで使われていたコスト1のワザを1枚選ぶ。
  // そのカードを次のライン（1つ後ろのライン。総合ルール Ver.26.12.15 4.9.2.5.1）に使ってもよい（コストは支払わない）
  await setup({hand:['HB01-076'], line:[['HB01-077'],['HD01-001']], ena:[B()], heart:H5},{line:[['HD01-001'],['HD01-001']], heart:H5});
  await battle(); await choose('無知の視');
  ok((await log()).includes('無知の視 を選んだ')||(await opts()).some(t=>t.includes('無知の視')),'HB01-077: バトルが終わったとき、このバトルで使われたコスト1のワザを選ばせる');
  if((await opts()).some(t=>t.includes('無知の視')) && !(await q()).includes('次のライン')) await choose('無知の視');
  ok((await q()).includes('次のライン（第2ライン）の「レオまる」に使いますか'),'HB01-077: 次のライン（第2ライン）の自分のホロビトに使うか聞く');
  await choose('使う');
  for (let i=0;i<4 && (await opts()).some(t=>t.startsWith('パス'));i++) await choose('パス');
  let L77=await log(); s=await S();
  ok(L77.includes('「無知の視」を、次のライン（第2ライン）の「レオまる」に使う') && L77.includes('コストは支払わない'),'HB01-077: 次のラインのホロビトが使う（コストは支払わない）');
  ok(/自分 5000（[^）]*ワザ「無知の視」\+3000/.test(L77),'HB01-077: 第2ラインのバトルで、レオまるのパワーに無知の視の +3000 を足す（2000＋3000＝5000） '+L77.slice(-500));
  if((await opts()).some(t=>t.includes('使わずに手札に'))) await choose('使わずに手札に');
  s=await S();
  ok(s.players[0].grave.some(c=>c.key==='HB01-076') && (await log()).includes('ワザゾーンに置いたまま使う'),'HB01-077: 第2ラインのバトルが終わると、無知の視は墓地へ');
  await close();
  // 次のラインに自分のホロビトがいなければ使えない（印字の注記）
  await setup({hand:['HB01-076'], line:[['HB01-077']], ena:[B()], heart:H5},{line:[['HD01-001'],['HD01-001']], heart:H5});
  await battle(); await choose('無知の視');
  if((await opts()).some(t=>t.includes('無知の視'))) await choose('無知の視');
  ok((await log()).includes('次のライン（第2ライン）に自分のホロビトがいないので、ワザは使えない'),'HB01-077: 次のラインに自分のホロビトがいなければ使えない');
  await close();
  // 相手が使ったワザは選べない（持ち主が明記されていなければ自分のカード。総合ルール 8.2.1、公式サイトのよくある質問「山姥ヤマヒメ」）
  await setup({line:[['HB01-077']], heart:H5},{hand:['HB01-076'], line:[['HD01-001']], ena:[B()], heart:H5});
  await battle();
  for (let i=0;i<4 && (await opts()).some(t=>t.includes('無知の視')||t.startsWith('パス'));i++)
    await choose((await opts()).some(t=>t.includes('無知の視')) ? '無知の視' : 'パス');
  s=await S();
  ok(s.players[1].grave.some(c=>c.key==='HB01-076') && (await log()).includes('このバトルで使われたコスト1のワザがないので、選べない') && !(await log()).includes('無知の視 を選んだ'),
     'HB01-077: このバトルで相手だけがコスト1のワザを使ったときは、選べない（相手のワザは選べない。公式サイトのよくある質問）');
  await close();
  // バトルで破壊されたら発動しない: 「バトルが終わったとき」の効果を発動するのは、そのときラインにいるホロビトだけ（総合ルール 6.3.2.12）。
  // 破壊（ホロビトへのダメージ 6.3.2.10）はその前に済んでいる
  await setup({hand:['HB01-076'], line:[[{k:'HB01-077',turned:true}]], ena:[B()], heart:H5},{line:[['HB01-061']], heart:H5});   // 4500+3000 は 巨ダマ 18000 に負ける
  await battle(); await choose('無知の視');
  s=await S();
  ok(s.players[0].grave.some(c=>c.key==='HB01-077') && (await log()).includes('「山姥ヤマヒメ」はもうラインの一番上にいないので') &&
     !(await log()).includes('無知の視 を選んだ') && !(await opts()).some(t=>t.includes('無知の視')),
     'HB01-077: ダウン中に負けて破壊されたら、「バトルが終わったとき」は発動しない（総合ルール 6.3.2.12）');
  await close();

  // HB01-081 カッパダイバー / HB01-083 三味線鬼灯とMCガシャ: ダブルダメージ
  for(const k of ['HB01-081','HB01-083']){
    await setup({line:[[k]]});
    ok((await badges(0,0)).includes('ダブルダメージ'),k+': ダブルダメージの印が出る');
  }

  // HB01-075 石の上にも三念: エナ詠み③（青）→ このバトルが終わったとき、自分のエナを1枚選び、未使用にする
  await setup({hand:['HB01-075'], ena:[{k:B(),turned:true},{k:B(),turned:true},{k:B(),turned:true}]});
  await tap((await S()).players[0].hand[0].uid); await fxbtn('バトルが終わったとき');
  pk=await picks();
  ok(pk.length===3,'HB01-075: 青のエナが3枚 → エナ詠みを満たし、自分のエナを選ばせる');
  await tap(pk[0]);
  ok((await S()).players[0].ena.filter(c=>!c.turned).length===1,'HB01-075: 選んだエナが未使用（縦向き）になる');
  await close();
  await setup({hand:['HB01-075'], ena:[{k:B(),turned:true}]});
  await tap((await S()).players[0].hand[0].uid); await fxbtn('バトルが終わったとき');
  ok((await log()).includes('エナ詠み ③ の条件を満たしていないため発動しない'),'HB01-075: 青のエナが3枚未満 → 発動しない');
  await close();

  // ===== 第8便（青。HB01-089〜HB01-099）=====

  // HB01-089 斬ムクロ: 手札が6枚以上あるなら、このホロビトのパワーを+6000する
  await setup({line:[['HB01-089']], hand:[B(),B(),B(),B(),B(),B()]});
  ok((await badges(0,0)).includes('+6000'),'HB01-089: 手札が6枚 → +6000 の印が出る');
  await setup({line:[['HB01-089']], hand:[B(),B(),B(),B(),B()]});
  ok(!(await badges(0,0)).includes('+6000'),'HB01-089: 手札が5枚 → 印は出ない');

  // HB01-090 船長イクチ: 出たとき、各プレイヤーは山札の一番上のカードをエナゾーンに使用済みで置く
  await setup({line:[['HB01-090']]});
  await tap(await top(0,0)); await fxbtn('出たとき');
  s=await S();
  ok(s.players[0].ena.length===1 && s.players[0].ena[0].turned && s.players[1].ena.length===1,
     'HB01-090: 出たとき、両方のプレイヤーが山札の一番上を使用済みでエナに置く');
  await close();

  // HB01-091 滅獣 九郎坊: 出たとき、両隣のラインにいる自分のホロビト1体を選び、位置を入れ替えてもよい
  await setup({line:[[B()],['HB01-091'],[B()],['HB01-074']]});
  await tap(await top(0,1)); await fxbtn('出たとき');
  pk=await picks();
  ok(pk.length===2,'HB01-091: 両隣（第1・第3ライン）のホロビトだけを候補に出す（第4ラインは候補にしない）');
  await tap(pk[1]);
  s=await S();
  ok(s.players[0].line[1][0].key!=='HB01-091' && s.players[0].line.some((st,i)=>(i===0||i===2) && st.length===1 && st[0].key==='HB01-091'),
     'HB01-091: 選んだホロビトと位置が入れ替わる');
  await close();

  // HB01-092 脅合 三本タダタラ: ダウンしたとき、このカードを手札に戻す（この下にあるカードはラインに残る）
  await setup({line:[[B(),'HB01-092']]});
  await tap(await top(0,0)); await fxbtn('ダウンしたとき');
  s=await S();
  ok(s.players[0].hand.some(c=>c.key==='HB01-092') && s.players[0].line[0].length===1 && s.players[0].line[0][0].key===B(),
     'HB01-092: 一番上のこのカードだけ手札に戻り、下のカードはラインに残る');
  await close();

  // HB01-093 八参る 鬼灯&ガシャ: バトルが始まったとき、自分のエナのコスト3以下の青のワザ1枚を選び、使用してもよい（コストは支払わない）
  // バトルの外でメニューから動かしたときは、選ぶところまで。バトルしているホロビトがいないので使えない
  await setup({line:[['HB01-093']], ena:['HB01-085','HB01-074']});
  await tap(await top(0,0)); await fxbtn('バトルが始まったとき');
  pk=await picks();
  ok(pk.length===1,'HB01-093: エナのコスト3以下の青のワザだけを候補に出す（ホロビトは候補にしない）');
  await tap(pk[0]);
  ok((await log()).includes('バトルしているホロビトがいないので') && (await S()).players[0].ena.some(c=>c.key==='HB01-085'),'HB01-093: バトルの外では、選んだワザは使えず、エナにとどまる');
  await close();
  // バトルの中: バトルが始まったとき（ワザ・ブーストを使う手順の前。総合ルール 6.3.2.2）に発動し、エナのワザを使う
  await setup({line:[['HB01-093']], ena:['HB01-085','HD01-001'], heart:H5},{line:[['HB01-061']], heart:H5});
  await battle();
  pk=await picks(); s=await S();
  ok(pk.length===1 && pk[0]===s.players[0].ena[0].uid && (await log()).includes('バトルが始まった'),'HB01-093: バトルが始まると自動で発動し、エナの青のワザ（魂のまにまに）を選ばせる');
  await tap(pk[0]);
  ok((await opts()).some(t=>t==='使う') && (await q()).includes('コストは支払いません'),'HB01-093: 「使用してもよい」なので、使うか聞く');
  await choose('使う');
  s=await S(); let L93=await log();
  ok(L93.includes('エナゾーンからワザゾーンに') && L93.includes('コストは支払わない') && !s.players[0].ena.some(c=>c.key==='HB01-085'),
     'HB01-093: 選んだワザがエナゾーンからワザゾーンに移る（コストは支払わない。公式サイトのよくある質問）');
  ok(s.players[0].ena.filter(c=>c.key==='HD01-001').every(c=>!c.turned),'HB01-093: ほかのエナは使用済みにならない');
  ok(s.players[0].ena.length===2 && s.players[1].ena.length===1,'HB01-093: 使ったワザの「このワザを使ったとき」（各プレイヤーは山札の一番上をエナに置く）も発動する');
  ok(L93.includes('+4000') && L93.includes('パワー'),'HB01-093: 使ったワザのパワー +4000 がバトルのパワーに入る');
  ok(s.players[0].grave.some(c=>c.key==='HB01-085'),'HB01-093: バトルが終わったら、使ったワザは（元がエナでも）墓地へ（公式サイトのよくある質問）');
  // 使う条件を満たさなければ使えず、エナにとどまる（無知の視 HB01-076「下にあるカードが1枚以下のホロビトのみ使える」。公式サイトのよくある質問）
  await setup({line:[['HB01-001','HB01-001','HB01-093']], ena:['HB01-076'], heart:H5},{line:[['HB01-061']], heart:H5});
  await battle();
  pk=await picks(); await tap(pk[0]); await choose('使う');
  s=await S();
  ok(s.players[0].ena.some(c=>c.key==='HB01-076') && !s.players[0].grave.some(c=>c.key==='HB01-076') && (await log()).includes('元のゾーンにとどまる'),
     'HB01-093: 使う条件（下にあるカードが1枚以下）を満たさないワザは使えず、エナにとどまる（公式サイトのよくある質問）');

  // HB01-095 行くも・ザ・ループ: バトルが終わったとき、このカードを手札に戻す
  await setup({waza:['HB01-095']});
  await tap((await S()).players[0].waza[0].uid); await fxbtn('バトルが終わったとき');
  ok((await S()).players[0].hand.some(c=>c.key==='HB01-095'),'HB01-095: バトルが終わったとき、ワザゾーンから手札に戻る');
  await close();

  // HB01-096 秩序の守り手 九郎坊&義彦: 自分が召喚フェイズを終えたとき、墓地のコスト1のワザを1枚選び、手札に戻してもよい
  await setup({line:[['HB01-096']], grave:['HB01-094','HB01-084']});
  await tap(await top(0,0)); await fxbtn('召喚フェイズを終えたとき');
  pk=await picks();
  ok(pk.length===1,'HB01-096: 墓地のコスト1のワザだけを候補に出す（コスト2の うつし身の撃 は候補にしない）');
  await tap(pk[0]);
  await ans(0);
  ok((await S()).players[0].hand.some(c=>c.key==='HB01-084'),'HB01-096: 選んだワザが手札に戻る');
  await close();
  // フェイズ送りでも発動する
  await setup({line:[['HB01-096']], grave:['HB01-084']});
  await p.evaluate(()=>{ state.phase=0; state.first=0; render(); });
  await p.click('#btnPhase'); await wait(600);
  ok((await log()).includes('自分が召喚フェイズを終えた'),'HB01-096: フェイズ送りで召喚フェイズを終えたときに発動する');
  await close();

  // HB01-098 大河童 ガタラ: ダウンしているハートがあるなら +4000／勝ったとき、あるなら回復、なければハートを増やす
  await setup({line:[['HB01-098']], heart:[{k:B(),up:false,turned:true},{k:B(),up:false}]});
  ok((await badges(0,0)).includes('+4000'),'HB01-098: 自分にダウンしているハートがある → +4000 の印が出る');
  await tap(await top(0,0)); await fxbtn('バトルに勝ったとき');
  s=await S();
  ok(s.players[0].heart.every(c=>!c.turned) && s.players[0].heart.length===2,'HB01-098: ダウンしているハートがあるなら回復する（ハートは増えない）');
  await close();
  await setup({line:[['HB01-098']], heart:[{k:B(),up:false}]});
  ok(!(await badges(0,0)).includes('+4000'),'HB01-098: ダウンしているハートがない → 印は出ない');
  await tap(await top(0,0)); await fxbtn('バトルに勝ったとき');
  s=await S();
  ok(s.players[0].heart.length===2 && s.players[0].heart[1].turned,'HB01-098: ダウンしているハートがなければ、山札の上から1枚をダウンさせてハートに加える');
  await close();

  // HD03-017 蜘合 八十雲: バトルが始まったとき、自分の墓地にあるコスト2の青のワザを1枚選び、使用してもよい（コストは支払わない）
  await setup({line:[['HD03-017']], grave:['HB01-085','HB01-076','HD02-008'], ena:['HD01-001'], heart:H5},{line:[['HB01-061']], heart:H5});
  await battle();
  pk=await picks(); s=await S();
  ok(pk.length===1 && pk[0]===s.players[0].grave[0].uid,'HD03-017: バトルが始まると、墓地のコスト2の青のワザ（魂のまにまに）だけを候補に出す（コスト1の青・コスト2の緑は出さない）');
  await tap(pk[0]); await choose('使う');
  s=await S(); let L17=await log();
  ok(L17.includes('墓地からワザゾーンに') && L17.includes('コストは支払わない') && !s.players[0].ena[0].turned,'HD03-017: 墓地のワザをワザゾーンに移して使う（コストは支払わない）');
  ok(L17.includes('自分 12000') || L17.includes('12000'),'HD03-017: 使ったワザのパワー +4000 を足す（8000 → 12000）');
  ok(s.players[0].grave.some(c=>c.key==='HB01-085'),'HD03-017: バトルが終わったら、使ったワザは墓地へ（公式サイトのよくある質問）');
  ok((await badges(0,0)).includes('ダブルダメージ'),'HD03-017: ダブルダメージの印');

  // ===== スタートデッキ 八十雲（青）の新規カード（2026-12-04 受領）=====
  // HD03-003 やそ邪: 出たとき、自分のホロビトを1体選び、1ダメージを与える
  // HD03-002 配管工アゲルとクラゲ火: ダウンしたとき、カードを1枚引く（やそ邪のダメージでダウンさせる）
  await setup({hand:['HD03-003'], line:[['HD03-002']]});
  await moveTo(await inZone(0,'hand','HD03-003'),'line',1);
  pk=await picks(); s=await S();
  ok(pk.length===2 && pk.includes(s.players[0].line[0][0].uid) && pk.includes(s.players[0].line[1][0].uid),'HD03-003: 出たとき、自分のホロビト（やそ邪自身も含む）を選ばせる');
  await tap(s.players[0].line[0][0].uid);
  s=await S();
  ok(s.players[0].line[0][0].turned && (await log()).includes('「やそ邪」の効果で'),'HD03-003: 選んだホロビトに1ダメージ → ダウン');
  ok(s.players[0].deck.length===9 && s.players[0].hand.length===1,'HD03-002: ダウンしたとき、カードを1枚引く');
  // ダウンしているホロビトに与えると破壊される
  await setup({hand:['HD03-003'], line:[[{k:'HB01-001',turned:true}]]});
  await moveTo(await inZone(0,'hand','HD03-003'),'line',1);
  await tap(await top(0,0));
  ok((await S()).players[0].grave.some(c=>c.key==='HB01-001'),'HD03-003: ダウンしているホロビトに与えると破壊される');

  // HD03-007 闇蜘蛛隊 武牙奪: 出たとき、自分のギャングのホロビトを1体選び、1ダメージを与えてもよい。そうしたなら、カードを2枚引く
  // 「ギャングのホロビト」は、種族に「ギャング」を含むホロビト（依頼者の判断 2026-12-11。rules_guess.md A-25）
  await setup({hand:['HD03-007'], line:[['HD03-002'],['HB01-001']]});
  await moveTo(await inZone(0,'hand','HD03-007'),'line',2);
  pk=await picks(); s=await S();
  const pm=await p.evaluate(()=>document.getElementById('pickmsg').textContent);
  ok(pk.length===2 && pk.includes(s.players[0].line[0][0].uid) && pk.includes(s.players[0].line[2][0].uid) && !pk.includes(s.players[0].line[1][0].uid) && pm.includes('種族に「ギャング」を含む'),
     'HD03-007: 種族に「ギャング」を含むホロビト（配管工アゲルとクラゲ火・武牙奪自身）だけを候補にし、ライガ・ファミリー（雷獣 レオ）は出さない '+JSON.stringify(pm));
  await tap(s.players[0].line[0][0].uid);
  ok((await opts()).some(t=>t==='与える'),'HD03-007: 「与えてもよい」なので、与えるか聞く');
  await choose('与える');
  s=await S();
  ok(s.players[0].line[0][0].turned && s.players[0].deck.length===7,'HD03-007: 与えたら2枚引く（ダウンした 配管工アゲルとクラゲ火 の1枚と合わせて3枚）');
  await setup({hand:['HD03-007'], line:[['HD03-002']]});
  await moveTo(await inZone(0,'hand','HD03-007'),'line',1);
  await tap(await top(0,0)); await choose('与えない');
  s=await S();
  ok(!s.players[0].line[0][0].turned && s.players[0].deck.length===10,'HD03-007: 与えなければ、引かない');

  // HD03-011 盟撃！ ヤソ: 出たとき、自分のギャングのホロビトを1体選び、1ダメージを与えてもよい。そうしたなら、自分の青のエナを1枚選び、未使用にする
  await setup({hand:['HD03-011'], line:[['HD03-002']], ena:[{k:'HB01-074',turned:true},{k:'HD01-001',turned:true}]});
  await moveTo(await inZone(0,'hand','HD03-011'),'line',1);
  await tap(await top(0,0)); await choose('与える');
  pk=await picks(); s=await S();
  ok(pk.length===1 && pk[0]===s.players[0].ena[0].uid,'HD03-011: 与えたら、自分の青のエナだけを候補に出す');
  await tap(pk[0]);
  s=await S();
  ok(!s.players[0].ena[0].turned && s.players[0].ena[1].turned,'HD03-011: 選んだ青のエナを未使用にする');
  // ギャングのホロビトが自分（盟撃！ ヤソ）だけなら、候補は自分だけ
  await setup({hand:['HD03-011'], line:[['HB01-001']]});
  await moveTo(await inZone(0,'hand','HD03-011'),'line',1);
  pk=await picks(); s=await S();
  ok(pk.length===1 && pk[0]===s.players[0].line[1][0].uid,'HD03-011: 雷獣 レオ（ライガ・ファミリー）は候補に出さない');
  await close();

  // HD03-012 濡合 クラアゲル: ダウンしたとき、手札からワザを1枚選び、捨ててもよい。そうしたなら、自分の青のエナを2枚選び、未使用にする
  await setup({line:[['HD03-012']], hand:['HB01-076','HD01-001'], ena:[{k:'HB01-074',turned:true},{k:'HB01-074',turned:true},{k:'HD01-001',turned:true}]});
  await tap(await top(0,0)); await fxbtn('ダウンしたとき');
  pk=await picks(); s=await S();
  ok(pk.length===1 && pk[0]===s.players[0].hand[0].uid,'HD03-012: 手札のワザだけを候補に出す（コストの指定はない）');
  await tap(pk[0]);
  pk=await picks(); s=await S();
  ok(s.players[0].grave.some(c=>c.key==='HB01-076') && pk.length===2,'HD03-012: 捨てたら、自分の青のエナを選ばせる（青だけ）');
  await tap(pk[0]); pk=await picks(); await tap(pk[0]);
  s=await S();
  ok(s.players[0].ena.filter(c=>c.key==='HB01-074').every(c=>!c.turned) && s.players[0].ena.find(c=>c.key==='HD01-001').turned,'HD03-012: 青のエナ2枚を未使用にする');
  await close();

  // HD03-010 忍蛇ツチノコちゃん: 破壊されたとき、このカードを墓地に置くかわりに自分のエナゾーンに使用済みで置く
  await setup({line:[[{k:'HD03-010',turned:true}]], heart:H5},{line:[['HB01-033']], heart:H5});
  await battle();
  s=await S();
  ok(s.players[0].ena.some(c=>c.key==='HD03-010' && c.turned) && !s.players[0].grave.some(c=>c.key==='HD03-010'),'HD03-010: ダウン中に負けて破壊されると、墓地ではなくエナに使用済みで置く');

  // HD03-014 怨ステージ！ ガシャ&鬼灯: エナ詠み⑦ … バトルが始まったとき、山札の一番上のカードをエナゾーンに未使用で置く
  await setup({line:[['HD03-014']], ena:[B(),B(),B(),B(),B(),B(),B()], heart:H5},{line:[['HB01-001']], heart:H5});
  ok((await badges(0,0)).includes('エナ詠み'),'HD03-014: 青のエナが7枚 → エナ詠みの印');
  await battle();
  s=await S();
  ok(s.players[0].ena.length===8 && !s.players[0].ena[7].turned && (await log()).includes('エナに未使用（縦向き）で置いた'),'HD03-014: バトルが始まったとき、山札の一番上をエナに未使用で置く');
  await setup({line:[['HD03-014']], ena:[B(),B(),B(),B(),B(),B()], heart:H5},{line:[['HB01-001']], heart:H5});
  await battle();
  ok((await S()).players[0].ena.length===6,'HD03-014: 青のエナが6枚なら、エナ詠みを満たさず置かない');

  // ===== スタートデッキ 八十雲（青）の新規ワザ（2026-12-05 受領）=====
  // バトルでワザを使う（支払いの確認と、そのあとのパスは進める）
  const useW=async name=>{
    await choose(name);
    for(let i=0;i<4 && (await opts()).some(t=>t.includes('支払')||t.includes('払う'));i++) await choose((await opts()).find(t=>t.includes('支払')||t.includes('払う')));
  };
  const passAll=async()=>{ for(let i=0;i<4 && (await opts()).some(t=>t.startsWith('パス'));i++) await choose((await opts()).find(t=>t.startsWith('パス'))); };
  // HD03-008 呪わば地獄まで: 能力なし。ワザのパワー +5000
  await setup({hand:['HD03-008'], line:[['HD03-002']], ena:[B(),B()], heart:H5},{line:[['HB01-033']], heart:H5});
  await battle(); await useW('呪わば地獄まで'); await passAll();
  ok((await log()).includes('自分 7000'),'HD03-008: 能力はなく、ワザのパワー +5000 だけを足す（2000 → 7000）');

  // HD03-013 四肢身中の蜘蛛: 共鳴：スパイダー … このバトルが終わったとき、このラウンド中に自分のホロビトが破壊されているなら、このカードを自分のエナに使用済みで置く
  await setup({hand:['HD03-013'], line:[['HD03-003']], ena:[B()], heart:H5},{line:[['HB01-001']], heart:H5});
  await p.evaluate(()=>{ state.lostThisRound={r:state.round,p:[true,false]}; });
  await battle(); await useW('四肢身中の蜘蛛'); await passAll(); await settle();
  s=await S();
  ok(s.players[0].ena.some(c=>c.key==='HD03-013' && c.turned) && !s.players[0].grave.some(c=>c.key==='HD03-013'),
     'HD03-013: スパイダーが使い、このラウンドに自分のホロビトが破壊されていれば、バトルが終わったときエナに使用済みで置く（墓地へは行かない）');
  await setup({hand:['HD03-013'], line:[['HD03-003']], ena:[B()], heart:H5},{line:[['HB01-001']], heart:H5});
  await battle(); await useW('四肢身中の蜘蛛'); await passAll(); await settle();
  s=await S();
  ok(s.players[0].grave.some(c=>c.key==='HD03-013') && !s.players[0].ena.some(c=>c.key==='HD03-013'),'HD03-013: このラウンドに自分のホロビトが破壊されていなければ、いつもどおり墓地へ');
  await setup({hand:['HD03-013'], line:[['HD03-002']], ena:[B()], heart:H5},{line:[['HB01-001']], heart:H5});
  await p.evaluate(()=>{ state.lostThisRound={r:state.round,p:[true,false]}; });
  await battle(); await useW('四肢身中の蜘蛛'); await passAll(); await settle();
  ok((await S()).players[0].grave.some(c=>c.key==='HD03-013'),'HD03-013: スパイダーでないホロビト（ウラロジ・ギャング）が使うと共鳴しないので、墓地へ');
  // 破壊を覚える: やそ邪のダメージでダウン中の自分のホロビトを破壊すると、このラウンドに破壊されたと記録される
  await setup({hand:['HD03-003'], line:[[{k:'HB01-001',turned:true}]]});
  await moveTo(await inZone(0,'hand','HD03-003'),'line',1);
  await tap(await top(0,0));
  ok(await p.evaluate(()=>state.lostThisRound && state.lostThisRound.r===state.round && state.lostThisRound.p[0]===true && state.lostThisRound.p[1]===false),
     'HD03-013 のために、このラウンドに自分のホロビトが破壊されたことを覚える');

  // HD03-016 透骨トリック 360: 使ったとき、自分のエナを1枚選び、手札に戻してもよい。そうしたなら、手札からカードを1枚選び、自分のエナに使用済みで置く
  await setup({hand:['HD03-016','HD02-008'], line:[['HD03-002']], ena:[B(),B()], heart:H5},{line:[['HB01-033']], heart:H5});
  await battle(); await useW('透骨トリック');
  pk=await picks(); s=await S();
  ok(pk.length===2 && s.players[0].ena.every(c=>pk.includes(c.uid)),'HD03-016: 使ったとき、自分のエナを選ばせる');
  await tap(pk[0]);
  ok((await opts()).some(t=>t==='手札に戻す'),'HD03-016: 「戻してもよい」なので、戻すか聞く');
  await choose('手札に戻す');
  pk=await picks(); s=await S();
  const hk=s.players[0].hand.map(c=>c.key).sort().join();
  ok(hk==='HB01-074,HD02-008' && pk.length===2,'HD03-016: 戻したエナが手札に入り、手札からカードを選ばせる '+hk);
  const h8=s.players[0].hand.find(c=>c.key==='HD02-008').uid;
  await tap(h8);
  s=await S();
  ok(s.players[0].ena.some(c=>c.key==='HD02-008' && c.turned) && s.players[0].ena.length===2 && s.players[0].hand.map(c=>c.key).join()==='HB01-074','HD03-016: 選んだ手札をエナに使用済みで置く');
  await passAll(); await settle();

  // HD03-009 儂が鯛を釣る: エナ詠み③（青）… このバトルが終わったとき、自分のエナを2枚選ぶ。それを未使用にする
  await setup({hand:['HD03-009'], line:[['HD03-002']], ena:[B(),B(),B()], heart:H5},{line:[['HB01-001']], heart:H5});
  await battle(); await useW('儂が鯛を釣る'); await passAll(); await settle();
  pk=await picks(); s=await S();
  ok(pk.length===3 && s.players[0].ena.filter(c=>c.turned).length===2,'HD03-009: 青のエナが3枚あり、バトルが終わったとき、自分のエナを選ばせる（使ったワザの「このバトルが終わったとき」も発動する）');
  const tk=s.players[0].ena.filter(c=>c.turned).map(c=>c.uid);
  await tap(tk[0]); await tap(tk[1]); await settle();
  s=await S();
  ok(s.players[0].ena.every(c=>!c.turned) && s.players[0].grave.some(c=>c.key==='HD03-009'),'HD03-009: 選んだ2枚を未使用にし、そのあとワザは墓地へ');

  // HB01-099 滅獣 ガシャドクロ: バトルが終わったとき、エナを全て未使用にし、その後4枚選んで使用済みにする
  await setup({line:[['HB01-099']], ena:[{k:B(),turned:true},{k:B(),turned:true},{k:B(),turned:true},{k:B(),turned:true},{k:B(),turned:true},{k:B(),turned:true}]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  for(let i=0;i<4;i++){ pk=await picks(); ok(pk.length===6-i,'HB01-099: '+(i+1)+'枚目を選ばせる（残り '+(6-i)+' 枚から）'); await tap(pk[0]); }
  s=await S();
  ok(s.players[0].ena.filter(c=>c.turned).length===4 && s.players[0].ena.filter(c=>!c.turned).length===2,
     'HB01-099: 全て未使用にしたあと、選んだ4枚が使用済みに戻る');
  await close();

  // ===== 第9便（PR 系。PR-002〜PR-037）=====

  // PR-004 弾田ダンクとバケゾウリ: 破壊されたとき、カードを1枚引く（第8便で足した「破壊されたとき」を使う）
  await setup({line:[[{k:'PR-004',turned:true}]], heart:H5},{line:[['HB01-001']], heart:H5});
  await battle();
  ok((await hand(0))===1 && (await S()).players[0].grave.some(c=>c.key==='PR-004'),'PR-004: ダウン中に負けて破壊され、カードを1枚引く');
  await close();

  // PR-005 運命の出会い レオとジン: このホロビトにブーストを使ったとき、カードを1枚引く
  await setup({hand:['HD01-001'], line:[['PR-005']], ena:[R(),R()], heart:H5},{line:[['HB01-001']], heart:H5});
  await battle(); await choose('ブースト');
  ok((await log()).includes('ブーストを使った'),'PR-005: ブーストを使ったときの効果が発動する');
  s=await S();
  ok(s.players[0].hand.length===1,'PR-005: カードを1枚引く（使ったブーストは手札から出ている）');
  await close();

  // PR-006 お出迎え 七尾とヒナタ: バトルに負けてもダメージを受けない（自分のハートは受ける）
  await setup({line:[['PR-006']], heart:H5},{line:[['HB01-001']], heart:H5});
  await battle();
  s=await S();
  ok(!s.players[0].line[0][0].turned && (await log()).includes('負けてもダメージを受けない'),'PR-006: 負けてもダウンしない');
  ok(s.players[0].heart.some(c=>c.turned),'PR-006: 自分のハートはダメージを受ける（印字の注記）');
  await close();

  // PR-031 送り犬 クロシバ: このホロビトのバトル中、正面のホロビトはブーストを使えない
  await setup({hand:['HD01-001'], line:[['HB01-001']], ena:[R(),R()], heart:H5},{line:[['PR-031']], heart:H5});
  await battle();
  ok(!(await opts()).some(t=>t.includes('ブースト')),'PR-031: 正面にいるとき、相手はブーストを選べない');
  await close();

  // PR-032 翅けげん: 出たとき、相手のホロビトのみがいるラインを1つ選び、移動してもよい
  await setup({line:[['PR-032']]},{line:[[],[B()],[B()]]});
  await tap(await top(0,0)); await fxbtn('出たとき');
  ok((await opts()).some(t=>t.includes('第2ライン')) && (await opts()).some(t=>t.includes('第3ライン')),'PR-032: 相手のホロビトのみがいるラインだけを候補に出す');
  await ans(0); await ans(0);
  ok((await S()).players[0].line[1].some(c=>c.key==='PR-032'),'PR-032: 選んだラインへ移動する');
  await close();

  // PR-033 一本ダタラ: 出たとき、各プレイヤーはハートを回復する
  await setup({line:[['PR-033']], heart:[{k:B(),up:false,turned:true}]},{heart:[{k:B(),up:false,turned:true}]});
  await tap(await top(0,0)); await fxbtn('出たとき');
  s=await S();
  ok(s.players[0].heart.every(c=>!c.turned) && s.players[1].heart.every(c=>!c.turned),'PR-033: 両方のプレイヤーのダウンしているハートが回復する');
  await close();

  // PR-034 童子危うきに近寄らず: 勝ったとき、正面のホロビトはこのラウンド中効果を失う
  await setup({hand:['PR-034'], line:[['HB01-083']], ena:[B(),B()], heart:H5},{line:[['HB01-073']], heart:H5});
  ok((await badges(1,0)).includes('ダブルダメージ'),'PR-034: 効果を失う前は、正面のダブルダメージの印が出ている');
  await battle(); await choose('童子危うきに近寄らず');
  ok((await log()).includes('効果を失う'),'PR-034: バトルに勝ったので、正面のホロビトがこのラウンド中 効果を失う');
  ok(!(await badges(1,0)).includes('ダブルダメージ'),'PR-034: 効果を失ったので、印が出なくなる');
  await close();

  // PR-010 弾合 ダンゾウ: このホロビトにはオーバービートできない（読点のない印字）
  await setup({line:[['PR-010']]});
  ok((await badges(0,0)).includes('オーバービートされない'),'PR-010: 読点のない印字でも「オーバービートされない」の印が出る');

  // PR-011 合身 レオジン: 自分のホロビトが4体以上いるなら +3000
  await setup({line:[['PR-011'],[R()],[R()],[R()]]});
  ok((await badges(0,0)).includes('+3000') && (await badges(0,0)).includes('ダブルダメージ'),'PR-011: 4体いるので +3000。「2ダメージ与える」の印字でもダブルダメージの印が出る');
  await setup({line:[['PR-011'],[R()]]});
  ok(!(await badges(0,0)).includes('+3000'),'PR-011: 2体では +3000 の印は出ない');

  // ---- 盤面の印だけで確かめるもの（文面は HB01 の同じ効果で確かめてある）----
  for(const [k,b] of [['PR-009','ダブルダメージ'],['PR-023','ダブルダメージ'],['PR-035','ダブルダメージ'],['PR-018','1バリア']]){
    await setup({line:[[k]]});
    ok((await badges(0,0)).includes(b),k+': '+b+' の印が出る');
  }
  // PR-025 合身 不死火翔: ダブルダメージ／下にカードが2枚以上あるなら +2000
  await setup({line:[[B(),B(),'PR-025']]});
  ok((await badges(0,0)).includes('+2000') && (await badges(0,0)).includes('ダブルダメージ'),'PR-025: 下に2枚あるので +2000。ダブルダメージの印も出る');
  await setup({line:[['PR-025']]});
  ok(!(await badges(0,0)).includes('+2000'),'PR-025: 下にカードがなければ +2000 の印は出ない');
  // PR-016 ソロキャンしなずいさま: ブーストを使っているなら パワーは+2000される
  await setup({line:[['PR-016']]});
  ok(!(await badges(0,0)).includes('+2000'),'PR-016: ブーストを使っていなければ印は出ない');
  // PR-028 ジンと奮雷するレオ: エナ詠み③（赤）→ ダウンしていないなら +3000
  await setup({line:[['PR-028']], ena:[R(),R(),R()]});
  ok((await badges(0,0)).includes('+3000'),'PR-028: 赤のエナが3枚でダウンしていない → +3000 の印が出る');
  await setup({line:[['PR-028']], ena:[R()]});
  ok(!(await badges(0,0)).includes('+3000'),'PR-028: 赤のエナが足りなければ印は出ない');
  // PR-030 義彦と正義の九郎坊: エナ詠み③（青）→ ワザを使っていれば +3000・ダブルダメージ
  await setup({line:[['PR-030']], ena:[B(),B(),B()]});
  ok(!(await badges(0,0)).includes('+3000'),'PR-030: ワザを使っていなければ印は出ない');

  // ---- 発動のきっかけを押して確かめるもの ----
  // PR-008 ベトベトくん / PR-022 やっほー！ イロハとジャンボ: バトルに勝ったとき1枚引く
  for(const k of ['PR-008','PR-022']){
    await setup({line:[[k]]});
    await tap(await top(0,0)); await fxbtn('バトルに勝ったとき');
    ok((await hand(0))===1,k+': バトルに勝ったとき → 1枚引く（正面にいなくても発動する）');
    await close();
  }
  // PR-015 炎の不死火 / PR-020 必然の出会い 不死火とショウ: オーバービートされるとき、ダウンしているなら1枚引く
  for(const k of ['PR-015','PR-020']){
    await setup({line:[[{k,turned:true}]]});
    await tap(await top(0,0)); await fxbtn('オーバービートされるとき');
    ok((await hand(0))===1,k+': ダウン中にオーバービートされる → 1枚引く');
    await close();
    await setup({line:[[k]]});
    await tap(await top(0,0)); await fxbtn('オーバービートされるとき');
    ok((await hand(0))===0,k+': ダウンしていなければ引かない');
    await close();
  }
  // PR-029 ショウと夜に翔ける不死火: エナ詠み③（緑）→ 出たとき、手札のコスト7以上を見せたら1枚引く
  await setup({line:[['PR-029']], hand:['HB01-064'], ena:['HB01-064','HB01-064','HB01-064']});
  await tap(await top(0,0)); await fxbtn('出たとき');
  pk=await picks();
  ok(pk.length===1,'PR-029: 手札のコスト7以上のホロビトだけを候補に出す');
  await tap(pk[0]);
  ok((await hand(0))===2,'PR-029: 見せたので1枚引く（見せたカードは手札に残る）');
  await close();
  // PR-036 おぼろ車: 出たとき、相手のホロビトを選び、正面と入れ替えてもよい
  await setup({line:[['PR-036']]},{line:[[R()],[R()]]});
  await tap(await top(0,0)); await fxbtn('出たとき');
  pk=await picks();
  ok(pk.length===2,'PR-036: 相手のホロビトを選ばせる');
  await tap(pk[1]); await ans(0);
  ok((await S()).players[1].line[0][0].uid!==undefined && (await log()).includes('入れ替え'),'PR-036: 正面のホロビトと入れ替える');
  await close();

  // ---- バトルで使うワザ ----
  // PR-012 快復祈願: 使ったとき、このホロビトを回復する
  await setup({hand:['PR-012'], line:[[{k:'HB01-001',turned:true}]], ena:[R()], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('快復祈願');
  ok(!(await S()).players[0].line[0][0].turned,'PR-012: 使ったとき、ダウンしていたホロビトが回復する');
  await close();
  // PR-014 雷風怒濤 / PR-027 長距離、葬！: 勝ったなら与えるダメージを+1する
  // PR-027 は緑のワザなので、エナも緑（HB01-061）にする
  for(const [k,nm2,col] of [['PR-014','雷風怒濤',R()],['PR-027','長距離','HB01-061']]){
    await setup({hand:[k], line:[['HB01-064']], ena:[col,col,col], heart:H5},{line:[['HD01-001']], heart:H5});
    await battle(); await choose(nm2);
    ok(!(await q()).includes('+1 しますか') && ((await log()).includes('受けるダメージ：3')||(await log()).includes('受けるダメージ：2')),k+': 勝ったので、聞かずにダメージが+1される（依頼者の判断）');
    await close();
  }
  // PR-037 以心電心: 共鳴：ライガ → 使ったとき1枚引く／このワザのパワーを+1000する
  await setup({hand:['PR-037'], line:[['HB01-001']], ena:[R()], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await choose('以心電心');
  ok((await hand(0))===1 && (await log()).includes('自分 7000'),'PR-037: 共鳴（ライガ）を満たし、1枚引いて 4000＋2000＋1000 ＝ 7000');
  await close();

  // ---- PR-038 紅合身 レオジン ----
  // 「ファミリーのホロビト」は、種族に「ファミリー」を含むホロビト（依頼者の判断 2026-12-11。rules_guess.md A-25）
  // 自分のラインに他のホロビトがいなければ +2000 しない
  await setup({line:[['PR-038']], hand:['HB01-001','HD02-001','HB01-061'], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle();
  ok((await log()).includes('自分 5000'),'PR-038: 自分のラインに他のホロビトがいないので +2000 しない（聞かない）');
  // 勝ったとき: 手札のコスト2以下の、種族に「ファミリー」を含むホロビトだけを光らせる
  pk=await picks();
  const msg038=await p.textContent('#pickmsg');
  ok(pk.length===1 && pk[0]===(await S()).players[0].hand.find(c=>c.key==='HB01-001').uid && msg038.includes('種族に「ファミリー」を含む'),
     'PR-038: 勝ったとき、コスト2以下のファミリーのホロビト（雷獣 レオ）だけを光らせる（スザク・ブラッドのしなずいさまは出さない）');
  await tap(pk[0]);
  s=await S();
  ok(s.players[0].line[1].length===1 && s.players[0].line[1][0].key==='HB01-001' && !s.players[0].ena.length,'PR-038: 選んだホロビトが第2ラインに出る（コストは支払わない）');
  await close();
  // 自分のラインにファミリーの他のホロビトがいれば、聞かずに 5000＋2000＝7000
  await setup({line:[['PR-038'],['HB01-001']], hand:['HD01-001'], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle();
  ok((await log()).includes('自分 7000') && !(await q()).includes('満たしているとして'),'PR-038: 自分のラインに他のファミリーのホロビト（雷獣 レオ）がいるので、聞かずに +2000（7000）');
  await p.click('#pickCancel'); await wait(460);
  ok((await log()).includes('出さなかった'),'PR-038: 手札から出すのはやめられる（任意）');
  await close();
  // 他のホロビトがスザク・ブラッドだけなら +2000 しない
  await setup({line:[['PR-038'],['HD02-001']], heart:H5},{line:[['HD01-001']], heart:H5});
  await battle();
  ok((await log()).includes('自分 5000'),'PR-038: 他のホロビトがスザク・ブラッド（しなずいさま）だけなら +2000 しない');
  await close();

  // ---- HB02-033 雷雷双重 レオジン（拡張パック第二弾、2026-12-07 受領）----
  // トリプルダメージ（バトルに勝ったなら、相手プレイヤーに1ではなく3ダメージを与える）／このホロビトにはオーバービートできない
  await setup({line:[['HB02-033']], heart:H5},{line:[['HD01-001']], heart:H5});
  ok((await badges(0,0)).includes('トリプルダメージ') && (await badges(0,0)).includes('オーバービートされない'),'HB02-033: 「トリプルダメージ」「オーバービートされない」の印が出る');
  ok(await p.evaluate(()=>{ const st=state.players[0].line[0]; return aiDD(st[st.length-1]); })===3,'HB02-033: AI の見積もりでも、勝ったときに与えるダメージを3として数える');
  // 3ダメージ目の前にハートが破壊されてチェック処理の質問が出るが、ここではダメージの値だけを見る（次の setup で片付く）
  await battle();
  let L33=await log();
  ok(L33.includes('自分 12000') && L33.includes('受けるダメージ：3') && L33.includes('トリプルダメージ 3'),'HB02-033: 勝つと相手プレイヤーに3ダメージ（1ではなく3）');

  // HB02-032 幻陽合身 ナナヒナ: このホロビトの両隣のラインのホロビトは以下の効果を得る。・パワーを+3000する。・バトルに勝ったなら、相手プレイヤーに与えるダメージを+1する。
  // 両隣は自分のライン（どちらのプレイヤーのホロビトかは書かれていない。総合ルール 8.2.1）
  await setup({line:[['HB01-001'],['HB02-032'],['HD01-001']], heart:H5},{line:[['HD02-003'],['HB01-001']], heart:H5});
  ok((await badges(0,0)).includes('パワー+3000') && (await badges(0,2)).includes('パワー+3000') && !(await badges(0,1)).includes('パワー+3000'),'HB02-032: 両隣（第1・第3ライン）のホロビトに「パワー+3000」の印。ナナヒナ自身には付かない');
  ok((await badges(0,0)).includes('勝てばダメージ+1') && !(await badges(1,0)).includes('パワー+3000') && !(await badges(1,1)).includes('パワー+3000'),'HB02-032: 「勝てばダメージ+1」の印。相手のホロビトには付かない');
  ok(await p.evaluate(()=>aiDD(state.players[0].line[0][0]))===2,'HB02-032: AI の見積もりでも、両隣のホロビトが勝ったときのダメージを 1+1 として数える');
  await battle();
  let L32=await log();
  ok(L32.includes('自分 7000') && L32.includes('受けるダメージ：2') && L32.includes('幻陽合身 ナナヒナ」の効果 +1'),'HB02-032: 雷獣 レオ 4000+3000=7000 で つくものジャンボ 4000 に勝ち、相手プレイヤーに 1+1=2 ダメージ '+JSON.stringify(L32.slice(-400)));
  // 相手のナナヒナは、自分のホロビトのパワーを上げない
  await setup({line:[['HB01-001']], heart:H5},{line:[['HD02-003'],['HB02-032']], heart:H5});
  ok(!(await badges(0,0)).includes('パワー+3000') && (await badges(1,0)).includes('パワー+3000'),'HB02-032: 相手のナナヒナは、相手の第1ラインのホロビトにだけ効く');

  // ダブルオーバービート（総合ルール Ver.26.12.15 9.13・公式Xの よくある質問④。色の条件だけは依頼者の判断 → rules_guess.md B-4）
  // 2体のコストの合計が未満・支払いは差・どちらのラインに出すか、どちらを上に重ねるかを選ぶ・選ばなかったラインは空く
  const R6=['HD01-001','HD01-001','HD01-001','HD01-001','HD01-001','HD01-001'];
  await setup({hand:['HB02-033'], line:[[{k:'HB01-001',turned:true}],[{k:'HD02-009',turned:true}],['HD01-005'],['HD02-001']], ena:R6, heart:H5},{heart:H5});
  await tap(await inZone(0,'hand','HB02-033'));
  const dob=await p.evaluate(()=>[...document.querySelectorAll('#sheet button[data-dob]')].map(b=>({i:b.dataset.dob,dis:b.disabled,t:b.textContent})));
  ok(dob.length===4 && !dob[0].dis && dob[0].t.includes('エナ 6') && !dob[1].dis && dob[3].dis,'HB02-033: 手札のメニューに、隣り合うラインの組ごとのダブルオーバービートのボタンが出る（2体のコストの合計 2＋2 → エナ 6。片方が空の組は押せない） '+JSON.stringify(dob));
  await click('button[data-dob="0"]');
  ok((await q()).includes('ダブルオーバービート') && (await q()).includes('10 − 「雷獣 レオ」のコスト 2 − 「すやすやジャンボ」のコスト 2 ＝ 6'),'HB02-033: 支払う枚数は 10 −（2体のコストの合計）');
  await ans(0); await wait(300);
  const o33=await opts();
  ok(o33.length>=4 && o33[0].includes('第1ラインに出す') && o33[3].includes('第2ラインに出す'),'HB02-033: 支払ったら、どちらのラインに出すか・どちらを上に重ねるかを選ばせる（4通り） '+JSON.stringify(o33));
  await ans(3); await wait(300);
  s=await S();
  const L0=s.players[0].line.map(st=>st.map(c=>c.key).join('>'));
  ok(L0[0]==='' && L0[1]==='HD02-009>HB01-001>HB02-033' && L0[2]==='HD01-005' && L0[3]==='HD02-001','HB02-033: 第2ラインに出し、第1ラインの束（雷獣 レオ）を上に重ねる。第1ラインは空き、後ろのラインは詰めない '+JSON.stringify(L0));
  ok(s.players[0].ena.every(e=>e.turned) && !s.players[0].hand.some(c=>c.key==='HB02-033'),'HB02-033: エナ6枚を使用済みにして出す');
  ok(!s.players[0].line[1][0].turned && !s.players[0].line[1][1].turned,'HB02-033: 重ねられた2体とも、ダウン状態を解除する（オーバービートされたものとして扱う）');
  ok(s.players[0].hand.length===1 && (await log()).includes('すやすやジャンボ'),'HB02-033: 重ねられたもう1体（すやすやジャンボ）の「オーバービートされるとき」も発動する（ダウンしていたので1枚引く）');
  await close();
  // ダブルオーバービートで出たラウンド中、自分の他のホロビトのうち、種族に「ファミリー」を含むものはダブルダメージを得る
  ok((await badges(0,1)).includes('ダブルオーバービートで出た'),'HB02-033: ダブルオーバービートで出た印');
  ok((await badges(0,2)).includes('ダブルダメージ') && !(await badges(0,3)).includes('ダブルダメージ'),'HB02-033: フウガ・ファミリーのホロビトはダブルダメージを得る。スザク・ブラッドは得ない');
  ok(await p.evaluate(()=>aiDD(state.players[0].line[2][0]))===2,'HB02-033: 得たダブルダメージは、バトルのダメージの計算でも数える');
  await p.evaluate(()=>{ state.round++; render(); });
  ok(!(await badges(0,2)).includes('ダブルダメージ') && !(await badges(0,1)).includes('ダブルオーバービートで出た'),'HB02-033: 次のラウンドには得ていない');
  // トリガーなどの効果でオーバービートさせるときも、通常かダブルかを選べる。ダブルでもコストは支払わない（よくある質問④）
  await setup({hand:['HB02-033'], line:[['HB01-001'],['HD01-001']], ena:[{k:'HD01-001',turned:true}]});
  await p.evaluate(()=>{ pickOver(0, state.players[0].hand[0], function(){}, function(){ window.__pod=1; }); });
  await wait(300);
  const oT=await opts();
  ok(oT[0].includes('通常のオーバービート') && oT[1].includes('ダブルオーバービート'),'HB02-033: 効果でオーバービートさせるときは、通常かダブルかを選ばせる '+JSON.stringify(oT));
  await ans(1); await wait(300); await ans(0); await wait(400);
  s=await S();
  ok(s.players[0].line[0].map(c=>c.key).join('>')==='HD01-001>HB01-001>HB02-033' && !s.players[0].line[1].length && s.players[0].ena[0].turned,'HB02-033: ダブルオーバービートで出る（2体を重ね、コストは支払わない。エナはそのまま）');
  await close();
  // 出せない組: 合計がコスト未満でない（7＋3＝10）／オーバービートできないホロビト（弾合 ダンゾウ）
  await setup({hand:['HB02-033'], line:[['HD01-017'],['HD01-005'],['PR-010']], ena:R6, heart:H5},{heart:H5});
  await tap(await inZone(0,'hand','HB02-033'));
  const dob2=await p.evaluate(()=>[...document.querySelectorAll('#sheet button[data-dob]')].map(b=>b.disabled));
  const why2=await sheet();
  ok(dob2[0] && dob2[1] && why2.includes('コスト 10 未満でないと出せません') && why2.includes('弾合 ダンゾウ」には、オーバービートできません'),'HB02-033: 2体のコストの合計が10以上の組と、オーバービートできないホロビトがいる組は押せない');
  await close();
  // 手札にあるふつうのホロビトには、ダブルオーバービートのボタンは出ない
  await setup({hand:['HD01-017'], line:[['HB01-001'],['HD01-001']], ena:R6, heart:H5},{heart:H5});
  await tap(await inZone(0,'hand','HD01-017'));
  ok(!(await p.$('#sheet button[data-dob]')),'ダブルオーバービートを持たないカードには、ボタンを出さない');
  await close();

  // ===== 拡張パック第二弾の新規カード（2026-12-11 受領）=====
  // HB02-021 術師 ニャンタスティック: 出たとき、自分のエナを1枚選ぶ。それがコスト2以下の赤のホロビトなら、新しいラインに出す。そうでないなら墓地に置く
  await setup({hand:['HB02-021'], ena:['HB01-001','HD01-017']});
  await moveTo(await inZone(0,'hand','HB02-021'),'line',0);
  pk=await picks(); s=await S();
  ok(pk.length===2 && s.players[0].ena.every(c=>pk.includes(c.uid)),'HB02-021: 出たとき、自分のエナ（使用済み・未使用を問わず）を選ばせる');
  await tap(s.players[0].ena.find(c=>c.key==='HB01-001').uid);
  s=await S();
  ok(s.players[0].line[1].length===1 && s.players[0].line[1][0].key==='HB01-001' && s.players[0].ena.length===1,'HB02-021: コスト2以下の赤のホロビト（雷獣 レオ）なら、新しいライン（第2ライン）に出す');
  await close();
  await setup({hand:['HB02-021'], ena:['HB01-001','HD01-017']});
  await moveTo(await inZone(0,'hand','HB02-021'),'line',0);
  s=await S(); await tap(s.players[0].ena.find(c=>c.key==='HD01-017').uid);
  s=await S();
  ok(s.players[0].grave.some(c=>c.key==='HD01-017') && !s.players[0].line[1].length,'HB02-021: そうでないなら（コスト7）墓地に置く');
  await close();
  await setup({hand:['HB02-021'], ena:['HB01-001'], line:[[],['HD01-001'],['HD01-001'],['HD01-001'],['HD01-001']]});
  await moveTo(await inZone(0,'hand','HB02-021'),'line',0);
  s=await S(); await tap(s.players[0].ena[0].uid);
  s=await S();
  ok(s.players[0].ena.length===1 && s.players[0].ena[0].key==='HB01-001' && !s.players[0].grave.length && (await log()).includes('かわりに何もしない'),'HB02-021: 空いているラインがないなら、かわりに何もしない（エナに残る。墓地にも置かない）');
  await close();

  // HB02-022 レオ〜閃光〜: 出たとき、第2〜5ラインにいるなら、手札からコスト2以下のホロビトを1体選び、新しいラインに出してもよい
  await setup({hand:['HB02-022','HD01-001','HD01-017'], line:[['HB01-001']]});
  await moveTo(await inZone(0,'hand','HB02-022'),'line',1);
  pk=await picks(); s=await S();
  ok(pk.length===1 && pk[0]===s.players[0].hand.find(c=>c.key==='HD01-001').uid,'HB02-022: 第2ラインに出たとき、手札のコスト2以下のホロビト（レオまる）だけを候補に出す');
  await tap(pk[0]);
  s=await S();
  ok(s.players[0].line[2].length===1 && s.players[0].line[2][0].key==='HD01-001' && !s.players[0].ena.length,'HB02-022: 選んだホロビトを新しいライン（第3ライン）に出す（コストは支払わない）');
  await close();
  await setup({hand:['HB02-022','HD01-001']});
  await moveTo(await inZone(0,'hand','HB02-022'),'line',0);
  ok((await picks()).length===0 && (await S()).players[0].hand.length===1,'HB02-022: 第1ラインに出たときは発動しない');
  await close();

  // HB02-024 雷獣兄者: 自分が召喚フェイズを終えたとき、自分のファミリーのホロビトが3体以上ラインに出ているなら、自分の赤のエナを2枚選び、未使用にする
  // 「ファミリーのホロビト」は、種族に「ファミリー」を含むホロビト（依頼者の判断 2026-12-11）
  await setup({line:[['HB02-024'],['HB01-001'],['HD01-005']], ena:[{k:'HD01-001',turned:true},{k:'HD01-001',turned:true},{k:'HD02-001',turned:true}]});
  await p.evaluate(()=>{ state.phase=0; state.first=0; render(); });
  await p.click('#btnPhase'); await wait(600);
  pk=await picks(); s=await S();
  ok(pk.length===2 && pk.every(u=>s.players[0].ena.find(c=>c.uid===u).key==='HD01-001'),'HB02-024: ライガ・ファミリー2体＋フウガ・ファミリー1体＝3体 → 赤のエナだけを候補に出す');
  await tap(pk[0]); await tap(pk[1]);
  s=await S();
  ok(s.players[0].ena.filter(c=>c.key==='HD01-001').every(c=>!c.turned) && s.players[0].ena.find(c=>c.key==='HD02-001').turned,'HB02-024: 選んだ赤のエナ2枚を未使用にする（緑は使用済みのまま）');
  await close();
  await setup({line:[['HB02-024'],['HB01-001'],['HD02-001']], ena:[{k:'HD01-001',turned:true},{k:'HD01-001',turned:true}]});
  await p.evaluate(()=>{ state.phase=0; state.first=0; render(); });
  await p.click('#btnPhase'); await wait(600);
  ok((await picks()).length===0 && (await S()).players[0].ena.every(c=>c.turned),'HB02-024: スザク・ブラッド（しなずいさま）は数えない → 2体なので発動しない');
  await close();

  // HB02-055 滅師範 黒雲斎と陰摩羅鬼: 1バリア／エナ詠み③（緑）: 自分の第1ラインにいる他のホロビトがバトルに勝ったなら、そのホロビトが相手プレイヤーに与えるダメージを+1する
  // 第1ラインは雷獣 レオ（4000）対 しなずいさま（2000）で勝つ。第2ラインの黒雲斎は相手がいないので不戦勝（自分自身には +1 しない）
  await setup({line:[['HB01-001'],['HB02-055']], ena:['HD02-001','HD02-001','HD02-001'], heart:H5},{line:[['HD02-001']], heart:H5});
  ok((await badges(0,1)).includes('1バリア') && (await badges(0,1)).includes('エナ詠み'),'HB02-055: 「1バリア」「エナ詠み」の印');
  await battle();
  let L55=await log();
  ok(L55.includes('受けるダメージ：2（基本 1・「滅師範 黒雲斎と陰摩羅鬼」の効果 +1）'),'HB02-055: 第1ラインの他のホロビト（雷獣 レオ）が勝つと、相手プレイヤーへのダメージが +1（1 → 2） '+L55.slice(0,400));
  await setup({line:[['HB01-001'],['HB02-055']], ena:['HD02-001','HD02-001'], heart:H5},{line:[['HD02-001']], heart:H5});
  await battle();
  ok((await log()).includes('受けるダメージ：1') && !(await log()).includes('黒雲斎と陰摩羅鬼」の効果'),'HB02-055: 緑のエナが2枚ならエナ詠みを満たさず、+1 しない');

  // HB02-059 熱闘観戦 不死火&ショウ: ダブルダメージ／バトルに勝ったとき、カードを1枚引き、相手は手札を1枚選んで捨てる
  await setup({line:[['HB02-059']]},{hand:['HD02-003','HD01-001']});
  ok((await badges(0,0)).includes('ダブルダメージ'),'HB02-059: ダブルダメージの印');
  await tap(await top(0,0)); await fxbtn('バトルに勝ったとき');
  pk=await picks(); s=await S();
  ok(s.players[0].hand.length===1 && pk.length===2 && s.players[1].hand.every(c=>pk.includes(c.uid)),'HB02-059: 勝ったとき、カードを1枚引き、相手の手札が光る（選ぶのは相手）');
  await tap(pk[0]);
  ok((await log()).includes('捨てた（墓地へ）') && (await S()).players[1].grave.some(c=>c.uid===pk[0]),'HB02-059: 相手が選んだカードを墓地へ捨てる');
  await close();

  // HB02-090 夕陽にほえろ 九郎坊: バトルが終わったとき、正面のホロビトのコストが8以下なら、このカードと正面のホロビトの一番上のカードを持ち主の手札に戻す
  await setup({line:[['HB02-090']], heart:H5},{line:[['HD01-005','HD01-001']], heart:H5});
  await battle();
  s=await S();
  ok(s.players[0].hand.some(c=>c.key==='HB02-090') && s.players[1].hand.some(c=>c.key==='HD01-001') && !s.players[0].line[0].length,'HB02-090: 正面（レオまる・コスト2）の一番上と自分を、それぞれの持ち主の手札に戻す');
  ok(s.players[1].line[0].length===1 && s.players[1].line[0][0].key==='HD01-005','HB02-090: 正面の束の下のカード（疾風のカマイチ）はラインに残る');
  ok(s.players[1].line[0][0].turned,'HB02-090: 残った疾風のカマイチは、戻したレオまる（負けてダウンしていた）の状態を引き継いでダウンのまま（総合ルール 9.10.3）');
  await close();
  await setup({line:[['HB02-090']], heart:H5},{line:[['HB01-061']], heart:H5});
  await battle(); await close();
  s=await S();
  ok(s.players[0].line[0].some(c=>c.key==='HB02-090') && !s.players[1].hand.length,'HB02-090: 正面のコストが10（8より大きい）なら戻さない');
  await close();

  // HB02-091 寒合 ブルブルズ: バトルが終わったとき、このバトルでワザを使っていたなら、自分の青のエナを2枚まで選び、未使用にする
  await setup({line:[[{k:'HB02-091',wazaUsed:[{uid:'W1',key:'HB01-076',mod:'+2000'}]}]], ena:[{k:'HB01-074',turned:true},{k:'HB01-074',turned:true},{k:'HB01-074',turned:true},{k:'HD01-001',turned:true}]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  pk=await picks(); s=await S();
  ok(pk.length===3 && (await p.textContent('#pickmsg')).includes('2枚まで'),'HB02-091: ワザを使っていたので、青のエナだけを候補にして「2枚まで」選ばせる');
  await tap(pk[0]);
  await p.click('#pickCancel'); await wait(460);
  s=await S();
  ok(s.players[0].ena.filter(c=>!c.turned).length===1 && (await log()).includes('ここまでで選ぶのを終えた'),'HB02-091: 1枚で終えることもできる（2枚まで）。選んだ1枚を未使用にする');
  await close();
  await setup({line:[[{k:'HB02-091',wazaUsed:[{uid:'W1',key:'HB01-076',mod:'+2000'}]}]], ena:[{k:'HB01-074',turned:true},{k:'HB01-074',turned:true},{k:'HB01-074',turned:true}]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  pk=await picks(); await tap(pk[0]); pk=await picks(); await tap(pk[0]);
  s=await S();
  ok(s.players[0].ena.filter(c=>!c.turned).length===2,'HB02-091: 2枚選ぶと、そこで終わって2枚を未使用にする');
  await close();
  await setup({line:[['HB02-091']], ena:[{k:'HB01-074',turned:true}]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  ok((await picks()).length===0 && (await S()).players[0].ena[0].turned,'HB02-091: ワザを使っていなければ発動しない');
  await close();

  // HB02-093 山岳合 カッパクライム: ダブルダメージ／バトルに勝ったとき、自分にダウンしているハートがあるなら、このホロビトと自分のハートを回復する
  await setup({line:[[{k:'HB02-093',turned:true}]], heart:[{k:'HD01-001',turned:true},{k:'HD01-001',turned:true},'HD01-001']});
  ok((await badges(0,0)).includes('ダブルダメージ'),'HB02-093: ダブルダメージの印');
  await tap(await top(0,0)); await fxbtn('バトルに勝ったとき');
  s=await S();
  ok(!s.players[0].line[0][0].turned && s.players[0].heart.every(c=>!c.turned),'HB02-093: このホロビトと、自分のダウンしているハート（2枚）を回復する');
  await close();
  await setup({line:[[{k:'HB02-093',turned:true}]], heart:['HD01-001']});
  await tap(await top(0,0)); await fxbtn('バトルに勝ったとき');
  ok((await S()).players[0].line[0][0].turned && (await log()).includes('満たさない'),'HB02-093: ダウンしているハートがなければ発動しない（このホロビトも回復しない）');
  await close();

  // HB02-028 合術 電撃決魂: 使ったとき、自分は手札をすべて捨てる／エナ詠み⑤（赤）: このワザのパワーを+2000する
  await setup({hand:['HB02-028','HD01-001','HD02-001'], line:[['HB01-001']], ena:[R(),R(),R(),R(),R()], heart:H5},{line:[['HD01-017']], heart:H5});
  await battle();
  await choose('電撃決魂');
  s=await S(); let L28=await log();
  ok(!s.players[0].hand.length && s.players[0].grave.some(c=>c.key==='HD01-001') && s.players[0].grave.some(c=>c.key==='HD02-001'),'HB02-028: 使ったとき、手札（2枚）をすべて捨てる（墓地へ）');
  ok(L28.includes('自分 10000'),'HB02-028: 赤のエナ5枚 → エナ詠み⑤を満たし、4000＋4000＋2000＝10000 '+L28.slice(-300));
  await setup({hand:['HB02-028'], line:[['HB01-001']], ena:[R(),R(),R(),R()], heart:H5},{line:[['HD01-017']], heart:H5});
  await battle();
  await choose('電撃決魂');
  ok((await log()).includes('自分 8000'),'HB02-028: 赤のエナ4枚ならエナ詠みを満たさず、4000＋4000＝8000');

  // HB02-029 合術 無傷息災: 共鳴：マボロシ。使ったとき、自分のホロビト1体を選び、そのホロビトと自分のハートを回復する。その後、自分の赤のエナを1枚選び、未使用に戻す
  await setup({hand:['HB02-029'], line:[['HB01-031'],[{k:'HB01-001',turned:true}]], ena:[R(),R(),R()], heart:[{k:'HD01-001',up:false,turned:true},{k:'HD01-001',up:false}]},{line:[['HD01-001']], heart:H5});
  await battle();
  await choose('無傷息災');
  pk=await picks(); s=await S();
  ok(pk.length===2 && !(await q()).includes('種族'),'HB02-029: 妖狐 七尾（マボロシ・コミューン）が使ったので共鳴を満たし、自分のホロビトを選ばせる');
  await tap(s.players[0].line[1][0].uid);
  s=await S();
  ok(!s.players[0].line[1][0].turned && s.players[0].heart.every(c=>!c.turned),'HB02-029: 選んだホロビト（ダウンしていた雷獣 レオ）と、自分のダウンしているハートを回復する');
  pk=await picks();
  ok(pk.length===3,'HB02-029: その後、自分の赤のエナを選ばせる');
  await tap(pk.find(u=>s.players[0].ena.find(c=>c.uid===u).turned));
  s=await S();
  ok(s.players[0].ena.filter(c=>!c.turned).length===2,'HB02-029: 選んだ赤のエナ（使用済み）を未使用に戻す（支払った2枚のうち1枚が戻る）');
  await close();

  // HB02-054 炊飯奇メシタケラ: エナ詠み③（緑）: 出たとき、このホロビトの下にカードが1枚以上あるなら、カードを1枚引く
  const G3=['HD02-001','HD02-001','HD02-001'];
  await setup({hand:['HB02-054'], line:[['HD01-001']], ena:G3});
  await moveTo(await inZone(0,'hand','HB02-054'),'line',0);
  s=await S();
  ok(s.players[0].line[0].length===2 && s.players[0].hand.length===1 && s.players[0].deck.length===9,'HB02-054: オーバービートで出た（下にカードが1枚）→ 1枚引く');
  await close();
  await setup({hand:['HB02-054'], ena:G3});
  await moveTo(await inZone(0,'hand','HB02-054'),'line',0);
  ok((await S()).players[0].hand.length===0,'HB02-054: 下にカードがなければ引かない');
  await close();
  await setup({hand:['HB02-054'], line:[['HD01-001']], ena:['HD02-001','HD02-001']});
  await moveTo(await inZone(0,'hand','HB02-054'),'line',0);
  ok((await S()).players[0].hand.length===0,'HB02-054: 緑のエナが2枚ならエナ詠みを満たさず、引かない');
  await close();

  // HB02-057 投手 芝垣ナゲル: 召喚フェイズを終えたとき、このホロビトの下にあるカードの枚数が正面のホロビトより多いなら、相手プレイヤーに1ダメージ（トドメは刺せない）
  await setup({line:[['HD01-001','HB02-057']], heart:H5},{line:[['HD01-001']], heart:H5});
  await p.evaluate(()=>{ state.phase=0; state.first=0; render(); });
  await p.click('#btnPhase'); await wait(600);
  s=await S();
  ok(s.players[1].heart[4].turned,'HB02-057: 下のカード1枚 ＞ 正面の0枚 → 相手プレイヤーに1ダメージ（一番上のハートがダウン）');
  await close();
  await setup({line:[['HD01-001','HB02-057']], heart:H5},{line:[['HD01-001','HD01-001']], heart:H5});
  await p.evaluate(()=>{ state.phase=0; state.first=0; render(); });
  await p.click('#btnPhase'); await wait(600);
  ok((await S()).players[1].heart.every(c=>!c.turned),'HB02-057: 正面の下にも1枚あれば（同じ枚数）、ダメージを与えない');
  await close();

  // HB02-060 車合 オプティマンチュ: ダブルダメージ／バトルが終わったとき、このホロビトの下にあるカードを2枚選び、墓地に置いてもよい。そうしないなら、このホロビトに1ダメージ
  await setup({line:[['HD01-001','HD02-001','HB02-060']]});
  ok((await badges(0,0)).includes('ダブルダメージ'),'HB02-060: ダブルダメージの印');
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  ok((await q()).includes('墓地に置きますか'),'HB02-060: 下のカード2枚を墓地に置くか聞く（置かなくてもよい）');
  await ans(0);
  s=await S();
  ok(s.players[0].line[0].length===1 && s.players[0].grave.length===2 && !s.players[0].line[0][0].turned,'HB02-060: 置いたら、このホロビトにダメージは与えない');
  await close();
  await setup({line:[['HD01-001','HD02-001','HB02-060']]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  await ans(1);
  s=await S();
  ok(s.players[0].line[0].length===3 && s.players[0].line[0][2].turned,'HB02-060: 置かなければ、このホロビトに1ダメージ（ダウン）');
  await close();
  // 効果の処理中の質問: 「中断する」の代わりに「盤面を見る」。閉じて盤面を見たあと、上部の「質問に戻る」で同じ質問に戻る（依頼者の指示 2026-12-17）
  await setup({line:[['HD01-001','HD02-001','HB02-060']]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  let ob=await opts();
  ok(ob.includes('盤面を見る') && !ob.includes('中断する'),'効果の質問には「中断する」がなく、「盤面を見る」がある '+JSON.stringify(ob));
  await choose('盤面を見る');
  let pv=await p.evaluate(()=>({sheet:sheetWrap.classList.contains('on'), bar:document.getElementById('pickbar').className, btn:document.getElementById('pickCancel').textContent, who:document.getElementById('pickwho').textContent, phase:document.getElementById('btnPhase').disabled, grave:state.players[0].grave.length}));
  ok(!pv.sheet && pv.bar==='on' && pv.btn==='質問に戻る' && pv.who.includes('自分の効果') && pv.who.includes('オプティマンチュ') && pv.phase && pv.grave===0,
     '「盤面を見る」: 質問を閉じ、上部に「自分の効果」と「質問に戻る」を出す。効果は止めたまま（何も起きない・フェイズ送りは押せない） '+JSON.stringify(pv));
  await p.click('#pickCancel'); await wait(460);
  ok((await q()).includes('墓地に置きますか') && (await p.evaluate(()=>document.getElementById('pickbar').className))==='','「質問に戻る」で同じ質問を開き直す');
  await p.mouse.click(5,5); await wait(300);
  ok(!(await p.evaluate(()=>sheetWrap.classList.contains('on'))) && (await p.textContent('#pickCancel'))==='質問に戻る' && !(await log()).includes('処理を中断した'),'質問の外側を押しても中断せず、盤面を見る状態になる');
  await p.click('#pickCancel'); await wait(460);
  await ans(1);
  s=await S();
  ok(s.players[0].line[0][2].turned && !(await p.evaluate(()=>!!fxPeek)),'戻ったあとに答えると、いつもどおり続きを処理する（置かない → 1ダメージ）');
  await close();
  await setup({line:[['HD01-001','HD02-003','HD02-001','HB02-060']]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  const o60=await opts();
  ok(o60.slice(0,4).join()==='レオまる,つくものジャンボ,しなずいさま,置かない','HB02-060: 下に3枚あるときは、墓地に置くカードを1枚ずつ選ばせる（3枚＋「置かない」） '+JSON.stringify(o60));
  await ans(0); await ans(0);
  s=await S();
  ok(s.players[0].line[0].length===2 && s.players[0].grave.length===2,'HB02-060: 選んだ2枚を墓地に置き、残りの1枚は下に残る');
  await close();
  // 下が1枚しかないときは、「2枚まで」ではないので選べず、置かない → このホロビトに1ダメージ（依頼者の判断 2026-12-13）
  await setup({line:[['HD01-001','HB02-060']]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  s=await S();
  ok(s.players[0].line[0].length===2 && s.players[0].line[0][1].turned && !s.players[0].grave.length && (await log()).includes('2 枚選べないので'),'HB02-060: 下が1枚しかないときは置けず（2枚までではない）、このホロビトに1ダメージ');
  await close();

  // ===== 2026-12-14 受領: 大会配布の 雷雷双重 レオジン（PR-056〜058）・PR-054・PR-055・HB02-087・HB02-088 =====
  // PR-056〜058: 説明（ ）のないキーワードでも、HB02-033 と同じに動く
  await setup({line:[['PR-058']], heart:H5},{line:[['HD01-001']], heart:H5});
  ok((await badges(0,0)).includes('トリプルダメージ') && (await badges(0,0)).includes('オーバービートされない'),'PR-058: 説明のない「トリプルダメージ」も印が出る');
  ok(await p.evaluate(()=>aiDD(state.players[0].line[0][0]))===3,'PR-058: 勝ったときのダメージは3として数える');
  await setup({line:[['PR-056']]});
  ok((await badges(0,0)).includes('トリプルダメージ'),'PR-056: 同じく「トリプルダメージ」の印');
  await setup({hand:['PR-057'], line:[['HB01-001'],['HD01-001']], ena:['HD01-001','HD01-001','HD01-001','HD01-001','HD01-001','HD01-001']});
  await tap(await inZone(0,'hand','PR-057'));
  ok((await p.$$('#sheet button[data-dob]')).length===4,'PR-057: 説明のない「ダブルオーバービート」でも、手札のメニューにダブルオーバービートのボタンが出る');
  await close();

  // PR-054 バイトのくらぼっこ: バトルが終わったとき、自分のエナを1枚選び、未使用にする
  await setup({line:[['PR-054']], ena:[{k:'HD01-001',turned:true},{k:'HD02-001',turned:true}]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  pk=await picks();
  ok(pk.length===2,'PR-054: 自分のエナを選ばせる');
  await tap(pk[1]);
  s=await S();
  ok(!s.players[0].ena[1].turned && s.players[0].ena[0].turned,'PR-054: 選んだエナを未使用にする');
  await close();

  // PR-055 おいでよ！ つくもビリティパレード: エナ詠み③（緑）: このホロビトの下にあるカード1種類につき、このワザのパワーを+1000（同名は1種類）
  await setup({hand:['PR-055'], line:[['HD01-001','HD02-001','HD01-001','HD02-003']], ena:['HD02-001','HD02-001','HD02-001'], heart:H5},{line:[['HB01-061']], heart:H5});
  await battle();
  await choose('つくもビリティパレード');
  ok(!(await q()).includes('種類') && (await log()).includes('+2000（下のカード 2 種類）'),'PR-055: 使ったホロビト（つくものジャンボ）の下のカード（レオまる2枚・しなずいさま）を、同名を1種類として 2 種類と数え、聞かずに +2000（「このホロビト」は使うホロビト。依頼者の判断）');
  // 緑のエナが2枚ならエナ詠みを満たさず、足さない
  await setup({hand:['PR-055'], line:[['HD01-001','HD02-001','HD02-003']], ena:['HD02-001','HD02-001'], heart:H5},{line:[['HB01-061']], heart:H5});
  await battle();
  await choose('つくもビリティパレード');
  ok(!(await log()).includes('（下のカード'),'PR-055: 緑のエナが2枚ならエナ詠みを満たさず、足さない');

  // HB02-087 山姥ヤマギャル: 出たとき、自分の墓地にあるワザを1枚選び、それを手札に戻してもよい
  await setup({hand:['HB02-087'], grave:['HB01-076','HD01-001']});
  await moveTo(await inZone(0,'hand','HB02-087'),'line',0);
  pk=await picks(); s=await S();
  ok(pk.length===1 && pk[0]===s.players[0].grave.find(c=>c.key==='HB01-076').uid,'HB02-087: 墓地のワザ（無知の視）だけを候補に出す（ホロビトは出さない）');
  await tap(pk[0]); await ans(0);
  ok((await S()).players[0].hand.some(c=>c.key==='HB01-076'),'HB02-087: 選んだワザを手札に戻す');
  await close();

  // HB02-088 はたらけ！ カワウソ: 出たとき、自分の使用済みのエナを1枚選び、未使用にする。その後、自分の召喚フェイズ中なら、フェイズを終了する
  await setup({hand:['HB02-088'], ena:[{k:'HD01-001',turned:true},'HD01-001']});
  await moveTo(await inZone(0,'hand','HB02-088'),'line',0); await wait(500);
  s=await S();
  ok(s.players[0].ena.every(c=>!c.turned),'HB02-088: 使用済みのエナ（1枚だけなので選ばずに）を未使用にする');
  ok(s.phase===1 && (await log()).includes('召喚フェイズを終了する') && (await log()).includes('相手の番'),'HB02-088: 自分の召喚フェイズ中なので、フェイズを終了して相手の召喚フェイズへ進む（効果の記録は残す）');
  await close();
  await setup({hand:['HB02-088'], ena:[{k:'HD01-001',turned:true}]});
  await p.evaluate(()=>{ state.phase=2; render(); });
  await moveTo(await inZone(0,'hand','HB02-088'),'line',0); await wait(500);
  ok((await S()).phase===2,'HB02-088: 召喚フェイズ中でなければ、フェイズは終了しない');
  await close();

  // HB02-099 邪蛛双重 八十雲: ダブルオーバービート／ダブルオーバービートで出たとき、山札の上から3枚をエナゾーンに使用済みで置く。その後、自分のエナを2枚選び、手札に戻す
  const B7=['HB01-074','HB01-074','HB01-074','HB01-074','HB01-074','HB01-074','HB01-074'];
  await setup({hand:['HB02-099'], line:[['HB01-001'],['HD01-001']], ena:B7, deck:['HD02-001','HD02-003','HD02-009']});
  await tap(await inZone(0,'hand','HB02-099'));
  await click('button[data-dob="0"]');
  ok((await q()).includes('11 − 「雷獣 レオ」のコスト 2 − 「レオまる」のコスト 2 ＝ 7'),'HB02-099: 支払う枚数は 11 −（2＋2）＝ 7');
  await ans(0); await wait(300); await ans(0); await wait(400);
  s=await S();
  ok(s.players[0].ena.length===10 && ['HD02-001','HD02-003','HD02-009'].every(k=>s.players[0].ena.some(c=>c.key===k&&c.turned)),'HB02-099: ダブルオーバービートで出たとき、山札の上から3枚をエナゾーンに使用済みで置く');
  pk=await picks();
  ok(pk.length===10,'HB02-099: その後、自分のエナを選ばせる（2枚）');
  await tap(pk[0]); pk=await picks(); await tap(pk[0]);
  s=await S();
  ok(s.players[0].hand.length===2 && s.players[0].ena.length===8,'HB02-099: 選んだエナ2枚を手札に戻す');
  ok((await badges(0,0)).includes('ダブルダメージ'),'HB02-099: 説明のない「ダブルダメージ」も印が出る');
  await close();
  // ふつうに出たとき（ダブルオーバービートではない）は発動しない
  await setup({hand:['HB02-099'], ena:B7, deck:['HD02-001','HD02-003','HD02-009']});
  await moveTo(await inZone(0,'hand','HB02-099'),'line',0);
  s=await S();
  ok(s.players[0].ena.length===7 && (await picks()).length===0,'HB02-099: ダブルオーバービートで出たのでなければ発動しない');
  await close();

  // PR-039 初双重 レオジン: ダブルオーバービートで出たとき、相手のハートに1ダメージ（トドメは刺せない）／ダブルダメージ
  await setup({hand:['PR-039'], line:[['HB01-001'],['HD01-001']], ena:['HD01-001','HD01-001'], heart:H5},{heart:H5});
  await tap(await inZone(0,'hand','PR-039'));
  await click('button[data-dob="0"]');
  ok((await q()).includes('6 − 「雷獣 レオ」のコスト 2 − 「レオまる」のコスト 2 ＝ 2'),'PR-039: 支払う枚数は 6 −（2＋2）＝ 2');
  await ans(0); await wait(300); await ans(0); await wait(400);
  s=await S();
  ok(s.players[1].heart[4].turned && s.players[1].heart.slice(0,4).every(c=>!c.turned),'PR-039: ダブルオーバービートで出たとき、相手のハート（一番上）に1ダメージ');
  ok((await badges(0,0)).includes('ダブルダメージ'),'PR-039: ダブルダメージの印');
  await close();
  // 相手のハートが0枚でもトドメにはならない
  await setup({hand:['PR-039'], line:[['HB01-001'],['HD01-001']], ena:['HD01-001','HD01-001'], heart:H5},{heart:0});
  await tap(await inZone(0,'hand','PR-039'));
  await click('button[data-dob="0"]'); await ans(0); await wait(300); await ans(0); await wait(400);
  ok((await S()).winner===undefined,'PR-039: 相手のハートが0枚でも、この効果ではトドメを刺せない');
  await close();

  // HB02-089 滅獣 ヤソ: 出たとき、自分のギャングのホロビトを1体選び、1ダメージ／破壊されたとき、正面のホロビトの一番上のカードを破壊する
  await setup({hand:['HB02-089'], line:[['HD03-002'],['HB01-001']]});
  await moveTo(await inZone(0,'hand','HB02-089'),'line',2);
  pk=await picks(); s=await S();
  ok(pk.length===2 && pk.includes(s.players[0].line[0][0].uid) && pk.includes(s.players[0].line[2][0].uid),'HB02-089: 出たとき、自分のギャングのホロビト（配管工アゲルとクラゲ火・ヤソ自身）を選ばせる（ライガ・ファミリーは出さない）');
  await tap(s.players[0].line[0][0].uid);
  ok((await S()).players[0].line[0][0].turned,'HB02-089: 選んだホロビトに1ダメージ（ダウン）');
  await close();
  // 破壊されたとき: 正面の束の一番上（樹霊千年 巨ダマ）だけを破壊する。下のレオまるは、巨ダマの状態（ダウンしていない）のまま残る（総合ルール 9.10.3）
  await setup({line:[[{k:'HB02-089',turned:true}]], heart:H5},{line:[['HD01-001','HB01-061']], heart:H5});
  await battle();
  for (let i=0;i<3 && (await opts()).some(t=>t.includes('使わずに手札に'));i++) await choose('使わずに手札に');
  s=await S();
  ok(s.players[0].grave.some(c=>c.key==='HB02-089') && s.players[1].grave.some(c=>c.key==='HB01-061') && s.players[1].line[0].length===1 && s.players[1].line[0][0].key==='HD01-001' && !s.players[1].line[0][0].turned,
     'HB02-089: 破壊されたとき、正面の一番上のカード（巨ダマ）だけを破壊する。下のレオまるは、巨ダマの状態（ダウンしていない）で残る（総合ルール 9.10）');
  await close();

  // HB02-095 合術 獄蛛の計: 使ったとき、自分の墓地にあるワザを1枚選び、それを手札に戻す
  await setup({hand:['HB02-095'], grave:['HB01-076','HD01-001'], line:[['HB01-001']], ena:['HB01-074','HB01-074'], heart:H5},{line:[['HB01-061']], heart:H5});
  await battle(); await choose('獄蛛の計');
  pk=await picks(); s=await S();
  ok(pk.length===1 && pk[0]===s.players[0].grave.find(c=>c.key==='HB01-076').uid,'HB02-095: 使ったとき、墓地のワザ（無知の視）だけを候補に出す');
  await tap(pk[0]);
  ok((await S()).players[0].hand.some(c=>c.key==='HB01-076'),'HB02-095: 選んだワザを手札に戻す');
  await close();

  // ===== 2026-12-19 受領: 舞飛合身 イロハジャン（HB02-063）=====
  // このホロビトの下にあるカード1種類につき、パワーを+3000し、その種類に応じて以下の効果を得る。
  // ・2種類以上：このホロビトは相手の「バトルラインを離れる効果」を受けない。・4種類以上：トリプルダメージ
  // 種類は名前で数える／相手の効果で動かすものすべて／選ぶ形では選べない（依頼者の判断 2026-12-19。rules_guess.md A-30）
  await setup({line:[['HB02-063']]});
  ok(!(await badges(0,0)).includes('パワー+') && !(await badges(0,0)).includes('離れる効果') && !(await badges(0,0)).includes('トリプル'),'HB02-063: 下にカードがなければ、パワーも段階の効果も付かない');
  await setup({line:[['HB01-001','HB01-001','HB02-063']]});
  ok((await badges(0,0)).includes('パワー+3000（下 1 種類）') && !(await badges(0,0)).includes('離れる効果'),'HB02-063: 同じ名前のカード2枚は1種類（+3000。2種類以上の効果はない）');
  await setup({line:[['HB01-001','HD01-001','HB02-063']]});
  ok((await badges(0,0)).includes('パワー+6000（下 2 種類）') && (await badges(0,0)).includes('相手の「離れる効果」を受けない') && !(await badges(0,0)).includes('トリプル'),
     'HB02-063: 下に2種類 → +6000 と「相手の『離れる効果』を受けない」。トリプルダメージはまだない');
  await setup({line:[['HB01-001',{k:'HD01-001',up:false},'HB02-063']]});
  ok((await badges(0,0)).includes('パワー+3000（下 1 種類＋名前の分からないカード 1 枚）?') && (await badges(0,0)).includes('離れる効果」を受けない?'),
     'HB02-063: 名前の分からないカードが下にあると、種類の数が決まらないので「?」の印（0 等で埋めない）');
  // 4種類: +12000 でパワー 15000、勝つと3ダメージ
  await setup({line:[['HB01-001','HD01-001','HD02-003','HD01-005','HB02-063']], heart:H5},{line:[['HD01-001']], heart:H5});
  ok((await badges(0,0)).includes('パワー+12000（下 4 種類）') && (await badges(0,0)).includes('トリプルダメージ'),'HB02-063: 下に4種類 → +12000 と「トリプルダメージ」の印');
  await battle();
  let L63=await log();
  ok(L63.includes('自分 15000') && L63.includes('下のカード 4 種類') && L63.includes('受けるダメージ：3') && L63.includes('トリプルダメージ 3'),'HB02-063: バトルではパワー 15000（印字 3000 + 4種類×3000）、勝つと相手プレイヤーに3ダメージ');
  await close();
  // 相手の 霊炎合身 不死火翔(HB01-065) の「正面のホロビトを破壊する」
  await setup({line:[['HB01-065']]},{line:[['HB01-001','HD01-001','HB02-063']]});
  await tap(await top(0,0)); await fxbtn('バトルに勝ったとき'); await ans(0);
  s=await S();
  ok(s.players[1].line[0].length===3 && s.players[1].grave.length===0 && (await log()).includes('「バトルラインを離れる効果」を受けない'),'HB02-063: 2種類以上なら、相手の HB01-065 の「正面のホロビトを破壊する」を受けない');
  await setup({line:[['HB01-065']]},{line:[['HB01-001','HB02-063']]});
  await tap(await top(0,0)); await fxbtn('バトルに勝ったとき'); await ans(0);
  ok((await S()).players[1].line[0].length===0,'HB02-063: 1種類なら、相手の HB01-065 で破壊される');
  // 相手の 夕陽にほえろ 九郎坊(HB02-090) の「このカードと正面のホロビトの一番上のカードを持ち主の手札に戻す」: 九郎坊だけ戻る
  await setup({line:[['HB02-090']], heart:H5},{line:[['HB01-001','HD01-001','HB02-063']], heart:H5});
  await battle();
  s=await S();
  ok(s.players[0].hand.some(c=>c.key==='HB02-090') && !s.players[1].hand.length && s.players[1].line[0].length===3 && s.players[1].line[0][2].key==='HB02-063',
     'HB02-063: 2種類以上なら、相手の HB02-090 で手札に戻らない（九郎坊自身は戻る）');
  await close();
  // 受けないのは「相手の」効果だけ。自分（HB02-063 と同じプレイヤー）の効果は受ける
  await setup({line:[['HB01-001','HD01-001','HB02-063']]},{line:[['HB01-065']]});
  ok(await p.evaluate(()=>{ const c=state.players[0].line[0][2]; return leaveImmuneSt(c,1)==='on' && leaveImmuneSt(c,0)==='off'; }),'HB02-063: 受けないのは相手（もう一方のプレイヤー）の効果だけ');

  // ===== 2026-12-20 受領: じゃんぷぅ（HB02-037）・合術 ブーメランジャン（HB02-062）=====
  // HB02-037: ラインに出ているなら、コストは1小さくなる／《じゃんぷぅ》以外にオーバービートされたとき、カードを1枚引く
  await setup({line:[['HB02-037']]});
  ok((await badges(0,0)).includes('コスト-1'),'HB02-037: ラインに出ている → コスト-1 の印');
  await setup({hand:['HD02-003'], line:[['HB02-037']]});
  await moveTo(await inZone(0,'hand','HD02-003'),'line',0);
  s=await S();
  ok(s.players[0].line[0].length===2 && s.players[0].line[0][1].key==='HD02-003' && s.players[0].hand.length===1,'HB02-037: 名前の違う「つくものジャンボ」にオーバービートされたとき → 1枚引く');
  await setup({hand:['HB02-037'], line:[['HB02-037']]});
  await moveTo(await inZone(0,'hand','HB02-037'),'line',0);
  s=await S();
  ok(s.players[0].line[0].length===2 && s.players[0].line[0][1].key==='HB02-037' && s.players[0].hand.length===0,'HB02-037: 同じ名前の《じゃんぷぅ》にオーバービートされたとき（重なったことを確かめて）は引かない');
  // HB02-062: 共鳴：ユルフワ。使ったとき、このホロビト（使ったホロビト）を回復し、下のカード1種類につき1枚引く。その後、このカードをこのホロビトの一番下に置く
  await setup({hand:['HB02-062'], line:[['HD01-001','HD02-001','HD01-001','HD02-003']], ena:['HD02-001','HD02-001'], heart:H5},{line:[['HB01-061']], heart:H5});
  await battle();
  await choose('ブーメランジャン');
  s=await S();
  let L62=await log();
  ok(!(await q()).includes('種族') && L62.includes('下にあるカードは 2 種類') && s.players[0].hand.length===2,
     'HB02-062: 共鳴（つくものジャンボはユルフワ・クラブ）を満たし、下のカード（レオまる2枚・しなずいさま）を同名1種類で 2 種類と数えて 2 枚引く');
  ok(L62.includes('つくものジャンボ はダウンしていないので、回復しても変わらない'),'HB02-062: 使ったホロビトを回復する（ダウンしていなくても回復したとみなす）');
  ok(s.players[0].line[0].length===5 && s.players[0].line[0][0].key==='HB02-062' && !s.players[0].waza.length,'HB02-062: ワザのカードを、使ったホロビトの束の一番下に置く（ワザゾーンには残らない）');
  ok(/パワー：自分 4000（[^）]*束の下に置いたので足さない/.test(L62),'HB02-062: 束の下に置いたワザのパワーは足さない（ワザゾーンを離れたので。パワーは印字の 4000 のまま）');
  await close();
  await setup({hand:['HB02-062'], line:[['HD02-001','HD01-001']], ena:['HD02-001','HD02-001'], heart:H5},{line:[['HB01-061']], heart:H5});
  await battle();
  await choose('ブーメランジャン');
  s=await S();
  ok(s.players[0].hand.length===0 && s.players[0].line[0].length===2,'HB02-062: 使ったホロビトがユルフワでない（レオまる）なら共鳴を満たさず、引かず、束の下にも置かない');
  await close();

  // ===== 2026-12-21 受領: 闇蜘蛛連合 ヤソ&出雲（HB02-098）=====
  // 自分の召喚フェイズが始まるとき、自分の他のギャングのホロビトを1体選び、1ダメージを与えてもよい。そうしたなら、カードを1枚引く。
  // この効果でそのホロビトが破壊されるなら、その一番上のカードを墓地に置くかわりに自分のエナゾーンに使用済みで置く。
  // ドローステップの前に発動する（依頼者の判断 2026-12-21。rules_guess.md A-31）
  // 相手が先手の召喚フェイズから「フェイズ送り」で、自分の召喚フェイズ（ラウンド2）に入る
  const toMySummon=async()=>{ await p.evaluate(()=>{ state.first=1; state.phase=0; state.round=2; render(); }); await p.click('#btnPhase'); await wait(300); };
  await setup({line:[['HB02-098'],['HB01-074'],['HB01-001']]});
  await toMySummon();
  pk=await picks(); s=await S();
  ok(pk.length===1 && pk[0]===s.players[0].line[1][0].uid && s.players[0].hand.length===0,
     'HB02-098: 自分の召喚フェイズが始まるとき、ドローステップの前に、他のギャングのホロビト（骸のガシャ）だけを候補に出す（自分自身・ギャングでない雷獣 レオは出さない）');
  await tap(pk[0]); await ans(0);
  s=await S(); let L98=await log();
  ok(s.players[0].line[1][0].turned && s.players[0].hand.length===2 && L98.indexOf('カードを1枚引いた') < L98.indexOf('ドローステップで1枚引いた'),
     'HB02-098: 1ダメージでダウンし、そうしたので1枚引く。そのあとドローステップで1枚引く（合わせて2枚）');
  await close();
  // ダウンしているホロビトに与える → 破壊。一番上のカードは墓地のかわりにエナゾーンへ使用済みで。下のカードは墓地へ
  await setup({line:[['HB02-098'],['HB01-001',{k:'HB01-074',turned:true}]]});
  await toMySummon();
  pk=await picks(); await tap(pk[0]); await ans(0);
  s=await S();
  ok(!s.players[0].line[1].length && s.players[0].ena.some(c=>c.key==='HB01-074' && c.turned && c.up) && s.players[0].grave.some(c=>c.key==='HB01-001') && !s.players[0].grave.some(c=>c.key==='HB01-074'),
     'HB02-098: この効果で破壊されたら、一番上のカード（骸のガシャ）は墓地のかわりに自分のエナゾーンに使用済みで置き、下の雷獣 レオは墓地へ');
  ok(s.players[0].hand.length===2,'HB02-098: 破壊されても「そうしたなら」の1枚は引く（そのあとドローステップで1枚）');
  await close();
  // 与えない → 引かない
  await setup({line:[['HB02-098'],['HB01-074']]});
  await toMySummon();
  pk=await picks(); await tap(pk[0]); await ans(1);
  s=await S();
  ok(!s.players[0].line[1][0].turned && s.players[0].hand.length===1,'HB02-098: 与えなければ引かない（ドローステップの1枚だけ）');
  await close();
  // 他のギャングのホロビトがいなければ何もせず、ドローステップへ
  await setup({line:[['HB02-098'],['HB01-001']]});
  await toMySummon();
  s=await S();
  ok((await picks()).length===0 && s.players[0].hand.length===1 && (await log()).includes('ギャング'),'HB02-098: 他のギャングのホロビトがいなければ選べず、ドローステップで1枚引くだけ');
  await close();
  // 相手の召喚フェイズが始まるときは発動しない
  await setup({line:[['HB02-098'],['HB01-074']]});
  await p.evaluate(()=>{ state.first=0; state.phase=0; state.round=2; render(); }); await p.click('#btnPhase'); await wait(300);
  ok((await picks()).length===0 && !(await S()).players[0].line[1][0].turned,'HB02-098: 相手の召喚フェイズが始まるときは発動しない');
  await close();

  // ===== HB02-031 滅獣 雷爪レオ（2026-12-22 受領）=====
  // エナ詠み⑦（赤）: このホロビトのバトルが終わったとき、相手プレイヤーに1ダメージを与える（トドメもさせる）
  const R7=()=>[R(),R(),R(),R(),R(),R(),R()];
  // 負けてもダウンしてラインに残れば、バトルが終わったときに発動する。相手のハートが0枚ならトドメ
  await setup({line:[['HB02-031']], ena:R7(), heart:H5},{line:[['HB02-026']], heart:[]});
  ok((await badges(0,0)).includes('エナ詠み'),'HB02-031: 赤のエナが7枚 → エナ詠みの印');
  await battle();
  s=await S();
  ok(s.players[0].line[0].length===1 && s.players[0].line[0][0].turned,'HB02-031: パワー9000に負けてダウンし、ラインに残る');
  ok(s.winner===0,'HB02-031: バトルが終わったとき、ハートが0枚の相手に1ダメージを与えてトドメ（トドメもさせる）');
  // 相手のハートが残っていれば、ハートに1ダメージ（トドメにならない）
  await setup({line:[['HB02-031']], ena:R7(), heart:H5},{line:[['HB02-026']], heart:[{k:'HD01-001',up:false}]});
  await battle();
  s=await S();
  ok(s.winner===undefined && s.players[1].heart.length===1 && s.players[1].heart[0].turned,'HB02-031: 相手のハートが残っていれば、一番上のハートがダウンするだけ（トドメにならない）');
  // 赤のエナが6枚なら発動しない
  await setup({line:[['HB02-031']], ena:R7().slice(1), heart:H5},{line:[['HB02-026']], heart:[]});
  ok(!(await badges(0,0)).includes('エナ詠み'),'HB02-031: 赤のエナが6枚 → エナ詠みの印は出ない');
  await battle();
  ok((await S()).winner===undefined,'HB02-031: 赤のエナが6枚なら、バトルが終わってもダメージを与えない');
  // ダウン中に負けて破壊されたら、ラインにいないので発動しない（総合ルール 6.3.2.12）
  await setup({line:[[{k:'HB02-031',turned:true}]], ena:R7(), heart:H5},{line:[['HB02-026']], heart:[]});
  await battle();
  s=await S();
  ok(s.players[0].grave.some(c=>c.key==='HB02-031') && s.winner===undefined,'HB02-031: ダウン中に負けて破壊されたら、バトルが終わったときにラインにいないので発動しない');

  // ===== HB02-011 雷獣紋 レオ（2026-12-23 受領）=====
  // 出たとき、自分の山札の上から5枚を見る。その中からダブルオーバービートを持つカードを1枚見せ、手札に加えてもよい。残りを好きな順で山札の一番下に置く
  await setup({hand:['HB02-011'], deck:['HD01-001','HB02-033','HB01-019','HB02-063','HD01-001','HB01-001'], heart:H5},{heart:H5});
  await moveTo(await inZone(0,'hand','HB02-011'),'line',0);
  ok((await q()).includes('ダブルオーバービートを持つカード') && (await opts()).filter(t=>t!=='加えない' && t!=='盤面を見る').join()==='雷雷双重 レオジン',
     'HB02-011: 見た5枚のうち、ダブルオーバービートを持つカード（雷雷双重 レオジン）だけを候補に出す（ワザや、ほかのホロビトは候補にしない）');
  await choose('雷雷双重 レオジン');
  ok((await q()).includes('残り 4 枚を山札の一番下'),'HB02-011: 残り4枚を山札の一番下に置く順を聞く');
  await choose('見た順のまま置く');
  s=await S();
  ok(s.players[0].hand.some(c=>c.key==='HB02-033') && (await log()).includes('雷雷双重 レオジン を見せて手札に加えた'),'HB02-011: 選んだカードを見せて手札に加える（記録に名前が出る）');
  ok(s.players[0].deck.slice(-4).map(c=>c.key).join()==='HD01-001,HB01-019,HB02-063,HD01-001' && s.players[0].deck[0].key==='HB01-001','HB02-011: 残り4枚は山札の一番下へ。6枚目だったカードが山札の一番上になる');
  await close();
  // 加えなくてもよい
  await setup({hand:['HB02-011'], deck:['HB02-033','HD01-001','HD01-001','HD01-001','HD01-001'], heart:H5},{heart:H5});
  await moveTo(await inZone(0,'hand','HB02-011'),'line',0);
  await choose('加えない'); await choose('見た順のまま置く');
  s=await S();
  ok(!s.players[0].hand.length && s.players[0].deck.slice(-5)[0].key==='HB02-033','HB02-011: 加えないことも選べる（5枚とも山札の一番下へ）');
  await close();
  // 見た中にダブルオーバービートを持つカードがなければ、加えられない
  await setup({hand:['HB02-011'], deck:['HD01-001','HB01-019','HB01-001','HD01-001','HB01-001'], heart:H5},{heart:H5});
  await moveTo(await inZone(0,'hand','HB02-011'),'line',0);
  ok((await log()).includes('見た中にダブルオーバービートを持つカードがない') && (await q()).includes('残り 5 枚'),'HB02-011: 見た中になければ手札に加えず、5枚とも山札の一番下に置く');
  await choose('見た順のまま置く'); await close();

  // ===== HB02-014 家長カマブキ（2026-12-23 受領）=====
  // 正面のホロビトはバリアを失う。（このホロビトが正面にいる間のみ失う）
  await setup({line:[['HB02-014']], heart:H5},{line:[['PR-032']], heart:H5});
  ok((await badges(0,0)).includes('正面はバリアを失う') && (await badges(1,0))==='バリアを失っている','HB02-014: 正面の翅けげん（1バリア）の印が「バリアを失っている」に替わる（'+(await badges(1,0))+'）');
  await battle();
  s=await S();
  ok((await log()).includes('バリアを失っているので、ダメージは減らない') && s.players[1].heart[4].turned,'HB02-014: 正面のホロビトに勝つと、バリアで減らずに相手のハートに1ダメージ');
  // 正面にいなければ失わない
  await setup({line:[['HB01-074'],['HB02-014']], heart:H5},{line:[['PR-032']], heart:H5});
  ok((await badges(1,0))==='1バリア','HB02-014: 正面にいなければ、相手のホロビトはバリアを失わない（第2ラインの家長カマブキ → 第1ラインの翅けげんは 1バリア のまま）');
  await battle();
  ok((await log()).includes('相手が受けるダメージ：0（基本 1・1バリア −1）'),'HB02-014: 正面にいないときは、1バリアでダメージが減る（第1ラインの骸のガシャが勝っても 1−1＝0）');
  // 首領デカケゲン(HB01-066) の「バリアで減らす分のダメージ」は、バリアを失っているので与えない
  // 首領デカケゲンは、バリアを失っている間は相手にダメージを与えない（依頼者の判断 2026-12-23。rules_guess.md A-32）
  await setup({hand:['PR-014'], line:[['HB02-014']], ena:[R(),R(),R()], heart:H5},{line:[['HB01-066']], heart:[{k:'HB01-086',up:false},{k:'HB01-086',up:false}]});
  await battle(); await useW('雷風怒濤'); await passAll(); await settle();
  s=await S();
  ok((await log()).includes('バリアで減らす分はない') && s.players[0].heart.every(c=>!c.turned),'HB02-014: 正面の首領デカケゲンはバリアを失っているので、「バリアで減らす分のダメージ」を与えない（自分のハートは無傷）');
  ok(s.players[1].heart.length===1,'HB02-014: 2バリアで減らないので、相手は2ダメージ（基本1＋雷風怒濤の+1）を受けてハートを1枚失う');

  // ===== 公式サイト「よくある質問」に足された12件（2026-12-23 取得。rules_confirmed.md §18-7 の 34〜45）=====
  // 34: 森合 フルツキ(HB01-060) とのバトルでも、ワザの「使ったとき」の効果は発動する（パワーを上げるもの以外は適用される）
  await setup({hand:['HB01-052'], line:[['HB01-034']], ena:['HD02-001'], heart:H5},{line:[['HB01-060']], hand:['HD01-001'], heart:H5});
  await battle(); await useW('勝ちにいくぞ');
  pk=await picks(); if(pk.length) await tap(pk[0]); await settle();
  s=await S();
  ok(s.players[1].grave.some(c=>c.key==='HD01-001') && !s.players[1].hand.length,'FAQ 34: 森合 フルツキが正面でも、勝ちにいくぞ…！の「使ったとき、相手は手札を1枚選んで捨てる」は発動する');
  ok((await log()).includes('自分 2000') && (await log()).includes('ワザ・ブーストの分は足さない'),'FAQ 34: ワザのパワー（+2000）は足されない（2000 のまま）');
  // 35: くろぼ〜ちゃん(HB01-067) の「ワザを使っているなら +3000」は、ワザやブーストによるパワーの上昇ではないので適用される
  await setup({hand:['HD03-008'], line:[['HB01-067']], ena:[B(),B()], heart:H5},{line:[['HB01-060']], heart:H5});
  await battle(); await useW('呪わば地獄まで'); await settle();
  ok((await log()).includes('自分 5000（印字 2000＋効果 +3000＋ワザ・ブーストの分は足さない'),'FAQ 35: 森合 フルツキが正面でも、くろぼ〜ちゃんの効果 +3000 は足される（5000。ワザの +5000 は足されない）');
  // 36: 森合 フルツキが手札に戻ったら、それまでに使ったワザのパワーも加算される
  await setup({hand:['HD03-008','HD03-008'], line:[['HB01-097']], ena:[B(),B(),B(),B()], heart:H5},{line:[['HB01-071','HB01-060']], heart:H5});
  await battle(); await useW('呪わば地獄まで'); await useW('呪わば地獄まで'); await choose('持ち主'); await settle();
  ok((await log()).includes('自分 16000（印字 6000＋ワザ「呪わば地獄まで」+5000＋ワザ「呪わば地獄まで」+5000）'),'FAQ 36: 2つ目のワザで森合 フルツキが手札に戻ると、フルツキがいた間に使ったワザのパワーも加算される（16000）');
  await close();
  // 37: バトル中の妖狐 七尾(HB01-031) が、ハートから出た夫婦円舞のえんら・えんら(HB01-024) と入れ替わってラインを離れたら、「バトルが終わったとき」は発動しない
  await setup({line:[['HB01-031'],['HD01-001']], ena:[{k:'HD01-001',turned:true}], heart:[{k:'HB01-024',up:false,turned:true}]},{line:[['HB01-060']], heart:H5});
  await battle(); await choose('トリガーを使う');
  await tap(await top(0,1)); await tap(await top(0,0)); await settle();
  s=await S();
  ok(s.players[0].line[0].slice(-1)[0].key==='HB01-024' && s.players[0].line[1][0].key==='HB01-031','FAQ 37: えんら・えんらが第2ラインのレオまるに重なり、バトル中だった妖狐 七尾と位置を入れ替える');
  ok(s.players[0].line[1][0].turned && s.players[0].ena[0].turned && (await log()).includes('「このホロビトのバトルが終わったとき」は発動しない'),'FAQ 37: 第2ラインへ動いた妖狐 七尾の「バトルが終わったとき」は発動しない（回復せず、エナも使用済みのまま）');
  await close();
  // 逆: バトル中のホロビトにえんら・えんらが重なり、第2ラインにいた妖狐 七尾と入れ替わったら、七尾の「バトルが終わったとき」が発動する
  await setup({line:[['HD01-001'],[{k:'HB01-031',turned:true}]], ena:[{k:'HD01-001',turned:true}], heart:[{k:'HB01-024',up:false,turned:true}]},{line:[['HB01-060']], heart:H5});
  await battle(); await choose('トリガーを使う');
  await tap(await top(0,0)); await tap(await top(0,1));
  pk=await picks(); if(pk.length) await tap(pk[0]); await settle();
  s=await S();
  ok(s.players[0].line[0][0].key==='HB01-031' && !s.players[0].line[0][0].turned && !s.players[0].ena[0].turned,'FAQ 37: 逆に、バトルのラインへ入れ替わってきた妖狐 七尾の「バトルが終わったとき」は発動する（赤のエナを未使用にし、回復する）');
  await close();
  // 38: 翅けげん(PR-032) は、間のラインが空いていても、相手のホロビトのみがいる第4ラインへ移動できる。エンドフェイズのスライドで前のラインに移動する
  await setup({hand:['PR-032'], line:[['HD01-001']], heart:H5},{line:[['HD01-001'],[],[],['HD01-001']], heart:H5});
  await moveTo(await inZone(0,'hand','PR-032'),'line',1);
  ok((await opts()).some(t=>t.includes('第4ライン')),'FAQ 38: 第2ラインに出した翅けげんの移動先に、自分の第3ラインが空いていても第4ラインが出る');
  await choose('第4ライン'); await choose('移動する');
  s=await S();
  ok(s.players[0].line[3].some(c=>c.key==='PR-032') && !s.players[0].line[1].length,'FAQ 38: 第4ラインへ移動する');
  await close();
  await p.evaluate(()=>{ state.phase=2; state.battle=null; fxClear(); render(); }); await p.click('#btnPhase'); await wait(100);
  s=await S();
  ok(s.players[0].line[1].some(c=>c.key==='PR-032') && !s.players[0].line[3].length && (await log()).includes('スライドステップ'),'FAQ 38: エンドフェイズのスライドステップで、前のライン（第2ライン）に移動する');
  // 39: 首領デカケゲン(HB01-066) の効果のダメージは、バトルのダメージが全て確定してから与える。そのダメージでバトルしているホロビトが変わっても、バトルのダメージは変わらない
  await setup({hand:['HB01-028','HB01-028'], line:[['HB01-001'],['HD01-001'],['HD01-001'],['HD01-001']], ena:[R(),R(),R(),R()], heart:[{k:'HD01-001',up:false},{k:'HB01-016',up:false}]},
              {line:[['HB01-066']], heart:[{k:'HB01-086',up:false},{k:'HB01-086',up:false},{k:'HB01-086',up:false}]});
  await battle(); await choose('雷桜迅雷'); await choose('雷桜迅雷');
  ok((await log()).includes('バトルのダメージを先に確定する：相手が受けるダメージは 1（基本 1・ワザ「合術 雷桜迅雷」+1・ワザ「合術 雷桜迅雷」+1・2バリア −2）'),'FAQ 39: 首領デカケゲンの効果のダメージより先に、バトルのダメージ（1＋1＋1−2＝1）を確定する');
  await choose('トリガーを使う'); await tap(await top(0,0)); await settle();
  s=await S();
  ok(s.players[0].line[0].slice(-1)[0].key==='HB01-016' && (await log()).includes('相手が受けるダメージ：1（基本 1・'),'FAQ 39: ハートから出た大豆 アズキチ（ダブルダメージ）が雷獣 レオに重なっても、相手に与えるダメージは1のまま');
  await close();
  // ダブルダメージを持つホロビトが勝ったあとで別のホロビトが重なっても、確定したダメージ（2＋1＋1−2＝2）は変わらない（聞かない）
  await setup({hand:['HB01-028','HB01-028'], line:[['HB01-016'],['HD01-001'],['HD01-001'],['HD01-001']], ena:[R(),R(),R(),R()], heart:[{k:'HD01-001',up:false},{k:'PR-038',up:false}]},
              {line:[['HB01-066']], heart:[{k:'HB01-086',up:false},{k:'HB01-086',up:false},{k:'HB01-086',up:false}]});
  await battle(); await choose('雷桜迅雷'); await choose('雷桜迅雷'); await choose('トリガーを使う'); await tap(await top(0,0));
  ok(!(await q()).includes('ダブルダメージを持っているか'),'FAQ 39: 勝った大豆 アズキチに紅合身 レオジンが重なっても、ダブルダメージを持っているかを聞かない（ダメージは確定済み）');
  await settle();
  s=await S();
  ok((await log()).includes('相手が受けるダメージ：2（ダブルダメージ 2・ワザ「合術 雷桜迅雷」+1・ワザ「合術 雷桜迅雷」+1・2バリア −2）'),'FAQ 39: 確定していた2ダメージ（ダブルダメージ2＋1＋1−2バリア）を与える');
  await close();
  // 40: 下にカードがある来たる！ 恐怖の蜘蛛(HB01-088) が破壊されたら、蜘蛛だけがエナに置かれ、下のカードは墓地へ
  await setup({line:[['HD01-001',{k:'HB01-088',turned:true}]], heart:H5},{line:[['HB01-060']], heart:H5});
  await battle();
  s=await S();
  ok(s.players[0].ena.length===1 && s.players[0].ena[0].key==='HB01-088' && !s.players[0].ena[0].turned && s.players[0].grave.map(c=>c.key).join()==='HD01-001',
     'FAQ 40: 下にカードがある来たる！ 恐怖の蜘蛛が破壊されると、蜘蛛だけが未使用でエナに置かれ、下のカードは墓地へ');
  // 41: 滅獣 九郎坊(HB01-091) は、両隣のうち片方のラインにしか自分のホロビトがいなくても発動できる
  await setup({hand:['HB01-091'], line:[['HD01-001']], heart:H5},{heart:H5});
  await moveTo(await inZone(0,'hand','HB01-091'),'line',1);
  pk=await picks();
  ok(pk.length===1,'FAQ 41: 片方の隣（第1ライン）にしか自分のホロビトがいなくても、そのホロビトを選べる');
  await tap(pk[0]);
  s=await S();
  ok(s.players[0].line[0][0].key==='HB01-091' && s.players[0].line[1][0].key==='HD01-001','FAQ 41: 選んだホロビトと位置を入れ替える');
  await close();
  // 42: 紅合身 レオジン(PR-038) の「他のファミリーのホロビト」は、このホロビト以外の、種族に「ファミリー」を含むホロビト（同じライガ・ファミリーも含む）
  await setup({line:[['PR-038'],['HB01-001']]});
  ok((await badges(0,0)).includes('+2000'),'FAQ 42: 同じライガ・ファミリーの雷獣 レオがいれば、紅合身 レオジンは +2000（'+(await badges(0,0))+'）');
  await setup({line:[['PR-038'],['HB02-014']]});
  ok((await badges(0,0)).includes('+2000'),'FAQ 42: フウガ・ファミリーの家長カマブキがいても +2000');
  await setup({line:[['PR-038'],['HB01-016']]});
  ok(!(await badges(0,0)).includes('+2000'),'FAQ 42: オウチ・コミューンの大豆 アズキチだけなら +2000 しない');
  // 43: 鼠合 キュウジロウ・ソロキャンしなずいさま・義彦と正義の九郎坊の効果は、ブーストやワザを何回使っても1回だけ
  await setup({hand:['HD01-001','HD01-001'], line:[['HD01-012']], ena:[R(),R()], heart:H5},{line:[['HB01-033']], heart:H5});
  await battle(); await choose('ブーストで使う');
  ok(!(await q()).includes('に当たる') && (await badges(0,0)).includes('+3000') && !(await badges(0,0)).includes('+3000?'),'FAQ 43: 鼠合 キュウジロウにブーストを使うと、聞かずに +3000 の印が付く（'+(await badges(0,0))+'）');
  await choose('ブーストで使う'); await settle();
  ok((await log()).includes('自分 13000（印字 6000＋効果 +3000＋ブースト「レオまる」+2000＋ブースト「レオまる」+2000）'),'FAQ 43: ブーストを2回使っても、鼠合 キュウジロウの +3000 は1回だけ（13000）');
  await setup({hand:['HD02-009','HD02-009'], line:[['PR-016']], ena:['HD02-001','HD02-001'], heart:H5},{line:[['HB01-033']], heart:H5});
  await battle(); await choose('ブーストで使う'); await choose('ブーストで使う'); await settle();
  ok((await log()).includes('自分 8000（印字 2000＋効果 +2000＋ブースト「すやすやジャンボ」+2000＋ブースト「すやすやジャンボ」+2000）'),'FAQ 43: ブーストを2回使っても、ソロキャンしなずいさまの +2000 は1回だけ（8000）');
  await setup({hand:['HD03-008','HD03-008'], line:[['HB01-079']], ena:[B(),B(),B(),B()], heart:H5},{line:[['HB02-026']], heart:H5});
  await battle(); await useW('呪わば地獄まで'); await useW('呪わば地獄まで'); await settle();
  ok((await log()).includes('自分 17000（印字 4000＋効果（エナ詠み ③） +3000＋ワザ「呪わば地獄まで」+5000＋ワザ「呪わば地獄まで」+5000）'),'FAQ 43: ワザを2枚使っても、義彦と正義の九郎坊の +3000 は1回だけ（17000）');
  await close();
  // 44: 運命の出会い レオとジン(PR-005) の「ブーストを使ったとき」は、ブーストを使うたびに発動する
  await setup({hand:['HD01-001','HD01-001'], line:[['PR-005']], ena:[R(),R()], heart:H5},{line:[['HB01-060']], heart:H5});
  await battle(); await choose('ブーストで使う');
  ok((await hand(0))===2,'FAQ 44: 1回目のブーストで1枚引く（手札 2枚 → ブーストで1枚減り、1枚引いて 2枚）');
  await choose('ブーストで使う'); await settle();
  ok((await hand(0))===2,'FAQ 44: 2回目のブーストでも1枚引く（ブーストで1枚減り、1枚引いて 2枚）');
  // 45: ダウンしていたガシャのすけ(HB01-071) に重ねた骸のガシャ(HB01-074)（ダウンしていない）が手札に戻ったら、ガシャのすけはダウンしていない状態を引き継ぐ
  await setup({hand:['HD03-008','HD03-008'], line:[['HB01-097']], ena:[B(),B(),B(),B()], heart:H5},{line:[[{k:'HB01-071',turned:true},'HB01-074']], heart:H5});
  await battle(); await useW('呪わば地獄まで'); await useW('呪わば地獄まで'); await choose('持ち主');
  ok((await log()).includes('下の「ガシャのすけ」が一番上になり、ダウンしていない状態でその場に残る'),'FAQ 45: 骸のガシャが手札に戻ると、下のガシャのすけは（重ねる前はダウンしていても）ダウンしていない状態で残る');
  await settle();
  s=await S();
  ok(s.players[1].line[0].length===1 && s.players[1].line[0][0].key==='HB01-071' && s.players[1].line[0][0].turned && (await log()).includes('相手「ガシャのすけ」がダメージを受けてダウンした'),
     'FAQ 45: そのあとバトルに負けたガシャのすけは、破壊されずにダウンする（ダウンしていない状態だったため）');
  await close();

  // ===== HB02-035 さえずるしなずいさま（2026-12-25 受領）=====
  // このホロビトがコスト5以上のホロビトにオーバービートされたとき、このカードを手札に戻してもよい。
  await setup({hand:['PR-019'], line:[['HB02-035']]});
  await moveTo(await inZone(0,'hand','PR-019'),'line',0);
  ok((await q()).includes('「さえずるしなずいさま」を手札に戻しますか') && (await log()).includes('コスト5以上のホロビト（「怪鳥 ヨゲン」コスト 5）にオーバービートされた'),
     'HB02-035: コスト5の怪鳥 ヨゲンにオーバービートされたとき、手札に戻すか聞く');
  await choose('手札に戻す');
  s=await S();
  ok(s.players[0].hand.some(c=>c.key==='HB02-035') && s.players[0].line[0].map(c=>c.key).join()==='PR-019','HB02-035: 「手札に戻す」で、このカードだけが手札に戻り、重ねたホロビトはラインに残る');
  await close();
  await setup({hand:['PR-019'], line:[['HB02-035']]});
  await moveTo(await inZone(0,'hand','PR-019'),'line',0);
  await choose('戻さない');
  s=await S();
  ok(!s.players[0].hand.length && s.players[0].line[0].map(c=>c.key).join()==='HB02-035,PR-019','HB02-035: 「戻さない」も選べる（下に残る）');
  await close();
  // コスト4のホロビトでは発動しない
  await setup({hand:['HB01-038'], line:[['HB02-035']]});
  await moveTo(await inZone(0,'hand','HB01-038'),'line',0);
  s=await S();
  ok((await q())==='' && s.players[0].line[0].map(c=>c.key).join()==='HB02-035,HB01-038' && !(await log()).includes('コスト5以上'),'HB02-035: コスト4のイツキと怪樹ふるそまにオーバービートされても発動しない');
  // 下にほかのカードがあっても、このカードだけが戻る
  await setup({hand:['HB01-057'], line:[['HD02-001','HB02-035']]});
  await moveTo(await inZone(0,'hand','HB01-057'),'line',0);
  ok((await log()).includes('（「滅獣 不死火」コスト 6）'),'HB02-035: 重ねたホロビトのいまのコストで判定する（滅獣 不死火はラインでコスト 5＋1 ＝ 6）');
  await choose('手札に戻す');
  s=await S();
  ok(s.players[0].hand.map(c=>c.key).join()==='HB02-035' && s.players[0].line[0].map(c=>c.key).join()==='HD02-001,HB01-057','HB02-035: 下にほかのカードがあっても、このカードだけが手札に戻る（ほかの下のカードは残る）');
  await close();

  // ===== HB02-056 蝦蟇童 ガマタロウ（2026-12-25 受領）=====
  // 1バリア／エナ詠み③（緑）・このホロビトのバトルが終わったとき、相手のホロビトのみがいるラインを1つ選び、そのラインに移動してもよい。
  await setup({line:[['HB02-056']], ena:G3, heart:H5},{line:[['HD01-001'],['HD01-001']], heart:H5});
  ok((await badges(0,0)).includes('エナ詠み') && (await badges(0,0)).includes('1バリア'),'HB02-056: 緑のエナが3枚 → エナ詠みと 1バリア の印');
  await battle(); await passAll();
  ok((await q()).includes('相手のホロビトのみがいるラインを1つ選んでください') && (await opts()).some(t=>t.includes('第2ライン')),'HB02-056: 第1ラインのバトルが終わったとき、相手のホロビトのみがいる第2ラインを選べる');
  await choose('第2ライン'); await choose('移動する');
  s=await S();
  ok(s.players[0].line[1].some(c=>c.key==='HB02-056') && !s.players[0].line[0].length,'HB02-056: 選んだ第2ラインへ移動する');
  // 移動した先でもう一度バトルする（依頼者の判断 2026-12-27。rules_guess.md A-33）
  await passAll(); await choose('トリガーを使わずに手札に加える'); await settle();
  s=await S();
  ok(s.players[1].heart.length===4 && s.players[0].heart.every(c=>!c.turned) && (await log()).includes('第2ライン：自分「蝦蟇童 ガマタロウ」 対 相手「レオまる」'),'HB02-056: 移動した先の第2ラインでもバトルする（第1ラインから外側へ順に処理。相手は2回負けて2ダメージ＝ハートを1枚失う）');
  await close();
  // 緑のエナが2枚 → 発動しない。第2ラインは相手だけなので、自分がダメージを受ける
  await setup({line:[['HB02-056']], ena:['HD02-001','HD02-001'], heart:H5},{line:[['HD01-001'],['HD01-001']], heart:H5});
  await battle(); await passAll(); await passAll(); await settle();
  s=await S();
  ok(s.players[0].line[0].some(c=>c.key==='HB02-056') && s.players[0].heart.filter(c=>c.turned).length===1 && !(await log()).includes('ラインを選んだ'),'HB02-056: 緑のエナが2枚なら発動しない（移動せず、第2ラインのダメージを受ける）');
  await close();
  // 負けてダウンしていても移動できる（1バリアでダメージは 0）。移動した先でも、通常通りバトルする
  await setup({line:[['HB02-056']], ena:G3, heart:H5},{line:[['HB01-061'],['HD01-001']], heart:H5});
  await battle(); await passAll();
  await choose('第2ライン'); await choose('移動する');
  s=await S();
  ok(s.players[0].line[1][0].turned && s.players[0].heart.every(c=>!c.turned),'HB02-056: 負けてダウンしたあとでも移動できる（1バリアでダメージは 0。ダウンしたまま第2ラインへ）');
  await passAll(); await settle();
  s=await S();
  ok(s.players[1].heart.filter(c=>c.turned).length===1,'HB02-056: ダウンしたまま移動した先でバトルして勝つ（4500 対 2000）');
  await close();
  // 候補がなければ、選べない
  await setup({line:[['HB02-056']], ena:G3, heart:H5},{line:[['HD01-001']], heart:H5});
  await battle(); await passAll(); await settle();
  ok((await log()).includes('相手のホロビトのみがいるラインがないので、選べない') && (await log()).includes('ラインを選んでいないので、移動しない') && !(await log()).includes('手で処理してください'),
     'HB02-056: 相手のホロビトのみがいるラインがなければ、移動しない（手で処理する案内は出さない）');
  await close();
  // 内側の（もうバトルを終えた）ラインへも移動できるが、そこではもうバトルしない
  await setup({line:[[],['HB02-056']], ena:G3, heart:H5},{line:[['HD01-001'],['HD01-001']], heart:H5});
  await battle(); await passAll(); await passAll();
  ok((await opts()).some(t=>t.includes('第1ライン')),'HB02-056: もうバトルを終えた内側の第1ラインも選べる');
  await choose('第1ライン'); await choose('移動する'); await settle();
  s=await S();
  ok(s.players[0].line[0].some(c=>c.key==='HB02-056') && s.players[1].heart.filter(c=>c.turned).length===1 && s.players[0].heart.filter(c=>c.turned).length===1,
     'HB02-056: 内側のラインへ移動しても、そのラインのバトルはもう行わない（ダメージは第1ラインで自分が1、第2ラインで相手が1のまま）');
  await close();

  // ===== HB02-097 天弾合身 義郎坊（2026-12-27 受領）=====
  // エナ詠み⑤（青）・コスト1のワザを1回以上使っている自分のオーダーのホロビトは、パワーが+2000される。
  const B5=['HB01-074','HB01-074','HB01-074','HB01-074','HB01-074'];
  await setup({hand:['HB01-076'], line:[['HB02-097']], ena:B5, heart:H5},{line:[['HB01-074']], heart:H5});
  ok((await badges(0,0)).includes('エナ詠み') && !(await badges(0,0)).includes('パワー+2000'),'HB02-097: 青のエナが5枚 → エナ詠みの印。ワザを使う前は「パワー+2000」の印はない');
  await battle(); await useW('無知の視'); await passAll(); await settle();
  ok((await log()).includes('パワー：自分 10000') && (await log()).includes('「天弾合身 義郎坊」の効果 +2000'),'HB02-097: 5000＋ワザ 3000＋効果 2000 ＝ 10000 で骸のガシャ（7000）に勝つ');
  await close();
  // 別のラインにいる自分のオーダーのホロビトにも効く
  await setup({hand:['HB01-076'], line:[['HB01-069'],['HB02-097']], ena:B5, heart:H5},{line:[['HB01-074']], heart:H5});
  await battle(); await useW('無知の視'); await passAll(); await settle();
  ok((await log()).includes('パワー：自分 9000') && (await log()).includes('「天弾合身 義郎坊」の効果 +2000'),'HB02-097: 第2ラインにいても、第1ラインのとうふ小僧（ギルド・オーダー）がコスト1のワザを使うと +2000（4000＋3000＋2000 ＝ 9000）');
  await close();
  // オーダーでないホロビトには効かない
  await setup({hand:['HB01-076'], line:[['HD01-001'],['HB02-097']], ena:B5, heart:H5},{line:[['HB01-074']], heart:H5});
  await battle(); await useW('無知の視'); await passAll(); await settle();
  ok((await log()).includes('パワー：自分 5000') && !(await log()).includes('「天弾合身 義郎坊」の効果'),'HB02-097: 種族に「オーダー」を含まないレオまる（ライガ・ファミリー）には効かない（2000＋3000 ＝ 5000）');
  await close();
  // コスト2のワザでは満たさない
  await setup({hand:['HD03-008'], line:[['HB02-097']], ena:B5, heart:H5},{line:[['HB01-074']], heart:H5});
  await battle(); await useW('呪わば地獄まで'); await passAll(); await settle();
  ok((await log()).includes('パワー：自分 10000') && !(await log()).includes('「天弾合身 義郎坊」の効果'),'HB02-097: コスト2のワザ（呪わば地獄まで）では満たさない（5000＋5000 ＝ 10000）');
  await close();
  // 青のエナが4枚ならエナ詠みを満たさない
  await setup({hand:['HB01-076'], line:[['HB02-097']], ena:B5.slice(1), heart:H5},{line:[['HB01-074']], heart:H5});
  await battle(); await useW('無知の視'); await passAll(); await settle();
  ok((await log()).includes('パワー：自分 8000') && !(await log()).includes('「天弾合身 義郎坊」の効果'),'HB02-097: 青のエナが4枚なら効果を得ない（5000＋3000 ＝ 8000）');
  await close();
  // コスト1のワザを2枚使っても、足すのは1回（公式サイトのよくある質問 43）
  await setup({hand:['HB01-076','HB01-076'], line:[['HB02-097']], ena:B5, heart:H5},{line:[['HB01-061']], heart:H5});
  await battle(); await useW('無知の視');
  ok((await badges(0,0)).includes('パワー+2000'),'HB02-097: コスト1のワザ（無知の視）を使うと、自分自身（ジャスティス・オーダー）に「パワー+2000」の印が付く');
  await useW('無知の視'); await passAll(); await settle();
  ok((await log()).includes('パワー：自分 13000') && (await log()).split('「天弾合身 義郎坊」の効果 +2000').length===2,'HB02-097: コスト1のワザを2枚使っても、足すのは1回（5000＋3000＋3000＋2000 ＝ 13000）');
  await close();
  // 正面が森合 フルツキでも、ホロビトの効果の +2000 は足す（ワザのパワーは足さない。公式サイトのよくある質問 35）
  await setup({hand:['HB01-076'], line:[['HB02-097']], ena:B5, heart:H5},{line:[['HB01-060']], heart:H5});
  await battle(); await useW('無知の視'); await passAll(); await settle();
  ok((await log()).includes('パワー：自分 7000') && (await log()).includes('ワザ・ブーストの分は足さない') && (await log()).includes('「天弾合身 義郎坊」の効果 +2000'),'HB02-097: 正面が森合 フルツキのとき、ワザのパワーは足さないが、効果の +2000 は足す（5000＋2000 ＝ 7000）');
  await close();

  // ===== HB02-067 バイトのくらぼっこ・HB02-094 魂あれば憂いなし（2026-12-28 受領）=====
  // HB02-067: PR-054 と同じ能力（バトルが終わったとき、自分のエナを1枚選び、未使用にする）
  await setup({line:[['HB02-067']], ena:[{k:'HD01-001',turned:true},{k:'HD02-001',turned:true}]});
  await tap(await top(0,0)); await fxbtn('バトルが終わったとき');
  pk=await picks();
  ok(pk.length===2,'HB02-067: 自分のエナを選ばせる（PR-054 と同じ）');
  await tap(pk[1]);
  s=await S();
  ok(!s.players[0].ena[1].turned && s.players[0].ena[0].turned,'HB02-067: 選んだエナを未使用にする');
  await close();
  // HB02-094: 自分が召喚フェイズを終えたとき、このカードが墓地にあるなら、①を支払ってもよい。そうしたなら、このカードを手札に戻す。
  await setup({grave:['HB02-094'], ena:['HB01-074','HB01-074'], heart:H5},{heart:H5});
  await p.click('#btnPhase'); await wait(200);
  ok((await q()).includes('「魂あれば憂いなし」：エナ 1 枚（青を含む）を支払いますか'),'HB02-094: 自分の召喚フェイズを終えるとき、墓地にあれば、エナを支払うか聞く');
  await choose('支払う'); await settle();
  s=await S();
  ok(s.players[0].hand.some(c=>c.key==='HB02-094') && !s.players[0].grave.length && s.players[0].ena.filter(c=>c.turned).length===1,'HB02-094: 青のエナを1枚使用済みにして、墓地から手札に戻す');
  ok(s.phase===1,'HB02-094: 処理のあと、フェイズが進む（後手の召喚フェイズ）');
  await close();
  await setup({grave:['HB02-094'], ena:['HB01-074','HB01-074'], heart:H5},{heart:H5});
  await p.click('#btnPhase'); await wait(200);
  await choose('支払わない'); await settle();
  s=await S();
  ok(s.players[0].grave.some(c=>c.key==='HB02-094') && s.players[0].ena.every(c=>!c.turned) && s.phase===1,'HB02-094: 「支払わない」なら墓地に残る（エナは使わない）');
  await close();
  // 未使用のエナに青がなければ支払えない（赤のエナだけ）
  await setup({grave:['HB02-094'], ena:['HD01-001','HD01-001'], heart:H5},{heart:H5});
  await p.click('#btnPhase'); await wait(200); await settle();
  s=await S();
  ok((await log()).includes('支払えない：1（青）。未使用のエナに青がない') && s.players[0].grave.some(c=>c.key==='HB02-094') && s.phase===1,'HB02-094: 未使用のエナに青がなければ、聞かずに支払えないと記録する（総合ルール 7.2.2.1）');
  await close();
  // 未使用のエナがなければ支払えない
  await setup({grave:['HB02-094'], ena:[{k:'HB01-074',turned:true}], heart:H5},{heart:H5});
  await p.click('#btnPhase'); await wait(200); await settle();
  ok((await log()).includes('支払えない：1（青）。未使用のエナが 0 枚しかない'),'HB02-094: 未使用のエナがなければ支払えない');
  await close();
  // 手札やエナにあるときは発動しない。相手の召喚フェイズが終わるときも発動しない
  await setup({hand:['HB02-094'], ena:['HB02-094','HB01-074'], heart:H5},{heart:H5});
  await p.click('#btnPhase'); await wait(200); await settle();
  s=await S();
  ok((await q())==='' && !(await log()).includes('魂あれば憂いなし') && s.phase===1,'HB02-094: 手札・エナゾーンにあるときは発動しない');
  await setup({grave:['HB02-094'], ena:['HB01-074','HB01-074'], heart:H5},{heart:H5});
  await p.evaluate(()=>{ state.phase=1; render(); }); await p.click('#btnPhase'); await wait(200);
  s=await S();
  ok(!(await log()).includes('魂あれば憂いなし') && s.players[0].grave.some(c=>c.key==='HB02-094'),'HB02-094: 相手の召喚フェイズが終わるときは発動しない（「自分が」）');
  await close();
  // 墓地に2枚あれば、それぞれが発動する
  await setup({grave:['HB02-094','HB02-094'], ena:['HB01-074','HB01-074','HB01-074'], heart:H5},{heart:H5});
  await p.click('#btnPhase'); await wait(200);
  ok((await q()).includes('同時に 2 つの自分の効果が発動します'),'HB02-094: 墓地に2枚あれば、それぞれが発動する（処理する順番を選ぶ。総合ルール 7.8.4）');
  await ans(0); await choose('支払う'); await choose('支払う'); await settle();
  s=await S();
  ok(s.players[0].hand.filter(c=>c.key==='HB02-094').length===2 && s.players[0].ena.filter(c=>c.turned).length===2,'HB02-094: 2枚とも、1枚ずつ支払って手札に戻せる');
  await close();

  // ===== PR-044 翠合身 不死火翔・HB02-030 煙合 えんジェルマン（2026-12-29 受領）=====
  // PR-044: このホロビトの下にブラッドのカードがあるなら、このホロビトのパワーを+2000する。
  await setup({line:[['HB01-034','PR-044'],['HD01-001','PR-044'],['PR-044']], heart:H5},{heart:H5});
  ok((await badges(0,0)).includes('+2000') && !(await badges(0,1)).includes('+2000') && !(await badges(0,2)).includes('+2000'),'PR-044: 下にブラッドのカード（しなずいさま）があるときだけ「+2000」の印（下が赤のレオまる・下にカードなしでは付かない）');
  // PR-044: このホロビトがバトルに勝ったとき、手札からコスト9以下のブラッドのホロビトを1体選び、このホロビトにオーバービートさせてもよい。（コストは支払わない）
  await setup({line:[['HB01-034','PR-044']], hand:['HB01-065','HD01-005','HD02-001','HB01-061'], heart:H5},{line:[['HB01-074']], heart:H5});
  await battle();
  ok((await log()).includes('自分 9000（印字 7000＋効果 +2000'),'PR-044: 下にブラッドのカードがあるので 7000+2000=9000 で、骸のガシャ 7000 に勝つ');
  s=await S(); pk=(await picks()).map(u=>s.players[0].hand.find(c=>c.uid===u).key).sort();
  ok(pk.join()==='HB01-065,HD02-001','PR-044: 勝ったとき、手札のコスト9以下のブラッドのホロビトを選べる（コスト2のしなずいさまも選べる。赤のカマイチ・コスト10の巨ダマは選べない） '+pk.join());
  await tap(s.players[0].hand.find(c=>c.key==='HB01-065').uid); await settle();
  s=await S();
  ok(s.players[0].line[0].map(c=>c.key).join()==='HB01-034,PR-044,HB01-065' && !s.players[0].ena.some(c=>c.turned),'PR-044: 選んだ 霊炎合身 不死火翔 を、翠合身 不死火翔 の上にオーバービートで出す（コストは支払わない）');
  ok((await log()).includes('相手が受けるダメージ：1（基本 1）') && s.players[1].heart.length===5 && s.players[1].line[0][0].turned,'PR-044: そのバトルのダメージは、勝った 翠合身 不死火翔 で計算する（1ダメージ。重ねた 霊炎合身 のダブルダメージは数えない）');
  await close();
  // 選ばなければ重ねない
  await setup({line:[['HB01-034','PR-044']], hand:['HB01-065'], heart:H5},{line:[['HB01-074']], heart:H5});
  await battle(); await p.click('#pickCancel'); await settle();
  s=await S();
  ok(s.players[0].line[0].length===2 && s.players[0].hand.length===1 && (await log()).includes('手札からは選ばなかった'),'PR-044: 「選ばない」なら、オーバービートさせない');
  await close();
  // 手札にブラッドのホロビトがなければ選ばせない。負けたときは発動しない
  await setup({line:[['HB01-034','PR-044']], hand:['HD01-005'], heart:H5},{line:[['HB01-074']], heart:H5});
  await battle(); await settle();
  ok((await log()).includes('手札に、コスト9以下のブラッドのホロビトがないので、選ばない'),'PR-044: 手札にコスト9以下のブラッドのホロビトがなければ、選ばせない');
  await setup({line:[['PR-044']], hand:['HB01-065'], heart:H5},{line:[['HB01-061']], heart:H5});
  await battle(); await settle();
  s=await S();
  ok(!(await log()).includes('【翠合身 不死火翔】バトルに勝った') && s.players[0].hand.length===1,'PR-044: バトルに負けたときは発動しない（7000 対 18000）');
  await close();
  // HB02-030: ホロビトの効果によりこのホロビトのパワーが上がるなら、かわりに2倍上がる。
  await setup({line:[[],['HB02-030'],['HB02-032']], heart:H5},{line:[[],['HB01-061']], heart:H5});
  ok((await badges(0,1)).includes('パワー+6000') && (await badges(0,1)).includes('ホロビトの効果のパワー2倍'),'HB02-030: ナナヒナの隣にいると「パワー+6000」の印（+3000 の2倍）');
  await battle();
  ok((await log()).includes('自分 12000（印字 6000＋「幻陽合身 ナナヒナ」の効果 +3000（「煙合 えんジェルマン」の効果で2倍 +6000）'),'HB02-030: ナナヒナの効果 +3000 が2倍になり、6000+6000=12000');
  await close();
  // ワザのパワーもブーストの分も2倍にしない（ブーストは効果とは別。依頼者の判断 2026-12-29 → rules_guess.md A-35）。聞かない
  await setup({line:[[],['HB02-030'],['HB02-032']], hand:['HB01-010','HD01-001'], ena:['HD01-001','HD01-001','HD01-001'], heart:H5},{line:[[],['HB01-061']], heart:H5});
  await battle(); await useW('二番戦陣'); await useW('レオまる'); await passAll(); await settle();
  let L30=await log();
  ok(L30.includes('自分 17000（印字 6000＋「幻陽合身 ナナヒナ」の効果 +3000（「煙合 えんジェルマン」の効果で2倍 +6000）＋ワザ「二番戦陣」+3000＋ブースト「レオまる」+2000）'),'HB02-030: ワザのパワー +3000 とブースト +2000 は2倍にしない（6000+6000+3000+2000=17000） '+JSON.stringify(L30.slice(0,700)));
  ok(!L30.includes('2倍の分') && !(await q()).includes('2倍にしますか'),'HB02-030: ブーストの分を2倍にするかは聞かない（依頼者の判断。rules_guess.md A-35）');
  await close();
  // ナナヒナの隣でないホロビト・相手のホロビトは2倍にならない
  await setup({line:[['HB02-030'],[],['HB02-032']], heart:H5},{line:[['HD01-001']], heart:H5});
  ok(!(await badges(0,0)).includes('パワー+'),'HB02-030: 上げる効果がなければ、パワーの印は付かない');
  await battle();
  ok((await log()).includes('自分 6000（印字 6000）'),'HB02-030: ホロビトの効果で上がっていなければ、印字の 6000 のまま');
  await close();

  // ===== HB02-065 焔掃合身 不死火翔（2026-12-29 受領）=====
  // このホロビトがバトルに勝ったとき、このホロビトより後ろのラインにいるすべての相手のホロビトに1ダメージを与える。（勝ったときの効果は、トリガーより先に発動する）
  await setup({line:[[],['HB02-065']], heart:H5},{line:[['HD02-003'],['HD01-001'],['HD01-004'],[{k:'HD02-003',turned:true}],[{k:'HD01-007',turned:true}]], heart:H5});
  await battle();
  s=await S(); let L65=await log();
  ok(L65.includes('第2ラインより後ろのラインにいる相手のホロビト かたきらうわ・つくものジャンボ・Jr. 赤えい に 1 ダメージ'),'HB02-065: 勝ったとき、後ろのライン（第3〜5ライン）の相手のホロビト全てに1ダメージ '+JSON.stringify(L65.slice(-500)));
  ok(s.players[1].line[2][0].turned && !s.players[1].line[3].length && s.players[1].grave.some(c=>c.key==='HD02-003'),'HB02-065: 縦向きのホロビトはダウンし、ダウンしていたホロビトは破壊されて墓地へ');
  ok(s.players[1].line[4].length===1 && s.players[1].line[4][0].turned && L65.includes('「Jr. 赤えい」は「このホロビトは破壊されない」を持つため、ダウンしたまま残る'),'HB02-065: 「破壊されない」を持つホロビトは、ダウンしたまま残る');
  ok(s.players[1].line[0].length===1 && !s.players[1].line[0][0].turned,'HB02-065: 前のライン（第1ライン）の相手のホロビトには与えない');
  ok(L65.indexOf('後ろのラインにいる相手のホロビト')>=0 && L65.indexOf('後ろのラインにいる相手のホロビト') < L65.indexOf('相手が受けるダメージ：2（ダブルダメージ 2）') && (await q()).includes('チェック処理'),'HB02-065: 勝ったときの効果を、バトルのダメージとチェック（トリガー）より先に処理する（印字の注記）');
  await close();
  // 後ろのラインに相手のホロビトがいなければ何も起きない。第5ラインなら後ろのラインがない
  await setup({line:[[],[],[],[],['HB02-065']], heart:H5},{line:[['HD02-003'],[],[],[],['HD01-001']], heart:H5});
  await battle();
  s=await S();
  ok((await log()).includes('第5ラインより後ろのラインに、相手のホロビトはいない') && !s.players[1].line[0][0].turned,'HB02-065: 第5ラインで勝っても、後ろのラインがないのでダメージは与えない');
  await close();
  // 負けたときは発動しない
  await setup({line:[['HB02-065']], heart:H5},{line:[['HB01-061'],['HD01-001']], heart:H5});
  await battle();
  s=await S();
  ok(!(await log()).includes('後ろのライン') && !s.players[1].line[1][0].turned,'HB02-065: バトルに負けたときは発動しない（14000 対 18000）');
  await close();
  // ダメージでダウンした相手のホロビトの「ダウンしたとき」の効果は発動する
  await setup({line:[['HB02-065']], heart:H5},{line:[['HD01-001'],['HD03-002']], heart:H5, deck:['HD01-001','HD01-001']});
  await battle();
  ok((await log()).includes('【配管工アゲルとクラゲ火】ダウンした'),'HB02-065: この効果でダウンした相手のホロビトの「ダウンしたとき」の効果が発動する');
  await close();

  // ===== HB02-096 禍喰らい 呪白蛇（2026-12-31 受領）=====
  // エナ詠み ⑩ ・このホロビトのバトルが終わったとき、このホロビトを破壊する。・このホロビトは必ずバトルに勝つ。（両方のホロビトが効果により勝つなら、かわりに引き分け）
  const B10=Array(10).fill('HB01-074');
  await setup({line:[['HB02-096']], ena:B10, heart:H5},{line:[['HB01-061']], heart:H5});
  ok((await badges(0,0)).includes('必ずバトルに勝つ'),'HB02-096: 青のエナが10枚あれば「必ずバトルに勝つ」の印');
  await battle();
  s=await S(); let L96=await log();
  ok(L96.includes('自分 3000（印字 3000） 対 相手 18000（印字 18000）。「禍喰らい 呪白蛇」は必ずバトルに勝つ（印字の効果。パワーは比べない） → 自分の勝ち'),'HB02-096: パワー 3000 対 18000 でも、必ずバトルに勝つ '+JSON.stringify(L96.slice(0,500)));
  ok(s.players[1].line[0][0].turned && s.players[1].heart[4].turned && L96.includes('相手が受けるダメージ：1（基本 1）'),'HB02-096: 勝ったので、相手のホロビトとハートに1ダメージ');
  ok(!s.players[0].line[0].length && s.players[0].grave.some(c=>c.key==='HB02-096') && L96.includes('「禍喰らい 呪白蛇」を自分の効果で破壊し、墓地に置いた'),'HB02-096: バトルが終わったとき、このホロビトを破壊する（墓地へ）');
  await close();
  // 青のエナが9枚なら、効果を得ない（ふつうにパワーを比べて負ける。自分の効果では破壊されない）
  await setup({line:[['HB02-096']], ena:B10.slice(1), heart:H5},{line:[['HB01-061']], heart:H5});
  ok(!(await badges(0,0)).includes('必ずバトルに勝つ'),'HB02-096: 青のエナが9枚では印が付かない');
  await battle();
  s=await S();
  ok((await log()).includes('→ 相手の勝ち') && s.players[0].line[0].length===1 && s.players[0].line[0][0].turned && !(await log()).includes('自分の効果で破壊'),'HB02-096: エナ詠みを満たさなければ、パワーを比べて負け、バトルのあとも破壊されない（ダウンするだけ）');
  await close();
  // 両方が必ず勝つなら、かわりに引き分け
  await setup({line:[['HB02-096']], ena:B10, heart:H5},{line:[['HB02-096']], ena:B10, heart:H5});
  await battle();
  s=await S(); L96=await log();
  ok(L96.includes('両方のホロビトが効果により必ずバトルに勝つので、かわりに引き分け（印字の注記） → 引き分け') && L96.includes('引き分けなので、ハートはダメージを受けない'),'HB02-096: 両方のホロビトが必ず勝つなら、かわりに引き分け（ハートはダメージを受けない）');
  ok(!s.players[0].line[0].length && !s.players[1].line[0].length && s.players[0].grave.some(c=>c.key==='HB02-096') && s.players[1].grave.some(c=>c.key==='HB02-096'),'HB02-096: 引き分けでお互いダウンし、バトルが終わったときにどちらも破壊される');
  await close();
  // 相手のホロビトがいないライン（不戦勝）でも、バトルが終わったときに破壊される
  await setup({line:[['HB02-096']], ena:B10, heart:H5},{heart:H5});
  await battle();
  s=await S();
  ok(!s.players[0].line[0].length && s.players[1].heart[4].turned && (await log()).includes('自分の効果で破壊'),'HB02-096: 不戦勝でも、バトルが終わったときに破壊される');
  await close();
  // ワザを使っても結果は変わらない（相手が 18000 のままでも勝つ）。結果の画面に理由を出す
  await setup({line:[['HB02-096']], ena:B10, heart:H5},{line:[['HB01-061']], heart:H5});
  await p.evaluate(()=>{ state.phase=1; render(); }); await p.click('#btnPhase'); await wait(600);
  ok((await q()).includes('「禍喰らい 呪白蛇」は必ずバトルに勝つ（印字の効果。パワーは比べない） → 自分の勝ち'),'HB02-096: 結果の画面に「必ずバトルに勝つ」と理由を出す '+JSON.stringify((await q()).slice(0,200)));
  await close();

  // 「破壊されない」効果が適用されているなら、自分の「破壊する」効果も受けない（総合ルール 9.11.1。依頼者の確認 2026-12-31）。
  // いまのカードに、ほかのホロビトへ「破壊されない」を与えるものはないので、判定の関数を差し替えて確かめる
  await setup({line:[['HB02-096']], ena:B10, heart:H5},{line:[['HB01-061']], heart:H5});
  await p.evaluate(()=>{ window.__ind=indestructibleSt; indestructibleSt=function(c){ return cardDef(c) && cardDef(c).id==='HB02-096' ? 'on' : window.__ind(c); }; });
  await battle();
  s=await S();
  ok(s.players[0].line[0].length===1 && !s.players[0].grave.some(c=>c.key==='HB02-096') && (await log()).includes('自分の「破壊する」効果も受けない（総合ルール 9.11.1）'),'HB02-096: 「破壊されない」が適用されているなら、バトルが終わったときの自分の効果でも破壊されない');
  await p.evaluate(()=>{ indestructibleSt=window.__ind; });
  await close();

  // ===== HB02-066 禍翼双重 羅鬼雲斎（2027-01-01 受領）=====
  // ダブルオーバービート／このホロビトがダブルオーバービートで出たラウンド中、このホロビトのパワーは+15000される。／トリプルダメージ／このホロビトにはオーバービートできない。
  const G7=Array(7).fill('HD02-001');
  await setup({hand:['HB02-066'], line:[['HD02-004'],['HD02-011']], ena:G7, heart:H5},{line:[['HB01-061']], heart:H5});
  await tap(await inZone(0,'hand','HB02-066'));
  const dob66=await p.evaluate(()=>[...document.querySelectorAll('#sheet button[data-dob]')].map(b=>({i:b.dataset.dob,dis:b.disabled,t:b.textContent})));
  ok(dob66.length>=1 && !dob66[0].dis && dob66[0].t.includes('エナ 7'),'HB02-066: コスト15 −（2体のコストの合計 3＋5）＝ エナ 7 でダブルオーバービートできる '+JSON.stringify(dob66));
  await click('button[data-dob="0"]');
  await ans(0); await wait(300);
  await ans(0); await wait(300);
  s=await S();
  ok(s.players[0].line[0].length===3 && s.players[0].line[0][2].key==='HB02-066' && s.players[0].ena.every(e=>e.turned),'HB02-066: 第1ラインにダブルオーバービートで出る（エナ7枚を使用済みに） '+JSON.stringify(s.players[0].line.map(st=>st.map(c=>c.key))));
  await close();
  ok((await badges(0,0)).includes('+15000') && (await badges(0,0)).includes('トリプルダメージ') && (await badges(0,0)).includes('オーバービートされない'),'HB02-066: ダブルオーバービートで出たラウンド中は「+15000」の印。「トリプルダメージ」「オーバービートされない」の印も出る '+(await badges(0,0)));
  ok(await p.evaluate(()=>aiLinePow(0,0,lineTop(0,0)))===30000,'HB02-066: AI の見積もりでも、出たラウンド中のパワーは 30000');
  await battle();
  let L66=await log();
  ok(L66.includes('自分 30000（印字 15000＋効果 +15000（ダブルオーバービートで出たラウンド）') && L66.includes('→ 自分の勝ち') && L66.includes('受けるダメージ：3'),'HB02-066: バトルでは 15000＋15000＝30000 で 18000 に勝ち、相手プレイヤーに3ダメージ '+JSON.stringify(L66.slice(-700)));
  await close();
  // 次のラウンドには +15000 されない
  await setup({line:[['HD02-004','HD02-011','HB02-066']], heart:H5},{line:[['HB01-061']], heart:H5});
  await p.evaluate(()=>{ lineTop(0,0).dobRound=state.round; render(); });
  ok((await badges(0,0)).includes('+15000'),'HB02-066: （準備）ダブルオーバービートで出たラウンド');
  await p.evaluate(()=>{ state.round++; render(); });
  ok(!(await badges(0,0)).includes('+15000') && await p.evaluate(()=>aiLinePow(0,0,lineTop(0,0)))===15000,'HB02-066: 次のラウンドには +15000 されない（パワー 15000）');
  await battle();
  ok((await log()).includes('自分 15000（印字 15000。') && (await log()).includes('→ 相手の勝ち'),'HB02-066: 次のラウンドのバトルは 15000 対 18000 で負ける');
  await close();
  // トリガーなどの効果で、通常のオーバービートで出たときは +15000 されない。ダブルオーバービートを選べば +15000 される
  await setup({hand:['HB02-066'], line:[['HD02-004'],['HD02-011']], heart:H5},{heart:H5});
  await p.evaluate(()=>{ pickOver(0, state.players[0].hand[0], function(){}, function(){}); });
  await wait(300);
  await choose('通常のオーバービート'); await wait(300);
  pk=await picks(); if (pk.length) await tap(pk[0]);
  await wait(400);
  s=await S();
  ok(s.players[0].line.some(st=>st.length===2 && st[1].key==='HB02-066') && !(await badges(0,s.players[0].line.findIndex(st=>st.length===2))).includes('+15000'),'HB02-066: 効果による通常のオーバービートで出たときは、+15000 されない '+JSON.stringify(s.players[0].line.map(st=>st.map(c=>c.key))));
  await close();

  ok(errs.length===0,'JSエラーなし '+errs.join(' | '));
  await b.close();
  await H.finish();
})();
