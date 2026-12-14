# Evidence for submission claims

| Claim | Status | Source |
|---|---|---|
| Judges assess execution, originality, value to users, and demo and iteration. The deadline is December 15, 2026 at 11:45 pm EST, December 16 at 9:45 am PKT. | Verified | [Event](https://silicon-valley-buildathon.devpost.com/) and [rules](https://silicon-valley-buildathon.devpost.com/rules) |
| The demo compares two decisions on one real recording. No measured fill height is available. | Verified | [Metadata](../public/demo/demo.json), [demo code](../src/ui/screens/demo.ts), [browser tests](../tests/e2e/demo.spec.ts) |
| On eight synthetic pours the median signed timing error changes from +631 to +43 ms. | Verified for the simulated scenario only | [Generated report](EVALUATION.md) |
| Alert times can still vary or disappear on real recordings. | Verified | [15-clip development comparison](RECORDINGS.md) |
| Physical accuracy, performance on Android hardware, TalkBack usability and effectiveness with blind users | Unverified | [Validation plan](TEST_LOG.md), [manual checklist](TALKBACK_CHECKLIST.md) |
