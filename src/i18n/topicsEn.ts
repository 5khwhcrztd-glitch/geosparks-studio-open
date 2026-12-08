// 研迹 · 课题库英文覆盖层（2026-11-03，为对接哈佛 LabXchange 国际化而建）
// 设计：不动中文单一数据源 topics.json，按 topicId + stepId 叠加英文。
// 合并逻辑见 src/i18n/index.ts 的 localizeTopic()：无英文时自动回退中文。
// 注意：英文译文建议上线前请母语者通读一遍。

export type TopicEn = {
  title: string;
  direction: string;
  difficulty: string;
  summary: string;
  children?: Record<string, { title: string; desc: string }>;
};

export const topicsEn: Record<string, TopicEn> = {
  'TOPIC-001': {
    title: 'Embodied Inspection Robot: Chassis Design with Raspberry Pi & OpenCV',
    direction: 'Mobile Robotics + Object Detection',
    difficulty: 'Advanced',
    summary: 'Build a vision-following robot from scratch with Raspberry Pi and open-source YOLOv8, completing the full engineering loop of "perception — coordinate solving — motion control", and compile a presentable, defensible portfolio.',
    children: {
      'STEP-00': { title: 'Phase 1: Scoping & technical route', desc: 'Review the reference material, define the goal, the default and extended scope and the hardware list, then upload the proposal to the evidence chain.' },
      'STEP-01': { title: 'Phase 2: Visual perception & target tracking', desc: 'Detect obstacles and track targets with a lightweight YOLOv8 model, output pixel coordinates, and log detection performance under different lighting and distances.'},
      'STEP-02': { title: 'Phase 3: Motion control & parameter tuning', desc: 'Convert visual target coordinates into chassis motion commands; tune parameters for stable following and basic obstacle avoidance.'},
      'STEP-03': { title: 'Phase 4: Hardware selection & chassis assembly', desc: 'Assemble the Raspberry Pi 4B and mecanum-wheel chassis, set up Ubuntu Linux and OpenCV, and learn wiring and power-safety practices.'},
      'STEP-04': { title: 'Phase 5: Final report & portfolio', desc: 'Compile architecture diagrams and tuning logs into a portfolio showing the complete "problem — analysis — improvement" cycle.'},
      'STEP-DEF': { title: 'Phase 6: Defence & endorsement application', desc: 'Record a 5–8 minute defence video, assemble the evidence chain and apply for expert endorsement.' }
    }
  },
  'TOPIC-002': {
    title: 'AI Landslide Susceptibility Assessment of Mentougou, Beijing',
    direction: 'Big Data + Geography',
    difficulty: 'Upper-intermediate',
    summary: 'Give mountains an AI health check: build samples from 8 classes of open data (30m DEM, rainfall, etc.), train a LightGBM susceptibility model, map landslide risk, and validate predictions against public historical points.',
    children: {
      'STEP-00': { title: 'Phase 1: Scoping & technical route', desc: 'Review the reference material, define the goal, the default and extended scope and the hardware list, then upload the proposal to the evidence chain.' },
      'STEP-01': { title: 'Phase 2: Multi-source data & gridding', desc: 'Download open 30m DEM and rainfall data for Mentougou, learn QGIS basics, clip the study area and complete grid sampling.'},
      'STEP-02': { title: 'Phase 3: Model building & training', desc: 'Build and train a LightGBM model, analyze feature importance, and discuss class-imbalance effects on predictions and how to address them.'},
      'STEP-03': { title: 'Phase 4: GIS risk heat map', desc: 'Map model outputs in QGIS to produce a graded landslide susceptibility map.'},
      'STEP-04': { title: 'Phase 5: Validation & analysis report', desc: 'Validate the hit rate (target: no lower than 70%) with held-out public historical points and write a student report (with model evidence, for reference only — not official advice).'},
      'STEP-DEF': { title: 'Phase 6: Defence & endorsement application', desc: 'Record a 5–8 minute defence video, assemble the evidence chain and apply for expert endorsement.' }
    }
  },
  'TOPIC-003': {
    title: 'Personal Carbon-Footprint AI Advisor: Tool Design & Small-Sample Trial',
    direction: 'Carbon + LLM',
    difficulty: 'Entry / Intermediate',
    summary: 'Build a mini-program that computes daily carbon footprints from public emission factors, generates personalized reduction advice with an LLM, and test its nudge effect in an exploratory small-sample behavior study.',
    children: {
      'STEP-01': { title: 'Phase 1: Emission factors & calculation model', desc: 'Compile public carbon factors for meals, commuting and electricity with every source cited; implement real-time backend calculation.' },
      'STEP-02': { title: 'Phase 2: Prompt design & advice generation', desc: 'Build prompt templates from user data, call an LLM for personalized tips, and manually review advice for soundness and safety.' },
      'STEP-03': { title: 'Phase 3: Mini-program front end', desc: 'Build Taro/React visual cards, a check-in calendar and trend charts.' },
      'STEP-04': { title: 'Phase 4: Small-sample behavior study', desc: 'Run a 2-week exploratory trial with 10–15 classmates, compare records, and discuss the tool\'s nudge effect and research limitations in a behavior observation report.' }
    }
  },
  'TOPIC-004': {
    title: 'Comparing Forecast Errors Across Sources: Open Data, App Forecasts and On-Site Readings',
    direction: 'AI + Atmosphere (data validation)',
    difficulty: 'Intermediate',
    summary: 'Skip the giant weather models that cannot be reproduced on an ordinary laptop. Instead compare open reanalysis/weather data, weather-app forecasts and optional on-site readings for one location over the next 1–3 days, score temperature or precipitation with RMSE/MAE, and analyse which weather types produce the largest errors. Validation goal: at least 14 days of paired samples plus an error table broken down by weather type. Zero or near-zero materials. Claiming to replace a professional weather service is prohibited.',
    children: {
      'STEP-00': { title: 'Phase 1: Scoping & data-source selection', desc: 'Pick the location and variable (temperature or precipitation), fix the open data source, how app forecasts are logged and any on-site measurement, and state clearly that this is not operational forecasting.' },
      'STEP-01': { title: 'Phase 2: Data-collection protocol', desc: 'Fix the daily observation time and format, collect at least 14 consecutive days, and archive raw spreadsheets or exports on the evidence chain.' },
      'STEP-02': { title: 'Phase 3: Error metrics & case analysis', desc: 'Compute RMSE/MAE or an equivalent, break results down by weather type (rain vs. clear, warming vs. cooling), then take the worst-error days and discuss causes and data limitations.' },
      'STEP-04': { title: 'Phase 4: Report, defence & endorsement application', desc: 'Submit data, charts and a report whose teaching-level conclusions are clearly bounded; assemble the evidence chain and defence video, then apply for endorsement.' }
    }
  },
  'TOPIC-005': {
    title: 'Microplastic Image Classification via Transfer Learning: A Phone-Based Small-Sample Study',
    direction: 'Environmental Vision AI',
    difficulty: 'Intermediate',
    summary: 'Turn a phone into a "microplastic hunter": capture filter-membrane microscopy images with a clip-on lens, label five particle morphotypes, fine-tune ResNet50 to test small-sample feasibility, and benchmark against human labeling speed.',
    children: {
      'STEP-01': { title: 'Phase 1: Imaging & dual independent labeling', desc: 'Set up the phone microscopy rig and collect 300 microplastic images; two labelers annotate fiber/fragment classes independently, compute inter-annotator agreement and arbitrate disputed samples.'},
      'STEP-02': { title: 'Phase 2: ResNet50 transfer-learning fine-tune', desc: 'On Colab, split train/val/test 8:1:1, freeze the backbone and fine-tune the classification head, handling class imbalance.'},
      'STEP-MID': { title: 'Phase 3: Process log & mid-point review', desc: 'Archive both earlier phases — data, mistakes and open questions — compare them with the proposal, and upload a mid-point summary as the middle anchor of the evidence chain.' },
      'STEP-03': { title: 'Phase 4: Confusion matrix & efficiency', desc: 'Interpret confusable classes morphologically; compare model vs. human labeling time and discuss the method\'s applicability boundaries.'}
    }
  },
  'TOPIC-006': {
    title: 'Vision-Language Models for Waste-Image Classification: Zero-Shot vs. Fine-Tuned Performance',
    direction: 'Vision LLM + Desktop Arm (arm is an optional extension)',
    difficulty: 'Advanced',
    summary: 'Run the classification track itself: build a small labelled waste-image set, use CLIP-style vision-language models zero-shot or with lightweight LoRA fine-tuning, and measure accuracy plus inference latency to locate the bottleneck. The desktop arm is an optional extension and never a condition for finishing at home. Validation goal: classification metrics and timing on your own test set, plus a discussion of class confusion and deployment limits.',
    children: {
      'STEP-00': { title: 'Phase 1: Background research & technical route', desc: 'Survey CLIP-style and classification approaches and define the waste classes; draw a clear line between the main vision track and the optional arm extension.' },
      'STEP-01': { title: 'Phase 2: Dataset construction', desc: 'Collect or gather at least 5 waste classes with labels, split train/test, and record the shooting conditions.' },
      'STEP-02': { title: 'Phase 3: Zero-shot or fine-tuning runs', desc: 'Complete a zero-shot baseline, optionally add LoRA/lightweight fine-tuning, and log the environment and parameters.' },
      'STEP-03': { title: 'Phase 4: Performance & confusion analysis', desc: 'Report accuracy, confusion matrix and latency; analyse the error-prone classes.' },
      'STEP-04': { title: 'Phase 5: Optional arm extension or wrap-up', desc: 'If hardware is available, demo recognise-to-grasp; otherwise close with a deployment-limits discussion and the report.' },
      'STEP-DEF': { title: 'Phase 6: Defence & endorsement application', desc: 'Submit the defence video and evidence chain, then apply for endorsement.' }
    }
  },
  'TOPIC-007': {
    title: 'Obstacle-Avoidance Logic for an Indoor Mobile Robot: Simulation First, Real Car Optional',
    direction: 'Mobile Robotics + Path Planning (teaching version)',
    difficulty: 'Intermediate',
    summary: 'A safety-first introduction to indoor navigation: validate sensor-based obstacle avoidance and planning logic (grid maps, A* ideas) in simulation or recorded trajectories, with an optional low-speed car for demonstration. All blindfolded human testing has been removed. Validation goal: repeatable test cases in simulation or on the car, with success rates logged. Ethics and safety are emphasised throughout; real-car cost is extra, and simulation alone is enough to finish.',
    children: {
      'STEP-00': { title: 'Phase 1: Scoping & safety boundaries', desc: 'Rule out high-risk human-subject experiments, choose simulation or a low-speed car, and list the test cases.' },
      'STEP-01': { title: 'Phase 2: Environment representation & planning', desc: 'Understand grid maps and basic global planning ideas, and get a path running in simulation.' },
      'STEP-02': { title: 'Phase 3: Avoidance logic & repeated testing', desc: 'Implement or configure local avoidance, design obstacle test scenarios, repeat the fixed cases and log successes and failures with analysis.' },
      'STEP-04': { title: 'Phase 4: Report, defence & endorsement application', desc: 'Submit logs, video and the report; assemble the evidence chain and apply for endorsement.' }
    }
  },
  'TOPIC-008': {
    title: 'AI-Assisted Primer Design & Molecular Construct Analysis',
    direction: 'AI + Biomedicine',
    difficulty: 'Intermediate',
    summary: 'Turn PCR from trial-and-error into prediction: finish all computational work at home — generate candidate primers with open-source tools and score off-target risk via NCBI BLAST — then validate top candidates at a partner-lab open day, reporting results honestly.',
    children: {
      'STEP-01': { title: 'Phase 1: Target sequence & constraints', desc: 'Extract an 800bp GFP sequence and set GC content, Tm and other constraints, understanding the biology behind each parameter.'},
      'STEP-02': { title: 'Phase 2: AI candidates & off-target scoring', desc: 'Predict the top-10 candidates with Primer3 and score off-target risk by wiring Python scripts to NCBI BLAST.'},
      'STEP-MID': { title: 'Phase 3: Process log & mid-point review', desc: 'Archive both earlier phases — data, mistakes and open questions — compare them with the proposal, and upload a mid-point summary as the middle anchor of the evidence chain.' },
      'STEP-03': { title: 'Phase 4: Wet-lab open-day validation', desc: 'At the partner lab, synthesize the top-3 primers for PCR amplification and electrophoresis; judge by band specificity and yield, comparing AI ranking with actual results (negative results reported too).'}
    }
  },
  'TOPIC-009': {
    title: 'Seed Bank Rescue: How Climate Stress Affects Crop Seed Germination',
    direction: 'Biology / Environmental Science',
    difficulty: 'Entry',
    summary: 'Use the petri-dish filter-paper method to test how drought, heat and salinity stress affect germination of maize/soybean/spinach seeds, and whether soaking pre-treatment improves tolerance. Validation goal: quantify how the three stresses differ in germination rate and germination index. A teaching-grade experimental design focused on control, replication and randomization.',
    children: {
      'STEP-01': { title: 'Phase 1: Experimental design & control principles', desc: 'Design a 3 crops × 4 treatments (control/drought/heat/salt) × 3 replicates matrix with 20 seeds per dish; learn and document the three principles, and solve the "no incubator" problem using warm spots at home with measured temperatures.'},
      'STEP-02': { title: 'Phase 2: Daily germination observation', desc: 'Record germinated seeds, radicle and shoot length at a fixed time daily; photograph all dishes throughout; document decisions on moldy dishes (keep or discard) with reasons.'},
      'STEP-04': { title: 'Phase 3: Data analysis & final defense', desc: 'Compute germination rate, germination index (GI) and mean germination time; draw box plots; discuss statistical choices when variances are unequal; write a 1,500-word paper and record a 5-minute defense video.'}
    }
  },
  'TOPIC-010': {
    title: 'The Sound Magician: Sound Frequency Effects on Germination and Hydroponic Growth',
    direction: 'Biology × Physics',
    difficulty: 'Entry',
    summary: 'Test classical music, rock and white noise (all unified to 70dB±2) on mung-bean germination and hydroponic lettuce growth. This is a contested area in the literature — the core training here is the complete "hypothesis — experiment — discuss whatever the result" loop: negative results are still scientific results, and students must offer at least 3 possible explanations and improved designs.',
    children: {
      'STEP-01': { title: 'Phase 1: Sound-level calibration pre-test', desc: 'Use a phone decibel app to unify three sound sources at 70dB±2, understand the inverse-square law of sound intensity, and log the calibration process and error sources.'},
      'STEP-02': { title: 'Phase 2: Parallel germination & hydroponics observation', desc: 'Play 2 hours daily; record germination counts and hydroponic height/root length with photos, noting confounders such as ambient temperature and humidity.'},
      'STEP-04': { title: 'Phase 3: Negative-result discussion & talk', desc: 'Complete the report plus a dedicated "my negative result" discussion with 3+ possible causes and improved designs; record a 5-minute talk.'}
    }
  },
  'TOPIC-011': {
    title: 'Kitchen-to-Soil: Do Coffee Grounds & Eggshells Improve Acidic Soil?',
    direction: 'Environment / Horticulture',
    difficulty: 'Entry',
    summary: 'A home-gardening topic: treat acidic soil with two common kitchen amendments — coffee grounds and eggshell powder — plant bok choy or garlic sprouts, and compare their effects on soil pH and plant vigor (validation goal). Learn to use pH strips/meters and understand that amendments take time to act.',
    children: {
      'STEP-01': { title: 'Phase 1: Soil testing & group design', desc: 'Source acidic soil, measure initial pH, and design four planting groups (control / coffee grounds / eggshell / mixed) with equal amounts and positions.'},
      'STEP-02': { title: 'Phase 2: Applying amendments & sowing', desc: 'Apply amendments at set ratios and sow; keep a daily watering and observation log including emergence-time differences.'},
      'STEP-04': { title: 'Phase 3: Conclusions & home gardening guide', desc: 'Conclude which amendment works better (negative conclusions allowed) and write a family-facing guide to improving acidic soil with kitchen waste.'}
    }
  },
  'TOPIC-012': {
    title: 'Kitchen Waste to Fertile Soil: Home Composting Optimization & Maturity Assessment',
    direction: 'Environmental Science',
    difficulty: 'Entry',
    summary: 'Process household kitchen waste in balcony composting bins and compare recipes (kitchen waste / dry leaves / shredded paper — i.e. C/N ratios) for curing speed and odor control. Validation goal: find a low-odor home recipe and assess maturity via temperature, color and odor. A 4–6 week long-cycle topic that trains long-term experiment management.',
    children: {
      'STEP-01': { title: 'Phase 1: Composting principles & bin setup', desc: 'Learn the C/N ratio behind aerobic composting; set up 2–3 bins with different recipes and log initial composition and weights.'},
      'STEP-02': { title: 'Phase 2: Regular turning & monitoring', desc: 'Turn weekly and measure core temperature, moisture and odor level; log kitchen-waste inputs with photos.'},
      'STEP-04': { title: 'Phase 3: Best recipe & composting manual', desc: 'Compare groups to recommend a low-odor home recipe; complete the report and a Home Composting Manual.'}
    }
  },
  'TOPIC-013': {
    title: 'Plants\' "Chemical Weapons": Allelopathic Inhibition of Invasive Species by Native-Plant Extracts',
    direction: 'Ecology',
    difficulty: 'Intermediate',
    summary: 'Allelopathy is a formal ecology research field: treat invasive-species seeds (e.g. Canada goldenrod) with leaf extracts of native plants across concentration gradients with controls. Validation goal: quantify the dose–response of extract concentration on invasive-seed germination and seedling growth — a genuinely research-flavored topic.',
    children: {
      'STEP-01': { title: 'Phase 1: Literature review & extract preparation', desc: 'Read classic allelopathy studies, choose a native–invasive species pair, and prepare leaf extracts at gradients such as 5%/10%/25%.' },
      'STEP-02': { title: 'Phase 2: Germination inhibition bioassay', desc: 'Petri-dish assay of extract effects on invasive-seed germination with distilled-water controls; record daily germination counts and radicle length.' },
      'STEP-03': { title: 'Phase 3: Seedling growth & symptoms', desc: 'Track surviving seedlings\' height/root length, log phytotoxic symptoms (chlorosis, curling), and build a dose–response data table.' },
      'STEP-04': { title: 'Phase 4: Dose–response analysis & ecological discussion', desc: 'Plot concentration–inhibition curves; discuss biocontrol potential and ecological safety boundaries; complete a short paper and defense.' }
    }
  },
  'TOPIC-014': {
    title: 'Leaves Return Home: Decomposition Rates of Different Tree Species & the Role of Soil Animals',
    direction: 'Ecology',
    difficulty: 'Intermediate',
    summary: 'The litter-bag method is an ecology standard: bag fallen leaves of different species (poplar/locust/pine), bury them in soil, and retrieve and weigh periodically. Validation goal: compare decomposition rates of coniferous vs. broadleaf litter and observe soil-animal involvement.',
    children: {
      'STEP-01': { title: 'Phase 1: Litter-bag making & burial', desc: 'Collect leaves of three species; make bags with coarse vs. fine mesh (to separate soil-animal effects); weigh initial dry mass and bury at fixed sites.' },
      'STEP-02': { title: 'Phase 2: Periodic retrieval & weighing', desc: 'Retrieve one set every 10–14 days; clean, dry, weigh and compute mass-loss rates, with photos.' },
      'STEP-03': { title: 'Phase 3: Decomposition modeling', desc: 'Fit exponential decay models to each species\' curves and compare decomposition constants k.' },
      'STEP-04': { title: 'Phase 4: Conclusions & urban-greening discussion', desc: 'Discuss handling recommendations for different leaf litter in urban green maintenance (e.g. which suits on-site retention); complete the report and defense.' }
    }
  },
  'TOPIC-015': {
    title: 'The Invisible Carbon Breath: Inorganic vs. Organic Fertilizer Effects on Soil Respiration',
    direction: 'Agro-ecology',
    difficulty: 'Intermediate',
    summary: 'Soil respiration (soil emitting CO₂) is key to the terrestrial carbon cycle: build a low-cost alkali-trap device (a simplified gas-trap/titration setup) to measure CO₂ release from inorganically vs. organically fertilized soil. Validation goal: compare respiration intensity between treatments and its relation to soil moisture.',
    children: {
      'STEP-01': { title: 'Phase 1: CO₂ trap build & calibration', desc: 'Assemble a sealed cover + soda-lime/NaOH absorption + weighing device for low-cost soil respiration measurement; validate usability against a bare-soil control.' },
      'STEP-02': { title: 'Phase 2: Fertilizer treatments & continuous measurement', desc: 'Set up unfertilized / inorganic / organic soil columns; measure CO₂ release weekly at fixed times with temperature and humidity logged.' },
      'STEP-03': { title: 'Phase 3: Data analysis & confounder checks', desc: 'Convert readings to CO₂ per m² per hour; check how temperature and watering confound the measurements.' },
      'STEP-04': { title: 'Phase 4: Conclusions & low-carbon farming discussion', desc: 'Compare respiration between fertilizers, discuss organic farming and carbon reduction, and complete the report and defense.' }
    }
  },
  'TOPIC-016': {
    title: 'The Hidden Cost of Plastic Mulch: Effects on Soil Respiration and Crops',
    direction: 'Agro-ecology',
    difficulty: 'Intermediate',
    summary: 'Plastic mulch boosts yields but may suppress soil gas exchange: in planter boxes, run bare soil / conventional PE mulch / biodegradable film treatments with the same crop, measure soil CO₂ in each, and weigh yield against environmental cost. Validation goal: quantify how mulching changes soil respiration intensity.',
    children: {
      'STEP-01': { title: 'Phase 1: Planter boxes & mulching', desc: 'Build three identical planter boxes (bare soil / PE mulch / biodegradable film), sow the same crop, and log initial states.' },
      'STEP-02': { title: 'Phase 2: Dual-track respiration & crop observation', desc: 'Measure soil CO₂, soil temperature, moisture and plant height weekly in a dual data archive.' },
      'STEP-03': { title: 'Phase 3: Biodegradable-film breakdown log', desc: 'Photograph the film\'s disintegration timeline regularly — a unique observation asset of this topic.' },
      'STEP-04': { title: 'Phase 4: Yield vs. environment trade-off analysis', desc: 'Weigh respiration data against yield data to discuss the pros and cons of mulching in a data-backed report.' }
    }
  },
  'TOPIC-017': {
    title: 'The Price of Drought: Water Stress, Soil Respiration and Plant Drought Tolerance',
    direction: 'Ecology (Advanced)',
    difficulty: 'Advanced',
    summary: 'Run well-watered / moderate / severe drought treatments and measure how soil respiration changes with drought level, while recording plant tolerance (wilting recovery, leaf status). Validation goal: establish the mapping from drought gradient to respiration suppression. Demands careful water management — for patient, advanced students.',
    children: {
      'STEP-00': { title: 'Phase 1: Scoping & technical route', desc: 'Review the reference material, define the goal, the default and extended scope and the hardware list, then upload the proposal to the evidence chain.' },
      'STEP-01': { title: 'Phase 2: Water-gradient design & setup', desc: 'Design a weighing-based watering regime by soil-moisture percentage; prepare the respiration gear and three potted groups.'},
      'STEP-02': { title: 'Phase 3: Drought treatment & respiration measurement', desc: 'Run 3–4 weeks of gradient watering; measure respiration and plant morphology weekly, with photos.'},
      'STEP-03': { title: 'Phase 4: Rehydration recovery experiment', desc: 'Rewater after drought and log recovery speed and the respiration rebound — the most story-rich observation window.'},
      'STEP-04': { title: 'Phase 5: Synthesis & carbon-cycle discussion', desc: 'Analyze the full drought — respiration — recovery data chain and discuss the climate meaning of soil carbon release in arid regions; complete a short paper.'},
      'STEP-DEF': { title: 'Phase 6: Defence & endorsement application', desc: 'Record a 5–8 minute defence video, assemble the evidence chain and apply for expert endorsement.' }
    }
  },
  'TOPIC-018': {
    title: 'Greenhouse Gases on the Balcony: Methane vs. CO₂ from Household Kitchen Waste',
    direction: 'Carbon / Environment',
    difficulty: 'Intermediate',
    summary: 'Use sealed containers + water-displacement gas collection to capture gas from anaerobic digestion of different kitchen wastes (fruit peels / vegetable leaves / cooked leftovers), and estimate gas-production rates from displacement. Validation goal: compare gas-production intensity across waste types and understand methane-forming conditions. No expensive instruments — a standard school gas-collection method.',
    children: {
      'STEP-01': { title: 'Phase 1: Gas-trap build & leak testing', desc: 'Assemble a sealed bin + tubing + water-displacement collector; check air-tightness with water levels — the make-or-break step.' },
      'STEP-02': { title: 'Phase 2: Three-stream parallel digestion', desc: 'Digest fruit peels, vegetable leaves and leftovers in separate sealed jars; log daily water displacement and air temperature, with photos.' },
      'STEP-03': { title: 'Phase 3: Gas-rate curves', desc: 'Convert displacement to daily gas volume, plot each group\'s rate curve, and compare peak timing.' },
      'STEP-04': { title: 'Phase 4: Conclusions & household waste tips', desc: 'Discuss which wastes should avoid landfill-style disposal and connect to the climate meaning of waste sorting; complete the report and talk.' }
    }
  },
  'TOPIC-019': {
    title: 'What the Rain Washes Away: Microplastic Enrichment in Urban Stormwater Runoff',
    direction: 'Environment / AI (shares microscope kit with TOPIC-005)',
    difficulty: 'Entry',
    summary: 'After rainfall, sample stormwater runoff at road drains and downspouts, enrich microplastics by flotation + membrane filtration, and photograph/count with a phone microscope. Validation goal: compare microplastic abundance across surface types (road / lawn / parking lot). Shares the microscope-adapter kit with TOPIC-005.',
    children: {
      'STEP-01': { title: 'Phase 1: Sampling plan & device prep', desc: 'Plan sampling points across three surface types and build the flotation–filtration device; rehearse once with clean water.'},
      'STEP-02': { title: 'Phase 2: Post-rain sampling & filtration', desc: 'Sample within one hour after rain; complete flotation, filtration and drying; log timing, rainfall intensity and site photos.'},
      'STEP-04': { title: 'Phase 3: Source discussion & environmental suggestions', desc: 'Discuss microplastic sources by surface type (tire wear / fibers / fragments) and write a student survey report (not official advice).'}
    }
  },
  'TOPIC-020': {
    title: 'The Heat Island Underground: How Surface Types Affect Soil Microbial Activity',
    direction: 'Ecology / Urban Environment',
    difficulty: 'Intermediate',
    summary: 'Sample topsoil beside asphalt, on lawns, under trees and on bare ground, and compare microbial activity (CO₂ release rate) with a respiration device while logging surface temperatures. Validation goal: build the evidence chain linking surface temperature to soil microbial activity and understand the ecological cost of urban heat islands.',
    children: {
      'STEP-01': { title: 'Phase 1: Site survey & temperature sweep', desc: 'Select four surface-type sites; measure surface and 5cm-deep soil temperatures for three straight days and sketch a heat-island map.' },
      'STEP-02': { title: 'Phase 2: Soil sampling & respiration measurement', desc: 'Collect topsoil at equal depth and measure CO₂ release rates at home under identical conditions.' },
      'STEP-03': { title: 'Phase 3: Temperature–activity analysis', desc: 'Pair temperature data with respiration rates and discuss the heat island\'s indirect effects on below-ground ecosystems.' },
      'STEP-04': { title: 'Phase 4: Greening suggestions & wrap-up', desc: 'Propose student-level greening ideas to mitigate heat islands; complete the report and defense video.' }
    }
  },
  'TOPIC-021': {
    title: 'A Check-up for Trees: Phone-Based Street-Tree Fall-Risk Grading',
    direction: 'AI + Urban Data',
    difficulty: 'Intermediate',
    summary: 'Measure street trees\' lean angle, DBH, crown width and root-zone conditions with a phone inclinometer and tape; build a weighted risk score and grade each tree. Validation goal: produce a fall-risk map of 20+ trees (student analysis, not an official assessment). Extensible to a simple tree-shape recognition model.',
    children: {
      'STEP-01': { title: 'Phase 1: Method learning & pilot measurement', desc: 'Learn core tree-risk indicators (lean angle / crown offset / root-zone damage); pilot on 3 trees to calibrate your method.' },
      'STEP-02': { title: 'Phase 2: Batch measurement & records', desc: 'Measure five indicators on 20+ trees in the chosen blocks, photographing and geo-tagging each tree.' },
      'STEP-03': { title: 'Phase 3: Risk-scoring model', desc: 'Design weighted scoring (e.g. lean 40% + root zone 30% + crown shape 30%), compute grades; optionally extend with AI tree-shape recognition.' },
      'STEP-04': { title: 'Phase 4: Risk map & suggestion letter', desc: 'Draw a color-graded block risk map and write a student suggestion letter with measurement evidence (for reference).' }
    }
  },
  'TOPIC-022': {
    title: 'What Do Peers Think of AI: A Small-Sample Survey of High-Schoolers',
    direction: 'Social Science (zero materials)',
    difficulty: 'Entry',
    summary: 'Design a questionnaire on classmates\' AI awareness, usage frequency and trust, with 1–2 industry AI cases (weather, agriculture) for contrast. Validation goal: descriptive statistics on 30+ valid responses plus 2–3 cross-analyses. Trains question design, informed consent and bias spotting — a zero-material entry into social science.',
    children: {
      'STEP-01': { title: 'Phase 1: Questionnaire design & ethics prep', desc: 'Learn question design principles (avoid leading items), prepare an informed-consent statement, pilot in a small group and revise.'},
      'STEP-02': { title: 'Phase 2: Distribution, collection & cleaning', desc: 'Collect 30+ responses via class/club channels, remove invalid samples, and build a clean, well-structured dataset.'},
      'STEP-04': { title: 'Phase 3: Survey report & industry contrast', desc: 'Write the report against 1–2 real AI industry cases and discuss the gap between peer perception and industry reality.'}
    }
  },
  'TOPIC-023': {
    title: 'Where the Wind Blows, Where the Power Goes: Wind-Power Prediction from Open Data',
    direction: 'Data Science (zero materials)',
    difficulty: 'Intermediate',
    summary: 'Train a wind-power prediction model on public wind/weather datasets (Kaggle or national meteorological data): start from the wind-speed–power scatter, and compare linear regression vs. tree models. Validation goal: report test-set errors and analyze why models fail in extreme winds. Pure-data topic, zero materials.',
    children: {
      'STEP-01': { title: 'Phase 1: Data acquisition & exploratory analysis', desc: 'Download an open wind-farm dataset, plot the wind-speed vs. power scatter, and identify physical patterns and outliers.' },
      'STEP-02': { title: 'Phase 2: Baseline model', desc: 'Build a linear-regression baseline and understand the cubic relationship between wind speed and power.' },
      'STEP-03': { title: 'Phase 3: Model comparison & error analysis', desc: 'Compare decision tree / random forest against the baseline, compute MAE/RMSE, and analyze why extreme-wind intervals break predictions.' },
      'STEP-04': { title: 'Phase 4: Report & power-industry insight', desc: 'Finish the model-comparison report, discuss wind forecasting for grid dispatch, and record a defense video.' }
    }
  },
  'TOPIC-024': {
    title: 'A Digital Sandbox of the Flooded City: Urban Waterlogging Risk from Open Data',
    direction: 'Data + GIS (Advanced)',
    difficulty: 'Advanced',
    summary: 'Combine open DEM, land-use and drainage data with GIS overlay analysis to identify high waterlogging-risk zones, then field-verify 2–3 spots after rain. Validation goal: assess the match between predicted high-risk zones and actual ponding (target ≥ 70%). Student analysis, not an official assessment.',
    children: {
      'STEP-00': { title: 'Phase 1: Scoping & technical route', desc: 'Review the reference material, define the goal, the default and extended scope and the hardware list, then upload the proposal to the evidence chain.' },
      'STEP-01': { title: 'Phase 2: Data collection & GIS setup', desc: 'Download open DEM and land-use data, install QGIS, unify coordinate systems and georeference the base map.'},
      'STEP-02': { title: 'Phase 3: Risk-factor overlay analysis', desc: 'Weight and overlay elevation, slope, surface type and flow paths into a first-pass risk map.'},
      'STEP-03': { title: 'Phase 4: Field validation & model correction', desc: 'After rain, visit predicted high-risk spots, record actual ponding, and adjust the weights.'},
      'STEP-04': { title: 'Phase 5: Final map & discussion', desc: 'Deliver the final risk map with a hit-rate assessment; discuss model limits (data precision / storm randomness) in a short paper.'},
      'STEP-DEF': { title: 'Phase 6: Defence & endorsement application', desc: 'Record a 5–8 minute defence video, assemble the evidence chain and apply for expert endorsement.' }
    }
  },
  'TOPIC-025': {
    title: 'Teaching AI to Walk the Cliff: Reinforcement Learning from CliffWalking to CartPole',
    direction: 'Reinforcement Learning (software only)',
    difficulty: 'Advanced',
    summary: 'Enter RL through classic Gymnasium environments: first solve CliffWalking with Q-learning and visualize the policy, then advance to DQN controlling CartPole. Validation goal: stable convergence in test episodes. Runs free on Colab — zero materials, and the highest-value entry path into AI.',
    children: {
      'STEP-00': { title: 'Phase 1: Scoping & technical route', desc: 'Review the reference material, define the goal, the default and extended scope and the hardware list, then upload the proposal to the evidence chain.' },
      'STEP-01': { title: 'Phase 2: Environment & random baseline', desc: 'Run CliffWalking with a random agent, log fall rates, and grasp state / action / reward.'},
      'STEP-02': { title: 'Phase 3: Q-learning & policy visualization', desc: 'Implement the Q-learning loop, plot convergence, and render the learned policy as a heatmap explaining "why AI takes detours".'},
      'STEP-03': { title: 'Phase 4: DQN on CartPole', desc: 'Move to CartPole with DQN (or scheduled Q-learning) and contrast tabular vs. neural-network methods.'},
      'STEP-04': { title: 'Phase 5: Report & RL applications', desc: 'Compile training curves and comparisons; discuss RL in robotics, games and LLM alignment; complete the defense.'},
      'STEP-DEF': { title: 'Phase 6: Defence & endorsement application', desc: 'Record a 5–8 minute defence video, assemble the evidence chain and apply for expert endorsement.' }
    }
  },
  'TOPIC-026': {
    title: 'AI Plant Doctor: Leaf-Disease Recognition from Photos (Vision-Only Edition)',
    direction: 'AI + Agriculture',
    difficulty: 'Intermediate',
    summary: 'Train an image classifier on the public PlantVillage dataset plus a small set of self-shot leaf photos, and package it into a usable recognition tool. Validation goal: honest accuracy on the self-shot test set vs. the public dataset, discussing "generalization loss from distribution shift". Vision-only — doable at home.',
    children: {
      'STEP-01': { title: 'Phase 1: Dataset & supplementary collection', desc: 'Load PlantVillage, shoot 30+ real-scene leaf photos, and experience the gap between "lab data and real data".' },
      'STEP-02': { title: 'Phase 2: Transfer-learning training', desc: 'Fine-tune a pretrained CNN on Colab; log train/validation curves and guard against overfitting.' },
      'STEP-03': { title: 'Phase 3: Real-world testing & error analysis', desc: 'Build a test set from self-shot photos, quantify the real-world accuracy gap vs. the public dataset, and analyze errors class by class.' },
      'STEP-04': { title: 'Phase 4: Tool packaging & usage report', desc: 'Package the model into a web/mini-program tool, gather family & friends feedback, and complete the report.' }
    }
  },
  'TOPIC-027': {
    title: 'A River\'s Thousand-Year Memory: Canal Heritage & Material Cultural Heritage Survey',
    direction: 'Humanities / Historical Geography (non-STEM entry)',
    difficulty: 'Entry',
    summary: 'Choose a canal or ancient riverbed remnant near you; through field walks, photography, gazetteers and literature, trace its historical changes and protection status. Validation goal: an illustrated heritage survey archive with protection suggestions (student edition). A strong entry topic for non-STEM students, training fieldwork and source cross-checking.',
    children: {
      'STEP-01': { title: 'Phase 1: Desk research & route design', desc: 'Use local gazetteers and libraries to pick survey points; design the walking route and shot list.'},
      'STEP-02': { title: 'Phase 2: Field walk & imaging', desc: 'Walk the route; photograph current states, log locations and oral information (interviewing locals is encouraged).'},
      'STEP-04': { title: 'Phase 3: Survey archive & protection proposals', desc: 'Complete an illustrated archive plus a student protection-proposal letter; suitable for youth humanities & social-science activities.'}
    }
  },
  'TOPIC-028': {
    title: 'Time Layers in the Blocks: An Integrated Survey of Historic Buildings & Streets',
    direction: 'Humanities / Urban Studies',
    difficulty: 'Entry',
    summary: 'Choose a historic block and survey it across three dimensions — architectural style, spatial pattern and residents\' life — building a "time layers" archive with measured sketches, then-vs-now photos and interview records. Validation goal: a complete narrative archive of the block\'s change. Trains mapping, interviewing and writing.',
    children: {
      'STEP-01': { title: 'Phase 1: Block selection & old-photo collection', desc: 'Choose the block and gather old photos and maps from libraries and online archives across eras.'},
      'STEP-02': { title: 'Phase 2: Building mapping & re-photography', desc: 'Sketch simple measured drawings for 5–8 landmark buildings; retake photos from the same viewpoints for then-vs-now pairs.'},
      'STEP-04': { title: 'Phase 3: Time-layer archive & showcase', desc: 'Integrate into a "Time Layers" archive (images + text + oral quotes) and present or submit it.'}
    }
  },

  // —— 轻量课题（E 系列：家庭可完成的 ESP32 环境观测；A 系列：纯软件 AI 验证）——
  'TOPIC-E01': {
    title: 'Balcony Micro Weather Station: Continuous ESP32 Logging of Temperature, Humidity and Light with Intervention Experiments',
    direction: 'Embedded Sensing + Environmental Data',
    difficulty: 'Beginner',
    summary: 'Build a small balcony weather station on an ESP32 that logs temperature, humidity and light around the clock, then apply at least two management interventions (shading, watering) and let the data test their effect on the micro-environment. Validation goals: (1) 14+ days of valid data with a daily completeness rate of at least 85%; (2) a side-by-side calibration against a household thermometer/hygrometer with the deviation reported; (3) before/after comparisons for at least two interventions. Materials about ¥80–150. USB or certified 5V supply only — never modify mains wiring. A teaching-level experiment, not a meteorological conclusion.',
    children: {
      'STEP-00': { title: 'Phase 1: Scoping & wiring discipline', desc: 'Define the observation question and intervention hypotheses, draw the pin map, get the ESP32 booting with serial output, and upload wiring photos to the evidence chain. Write down the safety red lines.' },
      'STEP-01': { title: 'Phase 2: Logging code, calibration & deployment', desc: 'Sample temperature, humidity and light on a fixed schedule, write to MicroSD or a laptop CSV, and record why that interval was chosen plus one troubleshooting case. Calibrate against a household meter in the same spot for 24+ hours and compute the mean deviation, then mount the station and start continuous logging.' },
      'STEP-03': { title: 'Phase 3: Interventions, analysis, report & endorsement', desc: 'Run at least two interventions with timestamps and compare the hours before and after. Plot the time series and completeness rate, discuss error sources and weather interference, and submit raw data, charts, report and defence video. Upload photos, logs, data and report, then apply for expert endorsement.' }
    }
  },
  'TOPIC-E02': {
    title: 'Does Opening a Window Help? Measuring Indoor CO₂ Build-Up and Ventilation Recovery with an ESP32',
    direction: 'Embedded Sensing + Indoor Air',
    difficulty: 'Intermediate',
    summary: 'Use an ESP32 and a CO₂ sensor to measure the build-up while doors and windows are closed and the recovery when a window opens, quantifying the rise rate and the time to fall back. Validation goals: five or more repeatable runs; a reported rise rate and recovery time; a discussion of warm-up, drift and occupant interference. Materials about ¥120–250. Not health advice — an engineering exercise in ventilation measurement.',
    children: {
      'STEP-00': { title: 'Phase 1: Scoping & safety notes', desc: 'Read the sensor warm-up and range documentation, confirm the experiment space, and obtain guardian acknowledgement.' },
      'STEP-01': { title: 'Phase 2: Logging & time synchronisation', desc: 'Get stable readings and export a timestamped CSV.' },
      'STEP-02': { title: 'Phase 3: Baseline, window runs & data handling', desc: 'Measure the baseline, log the build-up phase with doors and windows closed and the decay phase with a window open, for at least five valid runs. Compute rise rate and recovery time, and analyse abnormal spikes.' },
      'STEP-04': { title: 'Phase 4: Report, boundary check & endorsement application', desc: 'The report must include a limitations section stating that no disease risk can be inferred; submit data and the defence video, upload process evidence and apply for endorsement.' }
    }
  },
  'TOPIC-E03': {
    title: 'Control Thinking in a Flower Pot: ESP32 Soil-Moisture Monitoring and a Watering-Strategy Comparison',
    direction: 'Embedded + Simple Control Strategies',
    difficulty: 'Intermediate',
    summary: 'Using an ESP32 and a capacitive soil-moisture sensor, compare scheduled watering with threshold-triggered watering in terms of moisture stability and watering frequency. Validation goals: each strategy runs for at least 7 days; moisture fluctuation and watering counts are compared; false triggers and probe placement effects are logged. Manual watering plus monitoring is the default; a pump is an optional extension. Materials about ¥60–120.',
    children: {
      'STEP-00': { title: 'Phase 1: Sensor behaviour & installation', desc: 'Learn how capacitive probes behave, fix the burial depth, and do a rough two-point (dry/wet) calibration.' },
      'STEP-01': { title: 'Phase 2: Continuous logging', desc: 'Sample and store on a schedule; first record 2–3 days of natural variation with no intervention.' },
      'STEP-02': { title: 'Phase 3: Comparing two watering strategies', desc: 'Water at fixed intervals and log the volume, running at least 7 days. Then water below a threshold, log false triggers, run at least 7 days and compare with strategy A.' },
      'STEP-04': { title: 'Phase 4: Comparison, report & endorsement application', desc: 'Compare fluctuation, dry-spell duration and watering counts; submit the report and defence, and upload installation photos, data and report.' }
    }
  },
  'TOPIC-E04': {
    title: 'Soundscape Sketch of a Residential Compound: ESP32 Noise Sampling by Time Band',
    direction: 'Embedded + Urban Environmental Sensing',
    difficulty: 'Intermediate',
    summary: 'Sample at fixed points in different time bands with an ESP32 and a sound-level module, and compare relative levels across locations and between weekdays and weekends. Validation goals: at least three points covering both weekday and weekend; morning/evening relative comparisons for each point; stated accuracy limits, with results used only for relative comparison and never as enforcement evidence. Materials about ¥50–120.',
    children: {
      'STEP-00': { title: 'Phase 1: Plan & ethics', desc: 'Choose public spots where standing is allowed, avoid recording identifiable conversations, and state the limits of relative measurement.' },
      'STEP-01': { title: 'Phase 2: Mounting & trial sampling', desc: 'Fix height and orientation, estimate measurement spread, and settle the sampling protocol.' },
      'STEP-02': { title: 'Phase 3: Multi-point, multi-day sampling & statistics', desc: 'Collect valid samples across points and days, keep field notes, then build comparison tables and simple map annotations and discuss error.' },
      'STEP-04': { title: 'Phase 4: Report, defence & endorsement application', desc: 'Submit data and the report, avoid any claim of exceeding a legal limit, and upload point photos and data to the evidence chain.' }
    }
  },
  'TOPIC-E05': {
    title: 'Standby-Power Detective: A Certified Power Meter and Household Phantom-Load Estimation',
    direction: 'Energy Measurement + Data Logging',
    difficulty: 'Beginner',
    summary: 'Use a certified plug-in power meter to measure the active and standby power of common appliances and estimate the order of magnitude of the phantom load. Validation goals: active or standby data for at least five appliance types; a monthly kWh estimate of what could be saved; and a dedicated safety-reflection section. Students must never modify household mains wiring or connect bare wires to a wall socket. Materials are mainly the meter, about ¥40–100.',
    children: {
      'STEP-00': { title: 'Phase 1: Safety briefing & plan', desc: 'Confirm the safety red lines with guardian acknowledgement and list the appliances to be measured.' },
      'STEP-01': { title: 'Phase 2: Two-state measurement & logging', desc: 'Take several readings per state and average them, photograph the readings as evidence, and log everything in a table or an optional microcontroller log.' },
      'STEP-03': { title: 'Phase 3: Estimation, improvements & safety review', desc: 'Estimate the monthly standby energy order of magnitude, propose actionable improvements, include a safety-practice review in the report and submit the defence video. Upload measurement photos and tables.' }
    }
  },
  'TOPIC-A01': {
    title: 'Does a Local Small Model Hallucinate? Measuring Hallucination Rates on a Fixed Question Set',
    direction: 'Generative AI Evaluation (software only)',
    difficulty: 'Intermediate',
    summary: 'Run an open small model on a personal computer with a tool such as Ollama, then use a fixed set of 30 questions to count fabricated, refused and correct answers, and compare the model alone with the model plus an allowed reference document. Validation goals: complete both conditions and present a comparison table; discuss privacy and applicability limits. No electronic materials. No claims of an authoritative model ranking.',
    children: {
      'STEP-00': { title: 'Phase 1: Scoping & question-set design', desc: 'Design 30 questions (factual, calculation, should-refuse) and the scoring rules.' },
      'STEP-01': { title: 'Phase 2: Local deployment', desc: 'Install and run at least one local small model, and record configuration and speed.' },
      'STEP-02': { title: 'Phase 3: Two rounds — without and with references', desc: 'Score every question as correct, fabricated or refused; then retest the same set with an allowed reference document and compare.' },
      'STEP-04': { title: 'Phase 4: Report, defence & endorsement application', desc: 'Add statistical analysis and case studies, submit the defence video, and upload the question set and answer sheets to the evidence chain.' }
    }
  },
  'TOPIC-A02': {
    title: 'Seeing Is Not Believing: A Blind Test of AI-Generated versus Real Photos',
    direction: 'AI Media Literacy + Simple Detection Tools',
    difficulty: 'Intermediate',
    summary: 'Build a mixed set of real photos and AI-generated images, run a human blind test, and compare accuracy against public detection tools. Validation goals: at least 40 balanced images; metrics for both humans and tools; an analysis of the error-prone categories. Respect portrait rights and distribution ethics. Zero or near-zero materials.',
    children: {
      'STEP-00': { title: 'Phase 1: Ethics & set design', desc: 'State the sources and usage boundaries and design the blind-test procedure.' },
      'STEP-01': { title: 'Phase 2: Building the image set', desc: 'Collect real and generated images and shuffle their numbering.' },
      'STEP-02': { title: 'Phase 3: Human blind test vs. tool detection', desc: 'Have at least five testers judge independently and aggregate; compare public tool results with human results.' },
      'STEP-04': { title: 'Phase 4: Report, defence & endorsement application', desc: 'Present the error-prone categories and limits, submit the defence, and upload the image list and scoring sheet.' }
    }
  },
  'ART-001': {
    title: 'My First Album of Chinese Ink Paintings: A Xieyi Bird-and-Flower Portfolio',
    direction: 'Ink Painting · Xieyi Bird-and-Flower',
    difficulty: 'Introductory',
    summary: 'Complete a four-panel xieyi bird-and-flower album in four weeks, from brush-and-ink basics to independent work. Every draft is photographed and anchored on-chain, so the album ends as a verifiable body of work.',
    children: {
      'STEP-01': { title: 'Phase 1: Brushwork basics & first copies', desc: 'Learn brush handling, ink dilution and xuan-paper behaviour; copy two small works by Qi Baishi and upload each finished piece, with a tamper-proof fingerprint generated for every version.' },
      'STEP-02': { title: 'Phase 2: Xieyi flowers', desc: 'Paint lotus, orchid and plum blossom, compare how water and ink behave across the three subjects, and log failed and revised drafts while the version chain builds itself.' },
      'STEP-04': { title: 'Phase 3: Final album & portfolio', desc: 'Mount the album, write an artist statement, and assemble a complete portfolio with the draft-evolution chain and a time-lapse video; endorsement by an art-academy teacher can be applied for.' }
    }
  },
  'ART-002': {
    title: 'Structural Still Life in Pencil: An Observation Portfolio from Copy to Original',
    direction: 'Drawing · Structural Still Life',
    difficulty: 'Introductory',
    summary: 'Work from geometric solids to complex still lifes and build a structural observation method in four weeks. Every sheet is scanned and anchored on-chain, ending in a visible first-to-last progress portfolio.',
    children: {
      'STEP-01': { title: 'Phase 1: Geometric solids', desc: 'Complete structural drawings of a sphere, a cube and a through-form, study perspective, and scan each sheet onto the evidence chain.' },
      'STEP-02': { title: 'Phase 2: Single objects & texture', desc: 'Draw two compositions built from a jar, a glass and draped cloth, logging failed drafts and teacher comments version by version.' },
      'STEP-04': { title: 'Phase 3: Progress portfolio', desc: 'Arrange every version on a timeline into an observation-growth portfolio; endorsement by a provincial artists-association member can be applied for.' }
    }
  },
  'ART-003': {
    title: 'Calligraphy Progression: From Regular to Running Script (Opening Term)',
    direction: 'Calligraphy · Kaishu to Xingshu',
    difficulty: 'Introductory',
    summary: 'Move from the Duobao Pagoda Stele to the Preface to the Sacred Teaching in four weeks while building a daily copying habit anchored on-chain, so every day of change in your hand is faithfully recorded.',
    children: {
      'STEP-01': { title: 'Phase 1: Diagnosing regular script', desc: 'Complete one diagnostic kaishu piece and identify your weak strokes; start a daily-character check-in and photograph each copy onto the chain.' },
      'STEP-02': { title: 'Phase 2: Structural patterns', desc: 'Copy by radical groups and compare each week against the first week, with the version chain building the before-and-after view automatically.' },
      'STEP-04': { title: 'Phase 3: Term portfolio', desc: 'Finish one four-chi half-sheet scroll plus a copying archive; endorsement by a calligraphy teacher can be applied for.' }
    }
  },
  'LIT-001': {
    title: 'My First Short Story: A Three-Draft Writing Archive',
    direction: 'Literature · Short Fiction',
    difficulty: 'Introductory',
    summary: 'Write a 3,000-character short story in four weeks, from outline to third draft, with every manuscript version anchored on-chain — the hardest proof of authentic authorship in the AI era.',
    children: {
      'STEP-01': { title: 'Phase 1: Material & outline', desc: 'Choose the core of the story from your own material bank and finish a scene-by-scene outline; anchor the outline version.' },
      'STEP-02': { title: 'Phase 2: First draft (timed live writing)', desc: 'Run two timed live-writing sessions on video, then anchor the full first draft so ghost-writing cannot be alleged.' },
      'STEP-04': { title: 'Phase 3: Final draft & reading archive', desc: 'Typeset the final draft and anchor an author reading; the complete archive supports endorsement by a writers-association author.' }
    }
  },
  'LIT-002': {
    title: 'Twelve Lines of Poetry: From Imitation to Your Own Voice',
    direction: 'Literature · Modern Poetry',
    difficulty: 'Introductory',
    summary: 'Write a set of original poems in four weeks, starting from imitation of classics and ending with a language of your own; every revision leaves a trace, so the whole path from inspiration to revision stays traceable.',
    children: {
      'STEP-01': { title: 'Phase 1: Imitating classics', desc: 'Imitate one poem each from three poets to feel rhythm and imagery, then anchor the imitations.' },
      'STEP-02': { title: 'Phase 2: Imagery training', desc: 'Write three poems on everyday-life imagery and keep notes on where each idea came from.' },
      'STEP-04': { title: 'Phase 3: Chapbook & recital', desc: 'Compile a small collection and anchor a recorded recital; endorsement by a literary editor can be applied for.' }
    }
  },
  'LIT-003': {
    title: 'How a Speech Is Born: From Outline to Six Minutes on Stage',
    direction: 'Literature · Speech & Expression',
    difficulty: 'Exploratory',
    summary: 'Deliver one real public speech in four weeks — draft, revise, memorise, perform — with every step recorded. An expression portfolio persuades more than any certificate.',
    children: {
      'STEP-01': { title: 'Phase 1: Topic & outline', desc: 'Fix the topic and build a four-part outline of hook, argument, story and closing line; anchor the version.' },
      'STEP-02': { title: 'Phase 2: First draft & rehearsal', desc: 'Finish the draft and give a first family rehearsal on video, noting every stumble.' },
      'STEP-03': { title: 'Phase 3: Revision & off-book training', desc: 'Complete at least two revision rounds, each anchored, and practise against the clock without notes.' },
      'STEP-04': { title: 'Phase 4: Live delivery & review', desc: 'Deliver the speech in class or in the community on video and write a review note; endorsement by a senior language teacher can be applied for.' }
    }
  },
  'MUS-001': {
    title: 'Thirty Days at the Piano: A Timestamped Practice Chain and a Home Concert',
    direction: 'Music · Piano',
    difficulty: 'Introductory',
    summary: 'Record daily practice for thirty days with on-chain timestamps whose continuity cannot be faked, then hold a home concert and close with a performance archive.',
    children: {
      'STEP-01': { title: 'Phase 1: Baseline recording', desc: 'Record a baseline performance of your current piece and choose the target repertoire for the four weeks.' },
      'STEP-02': { title: 'Phase 2: Daily check-in (timestamp chain)', desc: 'Record a 5–10 minute practice clip each day; the system aggregates them by timestamp continuity into an unfakeable practice chain.' },
      'STEP-04': { title: 'Phase 3: Home concert & archive', desc: 'Anchor a full performance video plus a thirty-day practice-curve report; endorsement by a conservatory teacher can be applied for.' }
    }
  },
  'MUS-002': {
    title: 'Guzheng Grading Sprint: Process Archive and Certificate Verification',
    direction: 'Music · Guzheng',
    difficulty: 'Exploratory',
    summary: 'A four-week sprint toward the next grading exam: daily practice on-chain plus a digitised certificate, closing the loop of what you practised, how much, and a certificate anyone can verify.',
    children: {
      'STEP-01': { title: 'Phase 1: Diagnosing the exam pieces', desc: 'Record the current state of two exam pieces, mark the weak passages and anchor the baseline.' },
      'STEP-02': { title: 'Phase 2: Passage-level drills', desc: 'Check in daily with slow practice on the weak passages, building a passage-level progress chain.' },
      'STEP-03': { title: 'Phase 3: Full-run simulations', desc: 'Record one full run of each piece every week and compare against the baseline to generate a progress report.' },
      'STEP-04': { title: 'Phase 4: Exam entry & certificate on-chain', desc: 'Register for the exam and photograph the certificate or score sheet onto the chain; the verification QR code can be scanned.' }
    }
  },
  'MUS-003': {
    title: 'Original Song Workshop: Write Your First Song',
    direction: 'Music · Songwriting',
    difficulty: 'Advanced',
    summary: 'Write one original song in four weeks — lyrics, melody and demo — with every version anchored on-chain, so originality becomes provable.',
    children: {
      'STEP-00': { title: 'Phase 1: Scoping & technical route', desc: 'Review at least three references on songwriting, define the core problem, the style reference and the writing route, then upload a proposal with research notes and a sketch.' },
      'STEP-01': { title: 'Phase 2: Theme & lyrics', desc: 'Settle the theme, finish the first lyric draft and anchor each revision.' },
      'STEP-02': { title: 'Phase 3: Melody sketch', desc: 'Capture the melody in numbered notation or by humming, then anchor the first demo audio.' },
      'STEP-03': { title: 'Phase 4: Arrangement & recording', desc: 'Arrange the accompaniment and record a demo, anchoring every version of the audio.' },
      'STEP-04': { title: 'Phase 5: Release archive', desc: 'Release the final version and organise the full creation archive; endorsement by a music producer can be applied for.' },
      'STEP-DEF': { title: 'Phase 6: Defence & endorsement application', desc: 'Assemble the evidence chain for the whole project, record a 5–8 minute defence covering problem, method, data and conclusion, then trigger expert endorsement and the certificate application.' }
    }
  },
  'SPT-001': {
    title: 'Fifty Metres of Swimming: Time Tracking and a Training Archive',
    direction: 'Sport · Swimming',
    difficulty: 'Introductory',
    summary: 'Train the 50 m stroke systematically for four weeks: weekly result sheets photographed on-chain and practice clips recorded, so every second of progress is visible in data.',
    children: {
      'STEP-01': { title: 'Phase 1: Baseline test', desc: 'Swim a timed 50 m baseline, photograph the result sheet onto the chain and record stroke video to spot problems.' },
      'STEP-02': { title: 'Phase 2: Technique check-ins', desc: 'Check in daily with training video, focusing on catch efficiency and breathing to the side.' },
      'STEP-04': { title: 'Phase 3: Re-test & archive', desc: 'Re-test the 50 m and anchor coach comments into a four-week tracking archive; endorsement by a licensed coach can be applied for.' }
    }
  },
  'SPT-002': {
    title: 'Basketball Self-Audit: A Data Archive of Dribbling and Shooting',
    direction: 'Sport · Basketball',
    difficulty: 'Introductory',
    summary: 'Manage your game with data for four weeks: spot-shooting accuracy and dribble timings anchored weekly, turning a vague feeling of improvement into evidence.',
    children: {
      'STEP-01': { title: 'Phase 1: Data baseline', desc: 'Record a spot-shooting baseline of twenty shots plus a dribble shuttle timing, and photograph the sheet onto the chain.' },
      'STEP-02': { title: 'Phase 2: Technique check-ins', desc: 'Check in daily with training video, working on shooting form and the weak-hand dribble.' },
      'STEP-04': { title: 'Phase 3: Re-test & growth archive', desc: 'Re-test against the baseline to generate a progress report and anchor a highlight reel; endorsement by a professional coach can be applied for.' }
    }
  },
  'SPT-003': {
    title: 'Go Strength Progression: Game Records and Review Archive',
    direction: 'Sport · Go (mind sport)',
    difficulty: 'Exploratory',
    summary: 'Play and review twenty games in four weeks: every game record photographed on-chain and every review note kept, so the whole improvement curve stays traceable.',
    children: {
      'STEP-01': { title: 'Phase 1: Strength assessment', desc: 'Play three placement games, photograph the records onto the chain, and establish your level and weaknesses.' },
      'STEP-02': { title: 'Phase 2: Life-and-death drills', desc: 'Check in daily with life-and-death problems and keep an error notebook.' },
      'STEP-03': { title: 'Phase 3: Review week', desc: 'Play ten games and write a review note for each one, anchoring them one by one.' },
      'STEP-04': { title: 'Phase 4: Term summary archive', desc: 'Produce term statistics and a strength report; endorsement by an amateur expert or referee can be applied for.' }
    }
  }
};
