'use strict';
// This file is dedicated to the isolated billing QA branch. Legacy Firebase
// credentials are neither loaded nor initialized. Module constructors may
// capture collection handles, but every read/write is rejected.
const {assertBillingQaPreview}=require('../backend/services/yhuBillingQaPreviewPreflight.cjs');
if(!assertBillingQaPreview())throw Error('QA-only backend');
const disabled=()=>{throw Object.assign(Error('Legacy Firebase is unavailable in billing QA'),{code:'qa_preview_only'})};
function reference(path){
  const child=(name)=>reference(path+'/'+String(name||''));
  return Object.freeze({path,id:path.split('/').pop(),collection:child,doc:child,
    where:()=>reference(path),orderBy:()=>reference(path),limit:()=>reference(path),select:()=>reference(path),
    startAfter:()=>reference(path),startAt:()=>reference(path),endAt:()=>reference(path),
    get:disabled,set:disabled,update:disabled,delete:disabled,add:disabled,onSnapshot:disabled});
}
const firestore=Object.freeze({collection:name=>reference(String(name)),doc:name=>reference(String(name)),
  runTransaction:disabled,batch:disabled,recursiveDelete:disabled,getAll:disabled});
module.exports={firestore,firebaseApp:null,collectionsFirebaseApp:null,collectionsFirestore:null};
