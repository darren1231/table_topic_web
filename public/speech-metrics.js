(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.SpeechMetrics=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  /*
   * Lists are conservative conversational markers, not a complete linguistic
   * inventory. Han/Kana and Arabic discourse items count only as standalone
   * pause-delimited tokens; English uses Unicode word boundaries. This avoids
   * counting substrings such as Chinese 然後 inside 後來然後學會了.
   * Arabic items: آه/اممم are hesitation sounds; يعني, طيب, والله are common
   * spoken discourse markers, counted only when isolated by pause boundaries.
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
    const words=fillers[language]||[];
    const counts={};
    for(const word of words){
      const escaped=word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
      const boundary=language==='en-US'?'\\b':'(?<![\\p{L}\\p{N}])';
      const trailing=language==='en-US'?'\\b':end;
      const pattern=new RegExp(`${boundary}${escaped}${trailing}`,'giu');
      counts[word]=[...source.matchAll(pattern)].filter(match=>{
        if(language==='en-US'){
          if(!['like','so','actually'].includes(word))return true;
          return /(?:^|[,;:!?—…])\s*$/u.test(source.slice(0,match.index));
        }
        const before=source.slice(0,match.index);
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
      : (source.match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)||[]).length;
    return {rate:Math.round(amount*60/seconds),
      rateUnit:cjk?'characters-per-minute':'words-per-minute'};
  }
  return {countFillers,speakingRate,fillers};
});
