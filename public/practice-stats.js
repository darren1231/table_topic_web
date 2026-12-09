(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.PracticeStats=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  function localDateKey(date = new Date()) { const d=new Date(date);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
  function todayKey(date = new Date()) { return localDateKey(date); }
  function inferLanguage(entry){const text=`${entry.question||''} ${entry.answer||''}`;const latin=(text.match(/[A-Za-z]/g)||[]).length;const cjk=(text.match(/[\u3400-\u9fff]/g)||[]).length;return latin>cjk*1.5?'en-US':cjk?'zh-TW':'unknown';}
  function calculateStreaks(history){const days=[...new Set(history.map(x=>x.date))].sort();let longest=0,run=0,prev=null;for(const key of days){const d=new Date(`${key}T12:00:00`);if(prev&&Math.round((d-prev)/86400000)===1)run++;else run=1;longest=Math.max(longest,run);prev=d;}let current=0,d=new Date();const set=new Set(days);if(!set.has(localDateKey(d))){d.setDate(d.getDate()-1);}while(set.has(localDateKey(d))){current++;d.setDate(d.getDate()-1);}return{current,longest};}
  function trendEntries(history,trendLanguage,trendPeriod){const items=history.filter(x=>trendLanguage==='all'||x.language===trendLanguage).slice().reverse();return trendPeriod==='all'?items:items.slice(-Number(trendPeriod));}
  function filteredHistory(history,language){return history.filter(x=>language==='all'||x.language===language);}
  function trendScale(values){
    const max=Math.max(0,...values.filter(Number.isFinite));
    const rough=max/4||0.25,power=10**Math.floor(Math.log10(rough));
    const ratio=rough/power;
    const multiplier=ratio<=1?1:ratio<=2?2:ratio<=2.5?2.5:ratio<=5?5:10;
    const step=multiplier*power;
    const ticks=Array.from({length:5},(_,index)=>Number((step*index).toPrecision(10)));
    return {maxValue:ticks[4],ticks};
  }
  function trendSvg(entries,series,{maxValue=100,ticks}={}){
    const width=900,height=310,pad={l:48,r:24,t:24,b:48};
    const innerW=width-pad.l-pad.r,innerH=height-pad.t-pad.b;
    const number=value=>{const parsed=Number(value);return Number.isFinite(parsed)?parsed:0;};
    const escape=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;')
      .replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
    const x=index=>pad.l+(entries.length===1?innerW/2:index*innerW/(entries.length-1));
    const max=Math.max(1,number(maxValue,100));
    const y=value=>number(pad.t+(max-number(value))*innerH/max);
    const values=ticks||[0,0.25,0.5,0.75,1].map(ratio=>Math.round(max*ratio));
    const grid=values.map(value=>
      `<g><line x1="${pad.l}" y1="${y(value)}" x2="${width-pad.r}" y2="${y(value)}"/>`+
      `<text x="${pad.l-10}" y="${y(value)+4}" text-anchor="end">${value}</text></g>`).join('');
    const allowed=['series-overall','series-average','series-structure','series-detail',
      'series-fluency','series-fillers','series-speech-rate'];
    const lines=series.map(item=>{
      const points=entries.map((entry,index)=>`${x(index)},${y(item.value(entry))}`).join(' ');
      const dots=entries.map((entry,index)=>`<circle cx="${x(index)}" cy="${y(item.value(entry))}" `+
        `r="4"><title>${escape(entry.date)} · ${escape(item.label)} ${number(item.value(entry))}</title></circle>`).join('');
      const className=allowed.includes(item.className)?item.className:'';
      return `<g class="chart-series ${className}"><polyline points="${points}"/>${dots}</g>`;
    }).join('');
    const labels=entries.map((entry,index)=>{
      const skip=entries.length>12&&index%Math.ceil(entries.length/8)!==0&&index!==entries.length-1;
      return skip?'':`<text class="chart-date" x="${x(index)}" y="${height-17}" `+
        `text-anchor="middle">${escape(String(entry.date??'').slice(5).replace('-','/'))}</text>`;
    }).join('');
    return `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="xMidYMid meet" `+
      `aria-hidden="true"><g class="chart-grid">${grid}</g>${lines}${labels}</svg>`;
  }
  return { localDateKey, todayKey, inferLanguage, calculateStreaks, trendEntries, filteredHistory,
    trendScale, trendSvg };
});
