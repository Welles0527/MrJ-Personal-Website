(() => {
  'use strict';
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  const beijingDay = () => calendarDateFormat.format(new Date());
  const zodiacSymbols = ['♒','♓','♈','♉','♊','♋','♌','♍','♎','♏','♐','♑'];
  const zodiacStartDays = [20,19,21,20,21,21,23,23,23,23,22,22];
  function zodiacMark(month, day) {
    const sign = day < zodiacStartDays[month] ? (month + 11) % 12 : month;
    return `<span class="summary-zodiac-mark">${zodiacSymbols[sign]}&#xFE0E;</span>`;
  }
  function snookerEntries() {
    return (window.CUE_TOURNAMENTS || [])
      .filter(e => e.type !== 'qualifier' && !/资格赛/.test(e.name) && datePattern.test(e.start) && datePattern.test(e.end) && e.end >= e.start)
      .map(e => ({ id:'cue:'+e.id, name:e.name, start:e.start, end:e.end, calendar:'sports', category:'斯诺克', target:'#sports' }));
  }
  function planEntries() {
    const activityIcon = title => /斯诺克/.test(title) ? 'personal-snooker' : /踢球|踢足球|足球/.test(title) ? 'personal-football' : '';
    return personalPlans.filter(p => p.important === true || activityIcon(p.title)).map(p => ({ id:'plan:'+p.id, planId:p.id, calendar:'life', start:p.date, end:p.date, name:(p.important ? '★ ' : '')+p.title, iconKey:activityIcon(p.title) }));
  }
  function summaryEntries() {
    const football = footballMatches.map(e => ({ id:e.id, calendar:'sports', category:'足球', start:e.start, end:e.end,
      matchup:(e.venue === 'A' ? e.opponent+' vs 巴萨' : '巴萨 vs '+e.opponent),
      name:(e.venue === 'A' ? e.opponent+' vs 巴萨' : '巴萨 vs '+e.opponent)+' · '+(Array.isArray(e.score) ? e.score.join('–') : e.dateTentative ? '日期暂定' : e.time || '时间待定'), target:'#sports' }));
    // Personal sports are already present under Life in the combined view.
    const plans = state.category === 'health' ? healthActivities() : planEntries();
    const health = savedHealthEntries().map(e => ({ ...e, eventId:e.id }));
    const anniversaries = lifeAnniversaries.map((a,i) => ({ id:'anniversary:'+i, calendar:'life', start:state.year+'-'+a.date, end:state.year+'-'+a.date, name:a.label, anniversary:true, iconKey:a.icon, lifeDate:state.year+'-'+a.date }));
    const savedAnniversaries = entries.filter(e => e.calendar === 'life' && e.category === '纪念日').map(e => ({ ...e, id:'life:'+e.id, eventId:e.id, anniversary:true, iconKey:'heart' }));
    const current = beijingDay();
    const probability = codexSnapshot && Number.isFinite(codexSnapshot.probability48h)
      ? [{ id:'reset-probability', calendar:'ai', start:current, end:current, name:'重置概率 '+codexSnapshot.probability48h+'%（48h）', target:'#ai' }] : [];
    const proRenewals = monthNames.map((_, month) => {
      const date = dateStr(month, 4);
      return { id:'pro-renewal:'+date, calendar:'ai', start:date, end:date, name:'Pro账号充值', iconKey:'pro-renewal' };
    });
    return [...snookerEntries(), ...football, ...(window.InvestmentCalendar?.summaryEntries() || []), ...plans, ...health, ...anniversaries, ...savedAnniversaries, ...probability, ...proRenewals]
      .filter(e => datePattern.test(e.start) && datePattern.test(e.end))
      .sort((a,b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name, 'zh-CN'));
  }
  const itemThemes = {
    '斯诺克': { background:'rgba(146,255,84,0.3)', text:'#173609', accent:'#65c932' },
    '足球': { background:'linear-gradient(180deg,#004d98 0%,#a50044 100%)', text:'#ffffff', accent:'#004d98' },
    investment: { background:'#efe2cb', text:'#191a18', accent:'#e8a24b' },
    ai: { background:'#fce1ed', text:'#662a46', accent:'#e9a1c1' },
    anniversary: { background:'#fce1ed', text:'#552338', accent:'#c92370' },
    health: { background:'#e0f2ff', text:'#154565', accent:'#2878b8' },
    life: { background:'#f0e3dd', text:'#191a18', accent:'#f1a5da' }
  };
  function summaryIcon(category, calendar) {
    if (category === 'pro-renewal') return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 10h18M7 15h4"/></svg>';
    if (category === 'personal-snooker') {
      const colors = ['#171717','#e8bf00','#1671cb','#8b4513','#ee89b6','#168345','#d6002a','#d6002a','#d6002a','#d6002a','#d6002a','#d6002a','#d6002a','#d6002a','#d6002a'];
      let index = 0;
      return summaryIcon('斯诺克',calendar).replace(/fill="currentColor"/g,() => 'fill="'+colors[index++]+'"');
    }
    if (category === 'personal-football') {
      const colors = ['#126dc4','#e05435','#e3b322','#249862','#855bb5','#e477b0'];
      let index = 0;
      return summaryIcon('足球',calendar).replace(/<path d="([^"]+)"[^>]*\/>/,(_,path) => path.match(/M[^M]+/g).map(part => '<path d="'+part+'" fill="none" stroke="'+colors[index++%colors.length]+'" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>').join(''));
    }
    if (calendar === 'life' && ICONS[category]) return icon(category);
    if (category === '斯诺克') return `<svg viewBox="0 0 24 24" aria-hidden="true">${[1,2,3,4,5].map((count,row) => Array.from({length:count},(_,column) => `<circle cx="${12+(column-row/2)*4.5}" cy="${3.5+row*3.897}" r="2" fill="currentColor" stroke="none"/>`).join('')).join('')}</svg>`;
    if (category === '足球') return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.5" fill="none" stroke="currentColor" stroke-width="1.2"/><path d="M8.4 9.4 13.3 7.8 16.4 12 13.3 16.1 8.5 14.6ZM8.4 9.4 5.7 7.4 6.3 3.2M5.7 7.4 1.9 9.3M13.3 7.8 14.4 4 11.5 1.5M14.4 4 18.1 3.6M16.4 12H20l1.8-3.7M20 12l1.8 3.7M13.3 16.1 14.4 19.5 18.4 20.1M14.4 19.5l-2.9 3M8.5 14.6 5.7 16.8 6.6 21M5.7 16.8 2.4 15.5" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return icon(calendars[calendar].icon);
  }
  const summaryName = e => e.category === '斯诺克' && e.name.startsWith('冠军联赛 · ') ? '冠军联赛' : e.name;
  const annualName = e => e.matchup || summaryName(e);
  function item(e) {
    const colors = e.anniversary ? itemThemes.anniversary : itemThemes[e.category] || itemThemes[e.calendar];
    const backgroundLayer = colors.background.startsWith('linear-gradient') ? colors.background : 'linear-gradient('+colors.background+','+colors.background+')';
    const attribute = e.lifeDate ? 'data-summary-life-date="'+esc(e.lifeDate)+'"' : e.eventId ? 'data-event="'+esc(e.eventId)+'"' : e.planId ? 'data-personal-plan="'+esc(e.planId)+'"' : e.target ? 'data-summary-target="'+esc(e.target)+'"' : '';
    const tag = attribute ? 'button' : 'div';
    return `<${tag} class="summary-event" ${attribute} style="--event-color:${colors.accent};--summary-event-bg:${colors.background};--summary-event-layer:${backgroundLayer};--summary-event-ink:${colors.text}" title="${esc(summaryName(e))}">${summaryIcon(e.iconKey || e.category,e.calendar)}<span>${esc(summaryName(e))}</span></${tag}>`;
  }
  function weather(date) {
    if (!['全部','travel'].includes(state.category)) return '';
    const key = weatherCity+'|'+date.slice(0,7), entry = weatherCache.get(key), day = entry?.days.get(date);
    if (!day) return '';
    const symbol = weatherSymbol(day.code), label = date+' · '+(entry.place || weatherCity)+' · '+weatherCodeLabels[day.code];
    return `<span class="summary-weather" title="${esc(label)}" aria-label="${esc(label)}"><span class="weather-icon" style="background-position:${weatherIconPosition(symbol)}" aria-hidden="true"></span></span>`;
  }
  function monthly() {
    const all = filtered().filter(e => isMonth(e,state.month));
    return `<section class="month-panel summary-month" aria-label="超级日历月历"><div class="calendar-title"><h2>${monthNames[state.month]} <span>${state.year}</span></h2></div><div class="summary-scroll" tabindex="0" aria-label="左右滑动查看完整月历"><div class="summary-grid">${['周一','周二','周三','周四','周五','周六','周日'].map(w => '<div class="weekday">'+w+'</div>').join('')}${days(state.month).map(d => {
      const date = dateStr(state.month,d), items = d ? all.filter(e => e.start <= date && e.end >= date) : [];
      return `<div class="summary-day ${d ? '' : 'out'} ${d && date === beijingDay() ? 'today' : ''} ${items.some(e => e.anniversary) ? 'has-summary-anniversary' : ''}" data-date="${d ? date : ''}">${d ? `<div class="summary-date"><span class="summary-date-label"><strong>${d}</strong>${zodiacMark(state.month,d)}</span>${weather(date)}</div>${items.map(item).join('')}` : ''}</div>`;
    }).join('')}</div></div><p class="summary-mobile-hint">左右滑动查看完整周历</p></section>${healthOverview() ? healthHarvest(state.month) : ''}`;
  }
  function annual() {
    const query = state.query;
    state.query = '';
    const all = filtered();
    state.query = query;
    const showHealth = healthOverview();
    return `<div class="annual summary-annual${showHealth ? ' with-health' : ''}">${monthNames.map((name,m) => {
      return `<section class="month-card ${beijingDay().startsWith(state.year+'-'+String(m+1).padStart(2,'0')) ? 'summary-current-month' : ''}"><div class="month-top"><button class="month-title" data-month="${m}"><b>${String(m+1).padStart(2,'0')}</b><span>${name}</span></button><div class="summary-month-zodiac">${zodiacMark(m,1)}${zodiacMark(m,zodiacStartDays[m])}</div></div><div class="mini-grid">${['一','二','三','四','五','六','日'].map(w => '<div class="weekday">'+w+'</div>').join('')}${days(m).map(d => {
        if (!d) return '<div class="mini-day empty" aria-hidden="true"></div>';
        const date = dateStr(m,d), matches = all.filter(e => e.start <= date && e.end >= date);
        const groups = new Map();
        const hasPersonalSnooker = matches.some(e => e.iconKey === 'personal-snooker');
        matches.forEach(e => {
          const iconKey = hasPersonalSnooker && e.category === '斯诺克' ? 'personal-snooker' : e.iconKey;
          const key = (e.anniversary ? 'anniversary:' : '')+(iconKey || (itemThemes[e.category] ? e.category : e.calendar));
          if (!groups.has(key)) groups.set(key, { colors:e.anniversary ? itemThemes.anniversary : itemThemes[e.category] || itemThemes[e.calendar], category:e.category, iconKey, calendar:e.calendar, names:[] });
          groups.get(key).names.push(annualName(e));
        });
        const forecast = groups.size < 3 ? weather(date) : '';
        const label = date+' '+matches.map(annualName).join('；');
        return `<button class="mini-day ${date === beijingDay() ? 'today' : ''} ${matches.some(e => e.anniversary) ? 'has-summary-anniversary' : ''}" data-date="${date}" data-month="${m}" title="${esc(label)}" aria-label="${esc(label)}"><span class="summary-day-number">${d}</span><span class="summary-day-icons">${[...groups.values()].slice(0,3).map(g => `<span class="summary-type-icon" style="color:${g.category === '足球' ? '#004d98' : g.category === '斯诺克' ? 'var(--text)' : g.colors.text}" title="${esc(g.names.join('；'))}" aria-hidden="true">${summaryIcon(g.iconKey || g.category,g.calendar)}</span>`).join('')}${forecast}</span></button>`;
      }).join('')}</div>${showHealth ? healthHarvest(m) : ''}</section>`;
    }).join('')}</div>`;
  }
  const style = document.createElement('style');
  style.textContent = `.summary-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:7px;background:var(--card);min-width:770px}.summary-day{border:1px solid var(--border);border-radius:16px}.summary-scroll{overflow-x:auto}.summary-grid>.weekday{background:var(--card);padding:12px 4px}.summary-day{min-width:0;min-height:126px;background:var(--cell);padding:8px}.summary-day.out{background:var(--card);border-radius:8px}.summary-day.today{box-shadow:inset 0 0 0 2px var(--purple)}.summary-date{display:flex;align-items:center;justify-content:space-between;min-height:34px;margin-bottom:5px}.summary-event{display:flex;align-items:flex-start;gap:5px;width:100%;min-width:0;margin:5px 0;padding:6px;text-align:left;line-height:1.5;font-size:12px;color:var(--summary-event-ink);border:0;border-left:3px solid var(--event-color);border-radius:4px;background:var(--summary-event-layer),var(--summary-event-base,var(--cell))}.summary-event svg{flex:none;width:14px;height:14px;margin-top:2px;color:var(--summary-event-ink)}.summary-event span{min-width:0;overflow-wrap:anywhere}.summary-weather{display:inline-flex}.summary-annual .mini-day{min-height:44px;height:auto;position:relative}.summary-annual .weather-icon{width:18px;height:18px}.summary-annual .mini-day .day-dot{background:var(--purple)}.summary-mobile-hint{display:none}.summary-status{font-size:12px;line-height:1.7;color:var(--muted);margin:12px 0}.summary-status a{color:var(--purple)}@media(max-width:760px){.summary-grid{gap:3px}.summary-day{border-radius:10px}}@media(max-width:680px){.summary-mobile-hint{display:block;font-size:12px;color:var(--muted);padding:0 12px}.summary-day{min-height:108px}.summary-month .calendar-title{flex-wrap:wrap;gap:8px}.summary-month .calendar-title .muted{font-size:11px}}`;
  document.head.append(style);
  style.textContent += `.summary-annual .mini-day{display:flex;flex-direction:column;align-items:center;justify-content:flex-start;gap:4px;min-height:58px;padding:5px 2px;min-width:0}.summary-day-number{padding:0 3px;border-radius:3px;color:var(--text)}.summary-day-icons{display:flex;flex-wrap:nowrap;align-items:center;justify-content:center;gap:2px;min-width:0;width:100%;max-width:100%}.summary-day-icons .summary-type-icon{display:inline-flex;flex:0 1 17px;min-width:0;padding:0;border-radius:3px}.summary-day-icons .summary-type-icon svg{display:block;width:100%;height:auto;aspect-ratio:1}.summary-day-icons .summary-weather{flex:none}:root[data-theme] .summary-annual .mini-day:not(.calendar-holiday){background:transparent;color:var(--text)}:root[data-theme] body.summary-page .summary-annual .mini-day.today{background:#d90036!important;border-color:#d90036!important;box-shadow:none;color:#fff!important}:root[data-theme] .summary-annual .mini-day.today .summary-day-number{color:#fff}`;

  style.textContent += `:root[data-theme="cream"] .summary-grid,:root[data-theme="cream"] .summary-grid>.weekday,:root[data-theme="cream"] .summary-day{background:#ffffff;--summary-event-base:#ffffff}`;

  style.textContent += `.summary-page .calendar-topbar .period-control strong,.summary-page .calendar-topbar .mobile-menu{color:var(--text)}.summary-page .calendar-topbar select,.summary-page .calendar-topbar select option,.summary-page .calendar-topbar .period-control button{background:var(--surface-strong);color:var(--text)}:root[data-theme="cream"] .summary-page .switch button:not(.active){color:#e1ddcd}.summary-page .title-actions>.primary{display:none}.summary-grid>.weekday{height:auto;min-height:36px;line-height:1.5;padding:8px 4px}`;
  style.textContent += `
.summary-date-label,.summary-month-zodiac{display:inline-flex;align-items:center;gap:6px;white-space:nowrap}
.summary-zodiac-mark{color:#b8b8b8;font:400 15px/1 "Segoe UI Symbol",sans-serif}
.summary-month-zodiac{gap:8px;margin-right:calc((100% - 18px)/14 - 7px)}
.summary-month-zodiac .summary-zodiac-mark{font-size:24px}
.summary-page .title-row.summary-heading-row{display:flex;flex-direction:row;align-items:flex-end;flex-wrap:nowrap;gap:20px;max-width:100%;overflow-x:auto;padding-bottom:6px;margin-bottom:18px}
.summary-heading-row>div:first-child,.summary-heading-row .topic-tabs,.summary-heading-row .title-actions,.summary-heading-row .search{flex:0 0 auto;white-space:nowrap}
.summary-heading-row .eyebrow{font-size:10px;line-height:14px;margin:0 0 8px}
.summary-heading-row h1{display:flex;align-items:center;gap:8px;height:44px;margin:0;font-size:28px;line-height:1.2;letter-spacing:0}
.summary-heading-row h1 span{font-size:28px;line-height:1.2;margin:0;letter-spacing:0}
.summary-heading-row .topic-tabs,.summary-heading-row .title-actions,.summary-heading-row .switch{display:flex;align-items:center;flex-wrap:nowrap;height:44px;box-sizing:border-box}
.summary-heading-row .topic-tabs{gap:4px}
.summary-heading-row .topic-tabs button{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:44px;padding:0 10px;line-height:1;font-size:14px;box-sizing:border-box}
.summary-heading-row .summary-filter-icon{display:inline-flex;align-items:center;margin:0}
.summary-heading-row .summary-filter-icon svg{width:16px;height:16px;flex-shrink:0}
@media(max-width:760px){div.summary-event{gap:2px;padding-inline:2px}div.summary-event svg{width:12px;height:12px}}
.summary-heading-row .title-actions{margin-left:auto}
.summary-heading-row .switch{padding:3px;gap:2px}
.summary-heading-row .switch button{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:36px;padding:0 12px;font-size:14px;line-height:1;box-sizing:border-box}
.summary-heading-row .switch button svg{display:block;width:16px;height:16px}
.summary-heading-row .search{display:flex;align-items:center;width:180px;height:44px;padding:3px;gap:4px;box-sizing:border-box}
.summary-heading-row .search input{width:0;flex:1;min-width:0;height:36px;padding:0 8px;font-size:14px;line-height:normal;box-sizing:border-box}
.summary-heading-row .search button{height:36px;padding:0 8px;line-height:1;font-size:14px}
.summary-heading-row .summary-category-filter{position:relative;height:44px}
.summary-category-filter>.summary-filter-icon{position:absolute;left:12px;top:14px;pointer-events:none;color:var(--purple)}
.summary-category-select{height:44px;min-width:112px;padding:0 30px 0 36px;border:1px solid var(--border);border-radius:8px;background:var(--surface-strong);color:var(--text);font:inherit;font-size:14px;cursor:pointer;box-sizing:border-box}
.summary-category-select:focus-visible{outline:2px solid var(--purple);outline-offset:2px}
.summary-day-icons:has(> :nth-child(2)){display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1px;justify-items:center}
.summary-day-icons > :nth-child(3):last-child{grid-column:1/-1}
.summary-day-icons .summary-type-icon{width:100%;max-width:16px}
.summary-annual .summary-day-icons:has(> :nth-child(2)) .weather-icon{width:12px;height:12px}
.summary-annual .today .calendar-holiday-rest{color:inherit}
@media(max-width:1600px){.summary-page .title-row.summary-heading-row{gap:14px}.summary-heading-row h1,.summary-heading-row h1 span{font-size:26px}.summary-heading-row .topic-tabs{gap:2px}.summary-heading-row .topic-tabs button{padding:0 8px;font-size:13px}.summary-heading-row .switch button{padding:0 9px;font-size:13px}.summary-heading-row .search{width:160px}.summary-heading-row .search input,.summary-heading-row .search button{font-size:13px}}
@media(max-width:760px){
  .summary-page .title-row.summary-heading-row{flex-wrap:wrap;gap:10px;justify-content:space-between;overflow:visible}
  .summary-heading-row .title-actions{margin-left:0}
}
`;


  style.textContent += `:root[data-theme] .summary-page :is(.summary-day,.mini-day).has-summary-anniversary{background:#fce1ed!important;color:#552338!important;border-color:#e969b3!important}`;

  const zodiacNames = ['水瓶座','双鱼座','白羊座','金牛座','双子座','巨蟹座','狮子座','处女座','天秤座','天蝎座','射手座','摩羯座'];
  function openZodiacWheel() {
    const dialog = document.createElement('dialog');
    dialog.className = 'summary-zodiac-dialog';
    dialog.innerHTML = `<button class="dialog-close" aria-label="关闭星座转盘">×</button><h2>星座</h2><div class="zodiac-wheel">${zodiacSymbols.map((symbol,index) => `<span class="zodiac-sector" style="--angle:${index*30}deg"></span><span class="zodiac-wheel-sign" style="--angle:${index*30+15}deg" title="${zodiacNames[index]}"><span>${symbol}&#xFE0E;</span><small>${zodiacNames[index]}</small></span>`).join('')}<div class="zodiac-pointer"></div><span class="zodiac-pivot"></span></div><p class="zodiac-current" role="status"></p>`;
    const update = () => {
      const date = beijingDay(), month = Number(date.slice(5,7))-1, day = Number(date.slice(8));
      const sign = day < zodiacStartDays[month] ? (month+11)%12 : month;
      dialog.querySelector('.zodiac-pointer').style.transform = `rotate(${sign*30+15}deg)`;
      dialog.querySelectorAll('.zodiac-wheel-sign').forEach((node,index) => node.classList.toggle('active',index===sign));
      dialog.querySelector('.zodiac-current').textContent = date+' · '+zodiacNames[sign];
    };
    document.body.append(dialog);
    update();
    dialog.showModal();
    const timer = setInterval(update,60000);
    dialog.querySelector('.dialog-close').onclick = () => dialog.close();
    dialog.addEventListener('close',() => { clearInterval(timer);dialog.remove(); },{once:true});
  }
  style.textContent += `
:root[data-theme] .summary-annual .summary-current-month{border:2px solid #d90036}
:root[data-theme] .summary-page .months .summary-current-month{background:#d90036;color:#fff;font-weight:700}
:root[data-theme] .summary-page .months .summary-current-month small{color:#fff}
.summary-zodiac-button{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:44px;padding:0 22px;border:1px solid var(--border);border-radius:8px;background:var(--surface-strong);color:var(--text);white-space:nowrap}
.summary-zodiac-button svg{width:18px;height:18px;flex-shrink:0;color:var(--purple)}
.summary-zodiac-dialog{width:min(460px,calc(100vw - 32px));max-height:90dvh;padding:24px;overflow:auto;background:var(--card);color:var(--text);border:1px solid var(--border);border-radius:18px}
.summary-zodiac-dialog h2{margin:0 0 22px}
.zodiac-wheel{position:relative;width:100%;aspect-ratio:1;border:3px double currentColor;border-radius:50%;color:var(--text)}
.zodiac-wheel:before{content:'';position:absolute;inset:17%;border:2px solid currentColor;border-radius:50%}
.zodiac-sector{position:absolute;left:50%;top:0;height:50%;width:1px;transform-origin:bottom;transform:rotate(var(--angle));background:linear-gradient(currentColor 0 34%,transparent 34%)}
.zodiac-wheel-sign{position:absolute;left:calc(50% - 23px);top:calc(50% - 22px);width:46px;height:44px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;font:28px/1 "Segoe UI Symbol",sans-serif;transform:rotate(var(--angle)) translateY(calc(-1 * min(162px,36vw))) rotate(calc(-1 * var(--angle)))}
.zodiac-wheel-sign small{font:10px/1.2 system-ui,sans-serif;white-space:nowrap}
.zodiac-wheel-sign.active{color:var(--purple);font-weight:700}
.zodiac-pointer{position:absolute;left:calc(50% - 5px);bottom:50%;width:10px;height:31%;background:var(--purple);clip-path:polygon(50% 0,100% 100%,50% 90%,0 100%);transform-origin:50% 100%}
.zodiac-pivot{position:absolute;left:calc(50% - 6px);top:calc(50% - 6px);width:12px;height:12px;border-radius:50%;background:var(--purple)}
.zodiac-current{text-align:center;margin:20px 0 0}
@media(max-width:500px){.zodiac-wheel-sign{transform:rotate(var(--angle)) translateY(calc(-1 * (100vw - 86px) * .41)) rotate(calc(-1 * var(--angle)));font-size:24px}}
`;
  function notice() {
    return '';
  }
  window.SuperCalendarHome = { entries:summaryEntries, activities:()=>planEntries().filter(p=>p.iconKey), summaryIcon, monthly, annual, notice, bind() {
    if (state.page === 'home') {
      const current = beijingDay();
      document.querySelectorAll('.months [data-month]').forEach(button => {
        button.classList.toggle('summary-current-month', current.startsWith(state.year+'-'+String(Number(button.dataset.month)+1).padStart(2,'0')));
      });
      const heading = document.querySelector('main > .title-row');
      const toolbar = document.querySelector('main > .hub-toolbar');
      if (heading && toolbar) {
        heading.classList.add('summary-heading-row');
        heading.setAttribute('tabindex', '0');
        heading.setAttribute('aria-label', '日历标题、分类与搜索，窄屏可左右滑动');
        const filters = toolbar.querySelector('.topic-tabs');
        const selectedIcon = filters.querySelector('button.active .summary-filter-icon')?.outerHTML || '';
        filters.classList.add('summary-category-filter');
        filters.innerHTML = selectedIcon + `<select class="summary-category-select" aria-label="日历分类">${categories().map(key => `<option value="${esc(key)}" ${state.category === key ? 'selected' : ''}>${esc(key === '全部' ? key : calendars[key].label)}</option>`).join('')}</select>`;
        filters.querySelector('select').onchange = event => {
          state.category = event.target.value;
          render();
          document.querySelector('.summary-category-select')?.focus({preventScroll:true});
        };
        heading.insertBefore(filters, heading.querySelector('.title-actions'));
        if (state.view === 'year') {
          const button = document.createElement('button');
          button.className = 'summary-zodiac-button';
          button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 19 19 5M10 5h9v9M5 10l9 9"/></svg><span>星座</span>';
          button.onclick = openZodiacWheel;
          heading.append(button);
        } else heading.append(toolbar.querySelector('.search'));
        toolbar.remove();
      }
    }
    document.querySelectorAll('[data-summary-life-date]').forEach(button => button.onclick = () => showLifeDate(button.dataset.summaryLifeDate));
    document.querySelectorAll('[data-summary-target]').forEach(button => button.onclick = () => { location.hash = button.dataset.summaryTarget; });
  } };
  // Use the same snapshot loader and source refresh as the dedicated calendars.
  const loadFootball = loadFootballSnapshot;
  loadFootballSnapshot = async function() { await loadFootball(); if (state.page === 'home') render(); };
  const refresh = () => {
    const changed = syncCalendarDay();
    if (state.page === 'home' || (changed && state.view !== 'week')) render();
    if (changed) loadCodexSnapshot();
  };
  const tournamentScript = document.createElement('script');
  tournamentScript.src = new URL('../snooker-calendar/tournaments.js?v=20261230-calendar-2027', document.currentScript.src).href;
  tournamentScript.onload = () => {
    refresh();
    if (state.page === 'sports') render();
  };
  tournamentScript.onerror = refresh;
  document.head.append(tournamentScript);
  window.addEventListener('investment-calendar-update', refresh);
  function scheduleMidnight() {
    const midnight = Date.parse(beijingDay() + 'T00:00:00+08:00') + 86400000;
    setTimeout(() => { refresh(); scheduleMidnight(); }, Math.max(1, midnight - Date.now()));
  }
  scheduleMidnight();
  window.addEventListener('pageshow', event => { if (event.persisted) refresh(); });
  window.addEventListener('focus', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  setInterval(() => { if (beijingDay() !== today) refresh(); }, 30000);
  setInterval(() => { if (!document.hidden && state.page === 'home') loadCodexSnapshot(); }, 300000);
})();
