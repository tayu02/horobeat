// カード画像の台帳（data/card-images.json）を検査する。
// 画像そのものは公開リポジトリに入れない。images/cards/<弾>/<key>.webp に置き、
// 非公開のアーティファクトにだけ載せる（→ docs/design.md §2-3）。
// <弾> はカード番号の記号（HB01・HB02・HD01・PR など）。弾ごとにフォルダを分ける（依頼者の指示 2026-12-07）
//
// 使い方:
//   node tools/card-images.mjs           … 台帳の検査（validate からも呼ばれる）
//   node tools/card-images.mjs --files   … アーティファクトに載せる files の対応表を JSON で出す
import { readFileSync, existsSync } from "node:fs";

// カード画像のパス: <dir>/<弾>/<key>.webp
export const setOf = key => String(key).split("-")[0];
export const imagePath = (dir, key) => `${dir}/${setOf(key)}/${key}.webp`;

export function checkImages(cards) {
  const m = JSON.parse(readFileSync("data/card-images.json", "utf8"));
  const errors = [], missing = [];
  const keys = new Set(cards.map(c => c.key));
  const imgs = m.images || {}, pend = m.pending || {};
  for (const k of Object.keys(imgs)) {
    if (!keys.has(k)) errors.push(`画像の台帳に ${k} があるが、cards.json にない`);
    if (k in pend) errors.push(`${k} が images と pending の両方にある`);
    if (!existsSync(imagePath(m.dir, k))) missing.push(k);
  }
  for (const k of Object.keys(pend)) if (!keys.has(k)) errors.push(`画像の保留に ${k} があるが、cards.json にない`);
  // 受け取った元の画像（告知画像など）は images/originals/<弾>/ に置き、台帳 originals に記録する
  for (const [path, o] of Object.entries(m.originals || {})) {
    if (!/^images\/originals\/[A-Z]+[0-9]*\/[^/]+$/.test(path)) errors.push(`元の画像 ${path} は images/originals/<弾>/<ファイル名> に置く`);
    if (!o.received || !o.desc) errors.push(`元の画像 ${path} に received（受け取った日）と desc（何の画像か）がない`);
    (o.cards || []).forEach(k => { if (!keys.has(k)) errors.push(`元の画像 ${path} の cards に ${k} があるが、cards.json にない`); if (!path.includes(`/${setOf(k)}/`)) errors.push(`元の画像 ${path} は、載っているカード ${k} の弾のフォルダに置く`); });
  }
  // どのカードも、画像を載せるか、理由を書いて保留するかを決めてあること
  for (const k of keys)
    if (!(k in imgs) && !(k in pend))
      errors.push(`${k} の画像をどうするか決まっていない（data/card-images.json の images に足すか、pending に理由を書く）`);
  return { manifest: m, errors, missing };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const cards = JSON.parse(readFileSync("data/cards.json", "utf8")).cards;
  const { manifest, errors, missing } = checkImages(cards);
  if (process.argv.includes("--files")) {
    const files = {};
    for (const k of Object.keys(manifest.images)) if (!missing.includes(k)) files[imagePath(manifest.dir, k)] = imagePath(manifest.dir, k);
    console.log(JSON.stringify(files));
    if (missing.length) console.error(`手元にない画像 ${missing.length} 枚（アーティファクトに既にあれば問題ない）: ${missing.join(", ")}`);
  } else {
    if (errors.length) { console.error(`NG: ${errors.length} 件`); errors.forEach(e => console.error("  FAIL " + e)); process.exit(1); }
    console.log(`OK: 画像 ${Object.keys(manifest.images).length} 枚、保留 ${Object.keys(manifest.pending).length} 枚` +
      (missing.length ? `（手元にない画像 ${missing.length} 枚: ${missing.join(", ")}）` : ""));
  }
}
