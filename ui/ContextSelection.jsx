import React from 'react';
export default function ContextSelection({selection}){
 if(!selection?.applied)return null;
 return <p className="settings-help" role="status">To fit the application context budget, {selection.removed_assistant_messages} lower-priority assistant messages and {selection.removed_user_messages} lower-priority user messages were omitted from this request. Current instructions and protected context remain intact. Saved source history was not deleted or rewritten. Omitted details may need clarification.</p>;
}
