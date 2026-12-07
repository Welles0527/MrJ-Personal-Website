import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';
const auth=fs.readFileSync(new URL('./bible-reader-chapter-read.mjs',import.meta.url),'utf8').match(/const auth=`([\s\S]*?)`;/)[1];
const accountAuth=`
export const callCloudFunction=async()=>null;
export const startPasswordReset=async()=>{};
export const completePasswordReset=async()=>{};
export const describeSessionExpiry=()=>'';
`;
const url=process.env.BIBLE_URL||'http://127.0.0.1:4389/officialwebsite/topics/applications/inspiration-station/theology/?book=mat&chapter=23&verse=1#bible-reader';
const browser=await chromium.launch({executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
try{for(const width of [1440,390]){
 const context=await browser.newContext({viewport:{width,height:width===1440?900:844}});
 await context.addInitScript(()=>{window.__signedIn=true;window.__writes=0;window.__cloud={ownerId:'chapter-test',lastRead:{book:'mat',chapter:23,verse:1,updatedAt:'2026-01-01T00:00:00Z'},updatedAt:'2026-01-01T00:00:00Z',readVerses:[],bookStatuses:{},bookmarks:[],notes:[]};});
 await context.route('**/src/scripts/site-auth.ts*',r=>r.fulfill({contentType:'application/javascript',body:auth+accountAuth}));
 const p=await context.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));
 assert.equal((await p.goto(url,{waitUntil:'networkidle',timeout:60000})).status(),200);
 const account=p.locator('[data-login-account]'),status=p.locator('[data-reading-sync-status]'),theme=p.getByRole('combobox',{name:'阅读主题'});
 await account.waitFor({state:'visible'});
 await p.waitForFunction(()=>document.querySelector('[data-reading-sync-status]')?.dataset.status==='saved');
 assert.equal(await account.count(),1);assert.equal(await status.count(),1);
 assert.equal(await p.locator('.bible-account-bar [data-login-account]').count(),0);
 assert.equal(await status.isVisible(),false,'duplicate inline sync status stays hidden');
 const reminder=p.getByRole('button',{name:'稍后再说',exact:true});
 if(await reminder.isVisible())await reminder.click();
 for(const mode of ['dark','light','warm']){
  await theme.selectOption(mode);
  await theme.scrollIntoViewIfNeeded();
  assert.equal(await p.locator('[data-bible-app]').getAttribute('data-reading-theme'),mode);
  const a=await account.boundingBox(),t=await theme.boundingBox();
  assert.ok(a.y+a.height<=t.y+1,'account above theme controls');
  assert.ok(a.x>=0&&a.x+a.width<=width+1,'account within viewport');
  assert.ok(t.x>=0&&t.x+t.width<=width+1,'theme control within viewport');
  await p.screenshot({path:'.private/reader-status-'+width+'-'+mode+'.png'});
 }
 await p.locator('[data-speech-rate]').selectOption('1.2');assert.equal(await p.locator('[data-speech-rate]').inputValue(),'1.2');
 assert.deepEqual(errors,[]);
 console.log('PASS '+width+': account above controls, three themes, no clipping, controls usable');
 await context.close();
}}finally{await browser.close();}
