// Read the ordinal from the user's text. The planner never supplies this argument.
const units='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const ordinals='zeroth first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth'.split(' ');
const tens='twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const words='(?:'+[...units,...ordinals,...tens,...tens.map(s=>s.replace(/y$/,'ieth'))].join('|')+')';
const numbers=new RegExp('(?:#?\\d+(?:st|nd|rd|th)?\\b|\\b(?:'+tens.join('|')+')[ -](?:'+[...units.slice(1,10),...ordinals.slice(1,10)].join('|')+')\\b|\\b'+words+'\\b)','gi');
function value(token){
 if(/\d/.test(token))return parseInt(token.replace('#',''),10);
 const [a,b]=token.toLowerCase().split(/[ -]/);
 const decade=tens.indexOf(a.replace(/ieth$/,'y'));
 return decade>=0?(decade+2)*10+(b?Math.max(units.indexOf(b),ordinals.indexOf(b)):0):Math.max(units.indexOf(a),ordinals.indexOf(a));
}
function rankTokens(text){return String(text).match(numbers)||[];}
function rankIn(text){
 const tokens=rankTokens(text);
 if(tokens.length!==1)return null;
 const rank=value(tokens[0]);
 return rank>=1&&rank<=99999?{rank,token:tokens[0]}:null;
}
module.exports={rankIn,rankTokens};
