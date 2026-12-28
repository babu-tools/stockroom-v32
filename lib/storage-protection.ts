// Persistence belongs to the browser's origin, not the inventory or its backup.
// Never store a permission result in the data it is intended to protect.
export type ProtectionState="checking"|"protected"|"unprotected"|"requesting"|"declined"|"unsupported"|"unknown"|"failed";
type Manager=Partial<Pick<StorageManager,"persisted"|"persist">>;

export function createStorageProtection(
  notify:(state:ProtectionState)=>void,
  storage:()=>Manager|undefined=()=>globalThis.navigator?.storage
){
  let state:ProtectionState="checking";
  let generation=0,attempted=false;
  const show=(next:ProtectionState)=>{
    if(next!==state){state=next;notify(next)}
  };

  async function check(){
    if(state==="requesting")return;
    const id=++generation;
    try{
      const manager=storage();
      if(typeof manager?.persisted!=="function"){
        show(typeof manager?.persist==="function"?"unknown":"unsupported");
        return;
      }
      const granted=await manager.persisted();
      if(id!==generation)return;
      if(granted===true)show("protected");
      else if(typeof manager.persist!=="function")show("unsupported");
      else if(granted!==false)show("unknown");
      else if(state!=="declined"&&state!=="failed")show("unprotected");
    }catch{
      if(id===generation)show("unknown");
    }
  }

  async function request(){
    if(state==="requesting"||state==="protected"||state==="unsupported")return;
    // A slower read started before this tap cannot overwrite the result.
    ++generation;
    attempted=true;
    try{
      const manager=storage();
      if(typeof manager?.persist!=="function"){show("unsupported");return}
      show("requesting");
      const granted=await manager.persist();
      show(granted===true?"protected":granted===false?"declined":"failed");
    }catch{
      show("failed");
    }
  }

  // Keep user activation for browsers that need it. The inventory transaction
  // never waits for permission; a second attempt needs an explicit tap.
  function onSave(){if(!attempted)void request()}
  return {check,request,onSave};
}
