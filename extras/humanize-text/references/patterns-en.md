# AI-tell catalogue: English

Compact list of 37 tells. Tells 1-33 are adapted from `numen-tech/slopornot` (MIT), whose catalogue in turn derives from Wikipedia's WikiProject AI Cleanup "Signs of AI writing". Full before/after examples: https://github.com/numen-tech/slopornot/blob/main/skills/agentic-humanizer/references/patterns.md

Tells 34-37, the strength scale and the plain-word list are paraphrased from `Dodaios/ste80-humanizer` (MIT), which follows the catalogue of `blader/humanizer` (MIT). Sources: `../SOURCE.md`.

Words to watch are a reason to look, not a verdict.

## Strength

A tell counts in proportion to how rarely a careful writer would make it on purpose.

- **Act on one sighting:** 1, 9, 20, 21, 22, 27, 31, 32, 33, 34.
- **Weak alone, act only when other tells are near:** 13, 15, 19, 24, 26, 37.
- **Always (user rule):** 14, em and en dashes are replaced in every text.

## Content

1. **Inflated significance**: stands/serves as, is a testament, plays a vital/crucial/pivotal role, underscores its importance, reflects broader, marks a shift, key turning point, evolving landscape, indelible mark, deeply rooted.
2. **Inflated notability**: independent coverage, national media outlets, leading expert, active social media presence.
3. **Participle padding**: highlighting…, underscoring…, ensuring…, reflecting…, contributing to…, fostering…, showcasing… tacked on for fake depth.
4. **Promotional register**: boasts a, vibrant, rich (figurative), nestled, in the heart of, breathtaking, renowned, must-visit, stunning, commitment to.
5. **Weasel attribution**: experts argue, industry reports, observers have cited, some critics argue, several sources.
6. **"Challenges and Future Prospects"**: Despite its… faces several challenges, Despite these challenges, Future Outlook.

## Language and grammar

7. **AI vocabulary**: delve, crucial, pivotal, intricate, interplay, tapestry, landscape (abstract), testament, underscore, showcase, foster, garner, align with, enhance, vibrant, robust, seamless, leverage (= use).
8. **Copula avoidance**: serves as / stands as / represents / boasts / features instead of plain "is" and "has".
9. **Negative parallelism**: "not only… but…", "it's not just X, it's Y", the same contrast split across two sentences ("This doesn't mean X. It means Y."), plus clipped tailing negations ("no guessing", "no wasted motion").
10. **Rule of three**: ideas forced into triads to look comprehensive. If the list is itself a claim in the source, keep its content.
11. **Elegant variation**: synonym cycling driven by repetition penalty (protagonist / main character / central figure / hero).
12. **False ranges**: "from X to Y" where X and Y share no scale.
13. **Passive and subjectless fragments**: "No configuration file needed", "The results are preserved automatically".

## Style and formatting

14. **Em and en dashes**: the single most reliable English tell. By this user's rule, none in the final text: use a period, comma, colon or parentheses, or a short hyphen as in the Russian rule. Code, commands and URLs stay as they are.
15. **Boldface overuse**: mechanical emphasis of "key" phrases.
16. **Inline-header lists**: every bullet starting `**Header:** text`.
17. **Title Case headings.**
18. **Emojis in headings and bullets.**
19. **Curly quotes** where straight ones are the convention. (Inverted in Russian: «ёлочки» are correct there.)

## Communication artifacts

20. **Chat residue**: I hope this helps, Of course!, Certainly!, You're absolutely right, let me know, would you like…
21. **Cutoff disclaimers and gap-filling**: as of my last update, while specific details are limited, based on available information, maintains a low profile. The second half is worse: inventing plausible filler to cover a missing source.
22. **Sycophancy**: Great question!, You're absolutely right.
23. **Filler phrases**: in general, essentially, actually, it's worth noting that.
24. **Excessive hedging**: may, might, in some cases, generally, tends to, stacked. Keep one qualifier where the source supports it.
25. **Generic positive conclusion**: vague upbeat ending that restates the text.
26. **Hyphenated pair overuse**: data-driven, real-time, end-to-end, decision-making, well-known, high-quality, applied with perfect consistency. Rule of thumb: hyphen before the noun ("a well-documented API"), none after it ("the API is well documented"); words that always take one (third-party) keep it.
27. **Persuasive authority tropes**: "here's the thing", "the reality is", "what most people miss", "Honestly?" preceding an ordinary claim.
28. **Signposting**: announcing what the text will do instead of doing it.
29. **Fragmented headers**: a generic warm-up sentence under every heading, or a first line that repeats the heading.
30. **Diff-anchored writing**: docs narrating a change or how the text was made instead of describing the thing. (Legitimate in changelogs and migration guides.)
31. **Manufactured punchlines and staccato drama**: every sentence engineered to land; runs of short fragments; the same closer after every section. One short sentence for emphasis is fine, a run is a tell.
32. **Aphorism formulas**: "X is the Y of Z", "not a tool but a mirror", "the currency of", "the architecture of".
33. **Conversational rhetorical openers**: a one-word question or fake-candid aside, then the "real" answer. Adding these is a common but wrong humanization move: it installs a tell rather than removing one.

## Writing for the wrong reader

34. **Arguing with no one**: "To be clear, I'm not saying…", "A tempting approach would be…", "You might think… but". The text rebuts an objection nobody raised. Cut the defense; keep an objection someone in the context really made.
35. **Vague association**: associated with, linked to, tied to, in connection with. Name the relation the source gives; if it gives none, keep the vague words rather than invent a role.
36. **Re-explaining what the reader knows**: a reply that restates the problem and the whole diagnosis before the decision. Lead with the decision and the one fact the reader lacks. Act only when the conversation is visible or the text is plainly a reply.
37. **Repeated sentence openings**: "It reads… It checks… It starts…". Merge sentences or start with the action. Writers also repeat openings on purpose.

## Plain words (structure pass)

Swap when it reads naturally; keep the original if the swap sounds odd or changes the meaning. Never swap a technical term for a vague one.

| Instead of | Write |
|---|---|
| utilize, leverage, employ | use |
| perform, conduct, carry out | do, or the exact verb |
| facilitate, enable | help, let |
| commence, initiate | start |
| terminate | stop |
| obtain, acquire | get |
| prior to | before |
| due to | because of |
| in order to | to |
| in the event that | if |
| furthermore, moreover, additionally | also, or a new sentence |
| set up / look into / find out | configure / examine / learn |
| it is important to note that | (delete) |

Modals keep their strength: "might fail" becomes "can fail", never "fails". "Should" for advice stays advice.
