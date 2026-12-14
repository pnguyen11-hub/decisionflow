import {comparedFacts,currentInterpretation,implications,possibleLinks} from './interpretation.js';
import {decisionEvidence} from './decision-evidence.js';
import {criterionInfo,groupFor,mixedDecision} from './criteria.js';
import {score,valueFor,priceKey} from './scoring.js';
import {scenario,dollars} from './scenario.js';
import {purchaseProfiles} from './research-plan.js';
import {guidance} from './guidance.js';
import {marketSources} from './market.js';
import {validateClaim,sharedCapacities} from './evidence.js';
import {duration} from './review-context.js';
import {decisionContext,alignedEvidence,benchmarkLead} from './decision-context.js';

const checks={
  support:'Check the published end date for security updates on each exact model.',
  smoothness:'Scroll the same long page in your everyday app at the power setting you use.',
  sunlight:'Compare both screens outdoors at sustained brightness. A brief peak is a different test.',
  charging:'Time the same top-up with your charger, the same starting charge and the same target.',
  endurance:'Look for a battery test with matching workload, brightness and network.',
  camera:'Compare the same low-light scene, a wide shot, a selfie and moving video. Megapixels alone cannot settle image quality.',
  apps:'Open your required app and a real project on the exact configuration. Confirm the license and operating system.',
  display:'Check the color space and calibration you deliver in.',
  export:'Time the same project, codec and effects twice on the configurations you can buy.',
  noise:'Try the same background voices and noise cancellation setting at a comfortable volume.',
  comfort:'Wear each pair for a full study block and check pressure as well as isolation.',
  fit:'Try both during the same workout. Check that they stay in place and confirm the sweat rating before buying.',
  sweat:'Check the documented sweat resistance and what the warranty covers.',
  fees:'Ask for the total per person including required fees, matching dates, room type and occupancy.',
  quiet:'Visit during your study hours and listen for noise from adjacent rooms.',
  internet:'Test a video call in the actual unit at peak hours and check the cost of the available plan.',
  ownership:'Use the same one-way route. Include purchase less resale, parking, maintenance and running costs on the ownership side.',
  arrival:'Time both options at your usual departure, including pickup, parking and walking.',
  integration:'Run a real workflow with your required integrations, roles and team size on each exact tier.',
  quota:'Confirm included seats, usage limits and charges above the allowance.',
  features:'Test the same team task and check which features need a higher tier.',
  outcome:'Try the same small project with each option. Record the time, help needed and whether you could finish it.',
  schedule:'Try a week on your actual schedule and include time for practice, setup and missed sessions.'
};
const label={
  playback:'rated offline video playback',streamed:'rated streaming time',listening:'rated listening time',
  capacity:'base storage',weight:'device weight',grams:'weight',area:'floor area',deposit:'deposit at move-in',
  term:'minimum commitment',smoothness:'native refresh rate',refresh:'native refresh rate',endurance:'tested battery runtime',
  charging:'measured charging time',export:'export time'
};
const name=(r,id)=>r.options.find(o=>o.id===id)?.name;
const refs=items=>[...new Set(items.flatMap(x=>x.values.map(v=>v.sourceId)))];
const num=n=>Number(n.toFixed(3)).toLocaleString('en-US',{maximumFractionDigits:3});
const amount=(n,unit)=>unit==='USD'?dollars(n):num(n)+' '+(n===1?unit.replace(/^(hour|minute|second|month)s$/,'$1'):unit);
const mode=r=>r.decisionPlan?.situation||r.situation;
const upgrading=r=>['keep','upgrade'].includes(mode(r));
const relevantUse=(f,r,s)=>{
  if(f.id==='area')return /remote|home office|work from home/i.test(r.context)?'work_space':'shared_space';
  if(f.uses.includes('games')&&s.weights.performance>0&&r.insightInterests?.performanceFocus==='gaming')return 'games';
  return f.uses[0];
};
function describe(r,f){
  const who=name(r,f.favors),delta=amount(f.delta,f.unit);
  const values=f.values.map(m=>name(r,m.optionId)+' '+amount(m.value,f.unit)).join(' and ');
  if(!f.favors)return 'The matched test recorded '+values+'. The gap is too small to count as an advantage.';
  if(f.id==='endurance')return who+' lasted '+delta+' longer in the matched test ('+values+').';
  if(f.id==='charging')return who+' took '+delta+' less to reach the same charge target in the test.';
  if(f.id==='export'){
    const minutes=f.delta*({seconds:1/60,minutes:1,hours:60}[f.unit]||0)*10;
    return who+' finished the tested export '+delta+' sooner ('+values+').'+(minutes>=1?' Ten identical exports at that pace would save '+amount(minutes,'minutes')+'.':'');
  }
  if(f.kind==='test')return who+' scored '+delta+' higher in '+f.label+' under the recorded test conditions.';
  if(['grams','weight'].includes(f.id))return who+' weighs '+delta+' less.';
  if(f.id==='term')return who+' shortens the minimum commitment by '+delta+'.';
  if(f.id==='deposit')return who+' lists a deposit that is '+delta+' lower.';
  if(f.id==='area')return who+' lists '+delta+' more floor area.';
  if(f.kind==='rating')return who+' is rated for '+delta+' more '+label[f.id].replace('rated ','')+
    (f.id==='listening'?' with noise cancellation on':'')+'.';
  if(f.id==='smoothness'||f.id==='refresh'){
    const rates=f.values.slice().sort((a,b)=>a.value-b.value).map(m=>amount(m.value,f.unit)+' on '+name(r,m.optionId));
    return 'The native refresh rate rises from '+rates.join(' to ')+'.';
  }
  return who+' has '+delta+' more '+(label[f.id]||f.label.toLowerCase())+'.';
}

const family=f=>({
  endurance:'battery',charging:'battery',smoothness:'display',export:'performance',
  gaming:'performance',daily:'performance',productivity:'performance',creative:'performance',network:'connectivity'
})[f.id]||groupFor(f.id);
const usefulWhen={
  endurance:'the extra runtime would avoid a charging stop',
  smoothness:'you value smoother scrolling in apps that support the higher rate',
  refresh:'you value smoother scrolling in apps that support the higher rate',
  charging:'you rely on short charging breaks',
  export:'you repeat this workload often',
  weight:'you carry it every day',grams:'you carry it every day',
  capacity:'your files would fill the smaller capacity',
  playback:'you watch downloaded video on long trips',streamed:'you stream away from outlets',
  listening:'your usual session exceeds the shorter rating',
  area:'the extra space fits your daily routine',term:'you might switch early',
  deposit:'you need to keep more cash available at move-in'
};
function comparisonStory(r,s,result,readings,context){
  const facts=comparedFacts(r,s,readings);
  const best=facts.find(f=>f.favors&&f.uses.length);
  if(!best)return null;
  const proposed=currentInterpretation(r,s,result,facts,context);
  const usable=proposed&&proposed.use===relevantUse(facts.find(f=>f.id===proposed.primary),r,s);
  const choices=possibleLinks(facts).filter(l=>l.primary===best.id&&l.use===relevantUse(best,r,s));
  const link=usable?proposed:choices.find(l=>l.relation==='check_rating')||choices.find(l=>l.relation==='tradeoff')||choices[0];
  const first=facts.find(f=>f.id===link?.primary)||best,other=facts.find(f=>f.id===link?.secondary);
  const used=[first];
  const detail=f=>describe(r,f)+(f.kind==='test'&&f.basis?' Test conditions · '+f.basis.replace(/[.]$/,'')+'.':'');
  let text=detail(first);
  const measured=facts.find(f=>f.id==='endurance');
  // Always qualify a playback rating with the available independent result.
  // Neither workload can be subtracted from the other to predict a user's day.
  if(measured&&first.kind==='rating'){
    text+=' '+detail(measured);
    used.push(measured);
  }
  const primary=first.kind==='rating'&&measured?measured:first;
  // A rating may have a large gap while the measured test is a tie.
  // Keep that qualification, then use a different supported priority.
  const fallback=!primary.favors&&facts.find(f=>f.favors&&f.uses.length&&family(f)!==family(primary));
  const main=fallback||primary;
  if(fallback){
    text+=' '+detail(fallback);
    used.push(fallback);
  }
  // A link is one relationship. Fill in a second benefit and a reason
  // to prefer the other option, at most once per distinct priority group.
  // A rating cannot outrank an available measured runtime as a second benefit.
  const candidates=[other,...facts].filter(f=>f?.favors&&f.uses.length&&
    !used.some(item=>family(f)===family(item))&&!(measured&&f.kind==='rating'));
  const combined=main.favors&&candidates.find(f=>f.favors===main.favors&&usefulWhen[f.id]);
  const trade=main.favors&&candidates.find(f=>f.favors!==main.favors&&(!combined||family(f)!==family(combined)));
  const use=main===first&&link?link.use:relevantUse(main,r,s);
  if(combined&&measured&&first.kind==='rating')text+=' Your daily runtime may differ.';
  if(use!=='repeated_exports'&&use!=='long_sessions'&&(!combined||use==='scrolling')&&implications[use])text+=' '+implications[use];
  if(use==='long_sessions'){
    const shorter=Math.min(...main.values.map(v=>v.value));
    text+=' If you usually listen for less than the shorter rating of '+amount(shorter,main.unit)+', fit may matter more. Actual listening time can vary.';
  }
  const effect=combined&&combined.id!=='export'&&implications[relevantUse(combined,r,s)];
  const featured=[...used,combined,trade].filter(Boolean);
  return {text,refs:refs(used),main,combined,trade,featured,facts,ai:!!usable,relation:link?.relation,focus:link?.focus,
    combinedText:combined&&detail(combined)+(effect?' '+effect:''),tradeText:trade&&detail(trade)};
}

// Keep the direction, setup and citations of each comparison. A practical
// check can change the advice, never a measurement or a score.
function taskContrast(r,c){
  const i=benchmarkLead(c);
  if(i===undefined)return;
  const timed=c.export[0];
  return {text:r.options[i].name+' led the CPU and graphics tests. That may help demanding games, yet both took '+
    amount(timed.values[0],timed.unit)+' in the reported video export. Don’t pay extra for faster everyday apps on that evidence alone.',refs:timed.refs};
}

function reviewGuidance(r,story,c){
  if(!story||!c.runtime||!['playback','streamed','capacity'].includes(story.main.id))return;
  const i=r.options.findIndex(o=>o.id===story.main.favors),j=1-i;
  const option=r.options[i],other=r.options[j];
  if(!option||!other)return;
  const higher=m=>m&&m.values[i]>m.values[j];
  const tests=c.runtime.slice().sort((a,b)=>a.protocol.localeCompare(b.protocol));
  const gaps=tests.map(m=>{
    const diff=m.values[i]-m.values[j];
    return (diff?duration(Math.abs(diff))+(diff>0?' longer':' less time'):'the same time')+
      (m.protocol==='full_brightness_stream'?' streaming at full brightness':' in a drain test with limited setup details');
  });
  const battery={text:option.name+' lasted '+gaps.join(' and ')+'. '+(tests.every(higher)?
    'Your workload determines whether that saves a charging stop.':
    'These results give no consistent reason to expect a longer day between charges.'),
    refs:tests.flatMap(t=>t.refs)};
  // A conditional preference needs agreement across distinct priorities.
  // A rating, a tied test or a camera specification alone is insufficient.
  const aligned=alignedEvidence(story.facts,c);
  if(!aligned||aligned.storage.favors!==option.id)return {battery};
  const {storage,brighter,charging}=aligned;
  const rate=k=>(c.motion.ceilings[k]?'up to ':'')+amount(c.motion.values[k],'Hz');
  const display={text:option.name+' is listed at '+rate(i)+' versus '+rate(j)+' on '+other.name+'. '+
    (c.scrollObservation?.subject===option.id?'One reviewer noticed smoother scrolling. App support matters. ':'Scrolling can look smoother in supported apps. ')+
    'Still pages benefit less.',refs:[...c.motion.refs]};
  if(c.scrollObservation?.subject===option.id)display.refs.push(...c.scrollObservation.refs);
  if(brighter){
    display.text+=' A higher outdoor peak ('+num(c.outdoorPeak.values[i])+' vs '+num(c.outdoorPeak.values[j])+' nits) may briefly help in sunlight.';
    display.refs.push(...c.outdoorPeak.refs);
  }
  let camera;
  if(aligned.camera){
    const resolution=m=>num(m.values[i])+' vs '+num(m.values[j])+' MP';
    camera={text:option.name+' may leave more room to crop selfies ('+resolution(c.front)+') and ultra-wide shots ('+
      resolution(c.ultrawide)+'). Megapixels alone cannot establish image quality.',refs:[...c.front.refs,...c.ultrawide.refs]};
    if(c.cameraObservation?.subject===option.id){
      camera.text+=' One reviewer also reported steadier video and better low-light results.';
      camera.refs.push(...c.cameraObservation.refs);
    }
  }
  const w=c.wired;
  if(charging){
    const setup=k=>w.values[k]+' min with '+w.watts[k]+' W';
    battery.text+=' The rated times for up to '+w.target+'% charge assume different adapters ('+setup(i)+' vs '+setup(j)+').';
    battery.refs.push(...w.refs);
  }
  const [size]=sharedCapacities(r.options,r.rows,marketSources(r.sources,r.profile));
  return {battery,display,camera,option,other,storage,size,brighter,charging,base:storage.values[j].value,larger:storage.values[i].value};
}

// The selected focus must also fit the *direction* of the local evidence.
// It can change the reason to spend or save, never the recommendation gate.
function focusedAdvice(focus,review,performance){
  const {option,display,camera,battery}=review;
  if(focus==='motion_in_daylight'&&review.brighter)return {
    reason:'For maps and scrolling on the move, '+option.name+' combines a higher refresh rate with a brighter outdoor peak.',
    save:'you mostly read still pages indoors',refs:display.refs,
    check:'Try the same scrolling page outdoors with your usual power settings.'};
  if(focus==='group_photos_and_video'&&camera)return {
    reason:'If you crop group photos, '+option.name+' pairs higher-resolution cameras with more room to keep the originals.',
    save:'you rarely crop photos or shoot video',refs:camera.refs,
    check:'Compare a cropped group shot and a walking video in low light.'};
  if(focus==='runtime_or_short_charge'&&review.charging)return {
    reason:'Away from outlets, the runtime evidence favors '+option.name+'. The shorter advertised top-up assumes a more powerful charger.',
    save:'your usual day rarely requires a top-up',refs:battery.refs,
    check:'Check how much charge your own adapter adds during a typical break.'};
  if(focus==='benchmark_or_actual_task'&&performance)return {
    reason:'For everyday use, the tied export makes screen motion and storage stronger reasons to choose '+option.name+' than benchmark scores.',
    save:'your main apps already feel fast enough',refs:[...performance.refs,...display.refs],
    check:'Time your most demanding app before paying for faster hardware.'};
}

function action(r,s,readings,result){
  const active=t=>readings.some(f=>f.topic===t);
  const goal=r.context||'';
  const key=priceKey(r.profile),priceMissing=s.weights[key]>0&&!result.comparable.includes(key);
  const strict=result.ranked.flatMap(x=>x.issues).find(i=>i.state==='Requirement unchecked');
  if(r.profile==='laptop'&&(strict||s.limits?.ram||s.limits?.ssd)){
    const sizes=['ram','ssd'].filter(k=>s.limits?.[k]).map(k=>(s.limits[k].operator==='min'?'at least ':'at most ')+s.limits[k].value+' GB '+k.toUpperCase());
    return 'Get one in-stock quote per option showing '+(sizes.join(' and ')||'the exact hardware')+' and its price. Base specifications do not confirm the offer.';
  }
  if(strict&&strict.label!=='Your deal-breakers')return 'Verify '+strict.label.toLowerCase()+' on the same basis for each remaining option before choosing.';
  if(upgrading(r))return 'Compare the cost of keeping your current device, including a repair if needed, with the replacement price less a confirmed trade-in. Enter both in What-if.';
  if(r.profile==='housing'){
    if(priceMissing)return checks.fees;
    if(active('internet')&&s.weights.commute!==5)return checks.internet;
    if(s.weights.commute>=4)return 'Time the route to '+(/student|campus|college|university/i.test(goal)?'campus':'your usual destination')+' at your usual hour and request fees for the same lease dates and occupancy.';
    return active('quiet')?checks.quiet:checks.fees;
  }
  if(r.profile==='transport')return s.weights.commute>=4?checks.arrival:
    mixedDecision(r).combinedCosts?'Try a quiet month and a busy month in What-if using the same one-way route. Include pickup waits and parking.':checks.arrival;
  if(mixedDecision(r).crossType)return checks.outcome;
  if(strict)return 'Check each written deal-breaker in Your priorities. Mark a pass only after confirming it.';
  if(r.profile==='headphones'&&active('fit'))return checks.fit;
  if(r.profile==='headphones'&&active('comfort'))return checks.comfort;
  if(r.profile==='laptop'&&active('export'))return checks.export;
  if(r.profile==='laptop'&&active('apps'))return checks.apps;
  if(r.profile==='service')return active('integration')?checks.integration:active('quota')?checks.quota:checks.features;
  if(priceMissing&&purchaseProfiles.has(r.profile))return 'Get two current, in-stock offers with the same configuration, condition and purchase terms. Enter the prices in What-if.';
  const gap=readings.find(f=>checks[f.topic]&&!f.comparable.length&&result.missing.includes(f.key));
  if(gap)return checks[gap.topic];
  if(result.missing.includes('performance'))return /gam/i.test(goal)?'Compare the same game at matching settings and resolution.':'Time the task you do most often on each option.';
  if(result.criticalMissing.length)return 'Confirm '+criterionInfo(result.criticalMissing[0],s).label.toLowerCase()+' for each option on the same terms.';
  if(priceMissing)return 'Get comparable quotes for the same period, including required fees.';
  return 'Try changing your highest priority or the cost in What-if and check whether your choice changes.';
}

export function decisionBrief(r,s,result=score(r,s),earlier=guidance(r,s,result)){
  const lines=[];
  const add=(text,refs=[],lead=false)=>{
    if(!text)return;
    const line={text,refs:[...new Set(refs)]};
    if(lead)lines.unshift(line);else lines.push(line);
  };
  if(r.highStakes)return {title:result.title,lines:[{text:result.reason,refs:[]}],next:'Take the original sources and outstanding questions to a qualified professional.'};
  const excluded=result.ranked.filter(o=>['Over budget','Requirement unmet'].includes(o.state));
  const open=result.ranked.filter(o=>!excluded.includes(o));
  const pending=open.some(o=>o.state!=='Eligible');
  const readings=decisionEvidence(r,s);
  const next=action(r,s,readings,result);
  if(excluded.length){
    for(const o of excluded){
      const reasons=o.issues.filter(i=>['Over budget','Requirement unmet'].includes(i.state)).map(i=>i.label==='Budget'?'the '+dollars(s.budget)+' limit':i.label.toLowerCase());
      add(o.name+' is ruled out by '+reasons.join(' and ')+'.');
    }
    return {title:!open.length?'No option meets your limits':open.length===1?open[0].name+' is the only option left to check':'Compare only the remaining options',
      lines,next:!open.length?'Look for an option that meets all your limits before weighing benefits.':next};
  }
  const cost=scenario(r,s);
  const active=t=>readings.find(f=>f.topic===t);
  const exercise=r.profile==='headphones'&&active('fit');
  const context=decisionContext(r,s,readings);
  const story=exercise?null:comparisonStory(r,s,result,readings,context);
  const [a,b]=r.options;
  const rating=Object.keys(s.weights).filter(k=>(k.startsWith('custom-')||k==='personal')&&!result.measured?.[k]&&result.comparable.includes(k)&&
    r.options.length===2&&valueFor(r,s,k,a.id)!==valueFor(r,s,k,b.id)).sort((a,b)=>s.weights[b]-s.weights[a])[0];
  const conflict=Object.keys(r.rows).find(k=>s.weights[k]&&r.options.some(o=>r.rows[k][o.id]?.status==='Conflict'));
  const disputed=readings.find(f=>f.status==='Conflicting results');
  const key=priceKey(r.profile);
  const missingCost=!mixedDecision(r).combinedCosts&&s.weights[key]>0&&!result.comparable.includes(key)&&!cost.text;
  const comparing=story?.main;
  const benefit=comparing?.favors?name(r,comparing.favors):'';
  const factor=comparing&&(label[comparing.id]||comparing.label);
  const premium=cost.text&&cost.gap&&(s.weights[key]>0||s.weights.total>0)&&!cost.commitment&&!pending&&!conflict&&!disputed&&!upgrading(r)&&benefit&&!exercise;
  const combinedValue=premium&&cost.high.id===comparing.favors&&story.combined&&usefulWhen[comparing.id];
  const lighter=combinedValue&&['grams','weight'].includes(story.trade?.id)&&story.trade.favors===cost.low.id;
  const compare=!pending&&!conflict&&!disputed&&!rating&&!result.definitive&&!upgrading(r)&&!exercise;
  const review=compare&&reviewGuidance(r,story,context);
  const performance=compare&&!story?.featured.some(f=>family(f)==='performance')&&taskContrast(r,context);
  const shortlist=review?.display&&missingCost&&!cost.complete&&mode(r)==='buy'&&
    r.options.every(o=>!Number.isFinite(valueFor(r,s,key,o.id)));
  const emphasis=shortlist&&focusedAdvice(story.focus,review,performance);
  if(review?.display&&cost.assumed&&cost.text&&mode(r)==='buy'&&(s.weights[key]||s.weights.total)){
    const extra=cost.gap&&cost.high.id===review.option.id;
    add(cost.text,cost.refs);
    if(cost.change)add(cost.change,cost.refs);
    add(review.display.text,review.display.refs);
    add('If both offers include the same storage, the difference between base models gives you no extra space.',refs([review.storage]));
    add(review.battery.text,review.battery.refs);
    return {title:extra?'Would you notice the difference often enough?':'Compare the benefits at your assumed costs',
      lines,next:extra?'Try scrolling side by side. If the difference is hard to notice, check whether the other benefits justify the extra cost.':
        'Confirm the configurations and final prices. These totals are assumptions and cannot establish an overall winner.',
      ai:false,covered:['display','storage']};
  }
  let title=result.title;
  if(pending)title=r.profile==='laptop'&&(s.limits?.ram||s.limits?.ssd)?'Check the configuration you can buy':
    r.profile==='housing'?'Confirm what each rent quote covers':
    r.profile==='transport'?'Match the route before comparing costs':'Check your requirements first';
  else if(conflict||disputed)title='Resolve the conflicting evidence first';
  else if(!result.definitive){
    if(exercise)title='Start with fit during movement';
    else if(r.profile==='housing'&&s.weights.commute>=4&&!result.comparable.includes('commute'))title='Check the commute before paying more for space';
    else if(r.profile==='housing'&&active('internet'))title='Check a workday in each apartment';
    else if(mixedDecision(r).combinedCosts)title=r.profile==='transport'?'Trip frequency changes the cost comparison':'Compare the same outcome over the same period';
    else if(upgrading(r))title='Replace only if it solves a problem you have';
    else if(shortlist)title='At similar prices, consider '+review.option.name;
    else if(combinedValue)title='Is '+benefit+' worth the premium?';
    else if(benefit)title=benefit+' leads on '+factor;
    else if(r.profile==='service')title='Check the plan against your actual workload';
    else if(missingCost)title='Get matching prices before judging value';
  }
  if(conflict||disputed)add('Sources disagree on '+(conflict?criterionInfo(conflict,s).label:disputed.label).toLowerCase()+'. The conflicting result cannot settle the decision.',
    conflict?r.options.flatMap(o=>r.rows[conflict][o.id].claims.map(c=>c.sourceId)):disputed.records.map(m=>m.sourceId));
  if(pending)add('A budget or requirement is still unconfirmed. Check each remaining option before choosing.');
  if(rating&&s.weights[rating]>=(comparing?.importance||0)){
    const who=valueFor(r,s,rating,a.id)>valueFor(r,s,rating,b.id)?a.id:b.id;
    add('Your ratings favor '+name(r,who)+' for '+criterionInfo(rating,s).label.toLowerCase()+'. This reflects your judgment.');
  }
  if(story){
    if(shortlist){
      const {option,other,storage,base,larger}=review;
      const start=emphasis?emphasis.reason+' Base storage is '+amount(larger,storage.unit)+'.':
        'If you scroll often and keep photos and downloads on your device, '+option.name+' pairs a higher refresh rate with '+
        amount(larger,storage.unit)+' of base storage.';
      const save=emphasis?.save||'the '+(review.camera?'screen and camera':'screen')+' differences matter little to you';
      add(start+' A discounted '+other.name+' could be better value if its '+amount(base,storage.unit)+' is enough and '+save+'.',
        [...refs([storage]),...(emphasis?.refs||review.display.refs)]);
      add(review.display.text,review.display.refs);
      if(review.camera)add(review.camera.text,review.camera.refs);
    }else{
      add(story.text,story.refs);
      if(story.combined)add(story.combinedText,refs([story.combined]));
      if(story.trade&&!lighter)add(story.tradeText,refs([story.trade]));
    }
  }
  if(performance)add(performance.text,performance.refs);
  if(review)add(review.battery.text,review.battery.refs);
  if(!story&&!exercise&&!conflict){
    // Keep the original cited checks when the richer paired proof is absent.
    // Older reports retain pages that no longer pass the market filter.
    const allowed=new Set(marketSources(r.sources,r.profile).map(x=>x.id));
    const support=earlier.filter(l=>l.refs.length&&!/^(?:Estimated costs|Your scenario|At equal cost)/.test(l.text));
    const unavailable=support.flatMap(l=>l.refs).filter(id=>!allowed.has(id));
    if(unavailable.length)add('Some saved sources fall outside the current US market or duplicate a regional page. The original values remain in Comparison. Verify the local model before relying on a difference.',unavailable);
    for(const line of support.filter(l=>l.refs.every(id=>allowed.has(id))).slice(0,2))add(line.text,line.refs);
  }
  if(exercise)add('A longer listening rating helps only if the fit holds during movement. Check the sweat rating separately.');
  if(!story&&missingCost&&!exercise){
    // A price gap alone is not actionable. Retain the practical consequence
    // of the original check even on sparse reports with no paired measures.
    if(r.profile==='housing'&&s.weights.commute>=4){
      add('If both quotes fit your budget, time the commute from each entrance. A shorter daily trip may justify higher rent only if the fees also fit.');
    }else if(r.profile==='laptop'&&(s.limits?.ssd||s.limits?.ram)){
      add('A lower base price can disappear once you add the required hardware. Compare the prices of configurations that meet your minimums.'+
        (active('apps')||/software|course|coding/i.test(r.context)?' Check that your required software runs on each one.':''));
    }else if(r.profile==='phone'&&(s.weights.playback||active('endurance'))){
      add('A video rating cannot tell you whether a phone will last through calls and browsing. Before paying more, check whether a matched battery test suggests you could avoid a charging stop.');
    }else add('The available prices cannot establish which option offers better value.');
  }
  if(cost.text){
    let worth='';
    if(premium){
      const benefitName=comparing.id==='term'?'shorter commitment':comparing.id==='export'?'time saved on exports':comparing.id==='area'?'extra space':'advantage in '+factor;
      if(cost.high.id!==comparing.favors){
        const trade=story.trade;
        worth=' '+cost.low.name+' also leads on '+factor+'. '+(trade?
          'Consider whether the advantage in '+(label[trade.id]||trade.label)+' is worth paying more for '+cost.high.name+'.':
          'Look for a different benefit before spending more.');
      }
      else if(combinedValue){
        const conditions=[usefulWhen[comparing.id],usefulWhen[story.combined.id]];
        const both=story.relation==='combined_benefit';
        worth=' '+(both?'Both advantages matter if ':'Consider '+benefit+' if ')+conditions.join(both?' and ':' or ')+'. '+
          (lighter?'Otherwise, '+cost.low.name+' saves money and is '+amount(story.trade.delta,story.trade.unit)+' lighter.':
            'If neither matters to you, '+cost.low.name+' is the lower-cost choice.');
      }
      else if(comparing.id==='endurance')worth=' If the shorter run would cover your day, '+cost.low.name+' saves '+dollars(cost.gap)+'. Check whether the extra time would actually avoid a charging stop.';
      else if(comparing.id==='term')worth=' That is the cost of keeping the option to switch sooner, provided both tiers cover your seats and integrations. Verify the exit terms.';
      else if(comparing.id==='area'&&active('internet'))worth=' Pay for extra space only if it gives you a usable, connected workspace.';
      else if(comparing.id==='area'&&s.weights.commute>=4)worth=' Check whether the extra space is worth the rent after you include travel time and fees.';
      else worth=' Pay the difference only if the '+benefitName+' matters in your routine. Otherwise '+cost.low.name+' saves that money.';
    }
    add(cost.text+worth,[...cost.refs,...(worth?refs([comparing,story.combined,(lighter||cost.high.id!==comparing.favors)&&story.trade].filter(Boolean)):[])],
      combinedValue&&!result.definitive&&!rating);
    if(cost.commitment)add(cost.commitment,cost.termRefs);
    if(cost.change)add(cost.change,cost.refs);
    if(r.profile==='transport'&&cost.gap&&s.tripsPerMonth>0){
      add('At '+s.tripsPerMonth+' trips a month, '+dollars(cost.gap/cost.months)+' per month in overlooked costs for '+cost.low.name+
        ' would erase the savings. '+(active('arrival')?'Time the full commute before counting on that saving.':'Try a busy month too before taking on fixed costs.'));
    }
  }else if(cost.complete&&!cost.compatible)add('These amounts have different or unconfirmed terms. Check them before comparing totals.');
  else if(missingCost&&benefit&&!shortlist&&!pending&&!conflict&&!disputed&&!upgrading(r)){
    const lighter=story.trade&&['weight','grams'].includes(story.trade.id)&&name(r,story.trade.favors);
    if(comparing.id==='export'&&lighter)
      add('At equal prices, favor '+benefit+' for frequent exports. If you edit occasionally and carry it daily, the lighter '+lighter+' may be a better fit. Confirm the prices of the tested configurations.',refs([comparing,story.trade]));
    else if(comparing.id==='weight'&&active('apps'))
      add('For classes, shortlist the lighter option only if it runs your required software. A low base price can disappear if you need a different configuration.',refs([comparing]));
    else if(comparing.id==='listening'&&lighter&&active('comfort'))
      add('Try the lighter '+lighter+' first for shorter sessions. Before paying more for longer listening, check whether the headband stays comfortable.',refs([comparing,story.trade]));
    else add('At equal cost, the advantage in '+factor+' may matter. A lower offer for the other option could change that choice.');
  }
  if(r.options.length===2&&s.weights.capacity&&r.rows.capacity&&r.options.some(o=>r.rows.price?.[o.id]?.priceBasis)){
    const sources=marketSources(r.sources,r.profile);
    const base=r.options.map(o=>{
      const cell=r.rows.capacity[o.id];
      if(!['Strong','Moderate'].includes(cell?.status))return;
      return cell.claims?.find(c=>c.optionId===o.id&&c.key==='capacity'&&c.value===cell.value&&validateClaim(c,sources));
    });
    const offered=result.measured?.capacity?.values;
    const sizes=base.every(Boolean)&&base[0].value!==base[1].value?
      'Base storage differs. '+a.name+' starts at '+num(base[0].value)+' GB and '+b.name+' at '+num(base[1].value)+' GB. ':'';
    if(offered||sizes)add(sizes+(offered?'Both offers include '+num(offered[a.id].value)+' GB, so storage is tied for this purchase.':
      'Check prices at the storage size you need before judging the premium.'),
      [...(sizes?base.map(c=>c.sourceId):[]),...Object.values(offered||{}).map(c=>c.sourceId)]);
  }
  if(upgrading(r))add('The gap between two purchase prices is different from the cost to upgrade. If your current device still meets your needs, keeping it may cost less.');
  if(r.profile==='housing'&&cost.text){
    const deposit=story?.featured.find(f=>f.id==='deposit');
    add((deposit?'The lower deposit frees cash at move-in. Only the nonrefundable part is a lasting cost. ':'')+
      'The total excludes deposits and unlisted fees. Add nonrefundable charges in What-if.',deposit?refs([deposit]):[]);
  }
  if(r.profile==='transport'&&!cost.text&&mixedDecision(r).combinedCosts)add('Paying per ride can avoid fixed ownership costs in a quiet month. In a busy month, check whether the savings per trip would cover those fixed costs. Enter both scenarios in What-if.');
  if(exercise||r.profile==='headphones'&&active('comfort')){
    const f=exercise||active('comfort');
    const accounts=r.options.map(o=>f.records.find(m=>m.optionId===o.id&&['Owner experience','Review observation'].includes(m.kind))).filter(Boolean);
    if(accounts.length)add(accounts.map(m=>name(r,m.optionId)+' · '+(m.kind==='Owner experience'?'one user':'a reviewer')+' wrote “'+m.quote+'”').join(' ')+
      ' Fit is personal.',accounts.map(m=>m.sourceId));
  }
  if(r.profile==='housing'&&active('quiet')&&s.weights.commute>=4){
    const accounts=active('quiet').records.filter(m=>m.kind==='Owner experience');
    if(accounts.length)add(accounts.slice(0,2).map(m=>name(r,m.optionId)+' · one resident wrote “'+m.quote+'”').join(' ')+
      ' Visit at your study hours to check the noise yourself.',accounts.slice(0,2).map(m=>m.sourceId));
  }
  if(!result.definitive&&!pending&&!conflict&&!disputed){
    const gap=result.criticalMissing.find(k=>k!==key)||result.criticalMissing[0];
    if(shortlist)add('No comparable prices were verified, so the premium and overall value remain unknown.');
    else if(gap)add('No overall ranking yet. '+criterionInfo(gap,s).label+' still needs '+(gap.startsWith('custom-')||gap==='personal'?'your assessment for each option.':'comparable evidence.'));
    else if(result.title==='A close call')add('The overall fit is too close to call. Try changing the priorities that matter most.');
    else if(result.missing.length)add('There is no overall ranking yet. Missing evidence could change the choice.');
    else add(result.reason);
  }
  const covered=new Set(story?.featured.map(family));
  if(performance)covered.add('performance');
  if(shortlist){
    covered.add('display');
    if(review.camera)covered.add('camera');
    const scope=r.profile==='phone'&&r.insightInterests?.purchaseCondition==='new'?'new, unlocked ':'';
    const price='Compare '+scope+(review.size?review.size+' GB offers':'offers with the same storage')+
      ' in stock.'+(review.charging?' Include any charger you need.':'')+' At equal capacity the storage advantage disappears.';
    const check=emphasis?.check;
    return {title,lines,next:price+(check?' '+check:''),ai:!!check,covered:[...covered],matchedStorageCheck:true};
  }
  return {title,lines,next,ai:!!story?.ai,covered:[...covered]};
}

export function factorHelp(group,r,s,readings){
  const associated=readings.find(f=>checks[f.topic]&&f.group===group);
  if(associated)return checks[associated.topic];
  const tips={
    battery:'A rating describes one test. Compare independent results at the same brightness and workload before planning a day away from power.',
    camera:checks.camera,display:'Screen size affects viewing space. Check refresh rate for motion and sustained brightness for outdoor use.',
    storage:'Check used space on your current device and leave room for offline files. Base storage may differ from the offer.',
    cost:r.profile==='housing'?checks.fees:r.profile==='service'?'Compare fees, renewal prices, user counts and term before judging monthly cost.':
      mixedDecision(r).combinedCosts?'Use the same time horizon. Include every applicable upfront, recurring and usage charge.':'Check the exact configuration, condition and terms. What-if spreads a price difference over your chosen period.',
    performance:s.weights.performance>=4?'Use a test of the same workload. More memory or a newer chip alone cannot predict completion time.':'Check whether your heaviest app fits in memory before paying for capacity.',
    space:implications.work_space,portability:implications.daily_carry,liquidity:implications.move_in_cash,
    travel:'Compare the same destination and departure window. Include waits, transfers and parking.',
    flexibility:implications.changing_plans,compatibility:checks.apps
  };
  return tips[group]||'Check both options under the same conditions before assigning a personal rating.';
}
