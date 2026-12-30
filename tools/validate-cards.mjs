// data/cards.json を data/cards.schema.json で検証する。
// スキーマで表せない整合性（key の一意性、判読が高いのに unknown がある等）もここで見る。
import { readFileSync } from "node:fs";
import Ajv from "ajv";
import { existsSync } from "node:fs";
import { buildAll, sameTemplate, sameShape } from "./ability.mjs";
import { checkImages } from "./card-images.mjs";

// 同じカード番号でも、刷りによって印字が違うことがある
// （HB01-002 はフレーバーの文面が違い、HB01-014 は左辺のブーストが片方にしかない）。
// その項目は printings の各版に印字どおりの値を書き、カード本体は unknown にする
// （どちらの値で遊ぶのかは、どの資料にも書かれていないため）。
export const PRINTING_FIELDS = ["flavor", "left_edge"];

function checkPrintingDiffs(c) {
  const errors = [];
  for (const f of PRINTING_FIELDS) {
    const has = c.printings.filter(p => f in p);
    if (!has.length) continue;
    if (has.length !== c.printings.length)
      errors.push(`${c.key}: ${f} を刷りごとに書くなら、printings の全部に書く（いまは ${has.length}/${c.printings.length} 版）`);
    const vals = new Set(has.map(p => JSON.stringify(p[f])));
    if (vals.size < 2)
      errors.push(`${c.key}: ${f} が刷りごとに書かれているのに、全部同じ値。違わないならカード本体にだけ書く`);
    if (c[f] !== "unknown")
      errors.push(`${c.key}: ${f} が刷りによって違うなら、カード本体は unknown にする（どちらで遊ぶかが未確定のため）。いまは ${JSON.stringify(c[f])}`);
  }
  return errors;
}

export function validateCards(path = "data/cards.json") {
  const data = JSON.parse(readFileSync(path, "utf8"));
  const schema = JSON.parse(readFileSync("data/cards.schema.json", "utf8"));
  const ajv = new Ajv({ allErrors: true, strict: true });
  const ok = ajv.validate(schema, data);
  const errors = [];
  if (!ok) for (const e of ajv.errors) errors.push(`${e.instancePath || "/"} ${e.message}`);

  const seen = new Set();
  for (const c of data.cards) {
    if (seen.has(c.key)) errors.push(`${c.key}: key が重複`);
    seen.add(c.key);

    if (c.id === "unknown" && !c.key.startsWith("UNKNOWN-"))
      errors.push(`${c.key}: id が unknown なら key は UNKNOWN- で始める`);
    if (c.id !== "unknown" && c.key !== c.id)
      errors.push(`${c.key}: id が判明しているなら key は id と一致させる`);

    // ワザにパワー欄はない。ホロビトにはある。
    if (c.type === "ワザ" && c.power !== null)
      errors.push(`${c.key}: ワザの power は null（パワー欄が印字されない）`);
    if (c.type === "ホロビト" && c.power === null)
      errors.push(`${c.key}: ホロビトの power に null は使えない（存在するはずなので unknown か数値）`);

    // 高解像度で読めている版があるなら、unknown が残っているのはおかしい
    const hasHigh = c.printings.some(p => p.legibility === "high");
    if (hasHigh) {
      const unk = [];
      const walk = (v, path) => {
        if (v === "unknown") unk.push(path);
        else if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${path}[${i}]`));
        else if (v && typeof v === "object") for (const k in v) walk(v[k], `${path}.${k}`);
      };
      // 刷りによって印字が違う項目は、カード本体が unknown になる（下の検査で別に見る）
      const varies = new Set(PRINTING_FIELDS.filter(f => c.printings.some(p => f in p)));
      for (const f of ["id","name_ruby","color_mark","cost","power","family","left_edge","abilities","flavor","trigger"])
        if (!varies.has(f)) walk(c[f], f);
      if (unk.length) errors.push(`${c.key}: legibility=high の版があるのに unknown が残っている: ${unk.join(", ")}`);
    }

    errors.push(...checkPrintingDiffs(c));
  }

  // --- 転記ゆれの検出 ---------------------------------------------------
  // カードが増えるほど、同じ文面を少しだけ違えて写す事故が起きやすい。
  // 「完全一致か、まったく別物か」のどちらかであるべき箇所で、
  // **惜しい違い**が出たら止める。誤検出が出たら閾値ではなく例外で直すこと。

  // 同じトリガーのキーワードなら、アイコンと効果文は一致するはず
  const trig = new Map();
  for (const c of data.cards) {
    const t = c.trigger;
    if (!t || t.keyword === "unknown") continue;
    if (!trig.has(t.keyword)) trig.set(t.keyword, []);
    trig.get(t.keyword).push(c);
  }
  for (const [kw, list] of trig) {
    for (const f of ["icon", "text"]) {
      const byVal = new Map();
      for (const c of list) {
        const v = c.trigger[f];
        if (v === "unknown") continue;
        if (!byVal.has(v)) byVal.set(v, []);
        byVal.get(v).push(c.key);
      }
      if (byVal.size > 1)
        errors.push(`トリガー「${kw}」の ${f} が一致しない:\n` +
          [...byVal].map(([v, keys]) => `      ${JSON.stringify(v)} … ${keys.length}枚 (${keys.join(", ")})`).join("\n"));
    }
  }

  // 画像を拡大して確かめ、**本当に違う印字だと確認した**組。
  // 閾値を緩めるのではなく、確認した組だけを例外にする（確認した日と、確認のしかたを書く）
  const CHECKED = [
    ["このホロビトがラインに出ているなら、コストは1大きくなる。",
     "このホロビトがラインに出ているなら、コストは1小さくなる。",
     "2026-11-14 に HB01-055 の画像を拡大して確認。「小」と「大」は別の字で、部品も cost_smaller / cost_bigger に分けてある"],
    ["ダブルダメージ（バトルに勝ったなら、相手プレイヤーに1ではなく2ダメージを与える）",
     "ダブルダメージ（バトルに勝ったなら、相手プレイヤーに1ではなく2ダメージ与える）",
     "2026-11-19 に PR-009 と HB01-073 の画像を並べて拡大し確認。「2ダメージ与える」と「2ダメージを与える」の2通りの印字が実在する。" +
     "部品も double_damage / double_damage_no_wo に分けてある（PR 系でも PR-035 は「を」のある方）"],
    ["（ダブルダメージを持つホロビトがバトルに勝ったなら、相手プレイヤーに1ではなく2ダメージを与える）",
     "（ダブルダメージを持つホロビトがバトルに勝ったなら、相手プレイヤーに1ではなく2ダメージ与える）",
     "2026-11-19 に HB01-079 と PR-030 の画像を並べて拡大し確認。同名カードだが注記の「を」の有無が違う。" +
     "部品も note_double_damage_held / note_double_damage_held_no_wo に分けてある"],
    ["このホロビトには、オーバービートできない。",
     "このホロビトにはオーバービートできない。",
     "2026-11-19 に PR-010 の画像を拡大し確認。同名の 弾合 ダンゾウ(HB01-011) には読点があり、PR-010 にはない。" +
     "部品も cannot_be_overbeaten / cannot_be_overbeaten_no_comma に分けてある"],
    ["このワザは、下にあるカードが2枚以上のホロビトのみ使える。",
     "このワザは下にあるカードが1枚以下のホロビトのみ使える。",
     "2026-11-14 に HB01-062（2枚以上・読点あり）と HB01-076（1枚以下・読点なし）の画像を拡大して確認。" +
     "読点の有無・数字・「以上／以下」の3点がそれぞれ別の印字で、部品も only_cards_under_waza / only_cards_under_le_waza に分けてある"],
    ["このホロビトが回復したとき、カードを1枚引く。",
     "このホロビトが出たとき、カードを1枚引く。",
     "2026-12-18 に HB02-004 の告知画像を拡大して確認。「回復した」（ルビ かいふく）と印字されている。発動のきっかけの部品も recovered / entered で別"],
    ["このホロビトが回復したとき、カードを1枚引く。",
     "このホロビトがダウンしたとき、カードを1枚引く。",
     "2026-12-18 に HB02-004 の告知画像を拡大して確認。「回復した」（ルビ かいふく）と印字されている。発動のきっかけの部品も recovered / downed で別"],
    ["このホロビトのバトルが終わったとき、このホロビトを回復する。",
     "このホロビトのバトルが終わったとき、このホロビトを破壊する。",
     "2026-12-31 に HB02-096 の告知画像を拡大して確認。「破壊する」（ルビ はかい）と印字されている。効果の部品も recover / destroy で別"],
  ];
  const checked = (a, b) => CHECKED.some(([x, y]) => (a === x && b === y) || (a === y && b === x));

  // 能力文どうしの「惜しい違い」
  const dist = (a, b) => {
    // レーベンシュタイン距離。短い方の長さを超えたら打ち切る。
    if (Math.abs(a.length - b.length) > 4) return 99;
    const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let diag = prev[0];
      prev[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const tmp = prev[j];
        prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
        diag = tmp;
      }
    }
    return prev[b.length];
  };
  // 同じ文面はまず1つにまとめる。まとめた「種類」どうしを比べるので、
  // 1件の取り違えが枚数分の警告に膨らまない。
  const byLine = new Map();
  for (const c of data.cards) {
    if (c.abilities === "unknown") continue;
    for (const a of c.abilities) for (const l0 of a.split("\n")) {
      // キーワードの下の文の頭の「・」は箇条書きの印。文そのものを比べたいので外す
      const l = l0.replace(/^・/, "");
      if (l.length < 12) continue;
      if (!byLine.has(l)) byLine.set(l, []);
      byLine.get(l).push(c.key);
    }
  }
  const uniq = [...byLine.keys()];
  for (let i = 0; i < uniq.length; i++)
    for (let j = i + 1; j < uniq.length; j++) {
      const d = dist(uniq[i], uniq[j]);
      // 同じ部品に違う値が入っているだけなら正当（例: エナ詠みの「緑」と「赤」）。
      // 文全体でも、部品の組み立てが同じで、違いが数字か省略できる語の有無だけなら正当
      // （例: HB01-033「自分の赤のホロビトが…+5000」と HD01-015「自分のホロビトが…+4000」）
      if (d > 0 && d <= 3 && !sameTemplate(uniq[i], uniq[j]) && !sameShape(uniq[i], uniq[j]) && !checked(uniq[i], uniq[j]))
        errors.push(`能力文が ${d} 文字だけ違う。転記ミスでないか確認すること:\n` +
          `      ${uniq[i]}\n        … ${byLine.get(uniq[i]).join(", ")}\n` +
          `      ${uniq[j]}\n        … ${byLine.get(uniq[j]).join(", ")}`);
    }

  // フレーバー中の書名（『…』）の表記ゆれ
  const titles = new Map();
  for (const c of data.cards) {
    if (typeof c.flavor !== "string") continue;
    for (const m of c.flavor.matchAll(/『([^』]+)』/g)) {
      if (!titles.has(m[1])) titles.set(m[1], []);
      titles.get(m[1]).push(c.key);
    }
  }
  const tkeys = [...titles.keys()];
  for (let i = 0; i < tkeys.length; i++)
    for (let j = i + 1; j < tkeys.length; j++)
      if (dist(tkeys[i], tkeys[j]) <= 1)
        errors.push(`フレーバー中の書名が1文字違いで2種類ある: 『${tkeys[i]}』(${titles.get(tkeys[i]).join(", ")}) / 『${tkeys[j]}』(${titles.get(tkeys[j]).join(", ")})`);

  // --- 能力文の部品分解 -------------------------------------------------
  // 印字された能力文はすべて data/ability-parts.json の部品で組み立て直せること。
  // 組み立て直した文が印字と1文字でも違えば、分解は採用されない（tools/ability.mjs）。
  if (path === "data/cards.json") {
    const built = buildAll(data.cards);
    errors.push(...built.errors);
    const saved = existsSync("data/abilities.json") ? readFileSync("data/abilities.json", "utf8") : "";
    if (!built.errors.length && saved !== JSON.stringify(built.abilities, null, 2) + "\n")
      errors.push("data/abilities.json が古い。node tools/ability.mjs build で作り直すこと");
    // カード画像: どのカードも、画像を載せるか理由を書いて保留するかが決まっていること
    errors.push(...checkImages(data.cards).errors);
    errors.push(...checkStarters(data.cards));
    // 登録済みのデッキ（第一弾。依頼者のデッキ写真から）も同じ決まりで確かめる
    errors.push(...checkStarters(data.cards, "data/preset-decks.json"));
  }

  return { data, errors };
}

// スタートデッキ（data/starter-decks.json）: 登録済みのカードだけで、ちょうど50枚、同名4枚まで（確定: §3）
export function checkStarters(cards, path = "data/starter-decks.json") {
  const errors = [];
  if (!existsSync(path)) return errors;
  const { decks } = JSON.parse(readFileSync(path, "utf8"));
  const byKey = new Map(cards.map(c => [c.key, c]));
  for (const d of decks) {
    let sum = 0; const byName = {};
    for (const { key, count } of d.cards) {
      const c = byKey.get(key);
      if (!c) { errors.push(`${d.id}: ${key} は data/cards.json にない`); continue; }
      if (!(Number.isInteger(count) && count > 0)) errors.push(`${d.id}: ${key} の枚数が正の整数でない`);
      sum += count; if (c.name !== "unknown") byName[c.name] = (byName[c.name] || 0) + count;   // 名前が読めないカードどうしは同名とみなさない
    }
    if (sum !== 50) errors.push(`${d.id}: 合計が ${sum} 枚（50枚であること）`);
    for (const [n, k] of Object.entries(byName)) if (k > 4) errors.push(`${d.id}: 「${n}」が ${k} 枚（同名4枚まで）`);
    if (new Set(d.cards.map(x => x.key)).size !== d.cards.length) errors.push(`${d.id}: 同じカード番号が2行ある`);
  }
  return errors;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { data, errors } = validateCards();
  if (errors.length) {
    console.error(`NG: ${errors.length} 件`);
    for (const e of errors) console.error("  FAIL " + e);
    process.exit(1);
  }
  console.log(`OK: ${data.cards.length} 枚、問題なし`);
}
