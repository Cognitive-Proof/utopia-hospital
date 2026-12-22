# Utopia Hospital

The hospital of [Utopia World](https://utopia-world.dev), a fictional country for testing credential services. Order a
test, wait an official moment, and find out that your reading is somewhere between the lowest and the highest that
anybody has survived. Finding: **Human**. It is accurate, and no use at all.

**Everything here is test data and not medical advice.** The ranges are documented extremes, not normal, safe or target
ranges. The hospital measures nothing, asks no health questions and keeps no health data.

1. Sign in with Utopia ID (OpenID Connect, through Better Auth's generic OAuth plugin).
2. Order one of the eight tests. The result is ready after `RESULT_DELAY_SECONDS`.
3. Scan the QR code. Over DIDComm v2 the hospital asks for the citizen number on your Citizen Card, has the
   [verifying service](../credential-verifying-service-v2) check the card, and compares the number with your sign-in.
4. The result is issued to that wallet, on the same connection, as a `LabResultCredential`: valid 90 days, revocable,
   signed with `ecdsa-sd-2023` so the holder chooses what to show. The
   [health registry](../health-registry-trqp) says that the hospital may issue it.

## Run it

Needs Node 22 and Docker for MongoDB. `NODE_AUTH_TOKEN` must hold a GitHub token (classic) with `read:packages` when you run `npm install`: the DIDComm kit is a
private package on GitHub Packages ([.npmrc](.npmrc)).

```bash
npm install
npm run db          # MongoDB on 127.0.0.1:27103
npm run dev:fakes   # http://localhost:4103 with a fake login, verifier and wallet
```

With the real services, copy [.env.example](.env.example) to `.env`, fill it in, and run `npm run dev`.

```bash
npm run typecheck
npm test
```

`tests/real.test.ts` goes from order to wallet with the real DIDComm kit, its headless wallet, the real verifying service
and the real health registry, from the folders next to this one. `tests/utopia-id.test.ts` also signs in with the real Utopia ID, which has to be built first (`npx next build` in
`../utopia-id`, or in a copy named by `UTOPIA_ID_DIR`). Both are skipped, with a warning, when something is missing. The
Citizenship Office in them is a stand-in made with the same kit, issuing in the real one's context.

### The fakes

`fakes/` has a login that lets you be anybody, a verifier that believes everything and a wallet that is a web page. Each
is turned on by name in `FAKES`. They stay out of production because the configuration refuses them there and anywhere
but localhost, each one checks that again for itself, and the Docker image doesn't contain them.

## Configuration

Environment only; [.env.example](.env.example) describes every variable. In production a missing one stops the start.
`ISSUER_KEY` and `ISSUER_CERTS` are paths to mounted files.

Before the first result is issued, the health registry must be running: a credential dated before its issuer's grant is
not authorized.

## Docker

The kit is a private package, so the build needs the token, as a secret that stays out of the image:

```bash
docker build --secret id=NODE_AUTH_TOKEN,env=NODE_AUTH_TOKEN -t utopia-hospital .
```

The container listens on 8080. It keeps everything in MongoDB, uses no transactions, change streams or `$lookup`
(so Firestore's MongoDB compatibility will do), and can stop at any moment.

## Endpoints

| | |
|---|---|
| `GET /health` | |
| `/api/auth/*` | Better Auth. Utopia ID's callback is `/api/auth/callback/utopia-id` |
| `GET, POST /api/orders`, `GET /api/orders/:id` | The patient's orders. `{ "test": "<code>" }` is all there is to say |
| `POST /api/orders/:id/wallet` | A fresh invitation to collect a result |
| `GET /api/admin/results` | Staff: what was issued, and not to whom. `Authorization: Bearer <ADMIN_TOKEN>` |
| `POST /api/admin/results/:orderId/revoke` | Staff: revoke, for good |
| `POST /didcomm`, `GET /.well-known/did.json` | The kit's |
| `GET /status/1` | The signed revocation list |
| `GET /contexts/LabResult/v1.jsonld`, `GET /shapes/LabResult/v1-full.ttl`, `…/v1-presentation.ttl` | Published from [vocab/](vocab). Never change them: a new version gets a new URL |

## Sources

Every number has a source that was opened and read for the number and the survival, with two things to know: the pH 6.33
report has no abstract, so only its title was read, and the glucose of 5 was reported by the laboratory as "below 5". A
test without a source for both ends is not offered. The table is printed from [lib/catalogue.ts](lib/catalogue.ts) by
`npx tsx scripts/sources.ts`.

| Test | Low | High |
|---|---|---|
| Core body temperature, °C<br>`core-temperature` | **11.8**. A two-year-old lost outdoors on a winter night, rewarmed on a heart-lung machine; recovered without significant neurological impairment. [Mroczek et al., European Journal of Cardio-Thoracic Surgery, 2020](https://pubmed.ncbi.nlm.nih.gov/33084865/) | **46.5**. A 52-year-old man with heat stroke; discharged at his usual health after 24 days in hospital. [Slovis et al., Annals of Emergency Medicine, 1982](https://pubmed.ncbi.nlm.nih.gov/7073052/) |
| Heart rate, beats/min<br>`heart-rate` | **27**. The lowest resting rate on record, in a healthy man tested at a heart unit in Guernsey in 2005. [Guinness World Records](https://www.guinnessworldrecords.com/world-records/lowest-heart-rate) | **600**. About 20 seconds of an abnormal rhythm in a 57-year-old man already in hospital; it stopped by itself and he was discharged. [Chhabra et al., Indian Pacing and Electrophysiology Journal, 2012](https://pubmed.ncbi.nlm.nih.gov/22368381/) |
| Blood glucose, mg/dL<br>`blood-glucose` | **5**. Reported by the laboratory only as “below 5”, in a patient with acute heart and liver failure; complete neurological recovery. [Liang et al., A&A Case Reports, 2017](https://pubmed.ncbi.nlm.nih.gov/28604463/) | **2656**. A six-year-old boy on arrival at an emergency room in Pennsylvania in 2008; he survived, and holds the record. [Guinness World Records](https://www.guinnessworldrecords.com/world-records/highest-blood-sugar-level) |
| Serum sodium, mmol/L<br>`serum-sodium` | **94**. An 83-year-old man admitted after vomiting and falls; discharged without long-term neurological complications. [Shah et al., Journal of Community Hospital Internal Medicine Perspectives, 2020](https://pubmed.ncbi.nlm.nih.gov/33235683/) | **202**. A 58-year-old man with severe dehydration and undiagnosed diabetes (191 measured, 202 corrected for glucose); returned almost to his usual function. [Xiao et al., Case Reports in Endocrinology, 2019](https://doi.org/10.1155/2019/4174259) |
| Arterial blood pH, pH<br>`blood-ph` | **6.33**. Measured after a near drowning; the patient survived. [Opdahl, Critical Care Medicine, 1997](https://pubmed.ncbi.nlm.nih.gov/9267961/) | **7.91**. A 41-year-old man with a blocked stomach outlet; successfully treated in intensive care and by surgery. [Parcha et al., Journal of Medical Cases, 2014](https://journalmc.org/index.php/JMC/article/view/1623/1131) |
| Serum potassium, mmol/L<br>`serum-potassium` | **1.1**. A 22-year-old woman with a medication-related loss of potassium; it was replaced in hospital and her heart did not stop. [Ruisz et al., BMC Women’s Health, 2013](https://pubmed.ncbi.nlm.nih.gov/23834955/) | **14**. A 52-year-old man, measured during resuscitation from a cardiac arrest in hospital; complete recovery. [Tran, Southern Medical Journal, 2005](https://pubmed.ncbi.nlm.nih.gov/16108244/) |
| Arterial carbon dioxide, mmHg<br>`arterial-co2` | **10.3**. A climber breathing thin air at 8,400 metres on Mount Everest, sampled by a research expedition. [Grocott et al., New England Journal of Medicine, 2009](https://pubmed.ncbi.nlm.nih.gov/19129527/) | **293**. An eight-year-old boy in intensive care with near-fatal asthma; complete recovery. [Mazzeo et al., Paediatric Anaesthesia, 2004](https://pubmed.ncbi.nlm.nih.gov/15200659/) |
| Haemoglobin, g/dL<br>`haemoglobin` | **1.3**. A leukaemia patient who declined transfusion on religious grounds; survived without consequences. [Chojnowski et al., Transfusion, 2016](https://pubmed.ncbi.nlm.nih.gov/27385671/) | **26**. A 78-year-old man with a bone marrow disorder; treated in hospital, recovered and discharged. [American Federation for Medical Research, Eastern Regional Meeting, 2021](https://afmr.org/eastern/2021/P6.cgi) |

A credential has room for one `source_url`, so it points to the test's page here, which cites both.
