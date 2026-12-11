'use strict';
const { yhuSupabaseAdmin } = require('../config/supabaseAdmin');
const { UNIVERSE_REFERRAL_COMMISSION_RATE_PERCENT } = require('../backend/services/yhuReferralPolicy');
const clip = (value, max) => typeof value === 'string' && value.trim().length <= max ? value.trim() : '';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function parseAmountMinor(value) {
    if (typeof value !== 'string' || !/^\d{1,7}(?:\.\d{1,2})?$/.test(value)) return 0;
    const [d,c=''] = value.split('.');
    const minor = Number(d)*100 + Number(c.padEnd(2,'0'));
    return minor > 0 && minor <= 100000000 ? minor : 0;
}

async function getReferralMoney(req,res) {
    res.set('Cache-Control','private, no-store');
    const uid = clip(req.user?.id,160);
    if (!uid) return res.sendStatus(401);
    try {
        const [balance,history] = await Promise.all([
            yhuSupabaseAdmin.rpc('yhu_referral_wallet_balance',{p_uid:uid}),
            yhuSupabaseAdmin.from('yhu_payment_ledger_records')
                .select('source_document_id,amount,currency,status,created_at_source')
                .eq('record_type','payout').eq('receiver_uid',uid).eq('source_feature','universe_referral_withdrawal')
                .order('created_at_source',{ascending:false}).order('id',{ascending:false}).limit(25)
        ]);
        if (balance.error || history.error || !balance.data) throw new Error('Referral wallet data unavailable.');
        return res.json({success:true,balance:balance.data,commissionRatePercent:UNIVERSE_REFERRAL_COMMISSION_RATE_PERCENT,
            withdrawals:history.data.map(row=>({id:row.source_document_id,amount:Number(row.amount),currency:row.currency,status:row.status,createdAt:row.created_at_source}))});
    } catch {
        return res.status(503).json({success:false,message:'Referral Money is temporarily unavailable.'});
    }
}

async function requestReferralWithdrawal(req,res) {
    res.set('Cache-Control','private, no-store');
    const uid = clip(req.user?.id,160);
    if (!uid) return res.sendStatus(401);
    const body = req.body || {};
    const id = clip(body.requestId,36);
    const amount = parseAmountMinor(body.amount);
    const bankCountry = clip(body.bankCountry,80);
    const bankName = clip(body.bankName,120);
    const accountName = clip(body.accountName,120);
    const number = clip(body.accountNumber,40);
    if (!uuid.test(id) || !amount || bankCountry.length < 2 || bankName.length < 2 || accountName.length < 2 ||
        !/^[A-Za-z0-9 -]{4,40}$/.test(number) || !/[A-Za-z0-9]/.test(number)) {
        return res.status(400).json({success:false,message:'Enter a valid USD amount and bank account details.'});
    }
    try {
        const {data,error} = await yhuSupabaseAdmin.rpc('yhu_submit_referral_withdrawal',{
            p_uid:uid,p_request:id,p_amount_minor:amount,p_bank_country:bankCountry,p_bank_name:bankName,
            p_account_name:accountName,p_account_number:number
        });
        if (error || !data) throw new Error('Referral withdrawal unavailable.');
        if (data.error === 'insufficient_balance') return res.status(409).json({success:false,message:'This amount exceeds your available referral balance.'});
        if (data.error === 'request_conflict') return res.status(409).json({success:false,message:'This request was already used. Refresh Referral Money to check its status.'});
        if (data.error) return res.status(400).json({success:false,message:'Check your withdrawal details.'});
        return res.status(201).json({success:true,withdrawal:data});
    } catch {
        return res.status(503).json({success:false,message:'Could not confirm the request. Retry with the same details to avoid a duplicate.'});
    }
}

module.exports = { getReferralMoney, requestReferralWithdrawal, parseAmountMinor };
