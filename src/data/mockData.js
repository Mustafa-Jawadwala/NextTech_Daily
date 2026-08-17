/**
 * NewsMind AI — Curated Article Set
 * Every page reads from this single dataset so that a news card clicked
 * on the Dashboard resolves to the *same* article on the News Details
 * page. Live results from the backend (see useNewsFeed) are merged on
 * top of this set rather than replacing it.
 */

export const CATEGORIES = [
  { id: "world", label: "World", icon: "globe" },
  { id: "ai", label: "Artificial Intelligence", icon: "brain-circuit" },
  { id: "tech", label: "Technology", icon: "cpu" },
  { id: "business", label: "Business", icon: "trending-up" },
  { id: "science", label: "Science", icon: "flask-conical" },
  { id: "health", label: "Health", icon: "heart-pulse" },
  { id: "sports", label: "Sports", icon: "trophy" },
  { id: "politics", label: "Politics", icon: "landmark" },
  { id: "climate", label: "Climate", icon: "cloud-sun" },
];

export const COUNTRIES = [
  { code: "US", label: "United States" },
  { code: "GB", label: "United Kingdom" },
  { code: "IN", label: "India" },
  { code: "JP", label: "Japan" },
  { code: "DE", label: "Germany" },
  { code: "BR", label: "Brazil" },
  { code: "ZA", label: "South Africa" },
  { code: "AU", label: "Australia" },
];

export const SOURCES = ["Reuters", "Associated Press", "Bloomberg", "The Guardian", "Al Jazeera", "Nikkei", "AFP"];

/**
 * sentiment: "positive" | "negative" | "neutral" — drives the AI Sentiment badge color
 * aiSummary: what the "AI Summary" panel/button shows
 * aiSimple: what the "Explain Like I'm 15" panel shows
 */
export const ARTICLES = [
  {
    id: "a1",
    title: "Global chip alliance announces $40B fund for next-gen semiconductor plants",
    category: "tech",
    country: "US",
    source: "Reuters",
    publishedAt: "2026-07-31T05:20:00Z",
    cover: "https://images.unsplash.com/photo-1518770660439-4636190af475?q=80&w=1200&auto=format&fit=crop",
    sentiment: "positive",
    aiSummary:
      "A coalition of chipmakers and governments pledged $40 billion to build new fabrication plants, aiming to cut reliance on any single region for advanced semiconductors.",
    aiSimple:
      "Big companies and countries are putting a huge pile of money together to build more computer-chip factories in different places, so the world isn't stuck relying on just one place if something goes wrong there.",
    trending: true,
  },
  {
    id: "a2",
    title: "Central banks signal coordinated pause as inflation cools across major economies",
    category: "business",
    country: "GB",
    source: "Bloomberg",
    publishedAt: "2026-07-31T03:10:00Z",
    cover: "https://images.unsplash.com/photo-1526304640581-d334cdbbf45e?q=80&w=1200&auto=format&fit=crop",
    sentiment: "neutral",
    aiSummary:
      "Major central banks hinted they'll hold interest rates steady next quarter after inflation data came in below forecasts in the US, UK, and Eurozone.",
    aiSimple:
      "Prices have been rising more slowly lately, so the people in charge of interest rates (the extra cost on loans) are planning to leave things as they are for now instead of changing them.",
    trending: true,
  },
  {
    id: "a3",
    title: "Coastal flooding displaces thousands as monsoon systems intensify over South Asia",
    category: "climate",
    country: "IN",
    source: "Al Jazeera",
    publishedAt: "2026-07-30T22:45:00Z",
    cover: "https://images.unsplash.com/photo-1523805009345-7448845a9e53?q=80&w=1200&auto=format&fit=crop",
    sentiment: "negative",
    aiSummary:
      "Heavy monsoon rainfall triggered severe coastal flooding, displacing thousands of residents and prompting emergency evacuations across low-lying districts.",
    aiSimple:
      "Really heavy rain caused flooding along the coast, and a lot of people had to leave their homes quickly to stay safe until the water goes back down.",
    trending: false,
  },
  {
    id: "a4",
    title: "New gene-editing trial shows promise in reversing early-stage vision loss",
    category: "health",
    country: "DE",
    source: "AFP",
    publishedAt: "2026-07-30T18:00:00Z",
    cover: "https://images.unsplash.com/photo-1576091160399-112ba8d25d1d?q=80&w=1200&auto=format&fit=crop",
    sentiment: "positive",
    aiSummary:
      "A phase-2 clinical trial reported that a gene-editing therapy partially restored vision in patients with an inherited form of early-stage retinal degeneration.",
    aiSimple:
      "Doctors tested a new treatment that edits genes, and it actually helped some patients see a bit better again — an early but encouraging result.",
    trending: false,
  },
  {
    id: "a5",
    title: "Regional elections tighten as coalition talks stall in three key provinces",
    category: "politics",
    country: "BR",
    source: "Associated Press",
    publishedAt: "2026-07-30T14:30:00Z",
    cover: "https://images.unsplash.com/photo-1541872703-74c5e44368f9?q=80&w=1200&auto=format&fit=crop",
    sentiment: "neutral",
    aiSummary:
      "Coalition negotiations broke down in three provinces ahead of regional elections, raising the possibility of prolonged political deadlock.",
    aiSimple:
      "Political parties couldn't agree on teaming up in three areas before an election, which means it might take longer than usual to form a government there.",
    trending: false,
  },
  {
    id: "a6",
    title: "Astronomers detect an unusually fast-spinning neutron star in nearby galaxy",
    category: "science",
    country: "AU",
    source: "Nikkei",
    publishedAt: "2026-07-29T09:15:00Z",
    cover: "https://images.unsplash.com/photo-1462331940025-496dfbfc7564?q=80&w=1200&auto=format&fit=crop",
    sentiment: "positive",
    aiSummary:
      "Researchers identified a neutron star spinning far faster than typical models predict, offering new clues about extreme stellar collapse.",
    aiSimple:
      "Scientists found a super-dense dead star spinning incredibly fast — faster than expected — which helps them understand what happens when giant stars collapse.",
    trending: true,
  },
  {
    id: "a7",
    title: "Underdog club stuns league leaders in dramatic final-minute comeback",
    category: "sports",
    country: "GB",
    source: "The Guardian",
    publishedAt: "2026-07-29T21:00:00Z",
    cover: "https://images.unsplash.com/photo-1508098682722-e99c43a406b2?q=80&w=1200&auto=format&fit=crop",
    sentiment: "positive",
    aiSummary:
      "A last-minute goal completed a stunning comeback for the league's bottom-placed club against the reigning champions.",
    aiSimple:
      "A team that usually loses fought back at the very end of the game and beat the best team in the league — a big surprise for everyone watching.",
    trending: false,
  },
  {
    id: "a8",
    title: "Drought conditions force water rationing across major Southern African cities",
    category: "climate",
    country: "ZA",
    source: "Reuters",
    publishedAt: "2026-07-29T07:40:00Z",
    cover: "https://images.unsplash.com/photo-1615397349754-cfa2066a298e?q=80&w=1200&auto=format&fit=crop",
    sentiment: "negative",
    aiSummary:
      "Prolonged drought has pushed several major cities to introduce strict water rationing, with reservoir levels at historic lows.",
    aiSimple:
      "It hasn't rained enough for a long time, so cities are now limiting how much water people can use because their water storage is running low.",
    trending: true,
  },

  /* ---- AI & Technology (Dashboard focus set) ---- */
  {
    id: "a9",
    title: "Lawmakers unveil draft framework for cross-border AI model oversight",
    category: "ai",
    country: "GB",
    source: "Reuters",
    publishedAt: "2026-08-01T11:05:00Z",
    cover: "https://images.unsplash.com/photo-1620712943543-bcc4688e7485?q=80&w=1200&auto=format&fit=crop",
    sentiment: "neutral",
    aiSummary:
      "A proposed international framework would require frontier AI labs to disclose training compute and undergo pre-deployment safety testing above a set capability threshold.",
    aiSimple:
      "Governments are drafting shared rules so that any company building very powerful AI has to test it for safety and report details before releasing it, no matter which country it's built in.",
    trending: true,
  },
  {
    id: "a10",
    title: "Startup's on-device model claims frontier reasoning at a fraction of the size",
    category: "ai",
    country: "US",
    source: "Bloomberg",
    publishedAt: "2026-08-01T08:40:00Z",
    cover: "https://images.unsplash.com/photo-1677442136019-21780ecad995?q=80&w=1200&auto=format&fit=crop",
    sentiment: "positive",
    aiSummary:
      "A San Francisco startup released a compact language model that reportedly matches larger frontier systems on reasoning benchmarks while running entirely on-device.",
    aiSimple:
      "A small company made an AI model that's much smaller than the big ones but is still really good at solving problems — and it can run directly on your phone or laptop instead of needing the internet.",
    trending: true,
  },
  {
    id: "a11",
    title: "Hospitals begin piloting AI diagnostic assistant for early cancer detection",
    category: "ai",
    country: "JP",
    source: "Nikkei",
    publishedAt: "2026-07-31T20:15:00Z",
    cover: "https://images.unsplash.com/photo-1576091160550-2173dba999ef?q=80&w=1200&auto=format&fit=crop",
    sentiment: "positive",
    aiSummary:
      "A network of hospitals began a pilot program using an AI model to flag early-stage cancer indicators in imaging scans, aiming to cut diagnostic wait times significantly.",
    aiSimple:
      "Some hospitals are testing an AI tool that looks at medical scans and helps doctors spot early signs of cancer faster, so patients don't have to wait as long to find out results.",
    trending: false,
  },
  {
    id: "a12",
    title: "Quantum processor hits new milestone in stable error-corrected qubits",
    category: "tech",
    country: "DE",
    source: "AFP",
    publishedAt: "2026-07-31T15:50:00Z",
    cover: "https://images.unsplash.com/photo-1635070041078-e363dbe005cb?q=80&w=1200&auto=format&fit=crop",
    sentiment: "positive",
    aiSummary:
      "Researchers demonstrated a quantum processor sustaining error-corrected logical qubits for a record duration, a key step toward practical quantum computing.",
    aiSimple:
      "Scientists kept a quantum computer's fragile calculations stable for longer than ever before — an important step toward quantum computers actually being useful someday.",
    trending: false,
  },
  {
    id: "a13",
    title: "Major cloud provider confirms breach exposing enterprise API credentials",
    category: "tech",
    country: "US",
    source: "The Guardian",
    publishedAt: "2026-07-31T12:20:00Z",
    cover: "https://images.unsplash.com/photo-1550751827-4bd374c3f58b?q=80&w=1200&auto=format&fit=crop",
    sentiment: "negative",
    aiSummary:
      "A widely used cloud provider disclosed a breach that exposed API credentials for a subset of enterprise customers, prompting urgent key-rotation advisories.",
    aiSimple:
      "A big cloud company got hacked, and some business customers' secret access keys were exposed, so those companies now need to quickly change their keys to stay safe.",
    trending: true,
  },
  {
    id: "a14",
    title: "Warehouse robotics firm reports first fully autonomous overnight shift",
    category: "tech",
    country: "IN",
    source: "Associated Press",
    publishedAt: "2026-07-31T04:05:00Z",
    cover: "https://images.unsplash.com/photo-1591370874773-6702e8f12fd8?q=80&w=1200&auto=format&fit=crop",
    sentiment: "neutral",
    aiSummary:
      "A logistics automation company ran its first fully autonomous overnight warehouse shift with no human staff present, citing improvements in fleet coordination software.",
    aiSimple:
      "A warehouse ran an entire night shift using only robots, with no people needed on-site, because their robot-coordination software got good enough to handle it alone.",
    trending: false,
  },
];

/**
 * Full article body copy, keyed by article id. Kept as a separate map
 * (rather than a field on each article) so the ARTICLES list above stays
 * scannable — this is the "read more" content shown on News Details.
 */
export const ARTICLE_CONTENT = {
  a1: [
    "The consortium, which includes six major chipmakers and backing from three national governments, says construction on the first two facilities will begin within eighteen months. Officials framed the fund as a direct response to recent supply disruptions that rippled through automotive and consumer electronics manufacturing.",
    "Industry analysts note that advanced fabrication capacity remains heavily concentrated in a small number of facilities worldwide, making the sector vulnerable to localized disruptions — from natural disasters to geopolitical tension. Diversifying that footprint has become a stated priority across multiple governments over the past two years.",
    "Executives involved in the deal say the new plants will focus on nodes below 3 nanometers, targeting applications in AI accelerators and next-generation mobile processors. Hiring for specialized technical roles is expected to begin as early as next quarter.",
  ],
  a2: [
    "Policymakers at three of the world's largest central banks issued near-identical language this week, signaling a coordinated pause after a run of inflation prints came in below expectations. The shift marks a notable change in tone from earlier in the year.",
    "Economists caution that a pause is not the same as a pivot — officials were careful to leave room to resume tightening if price pressures reaccelerate, particularly in housing and services, which have proven stickier than goods inflation.",
    "Markets responded with modest gains, though traders noted the reaction was measured given how widely the pause had already been anticipated in recent weeks.",
  ],
  a3: [
    "Rainfall totals in several coastal districts exceeded the monthly average within a 48-hour window, overwhelming drainage systems that were already strained from an earlier storm cycle. Emergency services report thousands moved to temporary shelters.",
    "Local officials say the immediate priority is restoring clean water access and clearing blocked roadways to allow aid convoys through. Several low-lying neighborhoods remain inaccessible by vehicle.",
    "Climate researchers point to this event as consistent with a broader pattern of intensifying monsoon variability across the region over the past decade, though they caution against attributing any single storm directly to long-term trends.",
  ],
  a4: [
    "The phase-2 trial enrolled 64 participants with an inherited form of early-stage retinal degeneration, a condition that currently has no approved reversal treatment. Roughly 70% of participants showed measurable improvement in visual acuity tests after six months.",
    "Researchers caution that the sample size remains small and that longer-term follow-up is needed to understand durability of the effect and any delayed side effects, but call the early signal 'the most promising we've seen in this class of therapy.'",
    "A larger phase-3 trial is expected to begin recruitment next year, pending regulatory sign-off in two of the three countries where the therapy was tested.",
  ],
  a5: [
    "Coalition talks collapsed after disagreements over budget allocation and regional infrastructure spending, according to officials close to the negotiations. The breakdown affects three provinces that together represent roughly a fifth of the national electorate.",
    "Political analysts say a prolonged deadlock could delay key legislation, including a pending infrastructure bill that had bipartisan support before talks stalled.",
    "Both major coalitions have signaled willingness to resume discussions before the formal election period begins, though neither has proposed a concrete timeline.",
  ],
  a6: [
    "The neutron star, located roughly 30,000 light-years away, completes a full rotation in under two milliseconds — placing it among the fastest-spinning stellar remnants ever recorded.",
    "Researchers used a combination of radio and X-ray observations to confirm the rotation rate, ruling out several alternative explanations for the signal before publishing their findings.",
    "The discovery could help refine models of how extremely dense stellar cores behave under conditions that can't be replicated in any laboratory on Earth.",
  ],
  a7: [
    "Trailing by a goal heading into stoppage time, the league's bottom-placed side scored twice in the final four minutes to complete one of the most dramatic comebacks of the season.",
    "The result leaves the reigning champions winless in three consecutive matches, raising questions about squad fatigue heading into a congested fixture schedule.",
    "Fans and pundits alike called it one of the most memorable finishes in recent memory, with highlight clips circulating widely within hours of the final whistle.",
  ],
  a8: [
    "Reservoir levels in the affected region have dropped to their lowest point in over a decade, prompting officials to introduce scheduled water rationing across several major metropolitan areas.",
    "Agricultural producers in surrounding areas report significant crop stress, with some warning of reduced yields heading into the next harvest season if conditions don't improve.",
    "Authorities are urging residents to reduce non-essential water use and have accelerated planned investment in desalination infrastructure originally scheduled for later this decade.",
  ],
  a9: [
    "The draft framework, developed jointly by regulators from several major economies, would require any AI lab training models above a defined compute threshold to disclose training details and undergo independent safety evaluation before public release.",
    "Supporters argue the approach targets systemic risk without imposing burdens on smaller developers, since the threshold is calibrated to capture only the largest frontier training runs.",
    "Some industry groups have pushed back, arguing that compute-based thresholds may quickly become outdated as training techniques grow more efficient. A public comment period is expected to open within weeks.",
  ],
  a10: [
    "The model, roughly a tenth the size of comparable frontier systems, reportedly matches or exceeds them on several published reasoning benchmarks while running entirely on consumer hardware with no internet connection required.",
    "The startup credits a combination of training data curation and a new distillation technique for the efficiency gains, though it has not yet released a full technical paper detailing the method.",
    "Independent researchers say they're eager to verify the benchmark claims once the model weights are made available, noting that on-device performance claims in this space have sometimes proven difficult to reproduce.",
  ],
  a11: [
    "The pilot program equips radiologists with an AI tool that flags regions of interest in imaging scans for closer review, rather than issuing diagnoses directly — a design choice the hospital network says was central to gaining physician buy-in.",
    "Early internal data suggests the tool has helped shorten average time-to-flag for suspicious findings, though the hospital network has not yet published peer-reviewed results.",
    "The program will expand to two additional facilities next quarter, with a formal efficacy study planned for later this year.",
  ],
  a12: [
    "The research team sustained multiple logical qubits in an error-corrected state for a duration roughly triple the previous published record, a threshold widely seen as necessary for practical quantum applications.",
    "Error correction remains one of the central engineering challenges in quantum computing, since individual qubits are extremely sensitive to environmental noise and tend to lose their quantum state within fractions of a second.",
    "The team says the next milestone is demonstrating the same stability across a larger array of logical qubits, a step still considered years away from commercial viability.",
  ],
  a13: [
    "The provider disclosed that an internal misconfiguration exposed a subset of enterprise API credentials for approximately 72 hours before the issue was detected and patched.",
    "Affected customers have been notified directly and advised to rotate all potentially exposed keys immediately. The company says it has found no evidence yet of credential misuse but is continuing its investigation.",
    "Security researchers note the incident underscores ongoing concerns about configuration management at scale, even among providers with mature security practices.",
  ],
  a14: [
    "The overnight shift, spanning roughly seven hours, involved coordinated picking, packing, and loading operations handled entirely by an autonomous robotic fleet, with human staff only present for the shift changeover.",
    "The company says improvements to its fleet-coordination software — which manages task allocation and collision avoidance across dozens of units simultaneously — were the key enabler, rather than any single hardware upgrade.",
    "Labor representatives have raised questions about the implications for overnight staffing levels going forward; the company says it does not plan workforce reductions in the near term.",
  ],
};

