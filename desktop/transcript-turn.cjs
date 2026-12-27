// Provisional text is display data. Only an explicit end-of-turn boundary commits it.
class TranscriptTurn{
 constructor(id){this.id=id;this.text='';this.preview='';this.revision=0;this.committed=false;this.overflow=false;}
 update(text,{mode='delta',interim=false}={}){
  if(this.committed||typeof text!=='string'||!['delta','replace'].includes(mode))return false;
  if(interim){this.preview=text.slice(0,16000);return true;}
  const candidate=mode==='replace'?text:this.text+text;if(candidate.length>16000){this.overflow=true;return false;}this.text=candidate;this.preview=this.text;this.revision++;return true;
 }
 commit(){if(this.overflow||this.committed||!this.text.trim())return null;this.committed=true;return {id:this.id,revision:this.revision,text:this.text.trim()};}
}
module.exports={TranscriptTurn};
