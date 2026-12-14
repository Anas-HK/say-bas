# TalkBack checklist (manual, on an Android phone)

Turn on TalkBack: Settings > Accessibility > TalkBack. Swipe right moves to the next item; double-tap activates. Use cold water and have someone watch the level during any eyes-free test. Write the result of each step in `docs/TEST_LOG.md`.

| # | Step | Expected | Result |
|---|---|---|---|
| 1 | Open Say Bas for the first time | Reads "Step 1 of 3", then the heading and text. Next and Skip are reachable. | [TO FILL] |
| 2 | Allow microphone | Chrome's permission prompt is readable; after allowing, the home screen heading is read | [TO FILL] |
| 3 | Home: swipe through | "Say Bas", tagline, "Start. Cold water only...", the cup and level, then the tiles | [TO FILL] |
| 4 | Double-tap Start | TalkBack reads "Pouring", then stays quiet. After about 2 s: a beep and Say Bas's own voice says "Pour now" | [TO FILL] |
| 5 | Pour | Beeps speed up as the cup fills; then the "Bas!" voice clip (or "Stop!", if chosen in Settings) and one short vibration. TalkBack stays quiet while the microphone listens (its voice would be heard as pouring) | [TO FILL] |
| 6 | Check the repeat cue using recorded audio | "Bas!" repeats with a longer vibration, about every 1.5 s | [TO FILL] |
| 7 | Result | "How did it go?" heading gets focus; three rating buttons are reachable; "Saved" is read after rating | [TO FILL] |
| 8 | Voice prompts off, TalkBack on | TalkBack reads only the short prompts ("Pour now", "Pause. Check the level.") while listening, and the pour still works | [TO FILL] |
| 9 | Teach a cup | Name chips and fields have labels; "Cup saved" is read at the end | [TO FILL] |
| 10 | Cups | Each level is a radio button with its name; Rename and Delete name the cup | [TO FILL] |
| 11 | Settings | Each switch reads its name, state and hint; the reaction slider reads seconds | [TO FILL] |
| 12 | Screen stays on during a pour | Screen does not dim while listening | [TO FILL] |
| 13 | Microphone blocked (deny permission, then press Start) | "Cannot listen" with how to fix it, read immediately | [TO FILL] |

Automated checks already in place (`npm run test:e2e`): axe-core (WCAG 2.2 AA rules) on every screen, including the pour screen while listening, at STOP and on the result; no horizontal scrolling at 360 px; and a check that nothing is sent to the screen reader while the microphone listens.
