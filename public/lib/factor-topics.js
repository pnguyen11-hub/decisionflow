// Only these public subjects may be used in a search. Custom labels,
// user text, actual limits and personal ratings never become query text.
const topics = {
  support:['Remaining software support','software support end date',/software support|support ends|security updates|eligible for upgrade/i],
  smoothness:['Display smoothness','display refresh rate scrolling',/refresh rate|\b\d+\s*Hz\b.*(?:display|screen)|scroll(?:ing)?|display smoothness/i],
  sunlight:['Outdoor brightness','outdoor display brightness nits',/sunlight|outdoor.*brightness|brightness.*outdoor|outdoor visibility/i],
  charging:['Charging time','charging time charger test',/\b(?:fast.charge|charg(?:e|ing) (?:time|in|speed|test)|recharge|charging.*minutes?|minutes?.*charg)/i],
  endurance:['Everyday battery life','mixed use battery rundown brightness test',/\bbattery\b|runtime|endurance|lasts? (?:all|a full) day/i],
  camera:['Camera flexibility','camera front ultra wide low light video',/\b(?:ultra[ -]?wide|front(?:.facing)? camera|telephoto|selfies?|macro photography|optical zoom|video recording|low.light|night mode|camera (?:test|quality)|portraits?)\b/i],
  apps:['Required apps and software','operating system application compatibility',/\b(?:operating system|software requirements|macOS|windows \d+|linux|chromeos|app compatibility|supported applications)\b/i],
  display:['Display quality','display color coverage calibration test',/color space|colo[u]?r accuracy|calibrat|\bsrgb\b|DCI.P3|color gamut|delta E/i],
  build:['Build quality','durability build quality',/\b(?:chassis|hinge|build quality|durability|flexing)\b/i],
  export:['Sustained export performance','sustained video export render benchmark',/export|rendering|encoding|throttl/i],
  noise:['Noise cancellation','noise cancellation attenuation test',/noise cancell|active noise reduction|attenuation|\bANC\b/i],
  comfort:['Long-session comfort','long sessions comfort pressure',/comfort|pressure|ear fatigue|pinch|sore|hurts?|long sessions/i],
  fit:['Secure fit during movement','running workout secure fit',/stays? in|secure fit|fell out|stayed in|slip|running|workout|exercise|ear tips/i],
  sweat:['Sweat resistance','sweat resistance IP rating',/sweat|water resistance|\bIP[X0-6][0-9]\b/i],
  sound:['Sound quality','sound quality listening test',/sound quality|audio quality|treble|bass|soundstage/i],
  mic:['Microphone clarity','microphone call quality noise test',/microphone|voice clarity|call quality|muffled/i],
  wireless:['Connectivity','connection stability latency switching',/disconnect|dropouts?|connection|bluetooth|switching devices|latency/i],
  fees:['Monthly cost with fees','required monthly fees utilities occupancy',/\b(?:mandatory fees?|required (?:monthly )?fees?|utilities|monthly (?:fees?|charges?)|per (?:bed|person|unit)|fees included|rent includes)\b/i],
  ownership:['Ownership costs and fares','fixed costs per trip fares',/\bmpg\b|miles per gallon|\bfare|fuel economy|insurance costs|parking fees|tips/i],
  lease:['Lease conditions','lease dates terms termination',/\blease\b|termination|sublet|occupancy|move.in|move.out/i],
  internet:['Internet for work','building internet speed peak hours',/\b(?:internet|Wi-Fi|broadband|Mbps|fiber|video calls)\b/i],
  privacy:['Privacy','private room shared spaces',/shared (?:room|space|bath)|private (?:room|bath)|privacy|roommates?/i],
  amenities:['Amenities and access','amenities parking laundry access',/parking|gym|laundry|amenit/i],
  maintenance:['Maintenance response','maintenance repair response',/maintenance|repairs?|landlord|service request/i],
  quiet:['Resident experience and noise','resident noise quiet hours',/resident|noise|noisy|quiet|sleep|thin walls|soundproof/i],
  arrival:['Dependable arrival','wait times delays on time',/pickup|wait(?:ed|ing| time)|late\b|delays?|on.time|arrival/i],
  flexibility:['Flexibility and convenience','departure availability parking wait time',/parking|wait times?|pickup|availability|scheduling|cancel/i],
  features:['Required features','plan features collaboration',/features?|collaborat|team access|role.based|sharing|workflow/i],
  ease:['Ease of use','ease of use setup',/ease of use|easy|difficult|learning curve|setup|onboarding/i],
  quota:['Plan limits','plan tier usage limits seats',/seats?|per user|usage limits?|quota|limits? (?:of|to)|storage limit|monthly allowance/i],
  integration:['Compatibility','integration supported platforms',/compatible|compatibility|integrat|supported platforms|sync/i],
  uptime:['Service reliability','uptime incident history outages',/outage|uptime|incident|reliability|downtime/i],
  outcome:['Ability to meet the same goal','outcomes requirements limitations',/outcomes?|completion|requirements?|deliverables?|results? of/i],
  learning:['Learning effort','learning time practice requirements',/learning|practice|training|hours per week|completion time/i],
  schedule:['Schedule flexibility','availability schedule cancellation',/schedule|opening hours|self.paced|availability|cancell?ation/i],
  reliability:['Reliability and maintenance','long term reliability repairs',/reliab|maintenance|failure|repair|crash|disconnect|broke|overheat/i]
};
const aliases = {
  'Photo and video quality':'camera','Call quality':'mic','Compatibility with my needs':'integration',
  // Only the transport-specific "Flexibility and convenience" topic above
  // warrants a search for parking, availability and wait times.
  'Comfort and noise':'comfort'
};
export const topicKeys=Object.keys(topics);
export const topicFor=label=>Object.hasOwn(aliases,label)?aliases[label]:topicKeys.find(k=>topics[k][0]===label);
export const topicLabel=key=>topics[key]?.[0];
export const searchTerms=key=>topics[key]?.[1];
export const matchesTopic=(key,text)=>Object.hasOwn(topics,key)&&topics[key][2].test(text);
