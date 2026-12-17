// 내장 헤일로 키트 만들기: node scripts/halo-default.cjs <halo-1.png> <halo-2.png>
// 사용자 디자인 그림 두 장으로 halo-kit.js 가 만드는 배경판·조각(움직이는 숫자, 팀 로고는 지운 것)을
// renderer/broadcast/halo-default.json 으로 저장한다. 그림 파일 자체는 저장소에 넣지 않는다.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
(async () => {
  const [p1, p2] = process.argv.slice(2);
  if (!p1 || !p2) { console.error('usage: node scripts/halo-default.cjs <halo-1.png> <halo-2.png>'); process.exit(1); }
  const uri = (p) => `data:image/png;base64,${fs.readFileSync(p).toString('base64')}`;
  const b = await chromium.launch();
  const page = await b.newPage();
  await page.setContent('<!doctype html><html><body></body></html>');
  await page.addScriptTag({ path: path.join(__dirname, '../renderer/broadcast/halo-kit.js') });
  const json = await page.evaluate(async ([a, c]) => { const kit = await window.HaloKit.fromUrls(a, c); return kit ? window.HaloKit.serialize(kit) : null; }, [uri(p1), uri(p2)]);
  await b.close();
  if (!json) { console.error('kit build failed'); process.exit(1); }
  const out = path.join(__dirname, '../renderer/broadcast/halo-default.json');
  fs.writeFileSync(out, json);
  console.log(`${out} ${(json.length / 1024).toFixed(0)} KB`);
})();
