/* Visual layout from the supplied demo; the existing data and filters remain authoritative. */
(() => {
  const escape = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const labels = { live: '正在进行', upcoming: '即将开始', ended: '已结束' };
  const dateLabel = value => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return '日期待定';
    const date = new Date(`${value}T12:00:00+08:00`);
    const weekday = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', weekday: 'short' }).format(date);
    return `${Number(value.slice(5, 7))}月${Number(value.slice(8))}日 ${weekday}`;
  };
  const stylesheet = document.createElement('style');
  stylesheet.textContent = `
    body[data-active-nav="schedule"]{font-size:14px;line-height:1.55}
    body[data-active-nav="schedule"] .title-row,body[data-active-nav="schedule"] .legend-row,body[data-active-nav="schedule"] .status-filter,body[data-active-nav="schedule"] main>.theme-picker{display:none}
    body[data-active-nav="schedule"] main>div[style="height:26px"]{display:none}
    body[data-active-nav="schedule"] .schedule-control{margin:0 0 16px;flex-flow:row wrap;gap:8px;align-items:center;justify-content:flex-start}
    .schedule-control select{color:var(--text);border:1px solid var(--border);background:var(--card);border-radius:7px;font-size:14px;padding:7px}
    .schedule-control>span{margin-left:auto}
    body[data-active-nav="schedule"] .details-list{gap:12px}
    :root[data-theme] .event-row-card[data-event-status="live"]{background:color-mix(in srgb,#ff69b4 21%,var(--card))}
    body[data-active-nav="results"] .event-row-card[data-event-status="ended"]{background:transparent!important;border:0;border-bottom:1px solid var(--line);border-radius:0;box-shadow:none!important}
    .schedule-summary.event-card{position:relative;display:flex;align-items:center;gap:12px;min-width:0;min-height:0;padding:12px 14px!important;border:1px solid var(--line);border-radius:12px;background:var(--card);overflow:visible}
    .redesign-panel>.schedule-summary{margin-bottom:12px}
    .schedule-summary .event-row-main{display:flex;align-items:center;gap:10px;flex:1;min-width:0;min-height:36px!important;padding:0;text-align:left;background:transparent;white-space:nowrap}
    .schedule-summary .event-row-main svg{flex:none;width:20px;height:20px;color:var(--selection)}
    .schedule-summary h2{min-width:0;overflow:hidden;text-overflow:ellipsis;margin:0;font-size:19px;line-height:1.45}
    .redesign-panel .schedule-summary .badge{display:none}
    .schedule-summary .event-range{flex:none;white-space:nowrap;font-size:12px;color:var(--muted)}
    .schedule-summary .event-range:has(span){display:grid;line-height:1.5}
    .schedule-summary .save{position:static;order:4;flex:none;width:25px;height:32px;padding:3px}
    .schedule-summary .redesign-detail-button,.schedule-date-picker>summary,.schedule-search{display:flex;align-items:center;justify-content:center;min-height:36px;gap:6px;white-space:nowrap;padding:0 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:var(--text);font:inherit;font-size:12px;cursor:pointer}
    .schedule-summary .redesign-detail-button{order:3;color:var(--selection)}
    .schedule-date-picker>summary{list-style:none}
    .schedule-date-picker>summary::-webkit-details-marker{display:none}
    .schedule-date-picker>summary:after{content:'⌄';color:var(--muted)}
    .schedule-date-picker[open]>summary,.schedule-search:focus-within{border-color:var(--selection)}
    .schedule-search{width:clamp(150px,17vw,238px);min-width:0;gap:0;padding:0;cursor:text}
    .schedule-search .match-query-filters{flex:1;min-width:0;margin:0}
    .schedule-search .match-query-filters input{width:100%;height:34px;padding:0 0 0 10px;outline:none;background:transparent;border:0;font-size:12px}
    .schedule-summary .schedule-search .match-player-filters{position:static;flex:0 0 28px;margin:0}
    .schedule-summary .schedule-search .match-player-filters summary{height:34px;min-height:0;gap:0;padding:0 7px 0 0;border:0;font-size:0;overflow:hidden;background:transparent}
    .schedule-summary .schedule-search .match-player-filters summary:after{font-size:14px}
    .schedule-summary .schedule-search .match-player-filters summary:hover:after{color:var(--selection)}
    .schedule-summary .match-player-menu{right:0;top:calc(100% + 4px);max-width:100%}
    .redesign-panel .schedule-date-picker .match-date-calendar{position:absolute;z-index:35;top:calc(100% + 4px);left:0;right:0;min-height:0;padding:8px;margin:0;box-shadow:0 8px 22px #0003}
    .schedule-date-picker .match-date-calendar .match-date-list{display:grid;grid-template-columns:repeat(auto-fit,minmax(69px,1fr));grid-auto-flow:row;max-height:240px;overflow-y:auto}
    .schedule-date-picker .match-date-list .match-date-option{min-width:0;min-height:58px;padding:4px 8px}
    .schedule-date-picker .match-date-list .match-date-option strong{font-size:18px}
    .schedule-date-picker .match-date-list .match-date-count{right:4px;width:20px;height:20px}
    .schedule-date-picker .match-date-calendar .match-date-all{flex-basis:72px}
    @media(max-width:1100px){.schedule-summary.event-card{gap:7px;padding:9px!important}.redesign-panel[data-roster-view="matches"] .schedule-summary .event-range{display:none}.schedule-summary h2{font-size:16px}.schedule-summary .event-row-main{gap:6px}.schedule-search{width:138px}}
    @media(max-width:680px){
      .schedule-summary.event-card{gap:4px;padding:7px 5px!important}
      .schedule-summary .event-row-main svg{display:none}
      .schedule-summary .event-range{font-size:10px}
      .schedule-summary h2{font-size:13px}
      .schedule-date-picker>summary,.schedule-summary .redesign-detail-button{font-size:11px;padding:0 5px;gap:2px}
      .schedule-summary .save{width:20px;padding:2px}
      .schedule-search{width:92px}.schedule-search .match-query-filters input{padding-left:5px;font-size:11px}.schedule-summary .schedule-search .match-player-filters{flex-basis:20px}
    }
    .redesign-panel.inline-bracket{padding:0;margin:0;background:transparent;border-radius:0}
    .redesign-panel .match-date-calendar{display:flex;align-items:stretch;padding:5px 7px;gap:4px;border:1px solid var(--line);background:var(--card);border-radius:13px;min-height:84px;margin:0 0 18px;scroll-margin-top:90px}
    .redesign-panel .match-date-list{display:flex;order:1;flex:1;min-width:0;overflow:auto;scrollbar-width:none;gap:4px;background:transparent;border:0;border-radius:0}
    .redesign-panel .match-date-option{flex:1;min-width:90px;min-height:72px;align-items:flex-start;padding:6px 11px;border:0!important;border-radius:9px;gap:2px;text-align:left;background:transparent}
    .redesign-panel .match-date-option strong{font-size:24px}.redesign-panel .match-date-option small,.redesign-panel .match-date-option span{font-size:10px}
    .redesign-panel .match-date-option.is-selected{background:var(--selection);color:var(--selection-ink)}.redesign-panel .match-date-option.is-selected small,.redesign-panel .match-date-option.is-selected span{color:inherit}
    .redesign-panel .match-date-option.is-today:not(.is-selected){background:color-mix(in srgb,var(--selection) 12%,var(--card))}
    .redesign-panel .match-date-count{position:absolute;right:8px;top:50%;transform:translateY(-50%);width:24px;height:24px;background:color-mix(in srgb,var(--text) 8%,transparent);font-size:10px}
    .redesign-panel .match-date-all{order:2;flex:0 0 100px;border:0;border-left:1px solid var(--line);border-radius:0;background:transparent;font-size:11px;margin-left:3px;color:var(--muted);height:auto}
    .redesign-panel .match-date-all.is-selected{color:var(--selection);background:color-mix(in srgb,var(--selection) 7%,transparent)}
    .redesign-content-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:22px;align-items:start}.redesign-match-main{min-width:0}
    .results-upcoming{grid-column:1/-1}.results-upcoming>summary{cursor:pointer;color:var(--purple);padding:14px 0}.results-upcoming>.event-row-card{margin-top:14px}.redesign-list-top{display:flex;justify-content:space-between;align-items:flex-end;gap:14px;margin-bottom:12px}.redesign-list-title h3{margin:0 0 5px;font-size:21px;line-height:1.3}.redesign-list-title p{font-size:12px;color:var(--muted);margin:0}
    .redesign-panel .match-controls-row{margin:0 0 10px;gap:8px;align-items:center;flex-direction:row;flex-wrap:wrap}
    .redesign-panel .match-status-filters{border:0;background:transparent;gap:7px;overflow:visible;flex:1 1 auto;flex-wrap:wrap}
    .redesign-panel .match-status-filters button{display:flex;gap:7px;min-height:38px;padding:0 12px;border:1px solid var(--line);border-radius:8px;font-size:12px;background:var(--card);color:var(--muted)}
    .redesign-panel .match-status-filters button:before{content:'';width:7px;height:7px;border-radius:50%;background:var(--muted)}
    .redesign-panel .match-status-filters button[data-match-filter="live"]:before{background:var(--live,var(--selection))}.redesign-panel .match-status-filters button[data-match-filter="upcoming"]:before{background:var(--upcoming,var(--muted))}
    .redesign-panel .match-status-filters button[aria-pressed="true"]{background:var(--selection);color:var(--selection-ink);border-color:var(--selection)}
    .redesign-panel .match-status-filters button b{padding:2px 6px;border-radius:8px;background:color-mix(in srgb,var(--text) 8%,transparent);font-size:10px}
    .redesign-panel .match-player-filters{flex:0 1 155px;margin:0}.redesign-panel .match-player-filters summary{min-height:38px;font-size:12px}
    .redesign-panel .knockout-chart,.redesign-panel .inline-bracket-rounds{padding:0;display:block}
    .redesign-status-group{margin-top:9px;border:1px solid var(--line);border-radius:13px;overflow:hidden;background:var(--card)}
    .redesign-status-group[data-group-status="ended"],.redesign-status-group[data-group-status="ended"] .redesign-status-heading{background:transparent}
    .redesign-status-group[data-group-status="ended"]{border:0;border-radius:0;box-shadow:none}
    .has-winner,.has-winner .bracket-player,.has-winner [data-bracket-player],.has-winner .match-name{background:transparent!important;box-shadow:none!important}
    .live-results-list .inline-bracket-round{background:transparent!important}
    .redesign-status-heading{height:45px;display:flex;gap:9px;align-items:center;padding:0 17px;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--selection) 4%,var(--card));font-size:12px;margin:0!important;color:var(--text)!important}
    .redesign-status-heading:before{content:'';width:8px;height:8px;border-radius:50%;background:var(--muted)}.redesign-status-group[data-group-status="live"] .redesign-status-heading:before{background:var(--live,var(--selection))}.redesign-status-group[data-group-status="upcoming"] .redesign-status-heading:before{background:var(--upcoming,var(--muted))}
    .redesign-status-heading small{font-size:11px;color:var(--muted);font-weight:400}.redesign-status-heading>span{margin-left:auto;font-size:10px;color:var(--muted);font-weight:400}
    [data-group-status="ended"] .redesign-status-heading>span{display:block}
    .redesign-panel .knockout-match,.redesign-panel .knockout-match.has-winner,.redesign-panel .match-fixture.inline-bracket-match,.redesign-panel .earlier-matches .knockout-match{display:grid;grid-template-columns:85px minmax(0,1fr) 65px 14px;align-items:center;gap:8px;min-height:83px;padding:11px 14px;margin:0;border:0;border-bottom:1px solid var(--line);border-radius:0;background:transparent!important;box-shadow:none}
    .redesign-panel .knockout-match:last-child,.redesign-panel .match-fixture:last-child{border-bottom:0}.redesign-panel [data-redesign-match]{cursor:pointer}.redesign-panel [data-redesign-match]:focus-visible{outline:2px solid var(--selection);outline-offset:-3px}
    .redesign-panel .knockout-match-meta{display:flex;flex-direction:column;align-items:flex-start;gap:5px;font-size:10px}.redesign-panel .match-clock,.redesign-panel .match-when strong{font-size:17px;line-height:1.1}
    .redesign-panel .knockout-match-meta strong{font-size:10px;font-weight:400}.redesign-panel .match-when{display:flex;flex-direction:column;align-items:flex-start;gap:5px}
    .redesign-panel .knockout-match-players,.redesign-panel .match-pair{display:grid;grid-template-columns:minmax(0,1fr) 74px minmax(0,1fr);gap:8px;margin:0;padding:0}
    .redesign-panel .match-entrant,.redesign-panel .match-entrant-away{display:flex;flex-direction:row;align-items:center;gap:9px;min-width:0}.redesign-panel .match-entrant-away{flex-direction:row-reverse}
    .redesign-panel .match-name,.redesign-panel .match-entrant-away .match-name{width:auto;min-width:0;align-items:flex-start;text-align:left;gap:4px}.redesign-panel .match-entrant-away .match-name{align-items:flex-end;text-align:right}
    .match-flag svg{stroke:none!important;stroke-width:0!important}
    .redesign-panel .match-portrait{width:49px;height:53px;flex-shrink:0;border-radius:9px}.redesign-panel .match-name>[data-bracket-player]{font-size:13px;font-weight:600;line-height:1.5;white-space:normal;overflow-wrap:anywhere;background:transparent;height:auto}
    .redesign-panel .match-name>.bracket-winner{color:var(--selection)!important;font-weight:750}.redesign-panel .knockout-score{gap:6px;font-size:24px}.redesign-panel .knockout-score b{font-size:24px}.redesign-panel .knockout-score span{font-size:13px;color:var(--muted)}
    .redesign-panel .match-score>span,.redesign-panel .match-score>small{display:none}.redesign-panel .match-score>div{background:transparent;border:0;padding:0;min-height:0}.redesign-panel .match-score b{font-size:24px!important}
    .redesign-round-label{text-align:right;font-size:11px;color:var(--muted)}.redesign-round-label small{display:block;font-size:10px;margin-top:4px}.redesign-chevron{color:var(--muted);font-size:21px}
    .redesign-panel .match-eliminated{top:-12px;right:-28px;width:23px;height:17px;font-size:7px}.redesign-panel .earlier-matches{margin-top:12px}.redesign-panel .earlier-matches summary{padding:10px 0;font-size:12px}
    .redesign-match-dialog{width:min(600px,calc(100vw - 30px));padding:25px;border:1px solid var(--line);border-radius:16px;background:var(--card);color:var(--text)}.redesign-match-dialog::backdrop{background:#0009}.redesign-match-dialog h2{margin:0 30px 8px 0;font-size:24px}.redesign-match-dialog>p{font-size:12px;color:var(--muted)}.redesign-match-dialog .dialog-close{position:absolute;right:12px;top:10px}.redesign-dialog-pair{display:grid;grid-template-columns:1fr 60px 1fr;align-items:center;gap:10px;margin-top:25px;text-align:center}.redesign-dialog-pair .match-entrant{display:flex;align-items:center;flex-direction:column-reverse;gap:10px}.redesign-dialog-pair .match-portrait{position:relative;display:block;width:75px;height:85px;overflow:hidden;border-radius:9px;border:1px solid var(--line)}.redesign-dialog-pair .match-name{display:flex;align-items:center;flex-direction:column;gap:5px}.redesign-dialog-pair .match-name>[data-bracket-player]{font-size:14px;line-height:1.4}.redesign-dialog-pair .match-eliminated{display:none}.redesign-dialog-pair .match-score>span,.redesign-dialog-pair .match-score>small{display:none}
    .bottom-note{margin-top:38px;padding-top:23px;border-top:1px solid var(--line);font-size:11px}
    @media(max-width:1200px){.redesign-topbar-inner{gap:15px}.redesign-topbar .nav button{padding:0 7px;font-size:11px}.redesign-top-actions .snapshot{display:none}.redesign-content-grid{grid-template-columns:minmax(0,1fr);gap:15px}.redesign-panel .knockout-match,.redesign-panel .knockout-match.has-winner,.redesign-panel .match-fixture.inline-bracket-match{grid-template-columns:72px minmax(0,1fr) 55px 10px;gap:5px;padding:11px 10px}.redesign-panel .knockout-match-players,.redesign-panel .match-pair{grid-template-columns:minmax(0,1fr) 55px minmax(0,1fr);gap:5px}.redesign-panel .match-portrait{width:43px;height:50px}.redesign-panel .match-entrant,.redesign-panel .match-entrant-away{gap:6px}.redesign-panel .match-name>[data-bracket-player]{font-size:12px}}
    @media(max-width:950px){.redesign-content-grid{grid-template-columns:minmax(0,1fr)}.redesign-panel .match-date-option{flex:0 0 102px}}
    @media(max-width:680px){
      .redesign-panel .match-date-calendar{min-height:75px;margin-bottom:21px;padding:5px;gap:0}.redesign-panel .match-date-option{flex:0 0 76px;min-width:76px;min-height:65px;padding:5px 7px}.redesign-panel .match-date-count{top:15px;right:4px;width:17px;height:17px;font-size:9px}.redesign-panel .match-date-option strong{font-size:23px}.redesign-panel .match-date-option small,.redesign-panel .match-date-option span{font-size:9px}.redesign-panel .match-date-all{flex-basis:67px;padding:7px 5px;font-size:10px}
      .redesign-list-top{display:block}.redesign-list-title h3{font-size:20px}.redesign-list-title p{font-size:11px}.redesign-panel .match-controls-row{gap:8px;margin:12px 0}.redesign-panel .match-status-filters{flex-wrap:nowrap;overflow:auto;scrollbar-width:none;gap:5px}.redesign-panel .match-status-filters button{flex:0 0 auto;padding:0 10px;min-height:35px;font-size:11px}.redesign-panel .match-player-filters{flex:0 0 160px;margin-left:auto}
      .redesign-panel .knockout-match,.redesign-panel .knockout-match.has-winner,.redesign-panel .match-fixture.inline-bracket-match,.redesign-panel .earlier-matches .knockout-match{grid-template-columns:minmax(0,1fr);gap:6px;min-height:118px;padding:11px 12px 9px}.redesign-panel .knockout-match-meta,.redesign-panel .match-when{flex-direction:row;align-items:center;gap:9px;padding-bottom:5px;border-bottom:1px solid var(--line);font-size:10px}.redesign-panel .knockout-match-meta strong{margin-left:auto}.redesign-panel .match-clock,.redesign-panel .match-when strong{font-size:12px}.redesign-panel .knockout-match-players,.redesign-panel .match-pair{grid-template-columns:minmax(0,1fr) 57px minmax(0,1fr);gap:6px;padding-top:5px}.redesign-panel .match-entrant,.redesign-panel .match-entrant-away{flex-direction:column;align-items:center;gap:3px}.redesign-panel .match-name,.redesign-panel .match-entrant-away .match-name{align-items:center;text-align:center}.redesign-panel .match-portrait{width:41px;height:41px;border-radius:8px}.redesign-panel .match-name>[data-bracket-player]{font-size:12px;line-height:1.4}.redesign-panel .knockout-score b{font-size:22px}.redesign-panel .knockout-score .redesign-vs{font-size:13px}.redesign-round-label,.redesign-chevron{display:none}.redesign-status-heading{height:39px;padding:0 11px}.redesign-status-heading>span{display:none}.redesign-panel .match-eliminated{right:-27px;top:-7px}
      body[data-active-nav="schedule"] .bottom-note{display:block;line-height:2.2}.redesign-match-dialog{padding:19px}.redesign-match-dialog h2{font-size:21px}
    }
  `;
  stylesheet.textContent += `
    .calendar-back-link{display:inline-block;margin-left:14px;font-size:12px;line-height:1.5;font-weight:500;white-space:nowrap;color:var(--selection)}
    @media(max-width:680px){header:has(.calendar-back-link){position:relative;height:92px!important;padding-top:26px!important}header .calendar-back-link{position:absolute;top:8px;left:17px;margin:0;font-size:11px}}
    .redesign-panel [data-redesign-match]{grid-template-columns:minmax(0,1fr)!important;min-height:116px!important;padding:12px 30px 12px 18px!important}
    .redesign-panel .match-when,.redesign-panel .knockout-match-meta,.redesign-panel .redesign-round-label,.redesign-panel .redesign-chevron,.redesign-panel .match-flag{display:none!important}
    .redesign-panel .match-pair,.redesign-panel .knockout-match-players{grid-column:1;width:min(100%,440px);margin-inline:auto;grid-template-columns:minmax(0,1fr) 80px minmax(0,1fr)!important;align-items:center;gap:12px!important}
    .redesign-panel .match-entrant,.redesign-panel .match-entrant-away{display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center;gap:5px!important;text-align:center}
    .redesign-panel .match-name,.redesign-panel .match-entrant-away .match-name{align-items:center!important;text-align:center!important;width:100%}
    .redesign-panel .match-name>[data-bracket-player]{font-size:13px!important;line-height:1.35;overflow-wrap:normal}
    .redesign-panel .match-portrait-wrap{display:block!important;width:56px!important;min-width:0!important;left:auto!important;right:auto!important;align-self:center!important}
    .redesign-panel .match-portrait{width:56px!important;height:62px!important}
    .redesign-panel .match-portrait img{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;object-fit:contain!important;object-position:center!important;transform:none!important}
    .redesign-panel .match-score,.redesign-panel .knockout-score{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px!important;overflow:visible}
    .redesign-panel .match-score>div:not(.match-points){display:flex;align-items:center;justify-content:center;gap:7px}
    .redesign-panel .match-score>.compact-match-clock,.redesign-panel .knockout-score>.compact-match-clock{display:block!important;font-size:11px!important;line-height:1.4;color:var(--muted);font-weight:500}
    .redesign-panel .compact-score-values{display:flex;align-items:center;justify-content:center;gap:7px}
    .redesign-panel .match-points{display:none!important}
    .compact-match-date{position:relative;display:flex;justify-content:center;align-items:center;flex-wrap:wrap;gap:2px 12px;padding:9px 56px;border-bottom:1px solid var(--line);background:color-mix(in srgb,var(--selection) 6%,var(--card));font-size:13px;color:var(--muted);white-space:nowrap}
    .compact-match-date span{font-size:17px;font-weight:600;color:var(--text)}
    .compact-match-date strong{font-size:21px;font-variant-numeric:tabular-nums;color:var(--text)}
    .compact-match-date small{position:absolute;right:16px;font-size:12px}
    .draw-filters{display:grid;gap:6px;margin:10px 0 14px}
    .draw-filters>div{display:flex;flex-wrap:wrap;gap:5px;max-height:120px;overflow-y:auto}
    .draw-filters button{font:inherit;font-size:12px;font-variant-numeric:tabular-nums;padding:6px 10px;border:1px solid var(--line);border-radius:7px;background:var(--card);color:var(--muted);cursor:pointer}
    .draw-filters button[aria-pressed=true]{background:var(--selection);border-color:var(--selection);color:var(--selection-ink)}
    .draw-filtered .bracket-match,.draw-filtered .bracket-match .bracket-player{background:transparent!important}
    .draw-filtered .bracket-slot{width:100%}
    @media(max-width:680px){.draw-filtered .bracket-match .match-favorite{top:4px;right:4px;padding:1px 2px;font-size:9px}}
    .draw-filtered .bracket-slot:not([data-draw-hit]) .bracket-match{border-style:dashed}
    .draw-filtered:has(.bracket-round:only-of-type){width:100%!important;height:auto!important}
    .draw-filtered .bracket-round:only-of-type{position:static;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,206px),1fr));gap:10px;width:100%;height:auto}
    .draw-filtered .bracket-round:only-of-type h4{grid-column:1/-1;height:auto;text-align:left}
    .draw-filtered .bracket-round:only-of-type .bracket-slot{position:static;width:100%;height:auto}
    .draw-filtered .bracket-round:only-of-type .bracket-match{height:auto;padding:8px 10px}
    .draw-filtered .bracket-round:only-of-type .bracket-match small{height:18px;font-size:10px}
    .redesign-dialog-pair .match-flag{display:none!important}
    .inline-bracket .match-fixture,.inline-bracket .knockout-match,.inline-bracket .bracket-match{position:relative}
    .match-favorite{position:absolute;top:5px;right:8px;z-index:2;padding:3px 6px;border:0;border-radius:5px;background:transparent;color:var(--muted);font-size:10px;line-height:1.5;white-space:nowrap;cursor:pointer}
    .match-favorite[aria-pressed="true"]{color:var(--selection)}
    .redesign-panel .match-controls-row{justify-content:flex-start;flex-direction:row;gap:8px}
    .redesign-panel .match-status-filters{width:auto;flex:0 1 auto!important;margin:0 auto 0 0;justify-content:flex-start;min-width:0}
    .match-view-switch{display:flex;gap:4px;margin-left:auto;padding:3px;border:1px solid var(--line);border-radius:8px}
    .match-view-switch button{padding:7px 10px;border:0;border-radius:5px;background:transparent;color:var(--muted);font:inherit;font-size:12px;white-space:nowrap;cursor:pointer}
    .match-view-switch button[aria-pressed="true"]{background:var(--selection);color:var(--selection-ink)}
    .roster-gallery[hidden],.redesign-panel [data-match-list][hidden]{display:none!important}
    .roster-gallery{padding-bottom:18px}
    .roster-gallery>p{margin:0 0 18px;color:var(--muted);font-size:12px}
    .roster-layout-switch{display:none;gap:5px;white-space:nowrap}
    .redesign-panel[data-roster-view="players"] .roster-layout-switch{display:flex}
    .roster-layout-switch button{padding:8px 12px;border:1px solid var(--line);border-radius:7px;background:var(--card);color:var(--muted);font:inherit;font-size:12px;cursor:pointer}
    .roster-layout-switch button[aria-pressed="true"]{border-color:var(--selection);background:var(--selection);color:var(--selection-ink)}
    .roster-columns{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}
    .roster-column{min-width:0;padding:15px;border:1px solid var(--line);border-radius:11px;background:var(--card)}
    .roster-column h3{margin:0 0 15px;font-size:14px}.roster-column h3 small{margin-left:7px;color:var(--muted);font-size:11px;font-weight:400}
    .roster-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:16px 10px}
    .roster-player{margin:0;min-width:0;text-align:center}
    .roster-player img{display:block;width:66px;height:66px;object-fit:contain;object-position:center;margin:0 auto 8px;border:1px solid var(--line);border-radius:9px;background:var(--card)}
    .roster-player figcaption{font-size:12px;line-height:1.5;overflow-wrap:anywhere}
    .roster-player figcaption small{display:block;font-size:10px;color:var(--muted)}
    .roster-player.is-eliminated{opacity:.2}
    .redesign-panel[data-roster-view="players"] .schedule-search,.redesign-panel[data-roster-view="players"] .schedule-date-picker,.redesign-panel[data-roster-view="players"] .match-date-calendar,.redesign-panel[data-roster-view="players"] .match-status-filters,.redesign-panel[data-roster-view="players"] .match-player-filters,.redesign-panel[data-roster-view="players"] .earlier-matches,.redesign-panel[data-roster-view="players"] .match-filter-empty{display:none!important}
    @media(max-width:680px){.redesign-panel .match-controls-row{gap:4px;margin-top:0}.match-view-switch{gap:1px;padding:2px}.match-view-switch button{padding:8px 5px;font-size:11px}.redesign-panel .match-status-filters{gap:3px}.redesign-panel .match-status-filters button{gap:3px;padding:0 5px;min-height:36px;font-size:11px}.redesign-panel .match-status-filters button b{font-size:10px;padding:1px 3px}.redesign-panel .match-status-filters button:before{display:none}.redesign-panel .match-controls-row>.match-player-filters{order:3;flex:1 0 100%}.roster-columns{gap:8px}.roster-column{padding:9px 6px}.roster-column h3{font-size:12px}.roster-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 4px}.roster-player img{width:48px;height:48px}.roster-player figcaption{font-size:10px}.roster-layout-switch button{padding:8px 5px;font-size:11px}}
    .match-favorites-list{display:grid;gap:0;margin:20px 0}
    .saved-match{display:grid;grid-template-columns:220px minmax(0,1fr) auto;align-items:center;gap:16px;padding:19px 0;border-bottom:1px solid var(--line)}
    .saved-match small{display:block;color:var(--muted);margin-top:6px}.saved-match>b{font-size:16px}.saved-match>b span{font-size:12px;color:var(--muted);font-weight:400;margin:0 10px}.saved-match .match-favorite{position:static;font-size:12px}
    @media(max-width:680px){.saved-match{grid-template-columns:minmax(0,1fr) auto;gap:12px}.saved-match>b{grid-column:1/-1;grid-row:2;font-size:14px}.saved-match>.match-favorite{grid-column:2;grid-row:1}}
    @media(max-width:680px){.redesign-panel [data-redesign-match]{padding:20px 8px 9px!important;min-height:104px!important;gap:5px!important}.redesign-panel .match-pair,.redesign-panel .knockout-match-players{grid-template-columns:minmax(0,1fr) 42px minmax(0,1fr)!important;gap:4px!important}.redesign-panel .match-name>[data-bracket-player]{font-size:11px!important}.redesign-panel .match-portrait-wrap,.redesign-panel .match-portrait{width:43px!important}.redesign-panel .match-portrait{height:48px!important}
      .compact-match-date{gap:2px 7px;padding:8px 44px;font-size:12px}.compact-match-date span{font-size:15px}.compact-match-date strong{font-size:18px}.compact-match-date small{right:10px;font-size:11px}}
  `;
  document.head.append(stylesheet);

  const groupStatus = row => ['live', 'suspended'].includes(row.dataset.matchStatus) ? 'live' :
    row.dataset.matchStatus === 'ended' ? 'ended' : 'upcoming';
  const playerName = entrant => entrant?.querySelector('[data-bracket-player]')?.childNodes[0]?.textContent.trim() || '';
  const clock = row => row.dataset.matchClock || row.querySelector('.match-clock,.match-when strong')?.textContent.trim() || '';
  const finishTime = row => Number(row.dataset.matchEnd || row.dataset.matchConfirmed || 0);
  const startClock = row => /^\d{2}:\d{2}$/.test(clock(row)) ? clock(row) : '';
  function compareMatches(a, b) {
    const direction = state.nav === 'results' ? -1 : 1;
    const day = a.dataset.matchDate.localeCompare(b.dataset.matchDate);
    if (day) return direction * day;
    if (a.dataset.matchStatus === 'ended' && b.dataset.matchStatus === 'ended') {
      // Keep unrecorded results below timed results, newest scheduled start first.
      return finishTime(b) - finishTime(a) || startClock(b).localeCompare(startClock(a));
    }
    return direction * clock(a).localeCompare(clock(b));
  }
  const favoriteKey = 'cue-match-favorites';
  let matchFavorites = {};
  try {
    const saved = JSON.parse(localStorage.getItem(favoriteKey) || '{}');
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) matchFavorites = saved;
  } catch {}
  window.addEventListener('snooker-favorites-cloud-change', () => {
    try { const saved = JSON.parse(localStorage.getItem(favoriteKey) || '{}'); matchFavorites = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}; } catch { matchFavorites = {}; }
    state.favorites = new Set(JSON.parse(localStorage.getItem('cue-favorites') || '[]'));
    render();
  });
  const favoriteRecords = new Map();
  state.matchViewByEvent ||= {};
  state.rosterLayoutByEvent ||= {};
  function setMatchView(panel, view) {
    const players = view === 'players';
    panel.dataset.rosterView = view;
    panel.querySelector('[data-match-list]').hidden = players;
    panel.querySelector('.roster-gallery').hidden = !players;
    const toggle = panel.querySelector('[data-match-view]');
    toggle.dataset.matchView = players ? 'matches' : 'players';
    toggle.textContent = players ? '返回比赛' : '参赛球员';
    toggle.setAttribute('aria-pressed', String(players));
    const layouts = panel.querySelector('.roster-layout-switch');
    const draw = panel.querySelector('[data-match-bracket]');
    if (layouts && draw) (players ? layouts : toggle.parentElement).append(draw);
  }
  function arrangeRoster(main, layout) {
    const roster = main.querySelector('.roster-gallery');
    const columns = [...roster.querySelectorAll('.roster-column')];
    const groups = [[], []];
    roster.querySelectorAll('.roster-player').forEach(player => {
      const left = layout === 'ranking' ? player.dataset.rosterRank !== '' : player.dataset.rosterChina === 'true';
      groups[left ? 0 : 1].push(player);
    });
    groups.forEach((players, index) => {
      players.sort((a, b) => layout === 'ranking' && index === 0 ?
        Number(a.dataset.rosterRank) - Number(b.dataset.rosterRank) :
        Number(a.dataset.rosterOrder) - Number(b.dataset.rosterOrder));
      columns[index].querySelector('.roster-grid').append(...players);
      columns[index].querySelector('h3').innerHTML = `${layout === 'ranking' ? (index ? '其他球员' : '世界前 16') : (index ? '国外球员' : '中国球员')} <small>${players.length} 位</small>`;
    });
    roster.dataset.layout = layout;
    main.querySelectorAll('[data-roster-layout]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.rosterLayout === layout)));
  }
  const favoriteButton = key => `<button type="button" class="match-favorite" data-match-favorite="${escape(key)}" aria-pressed="${Boolean(matchFavorites[key])}" aria-label="${matchFavorites[key] ? '取消收藏比赛' : '收藏比赛'}">${matchFavorites[key] ? '★ 已收藏' : '☆ 收藏'}</button>`;
  const persistFavorites = () => {
    try { localStorage.setItem(favoriteKey, JSON.stringify(matchFavorites)); } catch {}
    window.dispatchEvent(new Event('snooker-favorites-local-change'));
  };
  function decorateFavorite(row, tournament, index) {
    if (!tournament || row.querySelector('[data-match-favorite]') || row.matches('.bracket-missing')) return;
    const number = row.querySelector('.knockout-match-meta,.match-when,:scope>small')?.textContent.match(/第\s*(\d+)\s*场/)?.[1];
    const sourceMatch = window.CUE_LIVE_SCORES?.events?.[tournament.id]?.matches?.find(match => String(match.number) === number);
    const names = [...row.querySelectorAll('[data-bracket-player],.bracket-player>span')].map(node => node.childNodes[0]?.textContent.trim());
    const key = `${tournament.id}:${sourceMatch?.id || number || `${names.join('|')}:${index}`}`;
    const startsAt = sourceMatch?.startsAt;
    const date = startsAt ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date(startsAt)) : row.dataset.matchDate;
    const time = startsAt ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(startsAt)) : clock(row);
    favoriteRecords.set(key, { eventId: tournament.id, eventName: tournament.name,
      matchId: sourceMatch?.id || row.dataset.liveMatch || '', date,
      clock: /^\d{2}:\d{2}$/.test(time) ? time : '', home: names[0] || '球员待定', away: names[1] || '球员待定' });
    if (matchFavorites[key]) matchFavorites[key] = favoriteRecords.get(key);
    row.insertAdjacentHTML('beforeend', favoriteButton(key));
  }
  function matchInYear(record) {
    const tournament = events.find(event => event.id === record?.eventId);
    return tournament ? eventInYear(tournament) : record?.date?.startsWith(state.year + '-');
  }
  function favoriteCount() {
    return Object.values(matchFavorites).filter(matchInYear).length + eventCount(events.filter(event => eventInYear(event) && state.favorites.has(event.id)));
  }
  function renderMatchFavorites() {
    const main = document.querySelector('main');
    const oldList = main.querySelector('.details-list');
    const records = Object.entries(matchFavorites).filter(([, record]) => matchInYear(record))
      .map(([key, record]) => {
        const latest = window.CUE_LIVE_SCORES?.events?.[record.eventId]?.matches?.find(match => match.id === record.matchId);
        if (latest?.startsAt) {
          const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(latest.startsAt)).map(part => [part.type, part.value]));
          record.date = `${parts.year}-${parts.month}-${parts.day}`;
          record.clock = `${parts.hour}:${parts.minute}`;
        }
        return [key, record];
      }).sort(([, a], [, b]) => `${b.date} ${b.clock}`.localeCompare(`${a.date} ${a.clock}`));
    main.innerHTML = `<div class="title-row"><div><div class="eyebrow">WORLD SNOOKER CALENDAR</div><h1><span>${yearSelect()}</span>我的收藏</h1><p>已收藏 ${records.length} 场比赛 · 北京时间</p></div></div><section class="match-favorites-list" aria-label="收藏的比赛">${records.length ? records.map(([key, record]) => `<article class="saved-match"><div><strong>${escape(record.date ? dateLabel(record.date) : '日期待定')} ${escape(record.clock || '时间待定')}</strong><small>${escape(record.eventName)}</small></div><b>${escape(record.home)} <span>对阵</span> ${escape(record.away)}</b>${favoriteButton(key)}</article>`).join('') : '<p>暂无收藏比赛，点击对阵旁的“☆ 收藏”即可添加。</p>'}</section>`;
    if (oldList && events.some(event => eventInYear(event) && state.favorites.has(event.id))) {
      const legacy = document.createElement('details');
      legacy.innerHTML = '<summary>已收藏的赛事</summary>';
      legacy.append(oldList);
      main.append(legacy);
    }
  }

  function updatePanel(panel) {
    const id = panel.dataset.inlineEventId;
    const date = state.matchDateByEvent[id] || '';
    const picker = panel.querySelector('.schedule-date-picker summary');
    if (picker) picker.textContent = date ? dateLabel(date) : '全部日期';
    const search = panel.querySelector('.schedule-search input');
    if (search) {
      const name = state.matchPlayerByEvent[id];
      search.placeholder = name ? playerMeta[name]?.[0] || name : '搜索球员';
    }
    panel.querySelectorAll('.redesign-status-group').forEach(group => {
      const visibleRows = [...group.querySelectorAll('.knockout-match,.match-fixture')].filter(row => !row.classList.contains('match-filter-hidden'));
      group.classList.toggle('match-filter-hidden', !visibleRows.length);
      group.querySelector('.redesign-status-heading small').textContent = `${visibleRows.length} 场`;
      if (group.dataset.groupStatus === 'ended') {
        const timed = visibleRows.filter(finishTime).length;
        group.querySelector('.redesign-status-heading span').textContent = !timed
          ? (visibleRows.some(startClock) ? '缺少完赛时间，按开赛时间倒序' : '')
          : timed < visibleRows.length ? '最新完赛优先，缺时间的排后' : '最新完赛优先';
      }
    });
    // Recompute the first visible row of each time slot after every filter.
    let previous, heading, count;
    panel.querySelectorAll('.compact-match-date').forEach(label => {
      const row = label.nextElementSibling;
      const hidden = row.classList.contains('match-filter-hidden');
      const key = label.dataset.slot;
      const first = !hidden && key !== previous;
      label.classList.toggle('match-filter-hidden', !first);
      if (hidden) return;
      if (first) {
        previous = key;
        heading = label.querySelector('small');
        count = 0;
      }
      heading.textContent = `${++count} 场`;
    });
  }

  function showMatch(row) {
    const panel = row.closest('.inline-bracket');
    const event = events.find(item => item.id === panel.dataset.inlineEventId);
    const dialog = document.createElement('dialog');
    dialog.className = 'redesign-match-dialog';
    dialog.setAttribute('aria-label', '比赛详情');
    dialog.innerHTML = `<button type="button" class="dialog-close" aria-label="关闭比赛详情">×</button>
      <h2>${escape(eventTitle(event))} · ${escape(row.dataset.redesignRound)}</h2>
      <p>${escape(dateLabel(row.dataset.matchDate))} ${escape(clock(row))} · 北京时间</p>
      <div class="redesign-dialog-pair">${row.querySelector('.knockout-match-players,.match-pair')?.innerHTML || ''}</div>`;
    document.body.append(dialog);
    dialog.querySelector('.dialog-close').onclick = () => dialog.close();
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
    dialog.addEventListener('close', () => { dialog.remove(); row.focus(); });
    dialog.showModal();
  }

  function appendTimeSlots(parent, matches) {
    for (const row of matches) {
      const completed = finishTime(row);
      const beijing = completed ? new Date(completed + 8 * 3600000).toISOString() : '';
      const date = beijing ? beijing.slice(0, 10) : row.dataset.matchDate;
      const hour = beijing ? beijing.slice(11, 16) : startClock(row);
      const kind = row.dataset.matchEnd ? '完赛' : row.dataset.matchConfirmed ? '确认' :
        row.dataset.matchStatus === 'ended' && hour ? '开赛' : '';
      const label = document.createElement('div');
      label.className = 'compact-match-date';
      label.dataset.slot = [row.dataset.matchDate, row.dataset.matchStatus, date, hour, kind].join('/');
      label.innerHTML = `<span>${dateLabel(date).replace('周', '星期')}</span><strong>${hour || '时间待定'}</strong>${kind}<small></small>`;
      parent.append(label, row);
    }
  }

  function adaptPanel(panel) {
    if (panel.dataset.redesignReady) return;
    const content = panel.querySelector('.knockout-chart,.inline-bracket-rounds');
    if (!content || !panel.querySelector('.match-controls-row')) return;
    panel.dataset.redesignReady = 'true';
    panel.classList.add('redesign-panel');
    const rows = [...panel.querySelectorAll('.knockout-match,.match-fixture')];
    const currentRows = rows.filter(row => !row.closest('.earlier-matches'));
    rows.forEach((row, index) => {
      const round = row.closest('.knockout-round,.inline-bracket-round')?.querySelector('h4')?.childNodes[0]?.textContent.trim() || row.querySelector('.match-when span')?.textContent.trim() || '比赛安排';
      row.dataset.redesignRound = round;
      row.dataset.redesignMatch = String(index);
      row.dataset.matchClock = clock(row);
      decorateFavorite(row, events.find(item => item.id === panel.dataset.inlineEventId), index);
      row.setAttribute('role', 'button');
      row.tabIndex = 0;
      row.setAttribute('aria-label', `${[...row.querySelectorAll('.match-entrant')].map(playerName).join(' 对阵 ')}，查看比赛详情`);
      const meta = row.querySelector('.knockout-match-meta>span');
      if (meta) meta.textContent = meta.textContent.match(/第\s*\d+\s*场/)?.[0] || meta.textContent;
      const label = document.createElement('div');
      label.className = 'redesign-round-label';
      label.innerHTML = `${escape(round)}<small>查看详情</small>`;
      const arrow = document.createElement('span');
      arrow.className = 'redesign-chevron'; arrow.textContent = '›'; arrow.setAttribute('aria-hidden', 'true');
      row.append(label, arrow);
      if (row.dataset.matchStatus === 'upcoming') {
        const score = row.querySelector('.knockout-score');
        if (score) score.innerHTML = '<span class="redesign-vs">VS</span>';
      }
      const score = row.querySelector('.match-score,.knockout-score');
      if (score) {
        if (score.classList.contains('knockout-score')) {
          const values = document.createElement('div');
          values.className = 'compact-score-values';
          values.append(...score.childNodes);
          score.append(values);
        }
      }
    });
    content.replaceChildren();
    ['live', 'upcoming', 'ended'].forEach(status => {
      const selected = currentRows.filter(row => groupStatus(row) === status).sort(compareMatches);
      if (!selected.length) return;
      const group = document.createElement('section');
      group.className = 'knockout-round redesign-status-group';
      group.dataset.groupStatus = status;
      group.innerHTML = `<h4 class="redesign-status-heading">${labels[status]} <small></small><span>${state.nav === 'results' ? '按开赛时间倒序' : '按开赛时间排列'}</span></h4>`;
      appendTimeSlots(group, selected);
      content.append(group);
    });
    panel.querySelectorAll('.later-matches').forEach(section => section.remove());
    const grid = document.createElement('div'); grid.className = 'redesign-content-grid';
    const main = document.createElement('div'); main.className = 'redesign-match-main';
    const drawButton = panel.querySelector('[data-match-bracket]');
    const controls = panel.querySelector('.match-controls-row');
    const viewSwitch = document.createElement('div');
    viewSwitch.className = 'match-view-switch';
    viewSwitch.setAttribute('role', 'group');
    viewSwitch.setAttribute('aria-label', '赛事视图');
    viewSwitch.innerHTML = '<button type="button" data-match-view="players">参赛球员</button>';
    if (drawButton) {
      const heading = drawButton.parentElement;
      viewSwitch.append(drawButton);
      if (!heading.children.length) heading.remove();
    }
    controls.append(viewSwitch);
    content.dataset.matchList = '';
    const roster = document.createElement('section');
    roster.className = 'roster-gallery';
    roster.setAttribute('aria-label', '本赛事参赛球员');
    const entrants = window.CUE_GET_EVENT_PLAYERS?.(panel.dataset.inlineEventId) || [];
    const rosterKey = name => name.replace(/[’‘]/g, "'").replace(/^Mark J Williams$/, 'Mark Williams').toLowerCase();
    const top16 = new Map(latestRankingPlayers().map((name, index) => [rosterKey(name), index + 1]));
    roster.innerHTML = entrants.length ? `<div class="roster-layout-switch" role="group" aria-label="参赛球员布局"><button type="button" data-roster-layout="country">中国 vs 国外</button><button type="button" data-roster-layout="ranking">世界排名</button></div><div class="roster-columns"><section class="roster-column" aria-label="左侧球员"><h3></h3><div class="roster-grid"></div></section><section class="roster-column" aria-label="右侧球员"><h3></h3><div class="roster-grid"></div></section></div>${entrants.map((player, index) => `<figure class="roster-player${player.eliminated ? ' is-eliminated' : ''}" data-roster-order="${index}" data-roster-china="${['CN', 'HK'].includes(player.countryCode)}" data-roster-rank="${top16.get(rosterKey(player.en)) || ''}"><img src="${escape(player.photo)}" alt="${escape(player.name)}" loading="lazy" referrerpolicy="no-referrer"><figcaption>${escape(player.name)}<small>${player.eliminated ? '已淘汰' : '未淘汰'}</small></figcaption></figure>`).join('')}` : '<p>官方暂未公布可同步的参赛名单。</p>';
    roster.addEventListener('error', event => {
      const image = event.target;
      if (image instanceof HTMLImageElement && !image.src.endsWith('/player-placeholder.svg')) image.src = './player-placeholder.svg';
    }, true);
    main.append(controls, content, roster);
    if (entrants.length) {
      controls.insertBefore(roster.querySelector('.roster-layout-switch'), viewSwitch);
      arrangeRoster(main, state.rosterLayoutByEvent[panel.dataset.inlineEventId] || 'country');
    }
    const history = panel.querySelector('.earlier-matches');
    if (history) {
      appendTimeSlots(history, rows.filter(row => row.closest('.earlier-matches')).sort(compareMatches));
      main.append(history);
    }
    const empty = panel.querySelector('.match-filter-empty'); if (empty) main.append(empty);
    const note = panel.querySelector('.bracket-note'); if (note) main.append(note);
    grid.append(main); panel.append(grid); updatePanel(panel);
    setMatchView(panel, state.matchViewByEvent[panel.dataset.inlineEventId] || 'matches');
    new MutationObserver(() => updatePanel(panel)).observe(panel, {
      subtree: true, attributes: true, attributeFilter: ['aria-pressed'],
    });
  }

  function adaptPage() {
    document.body.dataset.activeNav = state.nav;
    if (state.nav === 'results' || (state.nav === 'year' && currentCalendarMonth(state.month))) {
      document.querySelectorAll('.details-list>.event-row-card').forEach(card => {
        const event = events.find(event => event.id === card.querySelector('[data-inline-event]')?.dataset.inlineEvent);
        if (event) card.dataset.eventStatus = status(event);
      });
    }
    if (state.nav === 'results') {
      const list = document.querySelector('.details-list');
      if (list) {
        const cards = Array.from(list.querySelectorAll(':scope > .event-row-card')).map(card => ({
          card,
          bracket: card.nextElementSibling?.matches('.inline-bracket') ? card.nextElementSibling : null,
        }));
        const eventFor = card => events.find(event => event.id === card.querySelector('[data-inline-event]')?.dataset.inlineEvent);
        cards.sort((a,b) => (eventFor(b.card)?.start || '').localeCompare(eventFor(a.card)?.start || ''));
        const appendPair = (parent, pair) => {
          parent.append(pair.card);
          if (pair.bracket) parent.append(pair.bracket);
        };
        const upcoming = cards.filter(pair => pair.card.dataset.eventStatus === 'upcoming');
        cards.filter(pair => pair.card.dataset.eventStatus !== 'upcoming').forEach(pair => appendPair(list, pair));
        if (upcoming.length) {
          const folded = document.createElement('details'); folded.className = 'results-upcoming';
          folded.open = upcoming.some(pair => pair.bracket);
          const summary = document.createElement('summary'); summary.textContent = '未开始的赛事 · '+upcoming.length+' 场';
          folded.append(summary); upcoming.forEach(pair => appendPair(folded, pair)); list.append(folded);
        }
      }
    }
    document.querySelectorAll('.inline-bracket').forEach(adaptPanel);
    if (state.nav !== 'schedule') return;
    document.querySelector('main > .pending-events')?.remove();
    document.querySelectorAll('.details-list>.event-row-card').forEach(card => {
      const source = events.find(event => event.id === card.querySelector('[data-inline-event]')?.dataset.inlineEvent);
      if (!source) return;
      const event = tournamentRow(source);
      card.classList.add('schedule-summary');
      const button = card.querySelector('.event-row-main');
      button.title = `${event.name} · ${fullDate(event)} · ${event.city}`;
      const dates = event.periods?.length > 1 ? event.periods.map(period => `<span>${escape(fullDate(period))}</span>`).join('') : escape(fullDate(event));
      button.innerHTML = `${icon('trophy')}<h2>${escape(event.name)}</h2><span class="event-range">${dates}</span>`;
      const detail = document.createElement('button');
      detail.type = 'button';
      detail.className = 'redesign-detail-button';
      detail.textContent = '详情';
      detail.setAttribute('aria-label', `${event.name}赛事详情`);
      detail.onclick = () => showDetail(panel?.dataset.leagueId === event.id ? panel.dataset.inlineEventId : event.id);
      card.dataset.eventStatus = status(event);
      if (card.dataset.eventStatus !== 'live') {
        const badge = document.createElement('span');
        badge.className = 'badge upcoming';
        badge.textContent = event.paused ? '待续' : '未开始';
        button.append(badge);
      }
      card.append(detail);
      const panel = card.nextElementSibling;
      if (!panel?.classList.contains('redesign-panel') || (panel.dataset.leagueId || panel.dataset.inlineEventId) !== event.id) return;
      const calendar = panel.querySelector('.match-date-calendar');
      if (calendar?.children.length) {
        const picker = document.createElement('details');
        picker.className = 'schedule-date-picker';
        picker.innerHTML = '<summary aria-label="选择比赛日期"></summary>';
        picker.append(calendar);
        card.append(picker);
      }
      const players = panel.querySelector('.match-player-filters');
      if (players) {
        const box = document.createElement('div');
        box.className = 'schedule-search';
        box.append(players.querySelector('.match-query-filters'), players);
        players.querySelector('summary').setAttribute('aria-label', '选择球员');
        card.append(box);
      }
      panel.prepend(card);
      updatePanel(panel);
    });
  }

  const previousRender = render;
  let inAnnualView = false;
  render = () => {
    const savedBeforeRender = JSON.stringify(matchFavorites);
    const drawOffsets = new Map([...document.querySelectorAll('[data-draw-key]')].map(el => [el.dataset.drawKey, el.scrollLeft]));
    const annualView = state.nav === 'year' && state.view === 'year';
    const scrollToCurrentMonth = annualView && !inAnnualView && window.matchMedia('(max-width:680px)').matches;
    inAnnualView = annualView;
    document.querySelector('.redesign-match-dialog')?.remove(); previousRender(); adaptPage();
    document.querySelectorAll('.inline-bracket').forEach(panel => {
      const id = panel.dataset.inlineEventId || panel.querySelector('[data-inline-close]')?.dataset.inlineClose;
      const tournament = events.find(item => item.id === id);
      const scroll = panel.querySelector('[data-draw-key]');
      if (scroll) {
        const day = panel.querySelector('[data-draw-filter="day"][aria-pressed="true"]');
        if (day && day.parentElement.scrollHeight > day.parentElement.clientHeight) {
          const bar = day.parentElement;
          bar.scrollTop += day.getBoundingClientRect().top - bar.getBoundingClientRect().top - (bar.clientHeight - day.offsetHeight) / 2;
        }
        if (scroll.scrollWidth > scroll.clientWidth) {
          const round = scroll.querySelector('[data-draw-hit]')?.closest('.bracket-round');
          if (round) scroll.scrollLeft = drawOffsets.get(scroll.dataset.drawKey) ?? round.offsetLeft;
        }
      }
      panel.querySelectorAll('.match-fixture,.knockout-match,.bracket-match').forEach((row, index) => decorateFavorite(row, tournament, index));
    });
    const count = document.querySelector('[data-nav="favorites"]>span');
    if (count) count.textContent = favoriteCount();
    if (state.nav === 'favorites') renderMatchFavorites();
    if (JSON.stringify(matchFavorites) !== savedBeforeRender) persistFavorites();
    const breadcrumb = document.querySelector('header .crumb');
    if (breadcrumb) {
      const back = document.createElement('a');
      back.href = '../super-calendar/index.html?year=' + state.year + '#home';
      back.textContent = '返回超级日历 ↗';
      back.className = 'calendar-back-link';
      breadcrumb.append(back);
    }
    if (scrollToCurrentMonth) requestAnimationFrame(() => {
      if (state.nav === 'year' && state.view === 'year' && window.matchMedia('(max-width:680px)').matches) {
        document.querySelector('.annual > .month-card.current')?.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    });
  };
  document.addEventListener('click', event => {
    const rosterLayout = event.target.closest?.('[data-roster-layout]');
    if (rosterLayout) {
      const panel = rosterLayout.closest('.redesign-panel');
      state.rosterLayoutByEvent[panel.dataset.inlineEventId] = rosterLayout.dataset.rosterLayout;
      arrangeRoster(panel.querySelector('.redesign-match-main'), rosterLayout.dataset.rosterLayout);
      return;
    }
    const view = event.target.closest?.('[data-match-view]');
    if (view) {
      const panel = view.closest('.redesign-panel');
      state.matchViewByEvent[panel.dataset.inlineEventId] = view.dataset.matchView;
      setMatchView(panel, view.dataset.matchView);
      return;
    }
    const favorite = event.target.closest?.('[data-match-favorite]');
    if (favorite) {
      event.preventDefault();
      const key = favorite.dataset.matchFavorite;
      if (matchFavorites[key]) delete matchFavorites[key];
      else if (favoriteRecords.has(key)) matchFavorites[key] = favoriteRecords.get(key);
      persistFavorites();
      if (state.nav === 'favorites') render();
      else {
        favorite.outerHTML = favoriteButton(key);
        const count = document.querySelector('[data-nav="favorites"]>span');
        if (count) count.textContent = favoriteCount();
      }
      return;
    }
    const row = event.target.closest?.('[data-redesign-match]');
    if (row) { showMatch(row); return; }
  });
  document.addEventListener('keydown', event => {
    if (event.target.closest?.('[data-match-favorite]')) return;
    const row = event.target.closest?.('[data-redesign-match]');
    if (row && ['Enter', ' '].includes(event.key)) { event.preventDefault(); showMatch(row); }
  });
  document.addEventListener('input', event => {
    setTimeout(() => document.querySelectorAll('.redesign-panel').forEach(updatePanel), 0);
  }, true);
  render();
})();
