// Basic lexical color for common teaching snippets. React renders every token as text.
const SUPPORTED=new Set(['js','javascript','jsx','ts','typescript','tsx','py','python','json','sql']);
const WORDS=new Set('const let var function return if else for while class new import from export default async await try catch throw def lambda pass elif except with as in is not and or None True False true false null undefined SELECT FROM WHERE JOIN ON INSERT INTO UPDATE DELETE CREATE TABLE INDEX VALUES AS AND OR NULL'.split(' '));
function codeTokens(code,language){
 if(!SUPPORTED.has(language)||code.length>60000)return [{text:code}];
 const re=/(\/\/[^\n]*|\/\*[\s\S]*?\*\/|\#[^\n]*|--[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b\d+(?:\.\d+)?\b|\b[A-Za-z_$][\w$]*\b)/g;
 const out=[];let end=0;for(const m of code.matchAll(re)){if(m.index>end)out.push({text:code.slice(end,m.index)});const text=m[0];const kind=/^(\/\/|\/\*|#|--)/.test(text)?'comment':/^["'`]/.test(text)?'string':/^\d/.test(text)?'number':WORDS.has(text)?'keyword':null;out.push({text,kind});end=m.index+text.length;}if(end<code.length)out.push({text:code.slice(end)});return out;
}
module.exports={codeTokens};
