// Local planning only. Descriptors never create a measurement, rating or limit.
import {suggestedCriteria,criterionInfo,criterionGroup} from './criteria.js';
import {purchaseProfiles} from './research-plan.js';

const topics = [
 // domain, intent, label, group, evidence and equivalent conditions
 ['product',/upgrad|already own|keep my|keeping|current device/,'Cost of keeping vs replacing','cost','Quote · same ownership period, repairs and confirmed trade-in terms'],
 ['phone tablet',/upgrad|keeping|remaining support|long[ -]term usability|software support|security updates/,'Remaining software support','compatibility','Documentation · published support dates for each exact model'],
 ['phone tablet',/scroll|smooth|everyday|daily|gaming|refresh/,'Display smoothness','display','Measurement · native panel refresh rate. Actual motion depends on the app and power mode.'],
 ['phone tablet laptop',/outdoor|sunlight|brightness/,'Outdoor brightness','display','Measurement · sustained brightness under the same lighting'],
 ['phone tablet',/charg|daily|everyday|travel/,'Charging time','battery','Test · same starting charge, target and charger class'],
 ['phone tablet',/battery|daily|everyday|travel|endurance/,'Everyday battery life','battery','Test · same mix of tasks, brightness and network'],
 ['phone tablet',/camera|photo|selfie|video recording|filming/,'Camera flexibility','camera','Review · compare matching scenes, lenses and lighting'],
 ['laptop',/college|student|course|coding|software|compatib|editing/,'Required apps and software','compatibility','Documentation · required versions, operating system and license'],
 ['laptop',/editing|render|color|display|design/,'Display quality','display','Test · same color space, calibration and brightness'],
 ['laptop',/durab|build quality|travel|backpack/,'Build quality','reliability','Review · same chassis and long-term handling'],
 ['laptop',/editing|render|sustained|heavy workload/,'Sustained export performance','performance','Test · same project, codec, settings and hardware configuration'],
 ['headphones',/study|studying|noise|focus|library|commut|\banc\b/,'Noise cancellation','comfort','Test · same background noise, fit and listening mode'],
 ['headphones',/study|studying|comfort|long sessions/,'Long-session comfort','comfort','Owner reports · similar session length and fit'],
 ['headphones',/exercise|\bsport|running|gym|workout/,'Secure fit during movement','comfort','Review · same activity and ear tip fit'],
 ['headphones',/exercise|\bsport|running|gym|sweat|workout/,'Sweat resistance','reliability','Specification · same protection standard for the earbuds'],
 ['headphones',/music|audio|sound|bass/,'Sound quality','personal','Review · comparable listening level and equalizer settings'],
 ['headphones',/calls|meeting|microphone/,'Microphone clarity','connectivity','Test · matching background noise and device'],
 ['headphones',/connect|bluetooth|switch devices|latency/,'Connectivity','connectivity','Test · same devices, codec and distance'],
 ['housing',/./,'Monthly cost with fees','cost','Quote · same dates, occupancy and required recurring fees'],
 ['housing',/student|lease|semester|flexib/,'Lease conditions','flexibility','Lease · same dates and early termination rules'],
 ['housing',/remote|work from home|internet|video calls/,'Internet for work','connectivity','Test · same building, plan and peak hours'],
 ['housing',/privacy|remote|work from home|roommates/,'Privacy','comfort','Floor plan · same occupancy and shared spaces'],
 ['housing',/amenit|parking|gym|laundry/,'Amenities and access','personal','Lease · included facilities, fees and hours'],
 ['housing',/maintenance|repairs|reliab/,'Maintenance response','reliability','Resident reports · same property, time period and repair type'],
 ['housing',/quiet|student|resident|noise|study|remote|work from home/,'Resident experience and noise','comfort','Resident reports · same property, room location and hours'],
 ['transport',/./,'Trip frequency','cost','Scenario · same one-way route and trips per month in What-if'],
 ['transport',/night|late|reliab|punctual|daily|commut/,'Dependable arrival','reliability','Observation · same route, day and departure time including waits'],
 ['transport',/occasional|flexib|schedule|convenien|spontaneous|rarely/,'Flexibility and convenience','flexibility','Observation · same departure window, wait and parking needs'],
 ['service',/features|function|software|workflow|collaborat|team/,'Required features','personal','Documentation · same task, plan tier and users'],
 ['service',/easy|ease|simple|beginner|learning/,'Ease of use','comfort','Trial · same task and experience level'],
 ['service',/limit|usage|team|quota|restrictions/,'Plan limits','flexibility','Terms · same seats, usage and billing period'],
 ['service',/integration|compatib|sync|platform/,'Compatibility','compatibility','Documentation · same app versions and integrations'],
 ['service',/uptime|reliab|outage/,'Service reliability','reliability','Status history · same service region and date range'],
 ['mixed',/./,'Ability to meet the same goal','personal','Trial · same outcome, workload and time horizon'],
 ['general mixed',/learn|training|practice|skill|beginner/,'Learning effort','personal','Trial · same starting skill and target outcome'],
 ['general mixed',/schedule|convenien|flexib/,'Schedule flexibility','flexibility','Terms · same availability window and commitment']
];
const ownership = {
 buy:'Buying', upgrade:'Upgrading', keep:'Keeping an existing option'
};
export function decisionPlan(report,overrides={}){
  const {profile,options}=report;
  const names=options.map(o=>o.name).join(' ');
  const intent=[report.context,report.requirements].filter(Boolean).join('; ').toLowerCase()
    .replace(/\b(?:ignore|skip|exclude|do not need|don't need|not interested in|no need for)\s+[^,;.\n]+/g,'');
  const product=purchaseProfiles.has(profile);
  const situation=product?(Object.hasOwn(ownership,report.situation)?report.situation:
    /\bupgrad/i.test(intent+' '+names)?'upgrade':/\b(keep(?:ing)? (?:my|our|current|existing|what|the current)|already own|my current)\b/i.test(intent)||options.some(o=>/^keep\b/i.test(o.name))?'keep':
    /\b(buy|buying|purchase|new purchase)\b/i.test(intent+' '+names)?'buy':''): '';
  const budget=Number.isFinite(report.decisionLimits?.budget);
  const context=intent+(budget?' budget':'');
  const base=suggestedCriteria({...report,context});
  const {weights,mixed}=base;
  const domain=mixed.crossType?'mixed':profile==='general'&&/\b(software|saas|apps?)\b/i.test(context+' '+names)?'service':profile;
  const text=context+(situation==='upgrade'?' upgrade':situation==='keep'?' keeping':'');
  const raise=(...keys)=>keys.forEach(k=>{if(weights[k]>0)weights[k]=5;});
  if(['headphones','transport','service'].includes(domain)&&!/benchmark|throughput|latency/.test(text))delete weights.performance;
  if(domain==='phone'&&/everyday|daily use|photo|camera/.test(text)&&!/playback|watch|movie|stream|battery|endurance/.test(text)){
    weights.playback=2;
    weights.streamed=1;
  }
  if(domain==='transport'&&/occasional|irregular|rarely/.test(text)&&!/commut|travel time/.test(text))weights.commute=1;
  if(domain==='laptop'){
    if(/college|student|campus|course/.test(text))raise('weight','web');
    if(/editing|render|large project/.test(text))raise('ram','ssd');
    if(report.decisionLimits?.limits?.ram)raise('ram');
    if(report.decisionLimits?.limits?.ssd)raise('ssd');
  }
  if(domain==='housing'){
    if(/student|campus/.test(text))raise('commute');
    if(/remote|work from home/.test(text)){
      raise('area');
      if(!/commute|walk|travel time/.test(text))weights.commute=0;
    }
  }
  if(domain==='headphones'&&/study|studying|long session/.test(text))raise('listening');
  if(domain==='transport'&&/daily|work|late|punctual/.test(text))raise('commute');
  if(situation)raise('price');
  const old=Object.entries(base.customPriorities);
  const customPriorities={},details={},checks=[];
  const add=(label,group,basis,w)=>{
    const key='custom-'+(Object.keys(customPriorities).length+1);
    customPriorities[key]={label,group,ratings:{}};
    weights[key]=w;
    details[key]=basis;
  };
  const required=(report.requirements||'').toLowerCase();
  const relevance=([,rx,label])=>2*Number(!!required&&rx.test(required))+Number(intent.includes(label.toLowerCase()));
  const matches=topics.filter(([scope,rx])=>scope==='product'?['upgrade','keep'].includes(situation):
    scope.split(' ').includes(domain)&&rx.test(text||' '))
    .sort((a,b)=>relevance(b)-relevance(a));
  // Offer a short starting point when the user has supplied names only.
  const prompts={phone:'smooth battery',laptop:'software',headphones:'comfort sound',housing:'lease resident',transport:'flexible',service:'features limits'};
  if(!intent&&!situation&&prompts[domain]){
    for(const t of topics)if(t[0].split(' ').includes(domain)&&t[3]!=='cost'&&t[1].test(prompts[domain])&&!matches.includes(t))matches.push(t);
  }
  for(const [key] of old)delete weights[key];
  // Keep explicit priorities ahead of secondary prompts. No duplicate topic votes.
  const reserved=Math.min(5,matches.filter(t=>t[3]!=='cost'&&relevance(t)>=2).length);
  for(const [,p] of old){
    if(Object.keys(customPriorities).length>=5-reserved)break;
    // A feature-specific preference is already captured by its own topic.
    // A second generic flexibility factor would take a slot and a group weight.
    if(product&&p.label==='Convenience and flexibility'&&
      /\b(?:charg(?:e|ing)|camera|lens|photo|video)\b[^,;.\n]{0,32}\b(?:flexibility|convenience)\b/.test(intent))continue;
    if(matches.some(([, ,label,g])=>g===p.group&&(g!=='personal'||label===p.label))||
      (domain==='headphones'&&p.label==='Call quality'&&matches.some(t=>t[2]==='Microphone clarity'))||
      (domain==='housing'&&p.label==='Safety and security'&&/privacy/.test(text)&&!/safety|security/.test(text)))continue;
    add(p.label,p.group,'Your assessment · same goal and conditions for both options',4);
  }
  for(const [,rx,label,group,basis] of matches){
    // Cost totals and trip counts already have dedicated controls. Never score them twice.
    if(group==='cost'){
      checks.push({label,evidence:basis,kind:'measurable',group,key:mixed.combinedCosts?'total':
        profile==='housing'?'rent':profile==='transport'?'trip':'price'});
      continue;
    }
    if(Object.keys(customPriorities).length>=5)continue;
    const direct=label.toLowerCase().split(/ and | vs /).some(part=>intent.includes(part))||
      old.some(([,p])=>p.group===group&&group!=='personal'&&group!=='comfort');
    add(label,group,basis,direct?4:rx.test(text)?3:2);
  }
  if(mixed.differentTravel&&/\b(car|vehicle|driving|owning)\b/i.test(names)){
    checks.push({label:'Ownership costs and fares',group:'cost',kind:'measurable',key:'total',
      evidence:'Scenario · compare purchase less resale, insurance, fuel, parking and upkeep with fares for matching routes and hours'});
  }
  if((mixed.crossType||mixed.differentTravel)&&Object.keys(customPriorities).length)weights.personal=0;
  const factors=Object.keys(weights).filter(k=>criterionInfo(k,{customPriorities})?.direction).map(key=>{
    const info=criterionInfo(key,{customPriorities}),label=info.label;
    const id=key.startsWith('custom-')?'topic:'+label:key;
    const override=overrides[id];
    if(Number.isInteger(override)&&override>=0&&override<=5)weights[key]=override;
    const basis=details[key]||info.basis;
    const group=criterionGroup(key,{customPriorities});
    const kind=details[key]?(/^(Test|Measurement)/.test(basis)?'measurable':'qualitative'):key==='personal'?'qualitative':'measurable';
    const source=key==='total'?'Cost scenario':group==='cost'||key==='deposit'?'Quote or terms':
      key==='personal'?'Personal assessment':['performance','batteryTest','commute'].includes(key)?'Matched test':'Specification or document';
    const evidence=details[key]||source+' · '+basis;
    return {id,key,label,group,kind,evidence,weight:weights[key],pending:!!details[key]};
  });
  const summary=situation==='upgrade'?'Upgrade · compare the extra cost with improvements you would use':
    situation==='keep'?'Keep or replace · check remaining needs and repair costs':
    situation==='buy'?'Buying · compare equivalent offers and purchase terms':'';
  return {weights,customPriorities,mixed,factors,checks,situation,summary:summary||(mixed.crossType||mixed.differentTravel?'Different ways to meet the same goal':'')};
}
