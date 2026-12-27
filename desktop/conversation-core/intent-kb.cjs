// v0.84.0 — Whole-Sentence Semantic Intent, Soft-Decline Continuation, Recommendation Engine, Tab/Office Intent & Paraphrase Knowledge Base
// Prevents container/meta words ("tab", "browser") and benefactive/pronoun suffixes ("for me", "for now", "please")
// from ever being misinterpreted as search queries, while handling elongated backchannels ("okayyyy"),
// soft declines ("not really", "no"), recommendation turns ("what u say"), elliptical tab commands ("new empty tab"),
// and Microsoft Office shorthand ("mic doc" -> "microsoft word document").

function collapseElongatedWords(raw=''){
 return String(raw||'')
  .replace(/\b(ok+(?:a+y+)?|oh+k*|ah+|uh+|umm+|h+m+\d*|w+a+h+|w+o+w+|y+e+s+|y+e+p+|y+e+a+h*|n+o+|n+o+p+e+|s+u+r+e+|n+i+c+e+|c+o+o+l+|g+r+e+a+t+|g+o+o+d+|a+l+r+i+g+h+t+|h+e+y+|h+i+|h+e+l+l*o+|p+l+z+|p+l+s+)\b/gi,m=>{
   const low=m.toLowerCase();
   if(/^ok+a*y+$/.test(low))return 'okay';
   if(/^o*h*k+$/.test(low))return 'ok';
   if(/^h+m+\d*$/.test(low))return 'hmmm';
   if(/^w+a+h+$/.test(low))return 'wah';
   if(/^w+o+w+$/.test(low))return 'wow';
   if(/^y+e+s+$/.test(low))return 'yes';
   if(/^y+e+a+h*$/.test(low))return 'yeah';
   if(/^n+o+$/.test(low))return 'no';
   if(/^h+e+y+$/.test(low))return 'hey';
   if(/^h+i+$/.test(low))return 'hi';
   if(/^h+e+l+o+$/.test(low))return 'hello';
   if(/^p+l+z+$|^p+l+s+$/.test(low))return 'please';
   return low.replace(/(.)\1{2,}/g,'$1$1');
  });
}

const TYPO_AND_SLANG_MAP=[
 [/\b(?:hailo|helo+|helloo+|ello|hiiii+|heyya)\b/gi,'hello'],
 [/\b(?:he+y+|heyy+)\b/gi,'hey'],
 [/\b(?:reall+|realy+|relly+)\b/gi,'really'],
 [/\b(?:okay{2,}|ok+a+y+)\b/gi,'okay'],
 [/\b(?:ok{2,}|oh+k+)\b/gi,'ok'],
 [/\b(?:yess+|ye+s+)\b/gi,'yes'],
 [/\b(?:nooo+)\b/gi,'no'],
 [/\b(?:wahh+)\b/gi,'wah'],
 [/\b(?:plz+|pls+)\b/gi,'please'],
 [/\b(?:urself|yoself)\b/gi,'yourself'],
 [/\b(?:u|ur)\b/gi,m=>m.toLowerCase()==='u'?'you':'your'],
 [/\b(?:wat|wht|wot)\b/gi,'what'],
 [/\b(?:whats|what's|whts)\b/gi,'what is'],
 [/\b(?:dont|don't|dnt)\b/gi,'do not'],
 [/\b(?:didnt|didn't|did\s+not)\s+told\b/gi,'did not tell'],
 [/\b(?:didnt|didn't)\b/gi,'did not'],
 [/\b(?:cant|can't)\b/gi,'cannot'],
 [/\b(?:shouldnt|shouldn't)\b/gi,'should not'],
 [/\b(?:msg|msgs)\b/gi,m=>m.toLowerCase().endsWith('s')?'messages':'message'],
 [/\b(?:browsr|brower|broswer)\b/gi,'browser'],
 [/\b(?:manaul|mannual|manul)\b/gi,'manual'],
 [/\b(?:expection|expections|expectaton|expectatons)\b/gi,m=>m.toLowerCase().endsWith('s')?'expectations':'expectation'],
 [/\b(?:serach|saerch|seach|serch|searh)(ed|ing)?\b/gi,(_,suf)=>'search'+(suf||'')],
 [/\b(?:verfication|verifcation|verificaton)\b/gi,'verification'],
 [/\b(?:pas|passd)\b/gi,'passed'],
 [/\b(?:hve|hav)\b/gi,'have'],
 [/\b(?:agin|agian)\b/gi,'again'],
 [/\b(?:teh|tje)\b/gi,'the'],
 [/\badn\b/gi,'and'],
 [/\bopne\b/gi,'open'],
 [/\b(?:opend|opned|openned)\b/gi,'opened'],
 [/\bfoe\b/gi,'for'],
 [/\b(?:fro|fo|fr|froe|4)\s+(me|us|you|u|now|today|what|whats|which|latest|new|ai|gemini|chatgpt|google)\b/gi,'for $1'],
 [/\bfor\s+em\b/gi,'for me'],
 [/\bcab\b/gi,'can'],
 [/\btba\b/gi,'tab'],
 [/\b(?:fir+st|firt|frist)\b/gi,'first'],
 [/\b(?:craet(?:e|ed|ing)?|creaet(?:e|ed|ing)?|crete|creat)\b/gi,'create'],
 [/\b(?:visist|vist)(ed|ing|s)?\b/gi,(_,suf)=>'visit'+(suf||'')],
 [/\bin\s+details\b/gi,'in detail'],
 [/\b(?:mic|ms)\s+doc(?:ument)?s?\b/gi,'microsoft word document'],
 [/\b(?:duplicat(?:ed|es)?|duplcat(?:e|ed|es)?|dublicat(?:e|ed|es)?)\b/gi,m=>m.toLowerCase().endsWith('s')?'duplicates':m.toLowerCase().endsWith('d')?'duplicated':'duplicate']
];

// Words that describe the browser container/UI medium, pronouns, or conversational fillers rather than a search topic
const CONTAINER_META_WORDS=new Set([
 // Browser/UI containers
 'tab','tabs','browser','browsers','window','windows','page','pages','site','sites','website','websites',
 'google','bing','duckduckgo','search','bar','box','field','input','new','current','active','existing',
 'open','opened','opend','close','closed','shut','separate','another','fresh','same','one','there','here',
 'manual','manaul','try','ability','have','can','cannot','cant',
 'typed','entered','pasted','copied','msg','message','text','query','results','result','serp','link','url','screen',
 // Personal, object, reflexive, possessive & demonstrative pronouns (fixes "can u open the browser for me" -> "?q=me")
 'i','me','my','mine','myself','you','u','your','yours','yourself','urself','we','us','our','ours','ourselves',
 'he','him','his','himself','she','her','hers','herself','it','its','itself','they','them','their','theirs','themselves',
 'this','that','these','those','someone','anyone','everyone','nobody','something','anything','nothing','everything',
 // Prepositions, articles, polite & temporal words
 'now','today','tonight','please','plz','pls','thanks','thank','ok','okay','ohk','yes','yeah','yep','no','nope',
 'sure','well','just','only','first','next','last','again','once','bit','second','sec','moment','minute','while','time',
 'on','in','into','to','from','using','via','with','for','about','by','the','a','an','and','or','but','so','if','then'
]);

// Strips trailing benefactive/polite/temporal phrases ("for me", "for us", "for now", "right now", "please", "today", "by yourself")
function stripBenefactiveAndPoliteSuffix(rawText=''){
 return String(rawText||'')
  .replace(/\b(?:fro|fo|fr|froe|4)\s+(me|us|you|u|now|today)\b/gi,'for $1')
  .replace(/\bfor\s+em\b/gi,'for me')
  .replace(/(?:\s+(?:(?:for\s+(?:me|us|you|u|now|today|a\s+(?:second|sec|moment|minute|bit|while)|testing|test))|by\s+(?:yourself|urself)|right\s+now|just\s+now|now|today|please|plz|pls|kindly|first|once|bro|yaar|bhai|na|if\s+(?:you|u)\s+(?:can|could)))+\s*([?!.]*)$/i,'$1')
  .trim();
}

const INTENT_EXEMPLAR_DB={
 capability_inquiry:[
  'what can you do','what u can do','what u can help','what can u help','what can you help me with',
  'how can u help me today','how can you help','what are your capabilities','tell me what you can do',
  'can u open a browser','can you open a browser','can u open the browser','can u open the browser for me',
  'can you open the browser for me','can u open a browser for me','open the browser for me','open a browser',
  'can you browse the web','can u control browser','are you able to open tabs','do you support browser automation',
  'can you open websites','what tasks can you perform','what skills do you have'
 ],
 close_tab_action:[
  'close it','yes close it','no close it','please close it','close it for me','close it now',
  'close that','close this','close tab','close the tab','close this tab','close the current tab',
  'close the active tab','close the browser','close browser','close the browser tab','close that tab',
  'close the opened tab','close this page','close the page','shut it','shut the tab','band karo','is tab ko band karo'
 ],
 unrequested_action_complaint:[
  'why u opened it','why did you open it','why u opened it i didnt ask for any specific website',
  'i didnt told u to open it','i didnt tell u to open it','i did not tell you to open it',
  'i didnt ask u to open it','i didnt ask you to open that','why did u open the browser',
  'i did not ask for any website','why did you open a tab','i never told you to open it',
  'who told u to open it','why did u search that','kis ne bola open karne ko'
 ],
 next_step_transition:[
  'so whats next','whats next','what is next','what now','now what','so what now','where do we go from here',
  'what should we do next','what can we do next','next step','ab kya karein','aage kya hai'
 ],
 recommendation_inquiry:[
  'what u say','what do u say','what do you say','what would u say','what would you say',
  'what do u suggest','what do you suggest','what would you suggest','what should we explore',
  'what should i try','you tell me','u tell me','your call','up to you','aap batao','tum batao'
 ],
 elliptical_browser_search:[
  'now search on browser tab','search on browser tab','search in browser tab','now search in browser tab',
  'search on browser','search in browser','now search on browser','do it on browser','do it in browser',
  'do it on browser tab','search that on browser','search it on browser','search that in a browser tab',
  'open browser tab and search','search the same on browser','search the same in browser tab',
  'type it in browser','put that in browser search','run that search in browser tab',
  'now search the same query on manaul google browser','now search the same query on manual google browser',
  'try to search on the browser','search on the opend browser tab','search on the opened browser tab',
  'cant you have ability to open the browser and search the query by urself'
 ],
 direct_browser_search:[
  'now browser for latest ai news','browser for latest ai news','browse for latest ai news',
  'on browser search for latest ai news','in browser search for top seo tools','open browser and search for ai tools',
  'search on google for engaging seo visuals','google search for latest ai news in browser'
 ],
 submit_existing_draft:[
  'now send it','good now send it','i said send it','send it','send the typed msg to chatgpt',
  'send the typed message to chatgpt','submit the draft','press enter','now hit enter','hit enter',
  'now search it and tell me what u see','plz search the typed input on google search bar',
  'search the typed input','submit the search','run the typed query'
 ],
 recheck_existing_tab:[
  'check again','check it again','recheck','try again','try agin','have u saerched','have you searched',
  'did it go through','check again the last google tab now its opened','i pas the human verfication now check',
  'i have done it now check','show it','did chatgpt reply','what did chatgpt say'
 ],
 explain_previous_reply:[
  'what this mean','what does this mean','what does that mean','what did u mean','explain that',
  'what do you mean by that','clarify your last message','iska kya matlab hai'
 ],
 echo_complaint:[
  'why u copying me','why are you copying me','stop copying me','why u repeating my words',
  'stop parroting me','why are you echoing me'
 ]
};


// Phase 12 (v0.78.0): Global Algorithmic Typo, Edit-Distance (Damerau-Levenshtein) & Repeated-Letter Normalizer
const CORE_ACTION_VOCABULARY=[
 'open','opened','opening','close','closed','launch','start','create','created','generate','build','compile',
 'export','save','write','read','preview','search','searched','searching','research','visit','visited','visiting',
 'browse','browsing','check','recheck','inspect','summarize','summary','compare','copy','copied','extract',
 'paste','download','upload','scroll','switch','select','click','populate','append','bundle','package',
 'explain','suggest','recommend','browser','browsers','website','websites','window','windows','google',
 'chatgpt','gemini','bing','duckduckgo','github','youtube','document','documents','microsoft','excel',
 'powerpoint','spreadsheet','presentation','workbook','report','reports','archive','clipboard','workspace',
 'workspaces','folder','downloads','desktop','duplicate','duplicates','duplicated','heading','headings',
 'results','result','details','detail','industry','trends','latest','first','second','third','fourth','fifth',
 'multiple','separate','different','another','empty','blank','fresh','detailed','comprehensive','complete',
 'manual','expectations','expectation','upcoming','future',
 'please','really','nothing','specific','something','anything','everything','verification','passed','history','new','tab','tabs','pdf','doc','docs','word','just','repeat','workflow','workflows','recipe','recipes','reopen','restore'
];

const CORE_VOCAB_SET=new Set(CORE_ACTION_VOCABULARY);

// Valid English words that must NEVER be fuzzy-mutated into a neighboring action word
const PROTECTED_VALID_WORDS=new Set([
 ...CORE_ACTION_VOCABULARY,
 'a','an','the','in','on','at','to','for','of','by','as','is','it','or','be','do','go','no','so','up','we','me','my','he','hi','ok',
 'and','are','all','any','ask','add','app','apps','api','art','act','age','ago','air','aim','arm','bad','bag','bar','bat','bed','big','bit','box','boy','bug','bus','but','buy',
 'can','car','cat','cut','csv','css','day','did','dip','doc','docs','docx','dog','dot','dry','due','ear','eat','end','era','eye','far','fat','few','fig','fit','fix','fly','fun',
 'gap','gas','get','got','git','gui','gun','guy','gym','had','has','hat','her','hey','him','his','hit','hot','how','hub','ice','ids','ill','img','ink','its','job','joy','key','kid','kit',
 'lab','law','lay','led','leg','let','lid','lie','lip','log','lot','low','mac','mad','man','map','mat','max','may','mcp','men','met','mid','min','mix','mob','mod','mom','mud','mug',
 'net','new','nil','nod','nor','not','now','nut','oak','odd','off','oil','old','one','opt','our','out','owe','own','pad','pan','par','pat','pay','pdf','pen','per','pet','pic','pie','pin','pit','png','pop','pot','pro','put',
 'rag','ram','ran','rat','raw','red','ref','rep','rid','rim','rip','rod','row','rub','rug','run','sad','sat','saw','say','sea','see','seo','set','she','shy','sin','sip','sir','sit','six','ski','sky','son','sql','sum','sun',
 'tab','tabs','tag','tan','tap','tax','tea','ten','the','tie','tin','tip','toe','ton','too','top','toy','try','tub','two','txt','url','urls','use','van','vet','via','vid','war','was','wax','way','web','wet','who','why','win','won','wow','xlsx','pptx','yes','yet','you','zip','zoo',
 'able','also','area','army','away','baby','back','ball','band','bank','base','bath','bear','beat','been','beer','bell','belt','best','bill','bird','blow','blue','boat','body','bomb','bond','bone','book','boom','born','boss','both','bowl','bulk','burn','bush','busy',
 'call','calm','came','camp','card','care','case','cash','cast','cell','chat','chip','city','club','coal','coat','code','codes','cold','come','cook','cool','cope','copy','core','cost','crew','crop','dark','data','date','dates','dawn','days','dead','deal','dean','dear','debt','deep','deny','desk','dial','diet','disc','disk','does','done','door','dose','down','draw','drew','drop','drug','dual','duke','dust','duty',
 'each','earn','ease','east','easy','edge','edit','else','even','ever','evil','exit','face','fact','fail','fair','fall','farm','fast','fate','fear','feed','feel','feet','fell','felt','file','files','fill','film','find','fine','fire','firm','fish','five','flat','flow','food','foot','ford','form','fort','four','free','from','fuel','full','fund',
 'gain','game','gate','gave','gear','gene','gift','girl','give','glad','goal','goes','gold','golf','gone','good','gray','grew','grey','grow','gulf','hair','half','hall','hand','hang','hard','harm','hate','have','head','hear','heat','held','hell','help','here','hero','high','hill','hire','hold','hole','holy','home','hope','host','hour','huge','hung','hunt','hurt',
 'idea','inch','info','into','iron','item','items','jack','jane','jean','john','join','jump','jury','just','keen','keep','kept','kick','kill','kind','king','knee','knew','know','lack','lady','laid','lake','land','lane','last','late','lead','left','less','life','lift','like','line','lines','link','links','list','lists','live','load','loan','lock','logo','long','look','looks','lord','lose','loss','lost','love','luck',
 'made','mail','main','make','male','mall','many','mark','mass','matt','meal','mean','means','meat','meet','menu','mere','mike','mile','milk','mill','mind','mine','miss','mode','mood','moon','more','most','move','much','must','name','names','navy','near','neck','need','needs','news','next','nice','nick','nine','node','none','noon','norm','nose','note','notes',
 'okay','once','only','onto','oral','over','pace','pack','page','pages','paid','pain','pair','palm','park','part','parts','pass','past','path','paths','peak','pick','pink','pipe','plan','play','plot','plug','plus','poll','pool','poor','port','post','pull','pure','push','race','rail','rain','rank','rare','rate','read','reads','real','rear','rely','rent','rest','rice','rich','ride','ring','rise','risk','road','rock','role','roll','roof','room','root','rose','rule','runs','rush','ruth',
 'safe','said','sake','sale','salt','same','sand','save','saved','seat','seed','seek','seem','seen','self','sell','send','sent','sept','ship','shop','shot','show','shows','shut','sick','side','sign','site','sites','size','skin','slip','slow','snow','soft','soil','sold','sole','some','song','soon','sort','soul','spot','star','stay','step','steps','stop','such','suit','sure','take','takes','tale','talk','tall','tank','tape','task','tasks','team','tech','tell','tend','term','terms','test','tests','text','texts','than','that','them','then','they','thin','this','thus','till','time','times','tiny','told','toll','tone','tony','took','tool','tools','tour','town','tree','trip','true','tune','turn','turns','twin','type','unit','upon','used','user','users','uses','vary','vast','very','vice','view','views','vote','wage','wait','wake','walk','wall','want','wants','ward','warm','wash','wave','ways','weak','wear','week','well','went','were','west','what','when','whom','wide','wife','wild','will','wind','wine','wing','wire','wise','wish','with','wood','word','words','work','works','yard','yeah','year','your','zero','zone',
 'about','above','after','again','agent','among','apply','asked','audio','avoid','based','basic','begin','being','below','black','block','board','brain','brand','bread','break','brief','bring','broad','broke','brown','built','buyer','carry','catch','cause','chain','chair','chart','cheap','chief','child','china','claim','class','clean','clear','climb','clock','coach','coast','could','count','court','cover','craft','cream','crime','cross','crowd','crown','curve','cycle','daily','dance','dated','dealt','death','debut','delay','depth','doing','doubt','dozen','draft','drama','drawn','dream','dress','drill','drink','drive','drove','dying','early','earth','eight','elite','email','enemy','enjoy','enter','entry','equal','error','event','every','exact','exist','extra','faith','false','fault','fiber','field','fifth','fifty','fight','final','flash','fleet','floor','fluid','focus','force','forth','forty','forum','found','frame','frank','fraud','front','fruit','fully','funny','giant','given','glass','globe','going','grace','grade','grand','grant','grass','great','green','gross','group','grown','guard','guess','guest','guide','happy','harry','heart','heavy','hence','henry','horse','hotel','house','human','ideal','image','images','index','inner','input','issue','japan','jimmy','joint','jones','judge','known','label','large','laser','later','laugh','layer','learn','lease','least','leave','legal','level','lewis','light','limit','links','lives','local','logic','loose','lower','lucky','lunch','lying','magic','major','maker','march','maria','match','maybe','mayor','meant','media','metal','might','minor','minus','mixed','model','models','money','month','moral','motor','mount','mouse','mouth','movie','music','needs','never','newly','night','noise','north','noted','novel','nurse','occur','ocean','offer','often','order','other','ought','paint','panel','paper','party','peace','peter','phase','phone','photo','piece','pilot','pitch','place','plain','plane','plant','plate','point','pound','power','press','price','pride','prime','print','prior','prize','proof','proud','prove','queen','quick','quiet','quite','radio','raise','range','rapid','ratio','reach','react','ready','refer','right','rival','river','robin','roger','roman','rough','round','route','royal','rural','scale','scene','scope','score','sense','serve','seven','shall','shape','share','sharp','sheet','shelf','shell','shift','shirt','shock','shoot','short','shown','sight','since','sixth','sixty','sized','skill','sleep','slide','slides','small','smart','smile','smith','smoke','solid','solve','sorry','sound','south','space','spare','speak','speed','spend','spent','split','spoke','sport','staff','stage','stake','stand','state','steam','steel','stick','still','stock','stone','stood','store','storm','story','strip','stuck','study','stuff','style','sugar','suite','super','sweet','table','tables','taken','taste','taxes','teach','teeth','terry','texas','thank','theft','their','theme','there','these','thick','thing','things','think','those','three','threw','throw','tight','times','tired','title','today','topic','topics','total','touch','tough','tower','track','trade','train','treat','trend','trial','tried','tries','truck','truly','trust','truth','twice','under','undue','union','unity','until','upper','upset','urban','usage','usual','valid','value','video','videos','virus','vital','voice','waste','watch','water','wheel','where','which','while','white','whole','whose','woman','women','world','worry','worse','worst','worth','would','wound','write','wrong','wrote','yield','young','youth'
]);

function damerauLevenshtein(a='',b=''){
 const al=a.length,bl=b.length;
 if(al===0)return bl;
 if(bl===0)return al;
 if(Math.abs(al-bl)>2)return 99;
 const dp=Array.from({length:al+1},()=>new Int32Array(bl+1));
 for(let i=0;i<=al;i++)dp[i][0]=i;
 for(let j=0;j<=bl;j++)dp[0][j]=j;
 for(let i=1;i<=al;i++){
  for(let j=1;j<=bl;j++){
   const cost=a[i-1]===b[j-1]?0:1;
   let val=Math.min(dp[i-1][j]+1,dp[i][j-1]+1,dp[i-1][j-1]+cost);
   if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1]){
    val=Math.min(val,dp[i-2][j-2]+1);
   }
   dp[i][j]=val;
  }
 }
 return dp[al][bl];
}

function fuzzyCanonicalizeToken(rawToken=''){
 const m=/^([^a-zA-Z0-9]*)([a-zA-Z]+)([^a-zA-Z0-9]*)$/.exec(String(rawToken||''));
 if(!m)return rawToken;
 const [,lead,word,trail]=m;
 const low=word.toLowerCase();
 if(low.length<=2||PROTECTED_VALID_WORDS.has(low))return rawToken;

 // 1. Try collapsing repeated letters (e.g. "firrst" -> "first", "openn" -> "open", "searrch" -> "search", "taab" -> "tab", "cllose" -> "close")
 const dedupAll=low.replace(/(.)\1+/g,'$1');
 if(CORE_VOCAB_SET.has(dedupAll))return lead+dedupAll+trail;
 const dedupTriple=low.replace(/(.)\1{2,}/g,'$1$1');
 if(CORE_VOCAB_SET.has(dedupTriple))return lead+dedupTriple+trail;

 // 2. Fast exact/known short transpositions (3-letter command tokens)
 if(low==='tba')return lead+'tab'+trail;
 if(low==='pfd')return lead+'pdf'+trail;
 if(low==='dco')return lead+'doc'+trail;
 if(low==='cab')return lead+'can'+trail;
 if(low==='foe')return lead+'for'+trail;
 if(low==='teh'||low==='tje')return lead+'the'+trail;
 if(low==='adn')return lead+'and'+trail;
 if(low==='wht'||low==='wat'||low==='wot')return lead+'what'+trail;
 if(low==='cna'||low==='acn')return lead+'can'+trail;
 if(low==='tba'||low==='atb')return lead+'tab'+trail;
 if(low==='opn'||low==='oen')return lead+'open'+trail;
 if(low==='nwe'||low==='enw')return lead+'new'+trail;
 if(low==='tyr'||low==='rty')return lead+'try'+trail;
 if(low==='onw'||low==='nwo')return lead+'now'+trail;
 if(low==='yse'||low==='eys')return lead+'yes'+trail;

 if(low.length<4)return rawToken;

 // 3. Anagram / scrambled-interior check + Damerau-Levenshtein fuzzy lookup against CORE_ACTION_VOCABULARY
 const sortedLow=low.split('').sort().join('');
 for(const cand of CORE_ACTION_VOCABULARY){
  if(cand.length===low.length&&cand.length>=4&&(cand[0]===low[0]||cand[cand.length-1]===low[low.length-1])){
   if(cand.split('').sort().join('')===sortedLow)return lead+cand+trail;
  }
 }
 let bestCand='';
 let bestDist=99;
 const maxAllowed=low.length>=6?2:1;
 for(const cand of CORE_ACTION_VOCABULARY){
  if(Math.abs(cand.length-low.length)>maxAllowed)continue;
  const sameFirst=cand[0]===low[0];
  const swappedFirstTwo=cand.length>=4&&low.length>=4&&cand[0]===low[1]&&cand[1]===low[0];
  if(!sameFirst&&!swappedFirstTwo)continue;
  const d=damerauLevenshtein(low,cand);
  if(d<=maxAllowed&&d<bestDist){
   if(d===2&&!(sameFirst&&cand[cand.length-1]===low[low.length-1])&&dedupAll!==cand.replace(/(.)\1+/g,'$1'))continue;
   bestDist=d;
   bestCand=cand;
   if(d===1&&sameFirst)break;
  }
 }
 if(bestCand)return lead+bestCand+trail;
 return rawToken;
}

function fuzzyCanonicalizeText(rawText=''){
 let s=collapseElongatedWords(String(rawText||''));
 if(!s)return '';
 // Shield URLs, file paths with extensions, and quoted literals so they are never fuzzy-altered
 const shielded=[];
 s=s.replace(/(https?:\/\/[^\s)"<>]+|\b[a-zA-Z]:\\[^\s"']+|\b[a-zA-Z0-9_.-]+\.(?:com|org|net|io|ai|dev|edu|gov|co|pdf|docx|xlsx|pptx|zip|csv|json|md|txt|py|js|ts|cjs|mjs|html|css|sql|sh)\b|"[^"]*"|'[^']*')/gi,match=>{
  const idx=shielded.length;
  shielded.push(match);
  return `__SHIELD_${idx}__`;
 });
 s=s
  .replace(/\b(?:fir+st|firt|frist)\b/gi,'first')
  .replace(/\bju+st\b/gi,'just')
  .replace(/\b(?:craet(?:e|ed|ing)?|creaet(?:e|ed|ing)?|crete|creat)\b/gi,'create')
  .replace(/\b(?:visist|vist)(ed|ing|s)?\b/gi,(_,suf)=>'visit'+(suf||''))
  .replace(/\b(?:serach|saerch|seach|serch|searh)(ed|ing)?\b/gi,(_,suf)=>'search'+(suf||''))
  .replace(/\b(?:browsr|brower|broswer)\b/gi,'browser')
  .replace(/\b(?:manaul|mannual|manul)\b/gi,'manual')
  .replace(/\b(?:expection|expections|expectaton|expectatons)\b/gi,m=>m.toLowerCase().endsWith('s')?'expectations':'expectation')
  .replace(/\b(?:opend|opned|openned)\b/gi,'opened')
  .replace(/\bopne\b/gi,'open')
  .replace(/\b(?:fro|fo|fr|froe|4)\s+(me|us|you|u|now|today|what|whats|which|latest|new|ai|gemini|chatgpt|google)\b/gi,'for $1')
  .replace(/\bfor\s+em\b/gi,'for me');
 s=s.split(/(\s+)/).map(part=>/^\s+$/.test(part)||part.startsWith('__SHIELD_')?part:fuzzyCanonicalizeToken(part)).join('');
 // Normalize multi-word voice/typing slips like "ms talk" / "mic talk" -> "microsoft word document", "in details" -> "in detail"
 s=s
  .replace(/\b(?:mic|ms|microsoft)\s+talk\b/gi,'microsoft word document')
  .replace(/\b(?:mic|ms)\s+doc(?:ument)?s?\b/gi,'microsoft word document')
  .replace(/\bin\s+details\b/gi,'in detail');
 if(shielded.length){
  s=s.replace(/__SHIELD_(\d+)__/g,(_m,i)=>shielded[Number(i)]||_m);
 }
 return s;
}

function normalizeForKb(raw=''){
 let s=fuzzyCanonicalizeText(String(raw||'').trim());
 for(const [rx,rep] of TYPO_AND_SLANG_MAP){
  s=s.replace(rx,rep);
 }
 return s.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu,' ').replace(/\s+/g,' ').trim();
}

function isBareMetaOrPronounQuery(candidateQuery=''){
 const stripped=stripBenefactiveAndPoliteSuffix(String(candidateQuery||''));
 const cleaned=stripped.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu,' ').replace(/\s+/g,' ').trim();
 if(!cleaned)return true;
 const tokens=cleaned.split(/\s+/).filter(Boolean);
 if(!tokens.length)return true;
 // If every token is a container/meta word, pronoun, or conversational filler, reject it!
 if(tokens.every(t=>CONTAINER_META_WORDS.has(t)))return true;
 return false;
}

function isSoftDeclineOrNothingSpecific(rawText=''){
 const clean=collapseElongatedWords(String(rawText||'').trim()).toLowerCase();
 return /^(?:not\s+really|no+|nope+|nah+|nothing\s+(?:specific|in\s+particular|really|much|special|right\s+now)|not\s+(?:right\s+now|at\s+the\s+moment|yet)|none|abhi\s+nahi|kuch\s+nahi|nahi)[.!?\s]*$/i.test(clean);
}

function isUserAskingForRecommendation(rawText=''){
 const clean=collapseElongatedWords(String(rawText||'').trim()).toLowerCase();
 return /^(?:(?:so|well|ok|okay|hmm+|acha)[,!.\s]+)*(?:what\s+(?:do\s+|would\s+)?(?:you|u)\s+(?:say|suggest|recommend|think|propose|prefer)(?:\s+we\s+(?:do|try|explore|tackle|start\s+with))?|what\s+should\s+(?:we|i)\s+(?:do|try|explore|tackle|look\s+up|search)(?:\s+first|\s+now)?|(?:you|u)\s+(?:tell|suggest)(?:\s+me)?|your\s+(?:call|choice|pick)|up\s+to\s+(?:you|u)|aap\s+batao|tum\s+batao)[?!.\s]*$/i.test(clean);
}

function buildPersonalizedRecommendationReply(rawText='',history=[],capturedBrowser=null){
 const activeTitle=capturedBrowser?.pages?.[0]?.title||capturedBrowser?.last_task?.page_ref?.title||'';
 const recentSearchMsg=Array.isArray(history)?[...history].reverse().find(m=>m?.role==='assistant'&&m?.search?.query&&!isBareMetaOrPronounQuery(m.search.query)):null;
 const searchQuery=capturedBrowser?.last_task?.search_query||recentSearchMsg?.search?.query||'';
 if(activeTitle&&!/^(?:Closed tab|about:blank)$/i.test(activeTitle)){
  return `Since **${activeTitle}** is open, here are 3 practical options we can work on:\n\n1. **Summarize or Extract Key Points** — I can summarize the main findings on **${activeTitle}** or save them into a Word (\`.docx\`) or PDF (\`.pdf\`) document.\n2. **Open & Compare Links** — I can open the top links from this page in separate tabs and compare them.\n3. **Run a New Search** — Tell me any topic you'd like to research next in the browser or on the web.\n\nWhich of these would you like to do?`;
 }
 if(searchQuery){
  return `Since we were looking into **${searchQuery}**, here are 3 options we can try next:\n\n1. **Save a Word (\`.docx\`) or PDF Brief** — I can compile the findings on **${searchQuery}** into a structured document on your PC.\n2. **Search in the Browser** — I can open a browser tab and search **${searchQuery}** directly on Google.\n3. **Start a New Topic** — Tell me another topic or task you'd like to explore.\n\nWhat would you like to do next?`;
 }
 return `Here are 3 practical ways we can get started:\n\n1. **Live AI & Tech Pulse** — Ask me to research any topic (such as upcoming AI models, software tools, or recent news) and I'll synthesize the key findings with sources.\n2. **Browser Automation** — Ask me to open a website or run a Google search directly in a browser tab.\n3. **Document Creation** — Ask me to generate a formatted Word (\`.docx\`), Excel (\`.xlsx\`), or PDF report on your PC.\n\nWhich of these would you like to try?`;
}

function isBareBrowserCapabilityQuestion(rawText=''){
 if(isOpenNewTabCommand(rawText))return false;
 const raw=stripBenefactiveAndPoliteSuffix(fuzzyCanonicalizeText(String(rawText||'').trim()));
 if(!raw)return false;
 if(/\b(?:search|research|find|look\s+up|query)\b/i.test(raw))return false;
 // Questions asking "what u can help", "how can u help me today", "what are u doing"
 if(/^(?:(?:hey|hi|hello|ok|okay|so|acha)[,!.\s]+)*(?:what\s+(?:(?:can\s+)?(?:you|u)|(?:you|u)\s+can)\s+(?:help|do)(?:\s+me)?(?:\s+with)?(?:\s+today)?|how\s+can\s+(?:you|u)\s+help(?:\s+me)?(?:\s+today)?)[?!.\s]*$/i.test(raw)){
  return true;
 }
 // Bare browser open/capability questions with no URL or search topic: "can u open a browser", "can u open the browser for me", "open a browser"
 if(/^(?:(?:hey|hi|hello|ok|okay|so|please|plz)[,!.\s]+)*(?:(?:can|could|would|will|are)\s+(?:you|u)(?:\s+able\s+to)?\s+)?(?:open|launch|use|control|manage|browse|work\s+with)\s+(?:a\s+|an\s+|the\s+|my\s+|new\s+|multiple\s+)?(?:web\s+)?(?:browsers?|tabs?|browser\s+tabs?|websites?|web\s*pages?)[?!.\s]*$/i.test(raw)){
  return true;
 }
 return false;
}

function isCloseDuplicateTabsCommand(rawText=''){
 const norm=normalizeForKb(stripBenefactiveAndPoliteSuffix(String(rawText||'').trim()));
 if(!norm)return false;
 return /\b(?:close|shut|remove|kill)\s+(?:all\s+)?(?:the\s+|those\s+|these\s+|my\s+)?(?:\d+\s+|two\s+|three\s+)?(?:duplicate|duplicated|duplicates|extra|same|repeated|redundant|other|additional)(?:\s+(?:same|duplicate|duplicated|extra|browser|open|opened|google))*\s+(?:tabs?|windows?|pages?)\b/i.test(norm)||
  /^(?:(?:yes|ok|okay|please|now|just)\s+)*(?:close|shut|remove)\s+(?:the\s+)?(?:duplicate|duplicates|extra\s+ones)[?!.\s]*$/i.test(norm);
}

function isDuplicateTabComplaint(rawText=''){
 const norm=normalizeForKb(String(rawText||'').trim());
 if(!norm)return false;
 return /\b(?:why\s+(?:did\s+)?(?:you|u)\s+open(?:ed)?|you\s+(?:just\s+)?open(?:ed)?|there\s+are)\s+(?:(?:\d+|two|three|four|multiple|many|extra|duplicate|duplicated|duplicates|same)\s+)+(?:same\s+|duplicate\s+|duplicated\s+|extra\s+|identical\s+|google\s+|browser\s+)*(?:tabs?|windows?|pages?)\b/i.test(norm)||
  /\bwhy\s+(?:did\s+)?(?:you|u)\s+open(?:ed)?\s+(?:the\s+)?same\s+(?:tab|tabs|page|website)(?:\s+(?:twice|multiple\s+times|\d+\s+times))?\b/i.test(norm)||
  /\bi\s+only\s+(?:asked|told\s+you)\s+(?:for|to\s+open)\s+(?:one|1|a\s+single|a)\s+(?:new\s+)?tab\b/i.test(norm);
}

function isCloseTabCommand(rawText=''){
 if(isCloseDuplicateTabsCommand(rawText))return true;
 const strippedSuffix=stripBenefactiveAndPoliteSuffix(String(rawText||'').trim());
 const s=strippedSuffix
  .replace(/^(?:(?:yes+|yeah+|yep+|no+|nope+|sure+|ok+|okay+|ohk+|please+|plz+|pls+|now|just|so|hey|well|alright+|actually|i\s+said|i\s+mean|i\s+meant|then|go\s+ahead\s+and|(?:can|could|would|will)\s+(?:you|u))[,!.\s]+)+/i,'')
  .trim();
 return /^(?:close|shut)\s+(?:it|that|this|them|(?:this|that|the|those|these|my|all|current|active|opened|open|last)?\s*(?:browser\s+)?(?:tabs?|windows?|pages?|browser)|browser)(?:\s+(?:now|please|plz|for\s+me|already))*[?!.\s]*$/i.test(s)||
  /^(?:is\s+tab\s+ko\s+band\s+karo|tab\s+band\s+karo|band\s+karo(?:\s+is\s+ko)?)[?!.\s]*$/i.test(s);
}

function isNextStepInquiry(rawText=''){
 const s=collapseElongatedWords(String(rawText||'').trim());
 return /^(?:(?:ok|okay|so|well|alright|good|g00d|nice|cool|great|now|and)[,!.\s]+)*(?:what(?:'?s|\s+is)\s+next|what\s+(?:do\s+we\s+do|should\s+we\s+do|can\s+we\s+do|to\s+do)\s+next|what\s+now|now\s+what|where\s+do\s+we\s+go\s+from\s+here|ab\s+kya\s+karein|aage\s+kya)[?!.\s]*$/i.test(s);
}

function isUnrequestedActionComplaint(rawText=''){
 if(isDuplicateTabComplaint(rawText))return false;
 const s=String(rawText||'').trim().replace(/[’']/g,"'");
 return /\b(?:why\s+(?:did\s+)?(?:you|u)\s+(?:just\s+)?(?:open(?:ed)?|launch(?:ed)?|visit(?:ed)?|search(?:ed)?)\s+(?:it|that|this|the\s+browser|a\s+tab|for\s+me|[a-z0-9._-]{2,35}(?:\s+(?:website|site|page|tab))?)|i\s+(?:didn'?t|did\s+not|never)\s+(?:ask(?:ed)?|tell|told|say|said)\s+(?:for\s+any\s+(?:specific\s+)?website|(?:(?:you|u)\s+)?to\s+(?:open|search|do|run)|open)|who\s+(?:told|asked)\s+(?:you|u)\s+to\s+(?:open|search)|kis\s+ne\s+bola\s+open\s+karne\s+ko|maine\s+open\s+karne\s+ko\s+nahi\s+kaha)\b/i.test(s);
}

function matchEllipticalBrowserSearch(rawText=''){
 const s=fuzzyCanonicalizeText(String(rawText||'').trim());
 // Matches: "now search on browser tab", "search on browser", "try to search on the browser", "search on the opend browser tab", "now search the same query on manaul google browser", "can't you have ability to open the browser and search the query by urself"
 return /^(?:(?:ok|okay|no|instead|now|then|please|plz|try\s+to|(?:can|could|would|can'?t|cannot|don'?t)\s+(?:you|u)(?:\s+have\s+(?:the\s+)?ability\s+to)?)\s+)*(?:(?:open\s+(?:a\s+|the\s+|new\s+)?browser(?:\s+tab)?\s+and\s+)?(?:do|run|search|look\s+up|open|check|type|enter|put)\s+(?:for\s+)?(?:it|that|this|them|(?:the\s+)?(?:same\s+)?(?:thing|query|topic|search))?\s*(?:(?:in|on|into|using|via)\s+(?:a\s+|the\s+|new\s+|separate\s+|open\s+|opened\s+|opend\s+|manual\s+|manaul\s+)*(?:(?:google|bing|duckduckgo)\s+)?(?:browser(?:\s+tab)?|google(?:\s+tab)?|new\s+tab|tab)|by\s+(?:yourself|urself))|(?:in|on|using)\s+(?:a\s+|the\s+|new\s+|open\s+|opened\s+|opend\s+|manual\s+|manaul\s+)*(?:(?:google|bing|duckduckgo)\s+)?(?:browser(?:\s+tab)?|tab))(?:\s+(?:instead|please|plz|now|tab|by\s+(?:yourself|urself)|for\s+me))*[?!.\s]*$/i.test(s);
}

function resolveSemanticIntent(rawText=''){
 if(isCloseTabCommand(rawText))return {intent:'close_tab_action',confidence:1.0};
 if(isUnrequestedActionComplaint(rawText))return {intent:'unrequested_action_complaint',confidence:1.0};
 if(isBareBrowserCapabilityQuestion(rawText))return {intent:'capability_inquiry',confidence:1.0};
 if(isNextStepInquiry(rawText))return {intent:'next_step_transition',confidence:1.0};
 if(isUserAskingForRecommendation(rawText))return {intent:'recommendation_inquiry',confidence:1.0};
 if(matchEllipticalBrowserSearch(rawText))return {intent:'elliptical_browser_search',confidence:1.0};
 const norm=normalizeForKb(rawText);
 if(!norm)return {intent:'unknown',confidence:0};
 for(const [intent,examples] of Object.entries(INTENT_EXEMPLAR_DB)){
  for(const ex of examples){
   if(normalizeForKb(ex)===norm)return {intent,confidence:0.95,matchedExemplar:ex};
  }
 }
 return {intent:'standard',confidence:0.5};
}


function isRetryOrRecheckCommand(rawText=''){
 const s=collapseElongatedWords(String(rawText||'').trim());
 return /^(?:(?:ok(?:ay)?|please|plz|now|so|well|ach+a)[,!.\s]+)*(?:check\s+again|check\s+(?:it|that|the\s+(?:page|tab|browser))\s+again|recheck(?:\s+(?:it|that|the\s+(?:page|tab|browser)))?|try\s+again|try\s+(?:it|that|opening\s+it)\s+again|retry(?:\s+again|\s+it|\s+that)?|do\s+(?:it|that)\s+again|open\s+it\s+again)[.!?\s]*$/i.test(s);
}


function isGreetingTurn(rawText=''){
 const clean=collapseElongatedWords(String(rawText||'').trim()).toLowerCase()
  .replace(/\b(?:he+y+|heyy+)\b/g,'hey')
  .replace(/\b(?:hi+|hai+)\b/g,'hi')
  .replace(/\b(?:helo+|helloo+|hailo+|halo+)\b/g,'hello');
 return /^(?:(?:hey|hi|hello|yo|hola|salam|assalam[- ]?o[- ]?alaikum|aoa|good\s+(?:morning|afternoon|evening))(?:\s+there)?[\s,!.]*)+$/i.test(clean);
}

function isReciprocalCheckIn(rawText=''){
 const clean=collapseElongatedWords(String(rawText||'').trim()).toLowerCase()
  .replace(/\b(?:u|ur)\b/g,m=>m==='u'?'you':'your');
 return /^(?:(?:i'?m\s+|i\s+am\s+|doing\s+|all\s+|very\s+|pretty\s+)?(?:good|g00d|great|fine|well|alright|okay|ok|awesome|fantastic|thik|theek)(?:\s+thanks|\s+thank\s+you)?[\s,]+(?:and\s+you|how\s+about\s+you|what\s+about\s+you|wbu|hbu|you\s+tell|aur\s+(?:aap|ap|tum))|(?:and\s+you|how\s+are\s+you(?:\s+doing)?|how'?s\s+it\s+going(?:\s+with\s+you)?|what\s+about\s+you|how\s+about\s+you|wbu|hbu))[?!.\s]*$/i.test(clean);
}

function isConversationalPromptingCue(rawText=''){
 const raw=String(rawText||'').trim();
 if(/^and\s+now\s*\?+$/i.test(raw))return false;
 const clean=collapseElongatedWords(raw).toLowerCase();
 return /^(?:(?:hmm+\d*|hmmm+\d*|hm+\d*|uh+|umm+|well|ok(?:ay)?|alright|acha|accha)[,\s]+(?:so+|now|then)|so+|now|ready|let'?s\s+go|start|and\s+so+|and\s+now|so\s+then|now\s+what|acha\s+to(?:h)?|toh\s+phir)[?!.\s…]*$/i.test(clean);
}

function isClarificationOrConfusionFragment(rawText=''){
 const raw=String(rawText||'').trim();
 if(/^\?+$/.test(raw))return true;
 const clean=collapseElongatedWords(raw).toLowerCase();
 return /^(?:what'?s|whats|what|wht|wat|huh+|hein|kya|wait\s+what|mean\??)[?!.\s]*$/i.test(clean);
}

function isCuriousOrSkepticalReaction(rawText=''){
 const clean=collapseElongatedWords(String(rawText||'').trim()).toLowerCase()
  .replace(/\b(?:reall+|realy+|relly+)\b/g,'really');
 return /^(?:(?:oh+\s+|wait\s+)?really|for\s+real|seriously|are\s+(?:you|u)\s+sure|sach\s+mein|sachi|waqai)[?!.\s]*$/i.test(clean);
}

function pickRotatingCandidate(candidates=[],history=[],seedOffset=0){
 const recentAssistant=Array.isArray(history)
  ?history.filter(m=>m?.role==='assistant'&&typeof m.text==='string').slice(-8).map(m=>m.text.trim())
  :[];
 const usedSet=new Set(recentAssistant.map(s=>s.toLowerCase()));
 const recentLeads=new Set(recentAssistant.map(s=>s.toLowerCase().split(/[\s—–,!-]+/).slice(0,3).join(' ')));
 const startIdx=(recentAssistant.length*3 + seedOffset + (recentAssistant.at(-1)?.length||0))%Math.max(1,candidates.length);
 for(let step=0;step<candidates.length;step++){
  const c=candidates[(startIdx+step)%candidates.length];
  const low=c.toLowerCase();
  const lead=low.split(/[\s—–,!-]+/).slice(0,3).join(' ');
  if(!usedSet.has(low)&&!recentLeads.has(lead))return c;
 }
 for(let step=0;step<candidates.length;step++){
  const c=candidates[(startIdx+step)%candidates.length];
  if(!usedSet.has(c.toLowerCase()))return c;
 }
 return candidates[startIdx]||candidates[0]||'';
}

function buildPurposeDrivenGreetingReply(rawText='',history=[]){
 return pickRotatingCandidate([
  "Hello! How can I help you today? We can research a topic, work in your browser, or create documents on your PC.",
  "Hi! I'm ready whenever you are—what can I help you work on or look up today?",
  "Hello! Tell me what topic, website, or document task you'd like to start with today.",
  "Hi there! How can I assist you today? Feel free to name any search topic, browser task, or file you need."
 ],history,1);
}

function buildReciprocalCheckInReply(rawText='',history=[]){
 const clean=String(rawText||'').toLowerCase();
 const userSaidGood=/\b(?:good|g00d|great|fine|well|alright|okay|ok|awesome|fantastic|thik|theek)\b/i.test(clean);
 if(userSaidGood){
  return pickRotatingCandidate([
   "Glad to hear you're doing well! I'm doing well too and ready to help—what would you like to work on today?",
   "Good to hear! I'm doing well and ready to assist—what topic or task should we start with today?",
   "Glad you're doing well! I'm all set on my end—tell me what website, search topic, or document you'd like to work on.",
   "Great to hear! I'm doing well too—how can I help you today?"
  ],history,2);
 }
 return pickRotatingCandidate([
  "I'm doing well and ready to help. What would you like to work on or look into today?",
  "Doing well, thanks for asking! How can I help you today—want to browse a site, research a topic, or create a document?",
  "I'm doing well and ready when you are. Tell me what you'd like to start with today."
 ],history,3);
}

function buildConversationalPromptingReply(rawText='',history=[],capturedBrowser=null){
 const activeTitle=capturedBrowser?.pages?.[0]?.title||capturedBrowser?.last_task?.page_ref?.title||'';
 if(activeTitle&&!/^(?:Closed tab|about:blank)$/i.test(activeTitle)){
  return pickRotatingCandidate([
   `Since we have **${activeTitle}** open, we can summarize its key sections, save the findings to a Word or PDF file, or start a new search—what would you like to do?`,
   `Want to do more with **${activeTitle}**, open another tab, or switch to a new task?`,
   `How would you like to proceed—explore **${activeTitle}** further, save its findings to a document, or try a new search?`
  ],history,4);
 }
 return pickRotatingCandidate([
  "Tell me what you'd like to do next—we can research a topic on the web, open websites in the browser, or create a PDF or Word document on your PC.",
  "What would you like to start with—a live web search, opening a browser tab, or creating a document?",
  "Let me know what task or topic you have in mind, or say **'what do you suggest'** if you'd like a few ideas.",
  "Ready when you are—what would you like to try first: browsing a website, researching a topic, or creating a file on your PC?"
 ],history,5);
}

function buildClarificationFragmentReply(rawText='',history=[],capturedBrowser=null){
 const recentAssistant=Array.isArray(history)
  ?history.filter(m=>m?.role==='assistant'&&typeof m.text==='string').slice(-4).map(m=>m.text.trim())
  :[];
 const lastAssistant=recentAssistant.at(-1)||'';
 if(/\/no_think|prevent the AI from pausing/i.test(lastAssistant)){
  return "Sorry about that unclear message earlier. I'm ready to help—what topic, website, or task would you like to work on?";
 }
 if(lastAssistant&&lastAssistant.length>140){
  const shortSummary=lastAssistant.split(/(?<=[.!?])\s+/)[0]||lastAssistant.slice(0,110);
  return `To clarify briefly: ${shortSummary} Would you like me to explain that more simply, or work on a specific task instead?`;
 }
 return pickRotatingCandidate([
  "I was just asking what you'd like to work on next—for example, I can search the web, open browser tabs, or create a PDF or Word document for you. What would you like to try?",
  "Sorry if that was unclear—just let me know what topic, website, or task you'd like me to handle right now.",
  "I'm ready whenever you are. You can ask me to open any website, research a topic, or generate a document on your PC."
 ],history,6);
}

function buildCuriousReactionReply(rawText='',history=[],capturedBrowser=null){
 return pickRotatingCandidate([
  "Yes—I can search the web, open and interact with browser tabs, or create Word, Excel, and PDF files on your PC. What would you like to try?",
  "Yes, feel free to name any topic to research, website to open, or document you'd like to try creating, and I'll handle it right away.",
  "Indeed—just tell me what topic, website, or task you'd like to start with."
 ],history,7);
}

function scoreUserIntentAndAffect(rawText='',history=[],capturedBrowser=null){
 const raw=String(rawText||'').trim();
 const clean=collapseElongatedWords(raw).toLowerCase();
 const recentAssistant=Array.isArray(history)
  ?history.filter(m=>m?.role==='assistant'&&typeof m.text==='string').slice(-6).map(m=>m.text.trim())
  :[];
 const lastAssistant=recentAssistant.at(-1)||'';
 if(isRetryOrRecheckCommand(raw)){
  return {
   intent:'retry_or_recheck',
   confidence:0.96,
   affect:'recovery_retry',
   possibleActions:[
    {action:'inspect_or_retry_last_browser_step',confidence:0.96},
    {action:'observe_live_open_tab',confidence:0.88}
   ]
  };
 }
 if(isGreetingTurn(raw)){
  return {
   intent:'greeting_turn',
   confidence:0.97,
   affect:'warm_opening',
   possibleActions:[{action:'greet_and_offer_task_assistance',confidence:0.97}]
  };
 }
 if(isReciprocalCheckIn(raw)){
  return {
   intent:'reciprocal_check_in',
   confidence:0.96,
   affect:'warm_reciprocal',
   possibleActions:[{action:'answer_check_in_and_invite_task',confidence:0.96}]
  };
 }
 if(isConversationalPromptingCue(raw)){
  return {
   intent:'conversational_prompting_cue',
   confidence:0.94,
   affect:'expectant_transition',
   possibleActions:[{action:'propose_concrete_kickoff_or_next_step',confidence:0.94}]
  };
 }
 if(isClarificationOrConfusionFragment(raw)){
  return {
   intent:'clarification_or_confusion_fragment',
   confidence:0.94,
   affect:'confused_or_curious',
   possibleActions:[{action:'clarify_previous_turn_and_invite_goal',confidence:0.94}]
  };
 }
 if(isCuriousOrSkepticalReaction(raw)){
  return {
   intent:'curious_or_skeptical_reaction',
   confidence:0.93,
   affect:'playful_curious',
   possibleActions:[{action:'affirm_capability_and_invite_test',confidence:0.93}]
  };
 }
 if(isConfirmingBrowserOpen(raw,history)){
  const askedSpecificSearch=/\bsearch\s+for\s+something\s+specific\b/i.test(lastAssistant);
  return {
   intent:'confirm_browser_open',
   confidence:0.94,
   affect:'affirmative_casual',
   possibleActions:[
    {action:'open_blank_browser_tab',confidence:0.94},
    ...(askedSpecificSearch?[{action:'invite_specific_search_query',confidence:0.72}]:[])
   ]
  };
 }
 if(isUserAskingForRecommendation(raw)){
  return {
   intent:'recommendation_inquiry',
   confidence:0.95,
   affect:'curious_collaborative',
   possibleActions:[
    {action:'pitch_personalized_workflow_recommendations',confidence:0.95}
   ]
  };
 }
 if(isSoftDeclineOrNothingSpecific(raw)){
  return {
   intent:'soft_decline_or_nothing_specific',
   confidence:0.93,
   affect:'soft_decline_low_pressure',
   possibleActions:[
    {action:'warm_low_pressure_standby_continuation',confidence:0.93}
   ]
  };
 }
 if(/^(?:maybe|perhaps|possibly|not\s+sure|i'?m\s+not\s+sure|idk|i\s+don'?t\s+know|kind\s+of|kinda|sort\s+of|sorta|i\s+guess|shayad|pata\s+nahi|let'?s\s+see)[.!?\s]*$/i.test(clean)){
  return {
   intent:'hedging_or_uncertain',
   confidence:0.91,
   affect:'hedging_uncertain',
   possibleActions:[
    {action:'empathize_and_keep_low_pressure',confidence:0.91},
    {action:'suggest_light_starter_options',confidence:0.65}
   ]
  };
 }
 if(/^(?:wow+|wa+h+|whoa+|amazing|awesome|cool|nice|impressive|zabardast|kamaal)[.!?\s]*$/i.test(clean)){
  return {
   intent:'impressed_reaction',
   confidence:0.92,
   affect:'curious_impressed',
   possibleActions:[
    {action:'acknowledge_enthusiasm_and_invite_try',confidence:0.92}
   ]
  };
 }
 if(/^(?:yup+|yep+|yeah+|ya+|han+|haan+|sure|fine|good|g00d|alright|ok(?:ay)?)[.!?\s]*$/i.test(clean)){
  return {
   intent:'casual_affirmative',
   confidence:0.89,
   affect:'affirmative_casual',
   possibleActions:[
    {action:'warm_conversational_continuation',confidence:0.89}
   ]
  };
 }
 return {
  intent:'discourse_backchannel',
  confidence:0.85,
  affect:'contemplative_pausing',
  possibleActions:[
   {action:'supportive_thinking_space',confidence:0.85}
  ]
 };
}

function buildDynamicBackchannelReply(rawText='',history=[],capturedBrowser=null){
 const raw=String(rawText||'').trim();
 const clean=collapseElongatedWords(raw).toLowerCase();
 const recentAssistant=Array.isArray(history)
  ?history.filter(m=>m?.role==='assistant'&&typeof m.text==='string').slice(-8).map(m=>m.text.trim())
  :[];
 const lastAssistant=recentAssistant.at(-1)||'';
 const prevAssistant=recentAssistant.at(-2)||'';
 const usedSet=new Set(recentAssistant.map(s=>s.toLowerCase()));
 const recentLeadWords=new Set(recentAssistant.map(s=>s.toLowerCase().split(/[\s—–,!-]+/).slice(0,3).join(' ')));
 const pickUnused=candidates=>{
  for(const c of candidates){
   const low=c.toLowerCase();
   const lead=low.split(/[\s—–,!-]+/).slice(0,3).join(' ');
   if(!usedSet.has(low)&&!recentLeadWords.has(lead))return c;
  }
  for(const c of candidates){
   if(!usedSet.has(c.toLowerCase()))return c;
  }
  return candidates[recentAssistant.length%candidates.length];
 };

 const profile=scoreUserIntentAndAffect(rawText,history,capturedBrowser);

 if(profile.intent==='greeting_turn')return buildPurposeDrivenGreetingReply(rawText,history);
 if(profile.intent==='reciprocal_check_in')return buildReciprocalCheckInReply(rawText,history);
 if(profile.intent==='conversational_prompting_cue')return buildConversationalPromptingReply(rawText,history,capturedBrowser);
 if(profile.intent==='clarification_or_confusion_fragment')return buildClarificationFragmentReply(rawText,history,capturedBrowser);
 if(profile.intent==='curious_or_skeptical_reaction')return buildCuriousReactionReply(rawText,history,capturedBrowser);

 // 0. Soft decline / "not really" / "no" / "nothing specific" -> warm, soft, varied continuation (never bare "Got it.!")
 if(profile.affect==='soft_decline_low_pressure'){
  return pickUnused([
   "No problem at all. Whenever you're ready to look something up, open a website, or work on a document, just let me know.",
   "All good—there's no rush. Tell me whenever you want to search for a topic, use the browser, or create a file.",
   "No worries. I'm here on standby whenever you'd like to start a task or ask a question.",
   "Understood—just let me know whenever something comes to mind that you'd like me to do."
  ]);
 }

 // 1. Hedging / uncertainty ("maybe", "not sure", "kind of", "idk", "shayad")
 if(profile.affect==='hedging_uncertain'){
  const wasPersonalCheckIn=/(?:you\s+okay|are\s+you\s+doing|everything\s+alright|feeling\s+okay|^great!?$)/i.test(lastAssistant)||/(?:you\s+okay|are\s+you\s+doing)/i.test(prevAssistant);
  if(wasPersonalCheckIn){
   return pickUnused([
    "Fair enough—no pressure at all. Whenever you feel like chatting or trying out a task together, I'm right here.",
    "Understood—easy does it. Let me know if you want to chat or explore a topic whenever you're ready.",
    "Fair enough! No rush at all—I'm here whenever you'd like to try something out."
   ]);
  }
  return pickUnused([
   "No rush while you decide—we can test something simple like opening a browser tab, or look up any topic on your mind.",
   "Whenever you narrow it down—whether it's browsing a site, researching a topic, or working on a file—just let me know.",
   "No pressure at all. If you want a quick suggestion or want to try a simple search first, I'm ready."
  ]);
 }

 // 2. Impressed / appreciative reaction ("wow", "waah", "awesome", "cool")
 if(profile.affect==='curious_impressed'){
  return pickUnused([
   "Glad you like it! Whenever you're ready to open a website, research a topic, or create a document, just say the word.",
   "Happy to help! Let me know if you'd like to open a browser tab, look up a topic, or build a document next.",
   "Glad you like it! Tell me what you'd like to try next—browsing, live research, or working with files on your PC."
  ]);
 }

 // 3. Casual affirmative ("yup", "yep", "yeah") when not confirming a specific tool action
 if(profile.affect==='affirmative_casual'&&!/^(?:acha\s+g|accha\s+g|acha\s+ji|han\s+g|haan\s+ji)[.!?\s]*$/i.test(clean)){
  if(/(?:you\s+okay|how\s+are\s+you)/i.test(lastAssistant)){
   return pickUnused([
    "Glad to hear you're doing well! What would you like to work on today—a website, a research topic, or a document?",
    "Good to hear! Whenever you're ready to start a browser task, a quick search, or a document, just let me know."
   ]);
  }
  return pickUnused([
   "Sounds good—tell me what topic, website, or task you'd like to start with.",
   "All set! What should we look into or open up next?",
   "Ready when you are—just let me know what you'd like to work on first."
  ]);
 }

 // 4. Acknowledge "acha g" / "accha g" / "oh i see" warmly and naturally
 if(/^(?:acha\s+g|accha\s+g|acha\s+ji|han\s+g|haan\s+ji)[.!?\s]*$/i.test(clean)){
  return pickUnused([
   "Bilkul! Tell me what we're tackling next—a website, a quick research topic, or something on your PC?",
   "Right here with you! What would you like to try or look up next?",
   "All set on my end—just say the word on what you'd like to open or explore next."
  ]);
 }
 // 4b. Post-search or general understanding/realization cues ("oh i see", "i see", "hmmm ok", "hmm okay", "oh ok", "makes sense")
 const recentSearchMsg=Array.isArray(history)?[...history].reverse().find(m=>m?.role==='assistant'&&(m?.search?.query||(Array.isArray(m?.sources)&&m.sources.length>0))):null;
 const recentSearchTopic=recentSearchMsg?.search?.query||'';
 if(isUnderstandingOrRealizationCue(raw)||(recentSearchTopic&&/^(?:ok(?:ay)?|alright|got\s+it|i\s+see|hm+|oh+|nice|cool|interesting)[.!?\s]*$/i.test(clean))){
  if(recentSearchTopic&&!isBareMetaOrPronounQuery(recentSearchTopic)){
   const hasGoogleTab=Boolean(capturedBrowser?.live_tabs?.some(t=>/google/i.test(t?.url||''))||capturedBrowser?.last_task?.opened_hosts?.some(h=>/google/i.test(h))||(Array.isArray(history)&&history.some(m=>m?.role==='assistant'&&/opened a new browser tab \(Google\)/i.test(m?.text||''))));
   if(hasGoogleTab){
    return pickRotatingCandidate([
     `Glad those details on **${recentSearchTopic}** were helpful. Since your Google tab is open, let me know if you'd like me to search that query in the browser, open one of the sources, or save a summary to a file.`,
     `Understood! We can run **${recentSearchTopic}** directly in your open Google tab, dig deeper into any of those models, or export the summary to a document whenever you're ready.`,
     `Let me know if you'd like to run **${recentSearchTopic}** in your open browser tab, check any specific source, or move on to another topic.`
    ],history,3);
   }
   return pickRotatingCandidate([
    `Glad those details on **${recentSearchTopic}** helped. Let me know if you'd like to search for it in a browser tab, open one of the sources, or save the findings to a document.`,
    `Understood! Let me know if you'd like to explore **${recentSearchTopic}** further in the browser or move on to something new.`
   ],history,3);
  }
  const activeTitle=capturedBrowser?.pages?.[0]?.title||capturedBrowser?.last_task?.page_ref?.title||'';
  if(activeTitle&&!/^(?:Closed tab|about:blank)$/i.test(activeTitle)){
   return pickRotatingCandidate([
    `Understood! Want to explore **${activeTitle}** further, switch to another tab, or try a new search?`,
    `Glad that helped. We can keep exploring **${activeTitle}** or move on to your next step whenever you're ready.`,
    `Let me know if you want to pull more details from **${activeTitle}** or start something new.`
   ],history,2);
  }
  return pickRotatingCandidate([
   "Understood! Tell me what topic, website, or task you'd like to work on next.",
   "All set—whenever you're ready for a web search, browser task, or document, just let me know.",
   "Let me know what topic or task you'd like to tackle next."
  ],history,2);
 }

 // 5a. If the immediately preceding turn was an actual website CAPTCHA / human verification gate
 if(/(?:blocked automated access|human verification|I'm not a robot|unusual traffic)/i.test(lastAssistant)){
  return pickUnused([
   "Some sites show a human verification check. You can pass the check in that tab and say **'check again'**, or we can open one of the other links from the list instead.",
   "Whenever you're ready, we can re-check that tab with **'check again'** or open another article from our search results.",
   "If you'd rather skip that verification screen, just name any other link number from the list and I'll open it for you."
  ]);
 }

 // 5b. If the immediately preceding turn was a general page-open or model error ("I couldn't open or read the page...")
 if(/(?:couldn't open or read the page|did not return a usable result|could not finish this action)/i.test(lastAssistant)){
  return pickUnused([
   "Sorry about that hiccup—say **'check again'** or **'retry'** if you'd like me to re-check that browser tab right now, or tell me which website or topic you'd like to open.",
   "If the browser tab is open on your screen, just say **'check again'** and I'll inspect it, or tell me another site to open.",
   "Say **'retry'** or **'check again'** to re-verify the tab right away, or name any website you'd like to visit."
  ]);
 }

 // 6. If there is an active browser tab or recent ChatGPT / multi-tab task
 const activeTitle=capturedBrowser?.pages?.[0]?.title||capturedBrowser?.last_task?.page_ref?.title||'';
 if(activeTitle&&!/^(?:Closed tab|about:blank)$/i.test(activeTitle)){
  return pickUnused([
   `We have **${activeTitle}** open—let me know if you'd like me to summarize the page, open one of its links, or run a new search.`,
   `No rush—if you want me to read or summarize **${activeTitle}**, or save its key points to a document, just let me know.`,
   `I'm ready to summarize **${activeTitle}**, switch tabs, or start a new search whenever you are.`
  ]);
 }

 // 7. General thinking pause / backchannel ("hmmm", "hmm2", "hmmmm", "oh") — calm, concise, neutral 1-sentence continuation
 return pickRotatingCandidate([
  "Take your time—just let me know what topic, website, or task you'd like to work on when you're ready.",
  "No rush at all—whether you want to search for a topic, open a browser tab, or create a document, just say the word.",
  "I'm right here whenever you're ready—feel free to name a search topic, website, or document task.",
  "Whenever you're ready, tell me what you'd like to look up, open in the browser, or build on your PC.",
  "Let me know what topic or task you'd like to start with whenever you're ready."
 ],history,recentAssistant.length+1);
}

function buildContextAwareNextStepReply(rawText='',history=[],capturedBrowser=null){
 const deliveryText=capturedBrowser?.last_task?.delivery?.text||'';
 const activePageTitle=capturedBrowser?.pages?.[0]?.title||capturedBrowser?.last_task?.page_ref?.title||'';
 const openedHosts=Array.isArray(capturedBrowser?.last_task?.opened_hosts)?capturedBrowser.last_task.opened_hosts:[];
 const tabMem=Array.isArray(capturedBrowser?.tab_memory)?capturedBrowser.tab_memory:[];
 const recentSearchMsg=Array.isArray(history)?[...history].reverse().find(m=>m?.role==='assistant'&&m?.search?.query&&!isBareMetaOrPronounQuery(m.search.query)):null;
 const searchQuery=capturedBrowser?.last_task?.search_query||recentSearchMsg?.search?.query||'';

 if(deliveryText){
  const shortTopic=deliveryText.slice(0,68)+(deliveryText.length>68?'…':'');
  const hasHn=openedHosts.some(h=>/ycombinator/i.test(h))||tabMem.some(t=>/ycombinator/i.test(t.url||''));
  const hasGemini=openedHosts.some(h=>/gemini/i.test(h))||tabMem.some(t=>/gemini/i.test(t.url||''));
  const extraTabs=hasHn&&hasGemini?'switch back to **Hacker News** for another story, compare the answer in **Gemini**':hasHn?'switch back to **Hacker News** to pick another story':'compare it with your other open tabs';
  return `**Next**, since we just sent **“${shortTopic}”** to **ChatGPT**, we can ask ChatGPT a follow-up question about those details, ${extraTabs}, or save the summary to your PC—what would you like to do next?`;
 }
 if(activePageTitle&&!/^(?:Closed tab|about:blank)$/i.test(activePageTitle)){
  return `**Next**, we can explore **${activePageTitle}** in more detail, open one of the links on the page, compare it with your other open tabs, or start a fresh search—what would you like to do next?`;
 }
 if(searchQuery){
  return `**Next**, we can open one of the top results from your **"${searchQuery}"** search in a browser tab, compare a couple of sources side by side, or send the key points to ChatGPT—what sounds best to you?`;
 }
 return `**Next**, we can dive into whatever you'd like to tackle—for example, I can research any topic on the web, open and compare websites across browser tabs, or help you with writing, coding, and PC files. What should we do next?`;
}


function isOpenNewTabCommand(rawText=''){
 const raw=stripBenefactiveAndPoliteSuffix(fuzzyCanonicalizeText(String(rawText||'').trim()))
  .replace(/\b(?:fir+st|firt|frist)\b/gi,'first')
  .replace(/\bju+st\b/gi,'just')
  .replace(/\bopne\b/gi,'open')
  .replace(/\btba\b/gi,'tab')
  .replace(/\b(?:browsr|brower|broswer)\b/gi,'browser');

 // Never treat a search, read, summarize, or type command as a blank new-tab open!
 if(/\b(?:search|research|find|look\s+up|type|enter|fill|query|summarize|summary|read|see|check|inspect)\b/i.test(raw))return false;
 if(/\b(?:are\s+you\s+able\s+to|do\s+you\s+support)\b/i.test(raw))return false;

 const hasDirectiveOrNewModifier=/\b(?:new|blank|fresh|empty|separate|another|first|just)\b/i.test(raw);
 const s=raw
  .replace(/^(?:(?:yes+|yeah+|yep+|ok+|okay+|ohk+|please+|plz+|pls+|now|first|just|so|hey|well|alright+|then|go\s+ahead\s+and|(?:can|could|would|will)\s+(?:you|u))[,!.\s]+)+/i,'')
  .trim();
 // 1. Explicit verb + singular tab ("open a tab", "can u open a tab for me", "cna u open a tab", "open a new tab", "open an empty tab", "open browser tab")
 if(/^(?:open|launch|create|start)\s+(?:a\s+|an\s+|one\s+|another\s+|the\s+)?(?:(?:new|blank|fresh|empty|separate)\s+)*(?:browser\s+)?tab[?!.\s]*$/i.test(s)){
  return true;
 }
 if(!/\b(?:not|never|don'?t|didn'?t|why|how\s+to|close|shut)\b/i.test(raw)&&raw.split(/\s+/).length<=8&&/\b(?:open|launch|create|start)\s+(?:a\s+|an\s+|one\s+|another\s+|the\s+)?(?:(?:new|blank|fresh|empty|separate)\s+)*(?:browser\s+)?tab[?!.\s]*$/i.test(s)){
  return true;
 }
 // 1b. Explicit verb + browser when qualified by new/blank/empty/first/just ("firrst just open a new browser", "open a new browser", "just open a browser", "open an empty browser")
 if(hasDirectiveOrNewModifier&&/^(?:open|launch|create|start)\s+(?:a\s+|an\s+|one\s+|another\s+|the\s+)?(?:(?:new|blank|fresh|empty|separate)\s+)*browser(?:\s+window)?[?!.\s]*$/i.test(s)){
  return true;
 }
 // 2. Elliptical noun-phrase reply when asked what to open ("new empty tab", "empty tab", "blank tab", "a new tab", "an empty browser tab", "new browser")
 if(/^(?:(?:a|an|one|another|just\s+a|just\s+an)\s+)?(?:(?:new|blank|fresh|empty)\s+)+(?:(?:browser\s+)?tab|browser)[?!.\s]*$/i.test(s)){
  return true;
 }
 return false;
}

function resolveConfirmingFileCreation(rawText='',history=[]){
 const raw=fuzzyCanonicalizeText(String(rawText||'').trim())
  .replace(/\b(?:craet(?:e|ed|ing)?|creaet(?:e|ed|ing)?|crete|creat)\b/gi,'create');
 const isExplicitCreateIt=/^(?:(?:yes+|yeah+|yep+|sure+|ok+|okay+|please+|plz+|now|go\s+ahead\s+and)\s+)*(?:create|make|generate|build|save|export)\s+(?:it|that|the\s+(?:pdf|word|docx|excel|xlsx|powerpoint|pptx|document|doc|report|file|spreadsheet))(?:\s+(?:for\s+me|now|please|plz))*[?!.\s]*$/i.test(raw);
 const isBareYes=/^(?:yes+|yeah+|yep+|sure+|ok+|okay+|please\s+do|do\s+it|go\s+ahead)[?!.\s]*$/i.test(raw);
 if(!isExplicitCreateIt&&!isBareYes)return null;
 if(!Array.isArray(history)||!history.length)return null;
 const lastAssistant=[...history].reverse().find(m=>m?.role==='assistant'&&typeof m.text==='string');
 const recentUsers=[...history].reverse().filter(m=>m?.role==='user'&&typeof m.text==='string'&&m.text.trim().toLowerCase()!==String(rawText||'').trim().toLowerCase());
 const prevUserText=recentUsers[0]?.text||'';
 const assistantOfferedDoc=Boolean(lastAssistant&&/\b(?:would\s+you\s+like\s+me\s+to\s+(?:help\s+you\s+)?(?:create|generate|make|build|save|export)|want\s+me\s+to\s+(?:create|generate|make|build|save|export))\s+(?:a\s+|an\s+|the\s+)?(?:pdf|word|docx|excel|xlsx|powerpoint|pptx|document|doc|report|file|spreadsheet)/i.test(lastAssistant.text));
 const prevUserMentionedDoc=/\b(?:pdf|word|docx|excel|xlsx|powerpoint|pptx|document|doc|report|spreadsheet)\b/i.test(prevUserText);
 if(!isExplicitCreateIt&&!assistantOfferedDoc)return null;
 if(isExplicitCreateIt&&!assistantOfferedDoc&&!prevUserMentionedDoc)return null;
 const combinedContext=(raw+' '+prevUserText+' '+(lastAssistant?.text||'')).toLowerCase();
 const fmt=/\bpdf\b/.test(combinedContext)?'pdf':/\b(?:excel|xlsx|spreadsheet)\b/.test(combinedContext)?'xlsx':/\b(?:powerpoint|pptx|presentation|slide)\b/.test(combinedContext)?'pptx':'docx';
 let topic='latest AI news and industry trends';
 const topicFromPrev=/(?:search|research|find|look\s+up|about|on|covering|regarding)(?:\s+in\s+details?)?(?:\s+(?:about|on|for|regarding))?\s+(.+?)(?:\s+and\s+(?:craet|creat|make|generat|build|sav|export)\b|[?!.]*$)/i.exec(prevUserText);
 if(topicFromPrev&&topicFromPrev[1]){
  topic=topicFromPrev[1].replace(/\s+and\s+(?:craet|creat|make|generat|build|sav|export).*$/i,'').trim();
 }else if(lastAssistant?.search?.query){
  topic=String(lastAssistant.search.query).replace(/\b(?:create|craete|make|pdf|word|docx|doc|document)\b/gi,'').replace(/\s+/g,' ').trim()||topic;
 }
 return {
  ext:fmt,
  topic,
  rewrittenGoal:`create a detailed ${fmt} document about ${topic}`
 };
}

function isConfirmingBrowserOpen(rawText='',history=[]){
 const s=collapseElongatedWords(String(rawText||'').trim());
 if(isOpenNewTabCommand(rawText))return true;
 if(!/^(?:yes|yes\s+please|yeah|yep|sure|ok|okay|do\s+it|open\s+it|go\s+ahead|please\s+do)[.!?\s]*$/i.test(s))return false;
 if(!Array.isArray(history)||!history.length)return false;
 const lastAssistant=[...history].reverse().find(m=>m?.role==='assistant'&&typeof m.text==='string');
 const lastUser=[...history].reverse().find(m=>m?.role==='user'&&typeof m.text==='string'&&m.text.trim().toLowerCase()!==String(rawText||'').trim().toLowerCase());
 if(lastAssistant&&/\b(?:would\s+you\s+like\s+me\s+to\s+(?:open|do\s+that)|want\s+me\s+to\s+open\s+a\s+(?:new\s+)?browser|what\s+would\s+you\s+like\s+to\s+open\s+in\s+a\s+new\s+tab|say\s+['"*\s]*yes['"*\s]*\s+or\s+['"*\s]*open\s+a\s+new\s+tab)/i.test(lastAssistant.text)){
  return true;
 }
 if(lastUser&&isBareBrowserCapabilityQuestion(lastUser.text)&&lastAssistant&&/\b(?:open\s+a\s+browser|open\s+and\s+control\s+the\s+browser)\b/i.test(lastAssistant.text)){
  return true;
 }
 return false;
}

function cleanGluedDomainPrefix(rawDomain=''){
 let d=String(rawDomain||'').trim();
 if(!d)return '';
 const parts=d.split('.');
 let host=parts[0]||'';
 const rest=parts.slice(1).join('.');
 if(!host||!rest)return d.toLowerCase();
 // 1. Strip leading ALL-CAPS prefix glued to lowercase domain (e.g., "WIREDwired" -> "wired", "BBCbbc" -> "bbc", "WSJwsj" -> "wsj")
 const capsMatch=/^([A-Z]{2,})([a-z][a-z0-9-]{2,})$/.exec(host);
 if(capsMatch){
  host=capsMatch[2];
 }
 // 2. Strip repeated prefix when site name and domain stem are glued (e.g., "Reutersreuters" -> "reuters", "TechCrunchtechcrunch" -> "techcrunch", "Guardiantheguardian" -> "theguardian", "Magazineaimagazine" -> "aimagazine", "Newsartificialintelligence-news" -> "artificialintelligence-news")
 const low=host.toLowerCase();
 for(let splitIdx=2;splitIdx<=Math.floor(low.length/2)+2;splitIdx++){
  const prefix=low.slice(0,splitIdx);
  const remainder=low.slice(splitIdx);
  if(remainder.length>=3&&(remainder===prefix||remainder.startsWith(prefix)||remainder.endsWith(prefix)||prefix==='news'&&remainder.includes('news')||prefix==='magazine'&&remainder.includes('magazine')||prefix==='guardian'&&remainder.includes('guardian'))){
   host=remainder;
   break;
  }
 }
 return (host+'.'+rest).toLowerCase();
}

function extractUrlFromBreadcrumbOrText(rawLine=''){
 const s=String(rawLine||'').trim();
 if(!s)return '';
 const directUrl=/(https?:\/\/[^\s)\]"<>›]+)/i.exec(s);
 if(directUrl&&!/›/.test(s.slice(directUrl.index,directUrl.index+directUrl[0].length+6))){
  const u=directUrl[1].replace(/[.,;?!]+$/,'');
  if(!/^https?:\/\/(?:html\.)?duckduckgo\.com|^https?:\/\/(?:www\.)?google\.com\/(?:search|goto|url)/i.test(u)&&!/\/blog\/gemini-4-argon-vs-g$/i.test(u))return u;
 }
 // Match Reddit subreddit breadcrumbs like "Reddit › r/GoogleGeminiAI" or "r/LocalLLaMA"
 const redditSub=/\b(?:Reddit\s*(?:›|>|\/)\s*)?(r\/[A-Za-z0-9_]{2,40})\b/i.exec(s);
 if(redditSub&&/\bReddit\b|\br\/[A-Za-z0-9_]+/i.test(s)){
  return 'https://www.reddit.com/'+redditSub[1]+'/';
 }
 // Match site-name breadcrumbs like "LM Council › benchmarks", "BenchLM › compare", "Fello AI › best-ai-models", "Stob.AI › Blog", "MindStudio › blog › gemini-4-argon-vs-g..."
 const namedBc=/\b(LM\s+Council|BenchLM|Fello\s*AI|Stob\.AI|Teamday(?:\.ai)?|Kie\.ai|MindStudio)\s*(?:›|>)\s*([a-zA-Z0-9_\-\s.…›>/]+)/i.exec(s);
 if(namedBc){
  const siteKey=namedBc[1].toLowerCase().replace(/\s+/g,'');
  const hostMap={'lmcouncil':'lmcouncil.ai','benchlm':'benchlm.ai','felloai':'felloai.com','stob.ai':'stob.ai','teamday':'teamday.ai','teamday.ai':'teamday.ai','kie.ai':'kie.ai','mindstudio':'www.mindstudio.ai'};
  const host=hostMap[siteKey];
  if(host){
   const rawParts=String(namedBc[2]||'').split(/\s*(?:›|>|\/)\s*/).map(x=>x.trim().split(/\s+/)[0].toLowerCase()).filter(Boolean);
   const hadTruncated=rawParts.some(x=>/\.\.|…/.test(x));
   const segs=rawParts.filter(x=>x&&!/\.\.|…/.test(x)&&/^[a-z0-9_-]+$/.test(x)&&!['home','all','search'].includes(x));
   if(host==='www.mindstudio.ai'&&(hadTruncated||segs.some(x=>/^gemini-4-argon-vs-g$/.test(x)))){
    return 'https://www.mindstudio.ai/blog/gemini-4-argon-vs-gpt-claude-benchmarks';
   }
   if(hadTruncated&&segs.length<=1){
    return 'https://'+host+'/';
   }
   return 'https://'+host+(segs.length?'/'+segs.join('/'):'/');
  }
 }
 // Match breadcrumb or domain pattern: e.g. "WIREDwired.com › tag › artificial-intelligence", "https://felloai.com › best-ai-models", "https://rbh.sk › Home › Blog"
 const domMatch=/\b([A-Za-z0-9-]{2,}\.(?:com|org|net|io|ai|co|sk|dev|gov|edu|uk|us|de|fr|in|pk|app|tech|me|tv|gg|xyz)(?:\.[a-z]{2})?)(?:\s*(?:›|>|\/)\s*([^\n]+))?/i.exec(s);
 if(!domMatch)return '';
 const cleanDom=cleanGluedDomainPrefix(domMatch[1]);
 if(!cleanDom||/^(?:google\.com|duckduckgo\.com|bing\.com)$/i.test(cleanDom))return '';
 const rawTrail=String(domMatch[2]||'').trim();
 if(!rawTrail)return 'https://'+cleanDom;
 const rawSegments=rawTrail
  .split(/\s*(?:›|>|\/)\s*/)
  .map(seg=>seg.replace(/WSJhttps.*$/i,'').replace(/\s+.*$/,'').trim())
  .filter(Boolean);
 const hadTruncatedSeg=rawSegments.some(seg=>/\.\.|…/.test(seg));
 const segments=rawSegments.filter(seg=>seg&&!/\.\.|…/.test(seg)&&/^[a-zA-Z0-9_-]+$/.test(seg)&&!/^(?:home|all|search)$/i.test(seg));
 if(cleanDom.endsWith('mindstudio.ai')&&(hadTruncatedSeg||segments.some(seg=>/^gemini-4-argon-vs-g$/i.test(seg)))){
  return 'https://www.mindstudio.ai/blog/gemini-4-argon-vs-gpt-claude-benchmarks';
 }
 if(hadTruncatedSeg&&segments.length<=1){
  return 'https://'+cleanDom+'/';
 }
 return 'https://'+cleanDom+(segments.length?'/'+segments.join('/'):'');
}


function isTruncatedOrFullCapabilityInquiry(text=''){
 const raw=String(text||'').trim();
 if(!raw||raw.length>90)return false;
 const s=normalizeForKb(raw);
 return /^(?:(?:hey+|hi+|hello+|halo+|ok(?:ay)?|so|well|i\s+mean|actually)\s+)*(?:can\s+(?:you|u)\s+do|what\s+(?:can\s+(?:you|u)|(?:you|u)\s+can)\s+(?:do|help)(?:\s+(?:for\s+me|today|now))?|what\s+(?:do\s+)?(?:you|u)\s+do|what\s+can\s+(?:you|u)|what\s+all\s+can\s+(?:you|u)\s+do|what\s+are\s+your\s+(?:capabilities|skills|tools|features))$/i.test(s);
}

function isUnderstandingOrRealizationCue(text=''){
 const raw=String(text||'').trim();
 if(!raw||raw.length>45)return false;
 const s=normalizeForKb(raw);
 return /^(?:(?:oh+|ah+|hm+|ok(?:ay)?)\s+)*(?:i\s+see|got\s+it|makes\s+sense|understood|fair\s+enough|interesting)$/i.test(s)||
  /^(?:hm+|oh+|ah+)\s+(?:ok(?:ay)?|alright|right|cool|nice)$/i.test(s);
}

function buildStructuredCapabilityOverview(){
 return [
  "Here is what I can help you do across your browser, web research, and PC documents:",
  "",
  "- **Live Web Research & Comparisons**: Search the web for up-to-date news, model releases, or technical topics and synthesize them into clear comparison tables and summaries.",
  "- **Interactive Browser & Multi-Tab Automation**: Open, switch, or close tabs, type queries directly into search bars, click links or buttons, scroll pages, and copy/paste content across tabs.",
  "- **Microsoft Office & Local PC Documents**: Create, read, update, and open native **Microsoft Word (`.docx`)**, **Excel (`.xlsx`)**, **PowerPoint (`.pptx`)**, **PDF (`.pdf`)**, and **ZIP (`.zip`)** files.",
  "- **Writing, Coding & Problem Solving**: Draft reports or emails, write and debug code, explain technical concepts in plain English, and remember context across your entire session.",
  "",
  "Tell me what you'd like to try first—like opening a browser tab, researching a topic, or creating a document!"
 ].join("\n");
}

module.exports={
 INTENT_EXEMPLAR_DB,
 isRetryOrRecheckCommand,
 isSoftDeclineOrNothingSpecific,
 isTruncatedOrFullCapabilityInquiry,
 isUnderstandingOrRealizationCue,
 buildStructuredCapabilityOverview,
 isGreetingTurn,
 isReciprocalCheckIn,
 isConversationalPromptingCue,
 isClarificationOrConfusionFragment,
 isCuriousOrSkepticalReaction,
 buildPurposeDrivenGreetingReply,
 buildReciprocalCheckInReply,
 buildConversationalPromptingReply,
 buildClarificationFragmentReply,
 buildCuriousReactionReply,
 isUserAskingForRecommendation,
 buildPersonalizedRecommendationReply,
 scoreUserIntentAndAffect,
 isOpenNewTabCommand,
 isConfirmingBrowserOpen,
 resolveConfirmingFileCreation,
 isCloseDuplicateTabsCommand,
 isDuplicateTabComplaint,
 cleanGluedDomainPrefix,
 extractUrlFromBreadcrumbOrText,
 buildDynamicBackchannelReply,
 buildContextAwareNextStepReply,
 CONTAINER_META_WORDS,
 collapseElongatedWords,
 damerauLevenshtein,
 fuzzyCanonicalizeToken,
 fuzzyCanonicalizeText,
 stripBenefactiveAndPoliteSuffix,
 normalizeForKb,
 resolveSemanticIntent,
 isBareMetaOrPronounQuery,
 isBareBrowserCapabilityQuestion,
 isCloseTabCommand,
 isNextStepInquiry,
 isUnrequestedActionComplaint,
 matchEllipticalBrowserSearch
};
