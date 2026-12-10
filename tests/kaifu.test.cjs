// 怪封戦（依頼者の指示 2026-12-04）: 選んだ番号のカードから両者に50枚ずつランダムに配り、特別追加ルールで遊ぶ
// ①全てのカードは、全ての色を持つものとして扱う ②全てのホロビトは、全ての種族を持っているものとして扱う（rules_confirmed.md §20）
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
  const total=m=>Object.values(m).reduce((a,b)=>a+b,0);
  const log=()=>p.evaluate(()=>fxLines.join(' / '));
  const opts=()=>p.evaluate(()=>[...document.querySelectorAll('#sheet button[data-fxa]')].map(b=>b.textContent));
  const choose=async t=>{ await wait(460); await p.locator('#sheet button[data-fxa]',{hasText:t}).first().click(); await wait(200); };
  const setup=async(me,opp,kf)=>{
    await p.evaluate(([me,opp,kf])=>{
      let n=0; const mk=(k,o,ex)=>Object.assign({uid:'K'+(n++),owner:o,key:k,up:true,turned:false,note:''},ex||{});
      const P=(spec,o)=>{ const pl={heart:[],waza:[],ena:[],hand:[],grave:[],deck:[],line:[[],[],[],[],[]],decklist:{}};
        for(let i=0;i<10;i++) pl.deck.push(mk(null,o,{up:false}));
        for(let i=0;i<5;i++) pl.heart.push(mk('HD01-001',o,{up:false}));
        for(const z of ['hand','ena','grave']) (spec[z]||[]).forEach(k=>pl[z].push(typeof k==='string'?mk(k,o):mk(k.k,o,k)));
        (spec.line||[]).forEach((st,i)=>st.forEach(k=>pl.line[i].push(typeof k==='string'?mk(k,o):mk(k.k,o,k))));
        return pl; };
      state={round:1,phase:1,first:0,fxAuto:true,players:[P(me,0),P(opp,1)]};
      if (kf) state.kaifu={pool:'HB01'};
      undoStack=[]; picking=null; fxAsk=null; fxClear(); closeSheet(); render();
    },[me,opp,kf]);
  };

  // ---- 1. はじめかたの入口 ----
  const optsPool=await p.evaluate(()=>[...document.querySelectorAll('#kaifuPool option')].map(o=>o.value+':'+o.textContent));
  ok(await p.isVisible('#btnKaifu') && optsPool[0].startsWith('HB01:カード番号が HB01 のカード') && optsPool.some(o=>o.startsWith('ALL:登録済みの全カード')),
     'はじめかたに「怪封戦」があり、配るカードの番号（HB01 など・全カード）を選べる '+JSON.stringify(optsPool));
  ok((await p.textContent('.kaifubox')).includes('①全てのカードは、全ての色を持つものとして扱う') && (await p.textContent('.kaifubox')).includes('封入率'),
     '特別追加ルールと、実際のパックとは出かたが違うことを示す');
  ok(!(await p.isVisible('#kaifuLbl')),'怪封戦でないときは、上部に「怪封戦」の印を出さない');
  ok(await p.evaluate(()=>!kaifuGroups().some(g=>/UNKNOWN/.test(g.id)) && !Object.keys(kaifuDeck('ALL')).some(k=>/^UNKNOWN-/.test(k))),'番号の分からない仮登録のカード（UNKNOWN-…）は、怪封戦の番号の候補にも、配るカードにも入れない');

  // ---- 2. 配る（盤面が空なので確かめない）----
  await p.click('#btnKaifu'); await wait(150);
  let s=await S();
  ok(s.kaifu && s.kaifu.pool==='HB01','「両者に50枚ずつランダムに配る」で怪封戦になる');
  ok(s.players.every(P=>total(P.decklist)===50 && Object.keys(P.decklist).every(k=>k.startsWith('HB01-'))),'両者のデッキが、カード番号 HB01 のカード50枚になる');
  ok(s.players.every(P=>P.deck.length===50),'山札も50枚');
  ok(await p.isVisible('#kaifuLbl') && (await log()).includes('怪封戦'),'上部に「怪封戦」の印が出て、記録にも残る');
  // 先手を決めて配っても、怪封戦のまま
  await H.prep(p);
  s=await S();
  ok(s.kaifu && s.kaifu.pool==='HB01' && s.players.every(P=>total(P.decklist)===50),'先手を決めて配っても、怪封戦のデッキと特別追加ルールのまま');

  // ---- 3. ほかの番号を選んで配り直す（盤面にカードがあるので確かめる）----
  await p.evaluate(()=>{ runAction('reset',2); state.kaifu={pool:'HB01'}; state.players[0].deck=[]; render(); });
  await p.selectOption('#kaifuPool','PR'); await wait(60);
  await p.evaluate(()=>{ state.players[0].hand.push({uid:'X1',owner:0,key:'HD01-001',up:true,turned:false,note:''}); render(); });
  // 盤面にカードがあると「はじめかた」（と怪封戦の入口）は隠れる。スタートデッキのプルダウンと同じく、処理を直接呼んで確かめる
  ok(!(await p.isVisible('#btnKaifu')),'盤面にカードがあると、怪封戦の入口は「はじめかた」と一緒に隠れる');
  await p.evaluate(()=>kaifuStart(document.getElementById('kaifuPool').value)); await wait(200);
  ok((await p.textContent('#sheet')).includes('怪封戦のデッキを配り直します'),'盤面にカードがあると、配り直してよいかを画面の中で確かめる');
  await H.confirmYes(p); await wait(100);
  s=await S();
  ok(s.kaifu.pool==='PR' && s.players.every(P=>total(P.decklist)===50 && Object.keys(P.decklist).every(k=>k.startsWith('PR-'))),'「PR」を選ぶと、カード番号 PR のカード50枚ずつになる');

  // ---- 4. 特別追加ルール①: 全ての色を持つ（公式の例: 赤のエナがなくても、赤のレオまるを出せる）----
  const verdict=()=>p.evaluate(()=>{ const c=state.players[0].hand[0]; return lineVerdict(c,0,0); });
  await setup({hand:['HD01-001'], ena:['HB01-058','HB01-080']},{},false);
  ok((await verdict()).can===false,'（比べるため）ふつうは、緑と青のエナだけでは赤のレオまるを出せない');
  await setup({hand:['HD01-001'], ena:['HB01-058','HB01-080']},{},true);
  ok((await verdict()).can===true,'怪封戦では、緑と青のエナだけでも赤のレオまるを出せる（全てのカードは全ての色を持つ）');
  ok(await p.evaluate(()=>colorCount(state.players[0].ena,'赤').min===2 && colorCount(state.players[0].ena,'青').min===2),'色を数える効果では、どのエナもどの色としても数える（色を参照する効果も全て発揮する）');
  ok(await p.evaluate(()=>{ openCardSheet(state.players[0].hand[0].uid,0); return document.getElementById('sheet').textContent.includes('怪封戦: 全ての色として扱う'); }),'カードの詳細の「色」に、全ての色として扱うことを添える');
  await p.evaluate(()=>closeSheet());

  // ---- 5. 特別追加ルール②: 全ての種族を持つ（公式の例: くろぼ〜ちゃんが 以心電心 を使うと、共鳴で1枚引いて +1000。合計 8000）----
  await setup({hand:['HB01-019'], line:[['HB01-067']], ena:['HD02-001']},{line:[['HB01-033']]},true);
  await p.click('#btnPhase'); await wait(500);
  await choose('以心電心');
  for (let i=0;i<4 && (await opts()).some(t=>t.includes('支払')||t.includes('払う'));i++) await choose((await opts()).find(t=>t.includes('支払')||t.includes('払う')));
  for (let i=0;i<3 && (await opts()).some(t=>t.startsWith('パス'));i++) await choose('パス');
  const L=await log(); s=await S();
  ok(L.includes('自分 8000'),'くろぼ〜ちゃん（2000）が 以心電心 を使うと、ワザ +2000・共鳴 +1000・自分の効果 +3000 で合計 8000（公式の例どおり） '+JSON.stringify(L.slice(-260)));
  ok(s.players[0].deck.length===9,'共鳴の「このワザを使ったとき、カードを1枚引く」も発動する');
  // 怪封戦でなければ、くろぼ〜ちゃん（ジャスティス・オーダー）では共鳴しない
  await setup({hand:['HB01-019'], line:[['HB01-067']], ena:['HD01-001']},{line:[['HB01-033']]},false);
  await p.click('#btnPhase'); await wait(500);
  await choose('以心電心');
  for (let i=0;i<4 && (await opts()).some(t=>t.includes('支払')||t.includes('払う'));i++) await choose((await opts()).find(t=>t.includes('支払')||t.includes('払う')));
  for (let i=0;i<3 && (await opts()).some(t=>t.startsWith('パス'));i++) await choose('パス');
  ok((await log()).includes('自分 7000') && (await S()).players[0].deck.length===10,'（比べるため）ふつうは共鳴しないので 7000 で、1枚も引かない');

  // ---- 6. デッキを選び直すと、怪封戦は外れる ----
  await p.evaluate(()=>{ runAction('reset',2); state.kaifu={pool:'HB01'}; render(); });
  await p.selectOption('#guideStarters select.dkpick[data-pi="0"]','s:HB-SD01'); await wait(100);
  ok(!(await S()).kaifu && !(await p.isVisible('#kaifuLbl')),'プルダウンでデッキを選ぶと、怪封戦の特別追加ルールは外れる');
  await p.evaluate(()=>{ state.kaifu={pool:'HB01'}; render(); });
  await p.evaluate(()=>{ runAction('reset',2); render(); });
  ok(!(await S()).kaifu,'「全部リセット」でも外れる');
  ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'横にはみ出さない');
  ok(errs.length===0,'JSエラーなし '+errs.join(' | '));
  await b.close();
}
(async()=>{
  await run('pc',{width:1280,height:1000},false);
  await run('iphone',{width:390,height:844},true);
  await H.finish();
})();
