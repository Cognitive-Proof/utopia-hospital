// The tests the hospital offers. Safe to import in the browser.
//
// `low` and `high` are the furthest values we could find documented in a living person who went on living. They are
// not a normal range, a safe range or a target, and nothing here says how anybody got there beyond what happened to
// them. Every bound has a source somebody opened and read (README, "Sources"); no source, no test.
export type Bound = {
  value: number
  /** What happened, in one line. */
  note: string
  source: { title: string; publication: string; url: string }
}
export type Test = { code: string; name: string; unit: string; blurb: string; low: Bound; high: Bound }

export const RANGE_KIND = 'survivable extreme'
export const FINDING = 'Human'
export const DISCLAIMER = 'Test data from a fictional hospital. Not medical advice.'

const pubmed = (id: number) => `https://pubmed.ncbi.nlm.nih.gov/${id}/`

export const CATALOGUE: Test[] = [
  {
    code: 'core-temperature',
    name: 'Core body temperature',
    unit: '°C',
    blurb: 'Establishes that you are warmer than a refrigerator and cooler than a cup of tea.',
    low: {
      value: 11.8,
      note: 'A two-year-old lost outdoors on a winter night, rewarmed on a heart-lung machine; recovered without significant neurological impairment.',
      source: {
        title: 'Successful resuscitation from accidental hypothermia of 11.8°C: where is the lower bound for human beings?',
        publication: 'Mroczek et al., European Journal of Cardio-Thoracic Surgery, 2020',
        url: pubmed(33084865),
      },
    },
    high: {
      value: 46.5,
      note: 'A 52-year-old man with heat stroke; discharged at his usual health after 24 days in hospital.',
      source: {
        title: 'Survival in a heat stroke victim with a core temperature in excess of 46.5 C',
        publication: 'Slovis et al., Annals of Emergency Medicine, 1982',
        url: pubmed(7073052),
      },
    },
  },
  {
    code: 'heart-rate',
    name: 'Heart rate',
    unit: 'beats/min',
    blurb: 'Counts the beats. Yours are being counted among them.',
    low: {
      value: 27,
      note: 'The lowest resting rate on record, in a healthy man tested at a heart unit in Guernsey in 2005.',
      source: {
        title: 'Lowest heart rate (male)',
        publication: 'Guinness World Records',
        url: 'https://www.guinnessworldrecords.com/world-records/lowest-heart-rate',
      },
    },
    high: {
      value: 600,
      note: 'About 20 seconds of an abnormal rhythm in a 57-year-old man already in hospital; it stopped by itself and he was discharged.',
      source: {
        title: 'Mouse heart rate in a human: diagnostic mystery of an extreme tachyarrhythmia',
        publication: 'Chhabra et al., Indian Pacing and Electrophysiology Journal, 2012',
        url: pubmed(22368381),
      },
    },
  },
  {
    code: 'blood-glucose',
    name: 'Blood glucose',
    unit: 'mg/dL',
    blurb: 'Confirms the presence of sugar, in an amount.',
    low: {
      value: 5,
      note: 'Reported by the laboratory only as “below 5”, in a patient with acute heart and liver failure; complete neurological recovery.',
      source: {
        title: 'Complete Neurologic Recovery From Extreme Hypoglycemia Secondary to Cardiogenic Liver Failure: A Case Report',
        publication: 'Liang et al., A&A Case Reports, 2017',
        url: pubmed(28604463),
      },
    },
    high: {
      value: 2656,
      note: 'A six-year-old boy on arrival at an emergency room in Pennsylvania in 2008; he survived, and holds the record.',
      source: {
        title: 'Highest blood sugar level (male)',
        publication: 'Guinness World Records',
        url: 'https://www.guinnessworldrecords.com/world-records/highest-blood-sugar-level',
      },
    },
  },
  {
    code: 'serum-sodium',
    name: 'Serum sodium',
    unit: 'mmol/L',
    blurb: 'Places you between fresh water and the sea.',
    low: {
      value: 94,
      note: 'An 83-year-old man admitted after vomiting and falls; discharged without long-term neurological complications.',
      source: {
        title: 'How low can you go? Severe hyponatremia with a sodium of 94 mg/dL corrected with proactive strategy',
        publication: 'Shah et al., Journal of Community Hospital Internal Medicine Perspectives, 2020',
        url: pubmed(33235683),
      },
    },
    high: {
      value: 202,
      note: 'A 58-year-old man with severe dehydration and undiagnosed diabetes (191 measured, 202 corrected for glucose); returned almost to his usual function.',
      source: {
        title: 'Survival Following Extreme Hypernatraemia Associated with Severe Dehydration and Undiagnosed Diabetes Mellitus',
        publication: 'Xiao et al., Case Reports in Endocrinology, 2019',
        url: 'https://doi.org/10.1155/2019/4174259',
      },
    },
  },
  {
    code: 'blood-ph',
    name: 'Arterial blood pH',
    unit: 'pH',
    blurb: 'Rules out that you are a lemon, and also that you are soap.',
    low: {
      value: 6.33,
      note: 'Measured after a near drowning; the patient survived.',
      source: {
        title: 'Survival put to the acid test: extreme arterial blood acidosis (pH 6.33) after near drowning',
        publication: 'Opdahl, Critical Care Medicine, 1997',
        url: pubmed(9267961),
      },
    },
    high: {
      value: 7.91,
      note: 'A 41-year-old man with a blocked stomach outlet; successfully treated in intensive care and by surgery.',
      source: {
        title: 'Successful Treatment of Life-Threatening Metabolic Alkalosis Due to Pyloric Stenosis: A Rare Case',
        publication: 'Parcha et al., Journal of Medical Cases, 2014',
        url: 'https://journalmc.org/index.php/JMC/article/view/1623/1131',
      },
    },
  },
  {
    code: 'serum-potassium',
    name: 'Serum potassium',
    unit: 'mmol/L',
    blurb: 'Less than a banana. We did not need to check.',
    low: {
      value: 1.1,
      note: 'A 22-year-old woman with a medication-related loss of potassium; it was replaced in hospital and her heart did not stop.',
      source: {
        title: 'Furosemide-induced severe hypokalemia with rhabdomyolysis without cardiac arrest',
        publication: 'Ruisz et al., BMC Women’s Health, 2013',
        url: pubmed(23834955),
      },
    },
    high: {
      value: 14,
      note: 'A 52-year-old man, measured during resuscitation from a cardiac arrest in hospital; complete recovery.',
      source: {
        title: 'Extreme hyperkalemia',
        publication: 'Tran, Southern Medical Journal, 2005',
        url: pubmed(16108244),
      },
    },
  },
  {
    code: 'arterial-co2',
    name: 'Arterial carbon dioxide',
    unit: 'mmHg',
    blurb: 'Proof of breathing, retained for our records.',
    low: {
      value: 10.3,
      note: 'A climber breathing thin air at 8,400 metres on Mount Everest, sampled by a research expedition.',
      source: {
        title: 'Arterial blood gases and oxygen content in climbers on Mount Everest',
        publication: 'Grocott et al., New England Journal of Medicine, 2009',
        url: pubmed(19129527),
      },
    },
    high: {
      value: 293,
      note: 'An eight-year-old boy in intensive care with near-fatal asthma; complete recovery.',
      source: {
        title: 'Hypercapnia: what is the limit in paediatric patients? A case of near-fatal asthma successfully treated by multipharmacological approach',
        publication: 'Mazzeo et al., Paediatric Anaesthesia, 2004',
        url: pubmed(15200659),
      },
    },
  },
  {
    code: 'haemoglobin',
    name: 'Haemoglobin',
    unit: 'g/dL',
    blurb: 'Verifies that the blood is, in the main, red.',
    low: {
      value: 1.3,
      note: 'A leukaemia patient who declined transfusion on religious grounds; survived without consequences.',
      source: {
        title: 'Long-lasting extreme anemia during the therapy of acute lymphoblastic leukemia in a Jehovah’s Witness patient',
        publication: 'Chojnowski et al., Transfusion, 2016',
        url: pubmed(27385671),
      },
    },
    high: {
      value: 26,
      note: 'A 78-year-old man with a bone marrow disorder; treated in hospital, recovered and discharged.',
      source: {
        title: 'A Case of Polycythemia Vera with the Highest Hemoglobin and Hematocrit Ever Recorded',
        publication: 'American Federation for Medical Research, Eastern Regional Meeting, 2021',
        url: 'https://afmr.org/eastern/2021/P6.cgi',
      },
    },
  },
]

export const findTest = (code: string) => CATALOGUE.find((test) => test.code === code)
