import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import path from 'node:path';

const base = process.env.SNOOKER_SUMMARY_URL || 'http://127.0.0.1:4517/officialwebsite/';
const browser = await chromium.launch({channel:'chrome', headless:true});
try {
  for (const width of [1440,390]) {
    const context = await browser.newContext({viewport:{width,height:width===1440?900:844}});
    // Keep QA independent of live account, weather and match-score requests.
    await context.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin ? route.continue() : route.abort());
    await context.addInitScript(() => localStorage.setItem('cue-calendar-tour-v1','1'));
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base+'super-calendar/index.html#home', {waitUntil:'domcontentloaded'});
    await page.waitForFunction(() => window.SuperCalendarHome && window.CUE_TOURNAMENTS);
    const source = await page.evaluate(() => window.CUE_TOURNAMENTS.filter(e=>e.type!=='qualifier').map(({id,name,start,end})=>({id:'cue:'+id,name,start,end})));
    assert.equal(source.filter(e=>e.start.startsWith('2027-')).length,20);
    const summary = () => page.evaluate(() => SuperCalendarHome.entries().filter(e=>e.category==='斯诺克').map(({id,name,start,end})=>({id,name,start,end})).sort((a,b)=>a.id.localeCompare(b.id)));
    const expected = source.toSorted((a,b)=>a.id.localeCompare(b.id));
    const displayName = e => e.name.startsWith('冠军联赛 · ') ? '冠军联赛' : e.name;
    assert.deepEqual(await summary(), expected, 'all tournaments without favorites');
    assert.deepEqual(expected.find(e=>e.id==='cue:international'), {id:'cue:international',name:'国际锦标赛',start:'2026-10-31',end:'2026-11-07'});
    // Legacy favorites and individual matches must no longer feed the summary.
    await page.evaluate(() => {
      localStorage.setItem('cue-favorites',JSON.stringify(['international']));
      localStorage.setItem('cue-match-favorites',JSON.stringify({fixture:{eventId:'international',home:'QA Player A',away:'QA Player B',date:'2026-11-01',clock:'12:00'}}));
      localStorage.setItem('super-calendar-sports-favorites',JSON.stringify({legacy:{category:'斯诺克',name:'QA legacy',start:'2026-11-01',end:'2026-11-01'}}));
      state.page='home'; state.year=2026; state.view='month'; state.category='全部'; render();
    });
    assert.deepEqual(await summary(), expected);
    // Different years can have identically named tournaments on different dates.
    for(const year of [2027,2026]) for(let month=0;month<12;month++) {
      const cells = await page.evaluate(({year,month}) => {
        state.year=year;state.month=month;render();
        return [...document.querySelectorAll('.summary-day[data-date]')].filter(el=>el.dataset.date).map(el=>({date:el.dataset.date,names:[...el.querySelectorAll('.summary-event')].map(e=>e.textContent.trim())}));
      },{year,month});
      assert.equal(cells.length,new Date(year,month+1,0).getDate());
      for(const cell of cells) {
        const names = source.filter(e=>e.start<=cell.date && cell.date<=e.end).map(displayName);
        assert.deepEqual(cell.names.filter(name=>source.some(e=>displayName(e)===name)).sort(),names.sort(),cell.date);
        assert(!cell.names.some(name=>name.startsWith('冠军联赛 · ')));
        assert(!cell.names.some(name=>/QA Player|QA legacy/.test(name)));
      }
    }
    await page.evaluate(()=>{state.view='year';render();});
    const annual = await page.evaluate(()=>[...document.querySelectorAll('.summary-annual [data-date]')].map(el=>({date:el.dataset.date,label:el.getAttribute('aria-label'),icons:el.querySelectorAll('.summary-type-icon').length,text:el.textContent.trim()})));
    for(const cell of annual) for(const tournament of source.filter(e=>e.start<=cell.date && cell.date<=e.end)) {
      assert(cell.label.includes(displayName(tournament)));
      assert(cell.icons>0);
      assert(!cell.text.includes(displayName(tournament)),'annual view uses icons, not event text');
    }
    if(process.env.SNOOKER_QA_EVIDENCE) await page.screenshot({path:path.join(process.env.SNOOKER_QA_EVIDENCE,`snooker-all-annual-${width}.png`)});
    await page.evaluate(()=>{localStorage.removeItem('cue-favorites');localStorage.removeItem('cue-match-favorites');localStorage.removeItem('super-calendar-sports-favorites');state.view='month';state.month=10;render();});
    assert.deepEqual(await summary(),expected,'clearing favorites does not remove tournaments');
    assert(!await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth));
    if(width===390) await page.locator('[data-date="2026-11-02"]').scrollIntoViewIfNeeded();
    if(process.env.SNOOKER_QA_EVIDENCE) await page.screenshot({path:path.join(process.env.SNOOKER_QA_EVIDENCE,`snooker-all-summary-${width}.png`)});
    await page.locator('[data-date="2026-11-01"] .summary-event').filter({hasText:'国际锦标赛'}).click();
    await page.waitForURL(url=>url.hash==='#sports');
    // The schedule only lists upcoming and live events in the selected month.
    await page.clock.setFixedTime(new Date('2027-01-01T00:00:01+08:00'));
    await page.goto(base+'snooker-calendar/index.html',{waitUntil:'domcontentloaded'});
    assert.deepEqual(await page.evaluate(()=>events.filter(e=>e.type!=='qualifier').map(({id,name,start,end})=>({id:'cue:'+id,name,start,end})).sort((a,b)=>a.id.localeCompare(b.id))),expected,'dedicated calendar shares identical main draws');
    const january=page.locator('.annual .month-card').first();
    const league=january.locator('.event-mini').filter({hasText:'冠军联赛'});
    assert.equal(await league.count(),1);
    assert.doesNotMatch(await january.innerText(),/第.+组|胜者组/);
    assert.match(await league.innerText(),/1\.02 – 1\.09、1\.18 – 1\.23/);
    await league.click();
    assert.doesNotMatch(await page.locator('main').innerText(),/第二组|胜者组/);
    assert.equal(await page.locator('.details-list .event-row-card').count(),3);
    await page.locator('.big-day[data-date="2027-01-22"] .day-event').click();
    assert.equal(await page.locator('#detail [data-league-stage]').inputValue(),'2027-league-winners');
    await page.locator('#detail .dialog-close').click();
    for (const nav of ['locations','results']) {
      await page.evaluate(nav=>{state.nav=nav;render();},nav);
      const rows=page.locator(nav==='locations'?'.geo-card .event-mini':'.details-list .event-row-card');
      assert.equal(await rows.filter({hasText:'冠军联赛'}).count(),1);
      assert.doesNotMatch((await rows.allTextContents()).join(''),/第二组|胜者组/);
    }
    await page.evaluate(()=>{state.nav='schedule';state.statuses=new Set(['upcoming','live','ended']);render();});
    assert.deepEqual(await page.locator('.schedule-summary h2').allTextContents(),['冠军联赛','大师赛','德国大师赛']);
    assert.match(await page.locator('.schedule-control').innerText(),/进行中 0 · 未开始 3/);
    await page.locator('.event-row-main').first().click();
    const picker=page.locator('.inline-bracket [data-league-stage]');
    assert.equal(await picker.locator('option').count(),7);
    await picker.selectOption('2027-league-winners');
    assert.equal(await page.locator('.inline-bracket').getAttribute('data-inline-event-id'),'2027-league-winners');
    await page.locator('.event-row-main').first().click();
    const favorite=page.locator('[data-save]').first();
    const id=await favorite.getAttribute('data-save');
    await favorite.click();
    assert(await page.evaluate(id=>state.favorites.has(id),id));
    assert.equal(await page.evaluate(()=>state.favorites.size),7);
    assert.equal(await page.locator('[data-nav="favorites"]>span').textContent(),'1');
    await page.locator(`[data-save="${id}"]`).first().click();
    assert(!await page.evaluate(id=>state.favorites.has(id),id));
    assert.equal(await page.evaluate(()=>state.favorites.size),0);
    assert(!await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth));
    if(process.env.SNOOKER_QA_EVIDENCE) await page.screenshot({path:path.join(process.env.SNOOKER_QA_EVIDENCE,`snooker-all-dedicated-${width}.png`)});
    assert.deepEqual(errors,[]);
    await context.close();
  }
  console.log('PASS: 2026 and 2027 main draws, every date across 24 months, favorite toggle, 1440x900 and 390x844');
} finally {await browser.close();}
