# Cancer word test

How often does Rivertide write a cancer medicine's name correctly, and does helping it do any harm? This tests the local speech engine (Whisper Small) before the AI clean-up step.

## Results, December 28, 2026

**Computer voices saying 36 medicine names** (5 macOS voices, 180 clips)

| | Right |
|---|---|
| Before | 23% |
| Personal dictionary sent to Whisper | 71% |
| Near misses fixed | 62% |
| Both, as shipped | 87% |

No clip turned into a different medicine, including 36 clips of other medicines and 18 of everyday sentences.

**Real people talking** (8 people, 162 sentences from PriMock57)

| | Words wrong |
|---|---|
| No dictionary | 19.1% |
| With a dictionary | 11.8% |

No medicine appeared that nobody said.

## What this does not show

- Computer voices are clear and steady. **87% is not how accurate Rivertide is for patients.** It only compares before and after.
- The real recordings are actors playing patients at ordinary doctor visits. They contain no cancer medicines, so they only check for harm.
- Each medicine was tested with a six-word dictionary that included it. Without a dictionary, expect the 62% row.
- "Vinblastine" was missed every time. It is too close to vincristine, so the app leaves it as heard instead of guessing.

The similarity settings were chosen on 18 other names. The prompt wording was chosen on those names and 4 of the 8 people. For the other 4 people, wrong words fell from 19.8% to 11.4%. The 36 names were scored twice, once for each prompt wording (88%, then 87%).

## Test it with real people

This is the number that matters most. One person takes about five minutes.

1. Print the 48 lines: `npx tsx scripts/cancer-word-test/run.ts --sheet`
2. Record each line as its own file: `recordings/sam/01.m4a`, `02.m4a` and so on. Keep recordings out of git.
3. Run `npx tsx scripts/cancer-word-test/run.ts --model <ggml-small.bin> --people recordings`

## Run the rest

Needs macOS, `whisper-cli` and `ggml-small.bin`.

- Computer voices: `npx tsx scripts/cancer-word-test/run.ts --model <ggml-small.bin>`
- Harm check: `npx tsx scripts/cancer-word-test/natural.ts --model <ggml-small.bin> --data <folder>`, with patient `.wav` and `.TextGrid` files from [PriMock57](https://github.com/babylonhealth/primock57) (Papadopoulos Korfiatis et al., 2022, CC BY 4.0)
