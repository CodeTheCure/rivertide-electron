/** Tuning names pick the settings. Test names are only used for the reported score. */
export const TUNE = [
  'capecitabine', 'carboplatin', 'cyclophosphamide', 'docetaxel', 'filgrastim', 'gemcitabine',
  'imatinib', 'letrozole', 'nivolumab', 'olaparib', 'ondansetron', 'oxaliplatin',
  'palbociclib', 'pembrolizumab', 'tamoxifen', 'trastuzumab', 'vincristine', 'zoledronic acid',
];

export const TEST = [
  'abemaciclib', 'abiraterone', 'anastrozole', 'aprepitant', 'atezolizumab', 'bevacizumab',
  'bleomycin', 'bortezomib', 'cetuximab', 'cisplatin', 'cytarabine', 'daratumumab',
  'dexamethasone', 'doxorubicin', 'enzalutamide', 'erlotinib', 'etoposide', 'exemestane',
  'fluorouracil', 'fulvestrant', 'ibrutinib', 'irinotecan', 'lenalidomide', 'leuprolide',
  'methotrexate', 'osimertinib', 'paclitaxel', 'pegfilgrastim', 'pemetrexed', 'prochlorperazine',
  'rituximab', 'ruxolitinib', 'sorafenib', 'temozolomide', 'venetoclax', 'vinblastine',
];

/** Real medicines that are not in the app's list. None may turn into a cancer medicine. */
export const OTHER_MEDICINES = [
  'amlodipine', 'atorvastatin', 'azithromycin', 'carbamazepine', 'clonazepam', 'cyclosporine',
  'duloxetine', 'fluconazole', 'gabapentin', 'hydralazine', 'hydroxyzine', 'infliximab',
  'levothyroxine', 'mercaptamine', 'metformin', 'omalizumab', 'pantoprazole', 'pregabalin',
  'sertraline', 'tacrolimus', 'ustekinumab', 'vedolizumab', 'warfarin', 'zolmitriptan',
];

/** Everyday sentences, several with sounds close to a medicine name. */
export const EVERYDAY = [
  'I sat outside with Christine and we talked about the garden.',
  'Can you remind me to file my tax return before the weekend?',
  'My daughter is winning her tennis match and I am so proud.',
  'I felt more tired than usual after walking to the shop.',
  'Please write to my sister and tell her the scan went fine.',
  'The parking platform at the hospital was full again today.',
  'I could not remember the word for the thing you boil water in.',
  'My taste is a little metallic, so I have been eating cold fruit.',
  'We are having dinner with Oscar and Martina on Thursday evening.',
  'I would like to ask about physical therapy for my shoulder.',
  'The nurse was kind and explained everything twice for me.',
  'My hands go numb in the morning and it takes a while to pass.',
];

export const SENTENCES = [
  (name: string) => `My doctor is starting me on ${name} next Tuesday.`,
  (name: string) => `I felt sick after the ${name}, so I called the nurse.`,
];
