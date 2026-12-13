/**
 * Education policies (docs/education.md sections 6 and 14): a short list of switches a player turns on for the schools
 * on their own parcels. Each is opened by a feature id of a tech node (`unlocks` in tech.ts), costs a one-off fee to
 * enact and then runs at a daily price, charged where the effect happens (sim/schools.ts for the school ones, the
 * school bus service in sim/schoolbus.ts). A player's switches are `Player.policies` (saved with players, optional,
 * so old saves load) and ride in `PlayerDTO.policies`; the `setPolicy` intent flips one, the server validates it.
 */
export type PolicyId = 'meals' | 'buses' | 'learning' | 'apprentice' | 'fees' | 'curfew';

export interface PolicyDef {
  id: PolicyId;
  name: string;
  blurb: string;
  /** the feature id the policy needs, listed in the `unlocks` of one education tech node */
  feature: string;
  /** one-off cost to enact (turning it off is free) */
  setup: number;
  /** what it costs to run, and what it does, for the panel (the numbers are POLICY) */
  runs: string;
  effects: string[];
  /** which phase builds the effect, for the panel to be honest about a policy whose effect is not live yet */
  live: boolean;
  /** the panel's section: education (the schools) or transport (R5's lorry curfew); absent is education */
  group?: 'education' | 'transport';
}

/** Tunables of the policies, in one place (the pass bonus of free school meals is `EDU.mealsBonus`). Dollars per game day. */
export const POLICY = {
  /** free school meals: per pupil on a school day; the school's pass chance rises by EDU.mealsBonus, a pupil's health by mealsHealth a day, parents' mood by mealsMood */
  mealsPerPupil: 0.4, mealsHealth: 0.3, mealsMood: 2,
  /** school buses: per bus that runs, a round each school morning (sim/schoolbus.ts) */
  busPerDay: 15,
  /** adult learning (E5, server/src/sim/learning.ts): per learner on an FE course or evening class at the college's owner */
  learnerPerDay: 1,
  /** apprenticeships (E5, server/src/sim/learning.ts): the player pays this share of an apprentice's wage, up to apprenticeShare of a workplace's places train */
  apprenticeWageShare: 0.2, apprenticeShare: 0.1,
  /** tuition fees: income per student a day when on, the grant the player pays per student when off; on, this share of university places go unfilled, and graduates leave this much more readily (E4) */
  feePerStudent: 2, grantPerStudent: 1, feeDeter: 0.3, feeDrainMul: 1.5,
  /**
   * lorry curfew (R5, docs/roads.md "Traffic control"): no freight lorry sets off from or for the player's land between
   * curfewFrom and curfewTo (the hours, game clock), motorway through-traffic exempt; deliveries due then wait for the
   * morning. Its running cost, a day (enforcement).
   */
  curfewFrom: 22, curfewTo: 6, curfewPerDay: 10,
};

export const POLICIES: PolicyDef[] = [
  { id: 'meals', name: 'Ücretsiz okul yemeği', feature: 'policy-meals', setup: 120, live: true,
    blurb: 'Okullarındaki her öğrenci sıcak öğle yemeği alır.',
    runs: `her okul günü öğrenci başına $${POLICY.mealsPerPupil.toFixed(2)}`,
    effects: ['okullarında geçme şansı +%5', 'öğrenciler daha sağlıklı (günde +0,3)', 'velilerin morali +2'] },
  { id: 'buses', name: 'Okul servisleri', feature: 'policy-buses', setup: 150, live: true,
    blurb: 'Her ortaokulundan bir sarı servis, on iki kareden uzakta oturan öğrencileri toplar.',
    runs: `çalışan servis başına $${POLICY.busPerDay}`,
    effects: ['ortaokul başına bir servis, sabah turu', 'okul personelinden biri kullanır', 'boşta beklerken ücret yok'] },
  { id: 'learning', name: 'Yetişkin eğitimi', feature: 'policy-learning', setup: 200, live: true,
    blurb: 'İşsizler için meslek kursları, yükselmek isteyen çalışanlar için akşam dersleri.',
    runs: `kursiyer başına günde $${POLICY.learnerPerDay}`,
    effects: ['iki gün veya daha uzun süredir işsiz olanlara kolejlerinde kurs', 'diploması olmayan çalışanlara akşam dersleri', 'bir yetişkin bir seviye, en çok 3. seviyeye kadar yükselebilir'] },
  { id: 'apprentice', name: 'Çıraklık', feature: 'policy-apprentice', setup: 200, live: true,
    blurb: 'Fabrikalar, depolar ve atölyeler genç çalışanları iş başında, zanaat yolunda yetiştirir.',
    runs: `çırak maaşının %${Math.round(POLICY.apprenticeWageShare * 100)}'i`,
    effects: [`bir işyerindeki çalışanların en çok %${Math.round(POLICY.apprenticeShare * 100)}'i eğitim alır`, '25 yaş altı çalışanlar 8 vardiyada zanaat yolunda 3. seviyeye ulaşır', 'arazindeki sanayi ve depo işyerleri için'] },
  { id: 'fees', name: 'Üniversite harçları', feature: 'policy-fees', setup: 300, live: true,
    blurb: 'Üniversitelerindeki öğrenciler harç öder. Kapalıyken onlara burs ödersin.',
    runs: `öğrenci başına günde $${POLICY.feePerStudent} kazandırır; kapalıyken $${POLICY.grantPerStudent} burs ödersin`,
    effects: [`üniversite kontenjanları %${Math.round(POLICY.feeDeter * 100)} daha az dolar`, 'daha çok mezun şehirden ayrılır'] },
  { id: 'curfew', name: 'Kamyon gece yasağı', feature: 'curfew', setup: 150, live: true, group: 'transport',
    blurb: `Geceleri sokaklarında kamyon yok: arazine gelen ve giden teslimatlar ${String(POLICY.curfewTo).padStart(2, '0')}:00'a kadar bekler.`,
    runs: `günde $${POLICY.curfewPerDay}`,
    effects: [`${POLICY.curfewFrom}:00-${String(POLICY.curfewTo).padStart(2, '0')}:00 arası arazine yük kamyonu girmez, çıkmaz`, 'sokaklarındaki evlere daha sessiz geceler', 'otoyoldan geçen trafik muaf', 'dükkânlar gündüz doldurulur'] },
];
/** Is the time of day `hour` (game clock, 0-24) inside the lorry curfew? */
export const inCurfew = (hour: number) => hour >= POLICY.curfewFrom || hour < POLICY.curfewTo;
export const POLICY_BY_ID = new Map<string, PolicyDef>(POLICIES.map((p) => [p.id, p]));
export const isPolicyId = (s: unknown): s is PolicyId => typeof s === 'string' && POLICY_BY_ID.has(s);
/** Whether a player's switches (Player.policies, absent in old saves) have this policy on. */
export const hasPolicy = (policies: readonly string[] | undefined, id: PolicyId) => !!policies && policies.includes(id);
