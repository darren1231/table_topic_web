(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.SpeechMetrics=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  /*
   * Lists: zh-TW 嗯、呃、那個、然後、就是、對啊; en-US um, uh, like, you know,
   * so, actually; ja-JP えーと、あの、まあ、なんか; Arabic آه، اممم، يعني، طيب، والله.
   * These are conservative conversational markers, not a complete inventory.
   * Han/Kana and Arabic items count only as standalone pause-delimited tokens;
   * English uses word boundaries and requires punctuation before discourse uses
   * like/you know/so/actually, avoiding ordinary lexical phrases.
   * This avoids counting 然後 inside 後來然後學會了. Arabic diacritics are ignored.
   */
  const fillers={
    'zh-TW':['嗯','呃','那個','然後','就是','對啊'],
    'en-US':['um','uh','like','you know','so','actually'],
    'ja-JP':['えーと','あの','まあ','なんか'],
    ar:['آه','اممم','يعني','طيب','والله']
  };
  const pause='(?:^|[\\s\\p{P}])';
  const end='(?=$|[\\s\\p{P}])';
  function countFillers(text,language){
    const source=String(text||'');
    const searchable=language==='ar'?source.replace(/[\u064B-\u065F\u0670]/gu,''):source;
    const words=fillers[language]||[];
    const counts={};
    for(const word of words){
      const escaped=word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      const boundary=language==='en-US'?'\\b':'(?<![\\p{L}\\p{N}])';
      const trailing=language==='en-US'?'\\b':end;
      const pattern=new RegExp(`${boundary}${escaped}${trailing}`,'giu');
      counts[word]=[...searchable.matchAll(pattern)].filter(match=>{
        if(language==='en-US'){
          if(!['like','you know','so','actually'].includes(word))return true;
          return /(?:^|[,;:!?—…])\s*$/u.test(searchable.slice(0,match.index));
        }
        const before=searchable.slice(0,match.index);
        return new RegExp(`${pause}$`,'u').test(before);
      }).length;
    }
    return {total:Object.values(counts).reduce((sum,count)=>sum+count,0),fillers:counts};
  }
  function speakingRate(text,seconds,language){
    if(!Number.isFinite(seconds)||seconds<10)return null;
    const source=String(text||'').trim();
    const cjk=language==='zh-TW'||language==='ja-JP';
    const amount=cjk
      ? (source.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu)||[]).length
      : (source.match(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}\p{N}]+)*/gu)||[]).length;
    return {rate:Math.round(amount*60/seconds),
      rateUnit:cjk?'characters-per-minute':'words-per-minute'};
  }
  function rateUnit(language){
    return language==='zh-TW'||language==='ja-JP'
      ? 'characters-per-minute':'words-per-minute';
  }
  function compareToRecent(history,language,current){
    const recent=(history||[]).filter(entry=>entry.language===language&&entry.speechMetrics)
      .slice(-10).map(entry=>entry.speechMetrics);
    const average=values=>values.length?values.reduce((sum,value)=>sum+value,0)/values.length:null;
    const fillerAverage=average(recent.map(item=>item.fillerTotal).filter(Number.isFinite));
    const rates=recent.filter(item=>item.rateUnit===current.rateUnit&&Number.isFinite(item.rate))
      .map(item=>item.rate);
    return {fillerAverage, fillerDifference:fillerAverage===null?null:
      Math.round(fillerAverage-current.fillerTotal), rateAverage:average(rates)};
  }
  return {countFillers,speakingRate,rateUnit,compareToRecent,fillers};
});
