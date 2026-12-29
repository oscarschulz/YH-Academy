'use strict';
// Dedicated YHU billing QA Preview branch; production server is unchanged on main.
require('dotenv').config();
const {createQaRuntime}=require('./backend/services/yhuBillingQaRuntime.cjs');
const express=require('express');
const app=express();
createQaRuntime({app});
module.exports=app;
if(require.main===module) app.listen(process.env.PORT||3000,()=>console.log('YHU billing QA preview ready'));
