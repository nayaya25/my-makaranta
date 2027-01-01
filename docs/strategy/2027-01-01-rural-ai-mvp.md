# myMakaranta: critical review and rural AI MVP plan

1 January 2027. Based on the code on `dev` (551 commits, same content as `main`), PRD v1, the grant deck, live-site checks and web research. Code findings come from reading the code; the offline failures have not yet been reproduced on a phone.

## Verdict

The engineering is solid, but the product is too broad and is not yet usable where you want to launch.

- **Strong:** multi-tenant school records, grading, release control, fees in kobo, audit log, tests.
- **Weak:** offline covers one screen and fails in the most common rural case. Parents cannot see results. No school has completed a term on it.
- **Strategic mismatch:** the PRD targets mid-sized private schools in Lagos, Abuja and Kaduna. Rural schools need different pricing, paper support and far less dependence on the internet.

**Recommendation:** stop adding modules. Win one job: **get a school from paper scores to correct, printed report cards, with parents informed, on almost no internet.**

## What must be fixed first

| # | Finding | Evidence | Consequence |
|---|---|---|---|
| 1 | The register is saved per class **and date** | `apps/web/src/lib/offline/roster-cache.ts` | A teacher who opens today's register with no signal gets an error unless that date was already loaded |
| 2 | Menus need a live permission check | `apps/web/src/app/(app)/layout.tsx` | Offline, the Attendance link disappears |
| 3 | The service worker saves pages but not app code or photos | `apps/web/public/sw.js` | Opening the app offline depends on luck with the browser cache |
| 4 | Score entry has no offline storage | `gradebook/page.tsx` | Losing power or closing the page loses unsaved scores |
| 5 | Saving scores sends the whole grid; the last save wins | `scores.service.ts` | An old copy can silently overwrite newer scores once offline is added |
| 6 | Unsent marks are not tied to a user; failures retry every 8 seconds without end | `offline/queue.ts`, `syncer.ts` | On a shared phone, marks can be recorded under the wrong teacher; an expired login never recovers |
| 7 | The results message says "log in to view the report card", but report cards need the `results.release` permission | `message-template.registry.ts`, `report-card.controller.ts` | Parents are sent to something they cannot open |
| 8 | The API took **83 seconds** to answer from cold | Live check; free Render plan | First login of the day looks broken |
| 9 | The deployment file sets SMS to `mock` | `render.yaml` | If production matches, phone login codes never arrive. Check the Render dashboard |
| 10 | Database row-level security is not wired at runtime | `docs/DEPLOYMENT-RLS.md` | School separation relies on application code alone |
| 11 | Hosting is in Virginia, but the PRD promises Nigerian data residency | `render.yaml`, PRD section 8.1 | Needs a cross-border transfer basis under Nigerian data law |
| 12 | Date of birth is mandatory for every student | `students-import.ts`, `schema.prisma` | Import rejects students whose records are incomplete |

**Correct the grant deck before the next pitch.** It says the roster and photos are "already on the device" and that Ministry-format returns are "generated, not assembled". Neither is true today. Its price tiers also differ from the PRD.

## The MVP

**Promise:** one connected phone, online about once a week, is enough to run the school's records.

1. **Real offline.** Classes, students, subjects and permissions download once per term. Attendance, scores and cash payments save on the phone. Show "last synced" and "waiting to send" clearly.
2. **Paper bridge.** Print registers and score sheets with a QR code. Teachers without smartphones keep using paper, and one person captures it.
3. **Term-end engine.** Totals, grades, positions, missing-score checks, remarks and a class set of report cards, printable offline.
4. **Parents by SMS.** Send the actual result, not a link: "Amina: average 68%, 5th of 41. Fees due N12,000. Resumes 4 May." Works on any phone.
5. **Cash fee book.** Record cash or transfer offline, issue a numbered receipt, show who owes.
6. **Teaching packs.** Schemes of work and lesson notes, stored on the phone.

**Hide for now, don't delete:** admissions, timetable, instalments, direct messaging, WhatsApp, student portal.

### What each person gains

| Person | Today | With the MVP | Measure |
|---|---|---|---|
| Teacher | Copies and totals scores by hand | Enters or photographs once; remarks drafted | Hours per class at term end |
| Principal | Chases teachers for scores | Sees what is missing and releases results | Days from last exam to report cards |
| Proprietor | Relies on phone calls | Weekly summary: attendance, cash, arrears | Fees collected by mid-term |
| Bursar | Notebook and loose tellers | One ledger with receipts | Unexplained cash differences |
| Parent | Travels or waits for news | SMS with results, absence and balance | Share of parents reached |
| Student | Lost records, late feedback | Continuous record, better-prepared lessons | Attendance; results on time |

Measure the "today" figures at the first pilot school before launch. Without a baseline, no value claim can be proved.

## Where AI helps

**Rule: use AI when there is signal, and store the result for when there isn't.** No core task may depend on AI.

### In the MVP

**1. Curriculum packs (start here).** In March 2026 The Whistler reported that FCT schools still lacked schemes for the new curriculum and that teachers were turning to AI. It also reported that BECE and SSCE stay on the old curriculum until 2028, so packs must cover both.
- Generate once per topic, have a subject teacher approve it, then share it with every school.
- No student data is involved, so free AI tiers are suitable.
- Start with JSS Mathematics, English and Basic Science. Include questions and marking guides.

**2. Photo to scores.** The teacher photographs the printed sheet. AI reads the numbers, the app flags doubtful or impossible values, and the teacher confirms every row.
- Photos wait on the phone until there is signal. Typing always remains available.
- Crop out names before upload and match by row number.
- Use a paid tier, because scores are children's data.

**3. Report remarks.** Start with rules, not AI: "Strong in Mathematics; attendance needs attention." This is free and works offline. Add AI rewording later, only if teachers ask.

**4. Hausa parent messages.** Use a small set of fixed messages checked by a fluent speaker. Do not send live machine translation to parents.

### Not in the MVP

- **Student chatbot.** Gemini's API terms bar apps directed at, or likely to be used by, under-18s. Keep AI in the staff app and get the terms reviewed, since the product also has a student portal.
- **AI models running on phones.** Gemma 3n's smaller version still loads over 5 billion parameters, which is unrealistic on the 2 GB phones you target.
- **Predicting dropouts or grading essays.** There is no data yet, and mistakes would harm children.

### Model choices

| Need | Start with | Later | Watch out for |
|---|---|---|---|
| Packs (no personal data) | Gemini Flash-Lite, free tier | Any cheaper model | Google may use and review free-tier content; limits change |
| Photo to scores | Gemini Flash-Lite, **paid** | Small digit reader on the phone | Never send student data on the free tier |
| Hausa, Yoruba, Igbo | Human-checked templates | N-ATLaS | 1,000 active-user cap without a separate licence; 8B model needs a server |
| Speech | None | Whisper or N-ATLaS speech models | Test on real rural accents first |

Put all calls behind one `AiProvider` interface, like the existing payments and SMS adapters. Add a monthly cap per school, a log of each call and an off switch.

### Cost estimate: 300 students, one term

Assumes Gemini 3.5 Flash-Lite at $0.30 input and $2.50 output per million tokens, and about N1,390 to the dollar.

| Item | Volume | Cost |
|---|---|---|
| Photo to scores | 288 photos; 2,000 tokens in, 1,500 out each | about $1.25 |
| Lesson notes, if generated per teacher | 720 notes; 1,000 in, 1,500 out each | about $2.90 |
| **AI total** | | **about $4.15, or N5,800 (N19 per student)** |
| Results SMS | 300 parents, 2 pages at N8 | N4,800 |
| Absence SMS | 5% absent over 60 days at N8 | N7,200 |

Budget double for retries and longer outputs. Shared packs remove most of the lesson-note cost. **SMS costs more than AI**, so cap absence messages.

## Path to advanced features

Move on only when the exit test passes.

| Stage | When | Build | Exit test |
|---|---|---|---|
| **0. Make it true** | Term 2, Jan–Apr 2027 | All 12 fixes; offline scores; low-end phone testing | A phone in flight mode for 5 school days loses nothing and syncs once |
| **1. One school, one term-end** | Term 3, Apr–Jul 2027 | Paper sheets, report-card printing, SMS results, cash book, first packs; photo-to-scores trial | Father's school issues every report card from the system, checked against paper |
| **2. Five schools** | Sept–Dec 2027 | Photo-to-scores for all, Hausa messages, weekly owner summary, setup without the founder | 4 of 5 finish the term; at least 70% of teachers active weekly |
| **3. Smarter help** | 2028 | On-phone digit reader trained on confirmed sheets, weak-topic reports, remedial worksheets, phone-to-phone sync | Offline reading matches the cloud version's accuracy |
| **4. Advanced** | After a full year of data | Voice entry in Hausa, attendance early warning with human review, teacher-led tutoring, Ministry returns, school hub with no internet | Each feature beats a simple rule in a trial |

Tutoring has real evidence: a World Bank trial in Edo State found gains of about 0.3 standard deviations in six weeks. But teachers guided it, and it needed working devices and internet. That makes it a later stage.

### First pieces of work

1. Save rosters per class, with marks stored separately by date. Cache permissions and app code.
2. Tie unsent items to a user. Stop retrying on permanent errors and ask for login when it expires.
3. Save scores per cell on the phone, sync only changes, and show conflicts instead of overwriting.
4. Put result details in the SMS and give parents read access to released results.
5. Move the API off the sleeping plan and confirm live SMS.
6. Add automated flight-mode tests: next-day register, restart while offline, expired login, shared phone.
7. Allow unknown dates of birth. Complete row-level security and a data-protection review before real pupils' data goes in.

## Business model

The PRD price of N1,500 per student per term means N450,000 a term for a 300-student school. I expect that to be too high for most rural schools, but it is untested.

- **Test** N200–N300 per student per term, including a fixed SMS allowance.
- **Test sponsors** who pay for groups of schools: missions, associations, NGOs, state boards.
- Keep the PRD price for urban schools, which can fund the rural offer.

## Company and domains

myMakaranta is a product of IBN Technologies Limited. Keep the company and product brands separate.

| Address | Use |
|---|---|
| IBN company domain | Company profile, products, legal and investor contact |
| `mymakaranta.ibn...` | Redirect to `mymakaranta.com` only; never a second live site |
| `mymakaranta.com` | Product marketing and sign-up |
| `app.mymakaranta.com` | The one address staff and parents use and install |
| `schoolname.mymakaranta.com` | School's public front door: branding, admissions, notices, link to the app |

- **Keep the working app on one address.** Browsers store offline data separately for each address. If a teacher moves from `app.` to `schoolname.`, downloaded classes and unsent marks do not follow.
- The current code also allows login on school subdomains. Change that to a link to `app.` before the pilot.
- `ibntech.com` was registered in 2002 and is paid until September 2031. Unless IBN already owns it, choose another name, such as `ibntechnologies.com.ng`, after checking availability.
- `mymakaranta.com` expires on **1 May 2027**, during the planned pilot. Turn on auto-renew, and hold it in the company's name.

## Risks

- **Founder time.** One person cannot build, train and support five schools. Freeze scope and recruit a part-time school-support person before stage 2.
- **Wrong scores from photos.** Require confirmation on every row and keep the photo until release. If fewer than 98% of digits are read correctly, don't roll it out.
- **Poor AI lesson content.** A named teacher approves every pack.
- **Children's data.** Nigerian rules (NDPA and the 2025 GAID) cover children's data and transfers abroad. Get legal advice before the pilot.
- **Lost or shared phones.** Add an app PIN and remote sign-out.

## Decisions for you

1. **Focus:** rural low-cost private schools first? Recommended. Public schools bring slower state approval.
2. **Level:** start with JSS only? Recommended, as it fits your design partner and the curriculum gap.
3. **Scope freeze:** hide the six modules until stage 1 passes? Recommended.

## Sources

- [Gemini API terms](https://aistudio.google.com/docs/terms) and [pricing](https://aistudio.google.com/docs/pricing)
- [N-ATLaS model card](https://huggingface.co/NCAIR1/N-ATLaS); [Gemma 3n](https://gemma.ai/models/gemma-3n/)
- [The Whistler on missing teaching schemes](https://thewhistler.ng/teachers-struggle-turn-to-ai-after-flawed-curriculum-launch/)
- [World Bank Edo evaluation](https://openknowledge.worldbank.org/entities/publication/15e1ff08-15ae-4f7a-b2a8-d146e6c113ee/full)
- [Nigeria SMS price benchmarks](https://www.bulksmsnigeria.com/resources/sms-pricing-calculator) (2025; not a Termii quote)
- [NDPC GAID 2025](https://ndpc.gov.ng/wp-content/uploads/2025/07/NDP-ACT-GAID-2025-MARCH-20TH.pdf) (read through legal summaries, not in full)
- Exchange rate implied by [press reports on WhatsApp pricing](https://www.thisdaylive.com/2026/08/30/meta-to-charge-businesses-for-whatsapp-messages-from-october-1/)

AI prices and limits change often. Recheck them before building.
