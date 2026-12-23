// Adds only the call review email to the exact live Worker bundle (live has code that is not in this branch).
// Usage from repo root: node scripts/call-review-live-patch.mjs <live-worker.js> <output.js>; then release output with crm-code-release.py.
import {build} from 'esbuild'
import {readFileSync,writeFileSync} from 'node:fs'
const live=readFileSync(process.argv[2],'utf8')
const r=await build({entryPoints:['worker/receptionist/call-review.ts'],bundle:true,format:'iife',globalName:'EmilyCallReview20261223',target:'es2022',write:false})
const iife=r.outputFiles[0].text.replace('"use strict";\n','')
const anchor='    ctx.waitUntil(processBookingNotifications(env).catch(() => console.error("Booking notification processing failed")));\n'
if(live.split(anchor).length!==2||live.includes('EmilyCallReview20261223'))throw Error('anchor')
const hook='    if (env.AI_RECEPTIONIST_ENABLED === "true" && env.AI_RECEPTIONIST_REVIEW_EMAIL_ENABLED !== "false")\n      ctx.waitUntil(EmilyCallReview20261223.sendCallReviewEmails(getSql(env), env).catch(() => console.error("Call review email processing failed")));\n'
const out=live.replace(anchor,()=>anchor+hook)+'\n// Call review email to the owner (branch retell/call-review-email, ac8668e). Kill switch: AI_RECEPTIONIST_REVIEW_EMAIL_ENABLED=false\n'+iife
if(out.replace(hook,()=>'').slice(0,live.length)!==live)throw Error('live code changed')
writeFileSync(process.argv[3],out)
console.log('ok',live.length,out.length)
