function outcome(result,turn){
 if(!result?.message||!['completed','blocked','uncertain','partial','failed'].includes(result.interaction_state||result.status))return null;
 return {message:result.message,turn,spoken:false,retried:false};
}
function needsFollowup(pending,turn,toolsPending){return !!pending&&pending.turn===turn&&!pending.spoken&&!pending.retried&&!toolsPending;}
module.exports={outcome,needsFollowup};
