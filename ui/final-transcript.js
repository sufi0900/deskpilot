// Presentation only. Recording never starts an ASR request or emits draft words.
export class FinalTranscript {
 constructor(onChange){this.onChange=onChange;}
 begin(){this.onChange({text:'',status:'listening',started:true});}
 finish(){this.onChange({text:'',status:'finalizing',started:true});}
 rejected(text,reason){this.onChange({text,status:'needs_repeat',reason,started:true});}
 submitted(text){this.onChange({text,status:'submitted',started:true});}
 cancel(){this.onChange(null);}
}
