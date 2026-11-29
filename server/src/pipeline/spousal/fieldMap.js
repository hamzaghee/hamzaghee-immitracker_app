/**
 * Field dictionary for the Consolidated Spousal Sponsorship Tracker.
 *
 * Taken from the tracker's own column definitions (the `data-tracker` attribute
 * on its case table). Labels are the tracker's headers verbatim, so a figure in
 * the report can be traced back to the column a reader sees on the site.
 *
 * Older exports also carry about fifteen retired columns (precomputed day
 * counts and two document-request fields) that the tracker no longer shows.
 * None is filled in on any case created since 2025, so they are left unmapped
 * and pass through relabelling under their ids.
 *
 * "Nationality" has the same field id as Express Entry's "Current Status";
 * see ../detect.js for why that does not confuse detection.
 */

export const spousalFieldToLabel = {
  'xopos-kybed-picys-supot-gukab-tetyl-luzyd-lekez-gixex': 'Nationality',
  'xusam-gakun-tomib-kedav-motac-gahis-bosun-visom-mixyx': 'Country of Residence',
  'xuhel-vogoh-vicoh-tunom-kesap-vucot-migas-senoc-noxix': 'Outland or Inland',
  'xodal-lypep-busid-vevok-vivur-mukit-genok-luzas-coxox': 'PA have children?',
  'xicez-bubeh-regal-buryk-rovuh-nupup-rutab-kopiz-syxax': 'Current Status',
  'xotem-nycac-lytis-fohyc-nilos-syhun-polef-ziren-haxex': 'Application Submitted On',
  'xozic-nahac-losah-ruzud-litec-rariv-cahiz-hugok-loxix': 'AOR Date',
  'xusam-tobek-voryk-modom-cohip-dalys-bevet-mogec-syxax': 'Received by PA Visa office',
  'xenom-rucyl-gucyp-dobyl-poneb-makum-bysim-mokib-poxux': 'Biometrics Invitation Letter',
  'xihob-hefep-rifad-dycom-romar-tupym-serem-hohos-myxox': 'Biometrics Completed',
  'xofam-mysel-lebyf-fyvuz-kanyk-mutep-sanep-cypaz-dixex': 'Sponsor Approval date',
  'xorem-cobof-byrus-cufab-fehic-lyboh-bagyt-risih-vixox': 'Medical Request Date',
  'xefaf-kerar-cocit-gorag-zolyf-vypep-locez-hapit-rixix': 'Medical Exam Date',
  'xitep-hahyk-dohab-fedez-telos-zonez-burep-nomeh-zuxax': 'Medical Passed Date',
  'xevet-vyvog-pokop-kohak-gepos-hetum-kebul-gomeg-duxox': 'Eligibility in Progress',
  'xitem-voned-pigob-kilaf-mihet-mopeb-vokip-tifad-zaxax': 'Eligibility Completed',
  'xudil-luryk-hyham-mudiz-taton-kezav-netam-mopem-gexix': 'Pre-Arrival Received',
  'xekid-cudos-tifym-bociv-pivuz-hisud-mogog-covab-syxox': 'Background Check In Progress',
  'xubaf-gukec-zakaf-ranoc-nisus-zoguv-solom-lagud-zixyx': 'Background Check Completed',
  'xutan-salyg-zuvyh-boruv-pahud-ziduv-nulic-futer-raxix': 'Interview',
  'xelaf-cupeh-hamus-lapef-kuzuf-lulyc-cafup-behur-cyxex': 'Interview date',
  'xizev-zytel-zakic-vigib-pudog-fynap-recaz-zisiz-lixyx': 'Portal 1 Email',
  // Inland: the Portal 2 email. Outland: the passport request (PPR).
  'xuhad-dagup-pygom-foniv-cesaf-tidol-nacem-ripyd-fexyx': 'Portal 2 Email / PPR Date',
  'xozel-vivov-dykut-pofyl-volyc-refud-cedod-deran-nixax': 'Stamped Passport Received',
  'xemaf-semiz-tucer-vegyz-furyp-dybip-loheb-tubip-poxyx': 'eCoPR Date (Inland Landing)',
  'xepiz-dudof-lyzas-buzas-fakih-vycyr-cisuf-hodel-nexox': 'Landing Date (Outland)',
  'xusal-vifeh-sulyl-karan-zotuz-sudyn-novom-gezen-fixox': 'Refused',
  'xomec-busab-rapek-rabuk-hyret-gatyn-myzyt-sytud-paxux': 'PA Visa office',
  'xibop-huhaf-codas-tudic-tegyz-cebaf-hahot-tokic-poxax': 'PA Mentioned as Unaccompanied Spouse?',
  'xokov-hefab-mugif-ziron-zikyz-rodyk-butuk-sedoz-cuxex': 'Notes',
  'xogeh-zypat-fezyn-nuhap-zicuc-lazym-betil-rysek-vyxex': 'Days from Submission to Passport Request',
  'xerif-masat-mypot-gegeh-zusyd-gufyc-pysop-kagyt-buxux': 'Received to AOR',
  'xuvef-risid-muvov-sidih-cypog-hehyg-syfof-lyrag-kixex': 'Days b/w Received and SA',
};

/** The field ids the pipeline cannot work without. */
export const SPOUSAL_STATUS_FIELD = 'xicez-bubeh-regal-buryk-rovuh-nupup-rutab-kopiz-syxax';
export const SPOUSAL_STREAM_FIELD = 'xuhel-vogoh-vicoh-tunom-kesap-vucot-migas-senoc-noxix';

/** Labels the analysis reads, named once so a typo fails loudly in one place. */
export const F = {
  nationality: 'Nationality',
  residence: 'Country of Residence',
  stream: 'Outland or Inland',
  children: 'PA have children?',
  status: 'Current Status',
  submitted: 'Application Submitted On',
  aor: 'AOR Date',
  receivedByOffice: 'Received by PA Visa office',
  biometricsLetter: 'Biometrics Invitation Letter',
  biometricsDone: 'Biometrics Completed',
  sponsorApproval: 'Sponsor Approval date',
  medicalRequest: 'Medical Request Date',
  medicalExam: 'Medical Exam Date',
  medicalPassed: 'Medical Passed Date',
  eligibilityStarted: 'Eligibility in Progress',
  eligibilityDone: 'Eligibility Completed',
  preArrival: 'Pre-Arrival Received',
  backgroundStarted: 'Background Check In Progress',
  backgroundDone: 'Background Check Completed',
  interview: 'Interview',
  interviewDate: 'Interview date',
  portal1: 'Portal 1 Email',
  ppr: 'Portal 2 Email / PPR Date',
  passport: 'Stamped Passport Received',
  ecopr: 'eCoPR Date (Inland Landing)',
  landing: 'Landing Date (Outland)',
  refused: 'Refused',
  office: 'PA Visa office',
  unaccompanied: 'PA Mentioned as Unaccompanied Spouse?',
  notes: 'Notes',
};

/** The two streams, Outland first (the larger). */
export const STREAMS = ['Outland', 'Inland'];

/**
 * The tracker's status values, in process order. "DM" (decision made) is a
 * retired value still on 86 cases; it is read as approved, after PPR.
 */
export const SPOUSAL_STATUSES = [
  'Application received',
  'AOR',
  'Biometrics Letter',
  'Sponsor Approved',
  'Received by PA Visa office',
  'Medicals Passed',
  'Eligibility in progress',
  'Pre-arrival',
  'Background check in progress',
  'PPR',
  'DM',
  'Landed',
  'Refused',
];
