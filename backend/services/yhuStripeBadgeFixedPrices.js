'use strict';

// Owner-approved live prices for new YHU Verified Badge purchases only.
// Do not use these live IDs in test-mode Stripe Checkout.
const BADGE_CATALOG_VERSION = 'fixed_v1';
const PLANS = Object.freeze({
    'academy:monthly': Object.freeze({
        division:'academy', billingPlan:'monthly', unitAmount:281,
        liveId:'price_1Uq2GIEq6ofpwbPFhUJAbkpQ', testEnv:'YHU_STRIPE_TEST_PRICE_YHA_MONTHLY'
    }),
    'academy:lifetime': Object.freeze({
        division:'academy', billingPlan:'lifetime', unitAmount:2812,
        liveId:'price_1Uq2GREq6ofpwbPFK1LlEoXU', testEnv:'YHU_STRIPE_TEST_PRICE_YHA_LIFETIME'
    }),
    'federation:monthly': Object.freeze({
        division:'federation', billingPlan:'monthly', unitAmount:2812,
        liveId:'price_1Uq2GQEq6ofpwbPFXcyLkKQP', testEnv:'YHU_STRIPE_TEST_PRICE_YHF_MONTHLY'
    }),
    'federation:lifetime': Object.freeze({
        division:'federation', billingPlan:'lifetime', unitAmount:28120,
        liveId:'price_1Uq2GOEq6ofpwbPFo1YaiH8Y', testEnv:'YHU_STRIPE_TEST_PRICE_YHF_LIFETIME'
    })
});
const priceId = value => typeof value==='string' && /^price_[A-Za-z0-9_]{1,160}$/.test(value);
const fail = () => Object.assign(new Error('Verified Badge fixed Stripe price is unavailable or does not match the approved catalog.'), {statusCode:503});
const requireCatalog = value => { if (!value) throw fail(); };

function getBadgeCatalogSelection({env, division, billingPlan, unitAmount, currency, mode}) {
    const plan=PLANS[division+':'+billingPlan];
    requireCatalog(plan && Number.isSafeInteger(unitAmount) && unitAmount===plan.unitAmount && currency==='USD' &&
        ['live','test'].includes(mode));
    const liveIds=new Set(Object.values(PLANS).map(p=>p.liveId));
    let id=plan.liveId;
    if(mode==='test') {
        const ids=Object.values(PLANS).map(p=>env?.[p.testEnv]);
        requireCatalog(ids.every(x=>priceId(x)&&!liveIds.has(x)) && new Set(ids).size===ids.length);
        id=env[plan.testEnv];
    }
    return Object.freeze({...plan, id, mode, currency:'usd'});
}

function validateStripeBadgePrice(price, selection, {requireActive=true}={}) {
    const isMonthly=selection.billingPlan==='monthly';
    requireCatalog(price?.id===selection.id && price.object==='price' && price.livemode===(selection.mode==='live') &&
        typeof price.active==='boolean' && (!requireActive||price.active) &&
        price.currency===selection.currency && price.unit_amount===selection.unitAmount &&
        price.billing_scheme==='per_unit' && price.custom_unit_amount==null && price.transform_quantity==null &&
        price.type===(isMonthly?'recurring':'one_time') &&
        (isMonthly ? price.recurring?.interval==='month' && price.recurring.interval_count===1 &&
            price.recurring.usage_type==='licensed' : price.recurring==null));
    return selection;
}

// Feature-gated. No fallback to dynamic price_data for enabled eligible plans
// after a missing/mismatched Stripe price. A 30-day one-time purchase is always
// left on the existing checkout route and is NOT an eligible central commission.
async function resolveFixedStripeBadgeCheckout({stripe, env, division, billingPlan, unitAmount, currency}) {
    if (billingPlan==='one_time') return null;
    const enabled=env?.YHU_STRIPE_FIXED_BADGE_PRICES_ENABLED;
    if (enabled===undefined||enabled===''||enabled==='0') return null;
    requireCatalog(enabled==='1');
    const mode=env.YHU_STRIPE_FIXED_BADGE_PRICE_MODE;
    const apiKey=typeof env.STRIPE_SECRET_KEY==='string'?env.STRIPE_SECRET_KEY.trim():'';
    requireCatalog(['live','test'].includes(mode) && new RegExp('^(?:sk|rk)_'+mode+'_').test(apiKey));
    const selection=getBadgeCatalogSelection({env, division, billingPlan, unitAmount, currency,mode});
    let result;
    try { result=await stripe.prices.retrieve(selection.id); }
    catch { throw fail(); }
    validateStripeBadgePrice(result,selection);
    return Object.freeze({
        lineItem:Object.freeze({price:selection.id, quantity:1}),
        metadata:Object.freeze({
            stripeBadgeCatalogVersion:BADGE_CATALOG_VERSION,
            stripeBadgePriceId:selection.id,
            stripeBadgePriceMode:selection.mode
        })
    });
}
module.exports={BADGE_CATALOG_VERSION,PLANS,getBadgeCatalogSelection,validateStripeBadgePrice,resolveFixedStripeBadgeCheckout};
