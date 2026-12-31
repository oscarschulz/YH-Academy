'use strict';
// Google Play Orders API, GET only. Finance proof is separate from RevenueCat
// entitlement proof. No private order fields are returned or persisted here.
const PACKAGE='com.younghustlersuniverse.app';
const ORDER=/^GPA\.\d{4}-\d{4}-\d{4}-\d{5}(?:\.\.\d+)?$/;
const reject=code=>({ok:false,code});
function money(v){
 if(!v||typeof v.currencyCode!=='string'||!/^[A-Z]{3}$/.test(v.currencyCode)||!/^\d{1,12}$/.test(String(v.units??'0'))||!Number.isInteger(v.nanos??0)||(v.nanos??0)<0||(v.nanos??0)>=1e9)return null;
 const value=BigInt(v.units??0)*1000000000n+BigInt(v.nanos??0);
 return {currency:v.currencyCode,value};
}
const decimal=v=>String(v/1000000000n)+'.'+String(v%1000000000n).padStart(9,'0');
const time=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
function verifyOrderForEnvironment({order,proof,now=Date.now()},expectedSandbox){
 if(proof?.isSandbox!==expectedSandbox||proof?.provider!=='google_play'||!ORDER.test(proof?.providerPaymentId??''))return reject('receipt_unverified');
 if(!order||order.orderId!==proof.providerPaymentId||!Array.isArray(order.lineItems)||order.lineItems.length!==1)return reject('order_mismatch');
 const item=order.lineItems[0];
 if(!['academy','federation'].includes(proof.division)||!['monthly','lifetime'].includes(proof.billingPlan)||proof.productIdentifier!=='com.younghustlersuniverse.'+(proof.division==='academy'?'yha':'yhf')+'.'+proof.billingPlan||item?.productId!==proof.productIdentifier)return reject('catalog_mismatch');
 if(proof.billingPlan==='monthly'&&(item.subscriptionDetails?.basePlanId!=='monthly'||item.oneTimePurchaseDetails))return reject('base_plan_mismatch');
 if(proof.billingPlan==='lifetime'&&(!item.oneTimePurchaseDetails||item.oneTimePurchaseDetails.quantity!==1||item.oneTimePurchaseDetails.rentalDetails||item.subscriptionDetails))return reject('one_time_mismatch');
 if(!['PROCESSED','PARTIALLY_REFUNDED','REFUNDED'].includes(order.state))return reject('payment_not_final');
 const gross=money(order.total),line=money(item.total);
 if(!gross||!line||line.currency!==gross.currency||line.value!==gross.value)return reject('amount_mismatch');
 const paidAt=order.orderHistory?.processedEvent?.eventTime;
 if(!time(paidAt)||Date.parse(paidAt)>now||!time(order.lastEventTime)||Date.parse(order.lastEventTime)<Date.parse(paidAt)||Date.parse(order.lastEventTime)>now)return reject('invalid_order_time');
 let refund=0n;
 const partial=order.orderHistory?.partialRefundEvents??[];
 if(!Array.isArray(partial))return reject('refund_history_invalid');
 if(order.state==='REFUNDED'){
  const event=order.orderHistory?.refundEvent;
  const one=money(event?.refundDetails?.total);
  if(!time(event?.eventTime)||Date.parse(event.eventTime)<Date.parse(paidAt)||Date.parse(event.eventTime)>now||!one||one.currency!==gross.currency)return reject('refund_unverified');
  refund=gross.value; // full refunded state, not inferred from subscription expiration
 }else{
  if(order.orderHistory?.refundEvent)return reject('refund_state_mismatch');
  for(const event of partial){
   if(event?.state==='PENDING')continue;
   const one=money(event?.refundDetails?.total);
   if(event?.state!=='PROCESSED_SUCCESSFULLY'||!time(event.processTime)||Date.parse(event.processTime)<Date.parse(paidAt)||Date.parse(event.processTime)>now||!one||one.currency!==gross.currency)return reject('refund_unverified');
   refund+=one.value;
  }
  if(refund>gross.value||(order.state==='PARTIALLY_REFUNDED'&&(refund<=0n||refund>=gross.value))||(order.state==='PROCESSED'&&refund!==0n))return reject('refund_state_mismatch');
 }
 return {ok:true,orderId:order.orderId,productIdentifier:item.productId,currency:gross.currency,grossAmount:decimal(gross.value),refundedAmount:decimal(refund),paymentStatus:order.state==='REFUNDED'?'refunded':'paid',paidAt:new Date(Date.parse(paidAt)).toISOString(),lastEventAt:new Date(Date.parse(order.lastEventTime)).toISOString()};
}
const verifyOrder=args=>verifyOrderForEnvironment(args,false);
const verifySandboxOrder=args=>verifyOrderForEnvironment(args,true);
async function fetchOrderForEnvironment({proof,accessToken,request=fetch,now=Date.now()},expectedSandbox){
 if(proof?.isSandbox!==expectedSandbox||proof?.provider!=='google_play'||!ORDER.test(proof?.providerPaymentId??'')||typeof accessToken!=='string'||!accessToken)return reject('order_lookup_disabled');
 try{
  const url='https://androidpublisher.googleapis.com/androidpublisher/v3/applications/'+PACKAGE+'/orders/'+encodeURIComponent(proof.providerPaymentId);
  const response=await request(url,{method:'GET',headers:{Authorization:'Bearer '+accessToken,Accept:'application/json'},redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!response.ok)return reject('order_lookup_unavailable');
  return verifyOrderForEnvironment({order:await response.json(),proof,now},expectedSandbox);
 }catch{return reject('order_lookup_unavailable');}
}
const fetchOrder=args=>fetchOrderForEnvironment(args,false);
function createOrderReaderForEnvironment(env,expectedSandbox){
 // Dedicated existing YHU Google service account only. Never accept credentials
 // from clients, never print key material, and do not use a fallback project.
 if(!env.YHU_GOOGLE_PLAY_ORDER_SERVICE_ACCOUNT_JSON)return undefined;
 let credentials;
 try{credentials=JSON.parse(env.YHU_GOOGLE_PLAY_ORDER_SERVICE_ACCOUNT_JSON);}catch{return undefined;}
 if(credentials.type!=='service_account'||credentials.project_id!=='yh-academy-76879'||credentials.client_email!=='yhu-play-billing@yh-academy-76879.iam.gserviceaccount.com'||typeof credentials.private_key!=='string')return undefined;
 return async proof=>{
  try{
   const {google}=require('googleapis');
   const auth=new google.auth.GoogleAuth({credentials,scopes:['https://www.googleapis.com/auth/androidpublisher']});
   const accessToken=await auth.getAccessToken();
   return fetchOrderForEnvironment({proof,accessToken},expectedSandbox);
  }catch{return reject('order_lookup_unavailable');}
 };
}
const createOrderReader=(env=process.env)=>createOrderReaderForEnvironment(env,false);
const createSandboxOrderReader=(env=process.env)=>createOrderReaderForEnvironment(env,true);
module.exports={verifyOrder,verifySandboxOrder,fetchOrder,createOrderReader,createSandboxOrderReader};
