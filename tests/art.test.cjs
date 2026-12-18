// 絵柄（刷り）の選び方（依頼者の指示 2026-12-18「デッキ構築の時にタップした後の画像を絵柄から横に移動させて変えられるような」）
// - 同じカード番号の刷り違い（DR・SEC）の画像は data/card-images.json の printings。デッキでは「<key>~<刷りの番号>」で数える
// - 番号が違う同名カードは今まで通り別の欄（依頼者の答え 2026-12-18「今まで通り別々の欄」）
// - 絵柄は混ぜてよい。同名4枚は絵柄の合計で数える（依頼者の答え 2026-12-18「混ぜられる」）
// - 盤面のカードは key がカード番号のまま、art に刷りの番号。オンライン対戦では伏せたカードの絵柄も送らない
const H = require('./harness.cjs');
const { devices, ok } = H;
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const IM=require(H.ROOT+'/data/card-images.json');
const CJ=require(H.ROOT+'/data/cards.json').cards;
async function run(label, viewport, touch){
  console.log('\n=== '+label+' ===');
  const b=await H.launch();
  const ctx=await b.newContext({...(touch?devices['iPhone 13']:{}),viewport,hasTouch:!!touch,isMobile:!!touch});
  const p=await ctx.newPage(); H.watch(p, label); const errs=[]; p.on('pageerror',e=>errs.push(String(e)));
  await p.goto(H.URL);
  const dl=()=>p.evaluate(()=>JSON.parse(JSON.stringify(state.players[0].decklist)));
  const carInfo=()=>p.evaluate(()=>({ n:document.querySelectorAll('#artcar img.cimg').length, key:catArt&&catArt.key,
    lbl:(document.querySelector('.artlbl')||{}).textContent||'', ctl:(document.getElementById('artctl')||{}).textContent||'',
    plus:(document.querySelector('#artctl button[data-dk="+"]')||{}).dataset, mark:(document.querySelector('#sheet .cdetail .pr b')||{}).textContent||'' }));

  // --- 台帳と別名 ---
  const arts=Object.keys(IM.printings||{}).flatMap(k=>Object.keys(IM.printings[k]).map(n=>k+'~'+n));
  ok(arts.length>=12 && await p.evaluate(a=>a.every(k=>CARDS[k] && CARDS[k].artOf===k.split('~')[0] && CARD_IMAGES[k]==='images/cards/'+k.split('-')[0]+'/'+k+'.webp'),arts),
     '刷りの画像（'+arts.length+' 枚）は、カードの別名（<key>~<刷りの番号>）と画像のパスを持つ');
  ok(await p.evaluate(()=>CARD_LIST.every(d=>!d.artOf) && CARD_LIST.length===Object.keys(CARDS).filter(k=>!CARDS[k].artOf).length),'カードの一覧（CARD_LIST）には別名を入れない（一覧の欄はカード番号ごと）');
  ok(await p.evaluate(()=>{ const a=CARDS['HB01-002~1'], b=CARDS['HB01-002']; return a.name===b.name && a.abilities===b.abilities && a.cost===b.cost && a.art===1; }),'別名の中身（印字の文面）は同じカード番号のもの');
  ok(await p.evaluate(()=>printingLabel('HB01-002~1'))==='DR・縦札・Illus:gozz' && await p.evaluate(()=>printingLabel('HB01-028~1'))==='DR・縦札・Illus:RINDO KARASUBA','刷りの見出しは cards.json の printings から（HB01-002 の DR・HB01-028 の DR）');

  // --- 一覧の欄 ---
  await p.click('.navbtn[data-view="cards"]');
  await p.evaluate(()=>{ ui.f={}; ui.f.q='レオまる'; render(); });
  let t=await p.evaluate(()=>[...document.querySelectorAll('#cgrid .ctile')].filter(e=>CARDS[e.dataset.key].name==='レオまる').map(e=>e.dataset.key+':'+e.querySelector('.ctname').textContent));
  ok(t.length===2 && t.some(x=>x.startsWith('HB01-002:') && x.includes('絵柄 2')) && t.some(x=>x.startsWith('HD01-001:') && !x.includes('絵柄')),
     '一覧: 番号が違う同名カードは別々の欄のまま。刷り違いのある HB01-002 には「絵柄 2」 '+JSON.stringify(t));

  // --- 詳細: 横に送る ---
  await p.evaluate(()=>{ state.players[0].decklist={}; ui.deckPi=0; render(); });
  await p.click('#cgrid .ctile[data-key="HB01-002"] .ctimg'); await wait(500);
  let c=await carInfo();
  ok(c.n===2 && c.key==='HB01-002' && c.lbl.includes('1／2') && c.lbl.includes('C・通常') && c.plus.key==='HB01-002' && c.mark.includes('この絵柄'),'カードを押すと、絵柄2つの画像が横に並び、はじめは通常の刷り（1／2）を選んでいる '+JSON.stringify(c));
  ok(await p.evaluate(()=>{ const car=document.getElementById('artcar'); return getComputedStyle(car).overflowX==='auto' && getComputedStyle(car).scrollSnapType.includes('x'); }),'画像の帯は横にスクロールでき、1枚ずつ止まる');
  await p.evaluate(()=>{ const car=document.getElementById('artcar'); car.scrollLeft=car.clientWidth; }); await wait(350);
  c=await carInfo();
  ok(c.key==='HB01-002~1' && c.lbl.includes('2／2') && c.lbl.includes('DR') && c.plus.key==='HB01-002~1','横に送ると DR の絵柄を選び、−／＋ もその絵柄の枚数になる '+JSON.stringify(c));
  ok(await p.evaluate(()=>{ const m=[...document.querySelectorAll('#sheet .cdetail .pr')].map(e=>e.innerHTML).join(''); return /▶ この絵柄<\/b> DR/.test(m); }),'カードの中身の刷りの行も、DR に「▶ この絵柄」が付く');
  await wait(450);
  await p.click('#artctl button[data-dk="+"]'); await p.click('#artctl button[data-dk="+"]'); await wait(60);
  c=await carInfo();
  ok(JSON.stringify(await dl())==='{"HB01-002~1":2}' && c.key==='HB01-002~1' && c.ctl.includes('DR 2') && await p.evaluate(()=>{ const car=document.getElementById('artcar'); return Math.round(car.scrollLeft/car.clientWidth); })===1,
     '＋で DR の絵柄が2枚入る。押したあとも DR の絵柄のまま（画像も戻らない） '+JSON.stringify(c));
  await p.click('#sheet button[data-artgo="-1"]'); await wait(500);
  c=await carInfo();
  ok(c.key==='HB01-002' && c.lbl.includes('1／2'),'◀ で通常の刷りに戻る');
  await p.click('#artctl button[data-dk="+"]'); await p.click('#artctl button[data-dk="+"]'); await wait(60);
  c=await carInfo();
  ok(JSON.stringify(await dl())==='{"HB01-002~1":2,"HB01-002":2}' && c.ctl.includes('合計 4 枚') && await p.evaluate(()=>document.querySelector('#artctl button[data-dk="+"]').disabled),
     '絵柄を混ぜて入れられる（通常2＋DR2）。同名は絵柄の合計で4枚まで（＋が押せない） '+JSON.stringify(await dl()));
  ok(await p.evaluate(()=>maxFor(state.players[0].decklist,'HB01-002~1')===2 && maxFor(state.players[0].decklist,'HD01-001')===0),'同名4枚の数え方: 絵柄も、番号が違う同名カード（HD01-001）も合わせて数える');
  ok((await p.textContent('#cgrid .ctile[data-key="HB01-002"] .ctn'))==='4','一覧の欄の枚数の札は、絵柄の合計（4）');
  await p.evaluate(()=>closeSheet());

  // --- 絵柄のないカードはこれまで通り ---
  await p.evaluate(()=>openCatalogSheet('HD01-001')); await wait(400);
  ok(await p.evaluate(()=>!document.getElementById('artcar') && !!document.querySelector('#sheet img.cimg') && !document.querySelector('#sheet .artnav')),'刷りの画像がないカードは、これまで通り画像1枚（横に送る欄は出さない）');
  await p.evaluate(()=>closeSheet());

  // --- デッキの欄・盤面 ---
  await p.click('.navbtn[data-view="deck"]'); await wait(100);
  t=await p.evaluate(()=>[...document.querySelectorAll('#deckView .cgrid .ctile')].map(e=>e.dataset.key+':'+e.querySelector('.ctname').textContent+':'+(e.querySelector('img')||{}).getAttribute('src')));
  ok(t.length===2 && t[0].startsWith('HB01-002:') && t[0].includes('C ') && t[1].startsWith('HB01-002~1:') && t[1].includes('DR') && t[1].endsWith('HB01-002~1.webp'),
     'デッキの欄では、絵柄ごとに別の欄（通常の刷りが先）。刷りの記号と、その絵柄の画像 '+JSON.stringify(t));
  await p.evaluate(()=>{ rebuildPlayer(0); render(); });
  let d=await p.evaluate(()=>state.players[0].deck.filter(c=>c.key==='HB01-002').map(c=>c.art||0).sort().join());
  ok(d==='0,0,1,1' && await p.evaluate(()=>state.players[0].deck.every(c=>!c.key || CARDS[c.key] && !CARDS[c.key].artOf) && boardMatchesDeck(0)),
     '組み直すと、山札のカードは key がカード番号のまま、DR の2枚は art=1 を持つ（盤面はデッキの登録どおり） '+d);
  await p.click('.navbtn[data-view="play"]');
  d=await p.evaluate(()=>{ const c=state.players[0].deck.find(c=>c.key==='HB01-002'&&c.art===1); c.up=true; openCardSheet(c.uid);
    return new Promise(r=>setTimeout(()=>r({ src:(document.querySelector('#sheet img.cimg')||{}).getAttribute('src'), pic:/HB01-002~1\.webp/.test(picHTML(c,'','',true)) }),500)); });
  ok(d.src==='images/cards/HB01/HB01-002~1.webp' && d.pic,'盤面のカードのメニュー・効果の画面の画像も、その絵柄（DR） '+JSON.stringify(d));
  await p.evaluate(()=>closeSheet());
  ok(await p.evaluate(()=>{ const c={uid:'X',owner:0,key:'HB01-002',art:1,up:true}, d=cardDef(c), b=CARDS['HB01-002'];
    return d.abilities===b.abilities && d.trigger===b.trigger && d.cost===b.cost && d.key==='HB01-002' && !d.artOf && nm(c)==='レオまる'; }),'絵柄が違っても、能力・トリガー・コストはカード番号のもの');
  ok(await p.evaluate(()=>{ const c={uid:'X',owner:0,key:'HB01-028',art:1,up:true}; return cardDef(c)===CARDS['HB01-028']; }),'刷りで印字が違う項目がないカードは、カード番号の中身そのもの');

  // --- 刷りで印字が違う項目は、その絵柄の刷りの印字で遊ぶ（rules_guess.md A-27） ---
  d=await p.evaluate(()=>{
    const uc={uid:'X1',owner:0,key:'HB01-014',up:true}, dr={uid:'X2',owner:0,key:'HB01-014',art:1,up:true};
    const a=cardDef(uc), b=cardDef(dr), bo=boostOf(uc);
    return { base:CARDS['HB01-014'].left_edge, alias:CARDS['HB01-014~1'].left_edge, aliasUc:JSON.stringify(CARDS['HB01-014'].printings[0].left_edge),
      uc:JSON.stringify(a.left_edge), dr:b.left_edge, same:cardDef(uc)===a, boUc:bo && bo.n+'/'+bo.cost, boDr:boostOf(dr),
      detUc:detailHTML(uc), detDr:detailHTML(dr), flUc:a.flavor.slice(0,4), flDr:b.flavor,
      fl2:cardDef({uid:'X3',owner:0,key:'HB01-002',art:1,up:true}).flavor.slice(0,4), fl2b:CARDS['HB01-002'].flavor, fl2alias:CARDS['HB01-002~1'].flavor.slice(0,4) };
  });
  ok(d.base==='unknown' && d.alias===null,'カード番号そのものの左辺は unknown のまま、DR の別名は左辺なし（null） '+JSON.stringify([d.base,d.alias]));
  ok(d.uc==='{"modifier":"+2000","cost":1}' && d.boUc==='2000/1' && d.same,'ヒナタを導く七尾(HB01-014) を UC の絵柄で入れると、左辺 +2000 ① のブーストとして使える '+d.uc+' '+d.boUc);
  ok(d.dr===null && d.boDr===null,'DR の絵柄で入れると、左辺なし（ブーストとして使えない） '+JSON.stringify([d.dr,d.boDr]));
  ok(d.detUc.includes('+2000') && d.detUc.includes('この絵柄の刷りの印字') && !d.detUc.includes('unknown'),'UC の絵柄の詳細: 左辺 +2000 と「この絵柄の刷りの印字」（unknown は出ない）');
  ok(d.detDr.includes('左辺 なし') && d.detDr.includes('フレーバーの印字なし') && !d.detDr.includes('左辺 <b>+2000'),'DR の絵柄の詳細: 「左辺 なし」「フレーバーの印字なし」');
  ok(d.flUc==='案ずるな' && d.flDr===null && d.fl2==='小さき身' && d.fl2b==='unknown' && d.fl2alias==='小さき身','フレーバーも、その絵柄の刷りの文 '+JSON.stringify([d.flUc,d.flDr,d.fl2,d.fl2b]));
  // 霊炎合身 不死火翔(HB01-065): 注記の「敗北時」（SR）と「負けたとき」（DR）は同じ意味（rules_guess.md A-28）。どちらの絵柄でも SR の文の処理
  ok(await p.evaluate(()=>{ const a=cardDef({uid:'G1',owner:0,key:'HB01-065',up:true}), b=cardDef({uid:'G2',owner:0,key:'HB01-065',art:1,up:true});
    return a===b && b.abilities===CARDS['HB01-065'].abilities && b.abilities[1].includes('（バリアや敗北時の効果は発動しない）') && /HB01-065~1\.webp/.test(imgOf({key:'HB01-065',art:1})); }),
    'HB01-065: DR の絵柄でも、能力欄は同じ処理（注記の文の違いは同じ意味として扱う）');
  // 雷迅合身 レオジン(HB01-033): SR・DR・SEC 2種の4つの絵柄（2026-12-18 に SEC 2種の画像を受領）
  d=await p.evaluate(()=>{ openCatalogSheet('HB01-033');
    return new Promise(r=>setTimeout(()=>{ const n=document.querySelectorAll('#artcar .cimgwrap').length; artSelect('HB01-033~3');
      r({ arts:artsOf('HB01-033').join(), n, lbl:document.querySelector('.artlbl').textContent, l2:printingLabel('HB01-033~2'),
          img:/HB01-033~3\.webp/.test(imgOf({key:'HB01-033',art:3})) }); },500)); });
  ok(d.arts==='HB01-033,HB01-033~1,HB01-033~2,HB01-033~3' && d.n===4 && d.lbl.includes('絵柄 4／4') && d.lbl.includes('SEC・縦札・Illus:Akira Amano') && d.l2.startsWith('SEC・通常') && d.img,
    'HB01-033: 絵柄が4つ並び、SEC の2種（通常・縦札）も選べる '+JSON.stringify(d));
  await p.evaluate(()=>closeSheet());
  d=await p.evaluate(()=>{ const hb=CARD_LIST.find(c=>c.key==='HB01-014'); openCatalogSheet('HB01-014');
    return new Promise(r=>setTimeout(()=>{ const t0=document.querySelector('#sheet .cdetail').innerHTML; artSelect('HB01-014~1');
      r({ t0, t1:document.querySelector('#sheet .cdetail').innerHTML }); },500)); });
  ok(d.t0.includes('+2000') && d.t1.includes('左辺 なし'),'デッキ作りのカードの詳細でも、絵柄を変えると左辺の表示が変わる');
  await p.evaluate(()=>closeSheet());

  // --- 保存・デッキコード ---
  d=await p.evaluate(()=>{ const code=deckCode('絵柄',state.players[0].decklist), r=parseDeckCode(code);
    return { code, cards:r.cards, errs:r.errs, img:libImagesHTML(state.players[0].decklist).includes('HB01-002~1.webp') }; });
  ok(d.code==='HBD1|絵柄|HB01-002x2,HB01-002~1x2' && JSON.stringify(d.cards)==='{"HB01-002":2,"HB01-002~1":2}' && !d.errs.length && d.img,'デッキコード・保存したデッキの画像にも、絵柄が残る '+JSON.stringify(d));
  ok((await p.evaluate(()=>parseDeckCode('HBD1|x|HB01-002x3,HB01-002~1x2').errs.join())).includes('4枚まで'),'デッキコードを読むときも、同名は絵柄の合計で4枚まで');

  // --- オンライン対戦: 伏せたカードの絵柄は送らない ---
  d=await p.evaluate(()=>{
    const P=state.players[0], c=P.deck.find(c=>c.key==='HB01-002'&&c.art===1);
    const S=olPublic(state), hid=S.players[0].deck.find(x=>x.uid===c.uid);
    P.deck.splice(P.deck.indexOf(c),1); c.up=true; P.line[0].push(c);
    const S2=olPublic(state), up=S2.players[0].line[0].find(x=>x.uid===c.uid);
    const tok={uid:'T',owner:1,key:null,up:true}; setCardKey(tok,'HB01-002~1');
    const tok2={uid:'T2',owner:1,key:null,up:true,art:1}; setCardKey(tok2,'HB01-031');
    return { hid:JSON.stringify(hid), up:[up.key,up.art], tok:[tok.key,tok.art], tok2:[tok2.key,tok2.art], priv:artKeyOf(c) };
  });
  ok(!/"art"/.test(d.hid) && d.hid.includes('"key":null'),'オンライン対戦: 伏せたカードは、中身（key）と一緒に絵柄（art）も送らない '+d.hid);
  ok(d.up.join()==='HB01-002,1','表になったカードは、絵柄も見える');
  ok(d.tok.join()==='HB01-002,1' && d.tok2.join()==='HB01-031,' && d.priv==='HB01-002~1','相手の端末から届いた絵柄の名前（HB01-002~1）は、カード番号と絵柄に分けて入れる（通常の刷りなら絵柄を消す）');
  // 自分だけの控え（olBuildDeck）は絵柄の名前で持つ
  d=await p.evaluate(()=>{ const save=ol.net, mydl=ol.mydl; ol.net={ savePriv:function(){} }; ol.mydl={'HB01-002':1,'HB01-002~1':1}; ol.host=true;
    const deck=olBuildDeck(); const v=deck.filter(c=>c.key).map(c=>ol.priv[c.uid]).sort(); ol.net=save; ol.mydl=mydl; ol.host=false; ol.priv={}; return v; });
  ok(d.join()==='HB01-002,HB01-002~1','オンライン対戦の自分の控えには、絵柄の名前で入れる '+d.join());

  // --- 受け取った刷りの画像はすべて置いてある ---
  const pr=CJ.filter(x=>x.printings.length>1);
  ok(Object.keys(IM.printings).every(k=>pr.some(x=>x.key===k)),'刷りの画像は、刷りが2つ以上あるカードにだけある');
  ok(errs.length===0,'JSエラーなし '+errs.join(' | '));
  if(label==='iphone'){ await p.evaluate(()=>{ ui.view='cards'; render(); openCatalogSheet('HB01-033~1'); }); await wait(600); await p.screenshot({path:H.out('art-sheet.png')}); }
  await b.close();
}
(async()=>{
  await run('pc',{width:1280,height:900},false);
  await run('iphone',{width:390,height:844},true);
  await H.finish();
})();
