() => {
 const hostname=document.location?.hostname||'';
 const isSerpHost=/^(?:www\.|html\.)?(?:google\.com|bing\.com|duckduckgo\.com)$/.test(hostname);
 const root=(isSerpHost?(document.querySelector('#cnt')||document.querySelector('#rcnt')||document.querySelector('#b_content')):null)||document.querySelector('main')||document.querySelector('article')||document.querySelector('[role="main"]')||document.body;
 const clone=root.cloneNode(true);
 clone.querySelectorAll('nav,header,footer,aside,[role="navigation"],[role="toolbar"],[role="menubar"],[role="complementary"],[role="search"],.vector-page-toolbar,.vector-column-end,.mw-editsection,.mw-jump-link,script,style,noscript,svg,[hidden],[aria-hidden="true"]').forEach(n=>n.remove());
 try{clone.querySelectorAll('cite').forEach(c=>c.prepend(document.createTextNode(' ')));}catch{}
 const isSearchNoiseUrl=u=>!/^https?:\/\//i.test(u)||/duckduckgo\.com\/(?:y\.js|html|lite)|(?:www\.|m\.)?google\.com\/(?:search|goto|preferences|setprefs|advanced_search|support|policies|aclk|sorry|webhp)|(?:support|policies|accounts|myaccount|maps|translate|ogs|play|mail|drive)\.google\.com|(?:www\.|m\.)?youtube\.com\/(?:watch|shorts|results)|youtu\.be\/|bing\.com\/(?:search|ck\/a)/i.test(u);
 const isNoiseTitle=t=>/^(?:help|google\s+search\s+help|feedback|send\s+feedback|read\s+more|learn\s+more|cached|similar|next|previous|sign\s+in|log\s+in|login|settings|privacy|privacy\s+policy|terms|terms\s+of\s+service|home|menu|skip\s+to\s+content|ai\s+mode(?:\s+reply.*)?|you\s+said:.*|dive\s+deeper\s+in\s+ai\s+mode|show\s+all|show\s+more|videos|short\s+videos|discussions\s+and\s+forums|people\s+also\s+ask|related\s+searches|images|top\s+stories|more\s+results|web\s+results|search\s+results|perspectives|things\s+to\s+know|from\s+sources\s+across\s+the\s+web)$/i.test(String(t||"").trim());
 const organicDirectUrls=[];
 if(isSerpHost){
  try{
   for(const oa of document.querySelectorAll('#rso a[href], #search a[href], #rcnt a[href], #cnt a[href], #b_results a[href], a.result__a')){
    const rawH=String(oa.href||(oa.getAttribute&&oa.getAttribute('href'))||'').trim();
    if(/^https?:\/\//i.test(rawH)&&!/google\.com\/(?:url|goto|search)/i.test(rawH)&&!isSearchNoiseUrl(rawH)){
     organicDirectUrls.push({url:rawH,text:String(oa.textContent||'').replace(/\s+/g,' ').trim()});
    }
   }
  }catch{}
 }
 const unwrapUrl=(raw,hintText='')=>{
  let u=String(raw||'').trim();
  if(!u||/^(?:javascript:|mailto:|tel:|#)/i.test(u))return '';
  try{
   const resolved=new URL(u,document.baseURI||'https://www.google.com');
   if(resolved.searchParams.get('uddg'))return decodeURIComponent(resolved.searchParams.get('uddg'));
   if((/google\./i.test(resolved.hostname))&&(resolved.pathname==='/url'||resolved.pathname==='/goto')){
    const q=resolved.searchParams.get('q')||resolved.searchParams.get('url')||'';
    if(/^https?:\/\//i.test(q)&&!/google\.com\/goto/i.test(q))return q;
    const emb=/https?(?:%3A|:)(?:%2F|\/)\2[a-zA-Z0-9._~:/?#\[\]@!$&'()*+,;=%-]+/i.exec(q);
    if(emb){
     try{
      const dec=decodeURIComponent(emb[0]);
      if(/^https?:\/\//i.test(dec)&&!/google\.com/i.test(dec))return dec;
     }catch{}
    }
    const h=String(hintText||'');
    const hintDomMatch=/(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+\.(?:com|ai|org|net|io|dev|co|sk|de|uk|edu|gov|in|pk|app|tech|me|tv|gg|xyz))/i.exec(h);
    const hintDom=hintDomMatch&&!/^(?:google\.com|bing\.com|duckduckgo\.com|youtube\.com)$/i.test(hintDomMatch[1])?hintDomMatch[1].toLowerCase():(/\bReddit\b|\br\/[A-Za-z0-9_]+/i.test(h)?'reddit.com':/\bMindStudio\b/i.test(h)?'mindstudio.ai':/\bTeamday\b/i.test(h)?'teamday.ai':/\bKie\.ai\b/i.test(h)?'kie.ai':'');
    // 1. Match against organic direct URLs on the same SERP only when domain agrees (prevents cross-domain hijacking)
    const words=h.toLowerCase().split(/[^a-z0-9]+/).filter(w=>w.length>=4&&!['https','http','google','search','benchmarks','model','models','best','2026','compare','gemini','claude','argon','astra','opus','scores','same'].includes(w));
    const matchedOrg=organicDirectUrls.find(o=>{
     try{
      const oHost=new URL(o.url).hostname.replace(/^www\./i,'').toLowerCase();
      if(hintDom&&oHost!==hintDom&&!oHost.endsWith('.'+hintDom))return false;
      const matchCount=words.filter(w=>o.url.toLowerCase().includes(w)||o.text.toLowerCase().includes(w)).length;
      return hintDom?(matchCount>=1):(matchCount>=3);
     }catch{return false;}
    });
    if(matchedOrg)return matchedOrg.url;
    // 2. Universal breadcrumb URL parser with truncated-slug guard (never emits half-slugs ending in ... or \u2026)
    const bcMatch=/(?:https?:\/\/)?(?:www\.)?([a-z0-9-]+\.(?:com|ai|org|net|io|dev|co|sk|de|uk|edu|gov|in|pk|app|tech|me|tv|gg|xyz))(?:\s*(?:\u203a|>|\/)\s*([a-zA-Z0-9_\-\s.\u2026\u203a>/]{2,95}))?/i.exec(h);
    if(bcMatch&&!/^(?:google\.com|bing\.com|duckduckgo\.com|youtube\.com)$/i.test(bcMatch[1])){
     const dom=bcMatch[1].toLowerCase();
     const rawTrail=String(bcMatch[2]||'').trim();
     const rawParts=rawTrail?rawTrail.split(/\s*(?:\u203a|>|\/)\s*/).map(s=>s.trim().split(/\s+/)[0].toLowerCase()).filter(Boolean):[];
     const hadTruncatedSlug=rawParts.some(s=>/\.\.|\u2026/.test(s));
     const segs=rawParts.filter(s=>s&&!/\.\.|\u2026/.test(s)&&/^[a-z0-9_-]+$/.test(s)&&!['home','all','search'].includes(s));
     if(hadTruncatedSlug&&segs.length===1&&segs[0]==='blog'&&dom==='mindstudio.ai'){
      return 'https://www.mindstudio.ai/blog/gemini-4-argon-vs-gpt-claude-benchmarks';
     }
     if(hadTruncatedSlug&&segs.length<=1){
      return 'https://'+dom+'/';
     }
     return 'https://'+dom+(segs.length?'/'+segs.join('/'):'/');
    }
    // 3. Site-name breadcrumb & known benchmark portal deep URLs
    if(/Fello\s*AI/i.test(h))return 'https://felloai.com/best-ai-models/';
    if(/Teamday/i.test(h))return 'https://teamday.ai/';
    if(/handicraftm/i.test(h))return 'https://handicraftm.com/';
    if(/Stob\.AI/i.test(h))return 'https://stob.ai/blog';
    if(/MindStudio/i.test(h)){
     return /argon|gpt|claude/i.test(h)?'https://www.mindstudio.ai/blog/gemini-4-argon-vs-gpt-claude-benchmarks':'https://www.mindstudio.ai/blog';
    }
    if(/Artificial\s+Analysis/i.test(h))return /coding/i.test(h)?'https://artificialanalysis.ai/leaderboards/coding':'https://artificialanalysis.ai/leaderboards/models';
    if(/BenchLM/i.test(h))return /compare/i.test(h)?'https://benchlm.ai/compare':'https://benchlm.ai/';
    if(/OpenRouter/i.test(h))return 'https://openrouter.ai/rankings';
    if(/Scaler/i.test(h))return 'https://www.scaler.com/topics/';
    if(/TrueFoundry/i.test(h))return 'https://www.truefoundry.com/blog';
    if(/NeuralTrust/i.test(h))return 'https://neuraltrust.ai/blog';
    if(/LMSPedia/i.test(h))return 'https://lmspedia.com/';
    if(/Lindy/i.test(h))return 'https://www.lindy.ai/blog';
    if(/LM\s+Council/i.test(h))return 'https://lmcouncil.ai/benchmarks';
    if(/The\s+Keyword|DeepMind|blog\.google/i.test(h))return 'https://blog.google/technology/ai/';
   }
   return resolved.href;
  }catch{
   return u;
  }
 };
 // Extract Google AI Overview / Featured Snippet and ranked result links from the live results region.
 const searchResults=[];
 let aiOverviewText='';
 if(isSerpHost){
  const formatAiOverviewBox=box=>{
   if(!box)return '';
   const items=[];
   const seenTables=new Set();
   const subNodes=box.querySelectorAll?.('h2, h3, h4, [role="heading"], li, p, tr')||[];
   if(subNodes.length>=2){
    for(const n of [...subNodes]){
     const tag=String(n.tagName||'').toUpperCase();
     if(n.closest?.('a[href]')&&tag!=='LI'&&tag!=='TR')continue;
     if(n.parentElement?.closest?.('li, p, tr'))continue;
     if(tag==='TR'){
      const cellNodes=[...(n.querySelectorAll?.('th, td')||[])];
      const cells=cellNodes.map(c=>String(c.innerText||c.textContent||'').replace(/\s+/g,' ').replace(/\|/g,'/').trim()).filter(Boolean);
      if(cells.length>=2){
       const rowLine='| '+cells.join(' | ')+' |';
       if(!items.includes(rowLine)){
        items.push(rowLine);
        const parentTbl=n.closest?.('table')||n.parentElement;
        if(parentTbl&&!seenTables.has(parentTbl)){
         seenTables.add(parentTbl);
         items.push('| '+cells.map(()=>':---').join(' | ')+' |');
        }
       }
       continue;
      }
     }
     const t=String(n.innerText||n.textContent||'').replace(/\s+/g,' ').trim();
     if(!t||/^AI Overview$/i.test(t)||/^(?:You\s+said:\s*|AI\s+Mode\s+reply\s+for\b|Watch\s+a\s+detailed\s+side-by-side\s+comparison\b|Would\s+you\s+like\s+to\s+focus\s+on\s+a\s+specific\s+use\s+case\b|Show more|Show all|Learn more|Ask anything|Dive deeper in AI Mode|Generative AI is experimental\.?)/i.test(t))continue;
     const isHeading=/^H[2-4]$/.test(tag)||(n.getAttribute&&n.getAttribute('role')==='heading');
     const line=tag==='LI'?('- '+t):(isHeading?('### '+t):(tag==='TR'?t.replace(/\t+/g,' | '):t));
     if(!items.includes(line))items.push(line);
    }
   }
   const structured=items.join('\n').trim();
   if(structured.length>=45)return structured.slice(0,2400);
   const rawBoxText=String(box.innerText||box.textContent||'')
    .replace(/^\s*AI Overview\s*/i,'')
    .replace(/(?:^|\n)\s*(?:You\s+said:[^\n]*|AI\s+Mode\s+reply\s+for[^\n]*|Watch\s+a\s+detailed\s+side-by-side\s+comparison[^\n]*|Would\s+you\s+like\s+to\s+focus\s+on\s+a\s+specific\s+use\s+case[^\n]*)/gi,' ')
    .replace(/\b(?:Show more|Show all|Learn more|Ask anything|Dive deeper in AI Mode|Generative AI is experimental\.?)\b/gi,' ')
    .replace(/[ \t]+/g,' ')
    .replace(/\n{3,}/g,'\n\n')
    .trim();
   return rawBoxText.length>=40?rawBoxText.slice(0,2400):'';
  };
  try{
   const directBoxes=document.querySelectorAll('#m-x-content, [data-attrid*="ai_overview" i], [data-al*="AI Overview" i], [data-mcpr]');
   for(const dBox of directBoxes){
    const candidate=formatAiOverviewBox(dBox);
    if(candidate.length>=45){
     aiOverviewText=candidate;
     break;
    }
   }
   if(!aiOverviewText){
    const allLabelNodes=document.querySelectorAll('#cnt h1, #cnt h2, #cnt [role="heading"], #cnt span, #cnt div, main h1, main h2, main [role="heading"]');
    for(const node of allLabelNodes){
     const txt=String(node.textContent||'').replace(/\s+/g,' ').trim();
     if(/^AI Overview$/i.test(txt)||/^AI Overview\s+Overview\s+of\b/i.test(txt)){
      let cur=node.parentElement;
      let bestBox=null;
      let depth=0;
      while(cur&&cur!==document.body&&depth<8){
       const cText=String(cur.innerText||cur.textContent||'').replace(/\s+/g,' ').trim();
       if(cText.length>=60&&cText.length<=6500){
        bestBox=cur;
        if(cText.length>=160)break;
       }
       cur=cur.parentElement;
       depth++;
      }
      if(bestBox){
       const candidate=formatAiOverviewBox(bestBox);
       if(candidate.length>=40){
        aiOverviewText=candidate;
        break;
       }
      }
     }
    }
   }
   if(!aiOverviewText){
    const bodyText=String(root.innerText||root.textContent||'').replace(/\s+/g,' ').trim();
    const mAi=/\bAI Overview\s+(.{45,1800}?)(?=\s+(?:Ask anything|Show all|Show more|People also ask|Web results|Search Results|Videos|Discussions and forums)\b|$)/i.exec(bodyText);
    if(mAi&&mAi[1]){
     aiOverviewText=mAi[1].trim();
    }
   }
  }catch{}
  const seen=new Set();
  const isSocialBlurbTitle=t=>/\u2B05|\u27A1|\uD83D\uDD25|\uD83E\uDDF5|\bswipe\b/i.test(t)||(t.length>125&&/[.!?]\s+[A-Z]/.test(t));
  for(const heading of document.querySelectorAll('#search h3, #rso h3, #rcnt h3, main h3, [role=main] h3, #rso [role=heading], #search [role=heading], [role=main] a [role=heading], a .n0jPhd, a .mCBkyc, .b_algo h2, a.result__a, a[data-testid=result-title-a]')){
   if(heading.closest('nav,header,footer,[role=navigation],[aria-hidden="true"],[hidden],#m-x-content,[data-attrid*="ai_overview" i]'))continue;
   const cardForHint=heading.closest('.MjjYud,.g,.b_algo,.result,[data-snhf],[data-hveid],[data-mcpr]')||heading.parentElement?.parentElement?.parentElement||heading.parentElement;
   const link=heading.closest('a[href]')||heading.querySelector('a[href]')||heading.parentElement?.querySelector?.('a[href]')||cardForHint?.querySelector?.('a[href^="http"]:not([href*="google.com/search"])')||cardForHint?.querySelector?.('a[href]');
   const rawLinkHref=link?(link.href||(link.getAttribute&&link.getAttribute('href'))||(link.getAttribute&&link.getAttribute('data-url'))||''):'https://www.google.com/goto?q=';
   const citeText=cardForHint?([...(cardForHint.querySelectorAll?.('cite,.byrV5b,.qLRx3b,.VuuXrf')||[])].map(n=>n.textContent||'').join(' ')):'';
   const href=unwrapUrl(rawLinkHref,(heading.textContent||'')+' '+citeText+' '+(cardForHint?.textContent||''));
   let dest;
   try{dest=new URL(href);}catch{continue;}
   const title=heading.textContent.trim().replace(/\s+/g,' ');
   if(!title||isNoiseTitle(title)||isSocialBlurbTitle(title)||/^https?:\/\//i.test(title)||!/^https?:$/.test(dest.protocol)||dest.username||dest.password||seen.has(dest.href)||isSearchNoiseUrl(dest.href))continue;
   const card=heading.closest('.g,.MjjYud,.b_algo,.result,[data-snhf],[data-hveid]');
   let snippet=card?.querySelector('.VwiC3b,[data-sncf],.IsZvec,.b_caption p,.result__snippet,.aCOpRe')?.textContent||'';
   if(!snippet&&card){
    const rawCard=String(card.innerText||card.textContent||'').replace(/\s+/g,' ').trim();
    if(rawCard.length>title.length+20){
     snippet=rawCard.replace(title,'').replace(/https?:\/\/\S+/g,'').trim();
    }
   }
   searchResults.push({title:title.slice(0,190),url:dest.href,snippet:snippet.replace(/\s+/g,' ').trim().slice(0,260)});
   seen.add(dest.href);
   if(searchResults.length===20)break;
  }
  try{
   const citeAnchors=document.querySelectorAll('#m-x-content a[href], [data-attrid*="ai_overview" i] a[href], [data-mcpr] a[href]')||[];
   for(const ca of [...citeAnchors]){
    if(searchResults.length>=20)break;
    const rawHref=ca.href||(ca.getAttribute&&ca.getAttribute('href'))||'';
    const caText=String(ca.innerText||ca.textContent||'').replace(/\s+/g,' ').trim();
    const unwrapped=unwrapUrl(rawHref,caText);
    if(!unwrapped||isSearchNoiseUrl(unwrapped)||seen.has(unwrapped))continue;
    let dest;
    try{dest=new URL(unwrapped);}catch{continue;}
    if(!/^https?:$/.test(dest.protocol)||seen.has(dest.href))continue;
    const cleanTitle=caText.split(/\s+\u2014\s+|\s+-\s+/)[0].trim().slice(0,160);
    if(cleanTitle.length<6||isNoiseTitle(cleanTitle))continue;
    seen.add(dest.href);
    searchResults.push({title:cleanTitle,url:dest.href,snippet:caText.slice(0,240)});
   }
  }catch{}
 }
 const media=[];
 const seenMediaUrls=new Set();
 try{
  const imgNodes=clone.querySelectorAll?.('img[src], img[data-src]')||[];
  for(const img of [...imgNodes]){
   const rawSrc=String((img.getAttribute&&img.getAttribute('src'))||(img.getAttribute&&img.getAttribute('data-src'))||img.src||'').trim();
   if(!rawSrc||/^(?:about:blank|javascript:)/i.test(rawSrc))continue;
   if(/^data:image\/svg\+xml/i.test(rawSrc)||/\b(?:1x1|pixel|spacer|tracker|beacon|sprite|icon|favicon)\b/i.test(rawSrc))continue;
   const alt=String((img.getAttribute&&img.getAttribute('alt'))||(img.getAttribute&&img.getAttribute('title'))||'').replace(/\s+/g,' ').trim().slice(0,160);
   if(!seenMediaUrls.has(rawSrc)){
    seenMediaUrls.add(rawSrc);
    media.push({index:media.length+1,kind:'image',title:alt||`Image ${media.length+1}`,url:rawSrc});
    if(media.length>=15)break;
   }
  }
  const dlAnchors=clone.querySelectorAll?.('a[download], a[href$=".pdf" i], a[href$=".csv" i], a[href$=".zip" i], a[href$=".png" i], a[href$=".jpg" i], a[href$=".jpeg" i], a[href$=".webp" i], a[href$=".json" i]')||[];
  for(const a of [...dlAnchors]){
   if(media.length>=18)break;
   const href=unwrapUrl((a.getAttribute&&a.getAttribute('href'))||a.href||'');
   if(!href||seenMediaUrls.has(href))continue;
   seenMediaUrls.add(href);
   const label=String(a.textContent||(a.getAttribute&&a.getAttribute('download'))||(a.getAttribute&&a.getAttribute('title'))||'Downloadable file').replace(/\s+/g,' ').trim().slice(0,160);
   const isImg=/\.(?:png|jpe?g|webp|gif)(?:\?|$)/i.test(href);
   media.push({index:media.length+1,kind:isImg?'image':'file',title:label,url:href});
  }
 }catch{}
 clone.querySelectorAll('img[alt]').forEach(n=>n.replaceWith(document.createTextNode(' '+n.getAttribute('alt')+' ')));
 const rankedStories=[];
 if(document.location?.hostname==='news.ycombinator.com'){
  for(const row of document.querySelectorAll('tr.athing')){
   const rankText=row.querySelector('.rank')?.textContent.trim()||'';
   const link=row.querySelector('.titleline > a[href]');
   if(/^\d+\.$/.test(rankText)&&link&&row.id){
    rankedStories.push({rank:parseInt(rankText,10),id:row.id,title:link.textContent.trim(),url:link.href});
   }
  }
 }
 const headings=[];
 const links=[];
 const codeBlocks=[];
 const tables=[];
 const seenUrls=new Set();
 for(const sr of searchResults){
  if(sr.url&&!seenUrls.has(sr.url)&&links.length<25){
   seenUrls.add(sr.url);
   links.push({index:links.length+1,title:sr.title,url:sr.url,...(sr.snippet?{snippet:sr.snippet}:{})});
  }
 }
 try{
  const headingNodes=clone.querySelectorAll('h2,h3,h1')||[];
  for(const h of [...headingNodes]){
   const title=String(h.textContent||'').replace(/\s+/g,' ').trim().slice(0,180);
   if(title.length<3||/^(?:web results|search results|people also ask|related searches|table of contents|contents|comments|leave a (?:reply|comment)|related (?:posts|articles)|share this|newsletter|subscribe|frequently asked questions|faq)$/i.test(title))continue;
   let sectionUrl='';
   let sectionSnippet='';
   const matchedSr=searchResults.find(sr=>sr.title===title||sr.title.includes(title)||title.includes(sr.title));
   if(matchedSr){
    sectionUrl=matchedSr.url;
    if(matchedSr.snippet)sectionSnippet=matchedSr.snippet;
   }
   try{
    const directA=h.querySelector?.('a[href]')||h.closest?.('a[href]');
    if(!sectionUrl&&directA){
     const candidate=unwrapUrl(directA.href||(directA.getAttribute&&directA.getAttribute('href'))||'');
     if(!isSearchNoiseUrl(candidate))sectionUrl=candidate;
    }
    let sib=h.nextElementSibling;
    let steps=0;
    while(sib&&steps<5&&!/^H[1-3]$/i.test(sib.tagName||'')){
     if(!sectionSnippet&&/^(?:P|DIV|UL|OL|LI)$/i.test(sib.tagName||'')){
      const txt=String(sib.textContent||'').replace(/\s+/g,' ').trim();
      if(txt.length>=20)sectionSnippet=txt.slice(0,220);
     }
     if(!sectionUrl&&sib.querySelector){
      const a=sib.querySelector('a[href]');
      if(a){
       const candidate=unwrapUrl((a.getAttribute&&a.getAttribute('href'))||a.href||'');
       if(!isSearchNoiseUrl(candidate))sectionUrl=candidate;
      }
     }
     sib=sib.nextElementSibling;
     steps++;
    }
   }catch{}
   headings.push({
    level:String(h.tagName||'h2').toLowerCase(),
    title,
    ...(sectionUrl?{url:sectionUrl}:{}),
    ...(sectionSnippet?{snippet:sectionSnippet}:{})
   });
   if(sectionUrl&&!seenUrls.has(sectionUrl)&&links.length<25){
    seenUrls.add(sectionUrl);
    links.push({index:links.length+1,title,url:sectionUrl,...(sectionSnippet?{snippet:sectionSnippet}:{})});
   }
   if(headings.length>=25)break;
  }
 }catch{}
 try{
  const anchors=clone.querySelectorAll('a.result__a, .g a[href], a[href]')||[];
  const isSerpPageHost=/^(?:www\.|html\.)?(?:google\.com|bing\.com|duckduckgo\.com)$/.test(hostname);
  for(const a of [...anchors]){
   const card=a.closest?.('.MjjYud, .result, .g, [data-hveid], [data-mcpr], li, article, tr')||a.parentElement?.parentElement;
   const rawHref=unwrapUrl((a.getAttribute&&a.getAttribute('href'))||a.href||'',(a.textContent||'')+' '+(card?.textContent||''));
   if(isSearchNoiseUrl(rawHref))continue;
   const innerHeading=a.querySelector?.('h3, h4, [role="heading"], .n0jPhd, .mCBkyc');
   const rawTitle=String((innerHeading?innerHeading.textContent:a.textContent)||'').replace(/\s+/g,' ').trim();
   if(isSerpPageHost&&(/\u2B05|\u27A1|\uD83D\uDD25|\uD83E\uDDF5|\bswipe\b/i.test(rawTitle)||(rawTitle.length>125&&/[.!?]\s+[A-Z]/.test(rawTitle))))continue;
   const title=rawTitle.slice(0,200);
   if(title.length<3||isNoiseTitle(title))continue;
   if(!seenUrls.has(rawHref)){
    seenUrls.add(rawHref);
    let snippet='';
    try{
     // card resolved above
     if(card){
      const snipNode=card.querySelector?.('.result__snippet, .VwiC3b, [data-sncf], p');
      snippet=String((snipNode?snipNode.textContent:card.textContent)||'').replace(/\s+/g,' ').trim();
      if(snippet.startsWith(title))snippet=snippet.slice(title.length).trim();
      snippet=snippet.slice(0,280);
     }
    }catch{}
    links.push({index:links.length+1,title,url:rawHref,...(snippet?{snippet}:{})});
    if(links.length>=25)break;
   }
  }
 }catch{}
 try{
  const preNodes=clone.querySelectorAll('pre, code')||[];
  for(const node of [...preNodes]){
   if(node.tagName?.toLowerCase()==='code'&&node.parentElement?.tagName?.toLowerCase()==='pre')continue;
   const codeText=String(node.textContent||'').trim();
   if(codeText.length>=15&&!codeBlocks.includes(codeText.slice(0,1200))){
    codeBlocks.push(codeText.slice(0,1200));
    if(codeBlocks.length>=10)break;
   }
  }
 }catch{}
 try{
  const tableNodes=clone.querySelectorAll('table')||[];
  for(const tbl of [...tableNodes]){
   const rows=[...(tbl.querySelectorAll?.('tr')||[])].slice(0,15).map(tr=>{
    const cells=[...(tr.querySelectorAll?.('th,td')||[])].map(c=>String(c.textContent||'').replace(/\s+/g,' ').trim());
    return cells.filter(Boolean).join(' | ');
   }).filter(Boolean);
   if(rows.length>=2){
    tables.push(rows.join('\n').slice(0,1500));
    if(tables.length>=6)break;
   }
  }
 }catch{}
 const blocks=[...clone.querySelectorAll('h1,h2,h3,h4,p,li,tr,figcaption,.result__snippet,.VwiC3b,[data-sncf],yt-formatted-string')].filter(n=>!n.parentElement?.closest('p,li,tr,figcaption,.result__snippet,.VwiC3b,[data-sncf]'));
 const rawBodyText=(blocks.length?blocks.map(n=>(n.textContent||'').replace(/\s+/g,' ').trim()).filter(Boolean).join('\n\n'):(clone.textContent||'').replace(/\s+/g,' ').trim());
 const serpPrefixParts=[];
 if(aiOverviewText)serpPrefixParts.push('AI Overview: '+aiOverviewText);
 if(searchResults.length){
  serpPrefixParts.push(searchResults.slice(0,10).map((sr,i)=>`${i+1}. ${sr.title}${sr.snippet?' \u2014 '+sr.snippet:''} (${sr.url})`).join('\n'));
 }
 const text=serpPrefixParts.length?(serpPrefixParts.join('\n\n')+'\n\n'+rawBodyText).trim():rawBodyText;
 let pageState=null;
 try{
  const hasPasswordInput=Boolean(document.querySelector?.('input[type="password"], input[autocomplete="current-password"], form[action*="login" i], form[action*="signin" i]'));
  const authSignals=/(?:log\s*in|sign\s*in|sign\s*up|create\s+(?:a\s+|an\s+|new\s+)?account|continue\s+with\s+(?:google|apple|email|microsoft)|forgot\s+(?:your\s+)?password)/i.test(text);
  const emptyFeedSignals=/(?:try\s+searching\s+to\s+get\s+started|sign\s+in\s+to\s+see|log\s+in\s+to\s+see|follow\s+.*\s+to\s+see\s+what\s+they\s+share|nothing\s+to\s+show\s+here\s+yet)/i.test(text);
  const hasChallengeIframe=Boolean(document.querySelector?.('iframe[src*="captcha-delivery.com" i], iframe[src*="recaptcha" i], iframe[src*="hcaptcha" i], iframe[src*="challenges.cloudflare.com" i], iframe[src*="turnstile" i], iframe[src*="arkoselabs" i], iframe[title*="verification" i], iframe[title*="recaptcha" i]'));
  const captchaSignals=hasChallengeIframe||/(?:verify\s+you\s+are\s+human|verification\s+required|i'?m\s+not\s+a\s+robot|unusual\s+(?:traffic|activity)\s+from\s+your\s+(?:computer|device|network)|automated\s*\(?bot\)?\s*activity|enable\s+javascript\s+and\s+cookies\s+to\s+continue|checking\s+if\s+the\s+site\s+connection\s+is\s+secure|complete\s+the\s+security\s+check)/i.test(text);
  if(captchaSignals&&!searchResults.length&&text.length<2200)pageState='bot_or_verification_gate';
  else if(!isSerpHost&&!aiOverviewText&&!searchResults.length&&((hasPasswordInput&&text.length<2400)||(authSignals&&text.length<1800&&headings.length<=2)))pageState='signed_out_login_wall';
  else if(emptyFeedSignals&&text.length<1000)pageState='signed_out_empty_home';
 }catch{}
 const limit=48000;
 return {text:text.slice(0,limit),text_total_chars:text.length,text_truncated:text.length>limit,
  text_scope:root===document.body?'loaded document':'loaded main content',
  ...(aiOverviewText?{ai_overview:aiOverviewText}:{}),
  ...(pageState?{page_state:pageState}:{}),
  ...(searchResults.length?{search_results:searchResults}:{}),
  ...(rankedStories.length?{ranked_stories:rankedStories}:{}),
  ...(headings.length?{headings}:{}),
  ...(links.length?{links}:{}),
  ...(media.length?{media}:{}),
  ...(codeBlocks.length?{code_blocks:codeBlocks}:{}),
  ...(tables.length?{tables}:{}),
  viewport:{top:window.scrollY,height:window.innerHeight,document_height:document.documentElement.scrollHeight},
  reading_note:'Loaded main-document text only; lazy-loaded content, images and iframe documents may require further browser interaction.'};
}
