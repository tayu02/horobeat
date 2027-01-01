// 相手を AI にする（依頼者の指示 2026-10-22「AIが対戦相手にしてくれるように」。シミュレーター内蔵のAI）
// AI が決めるのは、プレイヤーが選ぶことだけ（引き直す・エナチャージ・どのホロビトをどこへ・ワザ／ブースト・トリガー・効果で選ぶカード）。
// ルールが未確定でシミュレーターが聞くことは、AI の番でも人に聞く。
// 強さは2つ（2026-10-22「3です」= トークンを使わずに強くする）: 「かんたん」（その場でいちばん伸びる出し方）と「ふつう」（バトルの結果を見通す）。
// 2〜8 は「かんたん」の考え方を、11 は「ふつう」の考え方（引き分け狙い・ワザの配分・負けラインへの重ね・トドメ）を確かめる。
// 強さの比較は tools/ai-bench.cjs（AI どうしの対戦の勝率）、重みの探索は tools/ai-tune.cjs
const H = require('./harness.cjs');
const { devices, ok } = H;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function run(label, viewport, touch, full){
  console.log('\n=== '+label+' ===');
  const b=await H.launch();
  const ctx=await b.newContext({...(touch?devices['iPhone 13']:{}),viewport,hasTouch:!!touch,isMobile:!!touch});
  const p=await ctx.newPage(); H.watch(p, label); const errs=[]; p.on('pageerror',e=>errs.push(String(e)));
  await p.goto(H.URL);
  const S=()=>p.evaluate(()=>state);
  const log=()=>p.evaluate(()=>fxLines.join(' / '));
  const q=()=>p.evaluate(()=>document.querySelector('#sheet .fxq')?.textContent||'');
  const sheetOpen=()=>p.evaluate(()=>sheetWrap.classList.contains('on'));
  const top=(s,pi,li)=>{ const st=s.players[pi].line[li]; return st[st.length-1]; };
  // 条件がそろうまで待つ（AI は少し待ってから動くため）
  const until=async(fn,ms,arg)=>{ const t0=Date.now(); while(Date.now()-t0<(ms||5000)){ if(await p.evaluate(fn,arg)) return true; await wait(30); } return false; };
  const aiIdle=()=>until(()=>!aiBusy&&!aiTimer,5000);
  // バトルの結果の画面（「続ける」）は人が押して進める
  const settle=async()=>{ for(let i=0;i<12;i++){ await aiIdle(); await wait(60); if(!(await p.$('#sheet [data-kind="result"]'))) return; await wait(450); await p.click('#sheet [data-kind="result"] button[data-fxa="0"]'); await wait(120); } };
  // 盤面を組む（ここだけスクリプト）。heart は数（裏向きの未確定カード）か、カードの配列
  const setup=async(me,opp,ex)=>{
    await p.evaluate(([me,opp,ex])=>{
      let n=0; const mk=(k,o,e)=>Object.assign({uid:'I'+(n++),owner:o,key:k,up:true,turned:false,note:''},e||{});
      const P=(spec,o)=>{ const pl={heart:[],waza:[],ena:[],hand:[],grave:[],deck:[],line:[[],[],[],[],[]],decklist:{}};
        for(let i=0;i<(spec.deckN===undefined?10:spec.deckN);i++) pl.deck.push(mk(null,o,{up:false}));
        const hs=spec.heart===undefined?5:spec.heart;
        if(typeof hs==='number') for(let i=0;i<hs;i++) pl.heart.push(mk(null,o,{up:false}));
        else hs.forEach(k=>pl.heart.push(typeof k==='string'?mk(k,o,{up:false}):mk(k.k,o,Object.assign({up:false},k))));
        for(const z of ['hand','ena','grave','waza']) (spec[z]||[]).forEach(k=>pl[z].push(typeof k==='string'?mk(k,o):mk(k.k,o,k)));
        (spec.line||[]).forEach((st,i)=>st.forEach(k=>pl.line[i].push(typeof k==='string'?mk(k,o):mk(k.k,o,k))));
        Object.assign(pl, spec.flags||{});
        return pl; };
      aiEpoch++; if(aiTimer){ clearTimeout(aiTimer); aiTimer=null; } aiBusy=false; aiPaused=false; aiMemo={};
      state=Object.assign({v:3,round:1,phase:1,first:0,fxAuto:true,players:[P(me,0),P(opp,1)]},ex||{});
      undoStack=[]; picking=null; fxAsk=null; fxClear(); closeSheet();
      document.querySelectorAll('details.doc').forEach(d=>d.open=false); render();
    },[me,opp,ex||{}]);
  };
  const delay=ms=>p.evaluate(ms=>{ AI_DELAY=ms; },ms);
  // 上部の「相手: …」から選ぶ（シートが開いて 0.4 秒は押しても効かない）
  const pickAi=async lv=>{ await p.click('#btnAi'); await wait(450); await p.click(`#sheet button[data-ailv="${lv}"]`); await wait(80); };

  // ---- 1. 切り替え ----
  ok((await p.textContent('#btnAi'))==='相手: 人' && !(await p.evaluate(()=>ui.ai)),'はじめは「相手: 人」（AI は動かない）');
  await p.click('#btnAi'); await wait(450);
  ok(await p.evaluate(()=>[...document.querySelectorAll('#sheet button[data-ailv]')].map(b=>b.dataset.ailv).join())===',normal,easy','押すと、相手を「人／AI ふつう／AI かんたん」から選ぶシートが開く');
  ok((await p.textContent('#sheet')).includes('AI の番でもあなたに聞きます'),'シートに、ルールが未確定のことは AI の番でも人に聞くと書いてある');
  await p.click('#sheet button[data-ailv="normal"]'); await wait(80);
  ok((await p.textContent('#btnAi'))==='相手: AI ふつう' && await p.evaluate(()=>ui.ai==='normal'),'「AI ふつう」を選ぶと「相手: AI ふつう」になる');
  ok((await log()).includes('AI の番でもあなたに聞きます'),'記録にも、ルールが未確定のことは AI の番でも人に聞く、と出る');
  // 読み込みが終わるのを待つ（決め打ちの待ち時間だと、込み合っているときに間に合わないことがあった）
  // 2026-11-14 と 2026-11-20 に、試験を20本並列で回しているときに1回ずつ落ちた（test-results/history.log）。
  // 2026-11-20 には「待ち時間が 8 秒では足りない」と見て 30 秒に広げたが、その見立ては誤りだった可能性が高い:
  // 2026-11-23 に deckbuilder で同じ形の失敗（再読み込みのあと、保存が丸ごと無い）が出た。待ち時間では直らないので、
  // 保存が別のページからも読めることを確かめてから再読み込みする（harness.cjs の reloadSaved）
  await H.reloadSaved(p); await until(()=>document.getElementById('btnAi')?.textContent==='相手: AI ふつう',30000);
  ok((await p.textContent('#btnAi'))==='相手: AI ふつう','再読み込みしても AI のまま（この端末の設定）');
  // 以前の保存（相手を AI にするかどうかだけ）は「ふつう」として読む
  await p.evaluate(()=>{ localStorage.setItem('horobeat-sim-ui', JSON.stringify({view:'play',deckPi:0,f:{},ai:true})); });
  await H.reloadSaved(p); await until(()=>document.getElementById('btnAi')?.textContent==='相手: AI ふつう',30000);
  ok((await p.textContent('#btnAi'))==='相手: AI ふつう','以前の保存（ai: true）は「AI ふつう」として読む');
  await pickAi('easy');
  ok((await p.textContent('#btnAi'))==='相手: AI かんたん' && await p.evaluate(()=>ui.ai==='easy'),'「AI かんたん」も選べる（2〜8 は「かんたん」で確かめる）');
  await delay(40);

  // ---- 2. 準備④: 引き直すか ----
  await setup({hand:['HD01-004']},{hand:['HD02-004','HD02-007','HD02-008','HD02-011','HD02-014','HB01-061']},{phase:-1,prep:'mull'});
  ok(await until(()=>!!state.players[1].mull),'準備④: AI は自分で引き直すかを決める');
  let s=await S();
  ok(s.players[1].mull==='redraw' && (await log()).includes('コスト2以下のホロビトがないので、引き直す'),'コスト2以下のホロビトが手札になければ引き直す');
  ok(!s.players[0].mull && await p.$('#flow button[data-prep="mull"][data-pi="0"]'),'自分（人）の分は自分で選ぶ（ボタンが残る）');
  await setup({hand:['HD01-004']},{hand:['HD02-003','HB01-061']},{phase:-1,prep:'mull'});
  ok(await until(()=>!!state.players[1].mull) && (await S()).players[1].mull==='keep','コスト2以下のホロビトがあれば引き直さない');

  // ---- 3. 召喚フェイズ（AI が先手）: エナチャージ → 出す → フェイズ送り ----
  await delay(300);
  await setup({},{hand:['HD02-003','HD02-004','HB01-061'], ena:['HD02-001']},{phase:0,first:1});
  ok((await p.textContent('#flow')).includes('（AI）の召喚フェイズ') && (await p.textContent('#flow')).includes('考えています'),'AI の番は「相手（AI）の召喚フェイズ：考えています…」と出る');
  ok(await p.evaluate(()=>document.getElementById('btnPhase').disabled),'AI の番は「フェイズ送り」を押せない');
  ok(await until(()=>state.phase===1,6000),'AI は自分の召喚フェイズを終えると、自分でフェイズを送る');
  s=await S();
  ok(s.players[1].ena.some(c=>c.key==='HB01-061') && s.players[1].enaCharged,'エナチャージ: しばらく出せない高いカード（コスト10）をエナにする');
  ok(top(s,1,0)&&top(s,1,0).key==='HD02-003' && s.players[1].ena.filter(c=>c.turned).length===2,'出せるホロビト（つくものジャンボ・コスト2）を第1ラインに出し、エナ2枚を使用済みにする');
  ok(s.players[1].hand.length===1 && s.players[1].hand[0].key==='HD02-004','エナが足りないカード（コスト3）は出さない');
  const L=await log();
  ok(L.includes('（AI）：エナチャージ') && L.includes('（AI）：「つくものジャンボ」を第1ラインに出す') && L.includes('召喚フェイズを終える'),'AI が何をしたかが記録に残る（フェイズを送っても消えない）');
  ok(await p.evaluate(()=>!document.getElementById('btnPhase').disabled) && (await p.textContent('#flow')).includes('自分の番'),'自分（人）の番になると「フェイズ送り」を押せる');
  await delay(40);

  // ---- 4. オーバービート: どのラインにも重ねられる。ダウンしているホロビトを選ぶ（よくある質問・入門⑫）----
  await setup({},{hand:['HD02-004'], ena:['HD02-001','HD02-001','HD02-001'], line:[['HD02-003'],['HD02-001'],[{k:'HD02-009',turned:true}],['HD02-002'],['HD02-003']], flags:{enaCharged:true}},{phase:0,first:1});
  ok(await until(()=>state.phase===1,6000),'AI が召喚フェイズを終える');
  s=await S();
  ok(s.players[1].line[2].length===2 && top(s,1,2).key==='HD02-004' && !s.players[1].line[2][0].turned,'ラインが埋まっていれば、ダウンしているホロビト（第3ライン）の上にオーバービートし、ダウンが解ける');
  ok((await log()).includes('第3ラインに「すやすやジャンボ」の上にオーバービートで出す'),'記録: どのラインのどのホロビトに重ねたか');
  // ---- 4a. はたらけ！ カワウソ(HB02-088): AI が出すと、効果で AI の召喚フェイズが終わる。フェイズが二重に進まないこと ----
  await setup({},{hand:['HB02-088'], ena:['HB01-074','HB01-074','HB01-074',{k:'HB01-074',turned:true}], flags:{enaCharged:true}},{phase:0,first:1});
  ok(await until(()=>state.phase===1,6000),'AI がカワウソを出すと、フェイズを終了して相手（人）の召喚フェイズへ進む');
  await wait(800);
  s=await S();
  ok(s.phase===1 && s.round===1 && s.players[1].line[0].length===1 && s.players[1].line[0][0].key==='HB02-088','フェイズは1つだけ進む（人の召喚フェイズで止まる）');
  // ---- 4b. ダブルオーバービート（HB02-033。総合ルール Ver.26.12.15 9.13。依頼者の指示「使えていいですよ」で AI も使う）----
  // ラインが埋まっていて、ふつうのオーバービートはエナが足りない（10−2＝8 > 6）。ダブルオーバービートなら出せる
  const R6=['HD01-001','HD01-001','HD01-001','HD01-001','HD01-001','HD01-001'];
  await setup({},{hand:['HB02-033'], ena:R6, line:[['HD01-001'],['HB01-001'],['HD01-005'],['HD01-005'],['HD01-001']], flags:{enaCharged:true}},{phase:0,first:1});
  ok(await until(()=>state.phase===1,6000),'AI が召喚フェイズを終える');
  s=await S();
  const dobL=s.players[1].line.map(st=>st.map(c=>c.key));
  const dobAt=dobL.findIndex(st=>st[st.length-1]==='HB02-033');
  ok(dobAt>=0 && dobL[dobAt].length===3 && !dobL[dobAt+1].length && dobL.filter(st=>!st.length).length===1 && !s.players[1].hand.length,'AI: ダブルオーバービートで出す（2体を重ね、前のラインに出す。空いた後ろのラインは詰めない。総合ルール 9.13） '+JSON.stringify(dobL));
  ok((await log()).includes('ダブルオーバービートで出す') && s.players[1].ena.filter(c=>c.turned).length===10-dobL[dobAt].slice(0,2).reduce((n,k)=>n+({'HD01-001':2,'HB01-001':2,'HD01-005':3})[k],0),'AI: 記録に残り、エナは 10 −（2体のコストの合計）枚だけ使う');
  await pickAi('normal');
  await setup({},{hand:['HB02-033'], ena:R6, line:[['HD01-001'],['HB01-001'],['HD01-005'],['HD01-005'],['HD01-001']], flags:{enaCharged:true}},{phase:0,first:1});
  ok(await until(()=>state.phase===1,6000),'「ふつう」の AI も召喚フェイズを終える');
  s=await S();
  ok(s.players[1].line.some(st=>st.length===3 && st[2].key==='HB02-033') && s.players[1].line.filter(st=>!st.length).length===1,'「ふつう」: 仮に重ねて見通しを数え、ダブルオーバービートで出す');
  await pickAi('easy');

  // ---- 5. バトル: ワザ・ブースト（AI が先手なので先に使う）----
  // 4000 対 4000: 上回れるもののうち、いちばん安いもの（ブースト 1エナ +2000）を使う
  await setup({line:[['HD01-004']]},{line:[['HD02-003']], hand:['HD02-008','HD02-009'], ena:['HD02-001','HD02-001']},{phase:1,first:1});
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok((await log()).includes('ブースト「すやすやジャンボ」を使う') && !s.players[1].hand.some(c=>c.key==='HD02-009') && s.players[1].hand.some(c=>c.key==='HD02-008'),'同じパワーなら、上回れるもののうちいちばん安いブーストを使う（ワザは残す）');
  ok(top(s,0,0).turned && s.players[0].heart[4].turned && !top(s,1,0).turned,'AI が勝ち、自分のホロビトとハートがダメージを受ける');
  // 上回っていれば使わない
  await setup({line:[['HD01-004']]},{line:[['HD02-004']], hand:['HD02-008'], ena:['HD02-001','HD02-001']},{phase:1,first:1});
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok((await log()).includes('パワーで上回っている') && s.players[1].hand.some(c=>c.key==='HD02-008'),'パワーで上回っていれば、ワザは使わない');
  // 届かなければ使わない
  await setup({line:[['HB01-061']]},{line:[['HD02-003']], hand:['HD02-008'], ena:['HD02-001','HD02-001']},{phase:1,first:1});
  await p.click('#btnPhase'); await settle();
  ok((await log()).includes('使っても上回れない') && (await S()).players[1].hand.some(c=>c.key==='HD02-008'),'使っても上回れない（4000+5000 対 18000）ならワザは使わない');
  // 人の番は人が選ぶ（自分が先手なら、ワザの質問が自分に出る）
  // 自分が先手の召喚フェイズから始める（送ると AI（後手）の召喚フェイズ）。
  // 以前は AI の召喚フェイズの盤面を作ってから自分の番に書き換えていて、その間に AI が動いてバトルまで進むことがあった
  await setup({line:[['HD01-004']], hand:['PR-013'], ena:['HD01-001','HD01-001']},{line:[['HD02-003']]},{phase:0,first:0,prep:'done'});
  await p.click('#btnPhase');
  ok(await until(()=>state.phase===2,6000),'AI（後手）が召喚フェイズを終えると、バトルフェイズに入る');
  ok(await until(()=>sheetWrap.classList.contains('on'),3000) && (await q()).includes('いまは自分の番'),'バトルのワザの番が自分なら、自分に聞く');
  await p.click('#sheet button[data-fxa="-1"]'); await wait(100);

  // ---- 6. ハートのトリガー（AI のハートが破壊された）----
  // ドロートリガー: 使う（墓地へ置き、3枚引く）。AI（後手）の召喚フェイズから自分でフェイズを送ってバトルへ
  await setup({line:[['HB01-001']]},{line:[['HD02-001']], heart:['HD02-003','HD02-003','HD02-003','HD02-003',{k:'HD02-008',turned:true}], flags:{enaCharged:true}},{phase:1,first:0});
  ok(await until(()=>state.phase===2,6000),'AI が召喚フェイズを送る');
  await settle();
  s=await S();
  ok(s.players[1].grave.some(c=>c.key==='HD02-008') && s.players[1].hand.length===3 && (await log()).includes('ドロートリガー'),'AI のハートが破壊されたら、ドロートリガーを使う（墓地へ置き、3枚引く）');
  // トリガーを使わない（山札が少ないのでドロートリガーを使わない）: 相手に見せずに手札に加える（依頼者の判断 2026-10-22）。
  // AI の手札を伏せているので、記録にもカードの名前とトリガーの種類を出さない
  await setup({line:[['HB01-001']]},{line:[['HD02-001']], deckN:2, heart:['HD02-003','HD02-003','HD02-003','HD02-003',{k:'HD02-008',turned:true}], flags:{enaCharged:true}},{phase:1,first:0});
  ok(await until(()=>state.phase===2,6000),'AI が召喚フェイズを送る');
  await settle();
  s=await S();
  const L6=await log();
  ok(s.players[1].hand.some(c=>c.key==='HD02-008') && L6.includes('トリガーは使わずに、ハートのカードを手札に加える'),'山札が少ないと、ドロートリガーは使わずに手札に加える');
  ok(!L6.includes('翠炎よ') && !L6.includes('ドロートリガーは使わず'),'トリガーを使わないときは、相手に見せない（記録にカードの名前もトリガーの種類も出さない）');
  // エントリートリガー: 空いているラインに出す（質問は出さない）
  await setup({line:[['HB01-001']]},{line:[['HD02-001'],['HD02-001']], heart:['HD02-003','HD02-003','HD02-003','HD02-003',{k:'HD02-004',turned:true}], flags:{enaCharged:true}},{phase:1,first:0});
  ok(await until(()=>state.phase===2,6000),'AI が召喚フェイズを送る');
  await settle();
  s=await S();
  ok(top(s,1,2)&&top(s,1,2).key==='HD02-004' && (await log()).includes('エントリーT を使う'),
     'エントリートリガー: 空いているラインの1番前（第3ライン）に出す（しなずいさまはラインにいるとコスト3なので、コスト3の怪鳥ふらり火と理系インテは重ねられない。総合ルール 6.2.5.5.1.1）');
  // オーバートリガー: ダウンしているホロビトの上に重ねる
  await setup({line:[['HB01-061'],['HB01-061']]},{line:[['HD02-001'],[{k:'HD02-003',turned:true}],['HD02-001'],['HD02-001'],['HD02-001']], heart:['HD02-003','HD02-003','HD02-003','HD02-003',{k:'HD02-005',turned:true}], flags:{enaCharged:true}},{phase:1,first:0});
  ok(await until(()=>state.phase===2,6000),'AI が召喚フェイズを送る');
  await settle();
  s=await S();
  ok((await log()).includes('「ヒトダマモルン」を「つくものジャンボ」の上にオーバービートで出す'),'オーバートリガー: ダウンしているホロビト（つくものジャンボ）の上に重ねる');

  // ---- 7. 判定できないことは、AI の番でも人に聞く（AI のホロビトのパワーの条件。ラインに未確定カードがあると数が決まらない）----
  await setup({line:[['HB01-061']]},{line:[['HD01-015'],['HD02-001'],['HD02-001'],[{k:null}]], flags:{enaCharged:true}},{phase:1,first:0});
  ok(await until(()=>state.phase===2,6000),'AI が召喚フェイズを送る');
  ok(await until(()=>sheetWrap.classList.contains('on')&&document.querySelector('#sheet .fxq')?.textContent.includes('4体以上'),6000),'AI のホロビトのパワーの条件が判定できなければ、人に聞く');
  await wait(400);
  ok(await sheetOpen() && (await q()).includes('4体以上'),'AI はその質問に答えない（しばらく待っても開いたまま）');
  await p.waitForTimeout(450); await p.locator('#sheet button[data-fxa]',{hasText:'満たしていない'}).click(); await settle();
  ok((await log()).includes('相手 6000'),'人が答えると続く（満たしていない → 6000）');

  // ---- 8. 「戻す」のあと、AI の番なら止める（「AIを進める」で続ける）----
  await delay(500);
  await setup({},{hand:['HD02-003','HD02-004','HB01-061'], ena:['HD02-001']},{phase:0,first:1});
  ok(await until(()=>state.players[1].enaCharged,4000),'AI がエナチャージする');
  await p.click('#btnUndo'); await wait(80);
  ok(await p.evaluate(()=>aiPaused) && (await p.textContent('#flow')).includes('止めています') && await p.$('#flow button[data-flow="ai"]'),'「戻す」で AI の番に戻ると、AI は止まり「AIを進める」が出る');
  ok(!(await S()).players[1].enaCharged,'エナチャージが取り消されている');
  ok(await p.evaluate(()=>!document.getElementById('btnPhase').disabled),'止めている間は「フェイズ送り」を押せる（人が代わりに進められる）');
  await wait(900);
  ok(!(await S()).players[1].enaCharged,'止めている間、AI は動かない');
  await delay(40);
  await p.click('#flow button[data-flow="ai"]');
  ok(await until(()=>state.phase===1,6000) && (await S()).players[1].enaCharged,'「AIを進める」で続きを行う');

  // ---- 8b. AI の手札を伏せる（既定）。触れない。見せるにもできる。勝敗が決まったら見せる ----
  await setup({},{hand:['HD02-003','HD02-004','HB01-061'], ena:['HD02-001']},{phase:1,first:1});
  let hid=await p.evaluate(()=>({ n:document.querySelectorAll('#side-1 .z-hand .card.hid').length, names:document.querySelector('#side-1 .z-hand').textContent }));
  ok(hid.n===3 && !hid.names.includes('つくものジャンボ') && !hid.names.includes('樹霊千年'),'AI の手札は伏せて（裏向きで）表示し、名前は出さない');
  ok(await p.evaluate(()=>!!state.players[1].hand.every(c=>c.up)),'伏せるのは表示だけ（カードの向きは変えない）');
  await p.locator('#side-1 .z-hand .card.hid').first().click(); await wait(300);
  ok(!(await sheetOpen()),'伏せた AI の手札をタップしても中身は出ない');
  await p.click('#btnAi'); await wait(450);
  ok(await p.$('#sheet button[data-aihide="1"].primary'),'相手を選ぶシートに「AI の手札: 伏せる／見せる」がある（いまは伏せる）');
  await p.click('#sheet button[data-aihide="0"]'); await wait(80);
  ok((await p.textContent('#side-1 .z-hand')).includes('つくものジャンボ') && await p.evaluate(()=>ui.aiHide===false),'「見せる」にすると AI の手札が見える');
  await p.click('#btnAi'); await wait(450); await p.click('#sheet button[data-aihide="1"]'); await wait(80);
  await p.evaluate(()=>{ state.winner=0; state.winWhy='試験'; render(); });
  ok((await p.textContent('#side-1 .z-hand')).includes('つくものジャンボ'),'勝敗が決まったら AI の手札を見せる');
  await p.evaluate(()=>{ delete state.winner; render(); });

  // ---- 9. 人に戻すと動かない ----
  await pickAi('');
  ok((await p.textContent('#btnAi'))==='相手: 人','「人」を選ぶと「相手: 人」に戻る');
  await setup({},{hand:['HD02-003'], ena:['HD02-001','HD02-001']},{phase:0,first:1});
  await wait(500);
  s=await S();
  ok(s.phase===0 && !s.players[1].enaCharged && !s.players[1].line[0].length && !(await p.textContent('#flow')).includes('AI'),'相手が人なら、相手の番でも自動では動かない');

  // ---- 11. 「ふつう」: バトルの結果を見通して選ぶ ----
  await pickAi('normal');
  // 勝てないが、ブーストで引き分けにできる（4000+2000 対 6000）→ 使う（ハートへのダメージを防ぐ）。「かんたん」は上回れないので使わない
  await setup({line:[['HD01-012']]},{line:[['HD02-003']], hand:['HD02-009'], ena:['HD02-001']},{phase:1,first:1});
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok((await log()).includes('引き分けにする') && !s.players[1].hand.some(c=>c.key==='HD02-009'),'「ふつう」: 勝てなくても、ブーストで引き分けにできるなら使う');
  ok(s.players[1].heart.every(c=>!c.turned) && top(s,0,0).turned && top(s,1,0).turned,'引き分けなので AI のハートはダメージを受けず、お互いのホロビトがダウンする');
  // ワザ・ブーストの配分: 1枚しかないブースト（+2000）を、引き分けにしかならない第1ライン（4000 対 6000）ではなく、
  // 勝ちに変えられる第2ライン（4000 対 5000）に回す
  await setup({line:[['HD02-007'],['HD02-004']]},{line:[['HD02-003'],['HD02-003']], hand:['HD02-009'], ena:['HD02-001']},{phase:1,first:1});
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok((await log()).includes('あとのラインに回す'),'「ふつう」: 第1ラインでは使わず、あとのラインに回す');
  ok(!s.players[1].hand.some(c=>c.key==='HD02-009') && top(s,0,1).turned && !top(s,1,1).turned,'第2ラインでブーストを使って勝つ（相手の第2ラインのホロビトがダウン）');
  ok(top(s,1,0).turned && s.players[0].heart.filter(c=>c.turned).length===1,'第1ラインは負け、第2ラインの勝ちで相手のハートにダメージ');
  // 出し方: 負けているラインに重ねて勝ちに変える（不戦勝のラインに重ねるより伸びる）
  // （第1ラインはすやすやジャンボ（コスト2）。しなずいさまはラインにいるとコスト3なので、コスト3の怪鳥ふらり火と理系インテは重ねられない。総合ルール 6.2.5.5.1.1）
  await setup({line:[['HB01-001']]},{hand:['HD02-004'], ena:['HD02-001'], line:[['HD02-009'],['HD02-003']], flags:{enaCharged:true}},{phase:1,first:0});
  ok(await until(()=>state.phase===2,6000),'AI が召喚フェイズを終える');
  s=await S();
  ok(s.players[1].line[0].length===2 && top(s,1,0).key==='HD02-004','「ふつう」: 負けている第1ライン（2000 対 4000）に重ねて勝ちに変える（5000）');
  await p.evaluate(()=>{ fxAsk=null; closeSheet(); state.battle=null; render(); });
  // トドメ: 相手のハートが0枚なら、勝てる出し方を選ぶ（空いたラインに出せば不戦勝でトドメ）
  await setup({line:[['HB01-061']], heart:0},{hand:['HD02-001'], ena:['HD02-001','HD02-001'], line:[['HD02-003']], flags:{enaCharged:true}},{phase:1,first:0});
  ok(await until(()=>state.phase===2,6000),'AI が召喚フェイズを終える');
  s=await S();
  ok(top(s,1,1)&&top(s,1,1).key==='HD02-001','「ふつう」: 相手のハートが0枚なので、空いた第2ラインに出す（不戦勝でトドメになる）');
  await settle();
  ok((await S()).winner===1,'AI の勝ち（ハートが0枚のときのダメージ）');

  // ---- 10. 1ゲーム通して遊ぶ（自分の側は同じ考え方でスクリプトが動かす）----
  if(full){
    await p.evaluate(()=>{ AI_DELAY=15; state=newState(); undoStack=[]; loadStarter(0,'HB-SD01'); loadStarter(1,'HB-SD02'); fxClear(); render(); });
    await p.click('#flow button[data-prep="deal"][data-first="0"]');
    await p.click('#flow button[data-prep="mull"][data-pi="0"][data-redraw="0"]');
    const seen=new Set(); let steps=0;
    for(; steps<1500; steps++){
      await wait(25);
      const st=await p.evaluate(()=>({w:state.winner, ph:state.phase, act:activeOf(), sheet:sheetWrap.classList.contains('on'), pick:!!picking, busy:aiBusy||!!aiTimer,
        flow:document.getElementById('flow').textContent, opts:[...document.querySelectorAll('#sheet button[data-fxa]')].map(b=>b.textContent), log:fxLines.slice()}));
      st.log.forEach(x=>{ if(x.includes('（AI）')) seen.add(x.replace(/「[^」]*」/g,'「」').replace(/[0-9]+/g,'N')); });
      if(st.w!==undefined) break;
      if(st.sheet){
        await wait(420);
        if(await p.$('#sheet button[data-cfm]')){ await p.click('#sheet button[data-cfm]'); continue; }
        if(!st.opts.length){ const cl=await p.$('#sheet button[data-close="1"]'); if(cl) await cl.click(); continue; }
        let i=st.opts.findIndex(t=>t.includes('ワザの使用を終えて')); if(i<0) i=0;
        await p.click(`#sheet button[data-fxa="${i}"]`); continue;
      }
      if(st.pick){ await p.evaluate(()=>{ const u=Object.keys(picking.set)[0]; const pk=picking; picking=null; render(); pk.pick(u); }); continue; }
      if(st.busy) continue;
      if(st.ph===2 && st.flow.includes('バトルを続ける')){ await p.click('#flow button[data-flow="resume"]'); continue; }
      if(st.act===0){
        // 自分の召喚フェイズ: AI と同じ考え方で出してから送る
        await p.evaluate(()=>{ const P=state.players[0];
          if(!P.enaCharged&&!P.mainStarted){ const ch=aiChargePick(0); if(ch) enaCharge(ch.c.uid,0); }
          for(let k=0;k<6;k++){ const mv=aiBestPlay(0); if(!mv) break; aiMemoNow().bad[mv.c.uid+'@'+mv.idx]=true; playFromHand(mv.c.uid,0,mv.idx,true); if(fxAsk||picking) break; } });
        if(await p.evaluate(()=>!!(fxAsk||picking||sheetWrap.classList.contains('on')))) continue;
      }
      if(st.act===0 || st.ph===2 || st.ph===3){
        if(await p.evaluate(()=>!document.getElementById('btnPhase').disabled)){ await p.click('#btnPhase'); await wait(40); if(await p.$('#sheet button[data-cfm]')){ await wait(430); await p.click('#sheet button[data-cfm]'); } }
      }
    }
    s=await S();
    ok(s.winner!==undefined,'AI と1ゲーム通して遊べる（勝敗が決まる。'+(s.winner===1?'AI':'自分')+'の勝ち・ラウンド '+s.round+'・'+steps+' 手）');
    const kinds=[...seen];
    ok(['エナチャージ','出す','召喚フェイズを終える'].every(k=>kinds.some(x=>x.includes(k))),'AI がエナチャージし、ホロビトを出し、フェイズを送った');
    console.log('    AI の記録の種類: '+kinds.length+' 種'); if(process.env.AI_KINDS) console.log(kinds.join('\n'));
    ok(await p.evaluate(()=>document.getElementById('winov').classList.contains('on')),'1ゲーム終わると、勝ち負けの大きな表示が出る');
  }
  // 勝敗の大きな表示が出ていたら閉じてから、上のボタンを押す
  if(await p.evaluate(()=>document.getElementById('winov').classList.contains('on'))){ await p.click('#winov button[data-winclose]'); await wait(50); }
  // AI の 八参る 鬼灯&ガシャ(HB01-093): バトルが始まったとき、エナの青のワザを自分で選んで使う（コストは支払わない。2026-12-01 から自動）
  await pickAi('easy');
  await setup({line:[['HB01-001']]},{line:[['HB01-093']], ena:['HB01-085','HD01-001']},{first:0,phase:1});
  ok(await until(()=>state.phase===2,8000),'（HB01-093）AI が召喚フェイズを終えて、バトルフェイズに入る');
  // 自分（人）のハートが破壊されたときのチェック処理は、手札に加える（試験の手順）
  for(let i=0;i<30 && await p.evaluate(()=>!!state.battle);i++){
    await settle(); await wait(150);
    if (await p.evaluate(()=>(document.querySelector('#sheet h3')||{}).textContent==='チェック処理（トリガー）' && !!document.querySelector('#sheet button[data-fxa="0"]'))){
      await wait(450); await p.click('#sheet button[data-fxa="0"]'); await wait(150); }
  }
  const s93=await p.evaluate(()=>state);
  ok(!s93.battle && s93.players[1].grave.some(c=>c.key==='HB01-085') && !s93.players[1].ena.some(c=>c.key==='HB01-085') && s93.players[1].ena.filter(c=>c.key==='HD01-001').every(c=>!c.turned),
     'AI も「バトルが始まったとき」にエナの青のワザ（魂のまにまに）を使い、バトルのあと墓地へ置く。ほかのエナは使用済みにしない（コストは支払わない）');
  ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'横にはみ出さない');
  // AI の 闇蜘蛛連合 ヤソ&出雲(HB02-098): 自分の召喚フェイズが始まるとき、他のギャングのホロビト（ダウンしていない骸のガシャ）に1ダメージを与えて1枚引く（2026-12-21）
  await pickAi('easy');
  await setup({line:[['HB01-001']]},{line:[['HB02-098'],['HB01-074']], deckN:10},{first:0,phase:0,round:2});
  await p.click('#btnPhase'); await wait(100);
  ok(await until(()=>state.players[1].line[1][0] && state.players[1].line[1][0].turned && !state.players[1].line[0][0].turned && state.players[1].deck.length<=8,8000),
     '（HB02-098）AI が、召喚フェイズの初めに他のギャングのホロビトへ1ダメージを与え、効果とドローステップで2枚引く');
  // ---- 公式の遊び方の画像「その一 ワザを連打してパワーアップ！」「その二 エナを沢山貯めよう！」から足した考え方（2026-12-22）----
  await setup({},{});   // 前の試験で開いたままの画面を閉じる
  await pickAi('normal');
  const E=n=>Array(n).fill('HB01-074');   // 青のエナ（骸のガシャ）
  // その一: 義を持って天を統べる(+2000。共鳴：ジャスティスで +3000) を、くろぼ〜ちゃん(2000。ワザを使っているなら +3000) に使えば +8000。
  // 印字の +2000 だけで見ると 4000 対 9000 で届かないが、上乗せを数えれば 10000 で勝てる
  await setup({line:[['HB02-026']]},{line:[['HB01-067']], hand:['HB01-084'], ena:E(1)},{phase:1,first:1});
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok((await log()).includes('ワザ「義を持って天を統べる」を使う（2000 対 9000。+8000 で上回る'),'（その一）AI が、共鳴と「ワザを使っているなら」の上乗せを数えて、くろぼ〜ちゃんにワザを使う（+8000）');
  ok(top(s,0,0).turned && !top(s,1,0).turned && s.players[1].heart.every(c=>!c.turned),'（その一）くろぼ〜ちゃんが 10000 対 9000 で勝つ');
  // その一: 九郎坊&義彦 が召喚フェイズを終えたときに墓地から拾うワザは、先に並んでいる 石の上にも三念(+2000) ではなく、
  // ジャスティスのホロビトに使うと +5000 になる 義を持って天を統べる
  await setup({line:[['HB01-001']]},{line:[['HB01-096']], grave:['HB01-075','HB01-084'], ena:E(1), flags:{enaCharged:true}},{phase:1,first:0});
  ok(await until(()=>state.phase===2,8000),'（その一）AI が召喚フェイズを終える');
  await settle();
  s=await S();
  ok(s.players[1].grave.some(c=>c.key==='HB01-075') && !s.players[1].grave.some(c=>c.key==='HB01-084') && (await log()).includes('義を持って天を統べる を手札に戻した'),
     '（その一）AI の 九郎坊&義彦 が、墓地のコスト1のワザのうち、いちばんパワーが伸びる 義を持って天を統べる を手札に戻す');
  // その二: 行くも・ザ・ループ は使っても手札に戻るので、第1ライン（4000+3000 対 5000 で勝ち）で使い、戻ってきたら第2ライン（対 7000 を引き分け）でも使う
  await setup({line:[['HD02-004'],['HB01-074']]},{line:[['HD02-003'],['HD02-003']], hand:['HB01-095'], ena:E(4)},{phase:1,first:1});
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok(((await log()).match(/ワザ「行くも・ザ・ループ」を使う/g)||[]).length===2 && s.players[1].hand.some(c=>c.key==='HB01-095') && s.players[1].ena.every(c=>c.turned),
     '（その二）AI が 行くも・ザ・ループ を第1ラインで使い、手札に戻ってきたら第2ラインでもう一度使う（エナ4枚を使い、ワザは手札に残る）');
  ok(top(s,0,0).turned && top(s,0,1).turned && top(s,1,1).turned && s.players[1].heart.every(c=>!c.turned),'（その二）第1ラインは勝ち、第2ラインは引き分けにして、AI のハートはダメージを受けない');
  // その二: 滅獣 ガシャドクロ がいれば、バトルのあとにエナが未使用に戻る（そのあと4枚を使用済み）ので、その前に使うエナは損にならない。
  // エナ8枚を全部使う 麺合 チカラガツク(コスト8・10000。相手のいない第2ラインに出して不戦勝) も出す
  const E8=E(7).concat(['HD02-003']);   // 緑のカードを出すので、緑のエナを1枚混ぜる
  await setup({line:[['HB01-001']]},{line:[['HB01-099']], hand:['PR-024'], ena:E8, flags:{enaCharged:true}},{phase:1,first:0});
  ok(await until(()=>state.phase===2,8000),'（その二）AI が召喚フェイズを終える');
  await settle();
  s=await S();
  ok(s.players[1].line[1].some(c=>c.key==='PR-024'),'（その二）ガシャドクロがいるとき: エナを8枚使っても戻るので、麺合 チカラガツク を出す');
  ok(s.players[1].ena.filter(c=>c.turned).length===4 && s.players[1].ena.length===8,'（その二）ガシャドクロのバトルのあと、エナは全て未使用に戻り、4枚だけ使用済みになる');
  // ガシャドクロがいなければ（骸のガシャ）、同じ盤面でも出さない（エナを8枚使うと、エナドローで8枚引けなくなる）
  await setup({line:[['HB01-001']]},{line:[['HB01-074']], hand:['PR-024'], ena:E8, flags:{enaCharged:true}},{phase:1,first:0});
  ok(await until(()=>state.phase===2,8000),'（その二）AI が召喚フェイズを終える（ガシャドクロなし）');
  await settle();
  s=await S();
  ok(!s.players[1].line[1].length && s.players[1].hand.some(c=>c.key==='PR-024') && s.players[1].ena.every(c=>!c.turned),'（その二）ガシャドクロがいなければ、エナを8枚使う 麺合 チカラガツク は出さず、エナを残す');
  // 滅獣 雷爪レオ(HB02-031): 赤のエナが7枚あれば、バトルに負けてもラインに残り、バトルが終わったときの1ダメージでトドメを刺せる（相手のハートが0枚）。それを見通して出す
  await setup({line:[['HB02-026']], heart:0},{hand:['HB02-031'], ena:Array(7).fill('HD01-001'), flags:{enaCharged:true}},{phase:1,first:0});
  ok(await until(()=>state.phase===2,8000),'（HB02-031）AI が召喚フェイズを終える（赤のエナ7枚）');
  await settle();
  ok(await until(()=>state.winner===1,5000) && (await S()).players[1].line[0].some(c=>c.key==='HB02-031'),'（HB02-031）AI が、バトルが終わったときのダメージでトドメを刺せると見通して 雷爪レオ を出し、勝つ');
  // 赤のエナが6枚なら（出すと 9000 に負けるだけなので）出さない
  await setup({line:[['HB02-026']], heart:0},{hand:['HB02-031'], ena:Array(6).fill('HD01-001'), flags:{enaCharged:true}},{phase:1,first:0});
  ok(await until(()=>state.phase===2,8000),'（HB02-031）AI が召喚フェイズを終える（赤のエナ6枚）');
  s=await S();
  ok(s.players[1].hand.some(c=>c.key==='HB02-031') && s.winner===undefined,'（HB02-031）赤のエナが6枚なら、エナ詠みを満たさないので 雷爪レオ を出さない');
  await settle();
  // 公式サイトのよくある質問 43: 鼠合 キュウジロウ(HD01-012) はブーストを使えば +3000（聞かずに満たす）。
  // AI は、ブーストの +2000 だけでは届かない相手（8500）にも、+3000 を数えて使う（6000＋2000＋3000 ＝ 11000）
  await setup({line:[['HB01-017']]},{line:[['HD01-012']], hand:['HD01-001'], ena:['HD01-001']},{phase:1,first:1});
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok((await log()).includes('+5000 で上回る') && !s.players[1].hand.some(c=>c.key==='HD01-001'),'（よくある質問 43）AI が、鼠合 キュウジロウの「ブーストを使っているなら +3000」を数えてブーストを使う（+5000）');
  ok(top(s,0,0).turned && s.players[1].heart.every(c=>!c.turned),'（よくある質問 43）鼠合 キュウジロウが 11000 対 8500 で勝つ');
  // 公式サイトのよくある質問 35: 正面が 森合 フルツキ(HB01-060) でも、ホロビト自身の「ワザを使っているなら +3000」は足される（ワザのパワーは足されない）。
  // AI の見積もりは、義を持って天を統べる（+2000、共鳴で +3000）をくろぼ〜ちゃんに使うと +3000（効果の分だけ）
  await setup({line:[['HB01-060']]},{line:[['HB01-067']], hand:['HB01-084'], ena:E(1)},{phase:1,first:1});
  const g=await p.evaluate(()=>{ const P=state.players[1]; return aiActGainOn({c:P.hand[0],kind:'waza'}, P.line[0][0], AI_W); });
  ok(g===3000,'（よくある質問 35）AI の見積もり: 森合 フルツキが正面のとき、ワザの上乗せは「ワザを使っているなら +3000」の分だけ（'+g+'）');
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok(s.players[1].hand.some(c=>c.key==='HB01-084'),'（よくある質問 35）5000 では 9000 に届かないので、AI はワザを使わない');
  // 家長カマブキ(HB02-014): 正面のホロビトのバリアを失わせるので、AI はバリアで防げるとは見ない
  await setup({line:[['HB02-014']]},{line:[['PR-032']]},{phase:1,first:1});
  const bar=await p.evaluate(()=>aiBar(state.players[1].line[0][0]));
  ok(bar===0,'（HB02-014）AI の見積もり: 正面に家長カマブキがいる翅けげんのバリアは 0（'+bar+'）');

  // 蝦蟇童 ガマタロウ(HB02-056): バトルが終わったとき、AI はまだバトルしていない外側の、相手だけがいるラインへ移動して、もう一度バトルする
  await setup({line:[['HD01-001'],['HD01-001']]},{line:[['HB02-056']], ena:['HD02-001','HD02-001','HD02-001']},{phase:1,first:1});
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok(s.players[1].line[1].some(c=>c.key==='HB02-056') && (await log()).includes('第2ライン：自分「レオまる」 対 相手「蝦蟇童 ガマタロウ」'),'（HB02-056）AI が、バトルのあと第2ラインへ移動して、そこでもバトルする');
  ok(s.players[0].heart.length===4 && s.players[1].heart.every(c=>!c.turned),'（HB02-056）AI の蝦蟇童 ガマタロウが2回勝ち、自分は2ダメージを受ける');
  // 内側の（もうバトルを終えた）ラインしか候補がなければ、AI は移動しない
  await setup({line:[['HD01-001'],['HD01-001']]},{line:[[],['HB02-056']], ena:['HD02-001','HD02-001','HD02-001']},{phase:1,first:1});
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok(s.players[1].line[1].some(c=>c.key==='HB02-056') && (await log()).includes('相手（AI）：移動しない'),'（HB02-056）もうバトルを終えたラインしか候補がなければ、AI は移動しない');
  // ダウンしていて、印字のパワーで勝てない相手しかいなければ、AI は移動しない
  await setup({line:[['HB01-061'],['HB01-074']]},{line:[['HB02-056']], ena:['HD02-001','HD02-001','HD02-001']},{phase:1,first:1});
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok(s.players[1].line[0].some(c=>c.key==='HB02-056' && c.turned) && (await log()).includes('相手（AI）：移動しない'),'（HB02-056）負けてダウンしたあと、勝てない相手（骸のガシャ 7000）しかいなければ、AI は移動しない');
  // さえずるしなずいさま(HB02-035): AI は、コスト5以上のホロビトにオーバービートされたら手札に戻す。上のホロビトが下のカードを数えるなら下に残す
  const r1=await p.evaluate(()=>new Promise(res=>{ const P=state.players[1]; const mk=(k,u)=>({uid:u,owner:1,key:k,up:true,turned:false,note:''});
    P.line=[[mk('HB02-035','Z1'),mk('PR-019','Z2')],[mk('HB02-035','Z3'),mk('HB01-049','Z4')],[],[],[]]; P.hand=[]; state.battle=null; state.phase=1; render();
    const run=(u,cb)=>PART_FX.may_this_card_to_hand.run({card:findCard(u).card,pi:1},{},cb);
    run('Z1',()=>run('Z3',()=>res({hand:P.hand.map(c=>c.key).join(), l0:P.line[0].map(c=>c.key).join(), l1:P.line[1].map(c=>c.key).join()}))); }));
  ok(r1.hand==='HB02-035' && r1.l0==='PR-019','（HB02-035）AI は、怪鳥 ヨゲンの下になったさえずるしなずいさまを手札に戻す（'+JSON.stringify(r1)+'）');
  ok(r1.l1==='HB02-035,HB01-049','（HB02-035）上のホロビトが「下にあるカード」を数える（ふわふわイロハとぶかぶかジャンボ）なら、AI は下に残す');

  // 天弾合身 義郎坊(HB02-097): AI は、コスト1のワザを使うと得られる +2000 を数える（5000＋無知の視 3000 だけでは 9000 に届かないが、＋2000 で上回る）
  await setup({line:[['HD02-015']]},{line:[['HB02-097']], hand:['HB01-076'], ena:E(5)},{phase:1,first:1});
  const g97=await p.evaluate(()=>{ const P=state.players[1]; return aiActGainOn({c:P.hand[0],kind:'waza'}, P.line[0][0], AI_W); });
  ok(g97===5000,'（HB02-097）AI の見積もり: コスト1のワザ（無知の視 +3000）を使うと、天弾合身 義郎坊の効果の分も入れて +5000（'+g97+'）');
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok(!s.players[1].hand.some(c=>c.key==='HB01-076') && top(s,0,0).turned,'（HB02-097）AI がワザを使い、10000 対 9000 で勝つ');

  // 魂あれば憂いなし(HB02-094): AI は、支払ったあとも戻したワザを使えるエナが残るときだけ支払う
  await setup({},{grave:['HB02-094'], ena:E(2), flags:{enaCharged:true}},{phase:0,first:1});
  await until(()=>state.phase===1,6000);
  s=await S();
  ok((await log()).includes('相手（AI）：エナを支払う') && s.players[1].hand.some(c=>c.key==='HB02-094') && s.players[1].ena.filter(c=>c.turned).length===1,'（HB02-094）AI は、未使用のエナが2枚あれば、1枚支払って墓地から手札に戻す');
  await setup({},{grave:['HB02-094'], ena:E(1), flags:{enaCharged:true}},{phase:0,first:1});
  await until(()=>state.phase===1,6000);
  s=await S();
  ok((await log()).includes('相手（AI）：エナは支払わない') && s.players[1].grave.some(c=>c.key==='HB02-094'),'（HB02-094）未使用のエナが1枚だけなら、AI は支払わない（戻しても使うエナが残らない）');

  // 翠合身 不死火翔(PR-044): AI は、バトルに勝ったら、手札のブラッドのホロビトのうち印字のパワーがいちばん大きいものを重ねる
  await setup({line:[['HD01-001']], heart:Array(5).fill('HD01-001')},{line:[['HB01-034','PR-044']], hand:['HD02-001','HB01-065','HD01-005'], heart:Array(5).fill('HD01-001')},{phase:1,first:1});
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok(top(s,1,0).key==='HB01-065' && s.players[1].line[0].length===3 && s.players[1].hand.length===2,'（PR-044）AI は、勝ったら手札の 霊炎合身 不死火翔（14000）を 翠合身 不死火翔 に重ねる（コスト2のしなずいさまは選ばない）');
  ok((await log()).includes('受けるダメージ：1（基本 1）'),'（PR-044）重ねたあとも、そのバトルのダメージは 1（勝ったのは 翠合身 不死火翔。霊炎合身のダブルダメージは数えない）');
  // 手札にパワーの小さいブラッドしかなく、ダウンしていなければ重ねない
  await setup({line:[['HD01-001']], heart:Array(5).fill('HD01-001')},{line:[['PR-044']], hand:['HD02-001'], heart:Array(5).fill('HD01-001')},{phase:1,first:1});
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok(top(s,1,0).key==='PR-044' && s.players[1].hand.length===1 && (await log()).includes('手札からは選ばない'),'（PR-044）手札にパワーの小さいブラッドしかなければ、AI は重ねない');
  // 煙合 えんジェルマン(HB02-030): AI の見積もりでも、ホロビトの効果で上がる分を2倍に数える
  await setup({line:[[],['HD01-001']]},{line:[[],['HB02-030'],['HB02-032']]},{phase:1,first:1});
  ok(await p.evaluate(()=>{ const c=state.players[1].line[1][0]; return nbrPowerItems(c).length===1 && holoGainDoubled(c); }),'（HB02-030）ナナヒナの隣の 煙合 えんジェルマン は、ホロビトの効果で上がる分が2倍になる');

  // 焔掃合身 不死火翔(HB02-065): AI が勝ったとき、後ろのラインの人のホロビト全てに1ダメージ
  await setup({line:[['HD01-001'],['HD01-004'],[{k:'HD02-003',turned:true}]], heart:Array(5).fill('HD01-001')},{line:[['HB02-065']], heart:Array(5).fill('HD01-001')},{phase:1,first:1});
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok(s.players[0].line[1][0].turned && !s.players[0].line[2].length && (await log()).includes('後ろのラインにいる自分のホロビト かたきらうわ・つくものジャンボ に 1 ダメージ'),'（HB02-065）AI の 焔掃合身 不死火翔 が勝つと、後ろのラインの人のホロビトがダウン・破壊される');

  // 禍喰らい 呪白蛇(HB02-096): AI は、必ず勝つバトルではワザ・ブーストを使わない。見通しでも勝ちと数える
  await setup({line:[['HB01-061']], heart:Array(5).fill('HD01-001')},{line:[['HB02-096']], hand:['HB01-076'], ena:E(10), heart:Array(5).fill('HD01-001')},{phase:1,first:1});
  ok(await p.evaluate(()=>{ const L=aiLines(1,0,AI_W)[0]; return L.a.aw===true && L.a.sd>0 && aiEval(1,[L],false,null,AI_W)>0; }),'（HB02-096）AI の見通し: 青のエナが10枚あれば、3000 対 18000 でも勝ちと数え、バトルのあと破壊される損も数える');
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok((await log()).includes('相手（AI）：このホロビトは必ずバトルに勝つので、パス') && s.players[1].hand.some(c=>c.key==='HB01-076') && top(s,0,0).turned && s.players[1].grave.some(c=>c.key==='HB02-096'),'（HB02-096）AI はワザを使わずに勝ち、バトルが終わったとき 禍喰らい 呪白蛇 は破壊される');
  // 人の 禍喰らい 呪白蛇 が必ず勝つバトルでは、AI はワザを使わない
  await setup({line:[['HB02-096']], ena:E(10), heart:Array(5).fill('HD01-001')},{line:[['HB02-097']], hand:['HB01-076'], ena:E(5), heart:Array(5).fill('HD01-001')},{phase:1,first:1});
  await p.click('#btnPhase'); await settle();
  s=await S();
  ok((await log()).includes('相手（AI）：相手のホロビトは必ずバトルに勝つので、パス') && s.players[1].hand.some(c=>c.key==='HB01-076'),'（HB02-096）人のホロビトが必ず勝つバトルでは、AI はワザを使わない');

  // 禍翼双重 羅鬼雲斎(HB02-066): AI は、ダブルオーバービートで出たラウンドの +15000 を見通しに数えて出す
  await setup({line:[['HB01-061']], heart:Array(5).fill('HD01-001')},{hand:['HB02-066'], ena:Array(7).fill('HD02-001'), line:[['HD02-004'],['HD02-011']], heart:Array(5).fill('HD01-001'), flags:{enaCharged:true}},{phase:0,first:1});
  ok(await until(()=>state.phase===1,6000),'（HB02-066）AI が召喚フェイズを終える');
  s=await S();
  ok(s.players[1].line[0].length===3 && s.players[1].line[0][2].key==='HB02-066' && s.players[1].ena.filter(c=>c.turned).length===7 && await p.evaluate(()=>aiLinePow(1,0,lineTop(1,0)))===30000,
    '（HB02-066）AI はエナ7枚でダブルオーバービートで出し、そのラウンドのパワーを 30000 と数える '+JSON.stringify(s.players[1].line.map(st=>st.map(c=>c.key))));

  ok(errs.length===0,'JSエラーなし '+errs.join(' | '));
  await b.close();
}
(async()=>{
  await run('pc',{width:1280,height:900},false,true);
  await run('iphone',{width:390,height:844},true,false);
  await H.finish();
})();
